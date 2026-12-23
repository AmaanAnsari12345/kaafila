/** Car health and running costs, computed only from what the owner logged and OBD readings. */
import { interpretObd, type ObdMetric } from "./obd.js";
import type { FuelInterval } from "./enthusiast.js";

const DAY = 86_400_000;

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const round = (v: number, dp = 1) => Math.round(v * 10 ** dp) / 10 ** dp;

/* ------------------------------------------------------------------ */
/* Running costs                                                       */
/* ------------------------------------------------------------------ */

export interface CostItem {
  atIso: string;
  amountMinor: number;
  odometerKm?: number | null;
}

export interface RunningCostsInput {
  fuel: CostItem[];
  service: CostItem[];
  mods: CostItem[];
}

export interface CostMonth {
  /** YYYY-MM in the owner's time zone */
  month: string;
  fuelMinor: number;
  serviceMinor: number;
  modsMinor: number;
}

export interface RunningCosts {
  months: CostMonth[];
  fuelMinor: number;
  serviceMinor: number;
  modsMinor: number;
  /** fuel and servicing only; modifications are a choice, not a running cost */
  runningMinor: number;
  perMonthMinor: number | null;
  distanceKm: number | null;
  costPerKmMinor: number | null;
}

const monthKey = (ms: number) => new Date(ms).toISOString().slice(0, 7);

/** Last 12 calendar months. `utcOffsetMinutes` decides which month a late-night entry belongs to (default IST). */
export function runningCosts(input: RunningCostsInput, nowMs = Date.now(), utcOffsetMinutes = 330): RunningCosts {
  const shift = utcOffsetMinutes * 60_000;
  const local = new Date(nowMs + shift);
  const months: CostMonth[] = [];
  for (let i = 11; i >= 0; i--) {
    months.push({ month: monthKey(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - i, 1)), fuelMinor: 0, serviceMinor: 0, modsMinor: 0 });
  }
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const odometers: number[] = [];

  const add = (items: CostItem[], field: "fuelMinor" | "serviceMinor" | "modsMinor") => {
    for (const it of items) {
      const m = byMonth.get(monthKey(Date.parse(it.atIso) + shift));
      if (!m) continue;
      m[field] += it.amountMinor;
      if (typeof it.odometerKm === "number") odometers.push(it.odometerKm);
    }
  };
  add(input.fuel, "fuelMinor");
  add(input.service, "serviceMinor");
  add(input.mods, "modsMinor");

  const sum = (f: "fuelMinor" | "serviceMinor" | "modsMinor") => months.reduce((s, m) => s + m[f], 0);
  const fuelMinor = sum("fuelMinor");
  const serviceMinor = sum("serviceMinor");
  const runningMinor = fuelMinor + serviceMinor;
  const first = months.findIndex((m) => m.fuelMinor + m.serviceMinor > 0);
  const distance = odometers.length >= 2 ? Math.max(...odometers) - Math.min(...odometers) : null;
  return {
    months,
    fuelMinor,
    serviceMinor,
    modsMinor: sum("modsMinor"),
    runningMinor,
    perMonthMinor: first >= 0 ? Math.round(runningMinor / (12 - first)) : null,
    distanceKm: distance,
    // Under 100 km a single tank dominates and the figure would mislead.
    costPerKmMinor: distance !== null && distance >= 100 && runningMinor > 0 ? Math.round(runningMinor / distance) : null
  };
}

/* ------------------------------------------------------------------ */
/* Health                                                              */
/* ------------------------------------------------------------------ */

export interface TelemetryPoint {
  atIso: string;
  readings: Partial<Record<ObdMetric, number>>;
  dtcs: string[];
}

export interface HealthInput {
  reminders: { title: string; state: "ok" | "due_soon" | "overdue"; label: string }[];
  documents: { kind: string; state: "ok" | "expiring" | "expired" | "unknown"; daysLeft: number | null }[];
  telemetry: TelemetryPoint[];
  fuelIntervals: FuelInterval[];
  economyUnit: string;
}

export type HealthState = "good" | "watch" | "attention" | "no_data";

export interface HealthItem {
  id: "service" | "documents" | "faults" | "charging" | "cooling" | "economy";
  title: string;
  state: HealthState;
  detail: string;
}

export interface SeriesPoint {
  /** YYYY-MM-DD */
  day: string;
  value: number;
}

export interface VehicleHealth {
  /** 0-100, or null until something is tracked. Measures upkeep, not whether the car is safe. */
  upkeepScore: number | null;
  items: HealthItem[];
  charging: SeriesPoint[];
  cooling: SeriesPoint[];
  economy: { odometerKm: number; value: number }[];
}

function daily(points: { atIso: string; value: number }[]): SeriesPoint[] {
  const days = new Map<string, number[]>();
  for (const p of points) {
    const day = p.atIso.slice(0, 10);
    const list = days.get(day);
    if (list) list.push(p.value);
    else days.set(day, [p.value]);
  }
  return [...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, v]) => ({ day, value: round(median(v)!, 2) }));
}

/** Median of the last 7 days with data against the days before; needs 3 earlier days to compare. */
function shift(series: SeriesPoint[]): { recent: number; before: number } | null {
  if (!series.length) return null;
  const cutoff = Date.parse(series[series.length - 1]!.day) - 7 * DAY;
  const recent = series.filter((p) => Date.parse(p.day) > cutoff).map((p) => p.value);
  const before = series.filter((p) => Date.parse(p.day) <= cutoff).map((p) => p.value);
  if (before.length < 3) return null;
  return { recent: median(recent)!, before: median(before)! };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function vehicleHealth(input: HealthInput): VehicleHealth {
  const telemetry = [...input.telemetry].sort((a, b) => Date.parse(a.atIso) - Date.parse(b.atIso));
  const latest = telemetry[telemetry.length - 1];
  const items: HealthItem[] = [];
  let penalty = 0;

  const overdue = input.reminders.filter((r) => r.state === "overdue");
  const soon = input.reminders.filter((r) => r.state === "due_soon");
  penalty += Math.min(45, overdue.length * 15) + Math.min(15, soon.length * 5);
  items.push({
    id: "service",
    title: "Servicing",
    state: !input.reminders.length ? "no_data" : overdue.length ? "attention" : soon.length ? "watch" : "good",
    detail: !input.reminders.length
      ? "Add service reminders from your owner's manual."
      : overdue.length
        ? overdue.map((r) => `${r.title}: ${r.label}`).join("; ")
        : soon.length
          ? soon.map((r) => `${r.title}: ${r.label}`).join("; ")
          : "Nothing due."
  });

  const expired = input.documents.filter((d) => d.state === "expired");
  const expiring = input.documents.filter((d) => d.state === "expiring");
  penalty += Math.min(30, expired.length * 15) + Math.min(10, expiring.length * 5);
  items.push({
    id: "documents",
    title: "Documents",
    state: !input.documents.length ? "no_data" : expired.length ? "attention" : expiring.length ? "watch" : "good",
    detail: !input.documents.length
      ? "Add insurance, registration and pollution certificate dates."
      : expired.length
        ? `${plural(expired.length, "document")} expired.`
        : expiring.length
          ? `${plural(expiring.length, "document")} expiring within 30 days.`
          : "All in date."
  });

  const dtcs = latest?.dtcs ?? [];
  const alerts = latest ? interpretObd(latest.readings, []).filter((f) => f.level === "alert") : [];
  penalty += Math.min(20, dtcs.length * 10) + (alerts.length ? 20 : 0);
  items.push({
    id: "faults",
    title: "Fault codes",
    state: !latest ? "no_data" : dtcs.length || alerts.length ? "attention" : "good",
    detail: !latest ? "Connect an OBD-II adapter to read them." : dtcs.length || alerts.length ? [...alerts.map((a) => a.message), dtcs.length ? `Stored: ${dtcs.join(", ")}.` : ""].filter(Boolean).join(" ") : "No codes in the last OBD reading."
  });

  // Charging voltage is only comparable with the engine running.
  const charging = daily(telemetry.flatMap((t) => (typeof t.readings.voltage === "number" && (t.readings.rpm ?? 0) > 400 ? [{ atIso: t.atIso, value: t.readings.voltage }] : [])));
  const chargeShift = shift(charging);
  const chargeDrop = chargeShift ? chargeShift.before - chargeShift.recent : 0;
  if (chargeDrop >= 0.5) penalty += 5;
  items.push({
    id: "charging",
    title: "Battery and charging",
    state: !charging.length ? "no_data" : chargeDrop >= 0.5 ? "watch" : "good",
    detail: !charging.length
      ? "Needs OBD readings with the engine running."
      : !chargeShift
        ? `${charging[charging.length - 1]!.value} V at the last reading. A trend needs a few more days.`
        : chargeDrop >= 0.5
          ? `Running voltage fell from ${round(chargeShift.before)} V to ${round(chargeShift.recent)} V. Some cars vary this on purpose; a battery test settles it.`
          : `Steady at about ${round(chargeShift.recent)} V.`
  });

  // Below 70 °C the engine is still warming up.
  const cooling = daily(telemetry.flatMap((t) => (typeof t.readings.coolantC === "number" && t.readings.coolantC >= 70 ? [{ atIso: t.atIso, value: t.readings.coolantC }] : [])));
  const coolShift = shift(cooling);
  const coolRise = coolShift ? coolShift.recent - coolShift.before : 0;
  if (coolRise >= 8) penalty += 5;
  items.push({
    id: "cooling",
    title: "Engine temperature",
    state: !cooling.length ? "no_data" : coolRise >= 8 ? "watch" : "good",
    detail: !cooling.length
      ? "Needs OBD readings from a warm engine."
      : !coolShift
        ? `${Math.round(cooling[cooling.length - 1]!.value)}°C at the last warm reading. A trend needs a few more days.`
        : coolRise >= 8
          ? `Running about ${Math.round(coolRise)}°C warmer than before. Check the coolant level when the engine is cold.`
          : `Steady at about ${Math.round(coolShift.recent)}°C.`
  });

  const intervals = [...input.fuelIntervals];
  const last = intervals[intervals.length - 1];
  const baseline = intervals.length >= 4 ? median(intervals.slice(0, -1).map((i) => i.economy)) : null;
  const drop = last && baseline ? (baseline - last.economy) / baseline : 0;
  if (drop >= 0.15) penalty += 5;
  let odo = 0;
  items.push({
    id: "economy",
    title: "Fuel economy",
    state: !last ? "no_data" : drop >= 0.15 ? "watch" : "good",
    detail: !last
      ? "Log two full-tank fills to measure it."
      : !baseline
        ? `${last.economy} ${input.economyUnit} on the last tank. A trend needs four measured tanks.`
        : drop >= 0.15
          ? `Last tank was ${Math.round(drop * 100)}% below your usual ${round(baseline)} ${input.economyUnit}. Check tyre pressure first; load, traffic and AC also count.`
          : `${last.economy} ${input.economyUnit}, in line with your usual ${round(baseline)}.`
  });

  const tracked = items.some((i) => i.state !== "no_data");
  return {
    upkeepScore: tracked ? Math.max(0, 100 - penalty) : null,
    items,
    charging,
    cooling,
    economy: intervals.map((i) => ({ odometerKm: (odo += i.distanceKm), value: i.economy }))
  };
}
