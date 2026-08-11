---
title: "Scoping Rules for Map Data Validation"
description: "How to define deterministic validation scopes for spatial data — bounding extents, attribute schemas, CRS contracts and topology tolerances — as version-controlled config that keeps CI memory-safe and reproducible."
slug: scoping-rules-for-map-data-validation
type: guide
breadcrumb: "Scoping Rules"
datePublished: 2025-11-12
dateModified: 2026-06-25
mermaid: false
math: true
---
# Scoping Rules for Map Data Validation

Scoping rules are the deterministic boundaries that decide *which* spatial extents, attribute schemas, coordinate reference systems, and topology tolerances a validation run actually evaluates — and, just as importantly, which ones it skips. Without them, geospatial test suites drift toward full-dataset scans that exhaust runner memory, blur the line between a warning and a hard failure, and make CI results impossible to reproduce. As a foundational pattern within [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/), a scope is a versioned contract: it pins a bounding envelope, a list of required fields, an expected EPSG code, and a set of [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) so that every commit triggers bounded, memory-safe, configuration-driven verification rather than ad-hoc manual checks. This page covers the taxonomy of scope dimensions, runnable config-driven implementations in pytest and Great Expectations, their PostGIS counterparts, and the failure modes that quietly corrupt spatial pipelines when scopes are left implicit.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="114 0 522 500" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A feature batch passes through four ordered scope predicates. The CRS or SRID identity check runs first; a mismatch is a hard fail. Next, a feature outside the scope bounding box is skipped. Then a missing or over-null required field raises a warning. Finally a geometry outside the topology tolerance is a hard fail. A batch that passes every gate is marked in-scope and validated.">
  <rect class="svg-bg" x="114" y="0" width="522" height="500" fill="var(--bg)"/>
  <title>Ordered scope predicates and their typed gate outcomes</title>
  <desc>A vertical decision flow. The batch enters and meets four predicates in order: CRS or SRID identity (no routes to hard fail), inside scope bounding box (no routes to skip), required fields present within null ceiling (no routes to warn), and within topology tolerance (no routes to hard fail). Passing all four reaches an in-scope validated state. CRS is checked first because it gates every downstream geometric comparison.</desc>
  <g font-family="sans-serif" fill="currentColor">
    <!-- Entry -->
    <rect x="130" y="16" width="200" height="42" rx="8" stroke-width="1.5" fill="none"/>
    <text x="230" y="42" text-anchor="middle" font-size="12.5" font-weight="bold">Feature batch enters</text>
    <!-- Stage 1: CRS -->
    <rect x="130" y="86" width="200" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="230" y="110" text-anchor="middle" font-size="11.5" font-weight="bold">1 · CRS / SRID identity</text>
    <text x="230" y="128" text-anchor="middle" font-size="9.5" opacity="0.85">declared == expected EPSG?</text>
    <!-- Stage 2: extent -->
    <rect x="130" y="174" width="200" height="58" rx="8" stroke-width="1.5" fill="none"/>
    <text x="230" y="198" text-anchor="middle" font-size="11.5" font-weight="bold">2 · Inside scope bbox?</text>
    <text x="230" y="216" text-anchor="middle" font-size="9.5" opacity="0.85">containment + snap buffer</text>
    <!-- Stage 3: attributes -->
    <rect x="130" y="262" width="200" height="58" rx="8" stroke-width="1.5" fill="none"/>
    <text x="230" y="286" text-anchor="middle" font-size="11.5" font-weight="bold">3 · Required fields present?</text>
    <text x="230" y="304" text-anchor="middle" font-size="9.5" opacity="0.85">null-rate &#8804; ceiling</text>
    <!-- Stage 4: topology -->
    <rect x="130" y="350" width="200" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="230" y="374" text-anchor="middle" font-size="11.5" font-weight="bold">4 · Within topology tolerance?</text>
    <text x="230" y="392" text-anchor="middle" font-size="9.5" opacity="0.85">snap distance · sliver area</text>
    <!-- Final -->
    <rect x="130" y="438" width="200" height="46" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="230" y="466" text-anchor="middle" font-size="12.5" font-weight="bold">In-scope · validated</text>
  </g>
  <!-- Pass arrows (yes, downward) -->
  <g stroke="var(--brand, currentColor)" stroke-width="1.6">
    <line x1="230" y1="58" x2="230" y2="80"/>
    <line x1="230" y1="144" x2="230" y2="168"/>
    <line x1="230" y1="232" x2="230" y2="256"/>
    <line x1="230" y1="320" x2="230" y2="344"/>
    <line x1="230" y1="408" x2="230" y2="432"/>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="225,80 235,80 230,86"/>
      <polygon points="225,168 235,168 230,174"/>
      <polygon points="225,256 235,256 230,262"/>
      <polygon points="225,344 235,344 230,350"/>
      <polygon points="225,432 235,432 230,438"/>
    </g>
  </g>
  <g font-family="sans-serif" fill="currentColor" font-size="9" opacity="0.8">
    <text x="240" y="74">yes</text>
    <text x="240" y="162">yes</text>
    <text x="240" y="250">yes</text>
    <text x="240" y="338">yes</text>
    <text x="240" y="426">yes</text>
  </g>
  <!-- No branches to typed outcomes -->
  <g stroke="currentColor" stroke-width="1.4">
    <line x1="330" y1="115" x2="414" y2="115"/>
    <line x1="330" y1="203" x2="414" y2="203"/>
    <line x1="330" y1="291" x2="414" y2="291"/>
    <line x1="330" y1="379" x2="414" y2="379"/>
    <g fill="currentColor" stroke="none">
      <polygon points="414,110 414,120 420,115"/>
      <polygon points="414,198 414,208 420,203"/>
      <polygon points="414,286 414,296 420,291"/>
      <polygon points="414,374 414,384 420,379"/>
    </g>
  </g>
  <g font-family="sans-serif" fill="currentColor" font-size="9" opacity="0.8">
    <text x="368" y="109" text-anchor="middle">no</text>
    <text x="368" y="197" text-anchor="middle">no</text>
    <text x="368" y="285" text-anchor="middle">no</text>
    <text x="368" y="373" text-anchor="middle">no</text>
  </g>
  <!-- Outcome pills -->
  <g font-family="sans-serif" fill="currentColor">
    <rect x="420" y="95" width="200" height="40" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="520" y="119" text-anchor="middle" font-size="11" font-weight="bold">CRS mismatch → hard-fail</text>
    <rect x="420" y="183" width="200" height="40" rx="7" stroke-width="1.5" stroke-dasharray="4 3" fill="none"/>
    <text x="520" y="207" text-anchor="middle" font-size="11">Out of extent → skip</text>
    <rect x="420" y="271" width="200" height="40" rx="7" stroke-width="1.5" stroke-dasharray="4 3" fill="none"/>
    <text x="520" y="295" text-anchor="middle" font-size="11">Null over ceiling → warn</text>
    <rect x="420" y="359" width="200" height="40" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="520" y="383" text-anchor="middle" font-size="11" font-weight="bold">Gap / invalid → hard-fail</text>
  </g>
</svg>

## Scope Dimensions and Tolerance Strategy

A scope is never a single number; it is a small matrix of independent dimensions, each with its own tolerance strategy and CRS-unit sensitivity. Treating them as one undifferentiated "validation config" is the most common reason scopes become unmaintainable. The table below is the taxonomy this page builds on — every dimension maps to a distinct predicate and a distinct failure class.

| Scope dimension | Tolerance strategy | Typical threshold range | CRS-unit sensitivity |
| --- | --- | --- | --- |
| Spatial extent (bbox / clip mask) | Containment with snap buffer | `0` – `1e-4` (envelope buffer) | High — degrees vs metres |
| Coordinate precision | Relative epsilon on ordinates | `1e-9` – `1e-6` (deg), `1e-3` – `1e-2` (m) | High |
| Attribute completeness | Null-rate ceiling per field | `0%` – `5%` null tolerance | None |
| CRS / SRID contract | Exact EPSG match, axis-order aware | Exact (no tolerance) | N/A — identity check |
| Topology gaps / overlaps | Snap distance + sliver area | `1e-6` deg, `< 1 m²` sliver | High |
| Geometry validity | DE-9IM / OGC validity, boolean | Pass/fail (no tolerance) | None |

The decisive rule across every dimension is that floating-point ordinates are **never** compared with exact equality. Where a numeric comparison appears, bound it with a relative error tolerance keyed to the CRS unit:

$$\frac{\lvert v_{\text{computed}} - v_{\text{expected}}\rvert}{\lvert v_{\text{expected}}\rvert} < \varepsilon$$

A scope picks $\varepsilon$ to match the source data's acquisition accuracy — `1e-6` decimal degrees is roughly 0.1 m at the equator, while a projected dataset in metres might tolerate `0.01`. Mixing the two without converting is the classic unit-mismatch defect, so the CRS dimension is validated *first* and gates every geometric comparison downstream.

## Spatial Extent and Clip Scoping

The extent dimension answers "where does this run look?" It is expressed as a bounding box (or an arbitrary clip polygon) in a declared CRS, and it is applied *before* any expensive predicate runs so the validation set is materialised lazily. The predicate is containment with a small snap buffer to absorb digitising noise at the envelope edge:

```python
from shapely.geometry import box
from shapely import STRtree

scope_bbox = box(-3.30, 50.70, -3.45, 50.78)  # EPSG:4326, Exeter extent
tree = STRtree(features)                       # spatial index over candidate geoms
in_scope_idx = tree.query(scope_bbox, predicate="intersects")
```

Building the `STRtree` once and querying it with `predicate="intersects"` keeps the candidate set bounded — only geometries whose envelopes touch the scope are ever realised into memory. The same idea drives the database-side `WHERE ST_Intersects(geom, ST_MakeEnvelope(...))` filter shown later, and it is what makes scoping the entry point for the memory-safe execution model described in [Understanding the GIS Test Pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/), where cheap envelope filters run before any overlay or join.

## Attribute and Schema Scoping

Attribute scoping declares the required fields, their dtypes, and the maximum tolerated null rate per field. It is deliberately decoupled from geometry scoping so a topology failure can never mask a missing business attribute, and vice versa. A declarative fragment makes the contract auditable:

```yaml
attributes:
  required: [feature_id, land_use_code, last_surveyed]
  null_tolerance:
    land_use_code: 0.00   # never null
    last_surveyed: 0.05   # up to 5% null permitted
  domains:
    land_use_code: [residential, commercial, agricultural, water]
```

The null-rate ceiling is a relative threshold, not a boolean, because real survey data carries known, bounded gaps. The full taxonomy of these checks — and how attribute predicates differ from geometric ones — is set out in [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/); scoping rules simply decide *which* of those assertions fire for a given dataset tier.

## CRS and Topology Scoping

The CRS dimension is an identity check, not a tolerance check: the scope names an expected EPSG code, asserts axis order, and fails fast on any datum or authority mismatch before a single coordinate is compared. Because PROJ 6+ defaults to `always_xy` axis handling, the scope must declare the convention explicitly rather than inferring it.

```python
from pyproj import CRS

expected = CRS.from_epsg(27700)            # British National Grid, metres
declared = CRS.from_user_input(layer_crs)
assert declared == expected, f"CRS contract breach: {declared.to_epsg()} != 27700"
```

Topology scoping then layers snap distance and sliver-area limits on top of a valid CRS. A gap smaller than the snap distance is tolerated; a sliver polygon below the area floor is collapsed rather than flagged. Because both thresholds are in CRS units, an incorrect CRS makes every topology tolerance meaningless — which is why deterministic CRS gating is treated as its own discipline in [Automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/).

## Production-Grade Implementation in pytest

The reference implementation loads every threshold from config, never from a literal in the test body. This keeps strictness version-controlled and lets staging and production run the same harness with different scopes. The example uses Shapely 2.x and GeoPandas; tolerances arrive as a plain dict parsed from the YAML above.

```python
import json
import geopandas as gpd
import pytest
from pyproj import CRS
from shapely.geometry import box


def load_scope(path: str) -> dict:
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


@pytest.fixture(scope="session")
def scope() -> dict:
    return load_scope("scopes/exeter_parcels.json")


@pytest.fixture(scope="session")
def scoped_gdf(scope) -> gpd.GeoDataFrame:
    gdf = gpd.read_parquet("data/parcels.parquet")
    # 1. CRS contract — identity check, gates everything else.
    assert CRS.from_user_input(gdf.crs) == CRS.from_epsg(scope["epsg"])
    # 2. Spatial extent — lazy clip via spatial index, never a full scan.
    xmin, ymin, xmax, ymax = scope["bbox"]
    envelope = box(xmin, ymin, xmax, ymax)
    return gdf.iloc[list(gdf.sindex.query(envelope, predicate="intersects"))]


def test_attribute_completeness(scoped_gdf, scope):
    for field, max_null in scope["null_tolerance"].items():
        null_rate = scoped_gdf[field].isna().mean()
        assert null_rate <= max_null, f"{field}: {null_rate:.3f} > {max_null}"


def test_geometry_validity(scoped_gdf):
    invalid = scoped_gdf[~scoped_gdf.geometry.is_valid]
    assert invalid.empty, f"{len(invalid)} invalid geometries in scope"


def test_coordinate_precision(scoped_gdf, scope):
    eps = scope["coordinate_epsilon"]            # CRS-unit aware
    snapped = scoped_gdf.geometry.set_precision(eps)
    drift = scoped_gdf.geometry.hausdorff_distance(snapped)
    assert (drift <= eps).all(), "snap-to-grid drift exceeds scope epsilon"
```

For teams already standardised on Great Expectations 0.18+, the same scope drives a suite where each dimension becomes an expectation, so results land in the shared Data Docs alongside non-spatial checks:

```python
import great_expectations as gx

context = gx.get_context()
validator = context.sources.pandas_default.read_parquet("data/parcels.parquet")

validator.expect_column_values_to_not_be_null("land_use_code")
validator.expect_column_proportion_of_unique_values_to_be_between(
    "feature_id", min_value=1.0, max_value=1.0       # primary-key contract
)
validator.expect_column_values_to_be_in_set(
    "land_use_code", ["residential", "commercial", "agricultural", "water"]
)
validator.save_expectation_suite("exeter_parcels.scope")
```

## PostGIS and Database-Side Counterparts

When the data already lives in PostGIS, push the scope down to the server so the envelope filter runs against a GiST index instead of materialising rows in the runner. The SQL mirrors the Python predicates one-to-one — extent, validity, and CRS are all checked server-side:

```sql
-- Extent + validity scope, evaluated against the GiST index.
SELECT feature_id, ST_IsValidReason(geom) AS reason
FROM   parcels
WHERE  ST_Intersects(
         geom,
         ST_MakeEnvelope(-3.45, 50.70, -3.30, 50.78, 4326)
       )
  AND  NOT ST_IsValid(geom);

-- CRS / SRID contract — fails the gate if any row drifts from EPSG:27700.
SELECT count(*) AS srid_violations
FROM   parcels
WHERE  ST_SRID(geom) <> 27700;
```

Driving these from Python with `psycopg` keeps the threshold values bound as parameters rather than interpolated into the query string, which also closes the WKT/WKB injection surface that [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) treats as a first-class risk:

```python
import psycopg

with psycopg.connect(dsn) as conn:
    rows = conn.execute(
        """
        SELECT count(*) FROM parcels
        WHERE ST_SRID(geom) <> %(epsg)s
        """,
        {"epsg": 27700},
    ).fetchone()
assert rows[0] == 0, "SRID contract breach"
```

## Pipeline Integration

Scoping rules only pay off when they are wired into deterministic CI gates. The integration contract has three parts. First, **the scope file is version-controlled** next to the data contract, so a threshold change shows up in code review rather than silently in a runner. Second, **the runtime is pinned** — `libgeos`, `PROJ`, and `GDAL` are fixed to exact versions in the test image, because a PROJ minor bump can change axis handling and quietly move every coordinate. Third, **each scope dimension maps to a typed gate outcome**: extent and attribute breaches outside the merge-blocking tier may warn, while CRS and validity breaches always hard-fail.

```yaml
# .github/workflows/spatial-validation.yml (excerpt)
jobs:
  validate:
    runs-on: ubuntu-latest
    container: ghcr.io/org/geo-runner:gdal3.8-proj9.3-geos3.12
    steps:
      - uses: actions/checkout@v4
      - run: pytest tests/scopes/ --json-report --json-report-file=scope-report.json
      - run: python ci/emit_scope_metrics.py scope-report.json   # structured log → observability
```

The harness should serialise results as structured JSON — scope id, dimension, threshold, observed value, and outcome — so DevOps teams can track tolerance-violation rates over time. Synthetic fixtures that reproduce each scope without a live database come from [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/), which lets the gates run in seconds without downloading multi-gigabyte sources.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 882 168" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A six-stage scope pipeline. A commit carrying code and the scope file loads version-pinned scope config, then a lazy clip via the spatial index bounds the candidate set. Typed gates fire next: CRS and validity breaches hard-fail while extent and attribute breaches warn. Every result is written to a structured JSON log, and the gate outcome merges on green or blocks on red.">
  <rect class="svg-bg" x="0" y="0" width="882" height="168" fill="var(--bg)"/>
  <title>Scope rules wired into a deterministic CI pipeline</title>
  <desc>Left to right: commit, scope load from version-pinned config, lazy clip via spatial index, typed gates that hard-fail CRS and validity but warn on extent and attribute breaches, a structured JSON log of every dimension, and a final gate outcome that merges on green or blocks on red.</desc>
  <g font-family="sans-serif" fill="currentColor">
    <!-- 1 Commit -->
    <rect x="6" y="24" width="130" height="120" rx="8" stroke-width="1.5" fill="none"/>
    <text x="71" y="56" text-anchor="middle" font-size="12" font-weight="bold">Commit</text>
    <text x="71" y="84" text-anchor="middle" font-size="9.5" opacity="0.85">code + scope</text>
    <text x="71" y="100" text-anchor="middle" font-size="9.5" opacity="0.85">file together</text>
    <!-- 2 Scope load -->
    <rect x="154" y="24" width="130" height="120" rx="8" stroke-width="1.5" fill="none"/>
    <text x="219" y="56" text-anchor="middle" font-size="12" font-weight="bold">Scope load</text>
    <text x="219" y="84" text-anchor="middle" font-size="9.5" opacity="0.85">version-pinned</text>
    <text x="219" y="100" text-anchor="middle" font-size="9.5" opacity="0.85">bbox · epsg · tol</text>
    <!-- 3 Lazy clip -->
    <rect x="302" y="24" width="130" height="120" rx="8" stroke-width="1.5" fill="none"/>
    <text x="367" y="56" text-anchor="middle" font-size="12" font-weight="bold">Lazy clip</text>
    <text x="367" y="84" text-anchor="middle" font-size="9.5" opacity="0.85">spatial index</text>
    <text x="367" y="100" text-anchor="middle" font-size="9.5" opacity="0.85">envelope filter</text>
    <!-- 4 Typed gates -->
    <rect x="450" y="24" width="130" height="120" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="515" y="50" text-anchor="middle" font-size="12" font-weight="bold">Typed gates</text>
    <text x="515" y="74" text-anchor="middle" font-size="9">CRS · validity</text>
    <text x="515" y="88" text-anchor="middle" font-size="9" font-weight="bold">hard-fail</text>
    <text x="515" y="110" text-anchor="middle" font-size="9">extent · attr</text>
    <text x="515" y="124" text-anchor="middle" font-size="9" font-weight="bold">warn</text>
    <!-- 5 Structured log -->
    <rect x="598" y="24" width="130" height="120" rx="8" stroke-width="1.5" fill="none"/>
    <text x="663" y="56" text-anchor="middle" font-size="12" font-weight="bold">Structured log</text>
    <text x="663" y="84" text-anchor="middle" font-size="9.5" opacity="0.85">JSON per dim</text>
    <text x="663" y="100" text-anchor="middle" font-size="9.5" opacity="0.85">threshold · observed</text>
    <!-- 6 Gate outcome -->
    <rect x="746" y="24" width="130" height="120" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="811" y="56" text-anchor="middle" font-size="12" font-weight="bold">Gate outcome</text>
    <text x="811" y="84" text-anchor="middle" font-size="9.5">green → merge</text>
    <text x="811" y="100" text-anchor="middle" font-size="9.5">red → block</text>
  </g>
  <!-- Connectors -->
  <g stroke="var(--brand, currentColor)" stroke-width="1.6">
    <line x1="136" y1="84" x2="152" y2="84"/>
    <line x1="284" y1="84" x2="300" y2="84"/>
    <line x1="432" y1="84" x2="448" y2="84"/>
    <line x1="580" y1="84" x2="596" y2="84"/>
    <line x1="728" y1="84" x2="744" y2="84"/>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="147,79 157,84 147,89"/>
      <polygon points="295,79 305,84 295,89"/>
      <polygon points="443,79 453,84 443,89"/>
      <polygon points="591,79 601,84 591,89"/>
      <polygon points="739,79 749,84 739,89"/>
    </g>
  </g>
</svg>

## Scope Escalation: When a Warning Should Become a Failure

A scope definition that never changes is a scope definition nobody trusts. Real datasets drift, new producers arrive, and a rule that was advisory during onboarding has to become blocking once the data is load-bearing. Handling that transition explicitly — rather than by an engineer quietly flipping a boolean — is what keeps scoping rules credible.

The mechanism is a severity ladder attached to each rule, with a documented promotion criterion. A rule enters at **observe**, where breaches are counted and logged but never fail a build. Once the breach rate is stable and understood it moves to **warn**, where it annotates the merge request. Only when the owning team has committed to the contract does it become **block**. Every promotion is a pull request against the scope file, which means it carries a reviewer, a date, and a reason.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A three-stage severity ladder for scope rules with explicit promotion criteria. A rule enters at observe, where breaches are counted and logged only. It is promoted to warn once the breach rate has been stable for two weeks and the cause is understood, at which point it annotates the merge request. It is promoted to block once the producing team has accepted the contract and the backlog of existing breaches has been cleared, at which point it fails the build. A demotion path returns a rule to observe when a breach turns out to be a legitimate data change rather than a defect.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Severity ladder and promotion criteria for a scope rule</title>
  <desc>Three stages left to right. Observe: breaches are counted and written to the structured log, nothing fails, and the rule is new or its breach rate is not yet understood. Warn: the rule annotates the merge request with a comment, entered once the breach rate has been stable for about two weeks and the cause is known. Block: the rule fails the build, entered only after the producing team accepts the contract and the existing breach backlog is cleared. A dashed return path runs from block back to observe, used when a breach turns out to be a legitimate data change rather than a defect, so demotion is as explicit as promotion.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="60" width="216" height="76" rx="9" stroke-width="1.5"/>
    <text x="116" y="86" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">observe</text>
    <text x="116" y="106" text-anchor="middle" font-size="10" fill="currentColor">count + log the breach</text>
    <text x="116" y="122" text-anchor="middle" font-size="10" fill="currentColor">build never fails</text>
    <rect x="292" y="60" width="216" height="76" rx="9" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="400" y="86" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">warn</text>
    <text x="400" y="106" text-anchor="middle" font-size="10" fill="currentColor">annotate the merge request</text>
    <text x="400" y="122" text-anchor="middle" font-size="10" fill="currentColor">visible, still not blocking</text>
    <rect x="576" y="60" width="216" height="76" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="684" y="86" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">block</text>
    <text x="684" y="106" text-anchor="middle" font-size="10" fill="currentColor">fails the build</text>
    <text x="684" y="122" text-anchor="middle" font-size="10" fill="currentColor">contract is now load-bearing</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="224" y1="98" x2="286" y2="98"/><polygon points="281,93 291,98 281,103" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="508" y1="98" x2="570" y2="98"/><polygon points="565,93 575,98 565,103" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="255" y="46" text-anchor="middle" font-size="9.5" fill="currentColor">breach rate stable</text>
    <text x="255" y="34" text-anchor="middle" font-size="9.5" fill="currentColor">~2 weeks · cause known</text>
    <text x="539" y="46" text-anchor="middle" font-size="9.5" fill="currentColor">producer accepts contract</text>
    <text x="539" y="34" text-anchor="middle" font-size="9.5" fill="currentColor">backlog cleared</text>
    <path d="M684 136 C 684 186, 116 186, 116 140" stroke-width="1.4" stroke-dasharray="5 4"/>
    <polygon points="111,144 121,144 116,136" fill="currentColor" stroke="none"/>
    <text x="400" y="204" text-anchor="middle" font-size="10" fill="currentColor">demotion — the breach was a legitimate data change, not a defect</text>
    <line x1="8" y1="226" x2="792" y2="226" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="246" font-size="10.5" fill="currentColor">Every arrow is a pull request against the scope file, so each severity change carries a reviewer, a date and a stated reason —</text>
    <text x="8" y="262" font-size="10.5" fill="currentColor">which is what stops a blocking rule from being disabled at 2 a.m. and never re-enabled.</text>
  </g>
</svg>

The demotion path matters as much as the promotion path. Without it, the only way to unblock a pipeline when a legitimate data change trips a rule is to disable the rule, and rules disabled under pressure are rarely re-enabled. An explicit demotion — reviewed, dated, and recorded in the same file — keeps the scope honest while still letting work proceed.

Two questions decide where a new rule enters the ladder. Does a breach today indicate a defect, or merely something you have not measured before? A rule whose breach rate is unknown always enters at observe, because promoting it straight to block converts every pre-existing data quirk into a blocked merge on the day it ships, and the predictable response is to disable it. Second, can the person whose commit trips the rule actually fix the breach? If the answer is no — the data is produced elsewhere and arrives on a schedule you do not control — the rule belongs at warn indefinitely, with the alerting pointed at the producing team rather than at the merge queue.

One practical detail: severity belongs to the *rule and dataset pair*, not to the rule alone. The same required-field rule may sensibly block on cadastral data and merely observe on an experimental layer. Encoding severity per pair is what allows a single scope file to serve datasets at very different levels of maturity without either over-gating the new one or under-gating the regulated one.

## Frequently Asked Questions

### How granular should a scope definition be?

Granular enough that a breach names one rule and one dataset, and no more. A scope file that fails with "validation failed for the road network" forces an engineer to re-run locally to find out what happened; one that fails with "required field `surface_type` null in 4.1 per cent of features, budget 1 per cent" is actionable from the log line alone. Beyond that, extra granularity mostly adds maintenance.

### Should the scope file live with the data or with the pipeline?

With the pipeline, and versioned alongside it. The scope is a statement about what this pipeline requires of its inputs, so it must change in the same commit as the code that depends on it. Storing it with the data separates the contract from the consumer and makes it possible for the two to disagree silently.

### What belongs in scope versus in the schema?

The schema states what is structurally possible; the scope states what this pipeline will accept. A field that is nullable in the schema may be non-nullable in scope because your transformation divides by it. Keeping the two separate prevents the common failure where a schema is tightened to satisfy one consumer and immediately breaks another.

### How do you scope a dataset that legitimately crosses several CRSs?

Scope per partition rather than per dataset, and make the partition key explicit. A national dataset split across UTM zones has a different valid extent and a different tolerance budget in each zone, so a single bounding box is either too loose everywhere or wrong at the edges. Declaring the partitions makes the zone boundary a tested case instead of an accident.

### Is it worth scoping data you do not own?

Yes — that is the case where scoping pays most. You cannot fix a producer's data, but you can decide precisely what you will accept, detect the moment it changes, and attribute the failure correctly. Without a scope, an upstream change surfaces as a mysterious downstream defect days later.

## Common Failure Modes and Gotchas

1. **CRS checked last, or not at all.** If extent and topology tolerances are evaluated before the SRID contract, a dataset in the wrong CRS produces tolerances measured in the wrong unit — a `0.01` metre snap distance applied to decimal degrees silently passes everything. Always gate CRS first.
2. **Exact-equality coordinate comparisons.** Comparing ordinates with `==` instead of a relative epsilon fails on bit-level round-trip drift through WKB or GeoParquet. Use `set_precision` plus a Hausdorff bound keyed to the scope epsilon.
3. **Envelope filter without a snap buffer.** Features that touch the scope boundary are dropped or double-counted when the envelope has zero buffer. A small `1e-4` buffer absorbs digitising noise at the edge.
4. **Sliver polygons below the area floor flagged as topology errors.** Snap-to-grid operations create zero- or near-zero-area slivers; scoping must collapse them rather than hard-fail, or every run drowns in false positives.
5. **Anti-meridian and polar extents.** A bbox spanning ±180° longitude wraps incorrectly under naive containment, and polar CRSs distort area thresholds. Scopes covering these regions need an explicit wrap-aware envelope and projected-area validation.
6. **Unpinned `PROJ`/`GEOS` in the runner.** A floating dependency version changes axis order or topology snapping between runs, breaking the reproducibility the whole scoping discipline exists to guarantee. Pin the container.

## Conclusion

Scoping rules convert geospatial validation from an unpredictable, memory-heavy scan into a deterministic, pipeline-native contract: a versioned matrix of extent, attribute, CRS, and topology dimensions, each with an explicit tolerance and a typed gate outcome. Get the CRS identity check, the relative-epsilon comparisons, and the lazy index-driven clip right, and the result is faster CI, bounded memory, and spatial data that fails before it ever reaches production. For the wider architecture these scopes plug into — fixtures, the test pyramid, and CI gating — return to [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/).

## Related

- [Understanding the GIS Test Pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) — where scoped checks sit in the validation hierarchy.
- [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) — the predicate taxonomy a scope selects from.
- [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) — restricting scopes to sanitised, non-sensitive extents.
- [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) — synthetic fixtures that reproduce each scope.
- [Automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/) — the deterministic CRS gate this page's contract depends on.
