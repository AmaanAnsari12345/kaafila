/** Shapes and deterministic checks for Smart Scan and Trip Architect. */

/* ------------------------------------------------------------------ */
/* Smart Scan                                                          */
/* ------------------------------------------------------------------ */

export const SCAN_KINDS = ["fuel_bill", "service_invoice", "document"] as const;
export type ScanKind = (typeof SCAN_KINDS)[number];

export interface FuelBillFields {
  quantity: number | null;
  unit: "L" | "kg" | "kWh" | null;
  pricePerUnit: number | null;
  totalAmount: number | null;
  /** YYYY-MM-DD */
  date: string | null;
  station: string | null;
  odometerKm: number | null;
}

export interface ServiceInvoiceFields {
  title: string | null;
  totalAmount: number | null;
  date: string | null;
  vendor: string | null;
  odometerKm: number | null;
  items: { description: string; amount: number | null }[];
}

export interface DocumentFields {
  kind: "insurance" | "registration" | "pollution_cert" | "permit" | "fastag" | "driving_licence" | "fitness_cert" | "other" | null;
  number: string | null;
  issuer: string | null;
  expiresOn: string | null;
}

export interface ScanFields {
  fuel_bill: FuelBillFields;
  service_invoice: ServiceInvoiceFields;
  document: DocumentFields;
}

export interface ScanResult<K extends ScanKind = ScanKind> {
  kind: K;
  /** false when the photo isn't this kind of paper or can't be read */
  readable: boolean;
  fields: ScanFields[K] | null;
  /** things the owner should look at before saving */
  warnings: string[];
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function validDay(day: string | null | undefined): day is string {
  if (!day || !ISO_DAY.test(day)) return false;
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day;
}

/** Arithmetic and plausibility checks on what the model read. Never changes a value. */
export function checkScan<K extends ScanKind>(kind: K, fields: ScanFields[K], ctx: { odometerKm?: number | null; nowMs?: number } = {}): string[] {
  const now = ctx.nowMs ?? Date.now();
  const warnings: string[] = [];
  const past = (day: string | null, what: string) => {
    if (day === null) return;
    if (!validDay(day)) warnings.push(`The ${what} couldn't be read as a date.`);
    else if (Date.parse(`${day}T00:00:00Z`) > now + 86_400_000) warnings.push(`The ${what} is in the future. Check it.`);
  };
  const odometer = (km: number | null) => {
    if (km !== null && ctx.odometerKm && km < ctx.odometerKm) warnings.push(`The odometer reading is lower than this car's last one (${ctx.odometerKm.toLocaleString("en-IN")} km).`);
  };

  if (kind === "fuel_bill") {
    const f = fields as FuelBillFields;
    if (f.quantity && f.pricePerUnit && f.totalAmount) {
      const expected = f.quantity * f.pricePerUnit;
      if (Math.abs(expected - f.totalAmount) > Math.max(2, f.totalAmount * 0.02)) warnings.push("Quantity × price doesn't match the total. One of them may be misread.");
    }
    if (f.quantity === null) warnings.push("Couldn't read the quantity.");
    if (f.totalAmount === null) warnings.push("Couldn't read the total.");
    past(f.date, "bill date");
    odometer(f.odometerKm);
  } else if (kind === "service_invoice") {
    const f = fields as ServiceInvoiceFields;
    const amounts = f.items.map((i) => i.amount);
    if (f.totalAmount !== null && amounts.length && amounts.every((a): a is number => a !== null)) {
      const sum = amounts.reduce((s, a) => s + a, 0);
      // Tax is often added below the lines, so only a total smaller than the lines is suspicious.
      if (sum > f.totalAmount * 1.02 + 2) warnings.push("The lines add up to more than the total. There may be a discount, or a misread line.");
    }
    if (f.totalAmount === null) warnings.push("Couldn't read the total.");
    past(f.date, "invoice date");
    odometer(f.odometerKm);
  } else {
    const f = fields as DocumentFields;
    if (f.expiresOn === null) warnings.push("Couldn't find an expiry date.");
    else if (!validDay(f.expiresOn)) warnings.push("The expiry date couldn't be read as a date.");
    else if (Date.parse(`${f.expiresOn}T23:59:59Z`) < now) warnings.push("This document looks expired.");
  }
  return warnings;
}

/* ------------------------------------------------------------------ */
/* Trip Architect                                                      */
/* ------------------------------------------------------------------ */

export const TRIP_MAX_STOPS = 5;

/** What a person asked for. Place names only: positions, distances and times are looked up. */
export interface TripIntent {
  name: string | null;
  origin: string | null;
  destination: string | null;
  stops: string[];
  /** local time, YYYY-MM-DDTHH:mm */
  departLocal: string | null;
  cars: number | null;
  /** assumptions or open questions to show the organiser */
  notes: string[];
}

const clean = (s: string | undefined) => {
  const v = s?.trim().replace(/^(the|my|our)\s+/i, "").replace(/[\s,.;]+$/, "");
  return v && v.length >= 2 ? v.slice(0, 120) : null;
};

/** Pattern-based reading of "from A to B via C and D, tomorrow 6am, 4 cars". */
export function parseTripText(text: string, nowMs: number, utcOffsetMinutes: number): TripIntent {
  const t = text.replace(/\s+/g, " ").trim();
  const END = String.raw`(?=\s+(?:via|through|stopping|with|on|at|by|tomorrow|today|tonight|leaving|starting|for|this|next|in)\b|\s+\d|[,.;!?]|$)`;
  const route = new RegExp(String.raw`(?:\bfrom\s+)?([\p{L}][\p{L}\p{M}'’ -]*?)\s+to\s+([\p{L}][\p{L}\p{M}'’ -]*?)${END}`, "iu").exec(t);
  const via = new RegExp(String.raw`\b(?:via|through|stopping (?:at|in))\s+([\p{L}\p{M}'’ ,&-]+?)(?=\s+(?:with|on|at|by|tomorrow|today|tonight|leaving|starting|for|this|next)\b|\s*,?\s+\d|[.;!?]|$)`, "iu").exec(t);

  // "Plan a trip from Pune", "drive from Pune": keep only the part after the last "from".
  const origin = clean(route?.[1]?.split(/\bfrom\b/i).pop()?.replace(/^.*\b(?:drive|trip|convoy|ride|run|go|going|travel)\s+/i, ""));
  const cars = /(\d{1,3})\s*(?:cars?|vehicles?|suvs?|bikes?)\b/i.exec(t);

  const local = new Date(nowMs + utcOffsetMinutes * 60_000);
  const time = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(t) ?? /\b([01]?\d|2[0-3]):([0-5]\d)\b/.exec(t);
  let departLocal: string | null = null;
  if (time) {
    let h = Number(time[1]);
    const half = time[3]?.toLowerCase();
    if (half) h = (h % 12) + (half === "pm" ? 12 : 0);
    const minutes = Number(time[2] ?? 0);
    const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, minutes));
    // Without "today", a time that has already passed means tomorrow.
    if (/\btomorrow\b/i.test(t) || (!/\b(today|tonight)\b/i.test(t) && day.getTime() < local.getTime())) day.setUTCDate(day.getUTCDate() + 1);
    if (h < 24) departLocal = day.toISOString().slice(0, 16);
  }

  return {
    name: null,
    origin,
    destination: clean(route?.[2]),
    stops: (via?.[1] ?? "")
      .split(/,|&|\band\b/i)
      .map((s) => clean(s))
      .filter((s): s is string => s !== null)
      .slice(0, TRIP_MAX_STOPS),
    departLocal,
    cars: cars ? Math.min(1000, Math.max(1, Number(cars[1]))) : null,
    notes: []
  };
}

export interface TripLegInput {
  from: string;
  to: string;
  distanceMeters: number;
  durationSeconds: number;
}

export interface TimelineEvent {
  type: "depart" | "break" | "arrive_stop" | "arrive";
  label: string;
  /** seconds after departure */
  offsetSeconds: number;
  /** null when no departure time was given */
  atIso: string | null;
}

export interface TripTimeline {
  events: TimelineEvent[];
  drivingSeconds: number;
  totalSeconds: number;
  /** over 8 hours at the wheel in one day */
  longDay: boolean;
}

const BREAK_EVERY = 2 * 3600; // the same 2 hours Convoy Pulse uses
const BREAK_LENGTH = 15 * 60;
const STOP_LENGTH = 30 * 60;
const LONG_DAY = 8 * 3600;

/** Lays legs out in time: a 15-minute break after every 2 hours of driving, 30 minutes at each stop. */
export function tripTimeline(legs: TripLegInput[], departIso: string | null): TripTimeline {
  const start = departIso ? Date.parse(departIso) : null;
  const events: TimelineEvent[] = [];
  const push = (type: TimelineEvent["type"], label: string, offset: number) =>
    events.push({ type, label, offsetSeconds: Math.round(offset), atIso: start === null ? null : new Date(start + offset * 1000).toISOString() });

  let clock = 0;
  let sinceBreak = 0;
  push("depart", legs[0]?.from ?? "Start", 0);
  legs.forEach((leg, i) => {
    let left = leg.durationSeconds;
    while (sinceBreak + left > BREAK_EVERY) {
      const drive = BREAK_EVERY - sinceBreak;
      clock += drive;
      left -= drive;
      push("break", "15-minute break", clock);
      clock += BREAK_LENGTH;
      sinceBreak = 0;
    }
    clock += left;
    sinceBreak += left;
    const last = i === legs.length - 1;
    push(last ? "arrive" : "arrive_stop", leg.to, clock);
    if (!last) {
      clock += STOP_LENGTH;
      sinceBreak = 0;
    }
  });
  const drivingSeconds = legs.reduce((s, l) => s + l.durationSeconds, 0);
  return { events, drivingSeconds, totalSeconds: Math.round(clock), longDay: drivingSeconds > LONG_DAY };
}

export interface TripPlace {
  query: string;
  name: string;
  displayName: string;
  lat: number;
  lng: number;
}

export interface TripPlan {
  mode: "ai" | "rules";
  name: string;
  /** start, stops and destination in driving order, leaving out any that weren't found */
  places: TripPlace[];
  hasOrigin: boolean;
  hasDestination: boolean;
  /** asked for but not found on the map */
  unresolved: string[];
  legs: TripLegInput[];
  distanceMeters: number;
  timeline: TripTimeline | null;
  departAtIso: string | null;
  cars: number | null;
  /** true when any leg is a straight-line estimate */
  isEstimate: boolean;
  notes: string[];
}
