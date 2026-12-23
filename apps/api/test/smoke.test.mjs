/**
 * End-to-end smoke test: boots the compiled API (dist/) against a real PostgreSQL and drives
 * the main product flows over HTTP and Socket.IO.
 *
 *   DATABASE_URL=postgresql://... pnpm --filter @kaafila/api test:smoke
 *
 * Redis: uses REDIS_URL when set, or an in-memory mock with SMOKE_REDIS_MOCK=1.
 * The database must already be migrated (prisma migrate deploy). Data is namespaced per run.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { encodePolyline } from "@kaafila/shared";
import { bootApi } from "./support/boot.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

Object.assign(process.env, {
  NODE_ENV: "test",
  ALLOW_DEV_TOKEN: "true",
  ROUTING_PROVIDER: "none",
  PUBLIC_APP_URL: "http://localhost:3000",
  // Unreachable on purpose: places lookups must degrade gracefully, and tests never hit public services.
  OVERPASS_BASE_URL: "http://127.0.0.1:9/overpass",
  GEOCODER_BASE_URL: "http://127.0.0.1:9/nominatim",
  WEATHER_BASE_URL: "http://127.0.0.1:9/weather",
  RAZORPAY_WEBHOOK_SECRET: "smoke_webhook_secret",
  // Deterministic: no background retention timer, and the assistant answers in rules mode (no AI calls).
  RETENTION_ENABLED: "false",
  ANTHROPIC_API_KEY: ""
});
const request = require("supertest");
const { PrismaService } = require(path.join(here, "../dist/shared/prisma/prisma.service.js"));
const { io } = createRequire(path.join(here, "../../web/package.json"))("socket.io-client");

const run = Date.now().toString(36);
const tok = (name) => `dev-token:${name}${run}`;
const AARAV = tok("aarav");
const ZARA = tok("zara");
const EVE = tok("eve");
const ADMIN = "dev-token";
const DEL = tok("deleteme");
const MALLORY = tok("mallory");

let app;
let http;
let baseUrl;
const S = {};

const api = (method, url, token, body) => {
  let r = request(http)[method](`/v1${url}`);
  if (token) r = r.set("Authorization", `Bearer ${token}`);
  return body === undefined ? r : r.send(body);
};

// Straight-line demo corridor: Navi Mumbai → Pune
const O = { lat: 19.0771, lng: 72.9986 };
const D = { lat: 18.5204, lng: 73.8567 };
const along = (t) => ({ lat: O.lat + (D.lat - O.lat) * t, lng: O.lng + (D.lng - O.lng) * t });

before(async () => {
  ({ app, http, baseUrl } = await bootApi());
});

after(async () => {
  await app?.close();
});

test("health, readiness and public endpoints", async () => {
  assert.equal((await api("get", "/health")).status, 200);
  const ready = await api("get", "/health/ready");
  assert.equal(ready.status, 200, JSON.stringify(ready.body));
  const quote = await api("get", "/billing/quote?vehicles=3");
  assert.equal(quote.body.totalMinor, 150_000);
  assert.equal(quote.body.taxMode, "inclusive");
  const guides = await api("get", "/roadside/guides");
  assert.ok(guides.body.length >= 10);
  const emergency = await api("get", "/roadside/emergency?country=IN");
  assert.equal(emergency.body.numbers[0].number, "112");
});

test("authentication is required and validated", async () => {
  assert.equal((await api("get", "/users/me")).status, 401);
  assert.equal((await api("get", "/users/me", "not-a-real-token")).status, 401);
  const me = await api("get", "/users/me", AARAV);
  assert.equal(me.status, 200);
  assert.equal(me.body.plan, "explorer");
  S.aaravId = me.body.id;
});

test("garage: add cars", async () => {
  const a = await api("post", "/garage/vehicles", AARAV, { type: "suv", name: "XUV700", fuelType: "diesel", rangeKmFull: 750, odometerKm: 41000 });
  assert.equal(a.status, 201, JSON.stringify(a.body));
  S.a1 = a.body.id;
  const z = await api("post", "/garage/vehicles", ZARA, { type: "ev", name: "Nexon EV", fuelType: "ev", rangeKmFull: 300 });
  S.z1 = z.body.id;
  const bad = await api("post", "/garage/vehicles", ZARA, { type: "spaceship", name: "x" });
  assert.equal(bad.status, 400);
  const reminder = await api("post", `/garage/vehicles/${S.a1}/reminders`, AARAV, { type: "engine_oil", title: "Engine oil", dueOdometerKm: 41200, intervalKm: 10000 });
  assert.equal(reminder.status, 201);
  const list = await api("get", "/garage/vehicles", AARAV);
  assert.equal(list.body[0].reminders[0].status.state, "due_soon");
});

test("convoys: create, access control, join", async () => {
  const bad = await api("post", "/convoys", AARAV, { name: "x", origin: { lat: 200, lng: 0 }, destination: D });
  assert.equal(bad.status, 400);

  const c = await api("post", "/convoys", AARAV, { name: "Smoke run", origin: { ...O, name: "Navi Mumbai" }, destination: { ...D, name: "Pune" }, vehicleId: S.a1 });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal(c.body.route.isEstimate, true);
  S.convoy = c.body.id;
  S.code = c.body.inviteCode;

  assert.equal((await api("get", `/convoys/${S.convoy}`, EVE)).status, 403);
  assert.equal((await api("post", "/convoys/join", ZARA, { inviteCode: S.code, vehicleId: S.a1 })).status, 403, "cannot join with someone else's car");

  const j = await api("post", "/convoys/join", ZARA, { inviteCode: S.code, vehicleId: S.z1 });
  assert.equal(j.status, 201, JSON.stringify(j.body));
  const detail = await api("get", `/convoys/${S.convoy}`, ZARA);
  assert.equal(detail.body.members.length, 2);
  assert.equal(detail.body.me.role, "driver");
});

test("tracking: ownership, rate limits, live state, intelligence", async () => {
  const now = Date.now();
  const spoof = await api("post", "/tracking/ping", ZARA, { convoyId: S.convoy, vehicleId: S.a1, ...along(0.2), speedKph: 80, headingDeg: 140, capturedAt: new Date(now).toISOString() });
  assert.equal(spoof.status, 403, "cannot send another member's car position");

  const a = await api("post", "/tracking/ping", AARAV, { convoyId: S.convoy, vehicleId: S.a1, ...along(0.2), speedKph: 82, headingDeg: 140, capturedAt: new Date(now - 20_000).toISOString() });
  assert.equal(a.body.accepted, true, JSON.stringify(a.body));
  const z = await api("post", "/tracking/ping", ZARA, { convoyId: S.convoy, vehicleId: S.z1, ...along(0.19), speedKph: 76, headingDeg: 140, batteryPct: 18, capturedAt: new Date(now).toISOString() });
  assert.equal(z.body.accepted, true);

  const again = await api("post", "/tracking/ping", ZARA, { convoyId: S.convoy, vehicleId: S.z1, ...along(0.191), speedKph: 76, headingDeg: 140, capturedAt: new Date(now + 1000).toISOString() });
  assert.equal(again.body.accepted, false);
  assert.equal(again.body.reason, "rate_limited", "Explorer cars are limited to one ping per 10 s");

  const live = await api("get", `/tracking/convoys/${S.convoy}/live`, ZARA);
  assert.equal(live.body.vehicles.length, 2);

  const intel = await api("get", `/intel/convoys/${S.convoy}`, ZARA);
  assert.equal(intel.status, 200, JSON.stringify(intel.body));
  assert.equal(intel.body.formation.leadVehicleId, S.a1);
  assert.equal(intel.body.formation.entries.length, 2);
  assert.ok(intel.body.formation.stretchMeters > 800, `stretch ${intel.body.formation.stretchMeters}`);
  assert.notEqual(intel.body.elastic.level, "tight");
  assert.equal(intel.body.range.limitingVehicleId, S.z1);
  assert.equal(intel.body.range.advice.status, "plan_stop");
  assert.ok(intel.body.notes.some((n) => n.includes("Route is a straight-line estimate")));
  assert.ok(intel.body.notes.some((n) => /unavailable/.test(n)), "places failures degrade with a note");
  assert.equal((await api("get", `/intel/convoys/${S.convoy}`, EVE)).status, 403);
});

test("signals, chat and kitty settlement", async () => {
  assert.equal((await api("post", `/convoys/${S.convoy}/signals`, ZARA, { code: "need_charge" })).status, 201);
  assert.equal((await api("post", `/convoys/${S.convoy}/signals`, ZARA, { code: "teleport" })).status, 400);
  assert.equal((await api("post", `/convoys/${S.convoy}/messages`, AARAV, { body: "Regroup at the plaza" })).status, 201);
  const msgs = await api("get", `/convoys/${S.convoy}/messages`, ZARA);
  assert.equal(msgs.body.length, 2);

  const e = await api("post", `/kitty/convoys/${S.convoy}/expenses`, AARAV, { title: "Diesel", category: "fuel", amountMinor: 300_000, splitMode: "equal" });
  assert.equal(e.status, 201, JSON.stringify(e.body));
  const sum = await api("get", `/kitty/convoys/${S.convoy}`, ZARA);
  assert.equal(sum.body.totalMinor, 300_000);
  assert.equal(sum.body.transfers.length, 1);
  assert.equal(sum.body.transfers[0].amountMinor, 150_000);
  assert.equal(sum.body.transfers[0].toUserId, S.aaravId);
  assert.equal((await api("get", `/kitty/convoys/${S.convoy}`, EVE)).status, 403);
});

test("billing: ₹500 per car seat activates Drive and unlocks family links", async () => {
  const locked = await api("post", `/convoys/${S.convoy}/share-links`, AARAV, { hours: 2 });
  assert.equal(locked.status, 403, "family links require Drive");

  const checkout = await api("post", "/billing/checkout", AARAV, { provider: "razorpay", vehicles: 1, vehicleIds: [S.a1] });
  assert.equal(checkout.status, 201, JSON.stringify(checkout.body));
  assert.equal(checkout.body.provider, "sandbox");
  assert.equal(checkout.body.quote.totalMinor, 50_000);
  const activated = await api("post", `/billing/subscriptions/${checkout.body.subscriptionId}/sandbox-activate`, AARAV);
  assert.equal(activated.status, 201, JSON.stringify(activated.body));
  assert.equal(activated.body.subscriptions[0].seats[0].vehicleId, S.a1);
  assert.equal((await api("get", "/users/me", AARAV)).body.plan, "drive");

  const link = await api("post", `/convoys/${S.convoy}/share-links`, AARAV, { hours: 2, label: "Family" });
  assert.equal(link.status, 201, JSON.stringify(link.body));
  const token = link.body.url.split("/follow/")[1];
  const pub = await api("get", `/public/follow/${token}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.body.vehicles.length, 2);
  assert.equal(pub.body.vehicles[0].plateNumber, undefined, "public view carries no plate numbers");
  assert.equal((await api("get", `/public/follow/not-a-token`)).status, 404);
});

test("coverage learning records dead-zone gaps (raw SQL path)", async () => {
  // The Explorer-era 10 s window may still be open right after the upgrade; honour retryAfterMs.
  let res;
  for (let i = 0; i < 8; i++) {
    res = await api("post", "/tracking/ping", AARAV, { convoyId: S.convoy, vehicleId: S.a1, ...along(0.205), speedKph: 80, headingDeg: 140, capturedAt: new Date(Date.now() + 50_000).toISOString() });
    if (res.body.accepted || res.body.reason !== "rate_limited") break;
    await new Promise((r) => setTimeout(r, res.body.retryAfterMs ?? 2000));
  }
  assert.equal(res.body.accepted, true, JSON.stringify(res.body));
  assert.equal(res.body.plan, "drive");
  await new Promise((r) => setTimeout(r, 800));
  const prisma = app.get(PrismaService);
  const gaps = await prisma.coverageCell.count({ where: { gapCount: { gt: 0 } } });
  assert.ok(gaps > 0, "a >60 s gap between pings marks coverage cells");
});

test("SOS lifecycle and permissions", async () => {
  const sos = await api("post", "/sos", ZARA, { convoyId: S.convoy, kind: "breakdown", ...along(0.19) });
  assert.equal(sos.status, 201, JSON.stringify(sos.body));
  assert.equal(sos.body.status, "open");
  S.sos = sos.body.id;
  assert.equal((await api("post", `/sos/${S.sos}/status`, EVE, { status: "resolved" })).status, 403);
  assert.equal((await api("post", `/sos/${S.sos}/status`, AARAV, { status: "false_alarm" })).status, 403, "only the person or staff marks a false alarm");
  assert.equal((await api("post", `/sos/${S.sos}/status`, AARAV, { status: "acknowledged" })).status, 201);
  const intel = await api("get", `/intel/convoys/${S.convoy}`, AARAV);
  assert.equal(intel.body.openSosCount, 1);
});

test("admin console is staff-only and audited", async () => {
  assert.equal((await api("get", "/admin/overview", AARAV)).status, 403);
  const o = await api("get", "/admin/overview", ADMIN);
  assert.equal(o.status, 200, JSON.stringify(o.body));
  assert.ok(o.body.openSos >= 1);
  assert.ok(o.body.revenue.mrrMinor >= 50_000);
  const users = await api("get", `/admin/users?q=eve${run}`, ADMIN);
  assert.equal(users.status, 200);
  const flag = await api("put", `/admin/flags/smoke_${run}`, ADMIN, { enabled: true, rolloutPct: 100 });
  assert.equal(flag.status, 200);
  const flags = await api("get", "/platform/flags", ZARA);
  assert.equal(flags.body[`smoke_${run}`], true);
  const audit = await api("get", "/admin/audit", ADMIN);
  assert.ok(audit.body.items.some((a) => a.action === "flag.upsert"));
});

test("meetups: review gate, RSVP", async () => {
  const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
  const m = await api("post", "/meetups", ZARA, { title: "Smoke sunrise run", description: "Coffee and a gentle drive.", startsAt, venueName: "Plaza", lat: 18.75, lng: 73.4, capacity: 2 });
  assert.equal(m.status, 201, JSON.stringify(m.body));
  assert.equal(m.body.status, "pending_review");
  assert.equal((await api("post", `/meetups/${m.body.id}/rsvp`, AARAV, {})).status, 404, "not open before review");
  assert.equal((await api("post", `/admin/meetups/${m.body.id}/review`, ADMIN, { decision: "approve" })).status, 201);
  const rsvp = await api("post", `/meetups/${m.body.id}/rsvp`, AARAV, { vehicleId: S.a1 });
  assert.equal(rsvp.status, 201, JSON.stringify(rsvp.body));
  assert.equal(rsvp.body.status, "going");
  const third = await api("post", `/meetups/${m.body.id}/rsvp`, EVE, {});
  assert.equal(third.body.status, "waitlist", "host + one guest fill capacity 2");
  assert.equal((await api("delete", `/meetups/${m.body.id}/rsvp`, AARAV)).status, 200);
  const promoted = await api("get", `/meetups/${m.body.id}`, EVE);
  assert.equal(promoted.body.myRsvp.status, "going", "cancelling promotes the waitlist");
});

test("social: post, like, comment, follow", async () => {
  const p = await api("post", "/social/posts", AARAV, { body: "Great run today" });
  assert.equal(p.status, 201);
  assert.equal((await api("post", `/social/posts/${p.body.id}/like`, ZARA)).body.liked, true);
  assert.equal((await api("post", `/social/posts/${p.body.id}/comments`, ZARA, { body: "Epic!" })).status, 201);
  assert.equal((await api("post", `/social/users/${S.aaravId}/follow`, ZARA)).body.following, true);
  const feed = await api("get", "/social/feed?scope=following", ZARA);
  assert.ok(feed.body.items.some((i) => i.id === p.body.id && i.likeCount === 1));
});

test("device pairing makes a passenger the car's navigator", async () => {
  const pairing = await api("post", "/devices/pairings", AARAV, { vehicleId: S.a1, kind: "tablet" });
  assert.equal(pairing.status, 201);
  assert.match(pairing.body.code, /^\d{6}$/);
  const claim = await api("post", "/devices/pairings/claim", EVE, { code: pairing.body.code, name: "Dash tablet" });
  assert.equal(claim.status, 201, JSON.stringify(claim.body));
  assert.deepEqual(claim.body.joinedConvoyIds, [S.convoy]);
  const detail = await api("get", `/convoys/${S.convoy}`, EVE);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.me.role, "navigator");
  assert.equal((await api("post", "/devices/pairings/claim", ZARA, { code: pairing.body.code, name: "x" })).status, 404, "codes are single-use");
});

test("payment webhooks verify signatures and are idempotent", async () => {
  const body = JSON.stringify({ event: "subscription.activated", payload: { subscription: { entity: { id: `sub_smoke_${run}`, status: "active" } } } });
  const sig = createHmac("sha256", "smoke_webhook_secret").update(body).digest("hex");
  const send = (signature) => request(http).post("/v1/billing/webhooks/razorpay").set("Content-Type", "application/json").set("X-Razorpay-Signature", signature).set("X-Razorpay-Event-Id", `evt_${run}`).send(body);
  assert.equal((await send("deadbeef")).status, 401);
  const first = await send(sig);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.ignored, "unknown_subscription");
  assert.equal((await send(sig)).body.duplicate, true);
});

/** Reads a Server-Sent Events response body into [{ event, data }]. */
const sse = (method, url, token, body) =>
  api(method, url, token, body)
    .buffer(true)
    .parse((res, cb) => {
      let raw = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (raw += c));
      res.on("end", () => cb(null, raw));
    })
    .then((r) => ({
      status: r.status,
      type: r.headers["content-type"],
      events: String(r.body)
        .split("\n\n")
        .filter((b) => b.startsWith("event:"))
        .map((b) => {
          const [ev, data] = b.split("\n");
          return { event: ev.slice(6).trim(), data: JSON.parse(data.slice(5)) };
        })
    }));

test("platform: feature registry, staged flags, push key", async () => {
  const features = await api("get", "/platform/features");
  assert.equal(features.status, 200);
  const trek = features.body.find((f) => f.key === "trek_mode");
  assert.equal(trek.stage, "planned");
  assert.ok(trek.target);
  const flags = await api("get", "/platform/flags", ZARA);
  assert.equal(flags.body.voice_mode, true);
  assert.equal(flags.body.trek_mode, false, "planned features stay off");
  const vapid = await api("get", "/notifications/vapid-public-key");
  assert.equal(vapid.status, 200);
  assert.equal(typeof vapid.body.enabled, "boolean");
  const adminFlags = await api("get", "/admin/flags", ADMIN);
  assert.equal(adminFlags.status, 200, JSON.stringify(adminFlags.body));
  const list = Array.isArray(adminFlags.body) ? adminFlags.body : adminFlags.body.registry ?? adminFlags.body.items ?? [];
  assert.ok(list.some((f) => f.key === "group_calls" && f.stage === "beta"), JSON.stringify(adminFlags.body).slice(0, 300));
});

test("enthusiast: fuel economy, build sheet, drive score", async () => {
  const fill = (odometerKm, quantity, cost, day) =>
    api("post", `/garage/vehicles/${S.a1}/fuel`, AARAV, { filledAt: new Date(Date.now() - day * 86_400_000).toISOString(), odometerKm, quantity, totalCostMinor: cost, isFullTank: true });
  assert.equal((await fill(41_000, 40, 400_000, 10)).status, 201);
  assert.equal((await fill(41_600, 40, 400_000, 2)).status, 201);
  const foreign = await api("post", `/garage/vehicles/${S.a1}/fuel`, ZARA, { filledAt: new Date().toISOString(), odometerKm: 1, quantity: 1, totalCostMinor: 1 });
  assert.equal(foreign.status, 403, "only the owner logs fuel");
  const fuel = await api("get", `/garage/vehicles/${S.a1}/fuel`, AARAV);
  assert.equal(fuel.status, 200, JSON.stringify(fuel.body));
  assert.equal(fuel.body.economyUnit, "km/L");
  assert.equal(fuel.body.economy.averageEconomy, 15, "600 km on 40 L, full to full");

  const mod = await api("post", `/garage/vehicles/${S.a1}/mods`, AARAV, { category: "wheels", name: "18in alloys", brand: "Smoke Wheels" });
  assert.equal(mod.status, 201, JSON.stringify(mod.body));
  assert.equal((await api("post", `/garage/vehicles/${S.a1}/mods`, AARAV, { category: "warp_drive", name: "x" })).status, 400);
  assert.equal((await api("get", `/garage/vehicles/${S.a1}/mods`, AARAV)).body.length, 1);

  const score = await api("get", `/garage/vehicles/${S.a1}/drive-score?days=30`, AARAV);
  assert.equal(score.status, 200, JSON.stringify(score.body));
  assert.ok(score.body.samples >= 2, JSON.stringify(score.body));
});

test("car health and running costs: owner only, figures from the logs", async () => {
  const made = await api("post", "/garage/vehicles", AARAV, { type: "car", name: "Dzire CNG", fuelType: "cng", odometerKm: 20_000 });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const car = made.body.id;
  const ago = (d) => new Date(Date.now() - d * 86_400_000).toISOString();
  const empty = await api("get", `/garage/vehicles/${car}/health`, AARAV);
  assert.equal(empty.status, 200, JSON.stringify(empty.body));
  assert.equal(empty.body.health.upkeepScore, null, "nothing logged means no score, not a perfect one");
  assert.equal(empty.body.costs.costPerKmMinor, null);

  for (const [odometerKm, day] of [[20_000, 6], [20_250, 3], [20_500, 1]])
    assert.equal((await api("post", `/garage/vehicles/${car}/fuel`, AARAV, { filledAt: ago(day), odometerKm, quantity: 10, totalCostMinor: 80_000, isFullTank: true })).status, 201);
  assert.equal((await api("post", `/garage/vehicles/${car}/maintenance`, AARAV, { type: "general_service", title: "Service", costMinor: 260_000, performedAt: ago(2) })).status, 201);
  assert.equal((await api("post", `/garage/vehicles/${car}/mods`, AARAV, { category: "wheels", name: "Alloys", costMinor: 900_000 })).status, 201);
  assert.equal((await api("post", `/garage/vehicles/${car}/reminders`, AARAV, { type: "engine_oil", title: "Engine oil", dueOdometerKm: 20_400 })).status, 201);

  const r = (await api("get", `/garage/vehicles/${car}/health`, AARAV)).body;
  assert.equal(r.economyUnit, "km/kg");
  assert.equal(r.costs.fuelMinor, 240_000);
  assert.equal(r.costs.runningMinor, 500_000, "modifications are not a running cost");
  assert.equal(r.costs.modsMinor, 900_000);
  assert.equal(r.costs.distanceKm, 500);
  assert.equal(r.costs.costPerKmMinor, 1000, "5,000 rupees over 500 km");
  assert.equal(r.costs.months.length, 12);
  assert.equal(r.health.items.find((i) => i.id === "service").state, "attention", "the oil change is 100 km overdue");
  assert.ok(r.health.upkeepScore < 100);
  assert.deepEqual(r.health.economy.map((p) => p.value), [25, 25]);
  assert.equal((await api("get", `/garage/vehicles/${car}/health`, ZARA)).status, 403);
});

test("scenic routes: share from a road-routed convoy, rate, list", async () => {
  const straight = await api("post", "/social/routes", AARAV, { convoyId: S.convoy, title: "Expressway" });
  assert.equal(straight.status, 400, "straight-line estimates cannot be shared");
  const prisma = app.get(PrismaService);
  await prisma.convoy.update({ where: { id: S.convoy }, data: { routePolyline: encodePolyline([0, 0.25, 0.5, 0.75, 1].map(along)) } });

  assert.equal((await api("post", "/social/routes", MALLORY, { convoyId: S.convoy, title: "Not mine" })).status, 403);
  const r = await api("post", "/social/routes", AARAV, { convoyId: S.convoy, title: "Ghat sunrise", region: "Western Ghats", tags: ["ghats", "sunrise"] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal((await api("post", `/social/routes/${r.body.id}/rate`, ZARA, { rating: 5 })).status, 201);
  const again = await api("post", `/social/routes/${r.body.id}/rate`, ZARA, { rating: 3 });
  assert.equal(again.body.ratingCount, 1, "re-rating replaces the earlier rating");
  assert.equal(again.body.averageRating, 3);
  const list = await api("get", "/social/routes?tag=ghats", EVE);
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.ok(list.body.some((x) => x.id === r.body.id && x.averageRating === 3 && x.myRating === null));
});

test("assistant: streaming help (public) and co-pilot (members only)", async () => {
  const help = await sse("post", "/assistant/help/stream", undefined, { message: "How does the 500 per car plan work?", voice: true });
  assert.equal(help.status, 200);
  assert.match(help.type, /text\/event-stream/);
  const text = help.events.filter((e) => e.event === "delta").map((e) => e.data.text).join("");
  assert.ok(text.length > 20, text);
  assert.equal(help.events.at(-1).event, "done");
  assert.equal(help.events.at(-1).data.mode, "rules");

  const denied = await api("post", "/assistant/stream", MALLORY, { message: "Who is behind?", convoyId: S.convoy });
  assert.equal(denied.status, 403, "errors before streaming keep their status code");
  const ask = await sse("post", "/assistant/stream", ZARA, { message: "Who needs fuel?", convoyId: S.convoy, voice: true });
  assert.equal(ask.status, 200);
  assert.ok(ask.events.some((e) => e.event === "delta"), JSON.stringify(ask.events));
  assert.equal(ask.events.at(-1).event, "done");
});

test("retention job is admin-only, keeps ping partitions ahead and drops expired months", async () => {
  assert.equal((await api("post", "/admin/maintenance/retention", AARAV)).status, 403);

  const prisma = app.get(PrismaService);
  const monthName = (d) => `LocationPing_p${d.toISOString().slice(0, 7).replace("-", "_")}`;
  const partitions = async () =>
    (await prisma.$queryRaw`SELECT c.relname AS name FROM pg_inherits i JOIN pg_class c ON c.oid = i.inhrelid WHERE i.inhparent = '"LocationPing"'::regclass`).map((r) => r.name);

  // A month past the longest plan window (730 days) holding one ping: the job drops the whole month.
  const expired = new Date(Date.UTC(new Date().getUTCFullYear() - 3, 0, 15));
  await prisma.$queryRaw`SELECT "kaafila_ensure_location_ping_partition"(${expired.toISOString().slice(0, 10)}::date)`;
  await prisma.locationPing.create({ data: { convoyId: S.convoy, vehicleId: S.a1, lat: 19, lng: 73, speedKph: 0, headingDeg: 0, capturedAt: expired } });
  assert.ok((await partitions()).includes(monthName(expired)));

  const r = await api("post", "/admin/maintenance/retention", ADMIN);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(typeof r.body.explorerPings, "number");
  assert.equal(typeof r.body.durationMs, "number");
  assert.ok(r.body.partitionsDropped.includes(monthName(expired)), JSON.stringify(r.body));
  assert.equal(await prisma.locationPing.count({ where: { convoyId: S.convoy, capturedAt: expired } }), 0);

  // This month and the next three are ready, and live pings went to monthly partitions, not the default.
  const now = new Date();
  const names = await partitions();
  for (let i = 0; i <= 3; i++) {
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1));
    assert.ok(names.includes(monthName(month)), `missing partition ${monthName(month)}`);
  }
  const [{ n }] = await prisma.$queryRaw`SELECT count(*)::int AS n FROM "LocationPing_default" WHERE "convoyId" = ${S.convoy}`;
  assert.equal(n, 0);
  assert.ok((await prisma.locationPing.count({ where: { convoyId: S.convoy } })) > 0, "earlier pings are still stored");
});

test("account deletion: confirm phrase, cleanup, token stops working", async () => {
  const me = await api("get", "/users/me", DEL);
  assert.equal(me.status, 200);
  const car = await api("post", "/garage/vehicles", DEL, { type: "car", name: "Swift", fuelType: "petrol" });
  assert.equal(car.status, 201, JSON.stringify(car.body));
  const c = await api("post", "/convoys", DEL, { name: "Solo run", origin: O, destination: D, vehicleId: car.body.id });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal((await api("post", "/social/posts", DEL, { body: "bye" })).status, 201);

  assert.equal((await api("delete", "/users/me", DEL, { confirm: "delete" })).status, 400);
  const del = await api("delete", "/users/me", DEL, { confirm: "DELETE MY ACCOUNT" });
  assert.equal(del.status, 200, JSON.stringify(del.body));
  assert.equal(del.body.deleted, true);
  assert.equal(del.body.convoysClosed, 1);
  assert.equal((await api("get", "/users/me", DEL)).status, 401);

  const prisma = app.get(PrismaService);
  const row = await prisma.user.findUnique({ where: { id: me.body.id } });
  assert.equal(row.displayName, "Deleted user");
  assert.ok(row.deletedAt);
  assert.equal(await prisma.vehicle.count({ where: { userId: me.body.id } }), 0);
  assert.equal(await prisma.post.count({ where: { authorId: me.body.id } }), 0);
});

test("socket: handshake auth, membership, live fan-out", async () => {
  const connect = (token) =>
    new Promise((resolve, reject) => {
      const s = io(baseUrl, { auth: { token }, transports: ["websocket"], reconnection: false, timeout: 8000 });
      const t = setTimeout(() => (s.disconnect(), reject(new Error("connect timeout"))), 10_000);
      s.on("connect", () => (clearTimeout(t), resolve(s)));
      s.on("connect_error", (e) => (clearTimeout(t), s.disconnect(), reject(e)));
    });
  await assert.rejects(connect("bogus"), /Invalid|unauthorized|token|Authentication/i);

  const outsider = await connect(tok("mallory"));
  const denied = await outsider.timeout(5000).emitWithAck("convoy:join", { convoyId: S.convoy });
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);
  outsider.disconnect();

  const zara = await connect(ZARA);
  const aarav = await connect(AARAV);
  const joined = await zara.timeout(5000).emitWithAck("convoy:join", { convoyId: S.convoy });
  assert.equal(joined.ok, true, JSON.stringify(joined));
  assert.ok(joined.data.vehicles.length >= 2);
  await aarav.timeout(5000).emitWithAck("convoy:join", { convoyId: S.convoy });

  const update = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("no location:update broadcast within 8 s")), 8000);
    zara.on("location:update", (v) => (clearTimeout(t), resolve(v)));
  });
  await new Promise((r) => setTimeout(r, 2100));
  const ack = await aarav.timeout(5000).emitWithAck("location:ping", { convoyId: S.convoy, vehicleId: S.a1, ...along(0.21), speedKph: 84, headingDeg: 140, capturedAt: new Date(Date.now() + 55_000).toISOString() });
  assert.equal(ack.ok, true, JSON.stringify(ack));
  assert.equal(ack.data.accepted, true, JSON.stringify(ack));
  const got = await update;
  assert.equal(got.vehicleId, S.a1);

  const bad = await aarav.timeout(5000).emitWithAck("location:ping", { convoyId: S.convoy, vehicleId: S.a1, lat: 999 });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 400);
  zara.disconnect();
  aarav.disconnect();
});
