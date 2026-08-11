---
title: "Testing Coordinate Precision Loss During Conversion"
description: "How to detect and gate coordinate precision loss when geospatial data crosses formats, CRSs, and serializers — float32 downcasting, PROJ pipeline drift, and GDAL rounding — with runnable pytest tolerance checks."
slug: testing-coordinate-precision-loss-during-conversion
type: article
breadcrumb: "Coordinate Precision Loss"
datePublished: 2025-09-18
dateModified: 2026-06-25
math: true
---
# Testing Coordinate Precision Loss During Conversion

Coordinate precision loss during format, CRS, or serialization conversion is a silent failure mode that routinely corrupts spatial joins, invalidates topology, and introduces sub-centimeter drift in high-accuracy pipelines. The tools at the centre of this problem are concrete: `numpy.float32`, the PROJ transformation pipeline behind `pyproj.Transformer`, and the GDAL/OGR `COORDINATE_PRECISION` creation option. This page sits within [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/) because coordinate precision is, fundamentally, a *metadata contract* — the declared `dtype` and CRS of a coordinate array — that must be asserted, not assumed. For GIS QA engineers, data engineers, and platform/DevOps teams, detecting and preventing this drift means moving beyond naive equality assertions toward tolerance-aware tests aligned with the broader [core pipeline architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) and its deterministic predicates.

## Root-Cause Framing: Why Precision Bleeds

Precision degradation rarely stems from a single operation. At the engineering level it emerges from the intersection of binary storage width, transformation engines, and implicit serialization defaults — each of which can independently strip significant digits before any validation runs:

1. **Float32 vs Float64 storage.** GeoJSON, Parquet, and certain PostGIS configurations default to 32-bit floats for coordinate arrays. A 32-bit IEEE 754 float carries a 23-bit mantissa, retaining roughly 7 decimal significant digits — about 1 metre of positional resolution at the equator. High-accuracy survey data, cadastral boundaries, and engineering-grade LiDAR require 64-bit floats (52-bit mantissa, ~15 digits, ~1 cm). The loss is not noise; it is a deterministic truncation of the mantissa.
2. **PROJ transformation pipelines.** Default PROJ pipelines often omit high-accuracy datum-shift grids (e.g., `conus`, `ntv2`, or `ntf_r93`). Without explicit grid parameters or `+towgs84` overrides, transformations introduce systematic offsets that compound across multi-step conversions. See the official [PROJ transformation documentation](https://proj.org/usage/transformation.html) for pipeline configuration standards.
3. **GDAL/OGR export rounding.** Vector drivers apply implicit coordinate truncation during serialization. The `COORDINATE_PRECISION` creation option defaults to 7 for GeoJSON (per RFC 7946) and 15 for Shapefile, but downstream parsers — especially JavaScript-based or lightweight ETL tools — frequently re-serialize at lower precision. Refer to the [GDAL GeoJSON driver specifications](https://gdal.org/drivers/vector/geojson.html) for creation-option overrides.
4. **Implicit ETL type coercion.** GeoPandas, Dask, and PyArrow may silently downcast coordinate arrays during concatenation, partitioning, or schema inference to optimize memory bandwidth. This strips precision *before* validation occurs, making the drift invisible until topology checks fail downstream.

Because the loss is deterministic, it is also testable: given a known input coordinate and a known conversion, the maximum tolerable deviation can be expressed as a fixed bound and asserted in CI.

## Precision Reference and Tolerance Bounds

The table below maps the storage and conversion knobs that govern precision to their effective ground resolution and a recommended assertion threshold. Use it to pick the tolerance constant your `pytest` checks compare against.

| Mechanism | Controlling parameter | Mantissa / digits | Effective resolution | Recommended test tolerance |
| --- | --- | --- | --- | --- |
| 32-bit float storage | `numpy.dtype('float32')` | 23-bit / ~7 digits | ~1 m at equator | reject for cadastral; flag if `dtype != float64` |
| 64-bit float storage | `numpy.dtype('float64')` | 52-bit / ~15 digits | ~1 cm | baseline reference |
| GeoJSON serialization | `COORDINATE_PRECISION` (RFC 7946 default 7) | 7 decimal places | ~1.1 cm at equator | `>= 7` for survey-grade |
| Shapefile serialization | `COORDINATE_PRECISION` (default 15) | full double | ~1 cm | parity with source |
| Datum shift omission | PROJ grid / `+towgs84` | n/a | 0.1–2 m systematic | `< 0.05` m for engineering work |

For a coordinate value $x$ stored as float64 and downcast to float32, the absolute drift is bounded by the machine epsilon of the narrower type:

$$\Delta x = |x - \mathrm{f32}(x)| \le \tfrac{1}{2}\,\varepsilon_{32}\,|x|, \qquad \varepsilon_{32} = 2^{-23} \approx 1.19\times10^{-7}$$

In Web Mercator (`EPSG:3857`) a mid-latitude easting is on the order of $10^{7}$ metres, so the relative epsilon multiplies up to roughly $10^{7}\times\tfrac{1}{2}\varepsilon_{32}\approx 0.6$ m of worst-case drift — which is why projected coordinates are far more sensitive to float32 storage than geographic degrees. This is the core reason the verification step below asserts against an absolute metre tolerance rather than a digit count.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 92 1014 158" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Data-flow diagram of coordinate precision loss. A float64 source coordinate passes left to right through three lossy stages, each adding drift: a PROJ transform without a datum grid adds 0.1 to 2 metres of systematic offset, a float32 downcast in Arrow or Parquet adds about 0.6 metres in projected space, and GeoJSON serialization at 7 decimal places adds about 1.1 centimetres of quantization. The accumulated drift feeds a tolerance gate that asks whether it is at or below 0.01 metres, branching to a PASS outcome that stays within contract or a FAIL outcome that breaches the gate.">
  <rect class="svg-bg" x="-4" y="92" width="1014" height="158" fill="var(--bg)"/>
  <title>Coordinate precision loss data flow with a tolerance gate</title>
  <desc>A horizontal pipeline. A float64 source coordinate, the accuracy contract, flows through three boxes in series. Stage one is a PROJ transform with no datum grid, contributing 0.1 to 2 metres of systematic offset. Stage two is a float32 downcast in Arrow or Parquet, contributing roughly 0.6 metres of worst-case drift in projected coordinates. Stage three is GeoJSON serialization at 7 decimal places per RFC 7946, contributing about 1.1 centimetres of quantization. The cumulative drift arrives at a diamond-shaped tolerance gate that tests whether it is less than or equal to 0.01 metres, splitting into a PASS branch, keep float64 and stay within contract, and a FAIL branch, drift breaches the gate.</desc>
  <g font-family="sans-serif">
    <defs>
      <marker id="cpl-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0,0 L10,5 L0,10 z" fill="var(--brand, currentColor)" stroke="none"/>
      </marker>
    </defs>
    <!-- Connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.6" marker-end="url(#cpl-arrow)">
      <line x1="192" y1="160" x2="226" y2="160"/>
      <line x1="392" y1="160" x2="406" y2="160"/>
      <line x1="572" y1="160" x2="586" y2="160"/>
      <line x1="752" y1="160" x2="769" y2="160"/>
      <line x1="868" y1="138" x2="906" y2="128"/>
      <line x1="868" y1="182" x2="906" y2="192"/>
    </g>
    <!-- Source -->
    <rect x="12" y="120" width="180" height="80" rx="8" stroke-width="1.6"/>
    <text x="102" y="146" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">float64 source</text>
    <text x="102" y="163" text-anchor="middle" font-size="9.5" fill="currentColor">coordinate</text>
    <text x="102" y="179" text-anchor="middle" font-size="8.5" fill="currentColor">declared accuracy contract</text>
    <text x="102" y="231" text-anchor="middle" font-size="10" fill="currentColor">&#916; = 0 (reference)</text>
    <!-- Stage 1 -->
    <rect x="232" y="120" width="160" height="80" rx="8" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="312" y="152" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">PROJ transform</text>
    <text x="312" y="170" text-anchor="middle" font-size="9.5" fill="currentColor">no datum grid</text>
    <text x="312" y="231" text-anchor="middle" font-size="10" fill="var(--brand, currentColor)">+0.1&#8211;2 m systematic</text>
    <!-- Stage 2 -->
    <rect x="412" y="120" width="160" height="80" rx="8" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="492" y="152" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">float32 downcast</text>
    <text x="492" y="170" text-anchor="middle" font-size="9.5" fill="currentColor">Arrow / Parquet</text>
    <text x="492" y="231" text-anchor="middle" font-size="10" fill="var(--brand, currentColor)">+~0.6 m projected</text>
    <!-- Stage 3 -->
    <rect x="592" y="120" width="160" height="80" rx="8" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="672" y="152" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">GeoJSON write</text>
    <text x="672" y="170" text-anchor="middle" font-size="9.5" fill="currentColor">7 dp &#183; RFC 7946</text>
    <text x="672" y="231" text-anchor="middle" font-size="10" fill="var(--brand, currentColor)">+~1.1 cm quantization</text>
    <!-- Tolerance gate (diamond) -->
    <path d="M835,108 L895,160 L835,212 L775,160 Z" stroke-width="1.6"/>
    <text x="835" y="153" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">Tolerance</text>
    <text x="835" y="169" text-anchor="middle" font-size="9.5" fill="currentColor">&#8804; 0.01 m ?</text>
    <!-- Outcomes -->
    <rect x="908" y="108" width="86" height="42" rx="6" stroke-width="1.4"/>
    <text x="951" y="126" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">PASS</text>
    <text x="951" y="140" text-anchor="middle" font-size="8.5" fill="currentColor">within contract</text>
    <rect x="908" y="170" width="86" height="42" rx="6" stroke-width="1.4"/>
    <text x="951" y="188" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">FAIL</text>
    <text x="951" y="202" text-anchor="middle" font-size="8.5" fill="currentColor">breaches gate</text>
  </g>
</svg>

## Step-by-Step Implementation

The following pattern isolates the exact deviation threshold that triggers topology failures and integrates directly into a `pytest` suite. It is written against Shapely 2.x, GeoPandas 0.14+, pyproj 3.6+, and pytest 7+.

**Step 1 — Establish a float64 reference geometry.** Pin the input as `float64` explicitly so the source of truth cannot be silently downcast by NumPy's default promotion rules.

```python
import numpy as np
import geopandas as gpd
from shapely.geometry import Point
from pyproj import Transformer

# float64 reference — the accuracy contract anchors here
ref_coords = np.array([[-122.4194155, 37.7749295]], dtype=np.float64)
ref_gdf = gpd.GeoDataFrame(
    geometry=[Point(ref_coords[0])], crs="EPSG:4326"
)
```

**Step 2 — Transform with an explicit, pinned PROJ pipeline.** Use `always_xy=True` to avoid axis-order surprises and capture the full-precision projected coordinate before any storage step.

```python
transformer = Transformer.from_crs(
    "EPSG:4326", "EPSG:3857", always_xy=True
)
x64, y64 = transformer.transform(ref_coords[0, 0], ref_coords[0, 1])
```

**Step 3 — Simulate the lossy storage step.** Downcasting to `float32` reproduces what Parquet/Arrow pipelines do under default schema inference.

```python
x32 = np.float32(x64)
y32 = np.float32(y64)
```

**Step 4 — Quantify the drift in projection units (metres).** Compute the per-axis absolute delta and take the worst case.

```python
drift_x = abs(x64 - float(x32))
drift_y = abs(y64 - float(y32))
max_drift = max(drift_x, drift_y)
```

**Step 5 — Compare against a configured tolerance.** Load the threshold from a data contract rather than hard-coding it, mirroring how [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) are configured for every geometric assertion on this site.

```python
TOLERANCE_METERS = 0.01  # cadastral-grade; load from YAML/JSON contract in CI
assert max_drift <= TOLERANCE_METERS, (
    f"Precision drift {max_drift:.6f} m exceeds {TOLERANCE_METERS} m"
)
```

Running this against a mid-latitude point reveals that float32 serialization in Web Mercator space typically introduces ~0.05–0.15 m of drift, immediately flagging datasets that claim sub-centimeter accuracy they cannot actually deliver.

### How much position each representation can hold

Precision loss is not mysterious once the representable step size is written down next to the coordinate magnitude. A float32 has roughly seven significant decimal digits; a projected easting in a UTM zone is six or seven digits before the decimal point, which leaves essentially nothing after it. That single arithmetic fact explains most "the data moved slightly" reports.

| Representation | Significant digits | Step at a 500 000 m easting | Step at 50° latitude in degrees |
|----------------|--------------------|-----------------------------|----------------------------------|
| float64 | ~15–17 | sub-nanometre | sub-nanometre |
| float32 | ~7 | ~0.03 m | ~4 m |
| GeoJSON, 7 decimals | fixed 7 dp | ~1 cm equivalent | ~1.1 cm |
| GeoJSON, 6 decimals | fixed 6 dp | ~10 cm equivalent | ~11 cm |
| Integer grid, 1 cm | exact on grid | 0.01 m | not applicable |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why float32 loses metres in projected coordinates but not in geographic ones. A float32 carries about seven significant digits in total. A projected easting of five hundred thousand point one two consumes six digits before the decimal point, leaving roughly one digit after it, so the representable step is about three centimetres and grows with the magnitude of the coordinate. A latitude of fifty point one two three four five consumes two digits before the point, leaving five after it, so the step is far smaller in absolute terms but corresponds to about four metres on the ground because a degree is large. The conclusion drawn is that a float32 downcast must be evaluated in the CRS the data is stored in, not in the abstract.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Where a float32's seven digits go, by CRS</title>
  <desc>Two number layouts compared. The projected case shows the value five hundred thousand point one two, with six digit positions consumed before the decimal separator and only about one remaining after it within the float32 budget; the resulting representable step is roughly three centimetres and grows as the easting grows. The geographic case shows fifty point one two three four five, with two digit positions before the separator and five after; the absolute step is tiny but, because one degree spans about a hundred and eleven kilometres, it corresponds to metres on the ground. A closing note states that the same downcast produces different ground error in different coordinate reference systems, so the test must be written against the CRS actually in use.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">float32 budget: ~7 significant digits</text>
    <text x="8" y="56" font-size="11" font-weight="bold" fill="currentColor">Projected easting</text>
    <g font-family="monospace" font-size="20" fill="currentColor">
      <text x="8" y="92">5 0 0 0 0 0</text>
      <text x="140" y="92">.</text>
      <text x="158" y="92">1 2</text>
    </g>
    <line x1="8" y1="100" x2="130" y2="100" stroke-width="2.4" stroke="var(--accent-purple, currentColor)"/>
    <line x1="158" y1="100" x2="192" y2="100" stroke-width="2.4" stroke="var(--brand, currentColor)"/>
    <text x="69" y="118" text-anchor="middle" font-size="9.5" fill="currentColor">6 digits spent here</text>
    <text x="175" y="118" text-anchor="middle" font-size="9.5" fill="currentColor">~1 left</text>
    <text x="8" y="142" font-size="11" font-weight="bold" fill="currentColor">step &#8776; 0.03 m — and grows with the easting</text>
    <text x="420" y="56" font-size="11" font-weight="bold" fill="currentColor">Geographic latitude</text>
    <g font-family="monospace" font-size="20" fill="currentColor">
      <text x="420" y="92">5 0</text>
      <text x="458" y="92">.</text>
      <text x="476" y="92">1 2 3 4 5</text>
    </g>
    <line x1="420" y1="100" x2="452" y2="100" stroke-width="2.4" stroke="var(--accent-purple, currentColor)"/>
    <line x1="476" y1="100" x2="586" y2="100" stroke-width="2.4" stroke="var(--brand, currentColor)"/>
    <text x="436" y="118" text-anchor="middle" font-size="9.5" fill="currentColor">2 spent</text>
    <text x="531" y="118" text-anchor="middle" font-size="9.5" fill="currentColor">5 left</text>
    <text x="420" y="142" font-size="11" font-weight="bold" fill="currentColor">step tiny in degrees &#8212; but &#8776; 4 m on the ground</text>
    <line x1="8" y1="166" x2="792" y2="166" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="188" font-size="10.5" fill="currentColor">The same downcast produces different ground error in different coordinate reference systems, and in opposite directions from what intuition suggests:</text>
    <text x="8" y="208" font-size="10.5" fill="currentColor">the projected case looks worse on paper and is usually better in practice, because a degree is a very large unit.</text>
    <text x="8" y="234" font-size="10.5" font-weight="bold" fill="currentColor">Consequence for the test: assert the drift in metres after projecting, never in the storage units, or the budget means nothing.</text>
  </g>
</svg>

The table also explains why the GeoJSON rows are constant while the float32 rows are not. Fixed decimal serialisation quantises absolutely — seven decimal places is about a centimetre of latitude anywhere on Earth — whereas floating-point quantises *relatively*, so the error grows with the coordinate's magnitude. A pipeline that reprojects into a coordinate system with large false eastings and then downcasts is combining the two worst cases, and it is the specific combination behind most reports of features drifting by a few centimetres for no visible reason.

## Verification Pattern

Wrap the logic as a parameterized test so it runs as a deterministic CI gate. The following is copy-button-ready and exits non-zero the moment any sampled coordinate breaches the contract:

```python
import numpy as np
import pytest
from pyproj import Transformer

TRANSFORMER = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)
TOLERANCE_METERS = 0.01

@pytest.mark.parametrize("lon,lat", [
    (-122.4194155, 37.7749295),   # San Francisco
    (151.2092955, -33.8688197),   # Sydney
    (139.6917060, 35.6894875),    # Tokyo
])
def test_float32_storage_preserves_tolerance(lon, lat):
    x64, y64 = TRANSFORMER.transform(lon, lat)
    drift = max(abs(x64 - float(np.float32(x64))),
                abs(y64 - float(np.float32(y64))))
    assert drift <= TOLERANCE_METERS, f"{drift:.6f} m > {TOLERANCE_METERS} m"
```

Run it directly with `pytest -q test_precision.py`, or as a one-liner smoke check in a pre-commit hook:

```bash
python -c "import numpy as np; from pyproj import Transformer; t=Transformer.from_crs('EPSG:4326','EPSG:3857',always_xy=True); x,y=t.transform(-122.4194155,37.7749295); print(max(abs(x-float(np.float32(x))),abs(y-float(np.float32(y)))))"
```

A non-zero exit (or a printed value above your tolerance) is the signal to keep coordinates in `float64` end-to-end or to widen the accuracy contract deliberately rather than by accident.

### Attributing the loss to a stage

Knowing that a coordinate moved is not actionable; knowing *which* conversion moved it is. Because the losses are independent and roughly additive, a single instrumented pass through the pipeline attributes each contribution without any guesswork — measure once per stage against the float64 reference rather than only at the end.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A stacked budget showing how each conversion stage contributes to total coordinate drift. The datum transform without a grid file contributes the largest share at about one metre and is systematic. The float32 downcast contributes about three centimetres and scales with coordinate magnitude. Serialisation at seven decimal places contributes about one centimetre and is a fixed quantisation. A tolerance line marks the contract budget. Because the contributions are independent and additive, measuring at each stage identifies the dominant one immediately, and the diagram notes that only the largest contributor is worth optimising.">
  <rect class="svg-bg" x="0" y="0" width="820" height="262" fill="var(--bg)"/>
  <title>Per-stage contribution to total coordinate drift</title>
  <desc>A horizontal stacked bar decomposing total drift by stage. The largest segment is the datum transform performed without its grid shift file, contributing roughly one metre and described as systematic, meaning every feature moves by the same vector. A much smaller segment is the float32 downcast at roughly three centimetres, described as magnitude-scaled. The smallest segment is serialisation at seven decimal places, roughly one centimetre, described as fixed quantisation. A dashed vertical line marks the contract tolerance, which the total exceeds. Annotations note that the contributions are independent and additive, so per-stage measurement identifies the dominant term at once, and that only the dominant term is worth addressing.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Total drift, decomposed by stage</text>
    <rect x="8" y="40" width="520" height="44" rx="6" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="268" y="60" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">datum transform, no grid file</text>
    <text x="268" y="76" text-anchor="middle" font-size="10" fill="currentColor">&#8776; 1 m &#183; systematic &#183; same vector for every feature</text>
    <rect x="536" y="40" width="130" height="44" rx="6" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="601" y="60" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">float32</text>
    <text x="601" y="76" text-anchor="middle" font-size="9.5" fill="currentColor">&#8776; 3 cm &#183; scales</text>
    <rect x="674" y="40" width="70" height="44" rx="6" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="709" y="60" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">7 dp</text>
    <text x="709" y="76" text-anchor="middle" font-size="9.5" fill="currentColor">&#8776; 1 cm</text>
    <line x1="300" y1="30" x2="300" y2="104" stroke-width="1.5" stroke-dasharray="6 4" stroke="var(--brand, currentColor)"/>
    <text x="306" y="102" font-size="10" font-weight="bold" fill="currentColor">contract tolerance</text>
    <text x="8" y="140" font-size="10.5" fill="currentColor">The total already exceeds the budget before the second and third stages contribute anything at all.</text>
    <line x1="8" y1="160" x2="812" y2="160" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="184" font-size="10.5" font-weight="bold" fill="currentColor">Attribution rule: measure against the float64 reference after every stage, not once at the end.</text>
    <text x="8" y="206" font-size="10.5" fill="currentColor">Because the terms are independent and additive, one instrumented run names the dominant one — and only the dominant one is worth optimising.</text>
    <text x="8" y="228" font-size="10.5" fill="currentColor">Removing the float32 downcast here would change the total by three per cent; installing the grid file removes ninety-six per cent of it.</text>
    <text x="8" y="250" font-size="10.5" fill="currentColor">A team that starts with the cheapest fix rather than the largest term spends a sprint moving the number by nothing anyone can measure.</text>
  </g>
</svg>

## Failure Modes and Edge Cases

Precision testing has spatial corner cases that a naive metre-tolerance check will miss. Cover these explicitly:

1. **Anti-meridian wrap (±180° longitude).** Float32 storage near the ±180° seam can flip a coordinate across the meridian after rounding, turning a 1 cm drift into a globe-spanning artifact once the geometry is reprojected. Test points at `179.9999999` and `-179.9999999` and assert the sign is preserved, not just the magnitude.
2. **Polar CRS and high northings.** In polar stereographic or UTM zones at extreme latitudes, the projected coordinate magnitude grows, and the relative epsilon analysis above means absolute drift scales with it. A tolerance tuned for mid-latitude Web Mercator may silently pass dangerous drift near the poles — parameterize the tolerance per CRS unit and extent.
3. **Empty and null geometries.** A `Point()` with no coordinates, or a null geometry slot in a GeoDataFrame, raises on `.transform()` or returns `inf`/`nan`. Guard with `geom.is_empty` and assert that null handling is explicit so a missing coordinate is never mistaken for a zero-drift pass.
4. **Mixed Z/M coordinates.** Downcasting a 3D or measured geometry can corrupt the Z or M ordinate while leaving X/Y intact, so an X/Y-only drift check reports a false pass. Extend the delta computation across all ordinates returned by `shapely.get_coordinates(geom, include_z=True)`.
5. **Repeated round-trips.** A single conversion may sit within tolerance, but ETL stages that reproject and re-serialize repeatedly accumulate drift. Assert against the *original* float64 reference after the full pipeline, not against the previous stage, so error compounding is caught. This is the same parity discipline applied when [comparing GeoJSON vs Shapefile outputs](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/) across formats.

## Conclusion

Coordinate precision loss is not a theoretical edge case; it is a deterministic consequence of mantissa width, transformation defaults, and implicit type coercion — and because it is deterministic, it is fully testable with fixed tolerance bounds. By pinning `float64`, configuring explicit PROJ pipelines, and gating drift in CI, engineering teams eliminate silent spatial degradation before it corrupts analytics or breaks production topology. For the broader contract layer this check belongs to, return to [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/).

## Related

- [Comparing GeoJSON vs Shapefile outputs in tests](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/)
- [Validating polygon topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/)
- [Running async spatial tests with pytest-asyncio](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/running-async-spatial-tests-with-pytest-asyncio/)
- Parent: [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/)
