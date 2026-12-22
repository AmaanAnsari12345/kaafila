import { ForbiddenException, Injectable } from "@nestjs/common";
import { FEATURE_REGISTRY, featureDef, isFeatureOn } from "@kaafila/shared";
import { PrismaService } from "../../shared/prisma/prisma.service";
import { RedisService } from "../../shared/redis/redis.service";

type FlagRow = { key: string; enabled: boolean; rolloutPct: number };

/**
 * Feature flags for one person. Registry defaults apply until an admin saves an override; a
 * stable hash of (key, userId) decides percentage rollouts, the same function the web app uses.
 */
@Injectable()
export class FlagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService
  ) {}

  private rows() {
    return this.redis.remember<FlagRow[]>("flags:all", 30, () => this.prisma.featureFlag.findMany({ select: { key: true, enabled: true, rolloutPct: true } }));
  }

  async all(userId: string): Promise<Record<string, boolean>> {
    const rows = await this.rows();
    const overrides = new Map(rows.map((r) => [r.key, r]));
    const result: Record<string, boolean> = {};
    for (const def of FEATURE_REGISTRY) {
      const o = overrides.get(def.key);
      result[def.key] = isFeatureOn(o?.enabled ?? def.defaultEnabled, o?.rolloutPct ?? def.defaultRolloutPct, def.key, userId);
    }
    for (const r of rows) if (!(r.key in result)) result[r.key] = isFeatureOn(r.enabled, r.rolloutPct, r.key, userId);
    return result;
  }

  /** Server-side switch: turning a flag off in the console stops the endpoint, not just the button. */
  async require(key: string, userId: string) {
    if (!(await this.all(userId))[key]) throw new ForbiddenException(`${featureDef(key)?.name ?? "This feature"} isn't switched on for your account yet`);
  }
}
