import { test } from "node:test";
import assert from "node:assert/strict";
import { checkScan, parseTripText, tripTimeline, validDay } from "../ai.js";

const NOW = Date.parse("2026-12-23T06:00:00Z"); // 11:30 IST, Wednesday
const IST = 330;

test("dates are real calendar days", () => {
  assert.ok(validDay("2026-02-28"));
  assert.ok(!validDay("2026-02-30"));
  assert.ok(!validDay("28/02/2026"));
  assert.ok(!validDay(null));
});

test("fuel bill arithmetic is checked, not corrected", () => {
  const ok = checkScan("fuel_bill", { quantity: 30, unit: "L", pricePerUnit: 100, totalAmount: 3000, date: "2026-12-20", station: "HP", odometerKm: null }, { nowMs: NOW });
  assert.deepEqual(ok, []);
  const off = checkScan("fuel_bill", { quantity: 30, unit: "L", pricePerUnit: 100, totalAmount: 8000, date: "2027-01-20", station: null, odometerKm: 900 }, { nowMs: NOW, odometerKm: 1000 });
  assert.equal(off.length, 3);
});

test("documents warn when expired or unreadable", () => {
  assert.match(checkScan("document", { kind: "insurance", number: null, issuer: null, expiresOn: "2026-12-01" }, { nowMs: NOW })[0]!, /expired/);
  assert.match(checkScan("document", { kind: "insurance", number: null, issuer: null, expiresOn: null }, { nowMs: NOW })[0]!, /Couldn't find/);
});

test("invoice lines above the total are flagged, tax on top is not", () => {
  const base = { title: "Service", date: "2026-12-01", vendor: null, odometerKm: null };
  assert.deepEqual(checkScan("service_invoice", { ...base, totalAmount: 1180, items: [{ description: "Oil", amount: 1000 }] }, { nowMs: NOW }), []);
  assert.equal(checkScan("service_invoice", { ...base, totalAmount: 900, items: [{ description: "Oil", amount: 1000 }] }, { nowMs: NOW }).length, 1);
});

test("trip text is understood without AI", () => {
  const t = parseTripText("Drive from Mumbai to Goa via Pune and Kolhapur tomorrow at 6am with 4 cars", NOW, IST);
  assert.equal(t.origin, "Mumbai");
  assert.equal(t.destination, "Goa");
  assert.deepEqual(t.stops, ["Pune", "Kolhapur"]);
  assert.equal(t.departLocal, "2026-12-24T06:00");
  assert.equal(t.cars, 4);

  const plain = parseTripText("Bengaluru to Mysuru", NOW, IST);
  assert.equal(plain.origin, "Bengaluru");
  assert.equal(plain.destination, "Mysuru");
  assert.equal(plain.departLocal, null);

  assert.equal(parseTripText("New Delhi to Jaipur 5 am", NOW, IST).departLocal, "2026-12-24T05:00"); // 5 am has passed today
  assert.equal(parseTripText("New Delhi to Jaipur today at 4:30 pm", NOW, IST).departLocal, "2026-12-23T16:30");

  const none = parseTripText("somewhere nice in the hills", NOW, IST);
  assert.equal(none.destination, null);
});

test("timeline adds a break every two hours and rests at stops", () => {
  const t = tripTimeline(
    [
      { from: "A", to: "B", distanceMeters: 200_000, durationSeconds: 3 * 3600 },
      { from: "B", to: "C", distanceMeters: 50_000, durationSeconds: 3600 }
    ],
    "2026-12-24T00:30:00Z"
  );
  assert.deepEqual(t.events.map((e) => e.type), ["depart", "break", "arrive_stop", "arrive"]);
  assert.equal(t.events[1]!.offsetSeconds, 2 * 3600);
  assert.equal(t.events[2]!.offsetSeconds, 3 * 3600 + 900);
  assert.equal(t.totalSeconds, 4 * 3600 + 900 + 1800);
  assert.equal(t.events[0]!.atIso, "2026-12-24T00:30:00.000Z");
  assert.equal(t.longDay, false);
  assert.equal(tripTimeline([{ from: "A", to: "B", distanceMeters: 1, durationSeconds: 9 * 3600 }], null).longDay, true);
});
