# API Reference

Base URL: `/v1`. Interactive docs: `/docs` (outside production, or with `ENABLE_API_DOCS=true`).

**Auth:** `Authorization: Bearer <Supabase access token>`. For local development only, when the API runs with `ALLOW_DEV_TOKEN=true` and `NODE_ENV` is not `production`: `Bearer dev-token` (admin) or `Bearer dev-token:<name>` (a regular user per name).

**Access rules:** every convoy-scoped route checks membership; staff (admin/support) get read access for operations. Location and telemetry are accepted only for a vehicle the caller drives or navigates in that convoy. Suspended accounts are rejected.

Public routes (no auth) are marked 🌐.

## Platform & health
- 🌐 `GET /health` — liveness. 🌐 `GET /health/ready` — database and Redis reachability (503 when degraded).
- 🌐 `GET /platform/plans` — plan cards. 🌐 `GET /platform/announcements?country=IN`.
- `GET /platform/flags` — every registered feature evaluated for the caller (registry defaults + admin overrides, stable percentage rollout).
- 🌐 `GET /platform/features` — public roadmap from the feature registry: key, name, description, stage (`live`, `beta`, `planned`), target quarter.

## Notifications (Web Push)
- 🌐 `GET /notifications/vapid-public-key` — `{ enabled, publicKey }`.
- `POST /notifications/push-subscriptions` `{ endpoint, keys: { p256dh, auth } }`, `DELETE /notifications/push-subscriptions` `{ endpoint }`.
- `POST /notifications/test` — sends a test notification to the caller's devices.
- Sent automatically for: SOS raised (other active convoy members), critical quick signals, meetup waitlist promotion. Subscriptions are removed on 404/410 or after 5 consecutive failures.

## Users
- `GET /users/me` — profile, vehicles and effective plan. `PATCH /users/me` — profile, handle, safety card, UPI ID.
- `GET /users/me/export` — personal data export.
- `DELETE /users/me` `{ confirm: "DELETE MY ACCOUNT" }` — cancels subscriptions, hands over or closes owned convoys and clubs, deletes personal content and vehicles, anonymises the user row (payments kept), removes the Supabase identity. The token stops working immediately.

## Garage
- `GET|POST /garage/vehicles`, `GET|PATCH|DELETE /garage/vehicles/:id`
- `POST|DELETE /garage/vehicles/:id/maintenance[/:recordId]` — passing `reminderId` rolls that reminder forward.
- `POST|DELETE /garage/vehicles/:id/reminders[/:reminderId]`, `POST|DELETE /garage/vehicles/:id/documents[/:documentId]`
- `POST /garage/vehicles/:id/telemetry` — OBD readings + DTCs; returns interpreted flags (history kept on Drive). `GET` for history.
- `GET|POST /garage/vehicles/:id/fuel`, `DELETE /garage/vehicles/:id/fuel/:entryId` — fill-ups; `GET` returns entries plus full-to-full economy (`averageEconomy`, `bestEconomy`, `costPerKmMinor`) in km/L, km/kg (CNG) or km/kWh (EV).
- `GET|POST /garage/vehicles/:id/mods`, `DELETE /garage/vehicles/:id/mods/:modId` — build sheet (up to 100 parts; shown on the public showcase).
- `GET /garage/vehicles/:id/drive-score?days=30` — smooth-driving score from the car's stored pings.
- `GET /garage/vehicles/:id/health` — `{ vehicleId, name, economyUnit, health, costs }`, owner only. `health`: upkeep score (null until something is logged), one item each for servicing, documents, fault codes, charging, cooling and economy (`good`, `watch`, `attention`, `no_data`), and trend points for the last 90 days. `costs`: 12 months of fuel, servicing and modifications, average per month and cost per km (fuel and servicing only; null under 100 km).

## Devices
- `GET /devices`, `POST /devices`, `DELETE /devices/:id`, `POST /devices/:id/heartbeat`, `GET /devices/vehicles/:vehicleId`
- `POST /devices/pairings` — 6-digit code (10 min). `POST /devices/pairings/claim` — single-use; another person's device joins the owner's live convoys as navigator.

## Maps
- `GET /maps/geocode?q=` — Nominatim-compatible, serialised to 1 req/s upstream, cached 24 h, 20/min per user.
- `POST /maps/route` — OSRM or Google Routes; straight-line estimate (flagged) as fallback.

## Convoys
- `POST /convoys`, `GET /convoys/mine`, `GET /convoys/invite/:code`, `POST /convoys/join`, `GET /convoys/:id`
- `PATCH /convoys/:id/status` (owner/leader), `PATCH|DELETE /convoys/:id/members/:userId`
- `POST|DELETE /convoys/:id/regroup`, `GET|POST /convoys/:id/messages`, `POST /convoys/:id/signals`, `POST /convoys/:id/alerts/:alertId/ack`
- `POST|GET /convoys/:id/share-links`, `DELETE /convoys/:id/share-links/:linkId` — family follow links (Drive).

## Tracking & intelligence
- `POST /tracking/ping` — REST fallback for the socket path. Rate-limited per car by plan (Drive 2 s, Explorer 10 s); returns `retryAfterMs`.
- `GET /tracking/convoys/:id/live`, `GET /tracking/convoys/:id/breadcrumbs` (Ghost Leader trail)
- `GET /intel/convoys/:id` — formation, Elastic Band, Weakest-Link Range + stop, fatigue, Fair Regroup, Dead-Zone Forecast, health score (cached 10 s per convoy).
- 🌐 `GET /public/follow/:token` — read-only family view (first names, positions only).

## Safety & roadside
- `POST /sos`, `POST /sos/:id/status` (`acknowledged`, `resolved`, `false_alarm`), `GET /sos/mine`, `GET /sos/convoys/:id`
- 🌐 `GET /roadside/emergency?country=IN` or `?lat=&lng=`, 🌐 `GET /roadside/guides[/:id]`
- `GET /roadside/nearby?category=fuel&lat=&lng=&radius=`, `GET /roadside/weather?lat=&lng=`, `GET /roadside/weather/convoys/:id`
- `GET|POST /roadside/reports`, `POST /roadside/reports/:id/vote`

## Kitty
- `GET /kitty/convoys/:id` — expenses, balances, minimum transfers with UPI links.
- `POST /kitty/convoys/:id/expenses` (`equal`, `by_car`, `custom`), `DELETE /kitty/convoys/:id/expenses/:expenseId`

## Social & meetups
- `GET /social/feed`, `POST|DELETE /social/posts[/:id]`, `POST /social/posts/:id/like`, `GET|POST /social/posts/:id/comments`
- `POST /social/users/:id/follow`, `GET /social/profiles/:handle`
- `GET|POST /social/clubs`, `GET /social/clubs/mine`, `GET /social/clubs/:slug`, `POST /social/clubs/:id/join`, `DELETE /social/clubs/:id/membership`
- `POST /social/reports`
- `GET /social/routes?sort=top|new&tag=&region=`, `GET|DELETE /social/routes/:id`, `POST /social/routes` `{ convoyId, title, description?, region?, tags? }` (members of a road-routed convoy), `POST /social/routes/:id/rate` `{ rating: 1-5 }` (one rating per person, re-rating replaces).
- `GET /meetups`, `GET /meetups/mine`, `GET|POST /meetups[/:id]`, `POST /meetups/:id/cancel`, `POST|DELETE /meetups/:id/rsvp`, `POST /meetups/:id/check-in`

## Assistant
- `POST /assistant/ask` `{ message, convoyId?, lat?, lng?, voice? }` — Claude with convoy-scoped tools (Drive) or rule-based answers. `GET /assistant/history`.
- `POST /assistant/stream` (same body) — Server-Sent Events: `delta` `{ text }`, `tool` `{ name }`, `meta` `{ firstTokenMs }`, `done` `{ mode, model?, toolsUsed, totalMs }`, `error`. Errors raised before the first event (auth, membership, rate limit) return a normal JSON status. Closing the connection aborts the model call. 30/min per user plus `ASSISTANT_HOURLY_LIMIT`.
- 🌐 `POST /assistant/help/stream` `{ message, voice?, history? }` — app-help mode for signed-out visitors: no tools, no convoy data, 15 per client per hour and `ASSISTANT_PUBLIC_DAILY_LIMIT` per day overall.

## AI features
Each takes 10 calls a minute per person, plus `ASSISTANT_HOURLY_LIMIT`, `ASSISTANT_MONTHLY_LIMIT` and `AI_DAILY_SPEND_LIMIT_USD`. Photos: JPEG, PNG or WebP up to 5 MB, checked by content; sent to the AI provider and not stored.
- `GET /ai/quota` — `{ available, used, limit, resetsAtIso }` for this month.
- `POST /ai/mechanic` (multipart or JSON) `{ vehicleId?, symptoms?, dtcs?, photo? }` — a `MechanicReport`: urgency (`info`, `monitor`, `soon`, `stop_now`), likely causes, do now, do not, checks, what to tell the workshop, decoded fault codes. Fixed safety rules run first and the model can raise the urgency but never lower it. Explorer, no key, over a limit or a model failure: the same report from rules alone (`mode: "rules"`).
- `POST /ai/scan` (multipart, Drive) `{ kind: "fuel_bill" | "service_invoice" | "document", vehicleId?, photo }` — `{ readable, fields, warnings }`. Saves nothing. 402 on Explorer, 429 over a limit, 503 when AI is unavailable.
- `POST /ai/trip` `{ text, utcOffsetMinutes, lat?, lng? }` — a `TripPlan`: places found by the geocoder, distance and time from the router, a day timeline with breaks. Creates nothing.

## Voice & journeys
- `GET /voice/status` — whether LiveKit is configured.
- `GET /voice/convoys/:id/channels`, `POST /voice/convoys/:id/livekit-token?channelId=` — drivers may publish microphone only (no camera or screen while driving); viewers and family are listen-only.
- `POST /voice/clubs/:clubId/livekit-token` — club lounge for members: microphone, camera and screen share.
- `POST /journeys/convoys/:id/start` (Drive), `GET /journeys/convoys/:id`, `POST /journeys/events`, `POST /journeys/:id/complete`, `GET /journeys/:id/replay`, `GET /journeys/:id/report`

## Billing (₹500 per car per month)
- 🌐 `GET /billing/quote?vehicles=N` — subtotal, GST, total, RBI e-mandate flag.
- `GET /billing/me`, `POST /billing/checkout` `{ provider, vehicles, vehicleIds? }`
- `POST /billing/subscriptions/:id/seats`, `DELETE /billing/seats/:seatId`, `POST /billing/subscriptions/:id/cancel`
- `POST /billing/subscriptions/:id/sandbox-activate` — development only (403 in production).
- 🌐 `POST /billing/webhooks/razorpay` (HMAC-SHA256 of raw body), 🌐 `POST /billing/webhooks/stripe` (`constructEvent`). Both idempotent per event id.

## Admin (staff; some actions admin-only)
- `GET /admin/overview`, `GET /admin/revenue` (admin), `GET /admin/users`, `PATCH /admin/users/:id/suspension`, `PATCH /admin/users/:id/role` (admin)
- `GET /admin/convoys`, `POST /admin/convoys/:id/force-end` (admin), `GET /admin/sos`
- `GET /admin/moderation`, `POST /admin/reports/:id/resolve`, `PATCH /admin/posts/:id/visibility`, `POST /admin/road-reports/:id/remove`
- `GET /admin/meetups/pending`, `POST /admin/meetups/:id/review`
- `GET|POST /admin/announcements`, `DELETE /admin/announcements/:id` (admin)
- `GET /admin/flags` — registry features (stage, target, enabled, rollout %, overridden) plus ad-hoc flags. `PUT /admin/flags/:key` (admin), `GET /admin/audit` (admin)
- `GET /admin/ai` (admin) — estimated AI spend and answers by day and by feature, limits in force, people at the monthly limit (a count, no names), and the state of each outside service.
- `POST /admin/maintenance/retention` (admin) — run the data-retention job now; returns the monthly `LocationPing` partitions created (`partitionsCreated`) and dropped (`partitionsDropped`), and counts removed per table.
