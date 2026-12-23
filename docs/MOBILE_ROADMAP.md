# Mobile Roadmap

Native iOS and Android apps are planned for **2027 Q2** (feature `native_apps` in `packages/shared/src/features.ts`). They exist to do what a PWA cannot: background GPS, reliable push, CarPlay and Android Auto, and Bluetooth OBD on iPhone (BLUEPRINT §6). The backend does not change for them.

## What the apps reuse as-is

- Domain logic and types: [`packages/shared`](../packages/shared/src/index.ts) — geo maths, convoy intelligence, settlement, pricing, OBD parsing, roadside data, feature registry. Pure TypeScript, no DOM.
- REST API `/v1` and the Socket.IO events in [REALTIME.md](REALTIME.md), with the same membership and vehicle checks.
- Supabase auth (the apps send the same bearer token).
- Server-owned billing and entitlements: plan status is decided per vehicle on the server, so mobile purchases only need a new checkout path.
- LiveKit rooms and token endpoints for convoy channels and club lounges.
- Feature flags: the apps read `GET /platform/features` like the web.

## Recommended stack

Expo + React Native: fast delivery to both stores, reuse of the team's React and TypeScript, OTA updates, and maintained modules for location, notifications, camera, microphone and Bluetooth.

## App modules, in build order

1. Sign-in, profile, garage (vehicles, reminders, documents, fuel log)
2. Convoy list, invite links and QR join
3. Drive cockpit: native map, live formation, quick signals, SOS with crash countdown
4. **Background location** streaming at the plan cadence, with the store-and-forward queue the web lacks
5. Push notifications (APNs/FCM) for SOS, critical signals, meetup waitlist — replacing Web Push on phones
6. Push-to-talk convoy channels (LiveKit native SDK, Bluetooth audio routing)
7. OBD-II over BLE on both platforms (iPhone included)
8. Family follow, kitty, journey recap
9. CarPlay and Android Auto: quick signals, convoy list and PTT on the car screen (both platforms restrict what driving apps may show; design to their templates)

## Native-only work

- Background location permissions, battery optimisation rules and store review justifications
- Push certificates and FCM project
- Call audio routing and Bluetooth
- Offline storage and sync of pings and the kitty
- CarPlay / Android Auto entitlements

## Monetization on mobile

KAAFILA Drive stays per car, ₹500 per month, decided on the server. Store rules for digital subscriptions bought inside the apps (Apple In-App Purchase, Google Play Billing) need review before launch; the seat model and entitlements already support another payment source. Ads and sponsorship are not built (see [REVENUE_PLAYBOOK.md](REVENUE_PLAYBOOK.md)).

## Definition of mobile-ready

- Every backend contract is app-agnostic (true today: REST + Socket.IO + LiveKit, no web-only endpoints)
- Maps and realtime flows are not tied to DOM APIs (shared logic is pure TypeScript)
- Auth and billing are server-owned (true today)
- Media is in object storage with signed URLs (document vault metadata is built; file storage is on the roadmap)
