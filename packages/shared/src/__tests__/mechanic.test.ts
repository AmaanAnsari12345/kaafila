import { test } from "node:test";
import assert from "node:assert/strict";
import { applySafetyFloor, decodeDtc, rulesMechanicReport, safetyFloor, type MechanicReport } from "../mechanic.js";
import { ROADSIDE_GUIDES } from "../roadside.js";

test("fault codes decode by structure and never invent a meaning", () => {
  const misfire = decodeDtc("p0302")!;
  assert.equal(misfire.code, "P0302");
  assert.equal(misfire.title, "Cylinder 2 misfire");
  assert.equal(misfire.scope, "generic");

  const maker = decodeDtc("P1234")!;
  assert.equal(maker.scope, "manufacturer");
  assert.equal(maker.title, null);

  assert.equal(decodeDtc("P3400")!.scope, "generic");
  assert.equal(decodeDtc("P3000")!.scope, "manufacturer");
  assert.equal(decodeDtc("C0035")!.system, "Chassis");
  assert.equal(decodeDtc("U0100")!.system, "Network");
  assert.equal(decodeDtc("P0524")!.urgency, "stop_now");
  assert.equal(decodeDtc("X0100"), null);
  assert.equal(decodeDtc("P9999"), null);
});

test("dangerous symptoms always mean stop now", () => {
  const danger = [
    "smoke is coming from the bonnet",
    "there's a burning smell",
    "my brakes failed",
    "brake pedal goes to the floor",
    "I have no brakes",
    "brakes feel spongy",
    "steering is locked",
    "strong petrol smell inside",
    "oil pressure light is on",
    "engine is overheating",
    "temperature gauge in the red, temperature warning",
    "tyre burst on the highway",
    "check engine light is flashing",
    "exhaust fumes in the cabin and I have a headache",
    "EV battery is swollen and hissing"
  ];
  for (const symptoms of danger) assert.equal(safetyFloor({ symptoms }).urgency, "stop_now", symptoms);
});

test("milder symptoms are not raised to stop now", () => {
  assert.equal(safetyFloor({ symptoms: "brakes squeal a bit in the morning" }).urgency, "soon");
  assert.equal(safetyFloor({ symptoms: "battery light is on" }).urgency, "soon");
  assert.equal(safetyFloor({ symptoms: "car stalls at signals" }).urgency, "soon");
  assert.equal(safetyFloor({ symptoms: "the radio cuts out" }).urgency, "info");
  assert.equal(safetyFloor({ symptoms: "slight rattle, no smoke, no leaks" }).urgency, "info");
});

test("fault codes and readings raise the floor", () => {
  assert.equal(safetyFloor({ symptoms: "", dtcs: ["P0217"] }).urgency, "stop_now");
  assert.equal(safetyFloor({ symptoms: "", dtcs: ["P0420"] }).urgency, "monitor");
  const hot = safetyFloor({ symptoms: "", readings: { coolantC: 125 } });
  assert.equal(hot.urgency, "stop_now");
  assert.equal(hot.guideId, "overheating");
});

test("every guide the rules point to exists", () => {
  const ids = new Set<string>(ROADSIDE_GUIDES.map((g) => g.id));
  for (const s of ["fire", "brakes failed", "brakes squeal noise", "overheating", "tyre burst", "battery light"]) {
    const id = safetyFloor({ symptoms: s }).guideId;
    assert.ok(id && ids.has(id), `${s} -> ${id}`);
  }
});

test("a model can raise the urgency but never lower it", () => {
  const base: MechanicReport = { mode: "ai", urgency: "info", headline: "Looks fine", likelyCauses: [], doNow: ["Carry on"], doNot: [], checks: [], tellTheMechanic: "", photo: null, codes: [], guideId: null, safetyReasons: [] };
  const floor = safetyFloor({ symptoms: "brakes failed" });
  const lifted = applySafetyFloor(base, floor);
  assert.equal(lifted.urgency, "stop_now");
  assert.equal(lifted.doNow[0], floor.doNow[0]);
  assert.equal(lifted.guideId, "brake_trouble");

  const calm = safetyFloor({ symptoms: "radio cuts out" });
  assert.equal(applySafetyFloor({ ...base, urgency: "stop_now" }, calm).urgency, "stop_now");
});

test("the rules report works with no AI and admits what it doesn't know", () => {
  const r = rulesMechanicReport({ symptoms: "jerks when accelerating", dtcs: ["P0301", "P1234"] }, "2019 Hyundai Creta (diesel)");
  assert.equal(r.mode, "rules");
  assert.equal(r.urgency, "soon");
  assert.equal(r.codes.length, 2);
  assert.match(r.likelyCauses[1]!.why, /specific to the car maker/);
  assert.match(r.tellTheMechanic, /Creta/);
  assert.match(r.tellTheMechanic, /P0301, P1234/);
});
