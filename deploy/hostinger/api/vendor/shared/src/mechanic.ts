/**
 * AI Mechanic: fault-code decoding, a deterministic safety floor, and the rule-based report used
 * when no AI model is available. The floor always applies: a model may raise the urgency of a
 * report but can never lower it below what these rules decide.
 */
import { interpretObd, type ObdMetric } from "./obd.js";

export const URGENCY_LEVELS = ["info", "monitor", "soon", "stop_now"] as const;
export type Urgency = (typeof URGENCY_LEVELS)[number];

export const URGENCY_LABEL: Record<Urgency, string> = {
  info: "For information",
  monitor: "Keep an eye on it",
  soon: "See a mechanic soon",
  stop_now: "Stop safely now"
};

export function maxUrgency(a: Urgency, b: Urgency): Urgency {
  return URGENCY_LEVELS.indexOf(a) >= URGENCY_LEVELS.indexOf(b) ? a : b;
}

/* ------------------------------------------------------------------ */
/* Fault codes (structure defined by SAE J2012 / ISO 15031-6)          */
/* ------------------------------------------------------------------ */

export interface DtcInfo {
  code: string;
  system: "Powertrain" | "Chassis" | "Body" | "Network";
  /** generic codes mean the same on every car; manufacturer codes need the maker's own list */
  scope: "generic" | "manufacturer" | "reserved";
  area: string;
  title: string | null;
  urgency: Urgency;
}

export const DTC_PATTERN = /^[PCBU][0-3][0-9A-F]{3}$/;

const P_AREA: Record<string, string> = {
  "0": "Fuel, air and emission controls",
  "1": "Fuel and air metering",
  "2": "Fuel and air metering (injector circuit)",
  "3": "Ignition system or misfire",
  "4": "Emission controls",
  "5": "Vehicle speed, idle control and auxiliary inputs",
  "6": "Engine computer and outputs",
  "7": "Transmission",
  "8": "Transmission",
  "9": "Transmission",
  A: "Hybrid or electric propulsion",
  B: "Hybrid or electric propulsion",
  C: "Hybrid or electric propulsion"
};

/** Common generic codes. Anything not listed is reported by area only, never guessed. */
const KNOWN: Record<string, { title: string; urgency: Urgency }> = {
  P0087: { title: "Fuel rail pressure too low", urgency: "soon" },
  P0101: { title: "Air-flow sensor range or performance", urgency: "monitor" },
  P0113: { title: "Intake air temperature sensor reading high", urgency: "monitor" },
  P0118: { title: "Engine coolant temperature sensor reading high", urgency: "soon" },
  P0128: { title: "Coolant below thermostat temperature", urgency: "monitor" },
  P0171: { title: "Fuel mixture too lean (bank 1)", urgency: "soon" },
  P0172: { title: "Fuel mixture too rich (bank 1)", urgency: "soon" },
  P0217: { title: "Engine overheating", urgency: "stop_now" },
  P0218: { title: "Transmission overheating", urgency: "stop_now" },
  P0299: { title: "Turbocharger underboost", urgency: "soon" },
  P0300: { title: "Random or multiple cylinder misfire", urgency: "soon" },
  P0335: { title: "Crankshaft position sensor circuit", urgency: "soon" },
  P0340: { title: "Camshaft position sensor circuit", urgency: "soon" },
  P0401: { title: "Exhaust gas recirculation flow too low", urgency: "monitor" },
  P0420: { title: "Catalytic converter efficiency below threshold (bank 1)", urgency: "monitor" },
  P0442: { title: "Fuel vapour system small leak", urgency: "monitor" },
  P0455: { title: "Fuel vapour system large leak", urgency: "soon" },
  P0500: { title: "Vehicle speed sensor", urgency: "soon" },
  P0524: { title: "Engine oil pressure too low", urgency: "stop_now" },
  P0562: { title: "System voltage low", urgency: "soon" },
  P0563: { title: "System voltage high", urgency: "soon" },
  P0700: { title: "Transmission control system fault", urgency: "soon" },
  P2002: { title: "Diesel particulate filter efficiency below threshold (bank 1)", urgency: "soon" }
};

export function decodeDtc(raw: string): DtcInfo | null {
  const code = raw.trim().toUpperCase();
  if (!DTC_PATTERN.test(code)) return null;
  const letter = code[0]!;
  const second = code[1]!;
  const third = code[2]!;
  const system = ({ P: "Powertrain", C: "Chassis", B: "Body", U: "Network" } as const)[letter as "P" | "C" | "B" | "U"];

  let scope: DtcInfo["scope"];
  if (letter === "P") scope = second === "0" || second === "2" || (second === "3" && third >= "4") ? "generic" : "manufacturer";
  else scope = second === "0" ? "generic" : second === "3" ? "reserved" : "manufacturer";

  const cylinder = /^P030([1-9A-C])$/.exec(code)?.[1];
  const known = cylinder ? { title: `Cylinder ${parseInt(cylinder, 16)} misfire`, urgency: "soon" as const } : KNOWN[code];
  const area =
    letter === "P"
      ? second === "0"
        ? (P_AREA[third] ?? "Powertrain")
        : "Powertrain"
      : letter === "C"
        ? "Brakes, steering or suspension electronics"
        : letter === "B"
          ? "Body electronics (airbags, seats, climate, locks)"
          : "Communication between the car's computers";

  return { code, system, scope, area, title: known?.title ?? null, urgency: known?.urgency ?? (letter === "C" ? "soon" : "monitor") };
}

/* ------------------------------------------------------------------ */
/* Safety floor                                                        */
/* ------------------------------------------------------------------ */

export interface MechanicInput {
  symptoms: string;
  dtcs?: string[];
  readings?: Partial<Record<ObdMetric, number>>;
}

export interface SafetyFloor {
  urgency: Urgency;
  reasons: string[];
  doNow: string[];
  /** id of a guide in ROADSIDE_GUIDES with the full steps */
  guideId: string | null;
}

interface SymptomRule {
  test: (s: string) => boolean;
  urgency: Urgency;
  reason: string;
  doNow: string;
  guideId?: string;
}

const PULL_OVER = "Slow down gently, put your hazard lights on and stop somewhere safe, well off the road.";

const RULES: SymptomRule[] = [
  {
    test: (s) => /\b(fire|flames?|smok(e|ing|es)|burning|aag|dhuan?|dhuaan)\b/.test(s),
    urgency: "stop_now",
    reason: "Smoke, fire or a burning smell",
    doNow: "Stop, switch off, get everyone out and well away from the car. Call the emergency number if you see flames. Don't open the bonnet if smoke is coming from it.",
    guideId: "vehicle_fire"
  },
  {
    test: (s) => /\bbrakes?\b/.test(s) && /(fail|not work|no brakes?\b|spongy|soft|sink|to the floor|gone\b|lost|loss|don'?t (work|stop)|doesn'?t (work|stop)|won'?t stop)/.test(s),
    urgency: "stop_now",
    reason: "Brakes failing or feeling soft",
    doNow: "Ease off, shift down through the gears and use the parking brake gradually. Once stopped, don't drive the car again until the brakes are checked.",
    guideId: "brake_trouble"
  },
  {
    test: (s) => /\bsteering\b/.test(s) && /(lock|fail|loose|lost|loss|stuck|no control|not (respond|work))/.test(s),
    urgency: "stop_now",
    reason: "Steering problem",
    doNow: PULL_OVER
  },
  {
    test: (s) => /\b(petrol|diesel|fuel|gas|cng|lpg)\b/.test(s) && /(smell|leak|drip|puddle)/.test(s),
    urgency: "stop_now",
    reason: "Possible fuel or gas leak",
    doNow: "Stop in the open, switch off, no smoking or phone use next to the car, and keep people away until it is checked."
  },
  {
    test: (s) => /\boil\b/.test(s) && /(pressure|\blight\b|\blamp\b|warning)/.test(s),
    urgency: "stop_now",
    reason: "Oil warning",
    doNow: "Switch the engine off as soon as you can stop safely. Running it without oil pressure can destroy it within minutes."
  },
  {
    test: (s) => /(overheat|over heat|\bsteam|temperature (light|warning|gauge|needle)|running (very )?hot|coolant (light|warning))/.test(s),
    urgency: "stop_now",
    reason: "Engine overheating",
    doNow: "Stop, switch off and let it cool for at least 30 minutes. Never open a hot radiator cap.",
    guideId: "overheating"
  },
  {
    test: (s) => /\b(wheel|tyre|tire)s?\b/.test(s) && /(loose|wobbl|fall|burst|blow|came off|bulge)/.test(s),
    urgency: "stop_now",
    reason: "Wheel or tyre failure",
    doNow: PULL_OVER,
    guideId: "flat_tyre"
  },
  {
    test: (s) => /(exhaust|fumes)/.test(s) && /(cabin|inside|dizz|headache|sleepy)/.test(s),
    urgency: "stop_now",
    reason: "Exhaust fumes in the cabin",
    doNow: "Open every window, stop, and get everyone into fresh air. Carbon monoxide has no smell of its own."
  },
  {
    test: (s) => /(flash|blink)/.test(s) && /(engine light|check engine|engine lamp)/.test(s),
    urgency: "stop_now",
    reason: "Flashing engine light, which usually means a severe misfire",
    doNow: PULL_OVER
  },
  {
    test: (s) => /\bbatter(y|ies)\b/.test(s) && /(swell|swollen|hiss|leak|very hot)/.test(s),
    urgency: "stop_now",
    reason: "Damaged battery",
    doNow: "Stop, switch off, get everyone away from the car and don't touch the battery."
  },
  { test: (s) => /\bbrakes?\b/.test(s) && /(grind|squeal|noise|pull|vibrat|judder|light|warning)/.test(s), urgency: "soon", reason: "Brake noise, vibration or warning", doNow: "Drive gently, leave extra distance and have the brakes checked before a long trip.", guideId: "brake_trouble" },
  { test: (s) => /(battery|charging|alternator) (light|lamp|warning)/.test(s), urgency: "soon", reason: "Charging system warning", doNow: "Turn off what you don't need and drive to a workshop. The car may not restart if you stop.", guideId: "dead_battery" },
  { test: (s) => /(abs|airbag|srs|power steering) (light|lamp|warning)/.test(s), urgency: "soon", reason: "Safety system warning light", doNow: "The car still drives, but this safety system may not work until it is checked." },
  { test: (s) => /(check engine|engine light|engine lamp|misfir|stall|los(ing|s of|t) power|jerk)/.test(s), urgency: "soon", reason: "Engine running problem", doNow: "Drive gently and avoid overtaking until it is checked." },
  { test: (s) => /(leak|drip|puddle|knock|grinding|vibrat)/.test(s), urgency: "soon", reason: "Leak, knock or vibration", doNow: "Have it looked at before a long trip." }
];

/** "no smoke", "without any leak" must not trip the rules. "No brakes" still does. */
function withoutNegations(s: string) {
  return s.replace(/\b(?:no|without(?: any)?|not any|isn'?t any|there'?s no)\s+(?:smoke|fire|flames?|leaks?|leaking|smell|steam|burning(?: smell)?|overheating|warning lights?|vibration|noise)\b/g, " ");
}

/** The least urgent answer the app may give for this input. Deliberately cautious. */
export function safetyFloor(input: MechanicInput): SafetyFloor {
  const s = withoutNegations(input.symptoms.toLowerCase());
  let urgency: Urgency = "info";
  const reasons: string[] = [];
  const doNow: string[] = [];
  let guideId: string | null = null;

  for (const rule of RULES) {
    if (!rule.test(s)) continue;
    // A stop-now match makes the milder versions of the same symptom redundant.
    if (rule.urgency !== "stop_now" && urgency === "stop_now") continue;
    urgency = maxUrgency(urgency, rule.urgency);
    reasons.push(rule.reason);
    if (!doNow.includes(rule.doNow)) doNow.push(rule.doNow);
    guideId ??= rule.guideId ?? null;
  }

  for (const code of input.dtcs ?? []) {
    const d = decodeDtc(code);
    if (!d) continue;
    urgency = maxUrgency(urgency, d.urgency);
    if (d.urgency === "stop_now") {
      reasons.push(`Fault code ${d.code}: ${d.title}`);
      if (!doNow.includes(PULL_OVER)) doNow.push(PULL_OVER);
    }
  }

  for (const flag of interpretObd(input.readings ?? {}, [])) {
    if (flag.metric === "fuelPct") continue;
    urgency = maxUrgency(urgency, flag.level === "alert" ? (flag.metric === "coolantC" ? "stop_now" : "soon") : "monitor");
    reasons.push(flag.message);
    if (flag.metric === "coolantC" && flag.level === "alert") guideId ??= "overheating";
  }

  return { urgency, reasons, doNow, guideId };
}

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

export interface LikelyCause {
  cause: string;
  why: string;
  likelihood: "more_likely" | "possible" | "less_likely";
}

export interface MechanicReport {
  mode: "ai" | "rules";
  urgency: Urgency;
  headline: string;
  likelyCauses: LikelyCause[];
  doNow: string[];
  doNot: string[];
  /** checks a careful owner can do with the engine off and the car parked */
  checks: string[];
  /** a short paragraph to read or send to a workshop */
  tellTheMechanic: string;
  /** what the photo shows, when one was sent and it was readable */
  photo: string | null;
  codes: DtcInfo[];
  guideId: string | null;
  /** reasons the safety rules set (or raised) the urgency */
  safetyReasons: string[];
  upgradeHint?: string;
}

export const MECHANIC_DISCLAIMER = "Guidance only, not an inspection. If the car feels unsafe, don't drive it.";

/** Raises a report to the safety floor and puts the floor's instructions first. */
export function applySafetyFloor(report: MechanicReport, floor: SafetyFloor): MechanicReport {
  const doNow = floor.urgency === "stop_now" || floor.urgency === "soon" ? [...floor.doNow, ...report.doNow.filter((d) => !floor.doNow.includes(d))] : report.doNow;
  return {
    ...report,
    urgency: maxUrgency(report.urgency, floor.urgency),
    doNow: doNow.slice(0, 6),
    guideId: floor.guideId ?? report.guideId,
    safetyReasons: floor.reasons
  };
}

/** Report built from rules alone: fault-code structure, OBD limits and known danger signs. */
export function rulesMechanicReport(input: MechanicInput, car?: string): MechanicReport {
  const floor = safetyFloor(input);
  const codes = (input.dtcs ?? []).map(decodeDtc).filter((d): d is DtcInfo => d !== null);
  const headline =
    floor.urgency === "stop_now"
      ? `${floor.reasons[0]}. Stop as soon as it's safe.`
      : floor.urgency === "soon"
        ? `${floor.reasons[0] ?? codes[0]?.title ?? "This"} needs a mechanic soon.`
        : codes.length || floor.reasons.length
          ? "Nothing here says stop, but have it checked."
          : "The quick rules found no danger signs in what you described.";
  const described = input.symptoms.trim();
  return {
    mode: "rules",
    urgency: floor.urgency,
    headline,
    likelyCauses: codes.map((c) => ({
      cause: c.title ?? `${c.area} (${c.code})`,
      why:
        c.scope === "generic"
          ? `${c.code} is a standard code in the ${c.area.toLowerCase()} group. It says which system noticed a fault, not which part to replace.`
          : `${c.code} is specific to the car maker. A workshop with this brand's diagnostic tool can read it.`,
      likelihood: "possible" as const
    })),
    doNow: floor.doNow,
    doNot: floor.urgency === "stop_now" ? ["Don't keep driving to reach a workshop. Use roadside assistance or a tow."] : codes.length ? ["Don't clear the codes before a mechanic has read them."] : [],
    checks: [],
    tellTheMechanic: [car ? `Car: ${car}.` : "", described ? `Symptoms: ${described}` : "", codes.length ? `Fault codes: ${codes.map((c) => c.code).join(", ")}.` : ""].filter(Boolean).join(" "),
    photo: null,
    codes,
    guideId: floor.guideId,
    safetyReasons: floor.reasons
  };
}
