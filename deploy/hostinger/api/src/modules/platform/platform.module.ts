import { Controller, Get, Module, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { FEATURE_REGISTRY, PLAN_CARDS } from "@kaafila/shared";
import { PrismaService } from "../../shared/prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.service";
import { CurrentUser } from "../auth/current-user.decorator";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard";
import { FlagsService } from "../core/flags.service";

@ApiTags("platform")
@Controller("platform")
export class PlatformController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly featureFlags: FlagsService
  ) {}

  @Get("plans")
  plans() {
    return PLAN_CARDS;
  }

  /** Public roadmap: what's live, in beta and planned. */
  @Get("features")
  features() {
    return FEATURE_REGISTRY.map(({ key, name, description, stage, target }) => ({ key, name, description, stage, target }));
  }

  @Get("announcements")
  announcements(@Query("country") country?: string) {
    const now = new Date();
    return this.prisma.announcement.findMany({
      where: {
        startsAt: { lte: now },
        OR: [{ endsAt: null }, { endsAt: { gt: now } }],
        AND: [{ OR: [{ countryCode: null }, ...(country ? [{ countryCode: country.toUpperCase().slice(0, 2) }] : [])] }]
      },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, title: true, body: true, severity: true, createdAt: true }
    });
  }

  /** Flags evaluated for the caller. */
  @Get("flags")
  @ApiBearerAuth()
  @UseGuards(SupabaseAuthGuard)
  flags(@CurrentUser() user: AuthenticatedUser) {
    return this.featureFlags.all(user.id);
  }
}

@Module({ controllers: [PlatformController] })
export class PlatformModule {}
