# Security

## Identity

- Supabase is the identity provider for email, Google, Apple, and mobile OTP.
- API routes require bearer tokens except public health checks and provider webhooks.
- Admin endpoints require the `admin` or `support` role (`StaffGuard`, `AdminGuard`); roles live in the database and every admin mutation is written to `AuditLog`. The `dev-token` bypass works only with `ALLOW_DEV_TOKEN=true` outside production.

## Location Privacy

- Location pings are sensitive personal data.
- Store exact tracks only for active convoy participants and explicit family follow mode.
- Retention follows plan limits (implemented): location history is kept 7 days for cars without an active seat (Explorer), 365 days on Drive and 730 days on Fleet; the hourly job drops whole expired months from the partitioned `LocationPing` table and deletes the rest by plan (DEPLOYMENT.md, "Data retention").
- Personal data export (`GET /users/me/export`) and self-service account deletion (`DELETE /users/me`) are implemented.

## Realtime

- Socket connections are authenticated during the handshake (implemented).
- Every socket room join and event verifies convoy membership; location pings must come from the vehicle's own driver or navigator (implemented).
- SOS events should be tamper-evident and retained for audit.

## Payments

- Razorpay and Stripe webhook signatures are verified over the raw body before any state change, and each event id is processed once (implemented).
- Never trust client-side plan status.
- Keep all amount values in minor units.

## Infrastructure

- Use Postgres row-level access only when exposing direct data APIs; this backend uses service-role access and must enforce policy in NestJS.
- Encrypt media at rest and serve it through signed URLs.
- Rate-limit invite creation, location pings, SOS broadcasts, and public convoy discovery.
- Add security headers, CORS allowlists, WAF rules, Sentry, audit logs, and structured request IDs.
