import { test } from "node:test";
import assert from "node:assert/strict";
import { runningCosts, vehicleHealth, type HealthInput, type TelemetryPoint } from "../health.js";

const NOW = Date.parse("2026-12-23T06:00:00Z");

test("running costs group by local month and leave modifications out of the total", () => {
  const r = runningCosts(
    {
      fuel: [
        { atIso: "2026-11-10T06:00:00Z", amountMinor: 400_000, odometerKm: 10_000 },
        // 00:30 IST on 1 December is still 30 November in UTC
        { atIso: "2026-11-30T19:00:00Z", amountMinor: 300_000, odometerKm: 10_600 },
        // older than 12 months
        { atIso: "2025-06-01T00:00:00Z", amountMinor: 999_999, odometerKm: 100 }
      ],
      service: [{ atIso: "2026-12-05T06:00:00Z", amountMinor: 500_000, odometerKm: 11_000 }],
      mods: [{ atIso: "2026-12-06T06:00:00Z", amountMinor: 2_000_000 }]
    },
    NOW
  );
  assert.equal(r.months.length, 12);
  assert.equal(r.months[0]!.month, "2026-01");
  assert.equal(r.months[11]!.month, "2026-12");
  assert.equal(r.months[10]!.fuelMinor, 400_000);
  assert.equal(r.months[11]!.fuelMinor, 300_000);
  assert.equal(r.runningMinor, 1_200_000);
  assert.equal(r.modsMinor, 2_000_000);
  assert.equal(r.perMonthMinor, 600_000); // November and December
  assert.equal(r.distanceKm, 1000);
  assert.equal(r.costPerKmMinor, 1200);
});

test("cost per km stays blank until there is enough distance", () => {
  const r = runningCosts({ fuel: [{ atIso: "2026-12-01T06:00:00Z", amountMinor: 400_000, odometerKm: 500 }], service: [], mods: [] }, NOW);
  assert.equal(r.distanceKm, null);
  assert.equal(r.costPerKmMinor, null);
  const empty = runningCosts({ fuel: [], service: [], mods: [] }, NOW);
  assert.equal(empty.perMonthMinor, null);
});

const blank: HealthInput = { reminders: [], documents: [], telemetry: [], fuelIntervals: [], economyUnit: "km/L" };
const day = (n: number) => new Date(Date.parse("2026-12-01T06:00:00Z") + n * 86_400_000).toISOString();

test("no data gives no score instead of a perfect one", () => {
  const h = vehicleHealth(blank);
  assert.equal(h.upkeepScore, null);
  assert.ok(h.items.every((i) => i.state === "no_data"));
});

test("overdue service, expired papers and fault codes lower the score", () => {
  const h = vehicleHealth({
    ...blank,
    reminders: [{ title: "Engine oil", state: "overdue", label: "Overdue by 12 days" }],
    documents: [{ kind: "insurance", state: "expired", daysLeft: -3 }],
    telemetry: [{ atIso: day(0), readings: { rpm: 800, voltage: 14.1 }, dtcs: ["P0301"] }]
  });
  assert.equal(h.upkeepScore, 60); // 15 + 15 + 10
  assert.equal(h.items.find((i) => i.id === "faults")!.state, "attention");
});

test("a falling charging voltage and a warmer engine are flagged; engine-off readings are ignored", () => {
  const telemetry: TelemetryPoint[] = [];
  for (let i = 0; i < 10; i++) telemetry.push({ atIso: day(i), readings: { rpm: 900, voltage: 14.2, coolantC: 88 }, dtcs: [] });
  for (let i = 10; i < 18; i++) {
    telemetry.push({ atIso: day(i), readings: { rpm: 900, voltage: 13.4, coolantC: 99 }, dtcs: [] });
    telemetry.push({ atIso: day(i), readings: { rpm: 0, voltage: 12.1, coolantC: 30 }, dtcs: [] });
  }
  const h = vehicleHealth({ ...blank, telemetry });
  assert.equal(h.items.find((i) => i.id === "charging")!.state, "watch");
  assert.equal(h.items.find((i) => i.id === "cooling")!.state, "watch");
  assert.equal(h.charging[h.charging.length - 1]!.value, 13.4);
});

test("a sudden mileage drop is compared with the owner's own usual figure", () => {
  const iv = (economy: number, i: number) => ({ fromId: `${i}`, toId: `${i + 1}`, distanceKm: 500, quantity: 500 / economy, economy, costMinor: 100_000, costPerKmMinor: 200 });
  const fuelIntervals = [15, 15.2, 14.8, 15, 12].map(iv) as unknown as HealthInput["fuelIntervals"];
  const h = vehicleHealth({ ...blank, fuelIntervals });
  const e = h.items.find((i) => i.id === "economy")!;
  assert.equal(e.state, "watch");
  assert.match(e.detail, /20% below/);
  assert.equal(h.economy.length, 5);
});
