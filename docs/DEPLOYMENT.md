# Deployment

All variables are documented in [`.env.example`](../.env.example).

## Topology

- **Web** (`apps/web`): Vercel (`infra/vercel.json`, regions `bom1`, `sin1`) or any Node host (`next start`), or the container image (`apps/web/Dockerfile`, below). Build needs the shared package built first (`turbo build` handles it).
- **API + realtime** (`apps/api`): container (`apps/api/Dockerfile`) on Fly.io, Render, Railway, ECS or similar. Run **≥ 2 replicas behind sticky sessions**; the Socket.IO Redis adapter is enabled automatically.
- **PostgreSQL 16+** (managed; PostGIS optional), **Redis 7** (managed), **LiveKit** (cloud or self-hosted with TURN).
- **Geo services**: self-hosted OSRM, Nominatim and Overpass from [`infra/geo/docker-compose.geo.yml`](../infra/geo/README.md) (one 64 GB box covers India to start) or paid providers; commercial Open-Meteo key.

## Container images

Both images build from the repository root and run on `linux/amd64` and `linux/arm64` (CI builds and scans both on every pull request).

- **API**: `docker build -f apps/api/Dockerfile -t kaafila-api .` Runs `node dist/main.js` as the non-root `node` user on port 4000. Apply migrations from the same image before starting a new version: `docker run --rm -e DATABASE_URL=... kaafila-api ./node_modules/.bin/prisma migrate deploy`.
- **Web**: `docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.com --build-arg NEXT_PUBLIC_SOCKET_URL=https://api.example.com ... -t kaafila-web .` The `NEXT_PUBLIC_*` values are compiled into the browser bundle, so they are **build arguments**: build one web image per environment. Runs the Next.js standalone server as `node` on port 3000.
- The base image is pinned by tag and digest in both Dockerfiles; update both together. `.dockerignore` keeps `.env` files and local `node_modules` out of the build context.

## Web variables

`NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_SOCKET_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_MAP_STYLE_URL`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `NEXT_PUBLIC_SUPPORT_EMAIL`. Leave `NEXT_PUBLIC_DEV_AUTH` unset in production.

## API variables

Required: `DATABASE_URL`, `REDIS_URL`, `PUBLIC_APP_URL` (comma-separated allowed origins), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
Geo: `ROUTING_PROVIDER`, `OSRM_BASE_URL` or `GOOGLE_MAPS_API_KEY`, `GEOCODER_BASE_URL`, `OVERPASS_BASE_URL`, `WEATHER_BASE_URL`, `OPEN_METEO_API_KEY`, `OSM_USER_AGENT`.
Voice: `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_WS_URL`. AI: `ANTHROPIC_API_KEY`, `ASSISTANT_MODEL`, `ASSISTANT_EFFORT`, `ASSISTANT_VOICE_EFFORT`; limits `ASSISTANT_HOURLY_LIMIT`, `ASSISTANT_MONTHLY_LIMIT`, `ASSISTANT_PUBLIC_DAILY_LIMIT`, `AI_DAILY_SPEND_LIMIT_USD` (an estimate from list prices; also set a spend limit in the Claude Console).
Logs: `LOG_FORMAT` (`json` in production). Every response carries `x-request-id`; search the logs for the reference a user quotes.
Billing: `PRICE_TAX_MODE`, `GST_RATE`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_ID_DRIVE`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID_DRIVE`.
Never set `ALLOW_DEV_TOKEN` in production — the API refuses to boot with it.

## Release gates

1. `pnpm --filter @kaafila/shared test`
2. `pnpm typecheck && pnpm build`
3. `pnpm --filter @kaafila/api db:deploy` then the drift check: `prisma migrate diff --from-url $DATABASE_URL --to-schema-datamodel prisma/schema.prisma --exit-code`
4. `pnpm --filter @kaafila/api test:smoke` against staging
5. `pnpm --filter @kaafila/api test:load` against staging at the expected size (see below); exits non-zero if fan-out p95 > 1 s, ping errors > 1% or deliveries < 99%
6. `/v1/health/ready` returns `ready`; `/`, `/drive`, `/roadside`, `/manifest.webmanifest`, `/sw.js` load

## Load testing the socket tier

`apps/api/test/load/socket-load.mjs` creates convoys through the REST API, connects every car over Socket.IO, streams pings at the plan cadence (2 s on Drive via sandbox seats) and reports connect, join, ack and fan-out latency with pass/fail checks. All settings are environment variables documented at the top of the file; the common ones:

```bash
LOAD_TARGET=https://staging-api.example.com \
LOAD_CONVOYS=100 LOAD_CARS=5 LOAD_DURATION_S=300 LOAD_RAMP_S=60 \
LOAD_STATE_FILE=load-fixtures.json LOAD_REPORT_FILE=load-report.json \
  pnpm --filter @kaafila/api test:load
```

- The target must accept dev tokens (`ALLOW_DEV_TOKEN=true`, `NODE_ENV` not `production`): use staging, never production.
- Setup goes through the REST API's per-IP rate limits (convoy creation and checkout 10 a minute, joins 20 a minute; exceeding one blocks it for a minute), so one IP sets up about 5 five-car convoys a minute — 100 convoys take about 20 minutes. `LOAD_STATE_FILE` saves the fixtures so later runs skip setup.
- One process drives a few thousand sockets. For the BLUEPRINT §10 target (~2,000 convoys per gateway replica), run several processes (different `LOAD_RUN_ID`s, ideally on separate machines) and watch the report's generator event-loop delay — above 100 ms the generator, not the server, is the bottleneck.
- Run it with real Redis and at least two API replicas behind the load balancer, so cross-replica fan-out through the Redis adapter is measured.

## Payments go-live

- Razorpay: create a monthly plan whose amount matches the tax mode (₹500 inclusive or ₹590 exclusive), set `RAZORPAY_PLAN_ID_DRIVE`, add a webhook to `/v1/billing/webhooks/razorpay` for the `subscription.*` events listed in `DEPLOY_CHECKLIST_STATUS.md`.
- Stripe: a recurring monthly Price for one car (`STRIPE_PRICE_ID_DRIVE`) and a webhook to `/v1/billing/webhooks/stripe` for `checkout.session.completed`, `customer.subscription.*`, `invoice.paid`.
- Confirm GST registration, SAC code and invoicing with a tax adviser.

## Data retention

`LocationPing` grows fastest, so it is partitioned by calendar month (UTC) on `capturedAt` (migration `202611300001_partition_location_ping`): one table per month named `LocationPing_pYYYY_MM`, plus `LocationPing_default` for rows whose month has no partition yet.

The hourly retention job (`RETENTION_ENABLED`, `RETENTION_INTERVAL_MINUTES`, Redis-locked so one replica runs it at a time):

1. creates this month's and the next three months' partitions (moving any rows the default partition caught for those months);
2. drops whole months that ended more than 730 days ago (the longest plan window, Fleet) — instant, no row-by-row delete;
3. deletes the remaining expired rows by plan: 7 days for cars without an active seat, 365 days on Drive, 730 days on Fleet;
4. purges expired share links, pairings, webhook events (90 days), road reports and assistant messages (90 days).

Admins can run it on demand with `POST /v1/admin/maintenance/retention`; the report lists the partitions created and dropped and is written to the audit log. If no replica runs the job for three months, pings still store safely in the default partition and move to their month when the job next runs. Prisma ignores the monthly child tables, so `prisma migrate dev` and the drift check stay clean.
