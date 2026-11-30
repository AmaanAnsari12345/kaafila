/**
 * Socket-tier load test. Many convoys of cars stream location pings over Socket.IO while the
 * script measures what a driver feels:
 *
 *   - ack latency      location:ping emitted → server acknowledged
 *   - fan-out latency  ping captured on one car → location:update shown on the other cars
 *                      (BLUEPRINT §10 target: p95 < 1 s)
 *   - delivery ratio   updates received by the other cars / updates expected
 *
 * It exits non-zero when a threshold fails, so it can gate a release.
 *
 *   LOAD_TARGET=https://staging-api.example.com LOAD_CONVOYS=50 LOAD_CARS=5 LOAD_DURATION_S=300 \
 *     pnpm --filter @kaafila/api test:load
 *
 * The target must accept dev tokens (NODE_ENV is not production and ALLOW_DEV_TOKEN=true), so
 * point it at staging or a local stack, never production. With LOAD_DRIVE=1 (default) each
 * convoy's leader buys sandbox Drive seats so cars ping every 2 s; if the target has live
 * payment keys the sandbox is unavailable and cars fall back to the Explorer 10 s cadence.
 *
 * Settings (environment variables):
 *   LOAD_TARGET        API origin (REST is under /v1, Socket.IO at the root)   http://localhost:4000
 *   LOAD_CONVOYS       convoys to create                                        5
 *   LOAD_CARS          cars per convoy, leader included                         4
 *   LOAD_DURATION_S    measured driving time after everyone has joined          60
 *   LOAD_RAMP_S        spread socket connections over this many seconds         10
 *   LOAD_DRIVE         1 = buy sandbox Drive seats (2 s cadence), 0 = Explorer   1
 *   LOAD_STATE_FILE    save fixtures here and reuse them on the next run        (none)
 *   LOAD_RUN_ID        namespace for users and convoys                          time-based
 *   LOAD_P95_MS        fan-out p95 threshold                                    1000
 *   LOAD_MAX_ERROR_PCT ping errors + timeouts allowed, percent of pings sent    1
 *   LOAD_MIN_DELIVERY_PCT  fan-out deliveries required, percent of expected      99
 *   LOAD_REPORT_FILE   also write the JSON summary here                         (none)
 *
 * Setup goes through the REST API's per-IP rate limits (convoy creation and checkout 10/min,
 * joins 20/min, 240 requests/min overall; exceeding one blocks it for a minute), so one IP sets
 * up about 5 five-car convoys a minute. The script waits out 429 responses. Use LOAD_STATE_FILE
 * to set up once and rerun only the driving phase. One process comfortably drives a few thousand sockets; for
 * more, run several processes with different LOAD_RUN_IDs and add up the results. If the
 * report's generator event-loop delay is high, the load generator (not the server) is the
 * bottleneck and the latencies are pessimistic.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { io } = createRequire(path.join(here, "../../../web/package.json"))("socket.io-client");

const env = (name, fallback) => process.env[name] ?? fallback;
const num = (name, fallback) => {
  const v = Number(env(name, fallback));
  if (!Number.isFinite(v) || v < 0) throw new Error(`${name} must be a non-negative number`);
  return v;
};

const cfg = {
  target: env("LOAD_TARGET", "http://localhost:4000").replace(/\/$/, ""),
  convoys: num("LOAD_CONVOYS", 5),
  cars: Math.max(2, num("LOAD_CARS", 4)),
  durationS: num("LOAD_DURATION_S", 60),
  rampS: num("LOAD_RAMP_S", 10),
  drive: env("LOAD_DRIVE", "1") === "1",
  stateFile: process.env.LOAD_STATE_FILE,
  runId: env("LOAD_RUN_ID", Date.now().toString(36)).replace(/[^a-zA-Z0-9]/g, "").slice(0, 10),
  p95Ms: num("LOAD_P95_MS", 1000),
  maxErrorPct: num("LOAD_MAX_ERROR_PCT", 1),
  minDeliveryPct: num("LOAD_MIN_DELIVERY_PCT", 99),
  reportFile: process.env.LOAD_REPORT_FILE
};

const log = (...args) => console.log(`[load ${new Date().toISOString().slice(11, 19)}]`, ...args);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ------------------------------- measurement ------------------------------- */

/** Fixed-memory latency histogram: 1 ms buckets up to 30 s. */
class Histogram {
  constructor(maxMs = 30_000) {
    this.buckets = new Uint32Array(maxMs + 1);
    this.count = 0;
    this.max = 0;
  }
  add(ms) {
    const v = Math.max(0, Math.round(ms));
    this.buckets[Math.min(v, this.buckets.length - 1)]++;
    this.count++;
    if (v > this.max) this.max = v;
  }
  percentile(p) {
    if (!this.count) return null;
    const rank = Math.ceil((p / 100) * this.count);
    let seen = 0;
    for (let i = 0; i < this.buckets.length; i++) {
      seen += this.buckets[i];
      if (seen >= rank) return i;
    }
    return this.max;
  }
  summary() {
    return { count: this.count, p50: this.percentile(50), p95: this.percentile(95), p99: this.percentile(99), max: this.count ? this.max : null };
  }
}

const stats = {
  connect: new Histogram(),
  join: new Histogram(),
  ack: new Histogram(),
  fanout: new Histogram(),
  connectFailures: 0,
  joinFailures: 0,
  disconnects: {},
  pingsSent: 0,
  accepted: 0,
  rejected: {},
  errors: {},
  timeouts: 0,
  expectedDeliveries: 0,
  deliveries: 0
};
const bump = (bag, key) => (bag[key] = (bag[key] ?? 0) + 1);

/* ---------------------------------- setup ---------------------------------- */

let lastRateLimitLog = 0;

async function call(method, url, token, body) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const res = await fetch(`${cfg.target}/v1${url}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 5000;
      if (Date.now() - lastRateLimitLog > wait) {
        lastRateLimitLog = Date.now();
        log(`setup hit an API rate limit (${method.toUpperCase()} ${url.replace(/\/[a-z0-9]{20,}/gi, "/:id")}); waiting ${Math.round(wait / 1000)} s`);
      }
      await sleep(wait);
      continue;
    }
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 300)}`);
    return json;
  }
  throw new Error(`${method} ${url}: still rate limited after 30 attempts`);
}

// Corridors fan out around Navi Mumbai so convoys don't sit on top of each other.
const BASE = { lat: 19.0771, lng: 72.9986 };
function corridor(i) {
  const angle = (i * 137.5 * Math.PI) / 180; // golden-angle spread
  const origin = { lat: BASE.lat + 0.05 * Math.sin(angle), lng: BASE.lng + 0.05 * Math.cos(angle) };
  const destination = { lat: origin.lat + 0.6 * Math.sin(angle), lng: origin.lng + 0.6 * Math.cos(angle) };
  return { origin, destination };
}

async function setupConvoy(i) {
  const cars = [];
  for (let j = 0; j < cfg.cars; j++) {
    const token = `dev-token:ld${cfg.runId}c${i}v${j}`;
    const vehicle = await call("post", "/garage/vehicles", token, { type: "car", name: `Load car ${i}.${j}`, fuelType: "petrol", rangeKmFull: 600 });
    cars.push({ token, vehicleId: vehicle.id });
  }
  const { origin, destination } = corridor(i);
  const convoy = await call("post", "/convoys", cars[0].token, { name: `Load ${cfg.runId} #${i}`, origin, destination, vehicleId: cars[0].vehicleId });
  for (const car of cars.slice(1)) await call("post", "/convoys/join", car.token, { inviteCode: convoy.inviteCode, vehicleId: car.vehicleId });

  let plan = "explorer";
  if (cfg.drive) {
    const checkout = await call("post", "/billing/checkout", cars[0].token, { provider: "razorpay", vehicles: cars.length, vehicleIds: cars.map((c) => c.vehicleId) });
    if (checkout.provider === "sandbox") {
      await call("post", `/billing/subscriptions/${checkout.subscriptionId}/sandbox-activate`, cars[0].token);
      plan = "drive";
    }
  }
  return { convoyId: convoy.id, origin, destination, plan, cars };
}

async function setup() {
  if (cfg.stateFile && existsSync(cfg.stateFile)) {
    const saved = JSON.parse(readFileSync(cfg.stateFile, "utf8"));
    if (saved.target === cfg.target && saved.convoys.length >= cfg.convoys && saved.convoys[0]?.cars.length >= cfg.cars) {
      log(`reusing ${cfg.convoys} convoys from ${cfg.stateFile} (run ${saved.runId})`);
      return saved.convoys.slice(0, cfg.convoys).map((c) => ({ ...c, cars: c.cars.slice(0, cfg.cars) }));
    }
    log(`${cfg.stateFile} does not match these settings; creating new fixtures`);
  }

  log(`setting up ${cfg.convoys} convoys × ${cfg.cars} cars on ${cfg.target} (run ${cfg.runId})`);
  const convoys = [];
  const queue = Array.from({ length: cfg.convoys }, (_, i) => i);
  const workers = Array.from({ length: Math.min(4, cfg.convoys) }, async () => {
    while (queue.length) {
      const i = queue.shift();
      convoys[i] = await setupConvoy(i);
      if (convoys.filter(Boolean).length % 10 === 0) log(`  ${convoys.filter(Boolean).length}/${cfg.convoys} convoys ready`);
    }
  });
  await Promise.all(workers);

  const explorer = convoys.filter((c) => c.plan !== "drive").length;
  if (cfg.drive && explorer) log(`sandbox checkout unavailable for ${explorer} convoys: those cars ping at the Explorer cadence (10 s)`);
  if (cfg.stateFile) {
    writeFileSync(cfg.stateFile, JSON.stringify({ target: cfg.target, runId: cfg.runId, convoys }, null, 2));
    log(`fixtures saved to ${cfg.stateFile}`);
  }
  return convoys;
}

/* --------------------------------- driving --------------------------------- */

function connect(token) {
  return new Promise((resolve, reject) => {
    const started = performance.now();
    const socket = io(cfg.target, { auth: { token }, transports: ["websocket"], reconnection: false, timeout: 15_000 });
    socket.once("connect", () => {
      stats.connect.add(performance.now() - started);
      resolve(socket);
    });
    socket.once("connect_error", (err) => {
      socket.disconnect();
      reject(err);
    });
  });
}

/** Bearing in degrees from a to b (flat approximation, fine for a heading field). */
const bearing = (a, b) => ((Math.atan2(b.lng - a.lng, b.lat - a.lat) * 180) / Math.PI + 360) % 360;

async function drive(convoys) {
  const total = convoys.length * cfg.cars;
  const rampGapMs = total > 1 ? (cfg.rampS * 1000) / total : 0;
  const cars = [];
  let measuring = false;

  log(`connecting ${total} sockets over ${cfg.rampS} s`);
  let index = 0;
  const connects = [];
  for (const convoy of convoys) {
    convoy.joined = 0;
    for (const [j, car] of convoy.cars.entries()) {
      const delay = rampGapMs * index++;
      connects.push(
        (async () => {
          await sleep(delay);
          let socket;
          try {
            socket = await connect(car.token);
          } catch {
            stats.connectFailures++;
            return;
          }
          let joined = false;
          socket.on("disconnect", (reason) => {
            if (reason !== "io client disconnect") bump(stats.disconnects, reason);
            if (joined) convoy.joined--; // the others no longer expect this car to see their updates
            joined = false;
          });
          socket.on("location:update", (state) => {
            if (!measuring || state.vehicleId === car.vehicleId) return;
            stats.deliveries++;
            stats.fanout.add(Date.now() - Date.parse(state.capturedAtIso));
          });
          const started = performance.now();
          try {
            const ack = await socket.timeout(15_000).emitWithAck("convoy:join", { convoyId: convoy.convoyId });
            if (!ack?.ok) throw new Error(ack?.error ?? "join refused");
            stats.join.add(performance.now() - started);
            convoy.joined++;
            joined = true;
            cars.push({ socket, car, convoy, seat: j });
          } catch {
            stats.joinFailures++;
            socket.disconnect();
          }
        })()
      );
    }
  }
  await Promise.all(connects);
  log(`${cars.length}/${total} cars connected and joined; driving for ${cfg.durationS} s`);
  if (!cars.length) return;

  const lag = monitorEventLoopDelay({ resolution: 20 });
  lag.enable();
  measuring = true;
  const startedAt = Date.now();
  const endsAt = startedAt + cfg.durationS * 1000;
  const inflight = new Set();

  const timers = cars.map(({ socket, car, convoy, seat }) => {
    const cadenceMs = convoy.plan === "drive" ? 2000 : 10_000;
    const heading = bearing(convoy.origin, convoy.destination);
    let fuel = 80 - seat * 7;
    const tick = () => {
      if (Date.now() >= endsAt || !socket.connected) return;
      // Cars spread along the corridor, the leader in front, each moving at ~80 km/h.
      const progress = Math.min(1, (Date.now() - startedAt) / (cfg.durationS * 1000) * 0.2 + 0.02 * (cfg.cars - seat));
      const lat = convoy.origin.lat + (convoy.destination.lat - convoy.origin.lat) * progress;
      const lng = convoy.origin.lng + (convoy.destination.lng - convoy.origin.lng) * progress;
      fuel = Math.max(5, fuel - 0.01);
      const payload = { convoyId: convoy.convoyId, vehicleId: car.vehicleId, lat, lng, speedKph: 78 + seat, headingDeg: heading, accuracyMeters: 8, fuelPct: fuel, capturedAt: new Date().toISOString() };
      stats.pingsSent++;
      const sent = performance.now();
      const p = socket
        .timeout(10_000)
        .emitWithAck("location:ping", payload)
        .then((ack) => {
          stats.ack.add(performance.now() - sent);
          if (!ack?.ok) return bump(stats.errors, String(ack?.status ?? ack?.error ?? "unknown"));
          if (ack.data?.accepted) {
            stats.accepted++;
            // Everyone else in the convoy who is connected should see this update.
            stats.expectedDeliveries += Math.max(0, convoy.joined - 1);
          } else bump(stats.rejected, ack.data?.reason ?? "unknown");
        })
        .catch(() => stats.timeouts++)
        .finally(() => inflight.delete(p));
      inflight.add(p);
    };
    // Random phase so pings don't arrive in lockstep; +50 ms keeps us outside the server's 300 ms throttle slack.
    const first = setTimeout(() => {
      tick();
      timer.handle = setInterval(tick, cadenceMs + 50);
    }, Math.random() * cadenceMs);
    const timer = { first, handle: undefined };
    return timer;
  });

  const progress = setInterval(() => {
    const f = stats.fanout.summary();
    log(`  ${Math.round((Date.now() - startedAt) / 1000)} s: ${stats.pingsSent} pings, ${stats.accepted} accepted, fan-out p95 ${f.p95 ?? "-"} ms, ${Object.values(stats.disconnects).reduce((a, b) => a + b, 0)} drops`);
  }, 15_000);

  await sleep(cfg.durationS * 1000);
  for (const t of timers) {
    clearTimeout(t.first);
    if (t.handle) clearInterval(t.handle);
  }
  clearInterval(progress);
  await Promise.allSettled([...inflight]);
  await sleep(1500); // let the last broadcasts land
  measuring = false;
  lag.disable();
  stats.generatorLoopDelayP99Ms = Math.round(lag.percentile(99) / 1e6);
  for (const { socket } of cars) socket.disconnect();
}

/* --------------------------------- report ---------------------------------- */

function report() {
  const errors = Object.values(stats.errors).reduce((a, b) => a + b, 0) + stats.timeouts;
  const errorPct = stats.pingsSent ? (errors / stats.pingsSent) * 100 : 0;
  const deliveryPct = stats.expectedDeliveries ? (stats.deliveries / stats.expectedDeliveries) * 100 : 100;
  const fanout = stats.fanout.summary();
  const checks = [
    { name: `fan-out p95 ≤ ${cfg.p95Ms} ms`, pass: fanout.p95 !== null && fanout.p95 <= cfg.p95Ms, value: fanout.p95 },
    { name: `ping errors + timeouts ≤ ${cfg.maxErrorPct}%`, pass: errorPct <= cfg.maxErrorPct, value: Number(errorPct.toFixed(3)) },
    { name: `deliveries ≥ ${cfg.minDeliveryPct}% of expected`, pass: deliveryPct >= cfg.minDeliveryPct, value: Number(deliveryPct.toFixed(2)) },
    { name: "every socket connected and joined", pass: stats.connectFailures + stats.joinFailures === 0, value: stats.connectFailures + stats.joinFailures }
  ];
  const summary = {
    target: cfg.target,
    runId: cfg.runId,
    convoys: cfg.convoys,
    carsPerConvoy: cfg.cars,
    durationS: cfg.durationS,
    connectMs: stats.connect.summary(),
    joinMs: stats.join.summary(),
    ackMs: stats.ack.summary(),
    fanoutMs: fanout,
    pingsSent: stats.pingsSent,
    pingsPerSecond: Number((stats.pingsSent / Math.max(1, cfg.durationS)).toFixed(1)),
    accepted: stats.accepted,
    rejected: stats.rejected,
    errors: stats.errors,
    timeouts: stats.timeouts,
    deliveries: stats.deliveries,
    expectedDeliveries: stats.expectedDeliveries,
    connectFailures: stats.connectFailures,
    joinFailures: stats.joinFailures,
    unexpectedDisconnects: stats.disconnects,
    generatorLoopDelayP99Ms: stats.generatorLoopDelayP99Ms ?? null,
    checks,
    pass: checks.every((c) => c.pass)
  };

  const fmt = (h) => (h.count ? `p50 ${h.p50}  p95 ${h.p95}  p99 ${h.p99}  max ${h.max} ms  (n=${h.count})` : "no samples");
  console.log("\n── KAAFILA socket load test ──────────────────────────────");
  console.log(`target        ${cfg.target}  (${cfg.convoys} convoys × ${cfg.cars} cars, ${cfg.durationS} s)`);
  console.log(`connect       ${fmt(summary.connectMs)}`);
  console.log(`join          ${fmt(summary.joinMs)}`);
  console.log(`ping ack      ${fmt(summary.ackMs)}`);
  console.log(`fan-out       ${fmt(summary.fanoutMs)}`);
  console.log(`pings         ${summary.pingsSent} sent (${summary.pingsPerSecond}/s), ${summary.accepted} accepted, rejected ${JSON.stringify(summary.rejected)}`);
  console.log(`failures      errors ${JSON.stringify(summary.errors)}, timeouts ${summary.timeouts}, drops ${JSON.stringify(summary.unexpectedDisconnects)}`);
  console.log(`deliveries    ${summary.deliveries}/${summary.expectedDeliveries}`);
  console.log(`generator     event-loop delay p99 ${summary.generatorLoopDelayP99Ms} ms${summary.generatorLoopDelayP99Ms > 100 ? "  ⚠ generator saturated: split the load across processes" : ""}`);
  for (const c of checks) console.log(`${c.pass ? "PASS" : "FAIL"}          ${c.name} (${c.value})`);
  console.log("──────────────────────────────────────────────────────────\n");
  if (cfg.reportFile) writeFileSync(cfg.reportFile, JSON.stringify(summary, null, 2));
  return summary;
}

const convoys = await setup();
await drive(convoys);
const summary = report();
process.exit(summary.pass ? 0 : 1);
