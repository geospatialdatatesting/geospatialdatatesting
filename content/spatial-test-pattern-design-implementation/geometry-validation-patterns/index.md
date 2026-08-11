---
title: "Geometry Validation Patterns"
description: "A practitioner reference for geometry validation patterns in spatial pipelines — validity, ring orientation, sliver and precision checks with version-correct Shapely 2.x, PostGIS counterparts, tolerance config, CI wiring and failure modes."
slug: geometry-validation-patterns
type: guide
breadcrumb: "Geometry Validation Patterns"
datePublished: 2025-11-18
dateModified: 2026-06-25
mermaid: false
math: true
---
# Geometry Validation Patterns

A geometry validation pattern is a reusable, deterministic check that interrogates one structural property of a spatial feature — its validity, ring closure, orientation, precision, or minimum size — and returns a pass/fail verdict under an explicit tolerance model. These patterns matter because geometric corruption is silent: a polygon can be byte-identical to its source yet self-intersecting, a feature can satisfy its schema yet carry a sub-millimetre sliver that breaks every spatial index downstream, and a reprojected ring can collapse to fewer vertices than the OGC model permits. This page sits directly beneath [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/), the implementation layer of the [core geospatial QA architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/), and catalogues the geometry-level patterns that form the first hard gate before topology, attribute, or service checks run. It is written for GIS QA engineers, data engineers, Python developers, and platform teams who need geometry checks that behave identically on a laptop and a constrained CI runner.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 276" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Taxonomy tree of geometry validation patterns. The root splits into three families. Structural integrity, which asks whether a geometry is well-formed, covers is_valid, ring closure, minimum vertices, self-intersection and orientation. Precision and tolerance, which asks whether a geometry is stable under floating point, covers set_precision grid snap, sliver area floor, Hausdorff drift and area delta. Coordinate dimensionality, which asks whether a geometry carries the expected components, covers empty or null, mixed Z or M, and 2D versus 3D.">
  <rect class="svg-bg" x="0" y="0" width="820" height="276" fill="var(--bg)"/>
  <title>The three families of geometry validation pattern and their representative checks</title>
  <desc>A root node, "Geometry validation patterns", branches across a distribution bus to three family boxes. Structural integrity resolves to is_valid, ring closure, minimum vertices, self-intersection and orientation. Precision and tolerance resolves to set_precision snapping, sliver area floor, Hausdorff drift and area delta. Coordinate dimensionality resolves to empty or null, mixed Z or M, and 2D versus 3D.</desc>
  <g font-family="sans-serif">
    <rect x="300" y="10" width="220" height="42" rx="8" stroke-width="1.5"/>
    <text x="410" y="36" text-anchor="middle" font-size="14" font-weight="bold" fill="currentColor">Geometry validation patterns</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="410" y1="52" x2="410" y2="66"/>
      <line x1="137" y1="66" x2="683" y2="66"/>
      <line x1="137" y1="66" x2="137" y2="84"/>
      <line x1="410" y1="66" x2="410" y2="84"/>
      <line x1="683" y1="66" x2="683" y2="84"/>
      <polygon points="132,84 142,84 137,92" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="405,84 415,84 410,92" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="678,84 688,84 683,92" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <rect x="12" y="92" width="250" height="58" rx="8" stroke-width="1.5"/>
    <text x="137" y="118" text-anchor="middle" font-size="14" font-weight="bold" fill="currentColor">Structural integrity</text>
    <text x="137" y="138" text-anchor="middle" font-size="9.5" fill="currentColor">is it well-formed?</text>
    <rect x="285" y="92" width="250" height="58" rx="8" stroke-width="1.5"/>
    <text x="410" y="118" text-anchor="middle" font-size="14" font-weight="bold" fill="currentColor">Precision &amp; tolerance</text>
    <text x="410" y="138" text-anchor="middle" font-size="9.5" fill="currentColor">stable under float?</text>
    <rect x="558" y="92" width="250" height="58" rx="8" stroke-width="1.5"/>
    <text x="683" y="118" text-anchor="middle" font-size="14" font-weight="bold" fill="currentColor">Coordinate dimensionality</text>
    <text x="683" y="138" text-anchor="middle" font-size="9.5" fill="currentColor">expected components?</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="137" y1="150" x2="137" y2="186"/>
      <line x1="410" y1="150" x2="410" y2="186"/>
      <line x1="683" y1="150" x2="683" y2="186"/>
      <polygon points="132,186 142,186 137,194" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="405,186 415,186 410,194" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="678,186 688,186 683,194" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <rect x="12" y="196" width="250" height="66" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="137" y="216" text-anchor="middle" font-size="10.5" fill="currentColor">is_valid · ring closure</text>
    <text x="137" y="234" text-anchor="middle" font-size="10.5" fill="currentColor">min vertices · self-intersect</text>
    <text x="137" y="252" text-anchor="middle" font-size="10.5" fill="currentColor">ring orientation</text>
    <rect x="285" y="196" width="250" height="66" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="410" y="216" text-anchor="middle" font-size="10.5" fill="currentColor">set_precision grid snap</text>
    <text x="410" y="234" text-anchor="middle" font-size="10.5" fill="currentColor">sliver area floor</text>
    <text x="410" y="252" text-anchor="middle" font-size="10.5" fill="currentColor">Hausdorff drift · area delta</text>
    <rect x="558" y="196" width="250" height="66" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="683" y="216" text-anchor="middle" font-size="10.5" fill="currentColor">empty / null</text>
    <text x="683" y="234" text-anchor="middle" font-size="10.5" fill="currentColor">mixed Z / M</text>
    <text x="683" y="252" text-anchor="middle" font-size="10.5" fill="currentColor">2D vs 3D</text>
  </g>
</svg>

Each branch answers a different correctness question. Structural patterns ask *is this geometry well-formed* under the OGC Simple Features model — closed rings, enough vertices, no edges crossing. Precision patterns ask *is this geometry stable under floating-point representation* — whether snapping to a grid removes drift without destroying the feature, and whether residual fragments are real or numerical noise. Dimensionality patterns ask *does this geometry carry the coordinate components its consumers expect* — that an empty geometry is rejected before it poisons a predicate, and that a stray Z value does not silently change comparison semantics. A mature suite layers all three and runs the cheapest, most deterministic ones first, exactly as the [GIS test pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) prescribes.

## Pattern Taxonomy and Tolerance Reference

The table below maps each geometry validation pattern to the tolerance strategy it requires, a typical threshold range, and the CRS units that threshold is expressed in. Threshold magnitude is meaningless without its unit: `1e-6` is sub-micrometre in a projected CRS measured in metres but roughly 0.1 m in EPSG:4326 degrees at the equator. Read this table together with the rule for [setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/), which derives the numbers below from the CRS unit and the operation that produced the geometry.

| Validation pattern | Predicate / metric | Tolerance strategy | Typical threshold | Applicable CRS units |
|--------------------|--------------------|--------------------|-------------------|----------------------|
| Validity | `is_valid`, `explain_validity` | exact, GEOS make-valid repair | boolean | any |
| Simplicity | `is_simple` | exact | boolean | any |
| Ring closure | first vertex == last | exact equality | exact | any |
| Minimum vertices | `len(coords) >= 4` (ring) | exact count | `4` for a ring | n/a |
| Ring orientation | signed area / `orient` | sign test | exterior CCW, holes CW | projected |
| Self-intersection | `is_valid` + `explain_validity` | exact, no epsilon | boolean | any |
| Sliver / micro-area | `area` floor | absolute area minimum | `1e-6`–`1e-2` m² | projected (m²) |
| Precision / grid snap | `set_precision(grid_size)` | snap-to-grid quantum | `1e-7`–`1e-3` m | CRS units |
| Coordinate drift | `hausdorff_distance` | relative distance bound | `0.5%`–`2%` of extent | projected (m) |
| Area parity | area delta | relative epsilon | `1e-6`–`1e-3` | projected (m²) |
| Empty / null | `is_empty`, `is None` | exact, fail-fast | boolean | any |

Two numeric metrics underpin most precision patterns, and both are worth formalising rather than hard-coding as a magic number. The relative area delta enforces that a snapped or round-tripped geometry retains its area within a fraction $\varepsilon$ of the reference value:

$$\delta_{\text{area}} = \frac{\lvert A_{\text{observed}} - A_{\text{expected}} \rvert}{A_{\text{expected}}} \le \varepsilon$$

When you need to bound how far any vertex moved after a snap or reprojection — rather than how the total area changed — the directed Hausdorff distance captures the worst-case point-to-set displacement, which is the metric that actually correlates with visible geometric corruption:

$$d_H(A, B) = \max\left\{ \sup_{a \in A} \inf_{b \in B} d(a, b),\ \sup_{b \in B} \inf_{a \in A} d(a, b) \right\}$$

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four canonical geometry defects and the check that catches each. A self-intersecting bowtie polygon is caught by is_valid. An unclosed ring, where the first and last vertices do not meet, fails an exact first-equals-last equality check. A thin sliver fragment between two parcels is caught by an area floor. A duplicate-vertex spike of near-zero area is removed by simplify or vertex de-duplication.">
  <rect class="svg-bg" x="0" y="0" width="820" height="250" fill="var(--bg)"/>
  <title>The four canonical geometry defects and the predicate that catches each</title>
  <desc>Four panels. Panel one shows a bowtie polygon whose edges cross at a marked point, caught by is_valid. Panel two shows a square ring left open along its base, with the unmet first and last vertices marked, failing a first-equals-last equality test. Panel three shows two parcels separated by a highlighted thin sliver fragment below the area floor. Panel four shows a rectangle with a near-zero-area spike rising to a marked duplicate vertex, removed by simplify or de-duplication.</desc>
  <g font-family="sans-serif">
    <g stroke-width="1" opacity="0.4">
      <rect x="12" y="12" width="181" height="226" rx="8"/>
      <rect x="217" y="12" width="181" height="226" rx="8"/>
      <rect x="422" y="12" width="181" height="226" rx="8"/>
      <rect x="627" y="12" width="181" height="226" rx="8"/>
    </g>
    <!-- Panel 1: bowtie / self-intersection -->
    <polygon points="52,42 152,122 152,42 52,122" stroke-width="1.5"/>
    <circle cx="102" cy="82" r="4.5" fill="var(--brand, currentColor)" stroke="none"/>
    <text x="102" y="182" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Bowtie / self-touch</text>
    <text x="102" y="200" text-anchor="middle" font-size="10.5" fill="var(--brand, currentColor)">caught by is_valid</text>
    <!-- Panel 2: unclosed ring -->
    <path d="M 262,122 L 262,42 L 352,42 L 352,122 L 312,122" stroke-width="1.5"/>
    <circle cx="262" cy="122" r="4.5" fill="none" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <circle cx="312" cy="122" r="4.5" fill="none" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="307" y="182" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Unclosed ring</text>
    <text x="307" y="200" text-anchor="middle" font-size="10.5" fill="var(--brand, currentColor)">first == last fails</text>
    <!-- Panel 3: sliver between parcels -->
    <polygon points="455,42 508,46 506,120 455,120" stroke-width="1.5"/>
    <polygon points="518,46 569,42 569,120 516,120" stroke-width="1.5"/>
    <polygon points="508,46 518,46 516,120 506,120" fill="var(--brand, currentColor)" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="512" y="182" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Sliver fragment</text>
    <text x="512" y="200" text-anchor="middle" font-size="10.5" fill="var(--brand, currentColor)">below area floor</text>
    <!-- Panel 4: duplicate-vertex spike -->
    <polygon points="672,120 672,64 707,64 717,30 719,64 762,64 762,120" stroke-width="1.5"/>
    <circle cx="717" cy="30" r="4.5" fill="var(--brand, currentColor)" stroke="none"/>
    <text x="717" y="182" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Duplicate-vertex spike</text>
    <text x="717" y="200" text-anchor="middle" font-size="10.5" fill="var(--brand, currentColor)">simplify / dedup</text>
  </g>
</svg>

## Structural Validity and the Repair Boundary

The first pattern every geometry must pass is structural validity. Under the [OGC Simple Features specification](https://www.ogc.org/standard/sfa/), a polygon's rings must be closed, must not self-intersect, and must carry at least four coordinates (three distinct plus the closing repeat). GEOS, exposed through Shapely 2.x, evaluates these conditions and reports the precise defect, so a validity gate should always surface *why* a geometry failed rather than just *that* it did.

```python
import shapely
from shapely.validation import explain_validity

if not shapely.is_valid(geom):
    reason = explain_validity(geom)        # e.g. "Self-intersection[12.3 4.5]"
    repaired = shapely.make_valid(geom)    # GEOS >= 3.10 structural repair
```

The decision that matters operationally is the repair boundary: which defects you auto-repair with `make_valid` and which you reject outright. Repairing a self-touching ring is usually safe and idempotent; "repairing" a geometry whose coordinates were mangled by a bad transform produces a plausible-but-wrong shape that passes every later check. The discipline is to repair only known-benign classes (self-touch, ring orientation) and hard-reject everything else, recording the original `explain_validity` string in the failure artifact. Relational checks that depend on validity — adjacency, containment — belong to [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) and must never run on an unrepaired input, because a self-intersecting ring makes downstream predicates mathematically undefined.

## Ring Orientation and Closure

Even a "valid" polygon can violate consumer expectations if its rings wind the wrong way. The OGC and GeoJSON conventions disagree (GeoJSON mandates exterior rings counter-clockwise; some shapefile tooling emits clockwise), so an orientation pattern normalises winding before serialization rather than discovering the mismatch in a rendering engine.

```python
from shapely import Polygon
from shapely.geometry.polygon import orient

# Force exterior ring CCW (sign +1) and interior holes CW
normalized = orient(polygon, sign=1.0)

# Closure is a structural invariant: first coordinate must equal last
ring = list(polygon.exterior.coords)
assert ring[0] == ring[-1], "exterior ring is not closed"
```

Closure is checked as exact coordinate equality, never with a tolerance — an unclosed ring is a structural defect, not a precision one, and tolerating it masks an ETL bug. Orientation, by contrast, is a normalisation step you apply on write so that every downstream consumer reads a consistent winding.

## Sliver and Micro-Geometry Detection

Slivers are the most insidious geometry defect because they are technically valid. Overlay operations — `union`, `intersection`, `difference` — routinely spawn sub-millimetre fragments where two boundaries almost, but not quite, coincide. These pass `is_valid`, survive serialization, and then bloat spatial indexes and produce phantom adjacency in later joins. The pattern is an absolute area floor, applied in projected units where area is meaningful.

```python
import shapely

AREA_FLOOR_M2 = 1e-3                       # config-driven, per CRS

# Flag every polygonal part below the floor for review, not silent deletion
slivers = [g for g in shapely.get_parts(multipolygon)
           if shapely.area(g) < AREA_FLOOR_M2]
```

Flag slivers rather than dropping them: an automated delete that runs before a human confirms the floor is correct will silently erase legitimate narrow features (rivers, road medians, easements). The floor itself must be expressed in the CRS's area unit — applying a metre-based floor to EPSG:4326 degrees is a units error that either deletes everything or nothing.

## Precision, Grid Snapping and Float Drift

Floating-point representation is the root cause of most "geometry changed but the data didn't" reports. Two geometries that are mathematically identical can carry coordinates differing in the fifteenth decimal place after a round-trip, and naive equality flags them as different. The pattern is to snap every geometry onto an explicit precision grid before any comparison, collapsing drift deterministically.

```python
import shapely

GRID = 1e-6                                # snap quantum in CRS units
a = shapely.set_precision(geom_a, grid_size=GRID)
b = shapely.set_precision(geom_b, grid_size=GRID)

# Compare snapped geometries, and bound how far any vertex moved
assert shapely.equals_exact(a, b, tolerance=0.0)
assert shapely.hausdorff_distance(a, geom_a) <= GRID
```

`set_precision` is the Shapely 2.x interface to GEOS's precision model; it both snaps coordinates and re-validates topology, which can legitimately drop a sliver that falls inside the grid quantum. That is why the Hausdorff guard above matters — it confirms the snap moved no vertex further than the grid size, so you can distinguish an intended quantisation from a transform that displaced the feature. The grid quantum is the single most CRS-sensitive parameter in geometry validation, which is exactly the concern the [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) work formalises. This same configuration-driven precision model feeds the [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/) gate, where schema and tolerance matrices are evaluated together before ingestion, and it underpins [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/), where each serialization driver applies its own precision limits.

## Memory-Safe Execution for Large Datasets

A geometry validation pattern is only useful if it can run against production-scale data inside a CI runner's memory ceiling. Loading a multi-gigabyte feature collection into a single DataFrame guarantees an out-of-memory kill on a constrained runner, so the execution pattern streams features in bounded windows and yields a verdict per feature. This decouples I/O from geometric evaluation and keeps the resident set flat regardless of dataset size — the same streaming discipline that [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) scales across distributed workers.

```python
# memory_safe_validator.py — Shapely 2.x, pyogrio 0.7+, PyYAML
import logging
from typing import Any, Dict, Iterator

import pyogrio
import shapely
import yaml
from shapely.validation import explain_validity

logger = logging.getLogger(__name__)


def load_config(path: str) -> Dict[str, Any]:
    with open(path, "r", encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def stream_validate(source: str, config: Dict[str, Any]) -> Iterator[Dict[str, Any]]:
    """Yield one verdict per feature without loading the full dataset."""
    gv = config["geometry_validation"]
    chunk = gv.get("chunk_size", 5000)
    grid = gv["tolerances"]["xy_tolerance"]
    area_floor = gv["tolerances"].get("area_floor", 0.0)

    total = pyogrio.read_info(source)["features"]
    for offset in range(0, total, chunk):
        gdf = pyogrio.read_dataframe(
            source, skip_features=offset, max_features=chunk
        )
        for i, geom in enumerate(gdf.geometry):
            idx = offset + i
            if geom is None or geom.is_empty:
                yield {"status": "reject", "index": idx, "reason": "null_or_empty"}
                continue

            snapped = shapely.set_precision(geom, grid_size=grid)
            if not shapely.is_valid(snapped):
                yield {"status": "flag", "index": idx,
                       "reason": explain_validity(snapped)}
            elif shapely.area(snapped) < area_floor:
                yield {"status": "flag", "index": idx, "reason": "sliver_below_floor"}
            else:
                yield {"status": "pass", "index": idx, "reason": None}


def run_validation_pipeline(source: str, config_path: str) -> Dict[str, int]:
    config = load_config(config_path)
    fail_fast = config["geometry_validation"].get("fail_fast", False)
    tally = {"pass": 0, "flag": 0, "reject": 0}
    for result in stream_validate(source, config):
        tally[result["status"]] += 1
        if result["status"] == "reject" and fail_fast:
            raise RuntimeError(
                f"validation failed at feature {result['index']}: {result['reason']}"
            )
    return tally
```

The tolerance matrix the validator reads is version-controlled configuration, not embedded constants, so the same code enforces a tight grid in staging and a relaxed one for noisy third-party feeds without a code change:

```yaml
# validation_config.yaml
geometry_validation:
  precision_model: "FLOATING"
  chunk_size: 5000
  fail_fast: true
  tolerances:
    xy_tolerance: 0.000001    # snap quantum, CRS units
    area_floor: 0.001         # m^2 sliver floor, projected CRS
  crs_handling:
    enforce_epsg: true
    target_epsg: 3857
```

For DataFrame-centric workflows the generator adapts to a vectorised pass over a GeoSeries, but only within a chunk so the memory ceiling still holds. When the input is polygonal, [validating polygon topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/) provides the NumPy-backed approach that complements this streaming architecture.

## Production-Grade pytest Suite

In a CI suite these patterns become parameterised assertions with tolerances loaded from a fixture, so a run is reproducible across machines. The example uses pytest 7+, Shapely 2.x and GeoPandas 0.14+.

```python
import json

import geopandas as gpd
import pytest
import shapely


@pytest.fixture(scope="session")
def tol() -> dict:
    # Tolerances are config, not magic numbers — one source of truth.
    with open("tests/fixtures/tolerances.json", encoding="utf-8") as fh:
        return json.load(fh)["epsg_3857"]


@pytest.fixture
def parcels() -> gpd.GeoDataFrame:
    gdf = gpd.read_file("tests/fixtures/parcels.gpkg")
    assert gdf.crs.to_epsg() == 3857          # metadata gate first
    return gdf


def test_no_invalid_geometries(parcels):
    invalid = parcels[~parcels.geometry.map(shapely.is_valid)]
    assert invalid.empty, f"{len(invalid)} invalid geometries"


def test_no_empty_or_null(parcels):
    empties = parcels.geometry.is_empty | parcels.geometry.isna()
    assert not empties.any(), f"{int(empties.sum())} empty/null geometries"


def test_no_slivers(parcels, tol):
    areas = parcels.geometry.area              # vectorised, GEOS-backed
    assert (areas >= tol["area_floor_m2"]).all()


def test_precision_snap_is_stable(parcels, tol):
    grid = tol["xy_tolerance"]
    for geom in parcels.geometry:
        snapped = shapely.set_precision(geom, grid_size=grid)
        # snapping must not displace any vertex beyond the grid quantum
        assert shapely.hausdorff_distance(snapped, geom) <= grid
```

Because the tolerances are injected, the same assertions tighten for a survey-grade dataset and relax for a generalised basemap without touching test logic — and they read as a contract any reviewer can audit.

## PostGIS Database-Side Counterparts

Many geometry patterns are cheaper to enforce inside the database at the ingestion boundary, and most Shapely predicates have a direct PostGIS analogue. Running both surfaces engine disagreement: a geometry GEOS calls valid and PostGIS calls invalid is a defect you want to discover before production, not after.

```sql
-- Validity + sliver gate at ingestion, one pass
SELECT parcel_id, ST_IsValidReason(geom) AS reason
FROM parcels
WHERE NOT ST_IsValid(geom)
   OR ST_Area(geom) < 0.001;            -- m^2 floor in a projected SRID

-- Snap to a precision grid server-side (mirrors set_precision)
UPDATE parcels
SET geom = ST_ReducePrecision(geom, 1e-6)
WHERE NOT ST_Equals(geom, ST_ReducePrecision(geom, 1e-6));
```

Driving these from the test runner with `psycopg2` keeps database assertions in the same suite as the Python ones, so a single CI job covers both surfaces:

```python
import psycopg2

with psycopg2.connect(dsn) as conn, conn.cursor() as cur:
    cur.execute("SELECT count(*) FROM parcels WHERE NOT ST_IsValid(geom);")
    (invalid_count,) = cur.fetchone()
    assert invalid_count == 0, f"{invalid_count} invalid geometries in DB"
```

`ST_ReducePrecision` (PostGIS 3.1+) is the server-side equivalent of `set_precision`; pin the PostGIS GEOS build to match your Shapely wheel so the two snap identically.

## Pipeline Integration and Observability

Geometry validation earns its keep only when it runs automatically, deterministically, and observably. Wire the patterns into CI as ordered gates so the cheapest checks short-circuit first:

- **Pre-merge:** structural validity, empty/null, and ring closure on the PR's changed features — fast, fail-fast, blocks the merge.
- **Nightly / full sync:** precision-snap stability, sliver floors, and area-parity against production-scale data on distributed runners.
- **Artifact generation:** emit machine-readable verdicts (JSON or Parquet) plus a spatial error layer such as `invalid_features.geojson` for QA triage.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 292" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Horizontal geometry validation pipeline. Ingestion flows into a structural gate that runs validity, ring closure and null checks pre-merge, then into a precision and sliver gate that runs snap and area-floor checks nightly, then into a topology handoff for relational checks, and finally to serving. The precision and sliver gate also branches downward to write two artifacts, a structured verdict log in JSON or Parquet and an invalid_features.geojson error layer.">
  <rect class="svg-bg" x="0" y="0" width="840" height="292" fill="var(--bg)"/>
  <title>Geometry validation wired into CI as ordered gates with an artifact side branch</title>
  <desc>A left-to-right pipeline: Ingestion, then a Structural gate (validity, closure, null) labelled pre-merge, then a Precision and sliver gate (snap, area floor) and a Topology handoff (relational checks) labelled nightly or full sync, then Serving. A downward branch from the precision and sliver gate feeds a bus that writes two artifacts: a verdict log in JSON or Parquet and an invalid_features.geojson error layer.</desc>
  <g font-family="sans-serif">
    <!-- stage-timing brackets -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M 158,60 L 158,52 L 308,52 L 308,60"/>
      <path d="M 336,60 L 336,52 L 674,52 L 674,60"/>
    </g>
    <text x="233" y="44" text-anchor="middle" font-size="10.5" font-weight="bold" fill="var(--brand, currentColor)">pre-merge</text>
    <text x="505" y="44" text-anchor="middle" font-size="10.5" font-weight="bold" fill="var(--brand, currentColor)">nightly · full sync</text>
    <!-- main pipeline boxes -->
    <rect x="12" y="78" width="118" height="58" rx="8" stroke-width="1.5"/>
    <text x="71" y="112" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Ingestion</text>
    <rect x="158" y="78" width="150" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="233" y="102" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Structural gate</text>
    <text x="233" y="120" text-anchor="middle" font-size="9" fill="currentColor">validity · closure · null</text>
    <rect x="336" y="78" width="160" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="416" y="102" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Precision / sliver gate</text>
    <text x="416" y="120" text-anchor="middle" font-size="9" fill="currentColor">snap · area floor</text>
    <rect x="524" y="78" width="150" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="599" y="102" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Topology handoff</text>
    <text x="599" y="120" text-anchor="middle" font-size="9" fill="currentColor">relational checks</text>
    <rect x="702" y="78" width="118" height="58" rx="8" stroke-width="1.5"/>
    <text x="761" y="112" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Serving</text>
    <!-- pipeline connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="130" y1="107" x2="150" y2="107"/>
      <line x1="308" y1="107" x2="328" y2="107"/>
      <line x1="496" y1="107" x2="516" y2="107"/>
      <line x1="674" y1="107" x2="694" y2="107"/>
      <polygon points="150,102 150,112 158,107" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="328,102 328,112 336,107" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="516,102 516,112 524,107" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="694,102 694,112 702,107" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <!-- artifact side branch -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="416" y1="136" x2="416" y2="196"/>
      <line x1="322" y1="196" x2="548" y2="196"/>
      <line x1="322" y1="196" x2="322" y2="216"/>
      <line x1="548" y1="196" x2="548" y2="216"/>
      <polygon points="317,216 327,216 322,224" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="543,216 553,216 548,224" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="426" y="168" text-anchor="start" font-size="9.5" fill="currentColor">emit verdicts</text>
    <rect x="232" y="224" width="180" height="52" rx="8" stroke-width="1.5"/>
    <text x="322" y="246" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">verdict log</text>
    <text x="322" y="263" text-anchor="middle" font-size="9.5" fill="currentColor">JSON / Parquet</text>
    <rect x="448" y="224" width="200" height="52" rx="8" stroke-width="1.5"/>
    <text x="548" y="246" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">error layer</text>
    <text x="548" y="263" text-anchor="middle" font-size="9.5" fill="currentColor">invalid_features.geojson</text>
  </g>
</svg>

Pin `libgeos` and `PROJ` in the container image so the geometry engine is bitwise reproducible across runners; an unpinned PROJ grid shift moves coordinates by metres between builds and manifests as a flaky precision failure. Serialize every verdict — the failing predicate, the observed value, the threshold, and the CRS — so platform teams can track geometry-degradation rates over time rather than re-reading console output. The malformed fixtures these gates must survive (empty geometries, null-CRS tags, mangled WKB) come from the [mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) approach.

## Common Failure Modes and Gotchas

1. **Repairing instead of rejecting.** `make_valid` will happily "fix" a geometry whose coordinates were corrupted by a bad transform, producing a plausible-but-wrong shape that passes every later check. Auto-repair only known-benign classes; hard-reject the rest.
2. **CRS unit mismatch on the grid quantum.** A `1e-6` snap is sub-micrometre in EPSG:3857 metres but ~0.1 m in EPSG:4326 degrees. Reproject to a projected CRS before applying absolute precision or area thresholds.
3. **Sliver floor applied in degrees.** An area floor expressed in m² but evaluated against a geographic CRS either deletes nothing or everything. Compute area in a projected CRS.
4. **Closure checked with a tolerance.** An unclosed ring is a structural defect, not float drift — assert exact first-equals-last, never `equals_exact` with an epsilon, or you will mask an ETL bug.
5. **Snap-to-grid dropping real features.** `set_precision` can legitimately collapse a narrow feature inside the grid quantum; guard with a Hausdorff bound so an intended quantisation is distinguishable from a displacement.
6. **Empty geometry poisoning predicates.** An empty or null geometry makes downstream area, validity, and relational checks undefined; reject it as the very first gate, before any maths runs.
7. **Mixed Z/M coordinates changing comparison semantics.** A stray Z value silently alters `equals_exact` and area results; assert the expected dimensionality (`has_z`) explicitly when the pipeline is 2D.
8. **Unpinned GEOS between Shapely and PostGIS.** Divergent engine builds disagree at the boundary and produce "passes locally, fails in CI" reports — pin both and validate cross-engine.

## Conclusion

Geometry validation patterns give an engineer a decision procedure: identify which structural, precision, or dimensionality property a rule actually constrains, pick the matching pattern, then apply that pattern's tolerance strategy in the correct CRS unit. Layered this way — validity first, precision and slivers next, with tolerances loaded from config, engines pinned, and verdicts logged — geometry checks become deterministic CI gates rather than flaky scripts, and spatial corruption is rejected at the earliest boundary instead of discovered in production maps. For how these checks compose with topology, attribute, and parity patterns into a full validation architecture, return to [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/).

## Related Pages

- [Repairing Invalid Geometries with make_valid Safely](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/repairing-invalid-geometries-with-make-valid-safely/)
- [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/)
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/)
- [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/)
- [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/)
- [Validating polygon topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/)
