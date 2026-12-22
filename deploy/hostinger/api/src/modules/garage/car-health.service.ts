import { Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import type { Prisma } from "@prisma/client";
import { documentStatus, fuelEconomy, fuelUnits, reminderStatus, runningCosts, vehicleHealth, type ObdMetric, type RunningCosts, type VehicleHealth } from "@kaafila/shared";
import { PrismaService } from "../../shared/prisma/prisma.service";
import type { AuthenticatedUser } from "../auth/auth.service";
import { CurrentUser } from "../auth/current-user.decorator";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard";

const TREND_DAYS = 90;

export interface CarHealth {
  vehicleId: string;
  name: string;
  economyUnit: string;
  health: VehicleHealth;
  costs: RunningCosts;
}

const since = (days: number) => new Date(Date.now() - days * 86_400_000);
/** Everything a car's health and cost figures are computed from. */
const include = () =>
  ({
    reminders: true,
    documents: true,
    fuelLogs: { orderBy: { odometerKm: "desc" }, take: 500 },
    maintenance: { where: { performedAt: { gte: since(400) } } },
    mods: true,
    telemetrySamples: { where: { capturedAt: { gte: since(TREND_DAYS) } }, orderBy: { capturedAt: "desc" }, take: 5000, select: { readings: true, dtcs: true, capturedAt: true } }
  }) satisfies Prisma.VehicleInclude;

type Loaded = Prisma.VehicleGetPayload<{ include: ReturnType<typeof include> }>;

@Injectable()
export class CarHealthService {
  constructor(private readonly prisma: PrismaService) {}

  async forVehicle(userId: string, vehicleId: string): Promise<CarHealth> {
    const v = await this.prisma.vehicle.findUnique({ where: { id: vehicleId }, include: include() });
    if (!v) throw new NotFoundException("Vehicle not found");
    if (v.userId !== userId) throw new ForbiddenException("Not your vehicle");
    return this.compute(v);
  }

  async forOwner(userId: string): Promise<CarHealth[]> {
    const vehicles = await this.prisma.vehicle.findMany({ where: { userId }, include: include(), orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], take: 10 });
    return vehicles.map((v) => this.compute(v));
  }

  private compute(v: Loaded): CarHealth {
    const { economyUnit } = fuelUnits(v.fuelType);
    const economy = fuelEconomy(v.fuelLogs.map((f) => ({ id: f.id, filledAtIso: f.filledAt.toISOString(), odometerKm: f.odometerKm, quantity: f.quantity, totalCostMinor: f.totalCostMinor, isFullTank: f.isFullTank })));
    return {
      vehicleId: v.id,
      name: v.name,
      economyUnit,
      health: vehicleHealth({
        reminders: v.reminders.map((r) => {
          const s = reminderStatus({ dueAtIso: r.dueAt?.toISOString(), dueOdometerKm: r.dueOdometerKm }, v.odometerKm);
          return { title: r.title, state: s.state, label: s.label };
        }),
        documents: v.documents.map((d) => ({ kind: d.kind, ...documentStatus(d.expiresAt?.toISOString()) })),
        telemetry: v.telemetrySamples.map((t) => ({ atIso: t.capturedAt.toISOString(), readings: t.readings as Partial<Record<ObdMetric, number>>, dtcs: t.dtcs })),
        fuelIntervals: economy.intervals,
        economyUnit
      }),
      costs: runningCosts({
        fuel: v.fuelLogs.map((f) => ({ atIso: f.filledAt.toISOString(), amountMinor: f.totalCostMinor, odometerKm: f.odometerKm })),
        service: v.maintenance.map((m) => ({ atIso: m.performedAt.toISOString(), amountMinor: m.costMinor ?? 0, odometerKm: m.odometerKm })),
        mods: v.mods.map((m) => ({ atIso: (m.installedAt ?? m.createdAt).toISOString(), amountMinor: m.costMinor ?? 0 }))
      })
    };
  }
}

@ApiTags("garage")
@ApiBearerAuth()
@UseGuards(SupabaseAuthGuard)
@Controller("garage/vehicles/:id/health")
export class CarHealthController {
  constructor(private readonly svc: CarHealthService) {}

  @Get()
  get(@CurrentUser() user: AuthenticatedUser, @Param("id") id: string) {
    return this.svc.forVehicle(user.id, id);
  }
}
