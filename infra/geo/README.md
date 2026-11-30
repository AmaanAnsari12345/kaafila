# Self-hosted map services

Production replacement for the public OSRM, Nominatim and Overpass servers the API uses in development. Their usage policies forbid production traffic (BLUEPRINT §7), so before public launch the API points at these instead.

| Service | Used for | API setting | Port |
|---|---|---|---|
| OSRM (`osrm-routed`, MLD) | Convoy routes, ETAs, Fair Regroup | `ROUTING_PROVIDER=osrm`, `OSRM_BASE_URL=http://<geo-host>:5000` | 5000 |
| Nominatim | Place search, reverse geocoding (country for emergency numbers) | `GEOCODER_BASE_URL=http://<geo-host>:8080` | 8080 |
| Overpass | Nearby fuel, EV charging, hospitals, police, mechanics, tyres, toilets, food, lodging | `OVERPASS_BASE_URL=http://<geo-host>:8081/api/interpreter` | 8081 |

All three are built from one OpenStreetMap extract that `geo-download` fetches once into a shared volume.

> **Status:** written for this repository but **not run yet** — the workspace that produced it has no Docker. Do the small-region trial below on the target box first, then the full region.

## 1. Trial on a small region (minutes)

```bash
GEO_PBF_URL=https://download.geofabrik.de/asia/bhutan-latest.osm.pbf \
GEO_REPLICATION_URL=https://download.geofabrik.de/asia/bhutan-updates/ \
  docker compose -f infra/geo/docker-compose.geo.yml -p kaafila-geo-trial up -d

docker compose -f infra/geo/docker-compose.geo.yml -p kaafila-geo-trial logs -f osrm-prepare nominatim overpass   # wait for the imports
```

Check each service answers (Thimphu → Paro):

```bash
curl "http://localhost:5000/route/v1/driving/89.6390,27.4728;89.4134,27.4305?overview=false"
curl "http://localhost:8080/search?q=Thimphu&format=jsonv2&limit=1"
curl -d 'data=[out:json];node(around:3000,27.4728,89.6390)[amenity=fuel];out 5;' http://localhost:8081/api/interpreter
```

Remove the trial with `docker compose -f infra/geo/docker-compose.geo.yml -p kaafila-geo-trial down -v`.

## 2. Full region

```bash
GEO_PBF_URL=https://download.geofabrik.de/asia/india-latest.osm.pbf \
GEO_REPLICATION_URL=https://download.geofabrik.de/asia/india-updates/ \
GEO_THREADS=16 NOMINATIM_PASSWORD=<random> \
  docker compose -f infra/geo/docker-compose.geo.yml -p kaafila-geo up -d
```

The first start runs three independent imports from the same file; expect hours for India. BLUEPRINT §11 budgets one 64 GB RAM machine for India. Size the SSD from the trial (Nominatim is the largest of the three) and leave headroom for updates.

Then set the API environment (all replicas) and restart:

```bash
ROUTING_PROVIDER=osrm
OSRM_BASE_URL=http://<geo-host>:5000
GEOCODER_BASE_URL=http://<geo-host>:8080
OVERPASS_BASE_URL=http://<geo-host>:8081/api/interpreter
OSM_USER_AGENT="KAAFILA/1.0 (+https://<your-domain>)"
```

The API already caches every lookup in Redis and degrades gracefully when a provider is down (the smoke test checks this with unreachable URLs).

## 3. Keeping data fresh

- **Nominatim** applies Geofabrik's daily diffs by itself (`UPDATE_MODE=continuous`).
- **Overpass** follows the same diffs (`OVERPASS_DIFF_URL`), checking hourly.
- **OSRM** has no incremental updates. Rebuild weekly or monthly on a schedule, during low traffic:

  ```bash
  docker compose -f infra/geo/docker-compose.geo.yml -p kaafila-geo stop osrm
  docker compose -f infra/geo/docker-compose.geo.yml -p kaafila-geo run --rm --no-deps --entrypoint sh osrm-prepare -c 'rm -f /data/.ready'
  docker compose -f infra/geo/docker-compose.geo.yml -p kaafila-geo run --rm --no-deps --entrypoint sh geo-download -c 'rm -f /geo/region.osm.pbf'
  docker compose -f infra/geo/docker-compose.geo.yml -p kaafila-geo up -d geo-download osrm-prepare osrm
  ```

  For zero downtime, build into a second project and switch `OSRM_BASE_URL` when it is ready.

## 4. Security and licensing

- Keep ports 5000, 8080 and 8081 on the private network; only the API talks to them. None of these services authenticate requests.
- Pin `wiktorn/overpass-api` to the tag you tested (it is `latest` in the file only because a tag has not been chosen yet).
- OpenStreetMap data is under the ODbL: keep "© OpenStreetMap contributors" visible on maps and route screens.
