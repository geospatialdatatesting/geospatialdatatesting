---
title: "Setting Up Spatial Tolerance Thresholds in Assertions"
description: "Configure CRS-aware spatial tolerance thresholds for Shapely 2.x and PostGIS assertions — absolute vs relative bounds, equals_exact tolerance, snap-to-grid normalization, pytest verification, and the edge cases that break naive equality checks."
slug: setting-up-spatial-tolerance-thresholds-in-assertions
type: article
breadcrumb: "Spatial Tolerance Thresholds"
datePublished: 2025-11-12
dateModified: 2026-06-25
mermaid: false
math: true
---
# Setting Up Spatial Tolerance Thresholds in Assertions

Deterministic equality (`==`, `geom_a.equals(geom_b)` with no slack) is the wrong default for geospatial validation: floating-point coordinate storage, projection transforms, and topology-preserving algorithms all perturb vertices below the threshold of cartographic significance. A tolerance threshold is the explicit distance, area, or relative-error bound under which two geometries are treated as equal. This page sits beneath [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) and shows exactly how to choose, configure, and verify those thresholds for Shapely 2.x and PostGIS so that your suite catches real regressions instead of phantom drift. Get this wrong and you ship flaky CI: tests that pass on your laptop and fail on a runner with a different GEOS build.

## Why naive equality fails at the engineering level

Three independent mechanisms guarantee that bit-exact geometry comparison will eventually fail, even when the data is correct:

1. **Floating-point precision drift.** Coordinates are IEEE 754 doubles. Every affine transform, reprojection, or serialization round-trip (GeoJSON → PostGIS → Shapely) accumulates rounding error. A delta of `1e-9` degrees is mathematically non-zero but spatially meaningless — roughly 0.1 mm at the equator. The [Python floating-point arithmetic notes](https://docs.python.org/3/tutorial/floatingpoint.html) explain why `0.1 + 0.2 != 0.3` holds for coordinates too.
2. **Cross-engine algorithmic divergence.** GEOS (behind Shapely and GeoPandas) and PostGIS implement predicates such as `ST_Equals` and `ST_Intersects` with different snap-to-grid heuristics and default precision models. Comparing a Shapely result against a PostGIS fixture without an explicit tolerance produces results that differ between local dev and CI.
3. **Topology slivers and micro-gaps.** Buffering, union/difference, and raster-to-vector conversion routinely emit sub-millimetre artifacts. Strict equality flags these as failures and buries the genuine defects under noise.

The fix is a tolerance strategy that is CRS-aware, scoped per assertion type, and stored as version-controlled configuration rather than scattered magic numbers.

## Tolerance is a relative-error bound, not a magic number

For two coordinates the comparison reduces to whether the Euclidean distance falls under a bound. For an absolute bound $\tau$ in CRS units:

$$\lVert p_{\text{actual}} - p_{\text{expected}} \rVert_2 \le \tau$$

For features whose scale varies (large parcels vs. survey points) a relative bound is safer, mirroring `math.isclose`:

$$\lvert a - b \rvert \le \max\bigl(\tau_{\text{rel}} \cdot \max(\lvert a \rvert, \lvert b \rvert),\ \tau_{\text{abs}}\bigr)$$

For polygon equality, distance is the wrong metric entirely — use a symmetric-difference area bound, where $A_\triangle$ is the area of `actual.symmetric_difference(expected)`:

$$\frac{A_\triangle}{\max(A_{\text{actual}},\ A_{\text{expected}})} \le \tau_{\text{area}}$$

The critical constraint is **units**. A geographic CRS such as `EPSG:4326` measures distance in degrees; `0.001` there is ~111 m at the equator, not 1 mm. Apply absolute metre thresholds only after projecting to a metric CRS (`EPSG:3857` or the appropriate UTM zone), or convert the bound to degrees first.

## Mapping thresholds to assertion type

Each assertion family needs a different tolerance shape and range. The ranges below assume a projected, metre-based CRS unless noted.

| Assertion type | Tolerance strategy | Typical range | CRS unit note |
|----------------|-------------------|---------------|---------------|
| Coordinate equality | Absolute distance ($\tau$) | `0.001` – `0.01` m | project to metric CRS first |
| Topological equality (`equals_exact`) | Vertex snap distance | `1e-6` – `1e-4` m | matches GEOS precision model |
| Area / overlap | Symmetric-difference area ratio | `0.1%` – `1%` of area | unit-free ratio, CRS-agnostic |
| Proximity / buffer containment | Relative to buffer radius | `0.5%` – `2%` of radius | scales with feature |
| Network connectivity | Vertex snap tolerance | `0.01` – `0.1` m | aligns dangling endpoints |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 542" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Decision flow for choosing a spatial tolerance bound. A geometry pair of actual versus expected enters an Assertion type decision with three branches. The point branch picks an absolute distance bound, the network branch picks a snap bound, and the polygon branch picks a symmetric-difference area ratio bound. The distance and snap bounds are metric, so both flow into a Geographic CRS decision: if yes, reproject to a metric CRS first, otherwise the units are already valid. The area ratio bound is unit-free and skips the CRS check. All paths converge on a within-bound decision whose yes branch passes and whose no branch fails.">
  <rect class="svg-bg" x="0" y="0" width="760" height="542" fill="var(--bg)"/>
  <title>Choosing a tolerance bound by assertion type, then gating metric bounds on CRS units</title>
  <desc>A top-down flowchart. The actual-versus-expected geometry pair branches by assertion type into point, network, and polygon. Point selects an absolute distance bound and network selects a snap bound; both are metric and pass through a Geographic CRS check that reprojects to a metric CRS when needed. Polygon selects a unit-free symmetric-difference area ratio and skips the CRS check. Every path reaches a within-bound decision that resolves to pass or fail.</desc>
  <g font-family="sans-serif">
    <!-- input -->
    <rect x="290" y="12" width="180" height="36" rx="8" stroke-width="1.5"/>
    <text x="380" y="35" text-anchor="middle" font-size="12" font-family="monospace" fill="currentColor">actual vs expected</text>
    <!-- assertion-type decision -->
    <polygon points="380,60 458,95 380,130 302,95" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="380" y="99" text-anchor="middle" font-size="12" fill="currentColor">Assertion type?</text>
    <!-- type boxes -->
    <rect x="30" y="150" width="200" height="44" rx="8" stroke-width="1.5"/>
    <text x="130" y="177" text-anchor="middle" font-size="12" fill="currentColor">Point / coordinate</text>
    <rect x="280" y="150" width="200" height="44" rx="8" stroke-width="1.5"/>
    <text x="380" y="177" text-anchor="middle" font-size="12" fill="currentColor">Network / topology</text>
    <rect x="530" y="150" width="200" height="44" rx="8" stroke-width="1.5"/>
    <text x="630" y="177" text-anchor="middle" font-size="12" fill="currentColor">Polygon / overlap</text>
    <!-- strategy boxes -->
    <rect x="30" y="228" width="200" height="46" rx="8" stroke-width="1.5"/>
    <text x="130" y="256" text-anchor="middle" font-size="11" font-family="monospace" fill="currentColor">distance &#8804; &#964;</text>
    <rect x="280" y="228" width="200" height="46" rx="8" stroke-width="1.5"/>
    <text x="380" y="256" text-anchor="middle" font-size="11" font-family="monospace" fill="currentColor">snap &#8804; &#964;_snap</text>
    <rect x="530" y="228" width="200" height="46" rx="8" stroke-width="1.5"/>
    <text x="630" y="256" text-anchor="middle" font-size="11" font-family="monospace" fill="currentColor">area ratio &#8804; &#964;_area</text>
    <!-- CRS gate -->
    <polygon points="255,300 337,330 255,360 173,330" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="255" y="327" text-anchor="middle" font-size="11" fill="currentColor">Geographic</text>
    <text x="255" y="341" text-anchor="middle" font-size="11" fill="currentColor">CRS?</text>
    <!-- reproject box -->
    <rect x="20" y="398" width="180" height="44" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="110" y="425" text-anchor="middle" font-size="11" fill="currentColor">reproject to metric CRS</text>
    <!-- compare gate -->
    <polygon points="470,415 542,445 470,475 398,445" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="470" y="441" text-anchor="middle" font-size="11" fill="currentColor">within</text>
    <text x="470" y="455" text-anchor="middle" font-size="11" fill="currentColor">bound?</text>
    <!-- outcomes -->
    <rect x="285" y="490" width="150" height="40" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="360" y="515" text-anchor="middle" font-size="12" fill="currentColor">pass</text>
    <rect x="545" y="490" width="150" height="40" rx="8" stroke-width="1.5"/>
    <text x="620" y="515" text-anchor="middle" font-size="12" fill="currentColor">fail</text>
    <!-- connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="380" y1="48" x2="380" y2="60"/>
      <line x1="302" y1="95" x2="130" y2="95"/>
      <line x1="130" y1="95" x2="130" y2="150"/>
      <line x1="380" y1="130" x2="380" y2="150"/>
      <line x1="458" y1="95" x2="630" y2="95"/>
      <line x1="630" y1="95" x2="630" y2="150"/>
      <line x1="130" y1="194" x2="130" y2="228"/>
      <line x1="380" y1="194" x2="380" y2="228"/>
      <line x1="630" y1="194" x2="630" y2="228"/>
      <line x1="130" y1="274" x2="130" y2="290"/>
      <line x1="130" y1="290" x2="255" y2="290"/>
      <line x1="380" y1="274" x2="380" y2="290"/>
      <line x1="380" y1="290" x2="255" y2="290"/>
      <line x1="255" y1="290" x2="255" y2="300"/>
      <line x1="173" y1="330" x2="110" y2="330"/>
      <line x1="110" y1="330" x2="110" y2="398"/>
      <line x1="255" y1="360" x2="255" y2="400"/>
      <line x1="630" y1="274" x2="630" y2="400"/>
      <line x1="255" y1="400" x2="630" y2="400"/>
      <line x1="470" y1="400" x2="470" y2="415"/>
      <line x1="110" y1="442" x2="110" y2="445"/>
      <line x1="110" y1="445" x2="398" y2="445"/>
      <line x1="470" y1="475" x2="470" y2="485"/>
      <line x1="470" y1="485" x2="360" y2="485"/>
      <line x1="360" y1="485" x2="360" y2="490"/>
      <line x1="542" y1="445" x2="620" y2="445"/>
      <line x1="620" y1="445" x2="620" y2="490"/>
      <!-- arrowheads -->
      <polygon points="375,60 385,60 380,68" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="125,150 135,150 130,158" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="375,150 385,150 380,158" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="625,150 635,150 630,158" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="125,228 135,228 130,236" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="375,228 385,228 380,236" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="625,228 635,228 630,236" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="250,300 260,300 255,308" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="105,398 115,398 110,406" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="465,415 475,415 470,423" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="398,440 398,450 406,445" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="355,490 365,490 360,498" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="615,490 625,490 620,498" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <!-- edge labels -->
    <g font-size="10" fill="currentColor">
      <text x="210" y="88" text-anchor="middle">point</text>
      <text x="392" y="145" text-anchor="start">network</text>
      <text x="552" y="88" text-anchor="middle">polygon</text>
      <text x="642" y="360" text-anchor="start">unit-free</text>
      <text x="150" y="323" text-anchor="middle">yes</text>
      <text x="262" y="393" text-anchor="start">no &#183; units valid</text>
      <text x="430" y="483" text-anchor="middle">yes</text>
      <text x="552" y="438" text-anchor="start">no</text>
    </g>
  </g>
</svg>

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 280" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four shapes of tolerance and the assertion each one belongs to. An absolute bound in CRS units suits coordinate equality and buffer distance, and fails when coordinate magnitudes vary widely. A relative epsilon suits area and length comparison and fails near zero-valued quantities. A snap grid size suits topological equality and geometry repair, and fails when the grid exceeds the smallest real feature. A ratio band suits scale-varying polygons and fails on geometries whose reference value can be zero.">
  <rect class="svg-bg" x="0" y="0" width="800" height="280" fill="var(--bg)"/>
  <title>Four tolerance shapes and where each one belongs</title>
  <desc>Four cards. Absolute bound, written as the absolute difference being at most epsilon, applies to coordinate equality and buffer distance, is expressed in CRS units, and breaks down when coordinate magnitudes vary across the dataset. Relative epsilon, written as the absolute difference divided by the expected value, applies to area and length comparisons, is dimensionless, and breaks down as the expected value approaches zero. Snap grid, written as a grid size, applies to topological equality and repair, is expressed in CRS units, and breaks down when the grid is coarser than the smallest genuine feature. Ratio band, written as a lower and upper bound on the ratio of measured to expected, applies to scale-varying polygons, is dimensionless, and breaks down when the reference value can be zero.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="14" width="384" height="118" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="26" y="40" font-size="12.5" font-weight="bold" fill="currentColor">Absolute bound</text>
    <text x="26" y="60" font-size="11" fill="currentColor">|measured &#8722; expected| &#8804; &#949;</text>
    <text x="26" y="82" font-size="10" fill="currentColor">use for: coordinate equality · buffer distance</text>
    <text x="26" y="99" font-size="10" fill="currentColor">unit: CRS units — carries a unit, always</text>
    <text x="26" y="120" font-size="10" fill="currentColor">breaks when: coordinate magnitudes vary widely</text>
    <rect x="408" y="14" width="384" height="118" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="426" y="40" font-size="12.5" font-weight="bold" fill="currentColor">Relative epsilon</text>
    <text x="426" y="60" font-size="11" fill="currentColor">|measured &#8722; expected| / |expected| &#8804; &#949;</text>
    <text x="426" y="82" font-size="10" fill="currentColor">use for: area · length · perimeter deltas</text>
    <text x="426" y="99" font-size="10" fill="currentColor">unit: dimensionless</text>
    <text x="426" y="120" font-size="10" fill="currentColor">breaks when: expected value approaches zero</text>
    <rect x="8" y="146" width="384" height="118" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="26" y="172" font-size="12.5" font-weight="bold" fill="currentColor">Snap grid</text>
    <text x="26" y="192" font-size="11" fill="currentColor">set_precision(geom, grid_size)</text>
    <text x="26" y="214" font-size="10" fill="currentColor">use for: topological equality · repair · dedup</text>
    <text x="26" y="231" font-size="10" fill="currentColor">unit: CRS units</text>
    <text x="26" y="252" font-size="10" fill="currentColor">breaks when: grid coarser than the smallest feature</text>
    <rect x="408" y="146" width="384" height="118" rx="8" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="426" y="172" font-size="12.5" font-weight="bold" fill="currentColor">Ratio band</text>
    <text x="426" y="192" font-size="11" fill="currentColor">1 &#8722; &#948; &#8804; measured / expected &#8804; 1 + &#948;</text>
    <text x="426" y="214" font-size="10" fill="currentColor">use for: scale-varying polygons across projections</text>
    <text x="426" y="231" font-size="10" fill="currentColor">unit: dimensionless</text>
    <text x="426" y="252" font-size="10" fill="currentColor">breaks when: the reference value can be zero</text>
  </g>
</svg>

## Step-by-step implementation

The pattern below targets **Shapely 2.x**, **GeoPandas 0.14+**, and **pytest 7+**. Thresholds load from config so CI and local runs share one source of truth.

### Step 1 — Externalize the thresholds

Keep tolerances in version-controlled YAML, not inline constants, so a GEOS upgrade is a one-line config change reviewable in a PR.

```yaml
# spatial_tolerances.yaml
coordinate_abs_m:   0.005      # 5 mm absolute, metric CRS
topology_snap_m:    1.0e-6     # GEOS equals_exact tolerance
area_ratio:         0.001      # 0.1% symmetric-difference area
buffer_rel:         0.01       # 1% of buffer radius
```

### Step 2 — Load config and normalize the CRS

```python
import yaml
from pathlib import Path
from pyproj import CRS

def load_tolerances(path: str = "spatial_tolerances.yaml") -> dict:
    return yaml.safe_load(Path(path).read_text())

def assert_metric_crs(crs: CRS) -> None:
    # Absolute metre thresholds are invalid on geographic (degree) CRS.
    if crs is None or crs.is_geographic:
        raise ValueError(
            "Reproject to a metric CRS (e.g. EPSG:3857 / UTM) "
            "before applying metre-based tolerances."
        )
```

### Step 3 — Coordinate equality with an absolute bound

```python
from shapely.geometry import Point

def assert_coordinate_equality(actual: Point, expected: Point, tol_m: float) -> None:
    """Pass when planar distance is within tol_m (CRS must be metric)."""
    dist = actual.distance(expected)               # Shapely 2.x: Cartesian distance
    assert dist <= tol_m, (
        f"Coordinate drift {dist:.6f} m exceeds tolerance {tol_m} m"
    )
```

### Step 4 — Topological equality with snap tolerance

`equals_exact` compares vertices within a snap distance; `set_precision` first collapses sub-grid slivers so orientation and micro-gaps do not cause false negatives.

```python
from shapely import set_precision
from shapely.geometry import Polygon

def assert_topology_equality(actual: Polygon, expected: Polygon, snap_m: float) -> None:
    """GEOS-backed equality after snapping both geometries to a shared grid."""
    a = set_precision(actual.buffer(0), grid_size=snap_m)    # buffer(0) repairs self-intersections
    e = set_precision(expected.buffer(0), grid_size=snap_m)
    assert a.equals_exact(e, tolerance=snap_m), (
        "Topological mismatch exceeds snap tolerance"
    )
```

### Step 5 — Area-ratio equality for scale-varying polygons

```python
def assert_area_equality(actual: Polygon, expected: Polygon, ratio: float) -> None:
    """Unit-free: symmetric-difference area as a fraction of the larger feature."""
    delta = actual.symmetric_difference(expected).area
    denom = max(actual.area, expected.area) or 1.0
    rel = delta / denom
    assert rel <= ratio, f"Area delta {rel:.4%} exceeds {ratio:.2%}"
```

### Step 6 — GeoPandas frames and the PostGIS side

For whole-frame comparisons use `geopandas.testing.assert_geodataframe_equal` with `check_less_precise=True` (or pass `check_geom_type` / `check_crs` as needed) — it delegates to GEOS `equals_exact` with a loosened precision. When the expected fixture comes from a database, normalize it server-side first with `ST_ReducePrecision` so both sides share a grid; see the [PostGIS ST_ReducePrecision reference](https://postgis.net/docs/ST_ReducePrecision.html).

```sql
-- Align a PostGIS fixture to the same grid your Python snap tolerance uses.
SELECT ST_ReducePrecision(geom, 1e-6) AS geom_norm
FROM   fixtures.parcels
WHERE  parcel_id = :pid;
```

Calibrating these thresholds is exactly the kind of network-independent logic that benefits from deterministic fixtures — generate them with the patterns in [Best Practices for Mocking PostGIS Connections](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/best-practices-for-mocking-postgis-connections/) so upstream provider drift never reaches your tolerance tests.

### Choosing the number, not inheriting it

A threshold copied from another project is a threshold nobody can defend. Derive it instead from the three quantities that actually bound it: the **measurement precision** of the source data, the **numerical noise** the pipeline adds, and the **smallest difference a consumer cares about**. The usable range sits between the second and the third, and if that range is empty the pipeline needs fixing rather than a looser test.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A number line showing how a defensible tolerance is bounded from both sides. Below the pipeline's own numerical noise floor, any threshold produces false failures. Above the smallest difference a consumer can detect, real defects pass unnoticed. The defensible band lies between the two. A worked example places the noise floor at three millimetres, the consumer's detection threshold at fifty millimetres, and the chosen tolerance at ten millimetres inside the band. A second annotation shows the failure case where the noise floor exceeds the consumer threshold, meaning no valid tolerance exists and the pipeline must be fixed.">
  <rect class="svg-bg" x="0" y="0" width="820" height="274" fill="var(--bg)"/>
  <title>The defensible band for a tolerance threshold</title>
  <desc>A horizontal logarithmic axis of distance in millimetres. A left region, below the pipeline noise floor, is marked as producing false failures because the test is tighter than the arithmetic. A right region, above the smallest difference the consumer can detect, is marked as letting real defects through. The band between them is labelled defensible. A marker at three millimetres shows the measured noise floor, a marker at fifty millimetres shows the consumer threshold, and a chosen tolerance of ten millimetres sits inside the band. Below, a second short axis shows the pathological case where the noise floor sits to the right of the consumer threshold so that the band is empty, annotated with the instruction to fix the pipeline rather than widen the test.</desc>
  <g font-family="sans-serif">
    <line x1="60" y1="96" x2="780" y2="96" stroke-width="1.5"/>
    <g stroke-width="1.3">
      <line x1="140" y1="90" x2="140" y2="102"/>
      <line x1="300" y1="90" x2="300" y2="102"/>
      <line x1="420" y1="90" x2="420" y2="102"/>
      <line x1="600" y1="90" x2="600" y2="102"/>
    </g>
    <text x="140" y="118" text-anchor="middle" font-size="10" fill="currentColor">1 mm</text>
    <text x="300" y="118" text-anchor="middle" font-size="10" fill="currentColor">3 mm</text>
    <text x="420" y="118" text-anchor="middle" font-size="10" fill="currentColor">10 mm</text>
    <text x="600" y="118" text-anchor="middle" font-size="10" fill="currentColor">50 mm</text>
    <rect x="60" y="60" width="240" height="26" rx="5" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="180" y="78" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">false failures</text>
    <rect x="300" y="60" width="300" height="26" rx="5" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="450" y="78" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">defensible band</text>
    <rect x="600" y="60" width="180" height="26" rx="5" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="690" y="78" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">defects pass</text>
    <text x="300" y="46" text-anchor="middle" font-size="9.5" fill="currentColor">pipeline noise floor</text>
    <text x="600" y="46" text-anchor="middle" font-size="9.5" fill="currentColor">smallest difference a consumer detects</text>
    <circle cx="420" cy="96" r="5" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="420" y="146" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">chosen: 10 mm</text>
    <line x1="60" y1="222" x2="780" y2="222" stroke-width="1.4"/>
    <text x="60" y="176" font-size="10.5" font-weight="bold" fill="currentColor">Pathological case — the two bounds have crossed:</text>
    <rect x="330" y="186" width="450" height="16" rx="5" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="336" y="198" font-size="9.5" fill="currentColor">defects pass — above the consumer threshold</text>
    <rect x="60" y="206" width="380" height="16" rx="5" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="66" y="218" font-size="9.5" fill="currentColor">false failures — below the noise floor</text>
    <text x="60" y="244" font-size="10.5" font-weight="bold" fill="currentColor">No gap between them: no tolerance is defensible.</text>
    <text x="60" y="260" font-size="10.5" fill="currentColor">Reduce the noise — pin the transform, snap earlier, stop the float32 downcast — rather than widening the test.</text>
  </g>
</svg>

Measure the noise floor rather than guessing it: run the pipeline twice over an unchanged input and record the distribution of per-vertex differences. Whatever the 99th percentile of that distribution is, your threshold has to sit above it or the suite will fail on inputs that never changed. The consumer threshold comes from the other end — the map scale at which the data is rendered, the survey standard it must meet, or the grid size of the tiles it feeds.

## Verification pattern

A self-contained pytest module proves the thresholds behave: a sub-tolerance perturbation must pass, and a supra-tolerance one must fail.

```python
import pytest
from shapely.geometry import Point
from shapely.affinity import translate

TOL_M = 0.005

def test_drift_within_tolerance_passes():
    p = Point(500000, 4649776)                  # UTM 32N, metric
    assert_coordinate_equality(translate(p, xoff=0.002), p, TOL_M)

def test_drift_beyond_tolerance_fails():
    p = Point(500000, 4649776)
    with pytest.raises(AssertionError):
        assert_coordinate_equality(translate(p, xoff=0.05), p, TOL_M)
```

Run it as a fast gate:

```bash
pytest -q test_spatial_tolerances.py
```

Following the layering in [Understanding the GIS Test Pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/), tighten the bound for unit tests (`0.001` m), relax it for integration runs (`0.01` m), and switch to relative area ratios for end-to-end pipeline checks where upstream transform noise is unavoidable.

## Failure modes and edge cases

1. **Geographic CRS with a metre threshold.** Applying `0.005` to `EPSG:4326` compares ~550 m of slack. `assert_metric_crs` from Step 2 must guard every absolute-distance assertion, or reproject first.
2. **Anti-meridian wrap.** A geometry spanning ±180° longitude produces a near-global bounding box and absurd distances. Densify and reproject to a CRS centred on the feature before measuring, or split at the dateline.
3. **Polar and high-latitude distortion.** In `EPSG:3857` a 1 m tolerance near 80° latitude represents far less ground distance than at the equator because of scale factor. Use a local UTM or polar stereographic CRS for assertions above ~60°.
4. **Empty and `None` geometries.** `Point().distance(other)` returns `inf` and `symmetric_difference` on an empty geometry silently returns the other geometry — assert non-emptiness before measuring, or empties pass area checks by accident.
5. **Mixed Z/M coordinates.** `equals_exact` compares only X/Y; two geometries equal in plan view but differing in elevation pass a 2D tolerance. Assert dimensionality (`has_z`) explicitly when Z is load-bearing.

When tolerance scoping touches anonymized or boundary-defining data, pair these rules with [Scoping Rules for Map Data Validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/) so an over-tolerant assertion never silently passes a cadastral or jurisdictional violation.

## Conclusion

Calibrated, CRS-aware tolerance thresholds turn spatial assertions from a flaky liability into a deterministic gate: choose the bound that matches the assertion family, store it as reviewable config, and prove both directions in pytest. For the full taxonomy of predicates these thresholds protect, return to [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/).

## Related

- [Best Practices for Mocking PostGIS Connections](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/best-practices-for-mocking-postgis-connections/)
- [Automating CRS Validation in CI Pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/)
- [How to Structure pytest-geo for Large Shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/)
- Parent: [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/)
