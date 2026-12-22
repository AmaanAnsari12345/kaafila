"use client";

import Link from "next/link";
import { AlertTriangle, CheckCircle2, CircleDashed, Eye, HeartPulse, IndianRupee } from "lucide-react";
import type { HealthState, RunningCosts, VehicleHealth } from "@kaafila/shared";
import { api } from "@/lib/api";
import { useLoad } from "@/lib/hooks";
import { MovingNotice, useMovingLock } from "@/lib/parked";
import { cn, inr } from "@/lib/utils";
import { ColumnChart, LineChart } from "@/components/charts/charts";
import { Card, CardTitle, Empty, Notice } from "@/components/ui/field";

interface CarHealth {
  vehicleId: string;
  name: string;
  economyUnit: string;
  health: VehicleHealth;
  costs: RunningCosts;
}

const STATE: Record<HealthState, { label: string; icon: typeof Eye; className: string }> = {
  good: { label: "OK", icon: CheckCircle2, className: "text-emerald-300" },
  watch: { label: "Watch", icon: Eye, className: "text-amber-300" },
  attention: { label: "Needs attention", icon: AlertTriangle, className: "text-rose-300" },
  no_data: { label: "No data yet", icon: CircleDashed, className: "text-muted-foreground" }
};

const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const rupees = (minor: number) => `₹${Math.round(minor / 100).toLocaleString("en-IN")}`;
const compact = (minor: number) => `₹${new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 }).format(minor / 100)}`;

function useCarHealth(vehicleId: string) {
  return useLoad<CarHealth>(() => api.get(`/garage/vehicles/${vehicleId}/health`), [vehicleId]);
}

export function HealthPanel({ vehicleId }: { vehicleId: string }) {
  const { data, error } = useCarHealth(vehicleId);
  const { locked, unlock } = useMovingLock();
  if (locked) return <MovingNotice onPassenger={unlock} />;
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <Card><p className="text-sm text-muted-foreground">Loading…</p></Card>;
  const { health: h, economyUnit } = data;
  const charts = [
    h.charging.length > 1 ? <LineChart key="v" title="Charging voltage, engine running" points={h.charging.map((p) => ({ label: day(p.day), value: p.value }))} format={(v) => `${v.toFixed(1)} V`} xName="Day" valueName="Voltage" /> : null,
    h.cooling.length > 1 ? <LineChart key="t" title="Engine temperature, warm" points={h.cooling.map((p) => ({ label: day(p.day), value: p.value }))} format={(v) => `${Math.round(v)}°C`} xName="Day" valueName="Temperature" /> : null,
    h.economy.length > 1 ? <LineChart key="e" title={`Fuel economy per tank (${economyUnit})`} points={h.economy.map((p, i) => ({ label: `Tank ${i + 1}`, value: p.value }))} format={(v) => `${v.toFixed(1)} ${economyUnit}`} tick={(v) => v.toFixed(0)} xName="Tank" valueName="Economy" /> : null
  ].filter(Boolean);

  return (
    <div className="grid gap-3">
      <Card>
        <CardTitle eyebrow="Car health" title="Upkeep and trends" right={<HeartPulse className="h-4 w-4 text-primary" />} />
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <div>
            <p className="text-xs text-muted-foreground">Upkeep score</p>
            <p className="text-3xl font-semibold">{h.upkeepScore === null ? "—" : `${h.upkeepScore} / 100`}</p>
          </div>
          <p className="max-w-md text-xs text-muted-foreground">Counts what&apos;s overdue, expired or changing in what you&apos;ve logged. It&apos;s for information only and doesn&apos;t say whether the car is safe to drive.</p>
        </div>
        <ul className="mt-4 grid gap-2 sm:grid-cols-2">
          {h.items.map((i) => {
            const s = STATE[i.state];
            return (
              <li key={i.id} className="rounded-lg bg-white/[0.04] p-3 text-sm">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{i.title}</span>
                  <span className={cn("flex items-center gap-1 text-xs", s.className)}>
                    <s.icon className="h-3.5 w-3.5" /> {s.label}
                  </span>
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">{i.detail}</span>
              </li>
            );
          })}
        </ul>
      </Card>
      {charts.length ? (
        <Card>
          <div className="grid gap-6 xl:grid-cols-2">{charts}</div>
        </Card>
      ) : null}
      <Link href={`/mechanic?vehicle=${vehicleId}`} className="text-center text-xs text-muted-foreground underline">
        Something feels wrong? Ask the AI Mechanic
      </Link>
    </div>
  );
}

export function CostsPanel({ vehicleId }: { vehicleId: string }) {
  const { data, error } = useCarHealth(vehicleId);
  const { locked, unlock } = useMovingLock();
  if (locked) return <MovingNotice onPassenger={unlock} />;
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <Card><p className="text-sm text-muted-foreground">Loading…</p></Card>;
  const c = data.costs;
  const monthName = (m: string, style: "short" | "long") => new Date(`${m}-01T00:00:00`).toLocaleDateString(undefined, style === "short" ? { month: "short" } : { month: "long", year: "numeric" });
  const empty = c.runningMinor + c.modsMinor === 0;

  return (
    <Card>
      <CardTitle eyebrow="Running costs" title="Last 12 months" right={<IndianRupee className="h-4 w-4 text-primary" />} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Average per month", c.perMonthMinor === null ? "—" : rupees(c.perMonthMinor)],
          ["Cost per km", c.costPerKmMinor === null ? "—" : inr(c.costPerKmMinor)],
          ["Fuel and servicing", rupees(c.runningMinor)],
          ["Modifications", rupees(c.modsMinor)]
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-white/[0.04] p-3">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="mt-1 text-lg font-semibold">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-5">
        {empty ? (
          <Empty>Log fill-ups and services to see what this car costs to run.</Empty>
        ) : (
          <ColumnChart
            title="Spend per month"
            series={["Fuel", "Servicing", "Modifications"]}
            rows={c.months.map((m) => ({ label: monthName(m.month, "long"), short: monthName(m.month, "short"), values: [m.fuelMinor, m.serviceMinor, m.modsMinor] }))}
            format={rupees}
            tick={compact}
            xName="Month"
          />
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        From your fuel log, service log and build sheet. Per month and per km count fuel and servicing only; insurance, tax, loan and tolls aren&apos;t included. Cost per km appears after 100 km of odometer readings.
      </p>
    </Card>
  );
}
