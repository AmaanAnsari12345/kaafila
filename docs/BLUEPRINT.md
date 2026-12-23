# KAAFILA — System Blueprint v2

Status date: 2026-11-30. This document is the single source of truth for what KAAFILA is, how it is built, and what is shipped versus planned. Every external constraint below links to its source. Anything marked **Roadmap** is not implemented yet.

---

## 1. Positioning (honest)

KAAFILA is a **group-driving operating system**: it keeps several cars, their drivers and their passengers coordinated from the moment a trip is planned until the last expense is settled.

It does **not** try to out-map Google Maps. Google has better base-map data, traffic and global POI coverage, and we say so. KAAFILA wins on what single-car navigation apps do not do:

| Problem on a group trip | Single-car nav apps | KAAFILA |
|---|---|---|
| "Where is everyone, and who fell behind?" | Location sharing, no formation awareness | Route-projected formation: order, gaps, convoy stretch, sweeper detection |
| "Leader is too fast, the tail is lost" | — | **Elastic Band** advice to the leader with a target speed delta |
| "Who runs out of fuel first?" | — | **Weakest-Link Range** planner across every car |
| "Where do we regroup?" | Search a place | **Fair Regroup**: the stop that minimises the worst ETA across scattered cars |
| "No signal on the ghat section" | — | **Dead-Zone Forecast** learned from past convoys' ping gaps |
| "Splitting fuel and tolls" | — | **Kitty**: shared ledger + minimum-transfer settlement + UPI links |
| "Family wants to follow" | Per-person sharing | Expiring, read-only **family follow link** for the whole convoy |
| "Crash on the highway" | Phone OS crash detection (some devices) | Convoy-wide SOS: countdown, leader + sweeper alerting, location, medical card |

## 2. Users and the convoy journey

Personas: **Organiser** (plans trips, pays for the group), **Driver**, **Co-driver/Navigator** (operates the app while the driver drives), **Family follower** (no account), **Club admin**, **Meetup host**, **Platform admin**.

```mermaid
flowchart LR
  P[Plan route + stops] --> I[Invite: link / code / QR]
  I --> B[Board: pick vehicle, pair devices, pre-trip checklist]
  B --> D[Drive: live formation, quick signals, voice, intel]
  D --> X{Incident?}
  X -- hazard / lost car / low fuel --> R[Regroup / reroute / refuel]
  X -- crash / medical --> S[SOS: countdown, alert, guide]
  R --> D
  S --> D
  D --> A[Arrive]
  A --> K[Recap: journey report, kitty settlement, posts, ratings]
```

Hands-free rule: while a vehicle is moving above 10 km/h, the driver's UI exposes only large one-tap controls (quick signals, PTT, SOS). Typing surfaces are for the navigator or for stopped vehicles. The assistant answers by voice where the browser supports `speechSynthesis`.

## 3. Feature catalogue

Legend: **Built** = implemented in this repository in this pass (API and/or web), **Roadmap** = designed, not implemented.

### 3.1 Convoy core
| Feature | Status |
|---|---|
| Create convoy with route (OSRM-compatible or Google Routes), invite code, join link, QR | Built |
| Membership roles: owner, leader, sweeper, driver, navigator, family, viewer; promote/remove | Built |
| Membership enforcement on every REST call and every socket room join | Built |
| Live tracking over Socket.IO with Redis hot state; durable pings in Postgres | Built |
| Route-projected formation (chainage, cross-track, gaps, stretch, auto-sweeper) | Built |
| Off-route detection (cross-track distance threshold) | Built |
| Breadcrumb "Ghost Leader" trail: the exact path the leader drove | Built |
| Quick signals (need fuel, washroom, slow down, pull over, I'm OK, flat tyre, …) with spoken read-out | Built |
| Convoy chat | Built |
| Regroup point set by leader, broadcast to all | Built |
| Socket.IO Redis adapter for multi-instance fan-out | Built (enabled when `REDIS_URL` set) |
| Group calls (LiveKit): convoy channels — main, leaders, emergency — with hold-to-talk; drivers publish microphone only (no video while driving); viewers/family listen-only | Built (`/calls`) |
| Club lounges: video, screen share, open mic for parked planning sessions | Built (`/calls`) |
| Turn-by-turn voice navigation | Roadmap (native app) |

### 3.2 Signature intelligence (the "nobody does this" set)
| Feature | How it works | Status |
|---|---|---|
| **Elastic Band** | Stretch = lead chainage − tail chainage. Above thresholds the leader gets "ease off by N km/h"; above the hard limit the convoy gets a regroup prompt. | Built |
| **Weakest-Link Range** | Each car's usable range = fuel % × full-tank range − reserve. Convoy range = minimum. Recommends the last stop on the route before that car runs dry. | Built |
| **Fair Regroup** | For candidate stops, estimate each car's ETA; pick the stop minimising the *maximum* ETA (minimax), tie-break by total. | Built |
| **Dead-Zone Forecast** | Every gap > 60 s between a car's consecutive pings marks the geohash-6 cells along that segment. Cells with repeated gaps are surfaced ahead of the convoy so it regroups *before* the dead zone. Learned from our own traffic, so it improves with usage. | Built |
| **Convoy Pulse (fatigue)** | Continuous driving time per vehicle from pings; prompts a 15-minute break after 2 hours (common guidance from road-safety agencies, e.g. [NT Govt](https://nt.gov.au/driving/safety/fatigue-and-driving), [SA](https://mylicence.sa.gov.au/safe-driving-tips/fatigue), [Brake](https://brake.org.uk/get-involved/take-action/mybrake/knowledge-centre/driver-fatigue)). Thresholds configurable. | Built |
| **Crash-detect SOS** | `DeviceMotion` magnitude spike + speed collapse → 20-second cancellable countdown → convoy SOS with location and medical card. **Not a certified safety system**; it supplements, never replaces, calling emergency services. | Built (web heuristic) |
| **Kitty** | Shared expenses per convoy, equal/by-car/custom splits, minimum-transfer settlement (≤ n−1 transfers), `upi://pay` deep links. | Built |
| **Family follow link** | Signed random token, read-only, expiring, revocable; shows convoy positions only. | Built |
| **Co-pilot pairing** | Pair a second device (tablet on the dash, passenger phone) to a car with a 6-digit code/QR so the navigator operates while the driver drives. | Built |
| Convoy formation replay / trip story video | Roadmap |

### 3.3 Safety and roadside
| Feature | Status |
|---|---|
| Manual SOS with types (crash, medical, breakdown, security), acknowledge/resolve timeline | Built |
| Emergency numbers by country (curated, with source notes; "verify locally" disclaimer) | Built |
| Offline breakdown guides (flat tyre, overheating, dead battery, brake fade, accident scene, fire, flood, low fuel/charge, lost from convoy) cached by the service worker | Built |
| Nearby services by category (fuel, EV charging, hospital, police, mechanic, tyre, toilets, food, lodging) via Overpass, cached per geohash | Built |
| Community road reports (pothole, accident, police check, flooding, roadwork, debris, animal, fog, closure) with confirm/dismiss voting and auto-expiry | Built |
| Route weather (Open-Meteo-compatible) | Built (needs commercial key in production, see §7) |
| Web Push (VAPID) for SOS, critical quick signals and meetup waitlist promotion when the app is backgrounded; dead subscriptions pruned on 404/410 | Built (iPhone: installed PWA on iOS 16.4+) |
| Integration with official emergency dispatch | Roadmap (needs partnerships) |

### 3.4 Car care (Garage)
| Feature | Status |
|---|---|
| Vehicles with fuel type, tank/battery range, odometer, photos, showcase flag | Built |
| Maintenance log with cost | Built |
| Service reminders by date and/or odometer with interval auto-roll | Built |
| Document vault with expiry alerts (insurance, registration, pollution certificate, permit, FASTag, licence) | Built (metadata; file storage via signed URLs Roadmap) |
| Pre-trip checklist | Built |
| OBD-II over Web Bluetooth (ELM327 BLE): RPM, speed, coolant, fuel level, voltage, load, DTCs | Built (Chrome/Edge only) |
| Fuel log with full-to-full economy (km/L, km/kg for CNG or km/kWh), best economy, cost per km | Built |
| Build sheet: modifications by category, shown on the public garage showcase | Built |
| Smooth-driving score from stored pings (harsh braking ≥ 0.35 g, harsh acceleration ≥ 0.30 g, debounced; needs ≥ 5 km) | Built (beta; GPS-speed derived, not an insurance score) |
| Car health: upkeep score from overdue, expired or changing items; charging-voltage, engine-temperature and economy trends. Information only, never "safe to drive" | Built (beta) |
| Running costs: last 12 months of fuel, servicing and modifications, average per month, cost per km | Built (beta) |
| AI Mechanic: symptoms, fault codes or a photo → urgency, likely causes, what to do and what to tell the workshop. Fixed safety rules set a minimum urgency the model can't lower, and run on the phone with no signal | Built (beta; answer quality with a live key not yet verified) |
| Smart Scan: a photo of a fuel bill, service invoice or document fills in the form for the owner to check and save | Built (beta, Drive; reading accuracy with a live key not yet verified) |
| Workshop marketplace / bookings | Roadmap (2027 Q4) |

### 3.5 Social, clubs, meetups
| Feature | Status |
|---|---|
| Profiles with handle, garage showcase, follows | Built |
| Clubs: create, join, public/private, club feed | Built |
| Posts, comments, likes, report content | Built |
| Meetups: create → admin review → published; capacity + waitlist; RSVP with vehicle; QR check-in code | Built |
| Scenic routes library: share the planned route of a road-routed convoy (never live positions), tag, rate 1–5 (one rating per person), "Drive this route" creates a convoy pinned with via-points | Built (beta) |
| Paid meetup ticketing | Roadmap |
| Leaderboards / badges | Roadmap |

### 3.6 Assistant
In-journey assistant on Claude (`claude-opus-5-5`) with tools that read live convoy state: formation, intel, nearby services, weather, emergency numbers, breakdown guides, vehicle care status. Server-side fallback chain enabled. When `ANTHROPIC_API_KEY` is not set, a deterministic rule-based responder answers from the same intel so the feature degrades instead of failing. **Built**.

**Voice mode (Built, beta).** A full-screen, hands-free conversation (Alt+V or the floating orb on every page). Speech is recognised in the browser (Web Speech API where available, typing fallback otherwise); the answer streams over Server-Sent Events (`POST /assistant/stream`, `POST /assistant/help/stream`) and is spoken sentence by sentence with `speechSynthesis`, so audio starts after the first sentence instead of the whole answer. Latency levers: streaming, `output_config.effort` `low` for voice (`ASSISTANT_VOICE_EFFORT`), the product knowledge block and safety rules sent as a cached system prefix, sentence-level TTS, and interrupt-on-tap (the request is aborted server-side). The overlay shows measured time to first word, first audio and completion. Signed-out visitors get an app-help mode with no tools and no convoy data, limited to 15 questions per client per hour and `ASSISTANT_PUBLIC_DAILY_LIMIT` per day. Emergencies always lead with "call the local emergency number".

Why Messages API + tool use rather than Managed Agents: the tools are sub-second reads against our own database, no sandbox is needed, and in-car latency matters. Managed Agents remains an option for long-running, multi-step planning jobs (e.g. "plan a 7-day Ladakh trip for 12 cars").

**Trip Architect (Built, beta).** One sentence ("4 cars from Mumbai to Goa via Kolhapur, tomorrow 6 am") fills in the create-convoy form. The model only extracts names, times and numbers from the sentence; places come from the geocoder and distances from the router, so it can't invent a town or a travel time. The organiser checks and creates. Without a key a rule-based parser does the same for common phrasings.

**AI gateway (Built).** Every Claude call goes through `AiGateway`: hourly and monthly limits per person, a daily spend brake for the whole service, a circuit breaker (5 failures in a row → 30 s of rule-based answers), and one `AiUsage` row per request with tokens, time and estimated cost but no question or answer text (kept 400 days; unlinked from the person when the account is deleted). Requests that fail aren't counted against the person.

**While driving.** The Mechanic, scanning, Trip Architect, health and cost screens lock above 10 km/h when location is already allowed, with an "I'm a passenger" unlock.

### 3.7 Admin and controls
| Feature | Status |
|---|---|
| AI & services: estimated spend and answers by day and feature, limits, state of each outside service | Built |
| Live metrics from the database (users, live convoys, active cars, open SOS, MRR from active seats) | Built |
| Users: search, suspend/unsuspend, role change | Built |
| Convoys: live list, force-end | Built |
| SOS console | Built |
| Moderation queue: reports, road reports, posts (hide/restore) | Built |
| Meetup review: approve/reject | Built |
| Announcements (global or per country) | Built |
| Feature flags with percentage rollout, backed by a typed feature registry (live / beta / planned) and stable per-user buckets (FNV-1a) | Built |
| Data retention job (hourly, Redis-locked, batched) with manual trigger and audit entry | Built |
| Audit log for every admin mutation | Built |
| Revenue: MRR, seats, subscriptions by status | Built |

## 4. Pricing and billing

**KAAFILA Drive: ₹500 per car per month.**

| Plan | Price | Who it's for | Limits |
|---|---|---|---|
| Explorer | Free | Try it, occasional trips | Car can join convoys; 10 s location cadence; 7-day history; no assistant, no journey recording, no OBD telemetry history |
| **Drive** | **₹500 / car / month** | Every car that drives with KAAFILA regularly | 2 s cadence, all intelligence, assistant, journey recording + replay, OBD, garage reminders, 365-day history, family links, kitty |
| Fleet / Events | Custom quote | Tour operators, wedding fleets, corporate | Drive features + SLA, invoicing, bulk onboarding |

Mechanics:
- Seats are **per vehicle**. A buyer purchases N seats (Razorpay subscription `quantity` = N, or Stripe line item `quantity` = N) and assigns them to vehicles — their own or group members' (an organiser can sponsor a whole convoy).
- Entitlements are evaluated per vehicle on the server; the client never decides plan status.
- **Tax mode** is configurable: `PRICE_TAX_MODE=inclusive` (default — the customer pays exactly ₹500, GST is carved out) or `exclusive` (₹500 + 18% GST = ₹590). GST on SaaS is 18% ([India Briefing](https://www.india-briefing.com/news/gst-compliance-for-saas-and-cloud-computing-in-india-explained-39021.html), unchanged by GST 2.0). Confirm the SAC code and invoicing with a tax adviser.
- **RBI e-mandate rule**: recurring debits above ₹15,000 per transaction need additional authentication every time ([RBI Master Direction](https://rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=13374)). At ₹500 per car, a single subscription of 31+ cars crosses that line. The checkout warns and suggests splitting into several subscriptions or per-driver billing.
- India: Razorpay Subscriptions. International: Stripe Checkout with a Price configured in the dashboard (`STRIPE_PRICE_ID_DRIVE`) — we do not hard-code a converted USD price.
- Webhooks: Razorpay `X-Razorpay-Signature` = HMAC-SHA256(raw body, webhook secret) ([Razorpay docs](https://razorpay.com/docs/webhooks/validate-test/)); Stripe `constructEvent` over the raw body (NestJS `rawBody: true`, [NestJS docs](https://docs.nestjs.com/faq/raw-body)). Every event id is stored once for idempotency.

## 5. Architecture

```mermaid
flowchart LR
  subgraph Clients
    PWA[Next.js 15 PWA\nMapLibre GL]
    CoPilot[Paired co-pilot device]
    Family[Family follow link]
    OBD[ELM327 BLE adapter]
  end
  OBD -- Web Bluetooth --> PWA
  PWA -- REST /v1 --> API[NestJS API]
  PWA -- Socket.IO --> GW[Realtime gateway]
  CoPilot -- Socket.IO --> GW
  Family -- REST public token --> API
  PWA -- WebRTC --> LK[LiveKit]
  API --> PG[(PostgreSQL + PostGIS)]
  API --> R[(Redis: hot state, cache, rate limits)]
  GW --> R
  GW <-- Redis adapter --> GW2[Gateway replica]
  API --> SB[Supabase Auth]
  API --> Route[Routing: self-hosted OSRM / Google Routes]
  API --> Geo[Geocoder: self-hosted Nominatim / provider]
  API --> POI[Overpass: self-hosted]
  API --> WX[Weather: Open-Meteo commercial]
  API --> AI[Claude API]
  API --> Pay[Razorpay / Stripe]
```

### 5.1 Hot path (location)
1. Device emits `location:ping` (cadence by plan: 2 s Drive, 10 s Explorer; server rate-limits to that cadence).
2. Gateway validates JWT (handshake), membership and vehicle ownership/assignment.
3. Redis: `convoy:{id}:veh:{vid}` latest state (TTL 120 s), breadcrumb list for leader (capped 500 points), driving-session state for fatigue.
4. Fan-out `location:update` to room `convoy:{id}` (Redis adapter across replicas).
5. Durable insert into `LocationPing` (async, does not block fan-out). The table is partitioned by calendar month on `capturedAt`; the retention job keeps three months of partitions ready (§9).
6. Coverage learning: if gap since the previous ping > 60 s, upsert `CoverageCell` rows along the gap segment.

### 5.2 Intel path
`GET /v1/intel/convoys/:id` composes formation + elastic band + weakest-link range + fatigue + regroup suggestion + dead zones ahead from Redis state and the stored route polyline. Pure functions live in `packages/shared/src/intel` and are unit-tested; the API only gathers inputs.

### 5.3 Shared package
`packages/shared` ships ESM with explicit `.js` import specifiers so Node can load it at runtime (the previous build used extensionless specifiers and crashed the API at boot). It contains domain types, geo maths, convoy intelligence, settlement, pricing, OBD parsing, emergency data and guides.

## 6. Device connectivity model

| Capability | Android Chrome | Desktop Chrome/Edge | iOS Safari (PWA) | Firefox | Notes |
|---|---|---|---|---|---|
| Foreground GPS (`watchPosition`) | Yes | Yes | Yes | Yes | Needs HTTPS + permission |
| Background GPS | No (PWA) | No | No | No | Native app required — Roadmap (Expo) |
| Screen Wake Lock | Yes | Yes | Yes (16.4+) | Yes (recent) | Keeps the cockpit on |
| Web Bluetooth (OBD) | Yes | Yes | **No** ([caniuse](https://caniuse.com/web-bluetooth)) | **No** | iOS users need a native app or the Bluefy browser |
| Device motion (crash heuristic) | Yes | Device-dependent | Yes, after `requestPermission()` | Yes | |
| Web Push | Yes | Yes | Installed PWA only, 16.4+ ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)) | Yes | Built (pending native apps for background GPS) |
| Android Auto / CarPlay | — | — | — | — | Native only — Roadmap |

Pairing flow: owner opens **Connect → Pair a device** → server issues a 6-digit code (10-minute TTL, single use, rate-limited) bound to `{userId, vehicleId}` → second device enters code or scans QR → server records a `Device` row and returns its role (co-pilot display / passenger) → the device joins the convoy room as that vehicle's navigator.

OBD flow: user plugs a BLE ELM327 adapter into the OBD-II port (under the dashboard, driver side on most cars) → **Garage → Connect OBD** → browser device picker → we probe the common BLE UART services (`0xFFF0`, `0xFFE0`, and the Nordic UART service); clones vary, so the UI lets the user retry with another profile → ELM init (`ATZ`, `ATE0`, `ATL0`, `ATS0`, `ATH0`, `ATSP0`) → poll PIDs (SAE J1979 mode 01) → readings stream into the cockpit and, on Drive cars, are stored as telemetry.

## 7. Third-party providers and their limits

| Need | Development default | Production requirement | Source |
|---|---|---|---|
| Base map tiles | OpenFreeMap public styles (free, no key, "as-is", no SLA) | Keep OpenFreeMap with a self-hosted fallback, or MapTiler/Stadia | [OpenFreeMap](https://openfreemap.org), [ToS](https://openfreemap.org/tos/) |
| Routing | OSRM demo (`router.project-osrm.org`) | **Self-hosted OSRM/Valhalla** or Google Routes API. The demo server forbids heavy use and gives no guarantees | [OSRM policy](https://github.com/Project-OSRM/osrm-backend/wiki/API%20Usage%20Policy) |
| Geocoding | Nominatim public | **Self-hosted Nominatim** or a provider. Public instance: max 1 request/second total for the whole app | [Nominatim policy](https://operations.osmfoundation.org/policies/nominatim/) |
| POIs | Overpass public | **Self-hosted Overpass**. Public instances are around 10,000 requests/day per application | [OSM wiki](https://wiki.openstreetmap.org/wiki/Overpass_API) |
| Weather | Open-Meteo free | **Commercial Open-Meteo key** — the free API is non-commercial only | [Open-Meteo terms](https://open-meteo.com/en/terms) |
| Voice/video | LiveKit (self-hosted in compose) | LiveKit Cloud or self-hosted with TURN | |
| Auth | Supabase | Supabase | |
| Payments | Razorpay test / Stripe test | Live keys + webhook secrets | |
| AI | Claude API | Claude API | |

All provider base URLs are environment variables; the code never hard-codes a production dependency on a free public instance. The API sends an identifying `User-Agent` to OSM services as their policies require, caches every response in Redis, and rate-limits outbound calls.

## 8. Data model (Prisma)

Core: `User`, `Vehicle`, `Convoy`, `ConvoyMember`, `LocationPing` (partitioned by month, primary key `(id, capturedAt)`), `RouteCheckpoint`, `Alert`, `VoiceChannel`, `JourneyRecording`, `JourneyEvent`, `MediaAsset`.
Billing: `Subscription` (+ `quantity`, `unitAmountMinor`, `taxMode`), `SubscriptionSeat` (one per covered vehicle), `Payment`, `WebhookEvent` (idempotency).
Car care: `MaintenanceRecord`, `ServiceReminder`, `VehicleDocument`, `VehicleTelemetry`.
Devices: `Device`, `DevicePairing`.
Convoy extras: `ConvoyMessage`, `ShareLink`, `SosIncident`, `Expense`, `ExpenseShare`, `CoverageCell`.
Social: `Club`, `ClubMember`, `ClubConvoy`, `Post`, `PostComment`, `PostLike`, `Follow`, `RoadReport`, `RoadReportVote`, `Report`.
Meetups: `Meetup`, `MeetupRsvp`.
Platform: `AuditLog`, `Announcement`, `FeatureFlag`, `AdImpression`, `AssistantMessage`.

## 9. Security and privacy

- Every REST route except health, public share-link reads and payment webhooks requires a Supabase JWT. The dev bypass token works only when `NODE_ENV !== "production"` **and** `ALLOW_DEV_TOKEN=true`.
- Socket handshake verifies the JWT; `convoy:join` and every emit check membership; location pings are accepted only for a vehicle the user owns or is assigned to in that convoy.
- Suspended users are rejected at the guard.
- Location is personal data: exact tracks are stored only for convoy members and shown to family only via an explicit, expiring link. Personal data export is **Built** (`GET /users/me/export`). Plan-based retention is **Built**: location pings are kept 7 days for cars without an active seat, 365 days on Drive and 730 days on Fleet — months past 730 days are dropped as whole partitions, the rest deleted by plan — and expired share links, pairings, webhook events, road reports and assistant messages are purged (`RETENTION_ENABLED`, `RETENTION_INTERVAL_MINUTES`). Self-service account deletion is **Built** (`DELETE /users/me` with the typed confirmation `DELETE MY ACCOUNT`): subscriptions are cancelled, live convoys and clubs are handed to a successor or closed, personal content and vehicles are deleted, the user row is anonymised (payment records are kept for tax law), and the identity is removed from Supabase. Align processing with India's DPDP Act 2023 and GDPR for EU users.
- Photos for the AI Mechanic and Smart Scan are redrawn in the browser before upload, which removes the location and camera details stored in the file. They go to Anthropic to be read and KAAFILA doesn't store them; the privacy page (LAUNCH_EXECUTION_PROMPT 1.1) must say so.
- API logs are JSON with a request ID. Tokens, emails, phone numbers and coordinates are removed before a line is written, and unexpected errors return only the request ID.
- Medical card fields (blood group, notes) are shared only inside an active SOS.
- Rate limits: global throttler + per-route limits on invite join, pairing codes, SOS, road reports and assistant calls.
- Admin mutations are written to `AuditLog`.
- Webhooks verify signatures over the raw body before any state change.

## 10. Scale targets

| Metric | Target |
|---|---|
| Ping → other cars' screens (p95, same region) | < 1 s |
| Vehicles per convoy | 1,000 (UI virtualises the roster beyond 50) |
| Concurrent convoys per gateway replica | ~2,000 at 2 s cadence (load-test before launch) |
| API availability | 99.9% |

Scale levers: horizontal gateway replicas behind sticky sessions + Redis adapter; `LocationPing` partitioned by month with retention jobs (Built); read replicas for analytics; regional deployments for Gulf/US clusters.

The socket tier is load-tested with `apps/api/test/load/socket-load.mjs` (`pnpm --filter @kaafila/api test:load`), which checks the p95 < 1 s fan-out target, ping error rate and delivery ratio and exits non-zero on failure. How to run it at these targets: DEPLOYMENT.md, "Load testing the socket tier".

## 11. Deployment

- Web: Vercel (`bom1`, `sin1`) or Hostinger Node; API + gateway: containers (Fly.io/Render/AWS ECS) with ≥ 2 replicas; Postgres 16 + PostGIS (managed); Redis 7 (managed); LiveKit.
- Self-hosted map services (OSRM, Nominatim, Overpass) on one 64 GB box covering India to start; add regions on demand. Compose file and runbook: `infra/geo/` (written, not yet run — no Docker in the build workspace).
- CI: install → shared tests → prisma validate + migrate + drift check → typecheck → build → smoke test against Postgres and Redis.

## 12. Verification

2026-12-23 (AI features, health and costs): see the table in `docs/DEPLOY_CHECKLIST_STATUS.md`. The AI tests run against a local stand-in for the Claude API, so they prove limits, accounting, safety rules and fallbacks, not the quality of real answers.

2026-11-30 (partitioning, load test, map services):
- The partitioning migration copied existing pings into monthly partitions, including out-of-window rows into the default partition. All four migrations on an empty database, plus `prisma migrate diff` against the live database and against a shadow replay, show no drift. The 21-flow smoke test passes, and its retention flow now checks that partitions are created ahead and that expired months are dropped.
- Local socket load test (one API process, in-memory Redis): 300 sockets in 60 convoys at the 2 s cadence for 60 s, 8,754 pings, 100% delivered, fan-out p95 13 ms. This shows the harness works; it is not a capacity result. The staging run is still to do.
- `infra/geo` has not been run (no Docker in this workspace).

2026-11-28 (launch readiness):
- `packages/shared`: 36 unit tests pass (geo, intelligence, settlement, pricing, OBD parsing, garage, roadside, feature rollout, fuel economy, drive score).
- Database: all three migrations applied to a real PostgreSQL; `prisma migrate diff` reports no drift.
- API: typecheck, build, and a 21-flow end-to-end smoke test (`apps/api/test/smoke.test.mjs`) over HTTP, SSE and Socket.IO against that database. New flows: feature registry and staged flags, fuel economy / build sheet / drive score, scenic routes (share, rate, list, access control), streaming help and co-pilot answers, the retention job, and account deletion. The smoke test caught a real bug in the retention SQL (`make_interval` with a bigint parameter), fixed before release.
- Web: typecheck, lint and production build of all 20 routes; landing page, cockpit HUD on the dark map and the voice overlay were checked in a browser.
- Not verified yet: real Redis (mocked locally; CI uses Redis 7), Docker images, live Supabase/Razorpay/Stripe/LiveKit/Claude/Web Push delivery, voice recognition on physical phones, physical OBD adapters, background behaviour on phones, load at the §10 targets on staging. See `docs/DEPLOY_CHECKLIST_STATUS.md`.

## 13. Roadmap and staged rollout

Every user-facing capability is registered in `packages/shared/src/features.ts` with a stage (live, beta, planned). Admins change rollout percentages in the console; users are bucketed by a stable hash so a feature never flickers for one person. The public roadmap on the landing page and `GET /platform/features` read the same registry, so marketing never claims more than the code ships.

1. **Shipped**: everything marked Built above — including voice mode, group calls, Web Push, retention, account deletion, fuel log, build sheet, drive score and scenic routes; and (2026-11-30) `LocationPing` monthly partitioning, the socket-tier load test harness and the self-hosted map services compose file.
2. **Before public launch**: run the load test on staging with real Redis and ≥ 2 API replicas at the §10 targets; bring up `infra/geo` (small-region trial, then India) and switch the API to it; live-provider verification (Supabase, Razorpay, Stripe, LiveKit, Web Push, Claude) — the steps are in LAUNCH_SOP.md, Phase 3.
3. **2027 Q2**: Expo native apps (background GPS, push, CarPlay/Android Auto); KAAFILA Trek beta (§14).
4. **2027 Q3**: KAAFILA Tour beta (§14).
5. **2027 Q4 and later**: workshop marketplace, paid meetup ticketing, AI trip-story videos, dispatch partnerships, fleet invoicing portal.

## 14. Beyond cars: KAAFILA Trek and KAAFILA Tour (planned)

The convoy engine solves a general problem: a group moving along a route, at different speeds, that must stay together, pace to its slowest member, regroup fairly and get help fast. Two extensions reuse it. Both are **planned**, flagged off (`trek_mode`, `tour_mode`), and will ship as betas to a small percentage first.

**What carries over unchanged**: membership and roles, live formation along a route (chainage, gaps, stretch), Elastic Band, Fair Regroup (minimax ETA), Dead-Zone Forecast (even more valuable on trails), quick signals, SOS with safety card, family follow links, kitty settlement, group calls, voice mode, offline guides.

**KAAFILA Trek (walking and trekking groups)**
| Need | Design |
|---|---|
| On-foot pacing | Elastic Band with metre-scale thresholds and walking speeds; "sweeper" becomes the trek leader at the back |
| Terrain | Altitude gain/loss along the route from a DEM; pace estimates adjusted for climb |
| Daylight | Sunset time at the current position; a "last light" alert when remaining distance at current pace overruns daylight |
| Water and rest | Water points and shelters from OpenStreetMap; rest prompts tuned for walking, not driving |
| Signal | Dead-zone forecast plus store-and-forward SOS that sends when signal returns |
| Health | Optional per-person altitude-sickness check-ins on high-altitude routes (information only, not medical advice) |
| Pricing | Per person, not per car; to be set from beta data |

**KAAFILA Tour (guided tourist groups)**
| Need | Design |
|---|---|
| Meeting points | Guide drops a meeting point with a time; everyone gets walking ETA and a countdown |
| Headcount | One-tap "I'm here" at each stop; the guide sees who's missing and where they are |
| Itinerary | Day plan with stops, times and notes, pushed to every member |
| Language | Guide announcements translated into each member's language (Claude), spoken in voice mode |
| Lost member | "I'm lost" signal routes the member back to the group and alerts the guide |
| Operators | Tour-company accounts with many guides and groups (Fleet-style seats) |

**Rollout**: internal dogfood → 5 % beta in one region → 25 % → general availability, gated by crash-free sessions, SOS delivery success and support tickets per 100 groups.
