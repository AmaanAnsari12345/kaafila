-- LocationPing becomes a table partitioned by calendar month (UTC) on "capturedAt".
--
-- Why: pings are the largest table by far (one row every 2 s per moving Drive car). Monthly
-- partitions let retention drop whole months instead of deleting rows, and keep reads that
-- filter on "capturedAt" (journey replay, drive score) on the months they need.
--
-- Layout:
--   "LocationPing"            partitioned parent (what Prisma reads and writes)
--   "LocationPing_pYYYY_MM"   one partition per month, created ahead by the retention job
--   "LocationPing_default"    catches rows for months without a partition; the next
--                             partition created for that month moves them out
--
-- Postgres requires the partition key in every unique constraint, so the primary key becomes
-- ("id", "capturedAt"). Ids are still cuids and unique in practice.
--
-- This rewrites the table. It runs before public launch while the table is small; on a large
-- production table, run it in a maintenance window.

-- 1. Move the existing table out of the way (names must be free for the new parent).
ALTER TABLE "LocationPing" RENAME TO "LocationPing_legacy";
ALTER TABLE "LocationPing_legacy" RENAME CONSTRAINT "LocationPing_pkey" TO "LocationPing_legacy_pkey";
ALTER TABLE "LocationPing_legacy" DROP CONSTRAINT "LocationPing_convoyId_fkey";
ALTER TABLE "LocationPing_legacy" DROP CONSTRAINT "LocationPing_vehicleId_fkey";
DROP INDEX "LocationPing_convoyId_capturedAt_idx";
DROP INDEX "LocationPing_vehicleId_capturedAt_idx";
DROP INDEX "LocationPing_receivedAt_idx";

-- 2. Partitioned parent with the same columns, indexes and foreign keys.
CREATE TABLE "LocationPing" (
    "id" TEXT NOT NULL,
    "convoyId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "speedKph" DOUBLE PRECISION NOT NULL,
    "headingDeg" DOUBLE PRECISION NOT NULL,
    "accuracyMeters" DOUBLE PRECISION,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LocationPing_pkey" PRIMARY KEY ("id", "capturedAt")
) PARTITION BY RANGE ("capturedAt");

CREATE INDEX "LocationPing_convoyId_capturedAt_idx" ON "LocationPing"("convoyId", "capturedAt");
CREATE INDEX "LocationPing_vehicleId_capturedAt_idx" ON "LocationPing"("vehicleId", "capturedAt");
CREATE INDEX "LocationPing_receivedAt_idx" ON "LocationPing"("receivedAt");

ALTER TABLE "LocationPing" ADD CONSTRAINT "LocationPing_convoyId_fkey" FOREIGN KEY ("convoyId") REFERENCES "Convoy"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LocationPing" ADD CONSTRAINT "LocationPing_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "LocationPing_default" PARTITION OF "LocationPing" DEFAULT;

-- 3. Creates the partition for the month containing month_start; returns false if it exists.
--    Rows the default partition already holds for that month are moved into the new partition
--    (CREATE TABLE ... PARTITION OF would fail on them). Serialised with an advisory lock so
--    several API replicas can call it at once.
CREATE OR REPLACE FUNCTION "kaafila_ensure_location_ping_partition"(month_start date)
RETURNS boolean
LANGUAGE plpgsql
AS $$
DECLARE
  from_ts timestamp(3) := date_trunc('month', month_start)::timestamp(3);
  to_ts   timestamp(3) := (date_trunc('month', month_start) + interval '1 month')::timestamp(3);
  part    text := 'LocationPing_p' || to_char(date_trunc('month', month_start), 'YYYY_MM');
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('kaafila.location_ping_partitions'));
  IF to_regclass(quote_ident(part)) IS NOT NULL THEN
    RETURN false;
  END IF;

  EXECUTE format('CREATE TABLE %I (LIKE "LocationPing" INCLUDING DEFAULTS)', part);
  EXECUTE format(
    'WITH moved AS (DELETE FROM "LocationPing_default" WHERE "capturedAt" >= %L AND "capturedAt" < %L RETURNING *) '
    'INSERT INTO %I SELECT * FROM moved',
    from_ts, to_ts, part
  );
  EXECUTE format('ALTER TABLE "LocationPing" ATTACH PARTITION %I FOR VALUES FROM (%L) TO (%L)', part, from_ts, to_ts);
  RETURN true;
END
$$;

-- 4. Partitions for every month that still has data (at most the last 25, the longest plan
--    window is 730 days) through three months ahead. Older rows land in the default partition
--    and the next retention run deletes them.
DO $$
DECLARE
  now_utc timestamp := now() AT TIME ZONE 'UTC';
  oldest  timestamp := (SELECT min("capturedAt") FROM "LocationPing_legacy");
  m       date := date_trunc('month', GREATEST(LEAST(COALESCE(oldest, now_utc), now_utc), now_utc - interval '25 months'))::date;
  last_m  date := date_trunc('month', now_utc + interval '3 months')::date;
BEGIN
  WHILE m <= last_m LOOP
    PERFORM "kaafila_ensure_location_ping_partition"(m);
    m := (m + interval '1 month')::date;
  END LOOP;
END
$$;

-- 5. Copy the data across and drop the old table.
INSERT INTO "LocationPing" ("id", "convoyId", "vehicleId", "lat", "lng", "speedKph", "headingDeg", "accuracyMeters", "capturedAt", "receivedAt")
SELECT "id", "convoyId", "vehicleId", "lat", "lng", "speedKph", "headingDeg", "accuracyMeters", "capturedAt", "receivedAt"
FROM "LocationPing_legacy";

DROP TABLE "LocationPing_legacy";
