# KAAFILA — Launch execution prompt for Claude

Paste everything below the line into a new Claude Code session opened in the KAAFILA repository. Claude does the next unchecked step, verifies it, ticks it here, and stops at every **[YOU]** gate. One phase per session works well; say "continue the launch prompt" to resume.

Status when written: 2026-12-02. Code is feature-complete for the pilot; what remains is landing the branches, closing the launch gaps listed in Phase 1, standing up staging and production, and verifying the live providers.

---

You are taking KAAFILA (group-driving platform: Next.js 15 PWA in `apps/web`, NestJS API in `apps/api`, shared logic in `packages/shared`, Prisma/PostgreSQL, Redis, Socket.IO, LiveKit, Supabase auth, Razorpay/Stripe at ₹500 per car per month) from "feature-complete on a branch" to a paid public launch. Work through the steps below in order.

## Rules

1. **Read first, every session:** your memory notes (`kaafila-project-state`, `local-verification-recipe`), `docs/BLUEPRINT.md` §13, `docs/DEPLOY_CHECKLIST_STATUS.md`, `docs/LAUNCH_SOP.md`, and this file. Run `git status` and `git log --oneline -5` on every branch you touch.
2. **One step at a time.** Do the step, run its *Verify* line, then tick its box in this file (`- [x]`) and add one line to `docs/DEPLOY_CHECKLIST_STATUS.md` with the date and the result. If verification fails, fix it or stop and report; never tick a box you did not verify.
3. **[YOU] gates are the user's.** Creating accounts, accepting terms, entering passwords, API keys or payment details, paying for anything, legal and tax decisions, merging to `main`, and deploying to production need the user. At a gate, say exactly what the user must do and what you need back (for example "the Postgres connection string is set as `DATABASE_URL` in the host's environment UI"), then stop.
4. **Secrets never go in chat, commits, logs or URLs.** Ask the user to put them in the host's environment settings or a local `.env` (gitignored). Refer to them by variable name only.
5. **Production safety:** `ALLOW_DEV_TOKEN` and `NEXT_PUBLIC_DEV_AUTH` must never be set in production. The load test and dev tokens run against staging only. Ask before every push, PR, merge or deploy.
6. **Keep generated files in sync:** after any change under `apps/` or `packages/shared`, run `pnpm hostinger:prepare` (line-ending-only diffs in `deploy/hostinger` are normal).
7. **This Windows machine has no Docker, Postgres, Redis or `gh`.** Local verification uses the recipe in memory (pnpm `--ignore-scripts` on Node 26, embedded Postgres, mocked Redis). Anything needing Docker runs in CI or on a server.
8. **Tag every claim honestly** in docs: Built / Verified locally / Verified on staging / Verified in production.

## Phase 0 — Land the work that exists

- [ ] **0.1 [Claude]** Commit the staged fixes on `claude/file-system-git-understanding-c286db` (new `apps/api/eslint.config.mjs`, removed `database/schema.sql`, `docker-compose.yml` no longer mounts it). Ask, then push.
  *Verify:* `git status` clean; `pnpm --filter @kaafila/api lint` passes.
- [ ] **0.2 [Claude]** Add a `pnpm lint` step to `.github/workflows/ci.yml` after typecheck.
  *Verify:* `pnpm lint` passes locally for web and API.
- [ ] **0.3 [Claude]** Add a CI job that builds both Docker images (`apps/api/Dockerfile`, `apps/web/Dockerfile`) with `docker build` (GitHub runners have Docker). Fix the Dockerfiles if they fail. This is the only way to verify Docker from this machine.
  *Verify:* the job is green on the PR.
- [ ] **0.4 [YOU]** Open the PRs on GitHub (no `gh` here): `feat/launch-readiness` → `main`, then `claude/file-system-git-understanding-c286db` → `main` (or merge the second into the first and open one PR). Claude drafts the PR descriptions on request.
  *Verify:* CI green. CI runs the partitioning migration on PostGIS 16 and the drift check — the one migration check not yet done on PG 16.
- [ ] **0.5 [YOU]** Review and merge into `main`. Claude then fast-forwards local branches and updates memory.

## Phase 1 — Close the launch gaps in code (all [Claude], verified locally)

- [ ] **1.1 Legal and policy pages.** There are none today. Razorpay's website check, India's DPDP Act and the app stores need them. Add `/privacy`, `/terms`, `/refunds` (cancellation and refund policy for the ₹500 seat subscription) and `/contact` to `apps/web`, link them from the landing-page footer, the login page and the billing page. Content must match what the code does: data collected (location pings, vehicle data, medical card shared only during SOS), retention windows (7 / 365 / 730 days), family links, export (`GET /users/me/export`), deletion (`DELETE /users/me`), processors (Supabase, Razorpay, Stripe, LiveKit, Anthropic, map providers). Mark every page "Draft — review by a lawyer before launch".
  *Verify:* web build passes; pages render in the browser preview; links work.
- [ ] **1.2 Error tracking and request IDs.** None exist today. Add structured JSON logs with a request ID (`x-request-id` in and out) to the API, and pluggable error reporting for API and web behind an env var (e.g. `SENTRY_DSN`, off when unset). Socket handlers log failures with the user and convoy IDs, never location data.
  *Verify:* typecheck and build; smoke test passes; a forced error shows the request ID in the log.
- [ ] **1.3 Search basics.** Add `robots.txt` and `sitemap.xml` (Next.js `app/robots.ts`, `app/sitemap.ts`) covering the landing page and the legal pages; block `/admin`, `/drive`, `/follow` and the other signed-in routes. Check titles, descriptions and Open Graph tags on the landing page.
  *Verify:* both routes return the expected content in the preview.
- [ ] **1.4 Load test in CI at small scale.** Add a CI step that starts the built API against CI's real Postgres and Redis (with the Socket.IO Redis adapter on) and runs `test:load` with about 10 convoys × 4 cars for 30 s. This covers the real-Redis path that has only run with an in-memory stand-in.
  *Verify:* CI green; report attached to the job log.
- [ ] **1.5 Security review.** Run the `/security-review` command (or a careful manual pass) over auth guards, socket handlers, webhooks, share links, the assistant endpoints and the new retention SQL. Fix findings with tests.
  *Verify:* smoke test passes; findings and fixes listed in `DEPLOY_CHECKLIST_STATUS.md`.
- [ ] **1.6 Docs pass.** Update BLUEPRINT §12–13, `DEPLOY_CHECKLIST_STATUS.md`, `README.md`; regenerate Hostinger bundles; commit, push and PR as in Phase 0.

## Phase 2 — Staging

- [ ] **2.1 [YOU]** Create the staging services and put their credentials in the hosts' environment settings (never in chat): managed PostgreSQL 16+, managed Redis 7, an API host that runs the API container with ≥ 2 replicas and sticky sessions (Fly.io, Render, Railway or ECS), Vercel (or Hostinger) for the web app, a Supabase project, LiveKit Cloud (or self-hosted with TURN). Tell Claude which hosts you chose.
- [ ] **2.2 [Claude]** Write the exact environment variable list per service from `.env.example` and `docs/DEPLOYMENT.md`, with staging values marked: `NODE_ENV=development` (the API accepts only `development`, `test` or `production`, and dev tokens plus the billing sandbox the load test uses need a non-production value), `ALLOW_DEV_TOKEN=true` on staging only so the smoke and load tests can run, `RETENTION_ENABLED=true` on one replica. Before Phase 6, rehearse once on staging with `NODE_ENV=production` and dev tokens off. Prepare host config files (e.g. `fly.toml` or `render.yaml`) if the chosen host needs them.
  *Verify:* the user confirms every variable is set.
- [ ] **2.3 [Claude + YOU]** Deploy staging. Claude runs commands the user has authorised (e.g. `vercel` CLI if logged in); the user approves each deploy.
  *Verify:* `GET /v1/health/ready` returns `ready`; the landing page, `/drive` demo and `/roadside` load on the staging web URL.
- [ ] **2.4 [Claude]** `pnpm --filter @kaafila/api db:deploy` against staging, then the drift check from `docs/DEPLOYMENT.md`. Ask the user to promote their account to admin (`UPDATE "User" SET role = 'admin' WHERE email = ...`).
  *Verify:* no drift; partitions exist for this month and the next three.
- [ ] **2.5 [Claude]** Smoke test against the staging database and Redis.
  *Verify:* 21/21 pass.
- [ ] **2.6 [Claude]** Load test against staging: first the expected pilot size, then 2×, then the largest size the setup allows (`LOAD_STATE_FILE` to reuse fixtures; several processes for large runs). Watch API CPU, memory, Redis and database during the run.
  *Verify:* every check PASS (fan-out p95 < 1 s, errors ≤ 1%, deliveries ≥ 99%); numbers recorded in `DEPLOY_CHECKLIST_STATUS.md`. If it fails, profile, fix, repeat.

## Phase 3 — Self-hosted map services

- [ ] **3.1 [YOU]** Provide a Linux server with Docker (64 GB RAM for India; SSD sized from the trial) on the same private network as the API.
- [ ] **3.2 [Claude, on that server via SSH if available, otherwise guiding you]** Run the small-region trial in `infra/geo/README.md`, fix the compose file where it fails, pin the Overpass image tag.
  *Verify:* the three curl checks in the README return results.
- [ ] **3.3** Full India import, then point staging at it (`OSRM_BASE_URL`, `GEOCODER_BASE_URL`, `OVERPASS_BASE_URL`, `OSM_USER_AGENT`).
  *Verify:* create a convoy on staging with a real road route; nearby fuel and hospitals appear in the cockpit.
- [ ] **3.4 [YOU]** Buy a commercial Open-Meteo key; set `OPEN_METEO_API_KEY` and `WEATHER_BASE_URL`.

## Phase 4 — Live provider checks on staging (test mode)

Claude writes a short checklist for each, the user does the parts on phones or in provider dashboards, and Claude reads logs and the database to confirm.

- [ ] **4.1 Supabase:** email magic link and Google sign-in on desktop and phone; sign-out; a suspended user is refused.
- [ ] **4.2 Razorpay (test mode):** create the Drive plan at ₹500 (inclusive) or ₹590 (exclusive); set `RAZORPAY_PLAN_ID_DRIVE` and the webhook to `/v1/billing/webhooks/razorpay` with the `subscription.*` events; buy 2 seats, assign them, see Drive features unlock; cancel and see them lock. Check webhook retries are idempotent.
- [ ] **4.3 Stripe (test mode, if selling outside India):** same flow with `STRIPE_PRICE_ID_DRIVE` and its webhook.
- [ ] **4.4 LiveKit:** convoy channel with hold-to-talk on two phones; a club lounge with video and screen share on desktop.
- [ ] **4.5 Web Push:** generate VAPID keys (`npx web-push generate-vapid-keys`), set them, raise an SOS and receive it on an Android phone with the app in the background and on an iPhone with the PWA installed (iOS 16.4+).
- [ ] **4.6 Claude API:** set `ANTHROPIC_API_KEY`; ask the co-pilot about a live convoy; hold a voice-mode conversation on Android Chrome and iPhone Safari; check the hourly and public limits.
- [ ] **4.7 Real-world drive:** two or three cars on a real road for an hour — live map, Elastic Band, a regroup, a quick signal, a dead-zone gap, kitty settlement with UPI links, the family follow link, journey recap. OBD with a physical ELM327 adapter if one is available. Log every bug and fix it before Phase 6.

## Phase 5 — Business and legal ([YOU], Claude prepares documents)

- [ ] **5.1** Lawyer reviews the privacy, terms and refund pages (DPDP Act 2023; GDPR if serving EU users).
- [ ] **5.2** Tax adviser confirms GST registration, SAC code, invoicing and the tax mode (inclusive ₹500 vs exclusive ₹590).
- [ ] **5.3** Razorpay account activation (KYC, website review — needs the Phase 1.1 pages live) and live keys; Stripe account if needed.
- [ ] **5.4** Domain, DNS, HTTPS for web and API; support email (`NEXT_PUBLIC_SUPPORT_EMAIL`).
- [ ] **5.5** Trademark check for KAAFILA in your launch markets (the product already uses ™).

## Phase 6 — Production

- [ ] **6.1 [YOU]** Create production services (as Phase 2.1) with live keys; `ALLOW_DEV_TOKEN` and `NEXT_PUBLIC_DEV_AUTH` unset.
- [ ] **6.2 [Claude]** Write `docs/RUNBOOK.md`: deploy steps, rollback (previous image tag + `prisma migrate` rules: migrations are forward-only, so roll back code, not schema), Redis/Postgres failure behaviour, SOS escalation contacts, where logs and alerts are.
- [ ] **6.3 [Claude + YOU]** Release gate from `docs/LAUNCH_SOP.md`: shared tests, typecheck, build, lint, `db:deploy` + drift check, staging smoke and load tests green, health checks, test webhooks accepted.
- [ ] **6.4 [YOU approves, Claude runs]** Deploy to production; `db:deploy`; promote admin; uptime checks on `/v1/health/ready`; error tracking receiving events.
  *Verify:* a real ₹500 seat purchase by the user on their own card, then a refund, works end to end (user does the payment).
- [ ] **6.5 [YOU]** Feature rollout in the admin console: core features on; beta features (voice mode, group calls, drive score, scenic routes) at a small percentage; planned ones off.

## Phase 7 — Pilot and launch

- [ ] **7.1** Closed pilot with three cohorts (car or SUV club, biker group, a tour or wedding-fleet operator) per `docs/LAUNCH_SOP.md` Phase 5; an operator on call per convoy window.
- [ ] **7.2 [Claude]** Weekly: read errors, slow requests, retention job logs and support notes; fix the top issues; report active cars, convoy completion, Explorer → Drive conversion, churn, SOS acknowledgement time.
- [ ] **7.3** Public launch once the pilot shows no open safety or payment bugs for two weeks, then raise beta rollouts.

## After launch (roadmap, not launch blockers)

Expo native apps (background GPS, push, CarPlay/Android Auto) and KAAFILA Trek beta — 2027 Q2; KAAFILA Tour beta — 2027 Q3; document-vault file storage with signed URLs; workshop marketplace, paid meetup tickets, trip-story videos, dispatch partnerships, fleet invoicing — 2027 Q4 and later.
