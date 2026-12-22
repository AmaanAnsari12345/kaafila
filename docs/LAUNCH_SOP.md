# KAAFILA Launch SOP

The practical sequence for taking KAAFILA from a local preview to a paid production pilot. What is built and what is not is tracked in [BLUEPRINT.md](BLUEPRINT.md) §3 and §13; what has been verified is in [DEPLOY_CHECKLIST_STATUS.md](DEPLOY_CHECKLIST_STATUS.md).

## Phase 1: Freeze the pilot scope

1. Pilot scope is everything marked **Built** in BLUEPRINT §3: convoys with invite links, live map and formation, Elastic Band, Weakest-Link Range, Fair Regroup, Dead-Zone Forecast, quick signals, chat, SOS, roadside guides and nearby services, kitty, family follow links, garage and reminders, co-pilot pairing, billing. The newer capabilities are staged in the feature registry (`packages/shared/src/features.ts`): fuel log and build sheet are **live**; voice mode, group calls, drive score and scenic routes are **beta** at 100% by default (lower their rollout in the admin console for a smaller pilot); Trek, Tour, native apps and the marketplace are **planned** and off.
2. Create production credentials and keep them in a secrets manager: Supabase, PostgreSQL, Redis, LiveKit, Razorpay, Stripe, Anthropic, VAPID keys, Open-Meteo commercial key, and the self-hosted map services.
3. Fix the public terms for the pilot: KAAFILA Drive at ₹500 per car per month (tax mode `inclusive` or `exclusive`), Explorer free, Fleet by quote; history windows (Explorer 7 days, Drive 365, Fleet 730); support hours.

## Phase 2: Bring up infrastructure

1. Provision the topology in [DEPLOYMENT.md](DEPLOYMENT.md): web on Vercel or a Node host, API containers (≥ 2 replicas, sticky sessions), PostgreSQL 16+, Redis 7, LiveKit with TURN.
2. Build the map services from [infra/geo/README.md](../infra/geo/README.md) (small-region trial first), then point `OSRM_BASE_URL`, `GEOCODER_BASE_URL` and `OVERPASS_BASE_URL` at them.
3. Set environment variables from [.env.example](../.env.example). `ALLOW_DEV_TOKEN` must stay unset in production (the API refuses to boot with it).
4. Database: `pnpm --filter @kaafila/api db:deploy`, then the drift check in DEPLOYMENT.md. `LocationPing` is partitioned by month; the hourly retention job keeps three months of partitions ready, so keep `RETENTION_ENABLED=true` on at least one replica.
5. Promote the first admin: `UPDATE "User" SET role = 'admin' WHERE email = '<your email>';`
6. Observability: API and socket logs, Prisma errors, webhook logs, uptime checks on `/v1/health/ready`, error tracking.

## Phase 3: Prove it on staging

1. `pnpm --filter @kaafila/api test:smoke` against staging (22 end-to-end flows and 13 AI tests; the AI tests use a local stand-in and spend nothing).
2. Socket load test against staging at the pilot's expected size and then 2× it; it must pass the p95 < 1 s fan-out target:

   ```bash
   LOAD_TARGET=https://<staging-api> LOAD_CONVOYS=100 LOAD_CARS=5 LOAD_DURATION_S=300 \
     LOAD_STATE_FILE=load-fixtures.json pnpm --filter @kaafila/api test:load
   ```

   Staging needs `ALLOW_DEV_TOKEN=true` and a non-production `NODE_ENV` for this. The first run spends about 20 minutes creating 100 convoys (API rate limits); later runs reuse `load-fixtures.json`.
3. Live providers, one at a time: Supabase magic link and Google sign-in; a Razorpay test-mode subscription end to end (checkout → webhook → seat assigned); Stripe test mode the same; a LiveKit convoy channel on two phones; a Web Push SOS to a backgrounded phone; a Claude co-pilot answer and a voice-mode conversation on Android Chrome and iPhone Safari.

## Phase 4: Turn on payments

1. Razorpay: monthly plan at the tax-mode amount, `RAZORPAY_PLAN_ID_DRIVE`, webhook to `/v1/billing/webhooks/razorpay` with the `subscription.*` events listed in DEPLOY_CHECKLIST_STATUS.md.
2. Stripe (outside India): recurring Price (`STRIPE_PRICE_ID_DRIVE`) and webhook to `/v1/billing/webhooks/stripe`.
3. Confirm GST registration, SAC code and invoicing with a tax adviser. Subscriptions above ₹15,000 per charge (31+ cars) need approval on every renewal (RBI e-mandate); the checkout already warns.

Ads and sponsor inventory are **not built**; [REVENUE_PLAYBOOK.md](REVENUE_PLAYBOOK.md) describes them as a later revenue line.

## Phase 5: Run the pilot

1. Start with three cohorts: car and SUV clubs, biker groups, and a tour or wedding-fleet operator (Fleet quote).
2. One operator on call per live convoy window: support, moderation, SOS console.
3. Checklist per pilot convoy: create, invite, join, live tracking, quick signal, regroup, kitty settlement, family link, journey recap.
4. Track: weekly active cars, convoy completion rate, average convoy size, Explorer → Drive conversion, churn, SOS acknowledgement time, support tickets per 100 convoys.

## Phase 6: Mobile

Native apps (Expo) are on the 2027 Q2 roadmap for background GPS, push, CarPlay and Android Auto — see [MOBILE_ROADMAP.md](MOBILE_ROADMAP.md).

## Release gate

Ship only when all of these pass:

- `pnpm --filter @kaafila/shared test`
- `pnpm typecheck && pnpm build`
- `prisma validate`, `db:deploy` and the drift check
- `test:smoke` against staging
- `test:load` against staging at the target size
- `/v1/health/ready` is `ready`; `/`, `/drive`, `/roadside`, `/manifest.webmanifest` and `/sw.js` load
- Razorpay (and Stripe, if used) test webhooks are accepted and idempotent

## Daily ops rhythm

1. 08:00: infra health, failed renewals, retention job log, open SOS incidents.
2. 12:00: pilot convoy review, user support, bug triage, moderation queue.
3. 18:00: revenue (MRR, seats), conversion, next-day convoy schedule.
