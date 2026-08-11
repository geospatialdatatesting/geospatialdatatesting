---
title: "Automating CRS Validation in CI Pipelines"
description: "Enforce deterministic Coordinate Reference System checks on every commit. A pyproj + GDAL validation engine, a GitHub Actions gate, round-trip tolerance math, and the axis-order edge cases that silently corrupt spatial data."
slug: automating-crs-validation-in-ci-pipelines
type: article
breadcrumb: "Automating CRS Validation in CI"
datePublished: 2025-11-12
dateModified: 2026-06-25
math: true
---

# Automating CRS Validation in CI Pipelines

Coordinate Reference System (CRS) mismatches remain one of the most insidious failure modes in spatial data engineering. Unlike syntactic schema violations, CRS drift often passes initial ingestion, only to surface downstream as silent geometric distortion, failed spatial joins, or corrupted tile caches. This page shows how to build a deterministic CRS gate with `pyproj`, GDAL, and GitHub Actions so that no dataset reaches staging with the wrong authority code or axis order. It is a concrete implementation of the broader [scoping rules for map data validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/) — the parent guide that defines which contracts each layer must satisfy before it enters a pipeline.

## Root-Cause Framing: Why CRS Validation Fails in CI

When CRS validation breaks in continuous integration, the failure rarely stems from a single malformed file. It emerges from a convergence of library version drift, lazy evaluation semantics, and ambiguous authority definitions.

1. **PROJ 6+ axis-order reversal.** Modern `pyproj` and GDAL default to `axis_order=always_xy` for geographic CRSs, whereas legacy pipelines assumed `lat,lon`. CI runners with updated dependencies will reject datasets that previously passed, or — worse — silently invert coordinates during transformation. The [PROJ documentation](https://proj.org/usage/quickstart.html) details this behavioral shift and mandates explicit axis-order declarations.
2. **WKT vs. PROJ-string drift.** Many ingestion tools serialize CRS as PROJ4 strings, which lack axis metadata and authority codes. When downstream consumers parse these strings, `pyproj` cannot guarantee equivalence to the original EPSG definition, causing assertion mismatches during spatial joins.
3. **Lazy GDAL evaluation.** Libraries like `rasterio` and `geopandas` defer CRS parsing until data is explicitly accessed. In CI, validation scripts that only inspect file headers may pass while actual coordinate transformations fail during spatial operations.
4. **Deprecated EPSG codes.** The [EPSG Geodetic Parameter Registry](https://epsg.org/) periodically retires or redefines codes (for example `EPSG:3857` vs. `ESRI:102100`). Pipelines that hardcode expected codes without an equivalence policy fail on perfectly valid legacy datasets.

Grounding these failure vectors in the wider discipline of [geospatial QA fundamentals and architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) matters because a CRS check is only useful when it is treated as a first-class contract rather than an afterthought.

## Where CRS Checks Sit: Pyramid Layer and Assertion Type

CRS validation must align with established testing methodology. Within the [GIS test pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/), CRS checks belong at the base: fast, deterministic, executed on every commit, and never deferred to heavy integration or end-to-end rendering tests.

When designing the logic, map each check to the right category in [spatial assertion types](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/). CRS validation is a *structural* assertion (metadata correctness) rather than a *geometric* assertion (topology or coordinate bounds). Structural assertions fail fast, consume minimal memory, and integrate cleanly into pre-commit hooks. Decoupling CRS validation from heavy spatial operations gives sub-second feedback without sacrificing accuracy.

## Parameter Reference

The validator below is driven by a small, version-controlled config. The table fixes the contract each key enforces and the library that owns it.

| Config key | Type | Library / API | Purpose | Default |
| --- | --- | --- | --- | --- |
| `expected_crs` | `str \| int \| CRS` | `pyproj.CRS.from_user_input` | Canonical authority code the layer must match | — (required) |
| `axis_order` | `str` | `pyproj` axis-info direction | Enforce `always_xy` vs. `authority` ordering | `always_xy` |
| `vector_exts` | `set[str]` | `geopandas.read_file` | Extensions routed to the vector path | `.geojson .shp .gpkg .parquet` |
| `raster_exts` | `set[str]` | `rasterio.open` | Extensions routed to the raster path | `.tif .tiff .nc .vrt` |
| `roundtrip_tol_m` | `float` | `pyproj.Transformer` | Max residual for a forward+inverse round trip | `1e-3` |
| `allow_equivalent` | `bool` | `CRS.equals(..., ignore_axis_order)` | Accept `ESRI:102100` ≡ `EPSG:3857` | `True` |

CRS identity itself is boolean, but where a layer is reprojected, a round-trip check guards against lossy transformation pipelines. Transform a representative coordinate forward into the target CRS and back, then require the planar residual to stay within `roundtrip_tol_m`:

$$
\varepsilon = \bigl\lVert \mathbf{p} - T^{-1}\!\left(T(\mathbf{p})\right) \bigr\rVert_2 \le \tau_{\text{roundtrip}}
$$

where $\mathbf{p}$ is the source coordinate, $T$ the forward transformation, and $\tau_{\text{roundtrip}}$ the tolerance in target-CRS linear units (metres for projected, degrees for geographic — never mix the two in one threshold).

## Step-by-Step Implementation

### Step 1 — Build the validation engine (pyproj 3.6+, geopandas 0.14+, rasterio 1.3+)

The module routes each dataset by extension, then enforces a single CRS-equality gate shared by the vector and raster paths. Authority codes are normalized to `pyproj.CRS` so vector and raster definitions are compared on equal footing.

```python
# crs_validator.py
import logging
from pathlib import Path
from typing import Union

import geopandas as gpd
import rasterio
from pyproj.crs import CRS
from pyproj.exceptions import CRSError

logger = logging.getLogger(__name__)


class CRSValidationError(Exception):
    """Raised when a dataset fails CRS validation against expected parameters."""


class CRSValidator:
    """Deterministic CRS validator for CI/CD pipelines."""

    def __init__(
        self,
        expected_crs: Union[str, int, CRS],
        axis_order: str = "always_xy",
    ):
        self.expected_crs = CRS.from_user_input(expected_crs)
        self.axis_order = axis_order

    def _resolve_axis_order(self, crs: CRS) -> str:
        """Determine if a geographic CRS uses XY or YX axis ordering."""
        try:
            return crs.axis_info[0].direction if crs.is_geographic else "xy"
        except IndexError:
            return "unknown"

    def validate_vector(self, path: Path) -> bool:
        """Validate CRS for vector datasets (GeoJSON, Shapefile, GeoPackage, ...)."""
        # rows=0 reads schema only — no geometry data loaded into memory
        gdf = gpd.read_file(path, rows=0)
        actual_crs = gdf.crs
        if actual_crs is None:
            raise CRSValidationError(f"No CRS defined in {path}")

        if not actual_crs.equals(self.expected_crs):
            raise CRSValidationError(
                f"CRS mismatch in {path}: expected {self.expected_crs.to_epsg()}, "
                f"found {actual_crs.to_epsg()}"
            )

        axis = self._resolve_axis_order(actual_crs)
        if axis != self.axis_order and actual_crs.is_geographic:
            logger.warning(
                "Axis order mismatch in %s: expected %s, found %s",
                path, self.axis_order, axis,
            )
        return True

    def validate_raster(self, path: Path) -> bool:
        """Validate CRS for raster datasets (GeoTIFF, NetCDF, ...)."""
        with rasterio.open(path) as src:
            if not src.crs:
                raise CRSValidationError(f"No CRS defined in raster {path}")

            # rasterio returns its own CRS type; normalize to pyproj for comparison
            actual_crs = CRS.from_wkt(src.crs.to_wkt())
            if not actual_crs.equals(self.expected_crs):
                raise CRSValidationError(
                    f"Raster CRS mismatch in {path}: expected {self.expected_crs.to_epsg()}, "
                    f"found {actual_crs.to_epsg()}"
                )
        return True

    def run(self, dataset_path: Path) -> bool:
        """Route validation based on file extension."""
        suffix = dataset_path.suffix.lower()
        vector_exts = {".geojson", ".shp", ".gpkg", ".parquet", ".csv"}

        if suffix in vector_exts:
            return self.validate_vector(dataset_path)
        elif suffix in {".tif", ".tiff", ".nc", ".vrt"}:
            return self.validate_raster(dataset_path)
        else:
            raise ValueError(f"Unsupported format: {suffix}")
```

The control flow is a route-then-gate:

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 760 458" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Route-then-gate control flow of the CRS validator. A dataset path enters a File extension decision. Vector extensions route to validate_vector, raster extensions route to validate_raster, and unsupported extensions raise a ValueError immediately. The vector and raster paths merge into a single CRS-equals-expected decision: a yes returns True, a no raises CRSValidationError.">
  <rect class="svg-bg" x="0" y="0" width="760" height="458" fill="var(--bg)"/>
  <title>The validator routes by file extension, then both data paths share one CRS-equality gate</title>
  <desc>The dataset path flows into a File extension diamond with three branches. The vector branch reaches validate_vector and the raster branch reaches validate_raster; the unsupported branch terminates in raise ValueError. validate_vector and validate_raster both feed a shared CRS equals expected diamond, whose yes branch returns True and whose no branch raises CRSValidationError.</desc>
  <g font-family="sans-serif">
    <!-- input -->
    <rect x="300" y="12" width="160" height="38" rx="8" stroke-width="1.5"/>
    <text x="380" y="36" text-anchor="middle" font-size="12" font-family="monospace" fill="currentColor">dataset path</text>
    <!-- extension decision -->
    <polygon points="380,72 456,108 380,144 304,108" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="380" y="112" text-anchor="middle" font-size="12" fill="currentColor">File extension?</text>
    <!-- route boxes -->
    <rect x="70" y="180" width="180" height="46" rx="8" stroke-width="1.5"/>
    <text x="160" y="208" text-anchor="middle" font-size="12" font-family="monospace" fill="currentColor">validate_vector()</text>
    <rect x="290" y="180" width="180" height="46" rx="8" stroke-width="1.5"/>
    <text x="380" y="208" text-anchor="middle" font-size="12" font-family="monospace" fill="currentColor">validate_raster()</text>
    <rect x="520" y="180" width="180" height="46" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="610" y="208" text-anchor="middle" font-size="12" font-family="monospace" fill="currentColor">raise ValueError</text>
    <!-- gate decision -->
    <polygon points="270,262 360,300 270,338 180,300" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="270" y="297" text-anchor="middle" font-size="11" fill="currentColor">CRS equals</text>
    <text x="270" y="311" text-anchor="middle" font-size="11" fill="currentColor">expected?</text>
    <!-- outcomes -->
    <rect x="70" y="400" width="190" height="44" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="165" y="427" text-anchor="middle" font-size="12" font-family="monospace" fill="currentColor">return True</text>
    <rect x="400" y="400" width="240" height="44" rx="8" stroke-width="1.5"/>
    <text x="520" y="427" text-anchor="middle" font-size="11" font-family="monospace" fill="currentColor">raise CRSValidationError</text>
    <!-- connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="380" y1="50" x2="380" y2="72"/>
      <line x1="304" y1="108" x2="160" y2="108"/>
      <line x1="160" y1="108" x2="160" y2="180"/>
      <line x1="380" y1="144" x2="380" y2="180"/>
      <line x1="456" y1="108" x2="610" y2="108"/>
      <line x1="610" y1="108" x2="610" y2="180"/>
      <line x1="160" y1="226" x2="160" y2="245"/>
      <line x1="380" y1="226" x2="380" y2="245"/>
      <line x1="160" y1="245" x2="380" y2="245"/>
      <line x1="270" y1="245" x2="270" y2="262"/>
      <line x1="180" y1="300" x2="165" y2="300"/>
      <line x1="165" y1="300" x2="165" y2="400"/>
      <line x1="360" y1="300" x2="520" y2="300"/>
      <line x1="520" y1="300" x2="520" y2="400"/>
      <polygon points="375,72 385,72 380,80" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="155,180 165,180 160,188" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="375,180 385,180 380,188" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="605,180 615,180 610,188" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="265,262 275,262 270,270" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="160,400 170,400 165,408" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="515,400 525,400 520,408" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <!-- edge labels -->
    <g font-size="10" fill="currentColor">
      <text x="232" y="100" text-anchor="middle">vector</text>
      <text x="394" y="166" text-anchor="start">raster</text>
      <text x="533" y="100" text-anchor="middle">unsupported</text>
      <text x="178" y="352" text-anchor="start">yes</text>
      <text x="533" y="352" text-anchor="start">no</text>
    </g>
  </g>
</svg>

### Step 2 — Add the round-trip tolerance guard

For layers that are reprojected in-pipeline, assert the residual from the formula above stays bounded. This catches degenerate transformation graphs (missing grid shift files, no datum pipeline) that `CRS.equals` cannot see.

```python
# roundtrip.py
from pyproj import Transformer


def roundtrip_residual_m(src_crs, dst_crs, x: float, y: float) -> float:
    """Forward+inverse transform residual in source-CRS units."""
    fwd = Transformer.from_crs(src_crs, dst_crs, always_xy=True)
    inv = Transformer.from_crs(dst_crs, src_crs, always_xy=True)
    xb, yb = inv.transform(*fwd.transform(x, y))
    return ((x - xb) ** 2 + (y - yb) ** 2) ** 0.5
```

### Step 3 — Gate it in GitHub Actions across a version matrix

Embed the validator as a dedicated stage. Running a Python/GDAL matrix surfaces the axis-order regressions described above before they reach a developer's machine.

```yaml
# .github/workflows/crs-validation.yml
name: CRS Validation Pipeline
on: [push, pull_request]

jobs:
  validate-crs:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        python-version: ["3.11", "3.12"]
    steps:
      - uses: actions/checkout@v5
      - name: Set up Python ${{ matrix.python-version }}
        uses: actions/setup-python@v6
        with:
          python-version: ${{ matrix.python-version }}
      - name: Install dependencies
        run: |
          python -m pip install --upgrade pip
          pip install geopandas rasterio pyproj pytest
      - name: Run CRS Validation
        run: |
          python -c "
          from pathlib import Path
          from crs_validator import CRSValidator, CRSValidationError
          import logging
          logging.basicConfig(level=logging.INFO)

          validator = CRSValidator(expected_crs='EPSG:4326', axis_order='always_xy')
          test_files = [f for f in Path('data/').rglob('*') if f.is_file()]
          for f in test_files:
              try:
                  validator.run(f)
                  print(f'PASS: {f.name}')
              except (CRSValidationError, ValueError) as e:
                  print(f'FAIL: {f.name}: {e}')
                  raise SystemExit(1)
          "
```

For local development, wrap the validator in a `pre-commit` hook so CRS drift is caught before a push — shifting the check left and reducing CI queue congestion.

### Reading the residual, not just the maximum

A CI job that reports only the largest round-trip residual throws away the signal that tells you *which* defect you have. Plot or bucket the residuals against position and three unmistakable signatures appear, each with a different fix.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three residual signatures from a CRS round-trip check, shown as scatter panels. In the first, every point is displaced by the same vector, indicating a missing datum grid file. In the second, displacement grows with distance from the projection origin, indicating precision loss or a wrong zone. In the third, points are mirrored across the diagonal, indicating a latitude and longitude axis order swap. Each panel names the fix: install the grid, pin the operation or split the zone, and set always_xy on the transformer.">
  <rect class="svg-bg" x="0" y="0" width="820" height="250" fill="var(--bg)"/>
  <title>Three residual signatures and what each one means</title>
  <desc>Three square scatter panels side by side. Panel one, titled systematic offset, shows every expected point paired with an actual point displaced by an identical short vector; the diagnosis is a missing datum grid file and the fix is to install the PROJ grid package. Panel two, titled magnitude-scaled drift, shows residual arrows that are tiny near the projection origin and grow towards the edge; the diagnosis is precision loss or the wrong UTM zone and the fix is to pin the operation or split the data by zone. Panel three, titled axis swap, shows points reflected across the diagonal so that x and y have exchanged roles; the diagnosis is latitude and longitude order and the fix is to construct the transformer with always_xy set to true.</desc>
  <g font-family="sans-serif">
    <!-- panel 1 -->
    <rect x="8" y="26" width="248" height="150" rx="8" stroke-width="1.3"/>
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">1 · Systematic offset</text>
    <g stroke-width="1.3">
      <circle cx="60" cy="70" r="3.4"/><circle cx="130" cy="56" r="3.4"/><circle cx="190" cy="104" r="3.4"/><circle cx="96" cy="140" r="3.4"/><circle cx="212" cy="150" r="3.4"/>
    </g>
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <circle cx="78" cy="82" r="3.4"/><circle cx="148" cy="68" r="3.4"/><circle cx="208" cy="116" r="3.4"/><circle cx="114" cy="152" r="3.4"/><circle cx="230" cy="162" r="3.4"/>
      <line x1="63" y1="73" x2="74" y2="79"/><line x1="133" y1="59" x2="144" y2="65"/><line x1="193" y1="107" x2="204" y2="113"/><line x1="99" y1="143" x2="110" y2="149"/><line x1="215" y1="153" x2="226" y2="159"/>
    </g>
    <text x="20" y="196" font-size="10" fill="currentColor">every point moved by the same vector</text>
    <text x="20" y="214" font-size="10.5" font-weight="bold" fill="currentColor">→ missing datum grid</text>
    <text x="20" y="232" font-size="10" fill="currentColor">install the PROJ grid package</text>
    <!-- panel 2 -->
    <rect x="286" y="26" width="248" height="150" rx="8" stroke-width="1.3"/>
    <text x="286" y="18" font-size="11.5" font-weight="bold" fill="currentColor">2 · Magnitude-scaled drift</text>
    <circle cx="322" cy="158" r="4" stroke-width="1.3" stroke-dasharray="2 2"/>
    <text x="332" y="170" font-size="9" fill="currentColor">origin</text>
    <g stroke="var(--accent-blue, currentColor)" stroke-width="1.5">
      <line x1="352" y1="140" x2="356" y2="137"/><polygon points="354,133 360,137 354,141" fill="var(--accent-blue, currentColor)" stroke="none"/>
      <line x1="400" y1="114" x2="410" y2="107"/><polygon points="407,102 416,107 407,112" fill="var(--accent-blue, currentColor)" stroke="none"/>
      <line x1="452" y1="86" x2="470" y2="74"/><polygon points="466,68 478,74 466,80" fill="var(--accent-blue, currentColor)" stroke="none"/>
      <line x1="492" y1="60" x2="518" y2="44"/><polygon points="513,37 528,44 513,51" fill="var(--accent-blue, currentColor)" stroke="none"/>
    </g>
    <text x="298" y="196" font-size="10" fill="currentColor">error grows with distance from origin</text>
    <text x="298" y="214" font-size="10.5" font-weight="bold" fill="currentColor">→ wrong zone or precision loss</text>
    <text x="298" y="232" font-size="10" fill="currentColor">pin the operation; split by zone</text>
    <!-- panel 3 -->
    <rect x="564" y="26" width="248" height="150" rx="8" stroke-width="1.3"/>
    <text x="564" y="18" font-size="11.5" font-weight="bold" fill="currentColor">3 · Axis swap</text>
    <line x1="580" y1="42" x2="796" y2="160" stroke-width="1.2" stroke-dasharray="4 4"/>
    <g stroke-width="1.3">
      <circle cx="614" cy="66" r="3.4"/><circle cx="660" cy="82" r="3.4"/><circle cx="700" cy="60" r="3.4"/>
    </g>
    <g stroke="var(--accent-purple, currentColor)" stroke-width="1.4">
      <circle cx="654" cy="112" r="3.4"/><circle cx="690" cy="140" r="3.4"/><circle cx="646" cy="150" r="3.4"/>
    </g>
    <g stroke="var(--accent-purple, currentColor)" stroke-width="1.1" stroke-dasharray="3 3">
      <line x1="616" y1="69" x2="651" y2="109"/><line x1="662" y1="85" x2="688" y2="137"/><line x1="698" y1="63" x2="648" y2="147"/>
    </g>
    <text x="576" y="196" font-size="10" fill="currentColor">points mirrored across the diagonal</text>
    <text x="576" y="214" font-size="10.5" font-weight="bold" fill="currentColor">→ latitude/longitude order</text>
    <text x="576" y="232" font-size="10" fill="currentColor">construct with always_xy=True</text>
  </g>
</svg>

Only the second signature is ever a candidate for widening the tolerance, and even then the honest fix is usually to split the dataset by zone rather than to accept a larger budget. The first and third are outright bugs that a looser threshold merely conceals — which is why the CI job should emit the residual distribution as an artefact, not a single scalar. Recording the mean, the 95th percentile, and the maximum alongside the coordinate of the worst offender turns a red build into a diagnosis before anyone opens a terminal.

## Verification Pattern

Prove the gate works with fixtures of known authority codes rather than production data. Synthetic fixtures here are exactly the use case described in [mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/): generate GeoJSON and GeoTIFF with deliberate CRS configurations and assert both the pass and fail paths.

```python
# test_crs_validator.py
import geopandas as gpd
import pytest
from shapely.geometry import Point

from crs_validator import CRSValidator, CRSValidationError


def test_rejects_wrong_authority(tmp_path):
    path = tmp_path / "wrong.geojson"
    gpd.GeoDataFrame(
        {"id": [1]}, geometry=[Point(0, 0)], crs="EPSG:3857"
    ).to_file(path, driver="GeoJSON")

    with pytest.raises(CRSValidationError, match="CRS mismatch"):
        CRSValidator("EPSG:4326").run(path)


def test_accepts_matching_authority(tmp_path):
    path = tmp_path / "ok.geojson"
    gpd.GeoDataFrame(
        {"id": [1]}, geometry=[Point(0, 0)], crs="EPSG:4326"
    ).to_file(path, driver="GeoJSON")

    assert CRSValidator("EPSG:4326").run(path) is True
```

Run it as a one-liner in CI or locally:

```bash
pytest test_crs_validator.py -q
```

## Failure Modes and Edge Cases

1. **Anti-meridian wrap.** A polygon spanning ±180° longitude in `EPSG:4326` reprojects cleanly to `EPSG:3857` numerically, but a naive bounds check will report a near-global extent. Validate the authority code here, never an inferred bounding box.
2. **Polar / authority axis order.** Projected polar CRSs (for example `EPSG:3413`, NSIDC Sea Ice Polar Stereographic) and some geographic CRSs declare a `north,east` or `lat,lon` authority order. Without `always_xy`, coordinates silently swap — `CRS.equals` still passes while every transformed point is wrong. Assert `axis_info[0].direction` explicitly.
3. **Empty or absent CRS.** A GeoJSON with no `crs` member is interpreted as `EPSG:4326` by some readers and as "undefined" by others. The validator must raise on `crs is None` rather than assume a default, or you encode the ambiguity into production.
4. **Mixed Z/M coordinates.** A 3D `PointZ` layer can carry a 2D horizontal CRS, leaving the vertical component undefined. Compound CRSs (`EPSG:5773` geoid + horizontal datum) compare unequal to their 2D counterpart even when the horizontal definition matches — decide whether your contract demands the compound code or only the horizontal one.
5. **`ESRI:102100` vs. `EPSG:3857`.** These describe the same Web Mercator projection but resolve to different authority codes. Toggle `allow_equivalent` and compare with `ignore_axis_order`/`ignore_coordinate_order` semantics so legacy ArcGIS exports are not rejected outright.

Because not every layer needs identical enforcement, keep the strictness in config: web tile caches demand exact `EPSG:3857` alignment, while analytical pipelines may accept `EPSG:4326` with an explicit axis-order declaration. Never log raw coordinate arrays or bounding boxes in CI output — emit metadata hashes, EPSG codes, and assertion results only, in line with the [security boundaries for spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/).

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Comparison matrix of five CRS edge cases, the check that catches each, and the symptom if it is missed. Anti-meridian wrap: assert the authority code, never an inferred bounding box, or the bounds check reports a near-global extent. Polar or authority axis order: assert axis_info[0].direction equals always_xy, or coordinates silently swap while CRS.equals still passes. Missing or null CRS: raise on crs is None with no default assumed, or a reader defaults to EPSG:4326 and the ambiguity reaches production. Mixed Z and M coordinates: compare the compound versus horizontal CRS code, or the vertical is undefined and EPSG:5773 compares unequal to its 2D counterpart. ESRI:102100 versus EPSG:3857: enable allow_equivalent with ignore_axis_order, or a valid legacy ArcGIS export is rejected outright.">
  <rect class="svg-bg" x="0" y="0" width="820" height="268" fill="var(--bg)"/>
  <title>Which CRS check catches each edge case, and the symptom when it is missed</title>
  <desc>A three-column table. The columns are CRS edge case, the check that catches it, and the failure symptom if missed. Rows cover anti-meridian wrap, polar or authority axis order, missing or null CRS, mixed Z and M coordinates, and ESRI:102100 versus EPSG:3857 Web Mercator.</desc>
  <g font-family="sans-serif">
    <rect x="12" y="12" width="796" height="254" rx="8" stroke-width="1.5"/>
    <line x1="212" y1="12" x2="212" y2="266" stroke-width="1"/>
    <line x1="512" y1="12" x2="512" y2="266" stroke-width="1"/>
    <line x1="12" y1="46" x2="808" y2="46" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <g stroke-width="1" opacity="0.5">
      <line x1="12" y1="90" x2="808" y2="90"/>
      <line x1="12" y1="134" x2="808" y2="134"/>
      <line x1="12" y1="178" x2="808" y2="178"/>
      <line x1="12" y1="222" x2="808" y2="222"/>
    </g>
    <!-- header -->
    <g font-size="11.5" font-weight="bold" fill="currentColor">
      <text x="112" y="33" text-anchor="middle">CRS edge case</text>
      <text x="222" y="33" text-anchor="start">Check that catches it</text>
      <text x="522" y="33" text-anchor="start">Symptom if missed</text>
    </g>
    <!-- rows -->
    <g font-size="10.5" fill="currentColor">
      <!-- row 1 -->
      <text x="112" y="72" text-anchor="middle" font-weight="bold">Anti-meridian wrap</text>
      <text x="222" y="64" text-anchor="start">Assert authority code,</text>
      <text x="222" y="80" text-anchor="start">never an inferred bbox</text>
      <text x="522" y="64" text-anchor="start">Bounds check reports a</text>
      <text x="522" y="80" text-anchor="start">near-global extent</text>
      <!-- row 2 -->
      <text x="112" y="108" text-anchor="middle" font-weight="bold">Polar / authority</text>
      <text x="112" y="123" text-anchor="middle" font-weight="bold">axis order</text>
      <text x="222" y="108" text-anchor="start" font-family="monospace">axis_info[0].direction</text>
      <text x="222" y="124" text-anchor="start" font-family="monospace">== always_xy</text>
      <text x="522" y="108" text-anchor="start">Coords silently swap;</text>
      <text x="522" y="124" text-anchor="start">CRS.equals still passes</text>
      <!-- row 3 -->
      <text x="112" y="160" text-anchor="middle" font-weight="bold">Missing / null CRS</text>
      <text x="222" y="152" text-anchor="start"><tspan font-family="monospace">raise</tspan> on <tspan font-family="monospace">crs is None</tspan></text>
      <text x="222" y="168" text-anchor="start">(no default assumed)</text>
      <text x="522" y="152" text-anchor="start">Reader defaults to 4326;</text>
      <text x="522" y="168" text-anchor="start">ambiguity reaches prod</text>
      <!-- row 4 -->
      <text x="112" y="204" text-anchor="middle" font-weight="bold">Mixed Z / M coords</text>
      <text x="222" y="196" text-anchor="start">Compare compound vs</text>
      <text x="222" y="212" text-anchor="start">horizontal CRS code</text>
      <text x="522" y="196" text-anchor="start">Vertical undefined; 5773</text>
      <text x="522" y="212" text-anchor="start">unequal to its 2D code</text>
      <!-- row 5 -->
      <text x="112" y="248" text-anchor="middle" font-weight="bold">ESRI:102100 vs</text>
      <text x="112" y="263" text-anchor="middle" font-weight="bold">EPSG:3857</text>
      <text x="222" y="248" text-anchor="start" font-family="monospace">allow_equivalent +</text>
      <text x="222" y="264" text-anchor="start" font-family="monospace">ignore_axis_order</text>
      <text x="522" y="248" text-anchor="start">Valid legacy ArcGIS</text>
      <text x="522" y="264" text-anchor="start">export rejected outright</text>
    </g>
  </g>
</svg>

## Conclusion

Automating CRS validation in CI turns spatial data integrity from a reactive debugging exercise into a proactive engineering control: a deterministic, structural assertion that runs on every commit and refuses silent geometric corruption before it propagates. Treat it as a non-negotiable contract and revisit the parent [scoping rules for map data validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/) to decide how strict that contract should be per layer.

## Related

- [Setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/)
- [Best practices for mocking PostGIS connections](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/best-practices-for-mocking-postgis-connections/)
- [How to structure pytest-geo for large shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/)
- Parent: [Scoping Rules for Map Data Validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/)
