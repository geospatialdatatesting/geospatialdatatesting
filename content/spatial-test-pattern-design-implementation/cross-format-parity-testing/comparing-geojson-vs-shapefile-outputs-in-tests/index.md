---
title: "Comparing GeoJSON vs Shapefile Outputs in Tests"
description: "Assert geometric, schema, and CRS parity between GeoJSON and Shapefile exports without flaky failures — a GeoPandas/Shapely 2.x normalization pipeline, tolerance math, a runnable pytest harness, and the encoding and field-truncation edge cases that break naive equality."
slug: comparing-geojson-vs-shapefile-outputs-in-tests
type: article
breadcrumb: "GeoJSON vs Shapefile Outputs"
datePublished: 2025-11-26
dateModified: 2026-06-25
mermaid: false
math: true
---
# Comparing GeoJSON vs Shapefile Outputs in Tests

When a pipeline is required to emit the same feature collection as both GeoJSON and an ESRI Shapefile, the two artifacts almost never compare equal byte-for-byte — and a naive `assert gdf_a.equals(gdf_b)` fails on serialization noise long before it ever catches real corruption. The specific problem this page solves is asserting *logical* parity between a `GeoJSON` driver export and an `ESRI Shapefile` driver export using `geopandas.read_file`, Shapely 2.x geometry predicates, and `pytest`, so the test flags genuine data loss while ignoring format-mandated rewrites. It sits beneath [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) and reuses the same tolerance discipline you apply to every other geometric assertion. The two formats encode the same features under fundamentally different constraints: Shapefile enforces rigid `.dbf` schema limits, an external `.prj` coordinate reference system, and single-geometry-type layers, while GeoJSON follows [RFC 7946](https://datatracker.ietf.org/doc/html/rfc7946), defaults to WGS84, and preserves nested attributes and full floating-point precision. Without a normalization layer between read and assertion, parity tests fail on formatting, not fidelity.

## Why format divergence happens at the engineering level

The divergence is deterministic, not random — five mechanisms in the driver layer rewrite data on write, and each one has a distinct failure signature:

1. **Coordinate precision and rounding.** GeoJSON retains full IEEE 754 double precision; the GeoJSON driver's default `COORDINATE_PRECISION` further truncates to 7 decimal places unless overridden, while Shapefile stores doubles but is fed by drivers that round during projection. Direct coordinate equality fails even when geometries are topologically identical, which is why this check belongs next to [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/).
2. **Schema and attribute coercion.** The Shapefile `.dbf` caps field names at 10 ASCII characters, caps string fields at 254 bytes, and has no native `NULL` (drivers substitute empty strings or zeros). GeoJSON preserves original keys, nested objects, and explicit `null`. This is the domain of [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/).
3. **CRS declaration mismatch.** RFC 7946 mandates EPSG:4326 longitude/latitude ordering; Shapefile relies on a sidecar `.prj`. If the pipeline writes GeoJSON in a projected CRS or omits the `.prj`, distance and join results diverge instantly.
4. **Geometry-type flattening.** A Shapefile layer cannot mix geometry types. Exporters flatten `GeometryCollection` and promote singles to `Multi*` (or vice versa), changing the WKT class even when vertices are intact — the concern that [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) guards against downstream.
5. **Encoding drift.** GeoJSON is UTF-8 by contract; Shapefile historically uses system encodings (`ISO-8859-1`, `CP1252`), corrupting accented attribute strings on round-trip. The [GDAL Shapefile driver documentation](https://gdal.org/drivers/vector/shapefile.html) documents this fallback explicitly.

## Tolerance model and parameter reference

Parity is asserted under an explicit tolerance, never bit-exact equality. For coordinate-level comparison the predicate reduces to a per-vertex distance bound $\tau$ in CRS units:

$$\lVert p_{\text{geojson}} - p_{\text{shp}} \rVert_2 \le \tau$$

For polygon parity, vertex distance is the wrong metric; use a symmetric-difference area ratio, where $A_\triangle$ is the area of `geojson_geom.symmetric_difference(shp_geom)`:

$$\frac{A_\triangle}{\max(A_{\text{geojson}},\ A_{\text{shp}})} \le \tau_{\text{area}}$$

The grid size used to snap both datasets to a common precision should be at least one decimal place coarser than the GeoJSON export precision so rounding never lands on a tie:

$$\tau = 10^{-d}, \quad d \le \texttt{COORDINATE\_PRECISION} - 1$$

| Parameter / flag | Layer | Recommended value | Why it matters |
| --- | --- | --- | --- |
| `COORDINATE_PRECISION` | GeoJSON write | `15` for parity fixtures | Stops the driver truncating to 7 dp before comparison |
| `ENCODING` | Shapefile write/read | `UTF-8` | Prevents `CP1252` mojibake on accented attributes |
| `set_precision(grid_size=τ)` | Shapely 2.x | `1e-8` (≈1 mm at equator) | Common snap grid for both geometries |
| `equals_exact(tol)` | Shapely 2.x | `τ` | Vertex-order-sensitive structural compare |
| `to_crs(epsg=4326)` | GeoPandas | always | Removes `.prj` vs RFC 7946 ambiguity |
| field name truncation | `.dbf` | `[:10].upper()` | Mirrors driver behavior on GeoJSON keys |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 430" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Data-flow diagram of the parity harness. A GeoJSON export and an ESRI Shapefile export are each read by geopandas.read_file, then both flow into one shared deterministic normalize pipeline with four stages: CRS harmonize via to_crs(4326), precision snap via set_precision with grid tolerance tau, schema coercion truncating field names to ten characters and filling nulls with empty strings, and a deterministic sort on WKT plus attributes. The single normalized output is checked by a tolerance-gated equals assertion: a result within tolerance passes as logical parity with serialization noise ignored, while a result beyond tolerance fails, catching real precision, schema or CRS data loss.">
  <rect class="svg-bg" x="0" y="0" width="820" height="430" fill="var(--bg)"/>
  <title>Both exports are read, normalized through one shared pipeline, then compared by a single tolerance-gated equals assertion</title>
  <desc>The GeoJSON export and the ESRI Shapefile export are each read by geopandas.read_file and merged into one shared normalize() pipeline. The pipeline runs four ordered stages — CRS harmonize to EPSG:4326, set_precision snap to grid tolerance tau, schema coercion (10-character field names, null filled with empty string), and a deterministic sort on WKT plus attributes — before a single tolerance-gated equals() assertion. Within tolerance the test passes as logical parity and ignores serialization noise; beyond tolerance it fails, flagging genuine precision, schema or CRS data loss.</desc>
  <g font-family="sans-serif">
    <!-- Source exports -->
    <rect x="70" y="14" width="260" height="54" rx="8" stroke-width="1.5"/>
    <text x="200" y="38" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">GeoJSON export</text>
    <text x="200" y="56" text-anchor="middle" font-size="9.5" fill="currentColor">RFC 7946 · WGS84 · full precision</text>
    <rect x="490" y="14" width="260" height="54" rx="8" stroke-width="1.5"/>
    <text x="620" y="38" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">ESRI Shapefile export</text>
    <text x="620" y="56" text-anchor="middle" font-size="9.5" fill="currentColor">.dbf 10-char · .prj CRS · single-type</text>
    <!-- Source -> read pills -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="200" y1="68" x2="200" y2="89"/>
      <line x1="620" y1="68" x2="620" y2="89"/>
    </g>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="195,89 205,89 200,98"/>
      <polygon points="615,89 625,89 620,98"/>
    </g>
    <!-- Read pills -->
    <rect x="110" y="98" width="180" height="38" rx="8" stroke-width="1.5"/>
    <text x="200" y="122" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">geopandas.read_file</text>
    <rect x="530" y="98" width="180" height="38" rx="8" stroke-width="1.5"/>
    <text x="620" y="122" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">geopandas.read_file</text>
    <!-- Converge into normalize() -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="200" y1="136" x2="200" y2="154"/>
      <line x1="620" y1="136" x2="620" y2="154"/>
      <line x1="200" y1="154" x2="620" y2="154"/>
      <line x1="410" y1="154" x2="410" y2="167"/>
    </g>
    <polygon points="405,167 415,167 410,176" fill="var(--brand, currentColor)" stroke="none"/>
    <!-- normalize() container -->
    <rect x="40" y="180" width="740" height="142" rx="10" stroke-width="1.5"/>
    <text x="410" y="201" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">normalize() — shared deterministic pipeline</text>
    <!-- Four ordered stages -->
    <g>
      <rect x="54" y="214" width="165" height="90" rx="8" stroke-width="1.5"/>
      <text x="136.5" y="240" text-anchor="middle" font-size="10" font-weight="bold" fill="var(--brand, currentColor)">STEP 1</text>
      <text x="136.5" y="261" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">CRS harmonize</text>
      <text x="136.5" y="280" text-anchor="middle" font-size="9.5" fill="currentColor">to_crs(4326)</text>
      <rect x="233" y="214" width="165" height="90" rx="8" stroke-width="1.5"/>
      <text x="315.5" y="240" text-anchor="middle" font-size="10" font-weight="bold" fill="var(--brand, currentColor)">STEP 2</text>
      <text x="315.5" y="261" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">precision snap</text>
      <text x="315.5" y="280" text-anchor="middle" font-size="9.5" fill="currentColor">set_precision(τ)</text>
      <rect x="412" y="214" width="165" height="90" rx="8" stroke-width="1.5"/>
      <text x="494.5" y="240" text-anchor="middle" font-size="10" font-weight="bold" fill="var(--brand, currentColor)">STEP 3</text>
      <text x="494.5" y="261" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">schema coerce</text>
      <text x="494.5" y="280" text-anchor="middle" font-size="9.5" fill="currentColor">[:10].upper · NULL→""</text>
      <rect x="591" y="214" width="165" height="90" rx="8" stroke-width="1.5"/>
      <text x="673.5" y="240" text-anchor="middle" font-size="10" font-weight="bold" fill="var(--brand, currentColor)">STEP 4</text>
      <text x="673.5" y="261" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">deterministic sort</text>
      <text x="673.5" y="280" text-anchor="middle" font-size="9.5" fill="currentColor">WKT + attributes</text>
    </g>
    <!-- Stage connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="219" y1="259" x2="229" y2="259"/>
      <line x1="398" y1="259" x2="408" y2="259"/>
      <line x1="577" y1="259" x2="587" y2="259"/>
    </g>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="229,254 229,264 233,259"/>
      <polygon points="408,254 408,264 412,259"/>
      <polygon points="587,254 587,264 591,259"/>
    </g>
    <!-- normalize -> equals gate -->
    <line x1="410" y1="322" x2="410" y2="335" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <polygon points="405,335 415,335 410,344" fill="var(--brand, currentColor)" stroke="none"/>
    <!-- Tolerance-gated equals() diamond -->
    <polygon points="410,344 524,384 410,424 296,384" stroke-width="1.5"/>
    <text x="410" y="380" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">equals(τ)</text>
    <text x="410" y="396" text-anchor="middle" font-size="9.5" fill="currentColor">tolerance gate</text>
    <!-- Branches -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="296" y1="384" x2="278" y2="384"/>
      <line x1="524" y1="384" x2="542" y2="384"/>
    </g>
    <polygon points="278,379 278,389 269,384" fill="var(--brand, currentColor)" stroke="none"/>
    <polygon points="542,379 542,389 551,384" fill="var(--brand, currentColor)" stroke="none"/>
    <text x="287" y="375" text-anchor="middle" font-size="9.5" fill="currentColor">≤ τ</text>
    <text x="533" y="375" text-anchor="middle" font-size="9.5" fill="currentColor">&gt; τ</text>
    <!-- Outcome: pass -->
    <rect x="40" y="361" width="229" height="46" rx="8" stroke-width="1.5"/>
    <text x="154.5" y="382" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">PASS · logical parity</text>
    <text x="154.5" y="398" text-anchor="middle" font-size="9.5" fill="currentColor">serialization noise ignored</text>
    <!-- Outcome: fail -->
    <rect x="551" y="361" width="229" height="46" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="665.5" y="382" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">FAIL · divergence</text>
    <text x="665.5" y="398" text-anchor="middle" font-size="9.5" fill="currentColor">precision / schema / CRS loss</text>
  </g>
</svg>

## Step-by-step implementation

The harness below normalizes both reads through one deterministic function, then asserts under tolerance. It targets GeoPandas 0.14+, Shapely 2.x, and pytest 7+, and offloads the blocking I/O so it composes with [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) in CI.

**Step 1 — Harmonize CRS.** Project both frames to EPSG:4326 so a missing or projected `.prj` cannot cause a phantom mismatch.

**Step 2 — Canonicalize geometry.** Repair with `make_valid`, then `set_precision` both sides onto the same grid so float drift collapses to equal vertices.

**Step 3 — Coerce the schema.** Truncate GeoJSON keys to the 10-character `.dbf` ceiling, upper-case them, and fill `NULL` with the empty-string placeholder Shapefile would have written.

**Step 4 — Sort deterministically.** Geometries are not orderable, so sort on WKT plus the remaining attributes and reset the index before comparing.

```python
import asyncio
import geopandas as gpd
import shapely
import pytest
from shapely import make_valid

COORD_PRECISION = 8
TOLERANCE_DEG = 10 ** -COORD_PRECISION  # ~1 mm at the equator in EPSG:4326

def normalize_gdf(gdf: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Deterministic normalization for GeoJSON vs Shapefile parity."""
    gdf = gdf.copy()
    geom_col = gdf.geometry.name

    # Step 1: CRS harmonization
    if gdf.crs is not None and gdf.crs.to_epsg() != 4326:
        gdf = gdf.to_crs(epsg=4326)

    # Step 2: geometry canonicalization (repair + snap to common grid)
    gdf[geom_col] = gdf[geom_col].apply(
        lambda g: shapely.set_precision(make_valid(g), grid_size=TOLERANCE_DEG)
    )

    # Step 3: attribute coercion (10-char .dbf names; NULL -> "")
    gdf.columns = [c if c == geom_col else c[:10].upper() for c in gdf.columns]
    gdf = gdf.fillna("")

    # Step 4: deterministic ordering by geometry WKT, then attributes
    attr_cols = [c for c in gdf.columns if c != geom_col]
    gdf = gdf.assign(_wkt=gdf.geometry.to_wkt())
    return (
        gdf.sort_values(by=["_wkt", *attr_cols])
        .drop(columns="_wkt")
        .reset_index(drop=True)
    )

async def read_parity_pair(geojson_path: str, shp_path: str) -> bool:
    """Read both exports off the event loop, then assert logical parity."""
    loop = asyncio.get_running_loop()
    gdf_geojson = await loop.run_in_executor(None, gpd.read_file, geojson_path)
    gdf_shp = await loop.run_in_executor(None, gpd.read_file, shp_path)

    norm_geojson = normalize_gdf(gdf_geojson)
    norm_shp = normalize_gdf(gdf_shp)

    assert norm_geojson.shape == norm_shp.shape, "feature/column count mismatch"
    assert norm_geojson.equals(norm_shp), "attribute or geometry divergence"
    return True
```

### Normalising before comparing, in the right order

Comparing the two formats directly always fails, because Shapefile has already changed things the moment it was written. A parity test therefore compares *normalised* views, and the normalisation has an order: apply the target format's known transformations to the source, then compare, rather than trying to undo them on the target.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A normalisation pipeline applied to the GeoJSON side before comparing against the Shapefile side. Field names are truncated to ten characters and checked for collisions; datetimes are reduced to dates; nulls in numeric columns are mapped to the sentinel the driver would write; and the geometry is snapped to the comparison grid. The Shapefile side is read back unchanged. Only after both sides have been brought to the same expressive level does the comparison run, so a difference means a real defect rather than a known format limitation.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Normalise the richer side down, then compare</title>
  <desc>Two inputs meet at a comparison step. The GeoJSON side passes through four normalisation stages that mirror what the Shapefile driver does: truncate field names to ten characters and detect collisions, reduce datetimes to dates, replace nulls in numeric columns with the sentinel the driver writes, and snap coordinates to the comparison grid. The Shapefile side is read back from disk with no transformation applied. The comparison then runs between the normalised GeoJSON view and the Shapefile as written. A footer notes that the alternative — attempting to reverse the driver's transformations on the Shapefile side — cannot work because truncation and null replacement destroy information.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="34" width="128" height="44" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="72" y="61" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">GeoJSON side</text>
    <rect x="164" y="26" width="164" height="30" rx="6" stroke-width="1.3" stroke="var(--accent-blue, currentColor)"/>
    <text x="176" y="46" font-size="10" fill="currentColor">names &#8594; 10 chars</text>
    <rect x="164" y="62" width="164" height="30" rx="6" stroke-width="1.3" stroke="var(--accent-blue, currentColor)"/>
    <text x="176" y="82" font-size="10" fill="currentColor">datetime &#8594; date</text>
    <rect x="164" y="98" width="164" height="30" rx="6" stroke-width="1.3" stroke="var(--accent-blue, currentColor)"/>
    <text x="176" y="118" font-size="10" fill="currentColor">null &#8594; driver sentinel</text>
    <rect x="164" y="134" width="164" height="30" rx="6" stroke-width="1.3" stroke="var(--accent-blue, currentColor)"/>
    <text x="176" y="154" font-size="10" fill="currentColor">snap to comparison grid</text>
    <rect x="8" y="176" width="128" height="44" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="72" y="197" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Shapefile</text>
    <text x="72" y="212" text-anchor="middle" font-size="9" fill="currentColor">read back as written</text>
    <rect x="392" y="80" width="150" height="60" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="467" y="106" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">compare</text>
    <text x="467" y="123" text-anchor="middle" font-size="9.5" fill="currentColor">same expressive level</text>
    <rect x="586" y="80" width="206" height="60" rx="8" stroke-width="1.4"/>
    <text x="602" y="104" font-size="10.5" font-weight="bold" fill="currentColor">a difference now means</text>
    <text x="602" y="122" font-size="10.5" fill="currentColor">a defect, not a format limit</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <line x1="136" y1="52" x2="158" y2="42"/><polygon points="153,37 163,41 154,48" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="136" y1="58" x2="158" y2="76"/><polygon points="153,71 163,77 152,81" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="328" y1="41" x2="386" y2="92"/><polygon points="381,87 391,94 380,97" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="328" y1="149" x2="386" y2="126"/><polygon points="381,121 391,127 381,132" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M136 198 C 300 198, 320 140, 386 128" fill="none"/><polygon points="381,123 391,129 381,133" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="542" y1="110" x2="580" y2="110"/><polygon points="575,105 585,110 575,115" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="234" x2="792" y2="234" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="254" font-size="10.5" fill="currentColor">The reverse direction cannot work: truncation and null replacement destroy information, so there is nothing on the Shapefile side to undo them from.</text>
  </g>
</svg>

The name-truncation stage carries a hidden requirement worth stating explicitly. Truncating to ten characters can produce collisions — `population_2020` and `population_2021` both become `population` — and the driver resolves them by appending a numeric suffix in an order that depends on column position. The normalisation must reproduce that resolution, and the test should additionally assert that no collision occurred at all, because a collision means two columns are now distinguished only by a positional suffix that will shift the next time the schema changes.

## Verification pattern

Drive the harness from a `pytest` test that writes both formats from one in-memory frame, then asserts they survive the round trip. Force `COORDINATE_PRECISION=15` on the GeoJSON write so the driver does not pre-truncate the fixture below your tolerance grid:

```python
@pytest.mark.asyncio
async def test_geojson_shapefile_parity(tmp_path):
    src = gpd.read_file("fixtures/parcels.geojson")  # known-good input

    geojson_out = tmp_path / "out.geojson"
    shp_out = tmp_path / "out.shp"
    src.to_file(geojson_out, driver="GeoJSON",
                COORDINATE_PRECISION=15)
    src.to_file(shp_out, driver="ESRI Shapefile",
                ENCODING="UTF-8")

    assert await read_parity_pair(str(geojson_out), str(shp_out))
```

A single `pytest -q tests/test_parity.py::test_geojson_shapefile_parity` run is the fast confirmation that normalization is doing its job: flip `COORDINATE_PRECISION` to `3` and the test should fail, proving the gate actually detects precision loss rather than passing vacuously.

### Which divergences should fail, and which should only be recorded

Not every difference between the two artefacts deserves a red build. Grading them once, in the test, is what keeps the gate credible — and it is a decision about the data's contract, not about the formats.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 264" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Divergences between a GeoJSON and a Shapefile output graded into three severities. Blocking failures are a changed feature count, a changed geometry type, a coordinate displacement beyond tolerance, and a lost or substituted coordinate reference system. Warnings are a field name truncated without collision, a datetime reduced to a date, and coordinate precision reduced but still inside tolerance. Recorded only are vertex order differences, ring winding differences and file size differences. The grading rule stated is that anything a downstream consumer can observe blocks, anything a producer should know about warns, and anything that is purely representational is recorded.">
  <rect class="svg-bg" x="0" y="0" width="800" height="264" fill="var(--bg)"/>
  <title>Grading parity divergences by severity</title>
  <desc>Three severity bands. The blocking band lists a changed feature count, a changed geometry type, coordinate displacement beyond the tolerance, and a lost or substituted coordinate reference system. The warning band lists a field name truncated without any collision, a datetime reduced to a date, and coordinate precision reduced while remaining inside tolerance. The recorded-only band lists vertex ordering differences, ring winding differences, and file size differences. A closing rule states the grading principle: anything a downstream consumer can observe blocks, anything the producer should know about warns, and anything purely representational is recorded without action.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="252" height="164" rx="9" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="134" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Block the build</text>
    <text x="24" y="80" font-size="10.5" fill="currentColor">feature count changed</text>
    <text x="24" y="102" font-size="10.5" fill="currentColor">geometry type changed</text>
    <text x="24" y="124" font-size="10.5" fill="currentColor">displacement &gt; tolerance</text>
    <text x="24" y="146" font-size="10.5" fill="currentColor">CRS lost or substituted</text>
    <text x="24" y="172" font-size="9.5" font-style="italic" fill="currentColor">a consumer would notice</text>
    <rect x="274" y="26" width="252" height="164" rx="9" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="400" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Warn</text>
    <text x="290" y="80" font-size="10.5" fill="currentColor">name truncated, no collision</text>
    <text x="290" y="102" font-size="10.5" fill="currentColor">datetime reduced to date</text>
    <text x="290" y="124" font-size="10.5" fill="currentColor">precision reduced, in tolerance</text>
    <text x="290" y="172" font-size="9.5" font-style="italic" fill="currentColor">the producer should know</text>
    <rect x="540" y="26" width="252" height="164" rx="9" stroke-width="1.4"/>
    <text x="666" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Record only</text>
    <text x="556" y="80" font-size="10.5" fill="currentColor">vertex order differs</text>
    <text x="556" y="102" font-size="10.5" fill="currentColor">ring winding differs</text>
    <text x="556" y="124" font-size="10.5" fill="currentColor">file size differs</text>
    <text x="556" y="172" font-size="9.5" font-style="italic" fill="currentColor">purely representational</text>
    <line x1="8" y1="212" x2="792" y2="212" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="232" font-size="10.5" font-weight="bold" fill="currentColor">The grading rule: block on what a consumer can observe, warn on what the producer should know, record what is only representation.</text>
    <text x="8" y="252" font-size="10.5" fill="currentColor">Ungraded suites end up blocking on ring winding, which is how a parity gate earns a reputation for crying wolf and stops being read.</text>
  </g>
</svg>

Ring winding is the canonical example of a difference that must not block. Shapefile specifies clockwise exterior rings while GeoJSON specifies counter-clockwise, so a correct conversion between them *always* reverses the winding. A suite that compares coordinate sequences directly reports every single feature as divergent, produces a report nobody can read, and gets disabled within a week. Comparing topologically — or normalising the winding before comparing — reduces that to zero findings and leaves the genuine defects visible.

## Failure modes and edge cases

1. **Anti-meridian splitting.** Geometries crossing ±180° longitude are split by some GeoJSON writers but stored as a single ring in Shapefile (or vice versa), so feature counts diverge even though no data is lost. Test parcels that straddle the date line separately and compare on merged geometry, not row count.
2. **Field-name collision after truncation.** Two GeoJSON keys like `population_2020` and `population_2021` both truncate to `POPULATION` in the `.dbf`, silently overwriting one column. Assert that the set of truncated names is unique before comparing values, or the parity check passes on corrupt data.
3. **Empty and null geometries.** Shapefile cannot store a true `NULL` geometry the way GeoJSON can (`"geometry": null`); the driver may write an empty geometry or drop the feature. Guard with `is_empty` / `is None` before the area ratio, because `symmetric_difference` on an empty geometry returns the other side and passes the bound by accident.
4. **Single vs multi promotion.** A layer with one `Polygon` and one `MultiPolygon` forces the Shapefile driver to promote everything to `MultiPolygon`. Normalize both sides with `shapely.geometry.shape`-level multi-coercion before `equals_exact`, or identical geometries compare unequal on type alone.
5. **Mixed Z/M coordinates.** Shapefile has dedicated `PointZ`/`PolygonZ` subtypes; a GeoJSON `[lon, lat]` pair drops the Z that a `[lon, lat, elev]` Shapefile retained. `equals_exact` ignores Z, so assert `has_z` parity explicitly when elevation is load-bearing.

## Conclusion

Treat format divergence as an expected engineering constraint, not a bug: normalize CRS, snap precision, mirror the `.dbf` schema rules, then assert under an explicit tolerance so the test catches real corruption and ignores serialization noise. For the full parity assertion family and its PostGIS counterparts, return to [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/).

## Related

- [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/)
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/)
- [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/)
- Parent: [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/)
