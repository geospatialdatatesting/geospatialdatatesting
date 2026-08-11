---
title: "Understanding the GIS Test Pyramid"
description: "A layered validation strategy for geospatial pipelines — fast unit checks on geometry primitives at the base, ETL and projection integration in the middle, and system, performance and rendering checks at the apex, with tolerance policy and CI wiring."
slug: understanding-the-gis-test-pyramid
type: guide
breadcrumb: "GIS Test Pyramid"
datePublished: 2025-11-14
dateModified: 2026-06-25
mermaid: false
math: true
---
# Understanding the GIS Test Pyramid

Geospatial data pipelines demand deterministic validation at every stage of transformation, ingestion, and rendering. The **GIS test pyramid** is the strategy that shifts a team away from ad-hoc visual inspection toward a layered, automated hierarchy that prioritizes execution speed, memory efficiency, and strict tolerance enforcement. It sits directly under [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) and governs how the [spatial assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) you write, the [synthetic fixtures](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) you mock, and the CI/CD jobs you schedule are stacked so that the cheapest checks run first and the most expensive run last. The shape of the pyramid is not decorative: it encodes a cost gradient. A failing coordinate-bounds assertion at the base costs milliseconds; the same defect caught at the rendering apex costs a full pipeline run, a tile rebuild, and a human reviewer.

<svg class="pyr-svg" viewBox="0 0 820 410" role="img" aria-labelledby="pyr-title pyr-desc" preserveAspectRatio="xMidYMid meet">
  <rect class="svg-bg" x="0" y="0" width="820" height="410" fill="var(--bg)"/>
  <title id="pyr-title">The GIS test pyramid</title>
  <desc id="pyr-desc">A three-band pyramid. The wide base is unit and component validation (geometry, schema and CRS tags) where tests are most numerous and fastest. The middle band is integration and ETL pipelines (reprojection, joins and topology). The narrow apex is system, performance and rendering checks (tiles, end-to-end and pixel diffs). A left arrow pointing up shows that the cost to fix a defect rises toward the apex; a right arrow pointing down shows that test count and execution speed rise toward the base.</desc>
  <style>
    .pyr-svg text{font-family:inherit;fill:currentColor}
    .pyr-svg .lbl{font-size:15px;font-weight:700}
    .pyr-svg .sub{font-size:10.5px;opacity:.66}
    .pyr-svg .ax{font-size:11px;font-weight:600;letter-spacing:.02em}
    .pyr-svg .band{stroke:currentColor;stroke-opacity:.45;stroke-width:1.5}
    .pyr-svg .axln{fill:none;stroke:currentColor;stroke-opacity:.6;stroke-width:1.6}
  </style>
  <defs>
    <marker id="pyr-up" viewBox="0 0 10 10" refX="5" refY="2" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M5,0 L10,9 L0,9 Z" fill="currentColor"/>
    </marker>
    <marker id="pyr-dn" viewBox="0 0 10 10" refX="5" refY="8" markerWidth="7" markerHeight="7" orient="auto">
      <path d="M5,10 L10,1 L0,1 Z" fill="currentColor"/>
    </marker>
  </defs>
  <!-- Apex -->
  <polygon class="band" points="410,34 510,140 310,140" fill="currentColor" fill-opacity=".17" style="stroke:var(--brand, currentColor);stroke-opacity:.85"/>
  <text class="lbl" x="410" y="108" text-anchor="middle">Apex</text>
  <text class="sub" x="410" y="126" text-anchor="middle">system · render · perf</text>
  <!-- Middle -->
  <polygon class="band" points="310,140 510,140 610,250 210,250" fill="currentColor" fill-opacity=".11"/>
  <text class="lbl" x="410" y="190" text-anchor="middle">Integration &amp; ETL</text>
  <text class="sub" x="410" y="209" text-anchor="middle">reprojection · joins · topology</text>
  <!-- Base -->
  <polygon class="band" points="210,250 610,250 710,360 110,360" fill="currentColor" fill-opacity=".05"/>
  <text class="lbl" x="410" y="300" text-anchor="middle">Unit &amp; component</text>
  <text class="sub" x="410" y="319" text-anchor="middle">geometry · schema · CRS tags</text>
  <!-- Left axis: cost to fix rises toward apex -->
  <line class="axln" x1="62" y1="358" x2="62" y2="46" marker-end="url(#pyr-up)"/>
  <text class="ax" x="44" y="202" text-anchor="middle" transform="rotate(-90 44 202)">cost to fix a defect rises</text>
  <!-- Right axis: count & speed rise toward base -->
  <line class="axln" x1="758" y1="46" x2="758" y2="358" marker-end="url(#pyr-dn)"/>
  <text class="ax" x="778" y="202" text-anchor="middle" transform="rotate(90 778 202)">test count &amp; execution speed rise</text>
</svg>

## Test Layers, Tolerance Strategy, and CRS Units

The three layers differ not only in what they touch but in how tolerance is expressed and which coordinate reference system (CRS) units the threshold is measured in. A base-layer assertion on a geographic CRS (`EPSG:4326`) measures drift in degrees; the same assertion after reprojection to a metric CRS (`EPSG:3857` or a local UTM zone) measures it in metres. Mixing the two silently is the single most common source of false passes. The table below is the contract every test in this hierarchy should be written against.

| Layer | What it validates | Tolerance strategy | Typical threshold | CRS units |
|-------|-------------------|--------------------|-------------------|-----------|
| Base — unit | Geometry primitives, schema, CRS tags | Absolute epsilon on coordinates | `1e-9`–`1e-6` deg, or `1e-3` m | Degrees or metres |
| Base — unit | Area / length of single features | Relative error bound | `≤ 1e-6` of magnitude | CRS-native |
| Middle — integration | Reprojection, ETL joins, ingestion | Propagated tolerance + grid-shift | `≤ 0.01` m horizontal | Metres |
| Middle — integration | Topology preservation across ops | DE-9IM predicate equality | exact / snapped to grid | CRS-native |
| Apex — system | Tile output, rendering, performance | Perceptual / pixel diff | `≤ 0.5%` changed pixels | Pixels |
| Apex — system | End-to-end coordinate fidelity | Hausdorff distance bound | `≤ 0.05` m | Metres |

For geometric assertions the base layer should prefer a *relative* error bound rather than a raw absolute one, because a fixed epsilon that is safe for a building footprint is meaningless for a continent-scale polygon. Expressed formally, an area assertion passes when

$$\frac{\lvert A_{\text{actual}} - A_{\text{expected}} \rvert}{\max(A_{\text{expected}},\ \varepsilon)} \le \tau_{\text{rel}}$$

and an end-to-end geometry comparison at the apex passes when the directed Hausdorff distance stays inside a metric bound:

$$d_H(G_1, G_2) = \max_{a \in G_1} \min_{b \in G_2} \lVert a - b \rVert \le \tau_{\text{abs}}$$

Pinning $\tau_{\text{rel}}$ and $\tau_{\text{abs}}$ in a shared config — never as literals scattered through test files — is what makes the pyramid reproducible across runners. For the full treatment of how to derive these numbers per dataset, see [setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/).

## Base Layer: Unit and Component Validation

The foundation of any spatial QA strategy relies on rapid, deterministic checks executed against isolated geometry primitives and schema definitions. At this tier, tests validate CRS consistency, coordinate bounds, and attribute type enforcement without invoking heavy I/O or an external spatial database. The defining predicate of a base-layer check is that it touches one geometry (or a tiny collection) and never crosses a process boundary:

```python
assert geom.is_valid and geom.geom_type == "Polygon"
assert -180.0 <= geom.bounds[0] <= 180.0  # minx within lon range
```

Engineers should implement strict tolerance configuration early, defining acceptable floating-point drift for vertex coordinates and enforcing explicit precision limits during serialization. Memory-safe execution is non-negotiable here: Python-based validation suites should lean on lazy evaluation and generator patterns so that a million-feature collection is never fully resident in RAM. When testing topology rules, assertions must be parameterized with explicit epsilon thresholds rather than relying on default equality. The taxonomy of which predicate to reach for — `contains`, `intersects`, `equals_exact` — is catalogued in [spatial assertion types explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/).

To keep this layer fast, external dependencies like PostGIS or GeoServer are abstracted away. Synthetic feature collections, in-memory `GeoDataFrame`s, and stubbed WKT/WKB payloads replace production datasets during unit execution, which keeps suites reproducible across ephemeral CI runners. Patterns for generating lightweight, topology-valid fixtures are documented in [mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/), including how to simulate projection boundaries, multipart geometries, and null-geometry edge cases without sacrificing execution speed.

### A runnable base-layer check

The block below is a complete `pytest` module using the Shapely 2.x API. Tolerances are loaded from config rather than hard-coded, and the test is parameterized so each geometry primitive fails independently:

```python
# test_geometry_unit.py — Shapely 2.x, pytest 7+
import json
import pytest
from shapely import area, is_valid
from shapely.geometry import shape

# tolerances live in one place, loaded once
with open("config/tolerances.json") as fh:
    TOL = json.load(fh)

REL_AREA = TOL["relative_area"]   # e.g. 1e-6
EPS = TOL["epsilon"]              # guards divide-by-zero

@pytest.fixture
def features():
    with open("fixtures/parcels.geojson") as fh:
        return json.load(fh)["features"]

def test_all_geometries_valid(features):
    invalid = [f["id"] for f in features if not is_valid(shape(f["geometry"]))]
    assert not invalid, f"invalid geometries: {invalid}"

@pytest.mark.parametrize("expected_area", [1000.0, 2500.0, 50.0])
def test_area_within_relative_bound(expected_area):
    geom = shape({"type": "Polygon",
                  "coordinates": [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]})
    actual = area(geom)
    rel = abs(actual - expected_area) / max(expected_area, EPS)
    assert rel <= REL_AREA or actual == pytest.approx(expected_area, rel=REL_AREA)
```

## Middle Layer: Integration and ETL Pipeline Validation

Moving up the pyramid, integration tests verify spatial transformations, coordinate conversions, and ingestion workflows. This tier exercises the actual GDAL/OGR pipelines, geoprocessing functions, and spatial joins against controlled, semi-realistic datasets. Unlike unit tests, integration validation runs the real transformation stack, which forces engineers to enforce *tolerance propagation* across chained operations — a reprojection followed by a buffer followed by a dissolve compounds error, so the threshold at the end of the chain is necessarily looser than at the start. CRS shifts must be validated against authoritative transformation grids, and attribute-schema mappings verified with strict type coercion rules.

Pipeline engineers should containerize spatial engines (`gdal`, `proj`, `postgis`) to guarantee environment parity between local development and CI runners. Integration suites assert that spatial indexes rebuild correctly after bulk inserts, that topology is preserved during reprojection, and that null-handling logic does not silently drop features. By aligning geometry validation with the [OGC Simple Features specification](https://www.ogc.org/standards/sfa), teams standardize behaviour across heterogeneous sources. This layer is also the primary enforcement point for the [scoping rules for map data validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/) that keep unauthorized spatial extents and attribute subsets from propagating downstream — and where projection correctness is wired into the gate, as detailed in [automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/).

### Asserting reprojection fidelity

A reprojection test belongs in the middle layer because it crosses the PROJ boundary and depends on installed grid files. The check below reprojects from `EPSG:4326` to a metric CRS and asserts a round-trip stays inside a metric Hausdorff bound:

```python
# test_reproject_integration.py — GeoPandas 0.14+, pytest 7+
import geopandas as gpd
from shapely import hausdorff_distance

def test_roundtrip_reprojection_preserves_geometry():
    gdf = gpd.read_file("fixtures/roads.geojson").set_crs("EPSG:4326")
    metric = gdf.to_crs("EPSG:3857")
    back = metric.to_crs("EPSG:4326")
    # compare in a metric CRS so the bound is in metres, not degrees
    a = gdf.to_crs("EPSG:3857").geometry.iloc[0]
    b = back.to_crs("EPSG:3857").geometry.iloc[0]
    assert hausdorff_distance(a, b) <= 0.05  # ≤ 5 cm of drift
```

## Apex Layer: System, Performance, and Rendering Validation

The apex of the pyramid encompasses end-to-end system validation, performance profiling, and automated rendering checks. System tests execute the full ingestion-to-delivery pipeline, verifying that data-lake partitions, spatial partitioning strategies, and tile generation produce deterministic outputs. Performance validation focuses on memory footprint, chunking efficiency, and parallel-execution limits: engineers profile spatial-index construction times, confirm that bounding-box filters short-circuit unnecessary geometry reads, and verify that streaming parsers do not trigger garbage-collection pauses under load.

Rendering validation moves beyond subjective inspection by implementing automated tile diffing, vector-layer property sampling, and style-contract enforcement. CI pipelines generate golden artifacts for expected tile outputs and compare them with perceptual hashing or pixel-diff thresholds — passing only when the fraction of changed pixels stays under the budget in the taxonomy table above. Because this layer is the slowest and most resource-hungry, it must stay narrow: a handful of representative end-to-end paths, not an exhaustive matrix. When scaling to production-grade datasets, test orchestration has to account for I/O bottlenecks and distributed execution; partitioning strategies and fixture management for massive inputs are covered in [how to structure pytest-geo for large shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/), which details chunked execution, parallel worker allocation, and artifact caching. The same scaling concerns drive the [async execution patterns for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) used to keep apex runs inside their time budget.

## Database-Side Counterparts in PostGIS

Many checks expressed in Python at the unit layer have a server-side equivalent that belongs in integration tests, where validating inside the database avoids round-tripping millions of geometries into the application. Running validity and bounds checks as set-based SQL is both faster and closer to where the data lives:

```sql
-- integration check: flag any invalid or out-of-bounds geometry
SELECT id, ST_IsValidReason(geom) AS reason
FROM   parcels
WHERE  NOT ST_IsValid(geom)
   OR  NOT ST_Contains(
            ST_MakeEnvelope(-180, -90, 180, 90, 4326),
            ST_Transform(geom, 4326));
```

Wrapped in `psycopg2`, the same query becomes a deterministic gate that fails the build when the result set is non-empty:

```python
# test_postgis_validity.py — psycopg2, pytest 7+
import psycopg2

def test_no_invalid_geometries(pg_dsn):
    with psycopg2.connect(pg_dsn) as conn, conn.cursor() as cur:
        cur.execute("SELECT id, ST_IsValidReason(geom) "
                    "FROM parcels WHERE NOT ST_IsValid(geom);")
        offenders = cur.fetchall()
    assert not offenders, f"{len(offenders)} invalid rows: {offenders[:5]}"
```

Pin the `postgis`, `geos`, and `proj` versions in the test container image so that `ST_IsValid` and `ST_Transform` return bit-identical results across runs — a GEOS minor-version bump can change which boundary-touching geometries are reported as valid.

## Pipeline Integration and CI/CD Orchestration

A test pyramid is only as effective as its orchestration layer. DevOps teams configure CI runners with spatial-library caches, enforce strict timeout thresholds for long-running geoprocessing steps, and set artifact-retention policies for golden datasets. Test matrices run across multiple Python versions, GDAL builds, and OS kernels to catch ABI incompatibilities early. The layering of the pyramid maps directly onto CI stages: base-layer suites run on every push and must finish in seconds; integration suites run on pull requests behind a merge gate; apex suites run nightly or on release tags where their cost is amortized.

Assertion results should be serialized to structured logs (JSON or Parquet) so that DevOps teams can track failure rates, tolerance violations, and geometry degradation over time. A minimal structured record per failure — `layer`, `check_id`, `crs`, `tolerance`, `observed`, `feature_id` — is enough to drive a Prometheus counter and an alert. Containerized runners with pinned `libgeos` and `proj` versions guarantee bitwise reproducibility, and pre-merge hooks ensure that spatial data contracts are enforced before ingestion into production lakes or feature stores.

## Security Boundaries Across the Layers

Security boundaries in spatial QA require explicit data masking, attribute redaction for PII, and isolated network policies for tile endpoints. Validation suites must never execute against production databases without read-only replicas and network-egress restrictions. Geometry parsers are an attack surface: a malformed WKT/WKB payload can exhaust memory or trigger pathological recursion, so fuzz fixtures belong at the base layer where they are cheap to run. By integrating security scanning into the test pipeline, teams prevent credential leakage in WMS/WFS configurations and enforce least-privilege access for spatial ETL workers — the discipline developed in full under [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/).

## Sizing Each Layer: Ratios That Hold Up

The pyramid shape is not an aesthetic preference; it falls out of the arithmetic of feedback time. A base-layer geometry assertion runs in single-digit milliseconds because it touches one geometry and no I/O. A middle-layer reprojection test costs tens to hundreds of milliseconds because it constructs a `GeoDataFrame` and calls into PROJ. An apex-layer rendering or routing test costs seconds because it stands up a service. If the counts were equal at each layer, the apex would dominate wall-clock time by two orders of magnitude and the suite would stop being run on every push — which is the failure the shape exists to prevent.

A ratio that survives contact with real spatial codebases is roughly **20:5:1** — twenty base-layer assertions for every five integration tests and every one system test. That is deliberately less aggressive than the 100:10:1 often quoted for general software, and the reason is specific to this domain: a large share of spatial defects are only observable once real driver, engine, and index code is involved. A pure-Shapely unit test cannot catch a Shapefile field-name truncation, a GiST ordering difference, or a missing PROJ grid, so pushing everything down into the base layer produces a fast suite that proves very little.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Cost and coverage economics of the three test layers. The base layer holds about twenty assertions at roughly five milliseconds each, totalling about a tenth of a second, and covers predicate logic only. The integration layer holds about five tests at roughly two hundred milliseconds each, totalling one second, and additionally covers drivers, PROJ and schema. The system layer holds about one test at roughly eight seconds, and is the only layer that covers rendering, routing and index behaviour.">
  <rect class="svg-bg" x="0" y="0" width="820" height="250" fill="var(--bg)"/>
  <title>Per-layer cost and coverage economics at a 20:5:1 ratio</title>
  <desc>Three horizontal rows compare the layers. Base: about twenty assertions, five milliseconds each, roughly one tenth of a second total, covering predicate and tolerance logic in isolation. Integration: about five tests, two hundred milliseconds each, roughly one second total, adding driver round-trips, PROJ transformation and schema contracts. System: about one test at eight seconds, the only layer that exercises rendering, routing and spatial index behaviour. The bar lengths show that total runtime grows down the pyramid even as test counts shrink.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">LAYER</text>
    <text x="150" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">COUNT × UNIT COST</text>
    <text x="392" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">TOTAL WALL CLOCK</text>
    <text x="648" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">ONLY LAYER THAT SEES</text>
    <line x1="8" y1="26" x2="812" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <!-- base -->
    <rect x="8" y="42" width="128" height="46" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="72" y="63" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Base</text>
    <text x="72" y="79" text-anchor="middle" font-size="9.5" fill="currentColor">unit · component</text>
    <text x="150" y="70" font-size="12" fill="currentColor">20 × 5 ms</text>
    <rect x="392" y="56" width="14" height="18" stroke="var(--brand, currentColor)" stroke-width="1.4"/>
    <text x="414" y="70" font-size="11" fill="currentColor">0.1 s</text>
    <text x="648" y="70" font-size="10" fill="currentColor">predicate + tolerance logic</text>
    <!-- integration -->
    <rect x="8" y="102" width="128" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="72" y="123" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Integration</text>
    <text x="72" y="139" text-anchor="middle" font-size="9.5" fill="currentColor">ETL · drivers</text>
    <text x="150" y="130" font-size="12" fill="currentColor">5 × 200 ms</text>
    <rect x="392" y="116" width="120" height="18" stroke="var(--accent-blue, currentColor)" stroke-width="1.4"/>
    <text x="520" y="130" font-size="11" fill="currentColor">1.0 s</text>
    <text x="648" y="130" font-size="10" fill="currentColor">driver + PROJ + schema</text>
    <!-- system -->
    <rect x="8" y="162" width="128" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="72" y="183" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">System</text>
    <text x="72" y="199" text-anchor="middle" font-size="9.5" fill="currentColor">render · route</text>
    <text x="150" y="190" font-size="12" fill="currentColor">1 × 8 s</text>
    <rect x="392" y="176" width="222" height="18" stroke="var(--accent-purple, currentColor)" stroke-width="1.4"/>
    <text x="622" y="190" font-size="11" fill="currentColor">8.0 s</text>
    <text x="648" y="190" font-size="10" fill="currentColor">index order + tiles</text>
    <line x1="8" y1="220" x2="812" y2="220" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="240" font-size="10.5" fill="currentColor">Counts shrink down the pyramid; total runtime still grows — which is why the apex is the layer you ration, not the layer you delete.</text>
  </g>
</svg>

Read the diagram the way a budget is read rather than as a rule. The apex is one test and still the most expensive line item, so adding a second apex test is a decision with a visible cost, while adding twenty base assertions is free. What the ratio actually encodes is that *coverage you can only buy at the apex must be bought deliberately*: pick the one or two end-to-end paths that would be catastrophic to break — usually tile generation for the primary basemap and the routing or joining query the product is built on — and let everything else be proven lower down.

Two adjustments are worth making to the ratio in practice. Raise the integration share when your pipeline crosses many formats or CRSs, because that is where driver and transformation defects live and neither neighbouring layer can see them. Lower the apex share to nearly zero when the serving tier is a thin wrapper you do not own; testing someone else's tile server on every commit buys reliability you cannot act on anyway.

## What Belongs in No Layer at All

An underrated part of designing the pyramid is deciding what to keep out of it entirely. Three categories are routinely written as tests and should not be.

**Assertions about third-party engine behaviour.** A test that asserts `shapely.union` produces a valid polygon is testing GEOS, not your code. It will pass for years and then fail on an engine upgrade, at which point it tells you only what the release notes already said. Replace it with a version pin and a scheduled matrix run, which surfaces the same information as an expected signal rather than a surprise.

**Snapshot comparisons of serialised spatial output.** Committing an expected GeoJSON blob and diffing against it is attractive because it is easy to write, and corrosive because every legitimate change produces a large unreviewable diff. Worse, coordinate serialisation is not stable across GDAL versions or platforms, so the snapshot encodes environment as well as intent. Assert the properties you actually care about — feature count, geometry types, CRS, bounds within tolerance, a topology predicate — and let the bytes vary.

**Data quality rules that belong to the producer.** If an upstream team owns the completeness of an attribute, a failing test in your repository blocks your merges for their defect. That check belongs in a data-quality monitor that alerts the owning team, not in a gate that stops your deployment. The distinction is about who can act on the signal: a test gate should only ever fail for something the person who triggered it can fix.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 234" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Routing diagram for three kinds of check that do not belong in the test pyramid. An assertion about third-party engine behaviour is redirected to a version pin plus a scheduled engine matrix. A snapshot comparison of serialised output is redirected to property assertions on feature count, geometry type, CRS and bounds. A data quality rule owned by an upstream producer is redirected to a monitor that alerts the owning team. The shared test for whether something belongs in a gate is whether the person who triggered the run can fix the failure.">
  <rect class="svg-bg" x="0" y="0" width="800" height="234" fill="var(--bg)"/>
  <title>Where the three non-pyramid checks should go instead</title>
  <desc>Three rows, each pairing something teams wrongly write as a test with the mechanism that should carry it. Row one: asserting third-party engine behaviour becomes a pinned version plus a scheduled engine matrix. Row two: a serialised output snapshot becomes property assertions on feature count, geometry type, CRS and bounds within tolerance. Row three: an upstream producer's data quality rule becomes a monitor that alerts the owning team. A footer states the shared test: a gate may only fail for something the person who triggered it can fix.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WRITTEN AS A TEST</text>
    <text x="470" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">BELONGS HERE INSTEAD</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="38" width="330" height="44" rx="7" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="24" y="59" font-size="12" font-weight="bold" fill="currentColor">Asserting engine behaviour</text>
    <text x="24" y="74" font-size="9.5" fill="currentColor">&#8220;union returns a valid polygon&#8221;</text>
    <rect x="470" y="38" width="322" height="44" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="486" y="59" font-size="12" font-weight="bold" fill="currentColor">Version pin + scheduled matrix</text>
    <text x="486" y="74" font-size="9.5" fill="currentColor">upgrade shows up as an expected signal</text>
    <rect x="8" y="94" width="330" height="44" rx="7" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="24" y="115" font-size="12" font-weight="bold" fill="currentColor">Serialised output snapshot</text>
    <text x="24" y="130" font-size="9.5" fill="currentColor">diffing a committed GeoJSON blob</text>
    <rect x="470" y="94" width="322" height="44" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="486" y="115" font-size="12" font-weight="bold" fill="currentColor">Property assertions</text>
    <text x="486" y="130" font-size="9.5" fill="currentColor">count · type · CRS · bounds within tolerance</text>
    <rect x="8" y="150" width="330" height="44" rx="7" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="24" y="171" font-size="12" font-weight="bold" fill="currentColor">Upstream data quality rule</text>
    <text x="24" y="186" font-size="9.5" fill="currentColor">completeness owned by another team</text>
    <rect x="470" y="150" width="322" height="44" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="486" y="171" font-size="12" font-weight="bold" fill="currentColor">Monitor that pages the owner</text>
    <text x="486" y="186" font-size="9.5" fill="currentColor">alert, not a blocked merge</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="346" y1="60" x2="462" y2="60"/>
      <polygon points="457,55 467,60 457,65" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="346" y1="116" x2="462" y2="116"/>
      <polygon points="457,111 467,116 457,121" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="346" y1="172" x2="462" y2="172"/>
      <polygon points="457,167 467,172 457,177" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="206" x2="792" y2="206" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="226" font-size="10.5" fill="currentColor">The shared test: a gate may only fail for something the engineer who triggered the run can actually fix.</text>
  </g>
</svg>

Keeping these out is what stops the pyramid from silting up. A suite that grows by accretion eventually contains more tests about the environment than about the software, and its failures stop being informative long before anyone admits it.

## Common Failure Modes and Gotchas

1. **CRS-unit mismatch in tolerance.** A threshold authored in degrees but applied after reprojection to metres (or vice versa) produces silent false passes. Always reproject both operands to the same metric CRS before measuring distance.
2. **Inverting the pyramid.** Teams that pile expensive end-to-end rendering tests at the base get slow, flaky suites. Keep the base wide and fast; keep the apex narrow.
3. **DE-9IM boundary-touching edge cases.** `contains` returns false for geometries that share a boundary; guard with `buffer(0)` normalization or an explicit `relate()` pattern string instead of relying on default predicate behaviour.
4. **GEOS version drift.** An unpinned `libgeos` upgrade can change validity and intersection results between local and CI environments. Pin it in the container image and assert the version in a smoke test.
5. **Floating-point area assertions with absolute epsilon.** A fixed epsilon that suits a building footprint is meaningless for a continental polygon — use the relative bound $\tau_{\text{rel}}$ defined above.
6. **Snap-to-grid artifacts.** Reprojection or simplification can collapse near-coincident vertices, producing spikes or self-intersections that pass geometry-level checks but fail topology. Validate topology *after* every transform, not only at ingestion.

## Frequently Asked Questions

### Does the pyramid change when most of the logic lives in PostGIS?

It inverts partially. When the transformation is SQL, the base layer becomes small — there is little pure Python to unit test — and the integration layer swells, because a test against a real PostGIS instance is the cheapest thing that exercises the actual artefact. The shape still holds in spirit: the fast layer is now "one query against a tiny fixture table" and the apex is still the full end-to-end serving path. What you must not do is compensate by re-implementing the SQL rule in Shapely and unit-testing that; it proves the translation and nothing else.

### How do I keep the integration layer from needing a live database?

Run PostGIS as a service container in CI and treat it as part of the runner, not as an external dependency. It starts in a couple of seconds from a pinned image, and a schema plus a hundred fixture rows loads in well under a second. Mocking the database at this layer defeats the purpose — the reason the test exists is that the engine's behaviour is what is under test. Save the mocking for the layers where the database is incidental, using the patterns in the guidance on isolating spatial logic from backends.

### Where do performance assertions belong?

In their own scheduled lane rather than in any pyramid layer. Timing assertions inside a functional test make it flaky on shared runners and hide the actual signal, because a machine-to-machine variance of 30 per cent is normal. Track runtime as a metric with a budget and alert on the trend; if a specific query's complexity is a correctness concern, assert on the query plan or the row count touched rather than on elapsed seconds.

### Should each layer use the same fixtures?

No, and sharing them is a common source of slow suites. The base layer wants the smallest geometry that expresses the property — a four-vertex polygon, not a municipality. The integration layer wants a handful of features that cross the interesting boundaries: two CRSs, one anti-meridian case, one null attribute. Only the apex layer wants production-shaped volume. Reusing a single realistic fixture everywhere makes the base layer slow without making it more truthful.

### What is a reasonable target for base-layer runtime?

Fast enough that a developer runs it without being asked — in practice under about ten seconds for the whole base layer on a laptop. Past roughly thirty seconds, people begin relying on CI to run it for them, the feedback loop stretches from seconds to minutes, and the layer stops delivering the one thing it exists for. If it is slower than that, the usual culprit is file I/O in fixtures that should be constructing geometry in memory.

## Conclusion

When implemented correctly, the GIS test pyramid transforms spatial validation from a manual bottleneck into a deterministic, scalable engineering practice. By placing fast geometry and schema checks at the base, projection and ETL integration in the middle, and a narrow band of system, performance, and rendering checks at the apex, it enforces coordinate precision, topology integrity, and schema compliance at the exact layer where failures are cheapest to fix. It is the structural backbone the rest of [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) hangs from.

## Related Pages
- [Spatial assertion types explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/)
- [Mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/)
- [Scoping rules for map data validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/)
- [Security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/)
- [How to structure pytest-geo for large shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/)
