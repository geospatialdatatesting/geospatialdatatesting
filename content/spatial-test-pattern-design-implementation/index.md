---
math: true
---
# Spatial Test Pattern Design & Implementation

Production-grade geospatial pipelines fail silently when spatial integrity is treated as an afterthought: coordinate drift, topology violations, and metadata inconsistencies compound across ETL stages and corrupt downstream analytics, routing engines, and regulatory reporting. Spatial Test Pattern Design & Implementation is the engineering discipline that turns those failure surfaces into a deterministic, CI-gated validation architecture, enforcing precision, tolerance boundaries, and structural parity before data ever reaches production. It is the implementation layer that sits directly beneath the [core geospatial QA architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/): where the fundamentals define *what* a spatial pipeline must guarantee, the patterns here define *how* each guarantee is asserted, parameterized, and version-controlled. This reference is engineered for GIS QA engineers, data engineers, Python developers, and platform/DevOps teams who need repeatable, scalable, and auditable spatial validation in modern data stacks.

## What These Patterns Cover

A spatial test pattern is a reusable, composable check that targets one failure surface of a geometry or its metadata and produces a deterministic pass/fail verdict under an explicit tolerance model. Within a spatial data pipeline these patterns live between ingestion and the serving layer, wrapping every transform stage in assertions so that malformed or drifted data is rejected at the earliest possible boundary rather than discovered in production maps. Each pattern maps to a named pipeline stage, carries its own threshold configuration, and emits machine-readable artifacts that feed [CI/CD spatial quality gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/) and audit trails.

## Architectural Foundations for Production Pipelines

Geospatial testing diverges from traditional relational testing because of floating-point representation, spatial reference system (SRS) transformations, and raw geometric complexity. A robust pattern architecture decouples validation logic from business logic, enforces strict tolerance models, and integrates natively with CI/CD runners. Four design principles underpin every pattern that follows:

- **Deterministic Execution:** Tests must yield identical results across environments, regardless of underlying GEOS/PostGIS versions or OS-level math libraries. Containerized test runners with pinned PROJ/GDAL binaries eliminate environment drift.
- **Explicit Tolerance Handling:** Floating-point epsilon comparisons are insufficient for production. Grid snapping, coordinate rounding, and tolerance-aware spatial predicates must be parameterized and version-controlled, never hard-coded inside individual assertions.
- **Fail-Fast CI Gating:** Validation failures block merges or deployments. Warnings are reserved for non-critical metadata gaps; geometry and topology violations require hard gates.
- **Pipeline Orchestration Alignment:** Tests run in parallel, support chunked execution, and produce machine-readable artifacts for spatial diff reporting and audit trails.

These principles compose into five validation patterns, each bound to a pipeline stage. The diagram below shows how raw ingestion fans out across the pattern set before a single CI gate decides merge or block.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 270" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Raw vector or raster ingestion fans out across five core validation patterns — geometry integrity, schema and metadata, topology consistency, format parity, and scale and performance — which all feed a single CI gate that merges and deploys only when every pattern passes, otherwise blocks and reports.">
  <rect class="svg-bg" x="0" y="0" width="820" height="270" fill="var(--bg)"/>
  <title>Spatial validation pattern set feeding one CI gate</title>
  <desc>Ingestion on the left branches into a vertical stack of five validation patterns. Every pattern converges on a single diamond-shaped CI gate. When all patterns pass the gate routes to merge and deploy; if any pattern fails it routes to block and report.</desc>
  <!-- Ingestion -->
  <rect x="8" y="96" width="150" height="90" rx="8" stroke-width="1.5" fill="none"/>
  <text x="83" y="134" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">Vector / raster</text>
  <text x="83" y="152" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">ingestion</text>
  <!-- Pattern boxes -->
  <g font-family="sans-serif" fill="currentColor">
    <rect x="200" y="24" width="200" height="42" rx="7" stroke-width="1.5" fill="none"/>
    <text x="300" y="42" text-anchor="middle" font-size="12" font-weight="bold">1 · Geometry integrity</text>
    <text x="300" y="57" text-anchor="middle" font-size="9.5">rings · self-intersections · slivers</text>
    <rect x="200" y="72" width="200" height="42" rx="7" stroke-width="1.5" fill="none"/>
    <text x="300" y="90" text-anchor="middle" font-size="12" font-weight="bold">2 · Schema &amp; metadata</text>
    <text x="300" y="105" text-anchor="middle" font-size="9.5">CRS · types · domains · ISO 19115</text>
    <rect x="200" y="120" width="200" height="42" rx="7" stroke-width="1.5" fill="none"/>
    <text x="300" y="138" text-anchor="middle" font-size="12" font-weight="bold">3 · Topology consistency</text>
    <text x="300" y="153" text-anchor="middle" font-size="9.5">gaps · overlaps · DE-9IM masks</text>
    <rect x="200" y="168" width="200" height="42" rx="7" stroke-width="1.5" fill="none"/>
    <text x="300" y="186" text-anchor="middle" font-size="12" font-weight="bold">4 · Format parity</text>
    <text x="300" y="201" text-anchor="middle" font-size="9.5">round-trip · Hausdorff distance</text>
    <rect x="200" y="216" width="200" height="42" rx="7" stroke-width="1.5" fill="none"/>
    <text x="300" y="234" text-anchor="middle" font-size="12" font-weight="bold">5 · Scale &amp; performance</text>
    <text x="300" y="249" text-anchor="middle" font-size="9.5">chunked · concurrent · budgeted</text>
  </g>
  <!-- Fan-out arrows: ingestion to each pattern -->
  <g stroke="var(--brand, currentColor)" stroke-width="1.4">
    <path d="M158 141 C 182 141, 178 45, 198 45"/>
    <path d="M158 141 C 182 141, 178 93, 198 93"/>
    <path d="M158 141 L 198 141"/>
    <path d="M158 141 C 182 141, 178 189, 198 189"/>
    <path d="M158 141 C 182 141, 178 237, 198 237"/>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="192,40 202,45 192,50"/>
      <polygon points="192,88 202,93 192,98"/>
      <polygon points="192,136 202,141 192,146"/>
      <polygon points="192,184 202,189 192,194"/>
      <polygon points="192,232 202,237 192,242"/>
    </g>
  </g>
  <!-- Converging arrows: patterns to gate apex -->
  <g stroke="currentColor" stroke-width="1.2" opacity="0.85">
    <path d="M400 45 C 430 45, 420 141, 446 141"/>
    <path d="M400 93 C 426 93, 422 141, 446 141"/>
    <path d="M400 141 L 446 141"/>
    <path d="M400 189 C 426 189, 422 141, 446 141"/>
    <path d="M400 237 C 430 237, 420 141, 446 141"/>
  </g>
  <!-- CI gate diamond -->
  <polygon points="470,103 530,141 470,179 410,141" stroke="var(--brand, currentColor)" stroke-width="1.6"/>
  <text x="470" y="138" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="bold" fill="currentColor">CI</text>
  <text x="470" y="152" text-anchor="middle" font-family="sans-serif" font-size="12" font-weight="bold" fill="currentColor">gate</text>
  <!-- Outcome boxes -->
  <rect x="600" y="58" width="200" height="52" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
  <text x="700" y="82" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">Merge / deploy</text>
  <text x="700" y="99" text-anchor="middle" font-family="sans-serif" font-size="9.5" fill="currentColor">promote data &amp; code</text>
  <rect x="600" y="172" width="200" height="52" rx="8" stroke-width="1.5" fill="none"/>
  <text x="700" y="196" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">Block &amp; report</text>
  <text x="700" y="213" text-anchor="middle" font-family="sans-serif" font-size="9.5" fill="currentColor">SARIF / JUnit diff</text>
  <!-- Gate to outcomes -->
  <g stroke="var(--brand, currentColor)" stroke-width="1.6">
    <path d="M530 141 C 565 141, 568 84, 598 84"/>
    <path d="M530 141 C 565 141, 568 198, 598 198"/>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="592,79 602,84 592,89"/>
      <polygon points="592,193 602,198 592,203"/>
    </g>
  </g>
  <text x="566" y="106" text-anchor="middle" font-family="sans-serif" font-size="10" font-style="italic" fill="currentColor">all pass</text>
  <text x="566" y="172" text-anchor="middle" font-family="sans-serif" font-size="10" font-style="italic" fill="currentColor">any fail</text>
</svg>

## Geometry Integrity Validation

Raw vector ingestion frequently introduces self-intersections, unclosed rings, duplicate vertices, and invalid multipolygon structures. The [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) catch malformed coordinates before they propagate to spatial indexes or query optimizers, where an invalid geometry silently poisons every `ST_Intersects` or buffer operation downstream. The canonical assertion here pairs `shapely.is_valid` with `shapely.make_valid` (Shapely 2.x) so the suite both detects and reports the OGC validity reason rather than swallowing it:

```python
from shapely import is_valid, is_valid_reason, make_valid

def assert_geometry_valid(geom):
    if not is_valid(geom):
        repaired = make_valid(geom)
        raise AssertionError(
            f"invalid geometry: {is_valid_reason(geom)} "
            f"(repaired type={repaired.geom_type})"
        )
```

Pattern coverage spans ring-closure checks, exterior/interior ring orientation, vertex deduplication within a snapping tolerance, and degenerate-geometry rejection (zero-area polygons, zero-length lines, empty collections). For datasets feeding a spatial index, a geometry-integrity gate is the cheapest possible insurance: a single invalid polygon can flip the result of a containment query and is far harder to diagnose after it has been tiled or cached.

## Schema and Metadata Compliance

Beyond coordinates, schema drift and missing CRS declarations break downstream joins and analytics. The [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/) enforce type safety, null constraints, attribute domains, and ISO 19115 metadata at ingestion, preventing silent type coercion in pandas/GeoPandas dataframes or Spark jobs. A common production failure is a layer arriving with an undeclared or mismatched CRS, which causes a join to "succeed" against the wrong projection and produces plausible-but-wrong results. The metadata pattern asserts the declared CRS, axis ordering, and coordinate bounds against an expected contract:

```python
def assert_layer_contract(gdf, expected_epsg, bounds):
    assert gdf.crs is not None, "missing CRS declaration"
    assert gdf.crs.to_epsg() == expected_epsg, (
        f"CRS mismatch: got EPSG:{gdf.crs.to_epsg()}, want EPSG:{expected_epsg}"
    )
    minx, miny, maxx, maxy = gdf.total_bounds
    assert (minx, miny, maxx, maxy) == bounds or _within(gdf.total_bounds, bounds)
```

Metadata patterns also validate required attribute presence, nullability, enumerated domains, and unit declarations. Where a project standardizes on declarative expectations, these checks map cleanly onto Great Expectations column-level expectations, so the same contract drives both tabular and spatial validation. The precision-of-attributes edge — for example, [coordinate precision loss during format conversion](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/testing-coordinate-precision-loss-during-conversion/) — is where schema and geometry concerns overlap and must be tested together.

## Topological Consistency

Spatial relationships demand strict adherence to adjacency, containment, and non-overlap rules that no per-geometry check can verify. The [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) automates gap and overlap detection, node matching, and shared-boundary validation across parcel, network, and hydrographic datasets using deterministic graph traversal and the DE-9IM intersection matrix. Topology assertions operate on *sets* of features: parcels must tile their containing block without gaps or overlaps; road segments must be noded at shared endpoints; a watershed polygon must contain its tributary lines. The hardest cases are boundary-touching relationships, where `touches`, `overlaps`, and `contains` diverge only in the DE-9IM boundary–boundary cell, so the pattern asserts on explicit relate masks rather than convenience predicates:

```python
# DE-9IM mask: interiors must not intersect, boundaries may touch.
NON_OVERLAP = "F***T****"

def assert_no_overlap(a, b):
    assert a.relate_pattern(b, NON_OVERLAP), "polygons overlap in their interiors"
```

Because topology checks are inherently many-to-many, they dominate test runtime on large layers; pairing them with a spatial index and chunked execution keeps them inside the CI budget. The asynchronous variant — [running async spatial tests with pytest-asyncio](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/running-async-spatial-tests-with-pytest-asyncio/) — overlaps I/O-bound database round-trips so a continental parcel layer still validates within a single CI window.

## Cross-Format Serialization Parity

ETL pipelines constantly translate between Shapefile, GeoJSON, GeoParquet, and GPKG, and every translation is an opportunity for silent loss: truncated DBF field names, stripped CRS, coordinate rounding, or geometry-type coercion. The [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) pattern guarantees that a serialize/deserialize round-trip preserves geometric fidelity and attribute schema within tolerance. Parity is asserted with Hausdorff distance between the source and round-tripped geometry rather than vertex equality, because a faithful re-encoding can legitimately reorder or densify vertices:

$$ d_H(A, B) = \max\left\{\, \sup_{a \in A} \inf_{b \in B} \lVert a - b \rVert,\ \sup_{b \in B} \inf_{a \in A} \lVert a - b \rVert \,\right\} < \varepsilon $$

The canonical edge case here is the Shapefile format itself — single-precision coordinate storage, the 10-character field-name limit, and the lack of a true CRS container — which is why a dedicated check for [comparing GeoJSON vs Shapefile outputs in tests](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/) belongs in any pipeline that still emits Shapefiles. A parity gate turns a class of bugs that would otherwise surface as "the map looks slightly off" into a deterministic CI failure with an exact distance delta.

## Scale and Performance Validation

When validating continental-scale vector layers or billion-row raster mosaics, synchronous test suites become the bottleneck rather than the safeguard. The [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) pattern leverages chunked processing, memory-mapped I/O, and distributed runners to keep feedback loops sub-minute without exhausting runner memory. The strategy is to partition the layer along a spatial index (R-tree leaf tiles or a hashed grid), validate partitions concurrently, and reduce per-partition verdicts into a single gate result. Performance assertions are themselves test patterns: a check that a tile-generation or spatial-join stage completes within a wall-clock budget protects against accidental quadratic blow-ups introduced by a missing index. This pattern is where Spatial Test Pattern Design meets the data-side concerns of the [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) work, since realistic large fixtures are required to exercise the scale path at all.

## Precision Models and Tolerance Policy

IEEE 754 double-precision arithmetic introduces unavoidable representation error, and in spatial testing that error manifests as false overlaps, phantom gaps, and ring-orientation flips. Every pattern above therefore reads its thresholds from a single externalized tolerance policy rather than embedding magic numbers. Configure [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) before writing any geometric assertion; the table below shows the working defaults this discipline recommends per concern and CRS unit class.

| Concern | Predicate / operation | Recommended threshold | CRS unit |
|---|---|---|---|
| Coordinate grid snapping | `set_precision(grid_size)` | `1e-7` survey, `1e-5` regional | degrees |
| Proximity / equality | `ST_DWithin`, `equals_exact` | `0.01`–`0.05` | metres |
| Topology snapping | `ST_SnapToGrid` | `1e-6` | degrees |
| Round-trip CRS drift | reproject A→B→A | `< 0.01` cadastral | metres |
| Format parity (Hausdorff) | `hausdorff_distance` | `< grid_size` of target format | source unit |

Tolerance comparisons should use a relative error bound where magnitudes vary across projections:

$$ \frac{\lvert \text{computed} - \text{expected} \rvert}{\lvert \text{expected} \rvert} < \varepsilon $$

Three rules keep precision policy deterministic. First, prefer Shapely 2.x `set_precision()` grid snapping over ad-hoc rounding, so the same precision model applies to both Python and PostGIS sides. Second, validate that round-trip transformations (for example `EPSG:4326 → EPSG:3857 → EPSG:4326`) preserve area and length within the cadastral threshold, referencing the [OGC Simple Features specification](https://www.ogc.org/standards/sfa) for the validity boundaries a conformant geometry must satisfy. Third, never compare floating-point geometries with strict `==`; a tolerance-bound predicate is the only assertion that survives a GEOS or PROJ version bump.

## Test Data and Fixture Strategy

Deterministic patterns require deterministic inputs, and production dumps disqualify themselves on PII, volume, and non-reproducible state. Fixtures must be synthetic, version-controlled, and deliberately seeded with the geometries that break naive code: anti-meridian crossings, polar-CRS features, degenerate and empty geometries, mixed Z/M coordinates, and multi-part features whose parts straddle a tile boundary. Each fixture is stored as a small canonical artifact (GeoParquet or WKT) and pinned by a content hash so that a regression test always runs against an identical spatial state. Generating these inputs is its own discipline — covered under [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) — and the parity, topology, and geometry patterns each declare the fixture families they require. Treat fixtures as code: review them, version them alongside the tolerance policy, and regenerate them through a seeded factory rather than editing geometries by hand.

## CI/CD Integration and Observability

Spatial validation is infrastructure code and belongs in the same gate machinery as the rest of the stack. Pre-commit hooks run the cheapest patterns — ring closure, CRS presence, schema shape — so malformed work is rejected at the developer workstation. In CI, validation jobs spin up ephemeral, version-pinned spatial databases (Dockerized PostGIS with deterministic seed data), execute tolerance-aware assertions against the version-controlled fixtures, and emit SARIF or JUnit XML that maps each failure back to a geometry and a threshold. Heavier audits — full topology sweeps, CRS round-trip checks, raster alignment — run on a nightly schedule against larger fixtures so the pre-merge gate stays fast. Branch protection requires a green spatial gate before merge, and the same checks that gate code also gate data promotions between environments. The CRS-specific gate is detailed in [automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/).

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 180" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Spatial validation runs across four escalating gates: pre-commit on the workstation runs the cheapest checks, the CI gate spins up an ephemeral PostGIS to run tolerance assertions and emit SARIF or JUnit, a nightly job runs heavy audits against larger fixtures, and branch protection merges only on a green gate or blocks on red.">
  <rect class="svg-bg" x="0" y="0" width="820" height="180" fill="var(--bg)"/>
  <title>Escalating spatial validation gates from workstation to merge</title>
  <desc>A left-to-right sequence of four stages. Pre-commit runs ring closure, CRS presence, and schema shape on the developer workstation. The CI gate spins up an ephemeral version-pinned PostGIS, runs tolerance-aware assertions against fixtures, and emits SARIF or JUnit. A nightly job runs full topology sweeps, CRS round-trip checks, and raster alignment against larger fixtures. Branch protection merges only when the gate is green and blocks when red.</desc>
  <g font-family="sans-serif" fill="currentColor">
    <!-- Stage 1 -->
    <rect x="8" y="24" width="185" height="118" rx="8" stroke-width="1.5" fill="none"/>
    <text x="100" y="48" text-anchor="middle" font-size="12.5" font-weight="bold">Pre-commit</text>
    <text x="100" y="64" text-anchor="middle" font-size="9.5" opacity="0.85">workstation · fast</text>
    <text x="100" y="88" text-anchor="middle" font-size="10">ring closure</text>
    <text x="100" y="104" text-anchor="middle" font-size="10">CRS presence</text>
    <text x="100" y="120" text-anchor="middle" font-size="10">schema shape</text>
    <!-- Stage 2 -->
    <rect x="215" y="24" width="185" height="118" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="307" y="48" text-anchor="middle" font-size="12.5" font-weight="bold">CI gate</text>
    <text x="307" y="64" text-anchor="middle" font-size="9.5" opacity="0.85">ephemeral PostGIS</text>
    <text x="307" y="88" text-anchor="middle" font-size="10">tolerance assertions</text>
    <text x="307" y="104" text-anchor="middle" font-size="10">pinned fixtures</text>
    <text x="307" y="120" text-anchor="middle" font-size="10">SARIF / JUnit XML</text>
    <!-- Stage 3 -->
    <rect x="422" y="24" width="185" height="118" rx="8" stroke-width="1.5" fill="none"/>
    <text x="514" y="48" text-anchor="middle" font-size="12.5" font-weight="bold">Nightly audit</text>
    <text x="514" y="64" text-anchor="middle" font-size="9.5" opacity="0.85">larger fixtures</text>
    <text x="514" y="88" text-anchor="middle" font-size="10">full topology sweep</text>
    <text x="514" y="104" text-anchor="middle" font-size="10">CRS round-trip</text>
    <text x="514" y="120" text-anchor="middle" font-size="10">raster alignment</text>
    <!-- Stage 4 -->
    <rect x="629" y="24" width="185" height="118" rx="8" stroke-width="1.5" fill="none"/>
    <text x="721" y="48" text-anchor="middle" font-size="12.5" font-weight="bold">Branch protection</text>
    <text x="721" y="64" text-anchor="middle" font-size="9.5" opacity="0.85">gates merge &amp; promotion</text>
    <text x="721" y="92" text-anchor="middle" font-size="10">green → merge / deploy</text>
    <text x="721" y="112" text-anchor="middle" font-size="10">red → block</text>
  </g>
  <!-- Connectors -->
  <g stroke="var(--brand, currentColor)" stroke-width="1.6">
    <line x1="193" y1="83" x2="213" y2="83"/>
    <polygon points="208,78 218,83 208,88" fill="var(--brand, currentColor)" stroke="none"/>
    <line x1="400" y1="83" x2="420" y2="83"/>
    <polygon points="415,78 425,83 415,88" fill="var(--brand, currentColor)" stroke="none"/>
    <line x1="607" y1="83" x2="627" y2="83"/>
    <polygon points="622,78 632,83 622,88" fill="var(--brand, currentColor)" stroke="none"/>
  </g>
  <text x="410" y="166" text-anchor="middle" font-family="sans-serif" font-size="9.5" font-style="italic" fill="currentColor" opacity="0.8">same version-pinned assertions gate code merges and data promotions alike</text>
</svg>

Observability turns a gate into an instrument. Each validation run should export structured telemetry rather than only a boolean: a per-pattern counter, a duration histogram, and a structured log line carrying the geometry hash, CRS, pattern name, threshold, and verdict. A minimal structured log schema keeps spatial diffs queryable downstream:

```json
{
  "pattern": "topology.no_overlap",
  "feature_id": "parcel-4471",
  "crs": "EPSG:2193",
  "threshold": 1e-6,
  "metric": "interior_overlap_area",
  "value": 0.0,
  "verdict": "pass",
  "geom_sha256": "9f2c…",
  "run_id": "ci-20260625-1183"
}
```

Exporting these as Prometheus counters or OpenTelemetry spans lets platform teams track spatial-accuracy SLOs over time, alert on a rising invalid-geometry rate, and attribute a regression to the exact commit and fixture that introduced it. Configure runner timeouts and memory limits explicitly: spatial operations are CPU-intensive, and an unbounded test job will starve the CI queue. Query timeouts and chunked validation boundaries keep execution windows predictable.

## Pattern Selection: Matching the Check to the Defect

The catalogue above is broad enough that the practical question stops being "which patterns exist" and becomes "which one does this defect need". Choosing badly is expensive in a specific way: the wrong pattern usually still passes, so the team believes the defect class is covered when nothing is watching it.

The selection rule is to work backwards from the *symptom a consumer would report*, not forwards from the data. A tile with a hairline white seam, a routing query that returns no path, a dashboard whose totals moved by four per cent — each of those maps to exactly one pattern family, and to a different one than intuition suggests.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 292" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A mapping from five consumer-visible symptoms to the test pattern that catches each one. A hairline seam between rendered polygons maps to gap detection under topology rules, not to geometry validity. A route that returns no path maps to connectivity and dangle detection. Totals that shifted by a few per cent map to attribute and metadata checks on the aggregating field. Features that vanish after an export map to cross-format parity testing. A query that used to return in milliseconds and now takes seconds maps to scale and performance validation. Each row also names the pattern teams reach for by mistake.">
  <rect class="svg-bg" x="0" y="0" width="820" height="292" fill="var(--bg)"/>
  <title>From reported symptom to the pattern that actually catches it</title>
  <desc>Five rows. A hairline seam between adjacent rendered polygons is caught by gap detection in topology rules, while teams commonly reach for geometry validity, which passes because each polygon is individually valid. A routing query returning no path is caught by connectivity and dangle detection, while teams reach for validity again. Aggregate totals shifting by a few per cent are caught by attribute and metadata checks on the aggregating field, while teams reach for geometry comparison. Features disappearing after an export are caught by cross-format parity testing, while teams reach for schema validation, which passes because the schema is unchanged. A query slowing from milliseconds to seconds is caught by scale and performance validation, while teams reach for correctness assertions, which stay green.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">SYMPTOM A CONSUMER REPORTS</text>
    <text x="330" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">PATTERN THAT CATCHES IT</text>
    <text x="596" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHAT TEAMS TRY FIRST</text>
    <line x1="8" y1="26" x2="812" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="52" font-size="11" fill="currentColor">Hairline seam between polygons</text>
    <rect x="330" y="36" width="248" height="24" rx="5" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="344" y="52" font-size="10.5" font-weight="bold" fill="currentColor">gap detection · topology rules</text>
    <text x="596" y="52" font-size="10" fill="currentColor">geometry validity — each part is valid</text>
    <text x="8" y="96" font-size="11" fill="currentColor">Route returns no path</text>
    <rect x="330" y="80" width="248" height="24" rx="5" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="344" y="96" font-size="10.5" font-weight="bold" fill="currentColor">connectivity · dangle detection</text>
    <text x="596" y="96" font-size="10" fill="currentColor">geometry validity — lines are fine</text>
    <text x="8" y="140" font-size="11" fill="currentColor">Totals moved by a few per cent</text>
    <rect x="330" y="124" width="248" height="24" rx="5" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="344" y="140" font-size="10.5" font-weight="bold" fill="currentColor">attribute + metadata checks</text>
    <text x="596" y="140" font-size="10" fill="currentColor">geometry comparison — unchanged</text>
    <text x="8" y="184" font-size="11" fill="currentColor">Features vanish after export</text>
    <rect x="330" y="168" width="248" height="24" rx="5" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="344" y="184" font-size="10.5" font-weight="bold" fill="currentColor">cross-format parity testing</text>
    <text x="596" y="184" font-size="10" fill="currentColor">schema validation — schema is same</text>
    <text x="8" y="228" font-size="11" fill="currentColor">Query now takes seconds</text>
    <rect x="330" y="212" width="248" height="24" rx="5" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="344" y="228" font-size="10.5" font-weight="bold" fill="currentColor">scale + performance validation</text>
    <text x="596" y="228" font-size="10" fill="currentColor">correctness suite — still green</text>
    <line x1="8" y1="252" x2="812" y2="252" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="272" font-size="10.5" fill="currentColor">Every entry in the right-hand column passes while the defect is live. That is the whole cost of choosing the pattern by intuition instead of by symptom.</text>
  </g>
</svg>

Two selection heuristics fall out of that table. First, **a defect between features is never caught by a per-feature check**. Validity, ring orientation, and vertex count are properties of one geometry; gaps, overlaps, and dangles are properties of a set. Any symptom described with the word "between" belongs to the topology family regardless of how the geometry looks in isolation. Second, **a defect that appears on the way out is a parity defect, not a geometry defect**. If the data is right in the pipeline and wrong in the artefact, the fault is in serialisation — driver limits, field truncation, dimensionality loss — and the check must run on the written file, not on the in-memory frame that produced it.

The third heuristic is temporal rather than structural: **if the symptom is "it used to be fine", the check you need is a comparison against a baseline**, not an absolute assertion. Absolute thresholds catch data that was never acceptable; baselines catch data that has drifted. Most production spatial regressions are the second kind, which is why a pattern catalogue without a drift-comparison layer keeps letting the same class through.

## Frequently Asked Questions

### How many of these patterns does a new pipeline actually need on day one?

Three: schema and CRS contract, per-feature validity, and one parity check on the primary output format. That combination catches the overwhelming majority of first-year defects and takes an afternoon to write. Topology rules, performance validation, and drift baselines earn their place once the pipeline has consumers whose complaints tell you which ones matter.

### Who should own a pattern once it is written?

The team whose deployment it blocks, not the team who wrote it. A gate owned by a platform group but blocking a data team's merges accumulates exceptions until it is effectively advisory, because the people paying the cost have no authority over the threshold. Handing ownership to the blocked team, with the platform group owning the mechanism rather than the rule, keeps the incentive aligned: they can change the threshold, and they also carry the incident when it turns out to have been too loose.

### Can a pattern be too strict?

Yes, and the symptom is distinctive: the rule fails often, every failure is dismissed after investigation, and engineers develop a habit of re-running the job. That habit is the real damage, because it generalises — once a team learns that a red build sometimes means nothing, they stop reading the other red builds too. A rule whose false-positive rate exceeds its true-positive rate is worse than no rule, and the correct response is to demote it to a metric until its threshold can be defended from measured data rather than from intuition.

### Should patterns run against the whole dataset or a sample?

Contract and validity checks run against everything, because they are linear and cheap. Set-level topology checks run against everything in the nightly tier and against a spatially coherent *subset* pre-merge — coherent being the important word, since sampling random features destroys adjacency and makes gap detection meaningless. Sample by tile or administrative area, never by row.

### What is the right granularity for a failure message?

One feature identifier, one rule name, one measured value, and one threshold. That is enough to reproduce without re-running, and it survives being pasted into a ticket. Messages that dump geometry are unreadable; messages that say only "topology check failed" force a local re-run, which is the slowest possible feedback path.

### How do these patterns interact with the data contract upstream?

They are its enforcement arm, and the contract should be the single source for the thresholds they use. When both the producer's tests and the consumer's gates read the same versioned contract file, a change is negotiated once rather than discovered twice. Where no contract exists, these patterns end up defining one implicitly — which works, but leaves the producer learning your requirements from a failed build.

### How do you stop the catalogue from growing faster than anyone can maintain it?

By tying every pattern to an incident or a contract clause, and retiring the ones that trace to neither. A pattern added because it seemed prudent has no owner and no evidence behind its thresholds, so when it fails nobody can say whether the data or the rule is wrong. A pattern added because a specific defect reached production has both, and its failure message can cite the incident. Reviewing the catalogue once or twice a year and deleting the rules that never fired — or that only ever fired falsely — keeps it small enough to reason about.

### Do these patterns apply to raster data as well as vector?

The framework transfers; the predicates do not. Contract checks become band count, dtype, nodata value, and geotransform. Validity becomes finite-value and mask consistency. Topology becomes grid alignment and tile-edge continuity. Parity becomes a comparison across compression and overview settings. The categories survive because they describe *what can go wrong in a pipeline*, but every assertion inside them has a different implementation for gridded data.

### Which pattern is most often missing entirely?

Cross-format parity. Teams validate thoroughly in memory and then write the result through a driver with silent limits — a ten-character field name cap, no support for a dimension, a coordinate precision default — and never read the artefact back. The check is trivial to add and catches a class nothing else can see.

## Security and Governance

Spatial validation workflows handle untrusted geometry and sensitive location data, so the patterns themselves must be security-aware. WKT, WKB, and GeoJSON payloads arriving from external sources are untrusted input: a validation job that interpolates raw WKT into a SQL string is exposing a spatial injection surface, so server-side checks must use parameterized queries (`psycopg2` placeholders, never string formatting) and reject geometries that exceed vertex or size limits before parsing. Governance applies validation rigor by data classification: cadastral boundaries and routing networks warrant the full topology and round-trip suite, while a coarse environmental raster may only need schema and bounds checks. Coordinate-level data frequently constitutes PII, so audit trails must record who validated which dataset, and validation output must not leak precise coordinates into logs that cross a trust boundary. These scoping and access-control rules are the boundary conditions every pattern executes within, and they should be defined once and inherited, not re-litigated per test.

## Conclusion

Spatial Test Pattern Design & Implementation turns geospatial QA from a reactive debugging exercise into a proactive engineering discipline. By binding each pattern to a pipeline stage, reading every threshold from an externalized tolerance policy, and gating merges on deterministic verdicts, teams eliminate silent spatial corruption before it reaches production. Paired with versioned synthetic fixtures, observable CI gates, and classification-driven governance, the pattern set delivers the reliability that mission-critical analytics, regulatory reporting, and real-time routing demand.

## Related

- [Raster and Grid Assertions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/)
- [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) — detecting and repairing invalid geometries before indexing.
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/) — type safety, CRS contracts, and ISO 19115 compliance.
- [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) — gap, overlap, and shared-boundary validation via DE-9IM.
- [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) — round-trip fidelity across Shapefile, GeoJSON, GeoParquet, and GPKG.
- [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) — chunked, concurrent validation at continental scale.
- [CI/CD Spatial Quality Gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/) — running these patterns as pre-merge and nightly gates on pinned runtimes.
- [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) — the parent architecture these patterns implement.
