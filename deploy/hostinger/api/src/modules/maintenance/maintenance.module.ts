import { Controller, Injectable, Logger, Module, OnModuleDestroy, OnModuleInit, Post, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { PLAN_LIMITS } from "@kaafila/shared";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { RedisService } from "../../shared/redis/redis.service";
import { AuditService } from "../../shared/audit/audit.service";
import type { AuthenticatedUser } from "../auth/auth.service";
import { AdminGuard } from "../auth/admin.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard";

export interface RetentionReport {
  /** Monthly LocationPing partitions created ahead of time in this run. */
  partitionsCreated: string[];
  /** Whole months dropped because every row in them is past the longest plan window. */
  partitionsDropped: string[];
  explorerPings: number;
  drivePings: number;
  fleetPings: number;
  shareLinks: number;
  pairings: number;
  webhookEvents: number;
  roadReports: number;
  assistantMessages: number;
  aiUsage: number;
  durationMs: number;
}

const BATCH = 5000;
const MAX_BATCHES_PER_STEP = 40; // caps one run at ~200k rows per step to keep locks short
/** Months of LocationPing partitions kept ready ahead of the current month. */
const PARTITION_MONTHS_AHEAD = 3;
const PARTITION_NAME = /^LocationPing_p(\d{4})_(\d{2})$/;

/** First instant (UTC) of the month `offset` months from `at`. */
export function monthStartUtc(at: Date, offset = 0): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + offset, 1));
}

/**
 * Partitions whose whole month ends on or before `cutoff` hold only rows past every plan's
 * window, so they can be dropped instead of deleted row by row. Names that are not monthly
 * partitions (the default partition, anything hand-made) are never returned.
 */
export function expiredPartitions(names: string[], cutoff: Date): string[] {
  return names.filter((name) => {
    const m = PARTITION_NAME.exec(name);
    if (!m) return false;
    // The name's month is 1-based and Date.UTC months are 0-based, so this is the next month's first day.
    const monthEnd = new Date(Date.UTC(Number(m[1]), Number(m[2]), 1));
    return monthEnd.getTime() <= cutoff.getTime();
  });
}

/**
 * Data retention. Location history is kept only as long as each car's plan allows
 * (Explorer 7 days, Drive 365 days, Fleet 730 days); operational leftovers are purged.
 * Runs hourly on one replica at a time (Redis lock); deletes in small batches.
 *
 * LocationPing is partitioned by month (migration 202611300001). Each run also creates the
 * next months' partitions and drops months older than the longest plan window; the per-plan
 * row deletes only touch the months that can still hold expired rows.
 */
@Injectable()
export class RetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionService.name);
  private timer?: NodeJS.Timeout;
  private firstRun?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly config: ConfigService
  ) {}

  onModuleInit() {
    if (this.config.get<string>("RETENTION_ENABLED") === "false") return;
    const minutes = Number(this.config.get<string>("RETENTION_INTERVAL_MINUTES") ?? 60) || 60;
    this.firstRun = setTimeout(() => void this.runScheduled(), 60_000);
    this.timer = setInterval(() => void this.runScheduled(), minutes * 60_000);
    this.timer.unref?.();
    this.firstRun.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.firstRun) clearTimeout(this.firstRun);
  }

  private async runScheduled() {
    const locked = await this.redis.throttle("lock:retention", 50 * 60_000).catch(() => false);
    if (!locked) return;
    try {
      const report = await this.run();
      this.logger.log(`retention: ${JSON.stringify(report)}`);
    } catch (err) {
      this.logger.error(`retention failed: ${(err as Error).message}`);
    }
  }

  private async batched(sql: () => Promise<number>) {
    let total = 0;
    for (let i = 0; i < MAX_BATCHES_PER_STEP; i++) {
      const n = await sql();
      total += n;
      if (n < BATCH) break;
    }
    return total;
  }

  /**
   * Creates this month's and the next PARTITION_MONTHS_AHEAD months' partitions (pings for a
   * month without one land in the default partition until it exists), then drops months that
   * ended more than `maxDays` ago.
   */
  async maintainPingPartitions(maxDays: number, now = new Date()) {
    const created: string[] = [];
    for (let i = 0; i <= PARTITION_MONTHS_AHEAD; i++) {
      const month = monthStartUtc(now, i);
      const rows = await this.prisma.$queryRaw<{ created: boolean }[]>`
        SELECT "kaafila_ensure_location_ping_partition"(${month.toISOString().slice(0, 10)}::date) AS created`;
      if (rows[0]?.created) created.push(`LocationPing_p${month.toISOString().slice(0, 7).replace("-", "_")}`);
    }

    const children = await this.prisma.$queryRaw<{ name: string }[]>`
      SELECT c.relname AS name FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid
      WHERE i.inhparent = '"LocationPing"'::regclass`;
    const dropped = expiredPartitions(
      children.map((c) => c.name),
      new Date(now.getTime() - maxDays * 86_400_000)
    );
    for (const name of dropped) {
      // Name comes from pg_class and matched PARTITION_NAME (letters, digits, underscore only).
      await this.prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "${name}"`);
    }
    return { created, dropped };
  }

  async run(actorId = "system"): Promise<RetentionReport> {
    const started = Date.now();
    const explorerDays = PLAN_LIMITS.explorer.historyDays;
    const driveDays = PLAN_LIMITS.drive.historyDays;
    const fleetDays = PLAN_LIMITS.fleet.historyDays;
    const longestDays = Math.max(...Object.values(PLAN_LIMITS).map((p) => p.historyDays));

    const partitions = await this.maintainPingPartitions(longestDays);

    // Row-level deletes for months that are only partly expired. The outer "capturedAt" bound
    // lets Postgres skip every partition newer than the cutoff. Timestamps are stored as UTC.
    // Cars without an active paid seat: Explorer window.
    const explorerPings = await this.batched(() =>
      this.prisma.$executeRaw`
        DELETE FROM "LocationPing"
        WHERE "capturedAt" < (NOW() AT TIME ZONE 'UTC') - make_interval(days => ${explorerDays}::int)
          AND ("id", "capturedAt") IN (
            SELECT lp."id", lp."capturedAt" FROM "LocationPing" lp
            WHERE lp."capturedAt" < (NOW() AT TIME ZONE 'UTC') - make_interval(days => ${explorerDays}::int)
              AND NOT EXISTS (
                SELECT 1 FROM "SubscriptionSeat" s JOIN "Subscription" sub ON sub."id" = s."subscriptionId"
                WHERE s."vehicleId" = lp."vehicleId" AND sub."status" = 'active'
              )
            LIMIT ${BATCH}
          )`
    );
    // Drive cars: 365 days. Fleet cars: 730 days.
    const drivePings = await this.batched(() =>
      this.prisma.$executeRaw`
        DELETE FROM "LocationPing"
        WHERE "capturedAt" < (NOW() AT TIME ZONE 'UTC') - make_interval(days => ${driveDays}::int)
          AND ("id", "capturedAt") IN (
            SELECT lp."id", lp."capturedAt" FROM "LocationPing" lp
            WHERE lp."capturedAt" < (NOW() AT TIME ZONE 'UTC') - make_interval(days => ${driveDays}::int)
              AND NOT EXISTS (
                SELECT 1 FROM "SubscriptionSeat" s JOIN "Subscription" sub ON sub."id" = s."subscriptionId"
                WHERE s."vehicleId" = lp."vehicleId" AND sub."status" = 'active' AND sub."plan" = 'fleet'
              )
            LIMIT ${BATCH}
          )`
    );
    const fleetPings = await this.batched(() =>
      this.prisma.$executeRaw`
        DELETE FROM "LocationPing"
        WHERE "capturedAt" < (NOW() AT TIME ZONE 'UTC') - make_interval(days => ${fleetDays}::int)
          AND ("id", "capturedAt") IN (
            SELECT "id", "capturedAt" FROM "LocationPing"
            WHERE "capturedAt" < (NOW() AT TIME ZONE 'UTC') - make_interval(days => ${fleetDays}::int)
            LIMIT ${BATCH}
          )`
    );

    const day = 86_400_000;
    const now = Date.now();
    const [shareLinks, pairings, webhookEvents, roadReports, assistantMessages, aiUsage] = await Promise.all([
      this.prisma.shareLink.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date(now - 30 * day) } }, { revokedAt: { lt: new Date(now - 30 * day) } }] } }),
      this.prisma.devicePairing.deleteMany({ where: { expiresAt: { lt: new Date(now - day) } } }),
      this.prisma.webhookEvent.deleteMany({ where: { receivedAt: { lt: new Date(now - 90 * day) } } }),
      this.prisma.roadReport.deleteMany({ where: { expiresAt: { lt: new Date(now - 30 * day) } } }),
      this.prisma.assistantMessage.deleteMany({ where: { createdAt: { lt: new Date(now - 90 * day) } } }),
      this.prisma.aiUsage.deleteMany({ where: { createdAt: { lt: new Date(now - 400 * day) } } })
    ]);

    const report: RetentionReport = {
      partitionsCreated: partitions.created,
      partitionsDropped: partitions.dropped,
      explorerPings,
      drivePings,
      fleetPings,
      shareLinks: shareLinks.count,
      pairings: pairings.count,
      webhookEvents: webhookEvents.count,
      roadReports: roadReports.count,
      assistantMessages: assistantMessages.count,
      aiUsage: aiUsage.count,
      durationMs: Date.now() - started
    };
    await this.audit.record(actorId, "retention.run", "platform", "retention", report as unknown as Record<string, unknown>);
    return report;
  }
}

@ApiTags("admin")
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard, AdminGuard)
@Controller("admin/maintenance")
export class MaintenanceController {
  constructor(private readonly retention: RetentionService) {}

  /** Run retention now (normally hourly). */
  @Post("retention")
  run(@CurrentUser() user: AuthenticatedUser) {
    return this.retention.run(user.id);
  }
}

@Module({
  controllers: [MaintenanceController],
  providers: [RetentionService],
  exports: [RetentionService]
})
export class MaintenanceModule {}
