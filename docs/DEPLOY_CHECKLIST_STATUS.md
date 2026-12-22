# Deploy Checklist Status

Date: 2026-12-23 (AI features, car health and running costs, AI cost limits, logging). Previous: 2026-12-13 Phase 0 Docker images; 2026-12-02 Phase 0 lint. Previous passes: 2026-11-30 pre-launch infrastructure (`LocationPing` partitioning, socket load test, self-hosted map services); 2026-11-28 voice, calls, push, retention, deletion, enthusiast features.

## Launch log (one line per step of `docs/LAUNCH_EXECUTION_PROMPT.md`)

- 2026-12-02 — 0.1: fixes committed as 13c0df3 and pushed; worktree clean; `pnpm --filter @kaafila/api lint` exit 0. **Verified locally.**
- 2026-12-02 — 0.2: `apps/web/eslint.config.mjs` added (`next lint` replaced by `eslint .`); 24 unescaped-apostrophe errors fixed; `pnpm lint` 4/4 packages pass with 0 errors and 7 warnings; web typecheck and build pass; `pnpm lint` added to CI after typecheck. **Verified locally**; CI run pending the push.
- 2026-12-13 — 0.3 (in progress, not ticked): `.dockerignore` added (the old images copied `.env` and host `node_modules` into a layer); both Dockerfiles rebuilt: base pinned to `node:22.24.0-alpine3.25` by digest, `--frozen-lockfile`, production dependencies only in the final stage, npm/yarn/corepack removed, non-root `node` user, `HEALTHCHECK`; web ships the Next.js standalone server with `NEXT_PUBLIC_*` as build arguments; `prisma` moved to API dependencies so migrations run from the image. CI job `docker` (api and web × amd64 on `ubuntu-24.04`, arm64 on `ubuntu-24.04-arm`, actions pinned to SHAs) builds, runs Trivy v0.77.0 (fails on fixable critical CVEs and secrets), checks the non-root user, migrates and starts the API against Postgres and Redis, and loads the web landing page. **Verified locally:** frozen offline install accepts the lockfile; a production-only install runs `prisma migrate deploy` (3 migrations) and boots the API with `NODE_ENV=production` (`/v1/health` 200, readiness sees the database); web typecheck, lint (0 errors) and build pass. Docker build, Trivy and the Arm build run only in CI (no Docker here; Windows blocks the standalone symlink copy) — pending the push. Hostinger bundles no longer copy the Dockerfiles (they only build from the repository root).
- 2026-12-13 — 0.3 first CI run (PR #2, run 49035564350): all four images built (api and web, amd64 and arm64); all four Trivy scans failed. The lockfile had fixable critical advisories in shipped packages: `next` 15.5.19 (unauthenticated RCE in the image optimiser, GHSA-2464-fhr4-w9xw, GHSA-2xp9-vwfh-vxw4) and `proxy-addr` 2.0.7 (IP spoofing, GHSA-jqcg-44mw-7w3h), found with the OSV API because the job logs need a sign-in. Fixed: Next 15.5.29, and root `pnpm.overrides` raising proxy-addr, body-parser, multer, engine.io, socket.io-parser, ws, axios, follow-redirects, lodash, js-yaml, effect, sharp, cross-spawn and handlebars to patched versions. OSV now reports no critical advisory in the lockfile; high ones left for 1.5 (`pnpm audit --prod`): zod 3 (fix only in 4.x), deepmerge-ts (8.x, inside the Prisma CLI), postcss 8.4.31 (pinned by Next) and build-time tools. **Verified locally:** shared tests 36/36, typecheck, lint (0 errors), API and web builds, migrations + drift check, smoke test 21/21. Re-run in CI pending.
- 2026-12-13 — 0.3 second CI run (PR #2, run 49036975833, commit 7da22b1): all five jobs green (validate; api and web on amd64 and arm64, each built, scanned with Trivy and started). **Verified in CI.** Not ticked: the image sizes its *Verify* line asks for are in the "Image size" step of each Docker job, which needs a GitHub sign-in to read.
- 2026-12-23 — 1.10a and 1.10d: Garage → Costs and Garage → Health, from `GET /garage/vehicles/:id/health`; shared unit tests, a smoke flow and a browser check. **Verified locally.**
- 2026-12-23 — 1.2 (partly, not ticked): request IDs, JSON logs and redaction done and tested. Missing: `SENTRY_DSN` error reporting for API and web, and the 180-day log files.
- 2026-12-23 — 1.7 (partly, not ticked): `ASSISTANT_MONTHLY_LIMIT` (default 300), a daily spend brake (default $10) and token and cost totals in the admin console done and tested. Missing: decision D2 (final limits) and the LiveKit minutes counter.
- 2026-12-23 — outside the checklist: AI Mechanic, Smart Scan, Trip Architect, circuit breakers on every outside service, last good map and place results reused when a provider is down.

## Verified on 2026-12-23

| Check | Result |
|---|---|
| `packages/shared` 56 unit tests; typecheck and lint for all packages; API and web production builds | Pass |
| All five migrations on two empty PostgreSQL 16 databases, then the drift check | Pass |
| Smoke test, 22 flows (Redis mocked in memory) | Pass |
| AI tests, 13 (stand-in for the Claude API): safety rules outrank the model, limits and spend brake, cost accounting, failures not charged, circuit breaker, refused files, no personal data in admin totals or errors | Pass |
| Browser, desktop and phone width, seeded car: health, costs, chart tooltips by mouse and keyboard, Mechanic (signed in, signed out, API unreachable), fuel-bill scan, Trip Architect through to a created convoy, admin AI page; no console errors | Pass |
| Moving lock: form hidden at 72 km/h, back when stopped (simulated position) | Pass |

**Watch for:** the web build downloads its fonts from Google each time (`next/font/google`). One local build failed on 2026-12-23 when Google returned a font address without a file extension; the next build passed. The same could stop a CI or deploy build until the fonts are kept in the repository.

## Verified on 2026-11-30

| Check | Result |
|---|---|
| Migration `202611300001_partition_location_ping` on a database holding pings from this month, 2 months ago, 400 days ago, 1996 and 10 months ahead: rows copied into their monthly partitions; out-of-window rows held in the default partition | Pass |
| Creating a month's partition moves the rows the default partition caught for it; calling it again is a no-op | Pass |
| `prisma migrate diff` database ↔ schema, and migrations replayed in a shadow database ↔ schema: no drift (Prisma ignores the monthly child tables) | Pass |
| All four migrations on an empty database, drift check, then the 21-flow smoke test (Redis mocked in memory), then the drift check again | Pass |
| Smoke test retention flow: creates this month + 3 ahead, drops a month past 730 days with its rows, keeps current pings, nothing left in the default partition | Pass |
| Socket load test against the compiled API on this machine (one API process, in-memory Redis, no Redis adapter): 20 cars × 30 s, then 60 convoys × 5 cars = 300 sockets × 60 s at the Drive 2 s cadence — 8,754 pings (146/s), all accepted, 35,016/35,016 deliveries, ack p95 14 ms, fan-out p50 5 / p95 13 / p99 20 / max 122 ms, no drops | Pass |
| Load test fixture reuse (`LOAD_STATE_FILE`) and waiting out API rate limits during setup | Pass |
| `packages/shared` 36 unit tests, API typecheck + `nest build` | Pass |
| Hostinger bundles regenerated from current code | Pass |

The local load numbers show the harness and the single-process hot path work; they are **not** a capacity result (same machine, no network, no real Redis, one replica). The capacity run belongs on staging (DEPLOYMENT.md, "Load testing the socket tier").

## Verified on 2026-11-28

| Check | Result |
|---|---|
| `packages/shared` build + 36 unit tests (geo, intelligence, settlement, pricing, OBD, garage, roadside, feature rollout, fuel economy, drive score) | Pass |
| Shared package loads at runtime from the CommonJS API (the v1 build crashed at boot here) | Pass |
| Prisma validate + client generate | Pass |
| All three migrations (including `202611270001_launch_and_enthusiast`) applied to a real PostgreSQL (embedded; CI uses PostGIS 16) | Pass |
| `prisma migrate diff` database ↔ schema: no drift | Pass |
| API typecheck + `nest build` | Pass |
| API end-to-end smoke test (`apps/api/test/smoke.test.mjs`), 21 flows over HTTP, SSE and Socket.IO against real Postgres (Redis mocked in memory) | Pass (after fixing a retention SQL bug it found) |
| Web typecheck (with `next typegen`), lint + production build (20 routes) | Pass |
| Landing page, cockpit HUD on the dark map, voice overlay viewed in a browser | Pass |
| Drive cockpit demo, landing and roadside pages viewed in a browser: real OpenFreeMap tiles, moving cars, live intelligence, quick signals | Pass |
| Hostinger bundles + zips regenerated from current code | Pass |

The smoke test covers: auth and validation, garage reminders, convoy access control, vehicle ownership on pings, plan rate limits, formation/Elastic Band/range intelligence with graceful degradation when places services fail, chat and signals, kitty settlement, ₹500 seat checkout (sandbox) → Drive entitlements → family follow link → public view, dead-zone coverage learning (raw SQL), SOS permissions, staff-only admin with audit log and feature flags, meetup review gate and waitlist promotion, social, device pairing (single-use code → navigator role), Razorpay webhook signature + idempotency, feature registry and staged flags, VAPID key endpoint, fuel economy (full-to-full), build sheet validation, drive score, scenic routes (straight-line routes refused, member-only sharing, one rating per person), streaming help and co-pilot answers over SSE (status codes kept for errors before streaming), admin-only retention job, account deletion (confirmation phrase, cleanup, token revoked), socket handshake auth, membership checks and live fan-out.

## Not verified here

- Docker images and `docker compose up` (Docker isn't installed on this machine).
- Real Redis (the smoke test used an in-memory mock; CI runs it against Redis 7).
- Live Supabase sign-in, Razorpay/Stripe payments, LiveKit media, Claude API calls, Web Push delivery (no credentials in this workspace).
- Voice recognition and speech on physical phones (the overlay was checked on desktop; the streaming path is covered by the smoke test in rules mode).
- Real AI answers: how good the Mechanic's advice is, how accurately Smart Scan reads real bills, and actual cost per answer. Needs `ANTHROPIC_API_KEY`.
- Native-device behaviour: background GPS, Web Bluetooth with a physical OBD adapter, crash-detection sensors.
- Socket-tier capacity: the load test has only run locally (above). It still needs a staging run with real Redis and ≥ 2 replicas at the BLUEPRINT §10 targets.
- `infra/geo/docker-compose.geo.yml` (OSRM, Nominatim, Overpass): written but never started — no Docker here.
- The partitioning migration on PostgreSQL 16 specifically (verified on the embedded PostgreSQL build here; CI runs PostGIS 16 and will exercise it).
- ~~`pnpm --filter @kaafila/api lint` fails for lack of an ESLint 9 config~~ — fixed 2026-12-02 (0.1); web lint fixed the same day (0.2).

## Before production launch

1. Provision Postgres 16+ (PostGIS optional), Redis 7, LiveKit with TURN.
2. Self-host routing, geocoding and places with `infra/geo` (small-region trial first; see its README) or contract providers (Google Routes, a geocoding provider), plus a commercial Open-Meteo key. Set `OSM_USER_AGENT`.
3. Supabase project: enable email magic link and Google; set `SUPABASE_*` and `NEXT_PUBLIC_SUPABASE_*`. Leave `ALLOW_DEV_TOKEN` unset (the API refuses to start with it in production).
4. Razorpay: monthly plan at ₹500 (inclusive) or ₹590 (exclusive), webhook to `/v1/billing/webhooks/razorpay` with events `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`. Stripe: recurring Price + webhook to `/v1/billing/webhooks/stripe`.
5. `ANTHROPIC_API_KEY` for the co-pilot and voice mode; tune `ASSISTANT_VOICE_EFFORT`, `ASSISTANT_HOURLY_LIMIT`, `ASSISTANT_MONTHLY_LIMIT`, `ASSISTANT_PUBLIC_DAILY_LIMIT`, `AI_DAILY_SPEND_LIMIT_USD`; set a spend limit in the Claude Console too.
5a. Web Push: `npx web-push generate-vapid-keys`, set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto: or https: contact).
5b. LiveKit for group calls: `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_WS_URL`.
5c. Keep `RETENTION_ENABLED=true` on exactly the API replicas you want running the job (a Redis lock prevents overlap) — at least one, since the job also creates the coming months' `LocationPing` partitions.
6. `pnpm --filter @kaafila/api db:deploy`, then check `/v1/health/ready`.
7. Promote one admin: `UPDATE "User" SET role = 'admin' WHERE email = '<your email>';`
8. Run `pnpm --filter @kaafila/api test:smoke` against staging.
9. Run `pnpm --filter @kaafila/api test:load` against staging at the expected pilot size and at 2× it (DEPLOYMENT.md, "Load testing the socket tier").
