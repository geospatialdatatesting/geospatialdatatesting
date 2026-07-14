---
title: "Best Practices for Mocking PostGIS Connections"
description: "Why pure socket mocks break PostGIS tests, and how to replace them with ephemeral containers, deterministic geometry round-trips, and strict connection-pool hygiene for reproducible spatial CI."
slug: best-practices-for-mocking-postgis-connections
type: article
breadcrumb: "Mocking PostGIS Connections"
datePublished: 2025-11-20
dateModified: 2026-06-25
math: true
---
# Best practices for mocking PostGIS connections

Mocking a PostGIS connection is not the same problem as mocking a generic SQL endpoint, and treating it that way is the single most common source of flaky spatial test suites. The moment you `patch` `psycopg2.connect` or swap in an in-memory SQLite double, every spatial function — `ST_Intersects`, `ST_Buffer`, `ST_DWithin`, the entire topology layer — disappears, because those operators live in compiled GEOS, PROJ, and GDAL libraries that the mock never loaded. This page is a focused continuation of [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/): where that page surveys the full taxonomy of spatial doubles, here we go deep on one data class — the database connection itself — and show how to isolate it without throwing away the spatial semantics the test exists to verify. The patterns below target GIS QA engineers, data engineers, and platform teams wiring PostGIS into `pytest`-driven CI.

## Root-cause framing: why "just mock the connection" fails

A connection mock substitutes the transport layer (the socket, the cursor, the result rows) with Python objects you control. That works for a CRUD API because the database is a passive store. PostGIS is not passive — it is a stateful spatial engine, and four distinct couplings break when you sever the real connection.

1. **C-extension function resolution.** `ST_*` functions are dispatched to `libgeos` and `libproj` at query-plan time. A mock returns canned rows but never resolves the function, so either the assertion tests nothing or the query raises `UndefinedFunction`. You cannot mock a `ST_Intersects` result and trust it, because the production answer depends on GEOS's exact predicate evaluation, not your fixture's guess.
2. **GiST index planner behaviour.** Spatial queries are won or lost in the bounding-box pre-filter that the PostgreSQL planner runs against a GiST or SP-GiST index. Mocks bypass the planner entirely, so a query that does a sequential scan in production looks identical to one that uses an index — masking the exact performance regressions a [GIS test pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) wants its integration tier to catch.
3. **WKB/WKT serialization drift.** Geometry crosses the wire as Well-Known Binary. When a mock hands a Shapely object straight back instead of round-tripping it through PostGIS's binary encoder, you lose the precision-reduction and axis-ordering behaviour the real engine applies. Tests then pass on coordinates production would alter.
4. **Session and pool state leakage.** `search_path`, `postgis.gdal_enabled_drivers`, and temporary tables persist on a pooled connection. A mock never resets them, so state bleeds across cases and across `pytest-xdist` workers, producing the classic "passes alone, fails in the suite" signature.

The correct mental model is to mock *around* PostGIS — the network boundary, the test data provisioning, the credentials — while keeping a real, ephemeral spatial engine in the loop wherever a spatial predicate is asserted. This mirrors the guidance on [when to use unit vs integration tests in GIS](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/when-to-use-unit-vs-integration-tests-in-gis/): pure mocks belong only where no spatial operator is exercised.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 412" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Decision flow for mocking a PostGIS test query. A test query reaches the question: does this case assert a spatial predicate? If no, route it to a lightweight psycopg2 or cursor mock that doubles the transport layer only and runs no spatial operator. If yes, route it to an ephemeral testcontainers PostGIS with a pinned image, then keep GEOS and PROJ pinned with a GiST index, round-trip geometry through WKB and assert within tolerance, and reset the connection pool with RESET ALL after every test.">
  <title>Routing a PostGIS test: mock the transport only when no spatial predicate is asserted, otherwise keep a real ephemeral engine in the loop</title>
  <desc>A test query flows into a decision diamond asking whether the case asserts a spatial predicate. The NO branch goes left to a single psycopg2 or cursor mock that stands in for the transport layer only, running no ST_* operator. The YES branch goes right into a four-step stack: an ephemeral testcontainers PostGIS on a pinned image, GEOS and PROJ pinned with a GiST index, a WKB round-trip with tolerance-based assertions, and a per-test pool reset using RESET ALL.</desc>
  <g font-family="sans-serif">
    <!-- Entry -->
    <rect x="320" y="8" width="160" height="42" rx="8" stroke-width="1.5"/>
    <text x="400" y="34" text-anchor="middle" font-size="13.5" font-weight="bold" fill="currentColor">Test query</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="400" y1="50" x2="400" y2="66"/>
      <polygon points="395,61 400,71 405,61" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <!-- Decision diamond -->
    <polygon points="400,72 532,116 400,160 268,116" stroke-width="1.5"/>
    <text x="400" y="111" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Asserts a spatial</text>
    <text x="400" y="128" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">predicate?</text>
    <!-- Branch labels -->
    <text x="205" y="106" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">NO</text>
    <text x="595" y="106" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">YES</text>
    <!-- NO branch routing -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="268" y1="116" x2="150" y2="116"/>
      <line x1="150" y1="116" x2="150" y2="172"/>
      <polygon points="145,167 150,177 155,167" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <!-- Mock box -->
    <rect x="30" y="178" width="240" height="78" rx="8" stroke-width="1.5"/>
    <text x="150" y="206" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">psycopg2 / cursor mock</text>
    <text x="150" y="227" text-anchor="middle" font-size="10.5" fill="currentColor">transport layer only —</text>
    <text x="150" y="243" text-anchor="middle" font-size="10.5" fill="currentColor">no ST_* operator runs</text>
    <!-- YES branch routing -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="532" y1="116" x2="650" y2="116"/>
      <line x1="650" y1="116" x2="650" y2="172"/>
      <polygon points="645,167 650,177 655,167" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <!-- YES stack -->
    <rect x="510" y="178" width="280" height="50" rx="8" stroke-width="1.5"/>
    <text x="650" y="200" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Ephemeral PostGIS</text>
    <text x="650" y="217" text-anchor="middle" font-size="10.5" fill="currentColor">testcontainers · pinned image</text>
    <rect x="510" y="244" width="280" height="46" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="650" y="272" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">GEOS / PROJ pinned · GiST index</text>
    <rect x="510" y="306" width="280" height="46" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="650" y="334" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">WKB round-trip · tolerance assert</text>
    <rect x="510" y="368" width="280" height="40" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="650" y="392" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Per-test pool reset · RESET ALL</text>
    <!-- Stack connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="650" y1="228" x2="650" y2="244"/>
      <polygon points="645,239 650,249 655,239" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="650" y1="290" x2="650" y2="306"/>
      <polygon points="645,301 650,311 655,301" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="650" y1="352" x2="650" y2="368"/>
      <polygon points="645,363 650,373 655,363" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
  </g>
</svg>

## Parameter and configuration reference

The table below lists the knobs that make the difference between a deterministic spatial test database and a leaky one. Versions are pinned because GEOS topology behaviour changes across releases.

| Concern | Setting / API | Recommended value | Why it matters |
|---|---|---|---|
| Image pinning | `postgis/postgis` tag | `16-3.4` (Postgres 16, PostGIS 3.4) | Pins GEOS 3.12 / PROJ 9.x so predicate results are reproducible |
| Container lifecycle | `testcontainers` `PostgresContainer` | session-scoped fixture | One spin-up per suite; `pg_isready` health gate before use |
| Extension preload | `CREATE EXTENSION postgis` | run in init SQL | Without it every `ST_*` call raises `UndefinedFunction` |
| Pool reset | SQLAlchemy `checkout` listener | `RESET ALL; SET search_path = public, postgis;` | Clears session GUCs and temp tables between cases |
| Geometry tolerance | `ST_DWithin` / `equals_exact` | `1e-7` deg or `1e-3` m | Absorbs GEOS rounding; never use `=` on floats |
| Outbound safety | `postgis.enable_outdb_rasters` | `off` | Stops a test container reaching external raster paths |

For coordinate comparisons, do not test geometric equality with `==`. Compare within a tolerance $\tau$ defined per CRS unit, so that two coordinates are equal when

$$\lVert p - q \rVert_2 = \sqrt{(x_p - x_q)^2 + (y_p - y_q)^2} \le \tau$$

where $\tau \approx 10^{-7}$ for degrees (roughly 1.1 cm at the equator) and $\tau \approx 10^{-3}$ for projected metres. Pick $\tau$ once, centrally, the same way you would configure [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) for any geometric assertion.

## Step-by-step implementation

### 1. Stand up an ephemeral PostGIS with `testcontainers` (testcontainers 4.x)

Replace the socket mock with a real, throwaway engine. A session-scoped fixture keeps spin-up cost off the per-test path.

```python
import pytest
from sqlalchemy import create_engine, text
from testcontainers.postgres import PostgresContainer


@pytest.fixture(scope="session")
def postgis_engine():
    # Pin Postgres + PostGIS so GEOS/PROJ versions stay reproducible.
    with PostgresContainer("postgis/postgis:16-3.4") as pg:
        engine = create_engine(pg.get_connection_url(), future=True)
        with engine.begin() as conn:
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis;"))
            conn.execute(text("SET postgis.enable_outdb_rasters = false;"))
        yield engine
        engine.dispose()
```

### 2. Provision deterministic fixtures, not scraped data (SQLAlchemy 2.0)

Load a fixed, version-controlled geometry set so every run sees identical input. Use SRID-tagged WKT inserts and a real GiST index so the planner behaves as it will in production.

```python
import pytest
from sqlalchemy import text


@pytest.fixture
def parcels(postgis_engine):
    with postgis_engine.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS parcels;"))
        conn.execute(text(
            "CREATE TABLE parcels (id int primary key, geom geometry(Polygon, 4326));"
        ))
        conn.execute(text(
            "INSERT INTO parcels (id, geom) VALUES "
            "(1, ST_GeomFromText('POLYGON((0 0,0 1,1 1,1 0,0 0))', 4326)),"
            "(2, ST_GeomFromText('POLYGON((2 2,2 3,3 3,3 2,2 2))', 4326));"
        ))
        conn.execute(text("CREATE INDEX parcels_gix ON parcels USING GIST (geom);"))
        conn.execute(text("ANALYZE parcels;"))  # force a real plan, not a default estimate
    return postgis_engine
```

### 3. Enforce per-test pool hygiene (SQLAlchemy 2.0 event API)

Register a `checkout` listener once so every connection handed out by the pool is reset. This is the cheapest defence against `pytest-xdist` cross-worker contamination.

```python
from sqlalchemy import event, text


def attach_pool_reset(engine):
    @event.listens_for(engine, "checkout")
    def _reset(dbapi_conn, conn_record, conn_proxy):
        cur = dbapi_conn.cursor()
        cur.execute("RESET ALL; SET search_path = public, postgis;")
        cur.close()
```

### 4. Round-trip geometry through PostGIS, then assert with tolerance (Shapely 2.x)

The point of keeping a real engine is that WKB encoding happens for real. Read it back through Shapely and compare within $\tau$ rather than exactly.

```python
from shapely import from_wkb, equals_exact
from shapely.geometry import Point
from sqlalchemy import text

TOL_DEG = 1e-7


def test_point_roundtrip_is_stable(parcels):
    p = Point(0.1234567, 0.7654321)
    with parcels.connect() as conn:
        wkb = conn.execute(
            text("SELECT ST_AsBinary(ST_GeomFromText(:wkt, 4326))"),
            {"wkt": p.wkt},
        ).scalar()
    back = from_wkb(wkb)
    # tolerance-based equality, never == on coordinates
    assert equals_exact(p, back, tolerance=TOL_DEG)
```

## Verification pattern

To confirm the real engine — not a mock — is answering, assert that the spatial predicate and the index are both genuinely in play. This is the one-liner an engineer can run to prove the setup is honest:

```python
from sqlalchemy import text


def test_spatial_join_uses_real_predicate(parcels):
    with parcels.connect() as conn:
        hit = conn.execute(text(
            "SELECT count(*) FROM parcels "
            "WHERE ST_DWithin(geom, ST_SetSRID(ST_MakePoint(0.5, 0.5), 4326), 0.0)"
        )).scalar()
        plan = conn.execute(text(
            "EXPLAIN SELECT * FROM parcels "
            "WHERE geom && ST_SetSRID(ST_MakePoint(0.5, 0.5), 4326)"
        )).scalars().all()
    assert hit == 1                                  # GEOS evaluated the predicate
    assert any("Index Scan" in row for row in plan)  # GiST index was actually used
```

If `hit` is wrong or the plan shows a `Seq Scan`, the engine — not your assertion — has changed, which is exactly the regression a mock would have hidden. Pair this with the structuring guidance in [how to structure pytest-geo for large shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/) when the fixture set grows beyond a handful of rows.

## Failure modes and edge cases

1. **Anti-meridian polygons.** A geometry spanning ±180° longitude can serialize to WKB that GEOS interprets as a near-global polygon. Test the wrap explicitly and assert area stays bounded; a mock would never surface the encoding flip.
2. **Empty and `NULL` geometries.** `ST_GeomFromText('POLYGON EMPTY')` round-trips to a valid-but-empty geometry, while a `NULL` column is different again. Assert both paths — `ST_IsEmpty` true vs. `geom IS NULL` — because Shapely's `is_empty` and SQL `NULL` are not interchangeable.
3. **Mixed Z/M coordinates.** Inserting 3D geometry into a `geometry(Polygon, 4326)` (2D) column silently drops Z in some PostGIS builds. Pin the column type with the dimension you intend and assert `ST_NDims`.
4. **CRS unit mismatch in tolerance.** A $\tau$ of `1e-7` is centimetres in degrees but nanometres in metres. Using the wrong unit makes assertions either uselessly loose or impossibly strict — keep CRS-aware thresholds, the way [automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/) treats CRS as a first-class contract.
5. **Pool state survives a rolled-back transaction.** `ROLLBACK` undoes data but not session GUCs or `SET LOCAL`-free `search_path` changes; without the step 3 reset listener, one test's `SET search_path` poisons the next. Treat session state and transactional state as separate concerns under the [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) scoping rules.

## Conclusion

Mock the network and the credentials around PostGIS, but never mock the spatial engine itself: keep a pinned, ephemeral container in the loop, provision deterministic SRID-tagged fixtures, reset the pool on every checkout, and assert geometry with an explicit per-CRS tolerance. That combination removes flakiness without sacrificing the GEOS, planner, and WKB behaviour your tests are meant to guard. For the wider catalogue of spatial doubles and where connection mocking fits among them, return to [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/).

## Related

- [When to Use Unit vs Integration Tests in GIS](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/when-to-use-unit-vs-integration-tests-in-gis/)
- [How to Structure pytest-geo for Large Shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/)
- [Setting Up Spatial Tolerance Thresholds in Assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/)
- Parent guide: [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/)
