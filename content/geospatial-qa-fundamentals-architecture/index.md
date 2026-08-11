---
title: "Geospatial QA Fundamentals & Architecture"
description: "The engineering discipline for validating spatial data pipelines — CRS transformations, topology enforcement, tolerance policy, fixtures, CI/CD gates and security for production-grade geospatial QA."
slug: geospatial-qa-fundamentals-architecture
type: overview
breadcrumb: "QA Fundamentals & Architecture"
datePublished: 2025-11-12
dateModified: 2026-08-10
mermaid: false
math: true
---
# Geospatial QA Fundamentals & Architecture

Geospatial QA Fundamentals & Architecture defines the engineering discipline required to validate spatial data pipelines, coordinate transformations, topology enforcement, and geospatial service contracts at production scale. It is the foundation the rest of this site builds on: the companion bodies of work on [spatial test pattern design](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/) and [test data generation and mocking](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) both assume the architecture described here is already in place. Unlike traditional software testing, spatial validation must account for floating-point drift, coordinate reference system (CRS) transformations, topology snapping thresholds, and the non-deterministic ordering of spatial indexes. A mature architecture treats spatial QA not as an afterthought, but as a deterministic, CI-gated pipeline component that enforces precision boundaries, validates geometric integrity, and prevents regression across ingestion, transformation, and serving layers. Establishing a robust testing hierarchy early ensures that validation scales alongside data volume and complexity, as outlined in [Understanding the GIS Test Pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/).

## What This Discipline Covers

Spatial QA sits between three production concerns that traditional test suites rarely touch at once: numerical correctness (does a transformed coordinate land where it should, within a stated tolerance), structural correctness (is the geometry valid under the OGC Simple Features and DE-9IM models), and contract correctness (does the data conform to the schema, CRS, and unit conventions every downstream consumer expects). Everything in this architecture exists to make those three properties *deterministic and observable* — reproducible across runners, measurable as metrics, and enforced before merge rather than discovered in production. The sections below walk the same arc a senior engineer follows when building a spatial validation feature: pipeline shape, then precision policy, then fixtures, then CI/CD wiring, then security and governance.

## Core Pipeline Architecture

Production-grade spatial QA requires a decoupled, environment-parity architecture. Test environments must mirror production CRS configurations, spatial index implementations (e.g., R-tree, Quadtree, GiST), and database extensions (PostGIS, SpatiaLite). The pipeline is partitioned into explicit stages so that failure domains stay isolated and stages can run in parallel; each stage maps onto a body of detailed guidance elsewhere on this site:

1. **Schema & Contract Validation** — enforce GeoJSON/Parquet/Shapefile schemas, required geometry types, and attribute constraints before any spatial operation executes. The cross-format dimension of this is covered in depth under [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/), and attribute-level rules under [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/).
2. **Geometric Integrity Checks** — validate ring orientation, self-intersections, duplicate vertices, and topology violations using deterministic predicates, the subject of [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) and [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/).
3. **Transformation & Projection Verification** — assert that CRS conversions preserve area and length within defined tolerances and that datum shifts introduce no systematic drift.
4. **Service-Level Spatial Validation** — verify tile generation, spatial joins, buffer operations, and routing outputs against baseline fixtures.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 130" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four-stage spatial QA pipeline: schema and contract validation, geometric integrity checks, transformation and projection verification, and service-level spatial validation, each isolated as its own failure domain.">
  <rect class="svg-bg" x="0" y="0" width="780" height="130" fill="var(--bg)"/>
  <title>Core spatial QA pipeline stages</title>
  <desc>A left-to-right flow of four decoupled stages. Stage one validates schema and contract (type, CRS, attributes); stage two checks geometric integrity (rings, self-intersections, slivers); stage three verifies transformation and projection (datum, axis order, units); stage four runs service-level spatial validation (tiles, joins, buffers). Each stage feeds the next.</desc>
  <!-- Stage A -->
  <rect x="8" y="20" width="168" height="90" rx="8" stroke-width="1.5"/>
  <text x="92" y="50" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">1 · Schema &amp;</text>
  <text x="92" y="68" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">contract validation</text>
  <text x="92" y="92" text-anchor="middle" font-family="sans-serif" font-size="10" fill="currentColor">type · CRS · attributes</text>
  <!-- Stage B -->
  <rect x="200" y="20" width="168" height="90" rx="8" stroke-width="1.5"/>
  <text x="284" y="50" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">2 · Geometric</text>
  <text x="284" y="68" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">integrity checks</text>
  <text x="284" y="92" text-anchor="middle" font-family="sans-serif" font-size="10" fill="currentColor">rings · self-int · slivers</text>
  <!-- Stage C -->
  <rect x="392" y="20" width="168" height="90" rx="8" stroke-width="1.5"/>
  <text x="476" y="50" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">3 · Transform &amp;</text>
  <text x="476" y="68" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">projection verify</text>
  <text x="476" y="92" text-anchor="middle" font-family="sans-serif" font-size="10" fill="currentColor">datum · axis · units</text>
  <!-- Stage D -->
  <rect x="584" y="20" width="168" height="90" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
  <text x="668" y="50" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">4 · Service-level</text>
  <text x="668" y="68" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="bold" fill="currentColor">spatial validation</text>
  <text x="668" y="92" text-anchor="middle" font-family="sans-serif" font-size="10" fill="currentColor">tiles · joins · buffers</text>
  <!-- Arrows -->
  <g stroke="var(--brand, currentColor)" stroke-width="1.6">
    <line x1="176" y1="65" x2="198" y2="65"/>
    <polygon points="193,60 203,65 193,70" fill="var(--brand, currentColor)" stroke="none"/>
    <line x1="368" y1="65" x2="390" y2="65"/>
    <polygon points="385,60 395,65 385,70" fill="var(--brand, currentColor)" stroke="none"/>
    <line x1="560" y1="65" x2="582" y2="65"/>
    <polygon points="577,60 587,65 577,70" fill="var(--brand, currentColor)" stroke="none"/>
  </g>
</svg>

Each stage must be idempotent, stateless where possible, and instrumented with structured logging that captures geometry hashes, CRS metadata, and execution timestamps. Orchestration should leverage [containerized spatial runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) (GDAL/OGR, GEOS, PROJ) pinned to exact versions to eliminate environment-induced variance. When implementing the checks inside each stage, engineers select the appropriate [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) to match the operational context — a schema-stage assertion is cheap and exact, whereas a service-stage assertion is tolerance-bounded and fixture-anchored.

The decoupling matters because spatial operations are *order-sensitive in non-obvious ways*. A reprojection applied before a `ST_MakeValid` repair produces different vertices than the reverse order; a spatial join executed against an R-tree returns rows in a different sequence than the same join against a GiST index. Pinning stage order, library versions, and index type is what converts an inherently non-deterministic stack into a reproducible test target.

| Stage | Primary failure mode it catches | Typical engine | Cost profile |
|-------|---------------------------------|----------------|--------------|
| Schema & contract | Wrong geometry type, missing attribute, declared-vs-actual CRS mismatch | fiona / pyogrio, jsonschema | Cheap, runs on every commit |
| Geometric integrity | Self-intersection, unclosed ring, sliver, duplicate vertex | Shapely 2.x / GEOS | Moderate |
| Transformation & projection | Datum drift, axis-order swap, unit confusion | pyproj / PROJ | Moderate |
| Service-level | Tile seams, wrong join cardinality, buffer regression | PostGIS, tile server | Expensive, nightly |

## Precision, Tolerance, and CRS Determinism

Floating-point arithmetic in spatial engines introduces unavoidable precision loss, so production QA must define explicit tolerance thresholds rather than relying on exact equality. The first geometric assertion you write should already reference a documented tolerance value — see [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) for the full taxonomy. Tolerance handling is contextual and mathematically explicit:

- **Topological snapping tolerance** — a minimum vertex separation (e.g., `1e-6` degrees or `0.01` meters) for `ST_SnapToGrid`, `ST_MakeValid`, or `shapely.make_valid` operations.
- **Distance/area tolerance** — a relative error bound for metric calculations across projections:

$$\frac{\lvert v_{\text{computed}} - v_{\text{expected}}\rvert}{\lvert v_{\text{expected}}\rvert} < \varepsilon$$

- **Shape similarity** — for geometries that should match after a round-trip or repair, bound the directed Hausdorff distance between vertex sets $A$ and $B$:

$$d_H(A, B) = \max\Big(\sup_{a \in A} \inf_{b \in B} \lVert a - b\rVert,\ \sup_{b \in B} \inf_{a \in A} \lVert a - b\rVert\Big) \le \tau$$

- **CRS transformation drift** — validate that round-trip projections (e.g., EPSG:4326 → EPSG:3857 → EPSG:4326) stay within sub-centimeter thresholds for cadastral data, or within survey-grade limits for operational datasets.

The single most common defect at this layer is **unit confusion**: a tolerance of `0.01` is one centimetre in a metric projection but roughly one kilometre when applied to decimal degrees in EPSG:4326. Every tolerance constant must therefore carry its CRS unit, and assertions must reject silently mixing geographic and projected coordinates.

| Data class | CRS family | Tolerance unit | Round-trip budget |
|------------|-----------|----------------|-------------------|
| Cadastral / survey | Projected (UTM, state plane) | metres | $\le 0.01$ m |
| Operational vector | Projected or Web Mercator | metres | $\le 1$ m |
| Global basemap | Geographic (EPSG:4326) | degrees | $\le 1\text{e-}6^{\circ}$ |
| Raster alignment | Projected, fixed pixel grid | pixels | $\le 0.5$ px |

Tolerance parameters must be externalized as version-controlled configuration artifacts, stored alongside infrastructure-as-code rather than hard-coded in test bodies. Authoritative transformation libraries such as [PROJ](https://proj.org/) provide consistent datum handling across environments, while database-level functions documented for [PostGIS spatial predicates](https://postgis.net/documentation/) should be benchmarked against a known tolerance matrix so that a PROJ or GEOS upgrade cannot silently shift results past the budget. Pin the PROJ data version (the EPSG database and grid shift files) explicitly — a transform that is correct under one PROJ grid release can drift by metres under another.

## Test Data Strategy & Fixture Management

Deterministic spatial QA cannot rely on production dumps because of PII constraints, volume, and non-deterministic state. Instead, teams maintain a curated fixture set that deliberately exercises the edge cases real data eventually hits: degenerate geometries, anti-meridian crossings, polar projections, empty geometries, and multi-part features with mixed Z/M coordinates. Synthetic generation should be parameterized to reproduce known failure modes — the programmatic approach to this is covered across [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/), with [synthetic vector data generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) and the worked example on [generating synthetic GeoJSON for edge-case testing](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/generating-synthetic-geojson-for-edge-case-testing/) as starting points, and [raster mocking techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) for gridded data. When the goal is to isolate spatial logic from external services entirely, [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) gives the structured patterns for stubbing PostGIS and tile backends.

A defensible fixture strategy rests on three rules. First, **every fixture is versioned and content-addressed** — hash the serialized geometry collection (WKB plus CRS plus attribute table) so a regression test provably runs against an identical spatial state across CI runs. Second, **edge cases are first-class, not afterthoughts**: the suite should contain at least one fixture per known failure class, named for the defect it provokes. Third, **fixtures declare their own CRS and units** so a test can never accidentally compare a metric fixture against a geographic expectation.

| Edge case | Why it breaks naïve tests | Minimum fixture to keep |
|-----------|---------------------------|-------------------------|
| Anti-meridian crossing | Geometry splits or wraps; bounding boxes invert | A polygon spanning ±180° longitude |
| Polar region | Web Mercator is undefined near the poles | A feature above 85° latitude |
| Degenerate geometry | Zero-area polygon, zero-length line | A collapsed ring and a repeated-vertex line |
| Empty geometry | Predicates return null, not false | A valid feature row with `GEOMETRYCOLLECTION EMPTY` |
| Mixed Z/M | Dimensionality silently dropped on write | A 3D multipolygon with M values |

These fixtures feed directly into the lower tiers of the [GIS test pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/): fast unit checks consume the small, hand-curated edge-case set, while integration and service tiers draw on larger generated collections.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 170" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Catalogue of five edge-case fixtures: anti-meridian crossing breaks bounding boxes, polar features break Web Mercator, degenerate geometries have zero area or length, empty geometries return null predicates, and mixed Z/M features lose dimensionality on write.">
  <rect class="svg-bg" x="0" y="0" width="780" height="170" fill="var(--bg)"/>
  <title>Edge-case fixture catalogue</title>
  <desc>Five labelled thumbnails. Anti-meridian: a polygon split across the plus-or-minus 180 degree line, bounding box inverts. Polar region: a feature above 85 degrees latitude where Web Mercator is undefined. Degenerate: a collapsed ring with zero area or length and a duplicate vertex. Empty: a valid row carrying GEOMETRYCOLLECTION EMPTY whose predicates return null. Mixed Z/M: a 3D feature whose extra dimensions are silently dropped on write. Each thumbnail names the predicate it breaks.</desc>
  <g font-family="sans-serif">
    <!-- Cell 1: anti-meridian -->
    <rect x="38" y="10" width="88" height="88" rx="6" stroke-width="1.2"/>
    <line x1="82" y1="14" x2="82" y2="94" stroke-width="1.2" stroke-dasharray="3 3"/>
    <rect x="56" y="44" width="20" height="22" stroke="var(--brand, currentColor)" stroke-width="1.4"/>
    <rect x="88" y="44" width="20" height="22" stroke="var(--brand, currentColor)" stroke-width="1.4"/>
    <text x="82" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Anti-meridian</text>
    <text x="82" y="134" text-anchor="middle" font-size="9.5" fill="currentColor">bbox inverts</text>
    <!-- Cell 2: polar -->
    <rect x="192" y="10" width="88" height="88" rx="6" stroke-width="1.2"/>
    <line x1="206" y1="32" x2="266" y2="32" stroke-width="1.1" stroke-dasharray="3 3"/>
    <circle cx="236" cy="60" r="24" stroke-width="1.4"/>
    <polygon points="236,40 246,52 226,52" stroke="var(--brand, currentColor)" stroke-width="1.4"/>
    <text x="270" y="29" text-anchor="end" font-size="8" fill="currentColor">85°</text>
    <text x="236" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Polar region</text>
    <text x="236" y="134" text-anchor="middle" font-size="9.5" fill="currentColor">Mercator undefined</text>
    <!-- Cell 3: degenerate -->
    <rect x="346" y="10" width="88" height="88" rx="6" stroke-width="1.2"/>
    <line x1="360" y1="60" x2="420" y2="60" stroke="var(--brand, currentColor)" stroke-width="1.6"/>
    <circle cx="360" cy="60" r="3" fill="currentColor" stroke="none"/>
    <circle cx="420" cy="60" r="3" fill="currentColor" stroke="none"/>
    <circle cx="392" cy="60" r="4.5" stroke="var(--brand, currentColor)" stroke-width="1.4"/>
    <text x="390" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Degenerate</text>
    <text x="390" y="134" text-anchor="middle" font-size="9.5" fill="currentColor">zero area / length</text>
    <!-- Cell 4: empty -->
    <rect x="500" y="10" width="88" height="88" rx="6" stroke-width="1.2"/>
    <rect x="516" y="30" width="56" height="48" rx="4" stroke-width="1.2" stroke-dasharray="4 3"/>
    <text x="544" y="64" text-anchor="middle" font-size="26" fill="currentColor">∅</text>
    <text x="544" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Empty geometry</text>
    <text x="544" y="134" text-anchor="middle" font-size="9.5" fill="currentColor">predicates → null</text>
    <!-- Cell 5: mixed Z/M -->
    <rect x="654" y="10" width="88" height="88" rx="6" stroke-width="1.2"/>
    <polygon points="682,58 718,58 712,76 676,76" stroke-width="1.3"/>
    <polygon points="688,38 724,38 718,56 682,56" stroke="var(--brand, currentColor)" stroke-width="1.3"/>
    <line x1="682" y1="58" x2="688" y2="38" stroke-width="1"/>
    <line x1="718" y1="58" x2="724" y2="38" stroke-width="1"/>
    <line x1="676" y1="76" x2="682" y2="56" stroke-width="1"/>
    <text x="698" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Mixed Z / M</text>
    <text x="698" y="134" text-anchor="middle" font-size="9.5" fill="currentColor">dim dropped on write</text>
  </g>
</svg>

## CI/CD Integration & Observability

Spatial validation belongs inside [CI/CD spatial quality gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/), not in a manual review step. The split that keeps pipelines fast is by cost: lightweight schema and topology checks run pre-merge on every push, while expensive spatial joins, raster alignment, and full CRS round-trip audits run on a nightly schedule against the larger generated fixtures. The asynchronous and large-dataset execution patterns that make the nightly tier tractable are detailed under [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/).

Observability is what turns a passing suite into a trustworthy one. Export validation outcomes as metrics — Prometheus counters for assertion pass/fail by stage, histograms for measured drift against the tolerance budget — so that *spatial accuracy itself becomes an SLO* rather than a binary build status. Pair the metrics with a structured log schema so any failure is reproducible from the log line alone:

| Field | Example | Purpose |
|-------|---------|---------|
| `stage` | `transformation` | Which pipeline stage emitted the event |
| `geometry_hash` | `sha256:9f2a…` | Content address of the input geometry |
| `crs_source` / `crs_target` | `EPSG:4326` / `EPSG:3857` | Transform under test |
| `tolerance` | `0.01 m` | Budget the assertion enforced |
| `measured_drift` | `0.004 m` | Actual deviation observed |
| `proj_version` / `geos_version` | `9.4.0` / `3.12.1` | Pinned engine versions for reproducibility |

The version fields are not optional. When a nightly job regresses, the first question is always "did an engine change?" — recording PROJ, GEOS, and GDAL versions in every log line answers it without re-running the pipeline.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 280" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two-lane CI/CD gate timeline: a pre-merge lane runs fast schema and topology checks on every push into a merge gate, while a nightly lane runs heavy spatial joins, raster alignment and CRS round-trip audits. Both lanes emit validation outcomes to a Prometheus and OTel metrics sink where spatial drift is tracked as an SLO.">
  <rect class="svg-bg" x="0" y="0" width="820" height="280" fill="var(--bg)"/>
  <title>CI/CD spatial QA gate timeline</title>
  <desc>The pre-merge lane runs on every push: a push triggers a fast schema and contract check, then a geometry and topology check, then a merge gate. The nightly lane runs on a schedule: heavy spatial joins, raster alignment, and a CRS round-trip audit against larger generated fixtures. The merge gate and the CRS audit both feed a metrics sink built on Prometheus and OTel, where measured drift against the tolerance budget becomes a service-level objective.</desc>
  <g font-family="sans-serif">
    <!-- Lane labels -->
    <text x="10" y="34" font-size="11" font-weight="bold" fill="currentColor">Pre-merge · every push</text>
    <text x="10" y="178" font-size="11" font-weight="bold" fill="currentColor">Nightly · scheduled</text>
    <line x1="10" y1="148" x2="690" y2="148" stroke-width="1" stroke-dasharray="2 4"/>
    <!-- Pre-merge lane -->
    <rect x="10" y="48" width="70" height="52" rx="26" stroke-width="1.4"/>
    <text x="45" y="78" text-anchor="middle" font-size="12" fill="currentColor">Push</text>
    <rect x="168" y="48" width="150" height="52" rx="8" stroke-width="1.4"/>
    <text x="243" y="72" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Schema &amp; contract</text>
    <text x="243" y="89" text-anchor="middle" font-size="9.5" fill="currentColor">cheap · exact</text>
    <rect x="350" y="48" width="150" height="52" rx="8" stroke-width="1.4"/>
    <text x="425" y="72" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Geometry &amp; topology</text>
    <text x="425" y="89" text-anchor="middle" font-size="9.5" fill="currentColor">deterministic predicates</text>
    <rect x="540" y="46" width="120" height="56" rx="28" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="600" y="79" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Merge ✓</text>
    <!-- Nightly lane -->
    <circle cx="48" cy="218" r="22" stroke-width="1.4"/>
    <line x1="48" y1="218" x2="48" y2="204" stroke-width="1.3"/>
    <line x1="48" y1="218" x2="59" y2="223" stroke-width="1.3"/>
    <rect x="168" y="192" width="146" height="52" rx="8" stroke-width="1.4"/>
    <text x="241" y="216" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Spatial joins</text>
    <text x="241" y="233" text-anchor="middle" font-size="9.5" fill="currentColor">cardinality · fixtures</text>
    <rect x="336" y="192" width="146" height="52" rx="8" stroke-width="1.4"/>
    <text x="409" y="216" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Raster alignment</text>
    <text x="409" y="233" text-anchor="middle" font-size="9.5" fill="currentColor">pixel grid · seams</text>
    <rect x="504" y="192" width="156" height="52" rx="8" stroke-width="1.4"/>
    <text x="582" y="216" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">CRS round-trip audit</text>
    <text x="582" y="233" text-anchor="middle" font-size="9.5" fill="currentColor">drift vs budget</text>
    <!-- Metrics sink -->
    <rect x="694" y="112" width="118" height="72" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="753" y="138" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Metrics sink</text>
    <text x="753" y="155" text-anchor="middle" font-size="10" fill="currentColor">Prometheus · OTel</text>
    <text x="753" y="170" text-anchor="middle" font-size="10" fill="currentColor">drift = SLO</text>
    <!-- Flow arrows -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="80" y1="74" x2="166" y2="74"/>
      <polygon points="161,69 171,74 161,79" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="318" y1="74" x2="348" y2="74"/>
      <polygon points="343,69 353,74 343,79" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="500" y1="74" x2="538" y2="74"/>
      <polygon points="533,69 543,74 533,79" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="70" y1="218" x2="166" y2="218"/>
      <polygon points="161,213 171,218 161,223" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="314" y1="218" x2="334" y2="218"/>
      <polygon points="329,213 339,218 329,223" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="482" y1="218" x2="502" y2="218"/>
      <polygon points="497,213 507,218 497,223" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <!-- Emit to metrics sink -->
    <g stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 3">
      <path d="M660 74 C 690 74, 700 120, 718 138" fill="none"/>
      <path d="M660 210 C 694 196, 700 180, 716 172" fill="none"/>
    </g>
    <polygon points="713,133 721,141 711,143" fill="currentColor" stroke="none"/>
    <polygon points="711,167 721,170 715,179" fill="currentColor" stroke="none"/>
  </g>
</svg>

## Coordinate Reference System Testing as a First-Class Layer

Of the four pipeline stages, transformation and projection verification is the one teams most often fold into "geometry checks" — and it is the one that fails most expensively, because a CRS defect is *systematic*. A self-intersecting polygon corrupts one feature; a datum applied without its grid shift file moves every feature in the dataset by the same one-to-two metres, which no per-feature validity predicate will ever flag. That asymmetry is why [coordinate reference system testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) deserves its own family of assertions rather than a line inside the geometry suite.

Three distinct properties have to be asserted separately, because each fails independently of the others:

- **Identity** — the CRS the data *declares* matches the CRS the data actually *uses*. A GeoPackage whose `srs_id` says EPSG:27700 while its coordinates are plainly in degrees is a contract failure that no numerical tolerance detects. Compare `gdf.crs.to_epsg()` against the value in the pipeline manifest and fail on mismatch.
- **Fidelity** — a forward transform followed by its inverse returns the original coordinate within the round-trip budget from the tolerance table above. This catches missing grid files, wrong pipeline selection when several transformation paths exist between two datums, and axis-order swaps that cancel out under one direction but not the other.
- **Authority** — the transformation actually chosen by PROJ is the one the organisation intends. PROJ frequently offers multiple operations between a datum pair with accuracies from 0.01 m to 5 m, and it picks by internal ranking. Pinning the operation by name, or asserting on the reported accuracy, is the difference between a reproducible pipeline and one that silently improves — or degrades — when the runner's PROJ data package is bumped.

The fidelity property is the one worth writing maths for. If $T$ is the forward transformation and $T^{-1}$ its inverse, the round-trip residual for a coordinate $p$ is

$$r(p) = \lVert T^{-1}(T(p)) - p \rVert$$

and the gate asserts $\max_{p \in P} r(p) \le \tau$ over a fixture set $P$ chosen to span the CRS domain — not a single centroid. A round-trip that is exact at the projection's origin can drift by metres at the edge of the zone, so the fixture set must include corner cases at the extremes of the valid area, immediately outside it, and across any zone boundary the data crosses.

The point of testing all three properties together is that they degrade in different directions. Identity failures are loud and cheap to catch. Fidelity failures are quiet and expensive. Authority failures are invisible until an upgrade changes the answer — which is precisely the class of regression that version-pinning the engine, and recording `proj_version` in the structured log, exists to make visible.

## Choosing Where a Check Runs

Every assertion in this architecture can usually be expressed in at least two places: in-process against a `GeoDataFrame`, or server-side as SQL against PostGIS. The choice is not stylistic. It determines what the test can prove, how fast it runs, and whether it is testing your logic or the database's.

Push a check **into the database** when the production code path also runs in the database. A topology rule enforced at serving time by `ST_Relate` should be tested by `ST_Relate`, because GEOS-in-PostGIS and GEOS-in-Shapely can differ at boundary-touching cases even at the same version. Testing the rule in Python then shipping it as SQL tests a translation, not the artefact. Database-side checks also win decisively on volume: an exclusion constraint evaluated over a GiST index touches a fraction of the rows that a Python loop would materialise.

Keep a check **in-process** when it is a unit-level property of your own transformation code, when it needs to run before anything is persisted, or when the failure needs rich diagnostics. `explain_validity` returning `Self-intersection[12.0 4.5]` into a pytest assertion message is far more actionable than a constraint violation with a row id. In-process checks are also the only option in the pre-merge lane if standing up a database service would dominate the job's runtime.

| Property under test | Run it | Why |
|---------------------|--------|-----|
| Schema and declared CRS | In-process | No spatial engine needed; fails in milliseconds |
| Per-feature validity | In-process | Needs the diagnostic string, not just a boolean |
| Adjacency, gaps, overlaps across a layer | Database | Set-level predicate over an index; Python is quadratic |
| Join cardinality and result ordering | Database | The index implementation is part of what is under test |
| Transformation round-trip drift | In-process | Depends on the PROJ build the application uses |
| Serving-tier contract (tiles, extents) | Service-level | Only an end-to-end call exercises the real stack |

The cost of getting this wrong is a suite that is green and meaningless. The most common instance is a topology rule verified in Shapely, deployed as a PostGIS constraint, and never once exercised against the engine that enforces it in production.

## Failure Taxonomy and Triage

A mature spatial suite is judged less by how many defects it catches than by how quickly an engineer can classify the ones it reports. Spatial failures fall into four families, and each has a different first move.

**Contract failures** — wrong geometry type, missing attribute, declared-versus-actual CRS mismatch. These are deterministic, cheap, and always the data producer's problem. Triage is a one-line diff between the manifest and the file's metadata; there is nothing to reproduce.

**Structural failures** — invalid rings, self-intersections, slivers, disconnected interiors. Deterministic given a fixed engine, but the failing feature must be captured as an artefact or the report is unusable. A suite that reports "412 invalid geometries" without emitting the offending WKB has not finished its job; a suite that uploads a quarantine GeoPackage lets an engineer open the failure in a desktop GIS in under a minute.

**Numerical failures** — drift beyond the tolerance budget, precision collapse, area or length deltas after reprojection. These are the ones that provoke the wrong reaction. The instinct is to widen the tolerance until the suite is green; the correct move is to determine whether the drift is *systematic* (a constant offset, meaning a transformation or datum problem) or *distributed* (proportional to coordinate magnitude, meaning a precision problem). Plotting the residual against position separates the two immediately, and only the second is ever legitimately addressed by adjusting a threshold.

**Environmental failures** — the same input producing different output on a different runner. Always an unpinned dependency: a GEOS minor version, a PROJ data package, a GDAL driver default, or an unordered result set that happened to be stable locally. These are the only failures where the correct first action is to compare engine versions rather than look at the data at all, which is why every structured log line carries them.

The practical consequence for architecture is that the four families need different retention policies. Contract and environmental failures need only the log line. Structural failures need the geometry artefact. Numerical failures need the *distribution* of residuals, not a single worst value — a check that records only the maximum drift throws away the one signal that tells an engineer which of the two numerical causes they are looking at.

## Security & Governance

Spatial pipelines routinely handle sensitive location intelligence, so the QA layer inherits real security obligations. Untrusted WKT/WKB and GeoJSON payloads are an injection surface: a crafted geometry string can carry malformed coordinates that trigger pathological engine behaviour, or — when concatenated into SQL — enable spatial injection. The defensive patterns for parameterizing geometry inputs, redacting coordinate-level PII, and recording audit trails are the subject of [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/); the core rule is that validation workflows must never echo raw coordinates into logs or error messages, since a single point can re-identify an individual.

Governance is the other half: not every dataset warrants identical rigor. Cadastral boundaries, routing networks, and environmental raster layers demand distinct validation profiles, and over-validating low-stakes data is as wasteful as under-validating regulated data. Teams should implement dynamic validation scopes that adjust the tolerance matrix, predicate complexity, and index-verification depth by data classification and downstream consumption, following [Scoping Rules for Map Data Validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/).

| Data classification | Validation depth | Tolerance posture | Access control |
|---------------------|------------------|-------------------|----------------|
| Public basemap | Schema + basic topology | Relaxed (degrees) | Open read |
| Operational routing | Full topology + service-level | Metric, 1 m budget | Role-scoped |
| Cadastral / regulated | Full + CRS round-trip audit | Survey-grade, ≤1 cm | Audited, least-privilege |
| Coordinate-level PII | Full + redaction checks | Survey-grade | Audited, redaction-gated |

Scoping in this way keeps the heavy gates aimed at the data that justifies them, which is what prevents QA from becoming the bottleneck that teams route around.

## Frequently Asked Questions

### Where should tolerance values actually live?

In a version-controlled configuration file that both the pipeline and the test suite read — never as literals in test bodies. The file should express each threshold with its CRS unit and the data class it applies to, so a reviewer can see at a glance that a cadastral budget is in centimetres and a basemap budget is in degrees. Keeping it beside the infrastructure definitions means a tolerance change goes through the same review as a schema change, which is the intent: widening a threshold is a product decision, not a test fix.

### How many fixtures does a spatial suite actually need?

Fewer than most teams assume, provided each one is chosen for a defect class rather than for realism. A suite with one fixture per failure mode — anti-meridian, polar, degenerate, empty, mixed dimensionality, invalid ring, duplicate identifier — plus one representative production-shaped extract will catch more regressions than a hundred sampled real-world files, because sampled data contains only the defects that survived upstream cleaning. Realism belongs in the nightly tier; the pre-merge tier wants pathology.

### Should validation run before or after the transformation stage?

Both, and they are different checks. Validating before catches producer defects while the input is still attributable to its source. Validating after catches defects the pipeline itself introduced, which is the only way to distinguish "bad data arrived" from "we broke it". Running only the post-transform check is the more common mistake and it makes every failure look like your own bug.

### What makes a spatial test flaky, and how is that different from a normal flaky test?

Almost always non-determinism in ordering or in engine version rather than in timing. A spatial join returns rows in index order, so the same query against an R-tree and a GiST index yields the same set in a different sequence; an assertion that compares serialised output rather than sets fails intermittently as the planner changes its mind. The fix is to compare sets or to sort explicitly by a stable key, never to add a retry.

### Is it worth testing against more than one GEOS or PROJ version?

Yes, but as a scheduled matrix rather than on every commit. Pin one version for the pre-merge lane so that lane is fast and reproducible, and run a nightly matrix across the versions you plan to upgrade into. That arrangement surfaces engine-driven changes as a dedicated, expected signal instead of as a mysterious failure on the day someone rebuilds the image.

### How do you keep validation from becoming the pipeline bottleneck?

By scoping depth to data classification and by splitting the suite on cost rather than on subject. Public basemap tiles do not need a survey-grade round-trip audit; regulated cadastral data does. Once the classification drives the profile, the expensive checks run against a small fraction of the volume, and the pre-merge lane stays in the seconds-to-low-minutes range where engineers will actually keep it.

## Conclusion

Geospatial QA is a foundational engineering discipline that bridges data science, platform reliability, and spatial mathematics. By treating coordinate transformations, topology enforcement, and service contracts as first-class pipeline components — each with explicit tolerances, versioned fixtures, observable metrics, and a security boundary — teams eliminate silent spatial regressions, guarantee metric consistency across projections, and scale validation alongside production workloads. The architecture here is the deterministic, observable, and secure base on which every specific assertion type, test pattern, and data-generation strategy elsewhere on this site is built.

## Related

- [Understanding the GIS Test Pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) — how to layer fast unit checks under heavier integration and service validation.
- [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) — the taxonomy of predicates and tolerance strategies referenced throughout this architecture.
- [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) — isolating spatial logic from PostGIS and tile backends.
- [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) — injection prevention, PII redaction, and audit trails.
- [Scoping Rules for Map Data Validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/) — matching validation depth to data classification.
- [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/) — the companion body of work on geometry, topology, and parity test patterns.
- [Coordinate Reference System Testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) — asserting CRS identity, round-trip fidelity, and transformation authority.
- [CI/CD Spatial Quality Gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/) — wiring these checks into GitHub Actions and GitLab gates on pinned runtimes.
