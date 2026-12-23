import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type * as z from "zod/v4";
import { emergencyNumbersFor } from "@kaafila/shared";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { RedisService } from "../../shared/redis/redis.service";
import { breakerFor } from "../../shared/resilience/circuit-breaker";
import { EntitlementsService } from "../core/entitlements.service";
import { estimateCostMicros, type TokenCounts } from "./pricing";

export type AiFeature = "copilot" | "voice" | "help" | "mechanic" | "scan" | "trip";
export type AiOutcome = "ok" | "refusal" | "invalid" | "error" | "aborted";
export type AiEffort = "low" | "medium" | "high" | "xhigh" | "max";

/** Why Claude isn't used for this request. The caller answers with rules instead. */
export type AiBlock = "no_key" | "plan" | "hourly_limit" | "monthly_limit" | "spend_limit" | "unavailable";

export type AiTicket = { call: AiCall; block?: undefined; notice?: undefined } | { call?: undefined; block: AiBlock; notice?: string };

/** Outcomes that used an answer from the person's monthly allowance. Our failures don't count. */
const COUNTED: AiOutcome[] = ["ok", "refusal"];

/** Errors that say Claude (or our account) is unavailable, rather than that one request was bad. */
function isOutage(err: unknown): boolean {
  if (err instanceof Anthropic.APIConnectionError) return true;
  if (err instanceof Anthropic.APIError) return err.status === undefined || err.status >= 500 || [401, 402, 403, 408, 429].includes(err.status);
  return false;
}

export function monthStartUtc(now = new Date(), offset = 0) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
}

/** One answer in progress. Adds up tokens across tool rounds, then writes a single usage row. */
export class AiCall {
  private readonly started = Date.now();
  private readonly tokens: TokenCounts = { inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 };
  private partial: Anthropic.Beta.BetaUsage | null = null;
  private model: string | null = null;
  private ended = false;

  constructor(
    readonly client: Anthropic,
    readonly defaultModel: string,
    private readonly finish: (row: { outcome: AiOutcome; model: string | null; latencyMs: number } & TokenCounts) => Promise<void>,
    private readonly breaker: { success(): void; failure(m: string): void; release(): void }
  ) {}

  /** Call with each finished model message. */
  add(message: Anthropic.Beta.BetaMessage) {
    this.partial = null;
    this.model = message.model;
    this.count(message.usage);
  }

  /** Call with streaming events so tokens are still counted when the person hangs up mid-answer. */
  observe(event: Anthropic.Beta.BetaRawMessageStreamEvent) {
    if (event.type === "message_start") {
      this.model = event.message.model;
      this.partial = { ...event.message.usage };
    } else if (event.type === "message_delta" && this.partial) {
      this.partial.output_tokens = event.usage.output_tokens;
    }
  }

  private count(u: Anthropic.Beta.BetaUsage) {
    this.tokens.inputTokens += u.input_tokens;
    this.tokens.cacheReadTokens += u.cache_read_input_tokens ?? 0;
    this.tokens.cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
    this.tokens.outputTokens += u.output_tokens;
  }

  async end(outcome: AiOutcome) {
    if (this.ended) return;
    this.ended = true;
    if (outcome === "aborted") this.breaker.release();
    else if (outcome !== "error") this.breaker.success();
    if (this.partial) this.count(this.partial);
    await this.finish({ outcome, model: this.model ?? this.defaultModel, latencyMs: Date.now() - this.started, ...this.tokens });
  }

  async fail(err: unknown) {
    if (this.ended) return;
    if (isOutage(err)) this.breaker.failure((err as Error).message);
    else this.breaker.release();
    await this.end("error");
  }
}

/**
 * The only way to reach Claude. Every call passes the same checks (plan, hourly and monthly limits,
 * a daily spend brake, a circuit breaker) and leaves one row in AiUsage with tokens and an
 * estimated cost, never the question or the answer.
 */
@Injectable()
export class AiGateway {
  private readonly logger = new Logger(AiGateway.name);
  private readonly client?: Anthropic;
  private readonly breaker = breakerFor("claude");
  readonly model: string;
  readonly effort: AiEffort;
  readonly voiceEffort: AiEffort;
  readonly hourlyLimit: number;
  readonly monthlyLimit: number;
  readonly dailySpendLimitMicros: number;

  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly entitlements: EntitlementsService
  ) {
    const apiKey = config.get<string>("ANTHROPIC_API_KEY");
    if (apiKey) this.client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 2 });
    this.model = config.get<string>("ASSISTANT_MODEL") ?? "claude-opus-5-5";
    this.effort = config.get<AiEffort>("ASSISTANT_EFFORT") ?? "medium";
    this.voiceEffort = config.get<AiEffort>("ASSISTANT_VOICE_EFFORT") ?? "low";
    this.hourlyLimit = Number(config.get("ASSISTANT_HOURLY_LIMIT") ?? 60);
    this.monthlyLimit = Number(config.get("ASSISTANT_MONTHLY_LIMIT") ?? 300);
    this.dailySpendLimitMicros = Math.round(Number(config.get("AI_DAILY_SPEND_LIMIT_USD") ?? 10) * 1_000_000);
  }

  get configured() {
    return Boolean(this.client);
  }

  /** One shared hourly counter for everything AI a person does. */
  withinHourlyLimit(userId: string) {
    return this.redis.allow(`rl:assistant:${userId}`, this.hourlyLimit, 3600);
  }

  /**
   * Asks to use Claude for one answer. Returns a call to run, or the reason to use the fallback
   * with a sentence for the person. `userId` null is the public help assistant, which has its own
   * per-visitor and daily limits. Pass `hourlyChecked` when the caller already spent the counter.
   */
  async request(feature: AiFeature, userId: string | null, opts: { hourlyChecked?: boolean } = {}): Promise<AiTicket> {
    if (!this.client) return { block: "no_key" };
    if (userId) {
      if ((await this.entitlements.planForUser(userId)) === "explorer") return { block: "plan", notice: "Full AI answers are part of KAAFILA Drive (₹500 per car per month)." };
      if (!opts.hourlyChecked && !(await this.withinHourlyLimit(userId))) return { block: "hourly_limit", notice: "You've reached the AI limit for this hour. Quick answers still work." };
      if (this.monthlyLimit > 0 && (await this.usedThisMonth(userId)) >= this.monthlyLimit) return { block: "monthly_limit", notice: await this.monthlyNotice(userId) };
    }
    if (this.dailySpendLimitMicros > 0 && (await this.spentToday()) >= this.dailySpendLimitMicros) {
      return { block: "spend_limit", notice: "AI answers are paused until tomorrow. Quick answers still work." };
    }
    if (!this.breaker.tryAcquire()) return { block: "unavailable", notice: "The AI service isn't answering right now, so this is a quick answer." };
    return { call: new AiCall(this.client, this.model, (row) => this.record(feature, userId, row), this.breaker) };
  }

  /** Runs one structured request. Returns null when the model refused, was cut off or failed. */
  async structured<S extends z.ZodType>(
    call: AiCall,
    opts: { system: string; content: Anthropic.Beta.BetaContentBlockParam[]; schema: S; effort: AiEffort; maxTokens?: number }
  ): Promise<z.infer<S> | null> {
    try {
      const message = await call.client.beta.messages.create({
        model: this.model,
        max_tokens: opts.maxTokens ?? 8000,
        system: opts.system,
        messages: [{ role: "user", content: opts.content }],
        output_config: { effort: opts.effort, format: betaZodOutputFormat(opts.schema) },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default"
      });
      call.add(message);
      if (message.stop_reason === "refusal") {
        await call.end("refusal");
        return null;
      }
      const text = message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      const parsed = message.stop_reason === "end_turn" ? opts.schema.safeParse(tryJson(text)) : null;
      if (!parsed?.success) {
        this.logger.warn(`structured answer unusable (stop_reason ${message.stop_reason})`);
        await call.end("invalid");
        return null;
      }
      await call.end("ok");
      return parsed.data;
    } catch (err) {
      this.logger.error(`Claude request failed: ${(err as Error).message}`);
      await call.fail(err);
      return null;
    }
  }

  /* -------------------------------- limits -------------------------------- */

  usedThisMonth(userId: string) {
    return this.prisma.aiUsage.count({ where: { userId, createdAt: { gte: monthStartUtc() }, outcome: { in: COUNTED } } });
  }

  async quota(userId: string) {
    const [used, plan] = await Promise.all([this.usedThisMonth(userId), this.entitlements.planForUser(userId)]);
    return { available: this.configured && plan !== "explorer", used, limit: this.monthlyLimit || null, resetsAtIso: monthStartUtc(new Date(), 1).toISOString() };
  }

  /** Today's estimated spend for everyone, re-read at most every 20 seconds. */
  private spentToday() {
    const day = new Date().toISOString().slice(0, 10);
    return this.redis.remember(`ai:spend:${day}`, 20, async () => {
      const sum = await this.prisma.aiUsage.aggregate({ where: { createdAt: { gte: new Date(`${day}T00:00:00Z`) } }, _sum: { costMicros: true } });
      return sum._sum.costMicros ?? 0;
    });
  }

  private async monthlyNotice(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { countryCode: true } });
    const numbers = emergencyNumbersFor(user?.countryCode ?? "IN").numbers.slice(0, 3).map((n) => `${n.number} (${n.label})`);
    const back = monthStartUtc(new Date(), 1).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
    return `You've used this month's ${this.monthlyLimit} AI answers. Quick answers still work, and AI answers return on ${back}. In an emergency call ${numbers.join(", ")}.`;
  }

  private async record(feature: AiFeature, userId: string | null, row: { outcome: AiOutcome; model: string | null; latencyMs: number } & TokenCounts) {
    const costMicros = estimateCostMicros(row.model, row);
    this.logger.log(`usage ${JSON.stringify({ feature, ...row, costMicros })}`);
    await this.prisma.aiUsage.create({ data: { feature, userId, ...row, costMicros } }).catch((err) => this.logger.error(`usage not recorded: ${(err as Error).message}`));
  }

  /* --------------------------------- admin --------------------------------- */

  /** Totals for the console: no user is named. */
  async report() {
    const since = new Date(Date.now() - 29 * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);
    const month = monthStartUtc();
    const [byFeature, days, today, atLimit] = await Promise.all([
      this.prisma.aiUsage.groupBy({ by: ["feature", "outcome"], where: { createdAt: { gte: month } }, _count: { _all: true }, _sum: { inputTokens: true, cacheReadTokens: true, cacheWriteTokens: true, outputTokens: true, costMicros: true }, _avg: { latencyMs: true } }),
      this.prisma.$queryRaw<{ day: string; answers: number; costMicros: number }[]>`
        SELECT to_char("createdAt", 'YYYY-MM-DD') AS day, COUNT(*)::int AS answers, COALESCE(SUM("costMicros"), 0)::float8 AS "costMicros"
        FROM "AiUsage" WHERE "createdAt" >= ${since} GROUP BY 1 ORDER BY 1`,
      this.prisma.aiUsage.aggregate({ where: { createdAt: { gte: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`) } }, _count: { _all: true }, _sum: { costMicros: true } }),
      this.monthlyLimit > 0
        ? this.prisma.$queryRaw<{ n: number }[]>`
            SELECT COUNT(*)::int AS n FROM (
              SELECT "userId" FROM "AiUsage" WHERE "createdAt" >= ${month} AND "userId" IS NOT NULL AND "outcome" IN ('ok', 'refusal')
              GROUP BY "userId" HAVING COUNT(*) >= ${this.monthlyLimit}::int
            ) t`
        : Promise.resolve([{ n: 0 }])
    ]);

    const features = new Map<string, { feature: string; answers: number; failed: number; inputTokens: number; outputTokens: number; costMicros: number; avgLatencyMs: number }>();
    for (const g of byFeature) {
      const f = features.get(g.feature) ?? { feature: g.feature, answers: 0, failed: 0, inputTokens: 0, outputTokens: 0, costMicros: 0, avgLatencyMs: 0 };
      const good = COUNTED.includes(g.outcome as AiOutcome);
      if (g.outcome === "ok") f.avgLatencyMs = Math.round(g._avg.latencyMs ?? 0);
      if (good) f.answers += g._count._all;
      else f.failed += g._count._all;
      f.inputTokens += (g._sum.inputTokens ?? 0) + (g._sum.cacheReadTokens ?? 0) + (g._sum.cacheWriteTokens ?? 0);
      f.outputTokens += g._sum.outputTokens ?? 0;
      f.costMicros += g._sum.costMicros ?? 0;
      features.set(g.feature, f);
    }
    return {
      configured: this.configured,
      model: this.model,
      limits: { hourlyPerPerson: this.hourlyLimit, monthlyPerPerson: this.monthlyLimit || null, dailySpendUsd: this.dailySpendLimitMicros ? this.dailySpendLimitMicros / 1_000_000 : null },
      today: { answers: today._count._all, costUsd: (today._sum.costMicros ?? 0) / 1_000_000 },
      month: { byFeature: [...features.values()].sort((a, b) => b.costMicros - a.costMicros).map(({ costMicros, ...f }) => ({ ...f, costUsd: costMicros / 1_000_000 })), peopleAtLimit: atLimit[0]?.n ?? 0 },
      days: days.map((d) => ({ day: d.day, answers: d.answers, costUsd: d.costMicros / 1_000_000 }))
    };
  }
}

function tryJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
