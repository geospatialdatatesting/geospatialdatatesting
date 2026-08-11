---
title: "When to Use Unit vs Integration Tests in GIS"
description: "A decision boundary for classifying spatial tests: pure-geometry unit checks that run in milliseconds versus stateful integration checks against PostGIS and file I/O. Includes the classification heuristic, runnable pytest examples, marker-based CI gating, and the security isolation rules that keep real location data out of the unit tier."
slug: when-to-use-unit-vs-integration-tests-in-gis
type: article
breadcrumb: "Unit vs Integration Tests in GIS"
datePublished: 2025-09-18
dateModified: 2026-06-25
mermaid: false
math: true
---

# When to Use Unit vs Integration Tests in GIS

Choosing whether a given spatial check belongs in the unit tier or the integration tier is a concrete classification problem, not a style preference: it decides whether the test runs in milliseconds against an in-memory `shapely` geometry or in seconds against a live PostGIS connection. Getting the boundary wrong is what produces flaky assertions, environment-dependent failures that slip past CI gates, and silent topology degradation. This page gives the decision rule, the `pytest` markers that enforce it, and — because GIS test fixtures frequently carry real coordinates — the isolation controls defined by the parent guide on [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/). It is one concrete decision inside the broader discipline of [geospatial QA fundamentals and architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/).

## Root-Cause Framing: Why the Boundary Blurs in GIS

In most domains the unit/integration split is obvious. Spatial code blurs it because the same call can be pure computation or a hidden I/O operation depending on library internals:

1. **`pyproj` network fallbacks.** A CRS transformation looks like pure math, but `pyproj.Transformer.from_crs` may reach out to a grid-shift CDN to fetch a datum pipeline when the local PROJ data directory is incomplete. A test you wrote as a unit test then silently performs an HTTP call, becoming non-deterministic and slow — and, in a locked-down runner, failing entirely.
2. **GEOS is a shared C library.** Predicates such as `intersects`, `contains`, and `touches` are deterministic per GEOS version, but a `libgeos` upgrade in the runner image changes boundary-touching DE-9IM results at the bit level. The logic is pure; the environment is not, so a "unit" assertion couples to container provisioning unless versions are pinned.
3. **Geometry that only exists in the database.** Operations like `ST_DWithin`, GiST index selection, and `ST_Subdivide` have no in-memory equivalent — their behaviour is a property of the PostGIS server and its planner. A test that asserts on them is inherently an integration test even if it looks like a one-line query.
4. **Floating-point representation.** IEEE 754 means coordinates rarely round-trip exactly, so `geom1 == geom2` fails unpredictably. The fix (tolerance-based assertions) is pure unit logic, but engineers often "fix" the flake by snapshotting database output instead, dragging a pure check into the integration tier for the wrong reason.

The decision rule below cuts through all four: classify by **what the test depends on at run time**, not by what the code superficially resembles.

## The Classification Boundary

A test is a unit test if and only if it depends on nothing outside the process: no socket, no file descriptor, no database handle. Everything else is an integration test. Aligning this split with the [GIS test pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) keeps the fast deterministic checks at the base and the stateful ones above it.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 330" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Decision flowchart for classifying a spatial test. First question: does the test need a database, file I/O, or the network? If yes, it is an integration test against PostGIS, files, or OGC services. If no, a second question asks whether it is pure geometry, CRS, or attribute logic only. If yes, it is a unit test that runs in-memory in milliseconds. If no, it falls back to an integration test.">
  <rect class="svg-bg" x="0" y="0" width="720" height="330" fill="var(--bg)"/>
  <title>Classifying a spatial test as unit or integration by its run-time dependencies</title>
  <desc>A two-question decision tree. The first decision node asks whether the test needs a database, file I/O, or the network; a "yes" branch leads right to an Integration test outcome. A "no" branch leads down to a second decision node asking whether the work is pure geometry, CRS, or attribute logic only; a "yes" branch leads right to a Unit test outcome that runs in-memory in milliseconds, while a "no" branch routes around to the same Integration test outcome.</desc>
  <g font-family="sans-serif">
    <!-- Decision node 1 -->
    <rect x="40" y="24" width="300" height="64" rx="10" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="190" y="51" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Needs a DB, file I/O,</text>
    <text x="190" y="69" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">or the network?</text>
    <!-- Decision node 2 -->
    <rect x="40" y="168" width="300" height="64" rx="10" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="190" y="195" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Pure geometry, CRS, or</text>
    <text x="190" y="213" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">attribute logic only?</text>
    <!-- Integration outcome -->
    <rect x="420" y="24" width="260" height="64" rx="8" stroke-width="1.5"/>
    <text x="550" y="50" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Integration test</text>
    <text x="550" y="69" text-anchor="middle" font-size="9.5" fill="currentColor">PostGIS · files · OGC services</text>
    <!-- Unit outcome -->
    <rect x="420" y="168" width="260" height="64" rx="8" stroke-width="1.5"/>
    <text x="550" y="194" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Unit test</text>
    <text x="550" y="213" text-anchor="middle" font-size="9.5" fill="currentColor">in-memory · milliseconds</text>
    <!-- Edges -->
    <g stroke-width="1.5">
      <!-- Q1 yes -> Integration -->
      <line x1="340" y1="56" x2="420" y2="56"/>
      <polygon points="420,56 411,51 411,61" fill="currentColor" stroke="none"/>
      <!-- Q1 no -> Q2 -->
      <line x1="190" y1="88" x2="190" y2="168"/>
      <polygon points="190,168 185,159 195,159" fill="currentColor" stroke="none"/>
      <!-- Q2 yes -> Unit -->
      <line x1="340" y1="200" x2="420" y2="200"/>
      <polygon points="420,200 411,195 411,205" fill="currentColor" stroke="none"/>
      <!-- Q2 no -> Integration (routed around the right) -->
      <polyline points="190,232 190,300 700,300 700,56 680,56"/>
      <polygon points="680,56 689,51 689,61" fill="currentColor" stroke="none"/>
    </g>
    <!-- Edge labels -->
    <g font-size="11" fill="currentColor">
      <text x="380" y="48" text-anchor="middle" font-weight="bold">yes</text>
      <text x="204" y="132" text-anchor="start" font-weight="bold">no</text>
      <text x="380" y="192" text-anchor="middle" font-weight="bold">yes</text>
      <text x="204" y="276" text-anchor="start" font-weight="bold">no</text>
    </g>
  </g>
</svg>

- **Unit tier** — coordinate math, geometry predicates (`intersects`, `contains`, `touches`), CRS projection of in-memory geometries, attribute validation, topology rules. Zero external services; runs in milliseconds.
- **Integration tier** — reading/writing GeoParquet, GeoJSON or Shapefiles, executing PostGIS queries, validating spatial indexes, orchestrating ETL, and consuming OGC services (WFS/WMS). Validates that isolated components interact correctly under realistic data.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 300" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A single-question decision test for classifying a spatial test. Ask whether the assertion's outcome can change without the test file changing. If no, it is a unit test: pure geometry predicates, tolerance arithmetic and winding-order logic, which need only Shapely and pyproj. If yes, name the external thing that can change it — a driver or file format, a database engine and its index, a service response, or a PROJ data package — and it is an integration test that must run against the real component.">
  <rect class="svg-bg" x="0" y="0" width="800" height="300" fill="var(--bg)"/>
  <title>One question that classifies a spatial test</title>
  <desc>A decision diagram. The root question asks whether the outcome of the assertion can change without the test file changing. The no branch leads to the unit tier, listing pure predicate logic, tolerance arithmetic and winding-order rules, with Shapely and pyproj as the only dependencies and a runtime in milliseconds. The yes branch leads to four named external causes, each of which forces the integration tier: a driver or file format, a database engine together with its index, a network service response, and the PROJ data package. A footer notes that if you cannot name the external cause, the test is a unit test being run expensively.</desc>
  <g font-family="sans-serif">
    <rect x="216" y="10" width="368" height="52" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="400" y="33" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Can this assertion&#8217;s outcome change</text>
    <text x="400" y="51" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">without the test file changing?</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M216 36 L 130 36 L 130 92" fill="none"/>
      <polygon points="125,86 135,86 130,96" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M584 36 L 670 36 L 670 92" fill="none"/>
      <polygon points="665,86 675,86 670,96" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="152" y="60" font-size="11" font-weight="bold" fill="currentColor">no</text>
    <text x="648" y="60" text-anchor="end" font-size="11" font-weight="bold" fill="currentColor">yes</text>
    <rect x="18" y="96" width="224" height="86" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="130" y="120" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Unit tier</text>
    <text x="130" y="139" text-anchor="middle" font-size="10" fill="currentColor">predicate logic · tolerance maths</text>
    <text x="130" y="155" text-anchor="middle" font-size="10" fill="currentColor">winding order · buffer geometry</text>
    <text x="130" y="172" text-anchor="middle" font-size="10" fill="currentColor">Shapely + pyproj only · milliseconds</text>
    <rect x="422" y="96" width="360" height="150" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="602" y="120" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Integration tier — name the cause</text>
    <rect x="438" y="132" width="160" height="44" rx="6" stroke-width="1.2"/>
    <text x="518" y="150" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">Driver / format</text>
    <text x="518" y="166" text-anchor="middle" font-size="9" fill="currentColor">field truncation · dim drop</text>
    <rect x="608" y="132" width="160" height="44" rx="6" stroke-width="1.2"/>
    <text x="688" y="150" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">Engine + index</text>
    <text x="688" y="166" text-anchor="middle" font-size="9" fill="currentColor">relate result · row order</text>
    <rect x="438" y="186" width="160" height="44" rx="6" stroke-width="1.2"/>
    <text x="518" y="204" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">Service response</text>
    <text x="518" y="220" text-anchor="middle" font-size="9" fill="currentColor">tile bytes · extent header</text>
    <rect x="608" y="186" width="160" height="44" rx="6" stroke-width="1.2"/>
    <text x="688" y="204" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">PROJ data package</text>
    <text x="688" y="220" text-anchor="middle" font-size="9" fill="currentColor">grid files · operation rank</text>
    <line x1="18" y1="266" x2="782" y2="266" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="18" y="286" font-size="10.5" fill="currentColor">If you cannot name the external cause, it is a unit test being run expensively — move it down and delete the fixture that made it slow.</text>
  </g>
</svg>

## Classification Reference

Map each trigger condition to a tier, a CI stage, and an execution target. This is the heuristic teams encode directly into marker selection.

| Trigger condition | Tier | CI stage | Execution target |
|---|---|---|---|
| Coordinate math, CRS transform of in-memory geometry, topology rule | Unit | Pre-commit / PR | Local / ephemeral runner |
| File I/O (GeoParquet, Shapefile), spatial index validation | Integration | Nightly / merge | Dedicated test DB / MinIO |
| Network-bound OGC service, raster reprojection | Integration | Scheduled / canary | Isolated VPC / staging |
| Credential validation, PII masking of fixtures | Unit + Integration | Pre-merge | Secret scanner + test env |

Unit-tier geometric assertions are never exact-equality checks. Because `buffer()` returns a polygonal approximation of a circle and projection introduces rounding, compare against an analytic value within a relative tolerance $\tau$:

$$
\left| \frac{A_{\text{actual}} - A_{\text{expected}}}{A_{\text{expected}}} \right| \le \tau, \qquad \tau \approx 10^{-2}\ \text{to}\ 10^{-6}
$$

with the looser bound for buffered approximations and the tighter bound for exact geometry algebra. Choosing $\tau$ deliberately is the same discipline covered in [setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/).

## Step-by-Step Implementation

### Step 1 — Write pure unit tests for spatial logic (`pytest` 7+, `shapely` 2.x, `pyproj` 3.6+)

Unit tests operate on in-memory geometries, instantiate no readers or connections, and assert with explicit tolerance. For the semantics of the predicates and buffer operations below, the authoritative reference is the [Shapely documentation](https://shapely.readthedocs.io/en/stable/).

```python
# tests/unit/test_geometry_ops.py
import numpy as np
import pytest
from shapely.geometry import Point
from shapely.ops import transform
import pyproj


def calculate_buffer_area(geom: Point, distance: float) -> float:
    """Pure unit function: area of a buffered point."""
    return geom.buffer(distance).area


def project_geometry(geom, src_crs: str, dst_crs: str):
    """Pure unit function: project a geometry between CRSs."""
    transformer = pyproj.Transformer.from_crs(src_crs, dst_crs, always_xy=True)
    return transform(transformer.transform, geom)


@pytest.mark.unit
@pytest.mark.parametrize(
    "coords,distance,expected_area",
    [
        ((0.0, 0.0), 10.0, np.pi * 100.0),
        ((-122.4194, 37.7749), 5.0, np.pi * 25.0),
    ],
)
def test_buffer_area_tolerance(coords, distance, expected_area):
    actual = calculate_buffer_area(Point(coords), distance)
    # buffer() approximates a circle, so compare to pi*r^2 at ~1% relative tolerance
    assert np.isclose(actual, expected_area, rtol=1e-2, atol=1e-6)


@pytest.mark.unit
def test_crs_projection_determinism():
    projected = project_geometry(Point(-118.2437, 34.0522), "EPSG:4326", "EPSG:3857")
    # Assert bounds, not exact floats, to absorb precision drift across PROJ versions
    assert -13160000 < projected.x < -13150000
    assert 4000000 < projected.y < 4050000
```

Three rules keep this tier clean: never instantiate a file reader or DB connection; use `np.isclose()` or `shapely.equals_exact()` with an explicit tolerance; and stub `pyproj` so a missing grid does not trigger the network fallback described above. Synthetic in-memory geometry like this is exactly the territory of [mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/).

### Step 2 — Write integration tests for stateful data flow (`pytest` 7+, `SQLAlchemy` 2.x, `geopandas` 0.14+)

Integration tests provision an isolated schema, write through GeoPandas, and assert on server-side behaviour that has no in-memory analogue. For query planning and index validation, see the [PostGIS documentation](https://postgis.net/docs/). Scope the spatial surface deliberately so the suite is not throttled by heavy I/O — the remit of [scoping rules for map data validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/).

```python
# tests/integration/test_postgis_pipeline.py
import geopandas as gpd
import pytest
from shapely.geometry import Point
from sqlalchemy import create_engine, text


@pytest.fixture(scope="module")
def db_engine():
    # Dedicated test database — never staging or prod
    return create_engine("postgresql+psycopg2://test_user:test_pass@localhost:5432/gis_test")


@pytest.fixture(autouse=True)
def clean_test_schema(db_engine):
    with db_engine.begin() as conn:
        conn.execute(text("DROP SCHEMA IF EXISTS test_qa CASCADE;"))
        conn.execute(text("CREATE SCHEMA test_qa;"))
    yield
    with db_engine.begin() as conn:
        conn.execute(text("DROP SCHEMA IF EXISTS test_qa CASCADE;"))


@pytest.mark.integration
def test_spatial_join_and_index_creation(db_engine):
    """ETL flow: insert -> index -> spatial join -> result."""
    gdf = gpd.GeoDataFrame(
        {"id": [1, 2], "value": ["A", "B"]},
        geometry=[Point(0, 0), Point(1, 1)],
        crs="EPSG:4326",
    )
    gdf.to_postgis("test_points", db_engine, schema="test_qa", if_exists="replace", index=False)

    with db_engine.begin() as conn:
        conn.execute(text(
            "CREATE INDEX idx_test_points_geom ON test_qa.test_points USING GIST (geometry);"
        ))

    # ST_DWithin on geography measures metres. (0,0) and (1,1) are ~157 km apart,
    # so a 200 km threshold finds both neighbours.
    query = """
        SELECT a.id, b.id AS neighbor_id
        FROM test_qa.test_points a
        JOIN test_qa.test_points b
          ON ST_DWithin(a.geometry::geography, b.geometry::geography, 200000)
        WHERE a.id != b.id;
    """
    with db_engine.connect() as conn:
        result = conn.execute(text(query)).fetchall()
    assert len(result) == 2
```

Use `scope="module"` for the engine to avoid pool exhaustion, wrap data in schema teardowns or transactional rollbacks, and assert on `EXPLAIN ANALYZE` output when you need to prove the GiST index is actually used rather than scanned past. Connection-level patterns are detailed in [best practices for mocking PostGIS connections](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/best-practices-for-mocking-postgis-connections/).

### Step 3 — Enforce the boundary with markers in CI

Markers turn the classification rule into a gate. The unit selection runs on every push; the integration selection runs only after it passes.

```ini
# pytest.ini
[pytest]
markers =
    unit: Pure spatial logic, no I/O
    integration: Requires DB, file system, or network
    slow: Takes >5s, run in the nightly pipeline
addopts = -m "unit" --strict-markers -q
```

`--strict-markers` makes an unregistered marker a hard error, so a test cannot silently escape classification. Run `pytest -m unit` on every push and fail fast if it exceeds ~30s; run `pytest -m integration` behind a Docker Compose PostGIS service once the unit gate is green; and cache the `pyproj` data directory in the runner so CRS resolution never reaches the network mid-suite.

### Step 4 — Keep real location data out of the unit tier

Because spatial fixtures can encode real coordinates, the boundary is also a security boundary. Inject database URIs via CI secrets (`$POSTGIS_TEST_URI`), never `conftest.py`; round fixture coordinates so they cannot be reverse-geocoded to a real address; block outbound WMS/WFS in unit tests with `responses` or `pytest-httpserver` to prevent accidental metering or data egress; and run integration tests in ephemeral containers whose network policy only reaches approved spatial registries.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How pytest markers route the two tiers through CI. A push runs the unit marker selection with no services and a hard timeout, completing in seconds and giving inline feedback. Opening or updating a pull request additionally runs the integration marker selection with a PostGIS service container and real fixture files, completing in minutes and gating the merge. Unmarked tests are rejected by a collection-time hook so no test can silently escape classification.">
  <rect class="svg-bg" x="0" y="0" width="820" height="262" fill="var(--bg)"/>
  <title>Marker-driven routing of the unit and integration tiers</title>
  <desc>Two CI lanes. The push lane selects tests marked unit, runs with no service containers under a hard per-test timeout, finishes in seconds and reports inline in the editor. The pull-request lane runs the same unit selection and then the integration selection, which starts a pinned PostGIS service container and mounts real fixture files, finishes in minutes and controls the merge decision. A third element shows a collection-time hook that fails the run when a test carries neither marker, so nothing escapes classification by omission.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">ON PUSH</text>
    <rect x="8" y="30" width="128" height="50" rx="25" stroke-width="1.4"/>
    <text x="72" y="60" text-anchor="middle" font-size="12" fill="currentColor">git push</text>
    <rect x="176" y="30" width="238" height="50" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="295" y="51" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">pytest -m unit</text>
    <text x="295" y="68" text-anchor="middle" font-size="9.5" fill="currentColor">no services · hard timeout</text>
    <rect x="454" y="30" width="200" height="50" rx="8" stroke-width="1.4"/>
    <text x="554" y="51" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">seconds</text>
    <text x="554" y="68" text-anchor="middle" font-size="9.5" fill="currentColor">inline feedback in the editor</text>
    <text x="8" y="118" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">ON PULL REQUEST</text>
    <rect x="8" y="128" width="128" height="50" rx="25" stroke-width="1.4"/>
    <text x="72" y="158" text-anchor="middle" font-size="12" fill="currentColor">open / sync</text>
    <rect x="176" y="128" width="238" height="50" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="295" y="149" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">pytest -m &#34;unit or integration&#34;</text>
    <text x="295" y="166" text-anchor="middle" font-size="9.5" fill="currentColor">PostGIS service · real fixture files</text>
    <rect x="454" y="128" width="200" height="50" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="554" y="149" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">minutes → merge gate</text>
    <text x="554" y="166" text-anchor="middle" font-size="9.5" fill="currentColor">required status check</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="136" y1="55" x2="170" y2="55"/><polygon points="165,50 175,55 165,60" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="414" y1="55" x2="448" y2="55"/><polygon points="443,50 453,55 443,60" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="136" y1="153" x2="170" y2="153"/><polygon points="165,148 175,153 165,158" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="414" y1="153" x2="448" y2="153"/><polygon points="443,148 453,153 443,158" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <rect x="672" y="30" width="140" height="148" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="742" y="76" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Collection hook</text>
    <text x="742" y="96" text-anchor="middle" font-size="9.5" fill="currentColor">an unmarked test</text>
    <text x="742" y="112" text-anchor="middle" font-size="9.5" fill="currentColor">fails the run</text>
    <text x="742" y="134" text-anchor="middle" font-size="9.5" fill="currentColor">classification cannot</text>
    <text x="742" y="150" text-anchor="middle" font-size="9.5" fill="currentColor">be skipped by omission</text>
    <line x1="8" y1="206" x2="812" y2="206" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="226" font-size="10.5" fill="currentColor">The markers are the contract. Without the collection hook, every test a hurried engineer forgets to mark quietly lands in whichever lane happens to select it,</text>
    <text x="8" y="244" font-size="10.5" fill="currentColor">and the tier boundary erodes one merge at a time.</text>
  </g>
</svg>

## Verification Pattern

Confirm the split holds by proving the unit tier touches nothing external. Run it with sockets disabled — if any "unit" test reaches the network, the run fails loudly:

```bash
pip install pytest-socket
pytest -m unit --disable-socket -q
```

A green run is positive evidence the unit tier is pure; a failure points straight at a hidden `pyproj` fetch or an accidental DB handle that should be reclassified as integration.

## Failure Modes and Edge Cases

1. **Anti-meridian geometries.** A LineString crossing ±180° longitude is valid in `EPSG:4326`, but a unit assertion on its planar bounds reports a near-global extent. Assert with geographic awareness (or split at the meridian) rather than treating the coordinates as a flat plane.
2. **Polar CRS axis order.** Projected polar systems such as `EPSG:3413` and authority-ordered geographic CRSs can swap axes. A projection unit test that hard-codes `(x, y)` passes while every transformed point is wrong — always set `always_xy=True` and assert axis direction explicitly.
3. **Empty geometry.** `Polygon().area` is `0.0` and `Point().buffer(1)` is empty; an `is_empty` geometry slipping into a tolerance comparison yields a misleading pass. Guard for emptiness before asserting numeric equivalence.
4. **Mixed Z/M coordinates.** A `PointZ` buffered in a 2D unit test silently drops the Z dimension, so an assertion that "passes" hides a lost coordinate. Assert `has_z` where the contract requires three dimensions.
5. **GEOS version drift across the boundary.** A boundary-touching `intersects` result can differ between `libgeos` builds. Pin the GEOS/PROJ versions in the runner image so a unit assertion stays deterministic instead of failing only on a rebuilt container.

## Conclusion

Classify spatial tests by their run-time dependencies, not their surface syntax: pure in-memory geometry, CRS, and attribute logic belongs in a fast unit tier with explicit tolerance, while anything touching PostGIS, files, or the network belongs in an isolated integration tier. Enforce the split with `pytest` markers and prove it with `--disable-socket`, then return to the parent [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) to decide how strictly each tier must isolate sensitive location data.

## Related

- [Automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/)
- [How to structure pytest-geo for large shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/)
- [Best practices for mocking PostGIS connections](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/best-practices-for-mocking-postgis-connections/)
- Parent: [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/)
