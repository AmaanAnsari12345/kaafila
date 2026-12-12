# KAAFILA — Master launch prompt for Claude (v3)

Paste everything below the line into a new Claude Code session opened in the KAAFILA repository. Claude does the next unchecked step, verifies it, ticks it here, and stops at every **[YOU]** gate. One phase per session works well; say "continue the master prompt" to resume.

Written 2026-12-02. v3 replaces v2 (same file). It adds: the open decisions, security hardening, a ₹0-first hosting plan with the cost of every step, iOS and Android routes, car care and modification features, Indian compliance (DPDP Rules 2025, CERT-In), and a sourced fact sheet. Every external fact below was checked on 2026-12-02 and links to its source in §S. Anything not confirmed there is marked **unverified**.

---

You are taking KAAFILA (group-driving platform: Next.js 15 PWA in `apps/web`, NestJS API in `apps/api`, shared logic in `packages/shared`, Prisma/PostgreSQL, Redis, Socket.IO, LiveKit, Supabase auth, Razorpay/Stripe, KAAFILA Drive at ₹500 per car per month in code today) from "feature-complete on a branch" to a paid public launch, spending as little money as possible. Work through the steps in order.

## Rules

1. **Read first, every session:** your memory notes (`kaafila-project-state`, `local-verification-recipe`), `docs/BLUEPRINT.md` §3 and §13, `docs/DEPLOY_CHECKLIST_STATUS.md`, `docs/LAUNCH_SOP.md`, and this file. Run `git status` and `git log --oneline -5` on every branch you touch.
2. **One step at a time.** Do the step, run its *Verify* line, then tick its box here (`- [x]`) and add one line to `docs/DEPLOY_CHECKLIST_STATUS.md` with the date and the result. If verification fails, fix it or stop and report. Never tick a box you did not verify.
3. **[YOU] gates are the user's.** Creating accounts, accepting terms, entering passwords, API keys or payment details, paying for anything, legal and tax decisions, pricing, merging to `main`, and deploying to production need the user. At a gate, say exactly what the user must do and what you need back (for example "the Postgres connection string is set as `DATABASE_URL` in the host's environment settings"), then stop.
4. **Secrets never go in chat, commits, logs or URLs.** The user puts them in the host's environment settings or a local `.env` (gitignored). Refer to them by variable name only.
5. **Production safety:** `ALLOW_DEV_TOKEN` and `NEXT_PUBLIC_DEV_AUTH` are never set in production. The load test and dev tokens run against staging only. Ask before every push, PR, merge or deploy.
6. **Keep generated files in sync:** after any change under `apps/` or `packages/shared`, run `pnpm hostinger:prepare` (line-ending-only diffs in `deploy/hostinger` are normal).
7. **This Windows machine has no Docker, Postgres, Redis or `gh`.** Local verification uses the recipe in memory (pnpm `--ignore-scripts` on Node 26, embedded Postgres, mocked Redis). Anything that needs Docker runs in CI or on a server.
8. **Tag every claim honestly** in docs: Built / Verified locally / Verified on staging / Verified in production.
9. **₹0 first.** Prefer free tiers whose terms allow commercial use, and open-source software you host yourself. Never sign up for a paid plan, or a free plan that forbids commercial use, without the user's yes. For every free tier in use, record its limit and the point at which you would have to upgrade (§C).
10. **No invented facts.** Every price, limit, law or store rule written into docs or the product carries a source link and the date it was checked. If you cannot confirm it, write **unverified**, and do not build product behaviour on it. Prices and free tiers change: re-check §S before each phase that depends on them.
11. **New web features need a fallback.** Adopt a browser API only after checking support for Chrome on Android, Safari on iOS and desktop browsers, and keep the existing path working where the API is missing.
12. **Safety first in the car.** Nothing new may add typing, video or reading for the driver while the vehicle moves faster than 10 km/h (BLUEPRINT §2). Car care, modification and cost screens are for stopped vehicles and passengers.

## Open decisions — the user answers these before the phase that needs them

| # | Decision | Needed by | Facts | Claude's recommendation |
|---|---|---|---|---|
| D1 | **Price.** The code, docs and Razorpay plan all say ₹500 per car per month (`packages/shared/src/plans.ts`, `DRIVE_PRICE_PER_VEHICLE_INR`). An earlier draft of this prompt said "₹1000 per car and ₹300 per seat". In the code a "seat" *is* a car. | 1.1 (the refund page states the price) | Changing price touches `plans.ts`, the plan cards, the landing page, the Razorpay plan amount, the smoke test and the legal pages. Unit economics for each option are in §C.3 | Keep ₹500 per car for the pilot unless you have a reason to change it; if you want a per-person add-on, define it in writing first (who pays, what it unlocks) and Claude adds it as a new plan |
| D2 | **Co-pilot model and limits.** `ASSISTANT_MODEL=claude-opus-5-5` today; the signed-out help mode allows 2,000 questions a day (`ASSISTANT_PUBLIC_DAILY_LIMIT`) and each Drive user 60 an hour (`ASSISTANT_HOURLY_LIMIT`) | 1.7 | Worst-case bills in §C.4. Without `ANTHROPIC_API_KEY` the co-pilot falls back to free rule-based answers | Keep Opus 5.5 for Drive cars, add a monthly cap per user (1.7), and lower the public daily limit at launch. Switching any route to a cheaper model is your call |
| D3 | **Where the web app and API run.** | 2.1 | Vercel's free Hobby plan is for non-commercial use only. Oracle Cloud's Always Free tier includes 4 Arm cores and 24 GB RAM. The repo already ships Hostinger bundles | Pilot on one Oracle Always Free VM (API ×2, Redis, Postgres, web, Caddy for HTTPS); use Hostinger for the web app instead if you already pay for it |
| D4 | **Sell outside India at launch?** | 4.3 | New Stripe accounts for Indian businesses are invite-only, the account must be a registered business (not an individual), and video KYC applies from 2026-01-01 | Launch India-only on Razorpay; keep the Stripe code, request an invite later |
| D5 | **Phone apps at launch.** | 1.9, 4.8 | Installed PWA works on Android and iOS today (Web Push on iOS 16.4+). Google Play: one-time US$25 fee (**unverified** in §S, widely published) and, for personal accounts made after 2023-11-13, a closed test with 12 testers for 14 days. App Store: Apple Developer Program fee (US$99/year, **unverified** in §S) and web-wrapper apps are often rejected under guideline 4.2 | PWA on both platforms at launch; Android Play listing via a Trusted Web Activity if you want store presence; native Expo apps stay 2027 Q2 |
| D6 | **Legal entity.** Individual, sole proprietor, LLP or private limited | 5.2 | Changes Razorpay KYC, Stripe eligibility (business only), trademark fee (₹4,500 per class for individuals/startups/small enterprises, ₹9,000 otherwise, e-filing) and GST | A tax adviser and lawyer decide; Claude prepares questions |
| D7 | **Map-services hardware.** BLUEPRINT sizes India at a 64 GB box; the free Oracle VM has 24 GB shared with the app | 3.1 | The public OSRM/Nominatim/Overpass servers forbid production use (BLUEPRINT §7) | Run the small-region trial on the free VM and measure. If India does not fit, this is the first thing worth paying for |

## Phase 0 — Land the work that exists

- [x] **0.1 [Claude]** Commit the fixes on `claude/file-system-git-understanding-c286db` (new `apps/api/eslint.config.mjs`, removed `database/schema.sql`, `docker-compose.yml` no longer mounts it). Ask, then push.
  *Verify:* `git status` clean; `pnpm --filter @kaafila/api lint` passes. — Done 2026-12-02: committed as 13c0df3 and pushed; worktree clean; API lint exit 0.
- [x] **0.2 [Claude]** Make `pnpm lint` pass for every package, then add it to `.github/workflows/ci.yml` after typecheck. `apps/web` has no ESLint config and `next lint` is deprecated (removed in Next.js 16) and stops at an interactive prompt, so add `apps/web/eslint.config.mjs` (Next.js core-web-vitals + TypeScript rules) and run the ESLint CLI directly.
  *Verify:* `pnpm lint` exits 0 locally for shared, web and API without prompting. — Done 2026-12-02 (local; CI run pending the push): web now lints with `eslint .`; the 24 errors it found were all unescaped apostrophes in JSX text, fixed as `&apos;` (renders identically); `pnpm lint` 4/4 packages, 0 errors, 7 warnings (`<img>` tags, hook dependencies); web typecheck and production build pass.
- [ ] **0.3 [Claude]** Add a CI job that builds both Docker images (`apps/api/Dockerfile`, `apps/web/Dockerfile`) for `linux/amd64` and `linux/arm64` (the Oracle VM is Arm) with `docker buildx`. Harden the Dockerfiles while there: copy `pnpm-lock.yaml` and install with `--frozen-lockfile` (the API image uses `--no-frozen-lockfile` today, so builds are not reproducible), run as a non-root user, ship only production dependencies in the final stage, and pin the base image. Scan both images with Trivy (free, open source) and fail on critical findings.
  *Verify:* the job is green on the PR; image sizes recorded.
- [ ] **0.4 [YOU]** Open the PR on GitHub (no `gh` here): the branch holding 0.1–0.3 → `main`. `claude/file-system-git-understanding-c286db` already contains `feat/launch-readiness`, so one PR is enough. Claude drafts the description on request.
  *Verify:* CI green. CI runs the partitioning migration on PostGIS 16 and the drift check — the one migration check not yet done on PG 16.
- [ ] **0.5 [YOU]** Review and merge into `main`. Claude then fast-forwards local branches and updates memory.

## Phase 1 — Close the launch gaps in code (all [Claude], verified locally)

- [ ] **1.1 Legal and policy pages** (needs D1). There are none today; Razorpay's website check, the DPDP Act and the app stores need them. Add `/privacy`, `/terms`, `/refunds` (cancellation and refund policy for the price decided in D1) and `/contact` to `apps/web`; link them from the landing-page footer, the login page and the billing page. Content must match what the code does: data collected (location pings, vehicle data, OBD readings, fuel log, build sheet, medical card shared only during SOS), retention (7 / 365 / 730 days by plan), family links, export (`GET /users/me/export`), deletion (`DELETE /users/me`), processors (Supabase, Razorpay, Stripe, LiveKit, Anthropic, map and weather providers, the error tracker), a grievance contact, and how a data breach is reported. Mark every page "Draft — review by a lawyer before launch".
  *Verify:* web build passes; pages render in the browser preview; every link works.
- [ ] **1.2 Error tracking and request IDs.** None exist today. Structured JSON logs with a request ID (`x-request-id` in and out) in the API; pluggable error reporting for API and web behind `SENTRY_DSN` (off when unset; works with Sentry's free Developer plan or self-hosted GlitchTip, which speaks the same SDK protocol). Socket handlers log failures with user and convoy IDs, never coordinates. Strip tokens, emails, phone numbers and coordinates from error events before they leave the server. Logs must be kept 180 days (CERT-In directions, see 1.11): write them to a file or volume with rotation, not only to stdout.
  *Verify:* typecheck and build; smoke test passes; a forced error shows the request ID in the log and contains no coordinates or tokens.
- [ ] **1.3 Search basics.** `app/robots.ts` and `app/sitemap.ts` covering the landing page and legal pages; block `/admin`, `/drive`, `/follow`, `/join`, `/billing`, `/profile`, `/garage`, `/copilot`, `/calls`, `/connect` and the other signed-in routes. Check the landing page's title, description and Open Graph tags.
  *Verify:* both routes return the expected content in the preview.
- [ ] **1.4 Load test in CI at small scale.** A CI step that starts the built API against CI's real Postgres and Redis (Socket.IO Redis adapter on) and runs `test:load` with about 10 convoys × 4 cars for 30 s. This covers the real-Redis path that has only run against an in-memory stand-in.
  *Verify:* CI green; report attached to the job log.
- [ ] **1.5 Security hardening (free tools only).**
  - Web headers in `apps/web/next.config.ts`: a Content-Security-Policy that allows only the app's own origin, the API and socket URLs, the map style and tile hosts, Supabase, Razorpay checkout and LiveKit; `Strict-Transport-Security`; keep the existing frame, sniffing, referrer and permissions headers. Start in report-only mode in staging, then enforce.
  - CI supply chain: `gitleaks` on every push (secrets), `pnpm audit --prod` (fail on high and critical), OSV-Scanner or Semgrep Community Edition for code patterns, Dependabot for npm, Docker and GitHub Actions updates, and actions pinned to commit SHAs. CodeQL is free only for public repositories; for a private repo use the free tools above.
  - Admin accounts: require a second factor for `admin` and `support` roles (Supabase MFA, checked server-side in `AdminGuard`/`StaffGuard`), and log every admin sign-in to `AuditLog`.
  - Abuse: put Cloudflare Turnstile (free CAPTCHA alternative) in front of signed-out assistant help and invite-code joins; keep the existing per-route rate limits.
  - Secrets: list every secret, its owner and a rotation date in `docs/RUNBOOK.md` (6.2); rotate any secret that ever touched a log.
  *Verify:* typecheck, build, smoke test pass; securityheaders-style check of the preview shows CSP and HSTS; CI security jobs green.
- [ ] **1.6 Security review.** Run `/security-review` (or a careful manual pass) over auth guards, socket handlers, webhooks, share links, the assistant endpoints, account deletion and the retention SQL. Add a short threat model to `docs/SECURITY.md`: stolen phone, leaked family link, fake SOS, webhook replay, location scraping, prompt injection through convoy chat into the co-pilot. Fix findings with tests.
  *Verify:* smoke test passes; findings and fixes listed in `DEPLOY_CHECKLIST_STATUS.md`.
- [ ] **1.7 Cost guardrails** (needs D2). Add `ASSISTANT_MONTHLY_LIMIT` per user (answers per calendar month, Redis counter) alongside the hourly limit; log `usage` tokens per answer (no content) so cost per car can be measured; set the launch value of `ASSISTANT_PUBLIC_DAILY_LIMIT` from D2; show the user a friendly "limit reached" message that still lists emergency numbers. Add a LiveKit minutes counter per convoy in the admin console.
  *Verify:* smoke test covers the monthly cap; admin metrics show token and minute totals.
- [ ] **1.8 Free weather provider.** Open-Meteo's free API is non-commercial. Add a `WEATHER_PROVIDER=metno` adapter for MET Norway's Locationforecast (free including commercial use under CC BY 4.0; requires attribution, an identifying `User-Agent` with contact details, and caching — at least 3 hours outside the Nordics). Show "Weather data: MET Norway" in the weather panel. Keep the Open-Meteo path for when a commercial key exists.
  *Verify:* unit test for the adapter's mapping; route weather renders in the cockpit preview with attribution.
- [ ] **1.9 PWA and store readiness** (needs D5).
  - Icons: PNG 192 px and 512 px plus a maskable icon and `apple-touch-icon` (the manifest has only an SVG today, which store wrappers and iOS home screens do not use well).
  - iOS push: support Declarative Web Push (iOS/iPadOS 18.4+, installed web apps) alongside the existing service-worker push, so SOS alerts arrive even when the service worker is not running.
  - Store-and-forward pings: queue pings in IndexedDB when offline and flush on reconnect; use Background Sync where supported (Chromium) and flush on app resume elsewhere. Server-side, accept late pings with their original `capturedAt` (already stored) but do not fan out stale positions as live.
  - "Install the app" guidance per platform on `/drive` and the landing page.
  - Android Trusted Web Activity groundwork: `/.well-known/assetlinks.json` served by the web app (fingerprint filled in at 4.8).
  *Verify:* Lighthouse PWA/installability checks pass in the preview; offline ping queue covered by a test; manifest icons load.
- [ ] **1.10 Car care and modifications** (stopped-vehicle screens only, rule 12). Everything here uses data the user enters, OBD readings the app already collects, or OpenStreetMap — no paid data source.
  - [ ] **1.10a Running-cost dashboard** per vehicle: fuel (from `FuelLog`), maintenance (`MaintenanceRecord.costMinor`), modifications (`VehicleMod.costMinor`), cost per km and per month, last 12 months. Pure functions in `packages/shared` with unit tests.
  - [ ] **1.10b More care items:** extend `REMINDER_TYPES` and maintenance types with AC service, wiper blades, spark plugs, transmission fluid, wash/detailing, coating, tyre replacement and wheel balancing; add a "warranty" document kind (parts, accessories, extended warranty) with expiry alerts like the other documents.
  - [ ] **1.10c Tyre care:** a tyre log per wheel position (fitted date and odometer, brand, size, pressure checks); tyre age from the DOT week/year code the user types; rotation reminders already exist. Show age and distance only — no replacement rule unless the user's tyre maker states one.
  - [ ] **1.10d Battery and engine health trend:** store OBD battery voltage and coolant readings over time (Drive cars already keep OBD telemetry) and show the trend next to the existing `interpretObd` flags. Information only, never "safe to drive".
  - [ ] **1.10e Modification planner:** `VehicleMod` gains a status (`planned`, `installed`, `removed`) and a budget, so the build sheet doubles as a wishlist with planned spend; the public showcase shows installed mods only.
  - [ ] **1.10f Modification rules notes (India):** for build-sheet categories that commonly need RTO approval or are restricted (window film, bull bars and crash guards, horns, exhaust noise, lighting, colour change, fuel-kit conversion, engine or chassis changes), show a short "check before you fit" note with a link to the primary legal text and "information only, not legal advice". **Before shipping, Claude fetches the primary sources** (Motor Vehicles Act 1988 s.52, the Central Motor Vehicles Rules on glass and horns, the MoRTH notice on crash guards) — the secondary sources checked on 2026-12-02 disagree on tint percentages and horn limits, so no number goes in the product until it is confirmed from the primary text and reviewed in 5.1.
  - [ ] **1.10g Car care nearby:** add OpenStreetMap categories car wash (`amenity=car_wash`), car parts (`shop=car_parts`) and car dealers/service (`shop=car`) to the existing nearby-services list (mechanic and tyre already exist).
  - [ ] **1.10h Service history export:** a printable service-history page (maintenance, documents with expiry, mods, odometer readings) for resale or insurance, generated in the browser; nothing new stored.
  - [ ] **1.10i Accident and claim helper:** extend the offline accident guide with a photo checklist (vehicles, number plates, damage, road, documents) and a note of what to collect from the other party. Photos stay on the device until document-vault file storage exists.
  - **Not building (no free, lawful data source):** RC or challan lookup (no free official API), live fuel prices, parts-fitment databases, insurance quotes (licensed activity). Record these as "not planned" in BLUEPRINT so nobody promises them.
  *Verify for each sub-step:* shared unit tests; typecheck and build; the smoke test gains a flow for every new endpoint; screens checked in the browser preview.
- [ ] **1.11 Incident and compliance pack** (Claude drafts, the lawyer reviews in 5.1). `docs/INCIDENT_RESPONSE.md`: who decides, how to reach them, the CERT-In report within 6 hours of noticing a reportable cyber incident, the DPDP Board notice without delay and the detailed report within 72 hours (Rules 2025; the breach rule becomes enforceable 2027-05-13), notices to affected users, log preservation (180 days). `docs/DATA_MAP.md`: every personal-data field, where it lives, who can see it, its retention, and which processor receives it. Grievance officer contact on `/contact`.
  *Verify:* every table and column holding personal data in `schema.prisma` appears in the data map (checked by a script that lists the models).
- [ ] **1.12 Docs pass and PR.** Update BLUEPRINT §3, §7, §12–13, `DEPLOY_CHECKLIST_STATUS.md`, `README.md`, `MOBILE_ROADMAP.md`; regenerate Hostinger bundles; commit, ask, push and draft the PR as in Phase 0.

## Phase 2 — Staging on the ₹0 stack

- [ ] **2.1 [YOU]** Create the staging services (D3) and put their credentials in the hosts' environment settings, never in chat. Default ₹0 plan:
  - one Oracle Cloud Always Free Arm VM (4 cores, 24 GB) running Docker: API ×2 behind Caddy with sticky sessions and automatic HTTPS, Redis 7, PostgreSQL 16 (+PostGIS), LiveKit (self-hosted, with its built-in TURN), and the web app (or the web app on Hostinger);
  - Supabase free project for auth only (the database is our own Postgres);
  - a transactional email provider's free tier as Supabase's custom SMTP (Supabase's built-in email sends about 2 emails an hour and is not meant for production — check the provider's daily limit and that it allows commercial use);
  - Cloudflare free DNS, R2 (10 GB-month free) for encrypted backups;
  - a domain (the one unavoidable recurring cost; staging can use a subdomain of it).
  Why not managed Redis: about 10 Redis commands run per location ping (`tracking.service.ts`), so Upstash's free 500K commands a month covers roughly 28 car-hours of driving at the 2 s cadence. Self-hosted Redis on the VM has no command limit.
  Tell Claude which hosts you chose.
- [ ] **2.2 [Claude]** Write the exact environment variable list per service from `.env.example` and `docs/DEPLOYMENT.md`, with staging values marked: `NODE_ENV=development` (the API accepts only `development`, `test` or `production`; dev tokens and the billing sandbox the load test uses need a non-production value), `ALLOW_DEV_TOKEN=true` on staging only, `RETENTION_ENABLED=true` on one replica, `WEATHER_PROVIDER=metno`, `OSM_USER_AGENT` with a contact address. Write `infra/oracle/docker-compose.yml` and `infra/oracle/Caddyfile` for the single-VM layout, plus a nightly `pg_dump` → `age`-encrypted → R2 backup job and a written restore drill. Before Phase 6, rehearse once on staging with `NODE_ENV=production` and dev tokens off.
  *Verify:* the user confirms every variable is set; a backup lands in R2 and restores into a scratch database.
- [ ] **2.3 [Claude + YOU]** Deploy staging. Claude runs only commands the user has authorised (for example over SSH); the user approves each deploy.
  *Verify:* `GET /v1/health/ready` returns `ready`; the landing page, `/drive` demo and `/roadside` load on the staging URL over HTTPS.
- [ ] **2.4 [Claude]** `pnpm --filter @kaafila/api db:deploy` against staging, then the drift check from `docs/DEPLOYMENT.md`. Ask the user to promote their account to admin (`UPDATE "User" SET role = 'admin' WHERE email = ...` — the user runs it with their own email).
  *Verify:* no drift; partitions exist for this month and the next three.
- [ ] **2.5 [Claude]** Smoke test against the staging database and Redis.
  *Verify:* every flow passes (21 today, more after Phase 1).
- [ ] **2.6 [Claude]** Load test against staging: the expected pilot size, then 2×, then the largest size the VM allows (`LOAD_STATE_FILE` to reuse fixtures; several processes for large runs). Watch API CPU, memory, Redis and Postgres during the run, and record where the single VM tops out — that number decides when to pay for a second machine.
  *Verify:* every check PASS (fan-out p95 < 1 s, errors ≤ 1%, deliveries ≥ 99%); numbers recorded in `DEPLOY_CHECKLIST_STATUS.md`. If it fails, profile, fix, repeat.
- [ ] **2.7 [Claude]** OWASP ZAP baseline scan (free) against the staging web app and API; fix or document every medium-or-higher alert.
  *Verify:* report saved; no unexplained medium/high alerts.

## Phase 3 — Self-hosted map services

- [ ] **3.1 [YOU]** Provide the machine for map services (D7): first the free VM for the trial; for India, whatever 3.2 shows is needed. Same private network as the API.
- [ ] **3.2 [Claude, over SSH if available, otherwise guiding you]** Run the small-region trial in `infra/geo/README.md` on Arm, fix the compose file where it fails, pin the Overpass image tag, and record peak RAM and disk for each service.
  *Verify:* the three curl checks in the README return results; resource figures recorded.
- [ ] **3.3** Full India import (or the largest region the hardware allows, with the gap documented), then point staging at it (`OSRM_BASE_URL`, `GEOCODER_BASE_URL`, `OVERPASS_BASE_URL`, `OSM_USER_AGENT`).
  *Verify:* create a convoy on staging with a real road route; nearby fuel, hospitals and car-care places appear in the cockpit.
- [ ] **3.4** Map attribution: "© OpenStreetMap contributors" visible on every map view, OpenFreeMap terms followed, MET Norway credited (1.8).

## Phase 4 — Live provider checks on staging (test mode)

Claude writes a short checklist for each; the user does the parts on phones or in provider dashboards; Claude reads logs and the database to confirm.

- [ ] **4.1 Supabase:** email magic link (through the custom SMTP) and Google sign-in on desktop and phone; sign-out; a suspended user is refused; admin MFA enforced.
- [ ] **4.2 Razorpay (test mode):** create the Drive plan at the D1 price (inclusive or exclusive tax mode); set `RAZORPAY_PLAN_ID_DRIVE` and the webhook to `/v1/billing/webhooks/razorpay` with the `subscription.*` events; buy 2 seats, assign them, see Drive features unlock; cancel and see them lock; replay a webhook and confirm idempotency; try UPI AutoPay and a card.
- [ ] **4.3 Stripe (only if D4 says international):** same flow with `STRIPE_PRICE_ID_DRIVE` and its webhook.
- [ ] **4.4 LiveKit:** convoy channel with hold-to-talk on two phones over mobile data (TURN path); a club lounge with video and screen share on desktop; minutes counter (1.7) matches.
- [ ] **4.5 Web Push:** VAPID keys (`npx web-push generate-vapid-keys`) set; raise an SOS and receive it on an Android phone with the app in the background and on an iPhone with the PWA installed (iOS 16.4+; Declarative Web Push on 18.4+).
- [ ] **4.6 Claude API:** set `ANTHROPIC_API_KEY`; ask the co-pilot about a live convoy; a voice-mode conversation on Android Chrome and iPhone Safari; hourly, monthly and public limits trip correctly; token usage per answer recorded and compared with §C.4.
- [ ] **4.7 Real-world drive:** two or three cars on a real road for an hour — live map, Elastic Band, a regroup, a quick signal, a dead-zone gap (store-and-forward from 1.9), kitty settlement with UPI links, the family follow link, journey recap, fuel log and a maintenance entry afterwards. OBD with a physical ELM327 BLE adapter if one is available. Log every bug and fix it before Phase 6.
- [ ] **4.8 Android store track (if D5 says Play):** [YOU] create the Play developer account and complete identity verification; [Claude] build the TWA with Bubblewrap or PWABuilder, fill in `assetlinks.json`, prepare the listing, data-safety form answers (from `DATA_MAP.md`) and location-permission justification; [YOU] run the 12-tester, 14-day closed test (personal accounts). Before checkout is reachable inside the Play app, check Google Play's payments policy for digital subscriptions in India and either comply or hide checkout in the TWA.

## Phase 5 — Business and legal ([YOU]; Claude prepares documents and questions)

- [ ] **5.1** Lawyer reviews privacy, terms, refunds, the modification notes (1.10f), the incident pack (1.11) — DPDP Act 2023 and Rules 2025 (most obligations apply from 2027-05-13; plan for them now), CERT-In directions, GDPR only if serving EU users.
- [ ] **5.2** Tax adviser confirms entity (D6), GST registration, SAC code, invoicing and the tax mode (inclusive vs exclusive).
- [ ] **5.3** Razorpay account activation (KYC, website review — needs the 1.1 pages live) and live keys. Note: Razorpay's subscription add-on fee is described inconsistently on its own pages — confirm the exact rate in writing during activation.
- [ ] **5.4** Domain, DNS, HTTPS for web and API; support email (`NEXT_PUBLIC_SUPPORT_EMAIL`, free forwarding via Cloudflare Email Routing).
- [ ] **5.5** Trademark search and filing for KAAFILA in the launch classes (the product already shows ™; IP India e-filing fee ₹4,500 per class for individuals/startups/small enterprises, ₹9,000 otherwise).

## Phase 6 — Production

- [ ] **6.1 [YOU]** Create production services (as 2.1) with live keys; `ALLOW_DEV_TOKEN` and `NEXT_PUBLIC_DEV_AUTH` unset; set spend alerts or hard caps on every provider that bills by use (Anthropic, LiveKit, any cloud account with a card on file).
- [ ] **6.2 [Claude]** `docs/RUNBOOK.md`: deploy steps; rollback (previous image tag; migrations are forward-only, so roll back code, not schema); Redis and Postgres failure behaviour; backup restore; secret rotation list (1.5); SOS escalation contacts; where logs and alerts are; the free-tier limits from §C with the upgrade trigger for each.
- [ ] **6.3 [Claude + YOU]** Release gate from `docs/LAUNCH_SOP.md`: shared tests, typecheck, build, lint, security jobs, `db:deploy` + drift check, staging smoke and load tests green, health checks, test webhooks accepted, a backup restored.
- [ ] **6.4 [YOU approve, Claude runs]** Deploy to production; `db:deploy`; promote admin; uptime checks on `/v1/health/ready` (UptimeRobot's free plan — its current terms allow commercial use; re-check); error tracking receiving events.
  *Verify:* a real seat purchase by the user on their own card or UPI, then a refund, works end to end (the user makes the payment).
- [ ] **6.5 [YOU]** Feature rollout in the admin console: core features on; beta features (voice mode, group calls, drive score, scenic routes, the 1.10 car-care additions) at a small percentage; planned ones off.

## Phase 7 — Pilot and launch

- [ ] **7.1** Closed pilot with three cohorts (car or SUV club, biker group, a tour or wedding-fleet operator) per `docs/LAUNCH_SOP.md` Phase 5; an operator on call per convoy window.
- [ ] **7.2 [Claude] Weekly:** read errors, slow requests, retention job logs and support notes; fix the top issues; report active cars, convoy completion, Explorer → Drive conversion, churn, SOS acknowledgement time, and cost per active car (AI tokens, LiveKit minutes, infrastructure) against revenue per car (§C.3).
- [ ] **7.3** Public launch once the pilot shows no open safety or payment bugs for two weeks, then raise beta rollouts.

## After launch (roadmap, not launch blockers)

- **2027 Q2:** Expo native apps — background GPS, native push, Bluetooth OBD on iPhone, CarPlay and Android Auto (both need platform approval for driving apps; design to their templates); EAS Build's free plan (about 30 builds a month, up to 15 for iOS) covers development. KAAFILA Trek beta.
- **2027 Q3:** KAAFILA Tour beta.
- **2027 Q4 and later:** document-vault file storage with signed URLs (R2), workshop and parts marketplace, paid meetup tickets, trip-story videos, dispatch partnerships, fleet invoicing.
- Watch, do not build yet: passkey sign-in (adopt when Supabase supports it for this project's auth flow), Android developer verification (started 2026-09-30 in four countries, global from 2027 — verify the Play account early).

## §C — Costing

### C.1 Launch on ₹0 a month (recurring)

| Need | Free option | Free limit (checked 2026-12-02) | Upgrade trigger |
|---|---|---|---|
| API, Redis, Postgres, LiveKit, web | Oracle Cloud Always Free Arm VM | 4 OCPU, 24 GB RAM (3,000 OCPU-hours and 18,000 GB-hours a month) | CPU or memory ceiling found in 2.6; single machine = single point of failure |
| Auth | Supabase Free | 50,000 monthly active users, 2 active projects; projects pause after a week without enough database activity | Pausing risk or MAU limit — re-check what counts as activity when only Auth is used |
| Auth email | custom SMTP free tier | provider-specific — **verify** daily limit and commercial use | sign-up volume |
| Error tracking | Sentry Developer, or self-hosted GlitchTip | Sentry: 1 user, about 5,000 errors a month | a second team member, or error volume |
| Uptime | UptimeRobot Free | terms allow commercial use (re-check) | more monitors or faster checks |
| Backups, later files | Cloudflare R2 | 10 GB-month storage, free egress | backup size |
| Map tiles | OpenFreeMap | free, no key, no SLA | outage or terms change |
| Routing, geocoding, POIs | self-hosted OSRM, Nominatim, Overpass | hardware only | D7 |
| Weather | MET Norway | free incl. commercial, CC BY 4.0, caching rules | none expected |
| Voice/video | self-hosted LiveKit, or LiveKit Cloud Build | Cloud Build: about 5,000 participant-minutes a month, 100 concurrent | see C.4 |
| Push | Web Push (VAPID) | free | — |
| CI | GitHub Actions | check the included minutes for your plan | CI time |

### C.2 Costs that cannot be avoided

| Item | Amount | When |
|---|---|---|
| Domain | registrar price, yearly | before Phase 5.4 |
| Payment fees | Razorpay standard: 2% per successful payment + 18% GST on the fee, no setup or annual fee; a subscription add-on fee may apply (sources conflict — confirm in 5.3) | per payment |
| Trademark | ₹4,500 per class (individual/startup/small enterprise, e-filing) or ₹9,000 | 5.5 |
| Lawyer and tax adviser | quotes | Phase 5 |
| Google Play (optional, D5) | one-time registration fee (**unverified** here; check in Play Console) | 4.8 |
| Apple Developer Program (only for App Store apps, 2027) | yearly fee (**unverified** here; check on developer.apple.com) | 2027 Q2 |
| Map-services hardware beyond the free VM (if D7 needs it) | depends on the 3.2 measurements | Phase 3 |

### C.3 Revenue per car (one Drive seat, one month, standard Razorpay fee, GST-registered)

| Price option (D1) | Customer pays | GST to government | Razorpay fee incl. GST | KAAFILA keeps |
|---|---|---|---|---|
| ₹500 inclusive (code today) | ₹500.00 | ₹76.27 | ₹11.80 | **₹411.93** |
| ₹500 exclusive | ₹590.00 | ₹90.00 | ₹13.92 | **₹486.08** |
| ₹1000 inclusive | ₹1000.00 | ₹152.54 | ₹23.60 | **₹823.86** |
| ₹300 inclusive | ₹300.00 | ₹45.76 | ₹7.08 | **₹247.16** |

Add the subscription add-on fee once 5.3 confirms it. Whether GST is charged at all depends on registration (5.2).

### C.4 Usage costs to watch

- **Co-pilot (Claude API, US$ per million tokens, input / output):** Opus 5.5 $4 / $20 (cache reads $0.20); Sonnet 5.5 $2 / $10 (cache reads $0.10); Haiku 5.5 $0.10 / $0.50. Assume one answer = 3,000 cached prefix tokens + 1,000 fresh input tokens + 400 output tokens (thinking included; **measure the real figure in 4.6**): about **$0.0126** on Opus 5.5, $0.0063 on Sonnet 5.5, $0.0003 on Haiku 5.5.
  - Signed-out help at today's cap of 2,000 questions a day on Opus 5.5: up to about $25 a day (~$756 a month) — hence 1.7 and D2.
  - A Drive user at the 60-an-hour cap all month on Opus 5.5 would cost about $544 — more than the seat earns; the monthly cap in 1.7 closes this. At 100 answers a month a Drive car costs about $1.26.
- **LiveKit Cloud Build:** a 10-car convoy talking for 3 hours uses about 1,800 participant-minutes, so the free 5,000 covers about 2–3 such trips a month. Self-hosted LiveKit on the VM has no per-minute charge.
- **Upstash (if ever used for Redis):** ~28 car-hours of driving per month on the free plan (2.1). Self-host instead.

## §S — Sources (checked 2026-12-02)

- Vercel Hobby is non-commercial: https://vercel.com/docs/limits/fair-use-guidelines
- Oracle Always Free resources: https://docs.oracle.com/iaas/Content/FreeTier/resourceref.htm
- Supabase pricing and pausing: https://supabase.com/pricing, https://supabase.com/docs/guides/platform/free-project-pausing
- Supabase SMTP and email limits: https://supabase.com/docs/guides/auth/auth-smtp, https://supabase.com/docs/guides/auth/rate-limits
- Razorpay pricing: https://razorpay.com/pricing/
- Stripe India invite-only and video KYC: https://support.stripe.com/questions/stripe-accounts-are-invite-only-in-india, https://support.stripe.com/questions/video-kyc-for-india-onboarding
- Google Play testing requirement: https://support.google.com/googleplay/android-developer/answer/14151465
- Android developer verification: https://developer.android.com/developer-verification/guides
- Apple guideline 4.2 rejections of web wrappers (forum reports, not policy text): https://developer.apple.com/forums/thread/812889
- Declarative Web Push: https://webkit.org/?p=16535 (WebKit, "Meet Declarative Web Push"), https://webkit.org/?p=16574 (Safari 18.4 features)
- DPDP Rules 2025 (PIB): https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf
- CERT-In directions summary: https://www.mondaq.com/india/it-and-internet/1270332/6-hours-to-report-cyber-incidents-to-cert-in
- MET Norway terms: https://api.met.no/doc/TermsOfService, https://docs.api.met.no/doc/FAQ
- LiveKit pricing: https://livekit.com/pricing
- Sentry pricing: https://sentry.io/pricing/
- UptimeRobot terms: https://uptimerobot.com/terms
- Cloudflare R2 pricing: https://developers.cloudflare.com/r2/pricing/
- Upstash Redis pricing: https://upstash.com/pricing/redis
- GitHub code scanning on private repos: https://docs.github.com/en/code-security/how-tos/scan-code-for-vulnerabilities/troubleshooting/troubleshooting-analysis-errors/cannot-enable-codeql-in-a-private-repository
- Expo plans: https://expo.dev/pricing
- IP India trademark fees: https://www.ipindia.gov.in/pages/trade-marks/learn/forms-and-official-fees
- Indian vehicle modification rules (secondary sources; they disagree on numbers, see 1.10f): https://ksandk.com/automobile/legal-governing-modified-cars-in-india-2024/
- Claude API prices: Anthropic's pricing page (model table cached 2026-11-03 in Claude Code's API reference)
