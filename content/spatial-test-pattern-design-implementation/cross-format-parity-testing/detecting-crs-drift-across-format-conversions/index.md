---
title: "Detecting CRS Drift Across Format Conversions"
description: "Catch coordinate reference system drift when converting between GeoJSON, Shapefile, GeoPackage and PostGIS — axis-order swaps, dropped SRIDs, datum-grid differences, and a round-trip pytest that bounds displacement."
slug: detecting-crs-drift-across-format-conversions
type: article
breadcrumb: "Detecting CRS Drift"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: true
---
# Detecting CRS Drift Across Format Conversions

Every time spatial data changes format — GeoJSON to Shapefile, Shapefile to GeoPackage, GeoPackage to PostGIS — the coordinate reference system is a place where correctness silently leaks: an axis-order swap, a dropped or defaulted SRID, or a datum-grid difference can move features by metres while every geometry still validates. This guide sits beneath [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) and shows how to detect that drift with a round-trip test that bounds the displacement a conversion is allowed to introduce. The failure it prevents is the worst kind — data that passes validity and schema checks but renders in the wrong place — because CRS drift changes coordinates, not structure.

## Why CRS drift happens on conversion

Formats disagree about how they carry a CRS. GeoJSON is defined to be in WGS84 longitude/latitude, so writing a projected layer to GeoJSON without reprojection strands the coordinates with no CRS to interpret them. Shapefiles carry the CRS in a sidecar `.prj` that some tools ignore or write imprecisely. GeoPackage and PostGIS store an SRID, but a conversion that forgets to set it defaults to an unknown or a wrong authority. On top of that, a datum transform applied during conversion depends on the PROJ grid version, so two conversions with different grids differ. The result is a coordinate displacement $d$ between the original point $p$ and its round-tripped image $p'$:

$$d = \lVert p' - p \rVert_2$$

A correct conversion keeps $d$ below a CRS-appropriate tolerance $\tau$; drift is any $d > \tau$.

### Four ways a CRS goes missing

"CRS drift" bundles four distinct events, and only one of them moves coordinates at all. Separating them is what lets a failure message say something useful, because the remedy differs completely.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 280" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four distinct CRS failures during a format conversion. Loss of declaration means the coordinates are untouched but no CRS is recorded, so the next reader guesses. Substitution means a default such as CRS84 is written in place of the real definition, so the numbers are unchanged but now describe the wrong system. Axis-order swap means the coordinate pair is written in the opposite order, so values are preserved but positions are mirrored. Genuine reprojection drift means the coordinates really were transformed and moved, which is the only case where a tolerance applies. Each is annotated with how to detect it.">
  <rect class="svg-bg" x="0" y="0" width="820" height="280" fill="var(--bg)"/>
  <title>Four CRS failures, only one of which moves a coordinate</title>
  <desc>Four cards. Loss of declaration: coordinates unchanged, no CRS recorded in the artefact, detected by asserting the CRS is present and equal to the expected authority code after reading back. Substitution: coordinates unchanged but a default definition such as CRS84 has replaced the real one, detected by comparing the authority code rather than merely checking that a CRS exists. Axis-order swap: the same two numbers written in the opposite order, detected by asserting a known reference point lands where expected rather than by comparing sets of values. Reprojection drift: coordinates genuinely transformed and displaced, the only case where a numeric tolerance is the right instrument. A footer notes that the first three are contract failures that no tolerance can express.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="196" height="180" rx="9" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="106" y="52" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">1 · Declaration lost</text>
    <text x="24" y="82" font-size="10" fill="currentColor">coordinates: unchanged</text>
    <text x="24" y="102" font-size="10" fill="currentColor">CRS field: empty</text>
    <text x="24" y="130" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">DETECT</text>
    <text x="24" y="150" font-size="10" fill="currentColor">assert crs is not None</text>
    <text x="24" y="170" font-size="10" fill="currentColor">after reading back</text>
    <text x="24" y="194" font-size="9.5" font-style="italic" fill="currentColor">next reader will guess</text>
    <rect x="212" y="26" width="196" height="180" rx="9" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="310" y="52" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">2 · Substituted</text>
    <text x="228" y="82" font-size="10" fill="currentColor">coordinates: unchanged</text>
    <text x="228" y="102" font-size="10" fill="currentColor">CRS field: a default</text>
    <text x="228" y="130" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">DETECT</text>
    <text x="228" y="150" font-size="10" fill="currentColor">compare to_epsg(), not</text>
    <text x="228" y="170" font-size="10" fill="currentColor">merely &#8220;a CRS exists&#8221;</text>
    <text x="228" y="194" font-size="9.5" font-style="italic" fill="currentColor">right numbers, wrong system</text>
    <rect x="416" y="26" width="196" height="180" rx="9" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="514" y="52" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">3 · Axis order swapped</text>
    <text x="432" y="82" font-size="10" fill="currentColor">coordinates: same values</text>
    <text x="432" y="102" font-size="10" fill="currentColor">written in the other order</text>
    <text x="432" y="130" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">DETECT</text>
    <text x="432" y="150" font-size="10" fill="currentColor">assert a known point lands</text>
    <text x="432" y="170" font-size="10" fill="currentColor">where it should</text>
    <text x="432" y="194" font-size="9.5" font-style="italic" fill="currentColor">a value check passes</text>
    <rect x="620" y="26" width="192" height="180" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="716" y="52" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">4 · Real drift</text>
    <text x="636" y="82" font-size="10" fill="currentColor">coordinates: transformed</text>
    <text x="636" y="102" font-size="10" fill="currentColor">and genuinely displaced</text>
    <text x="636" y="130" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">DETECT</text>
    <text x="636" y="150" font-size="10" fill="currentColor">bound the displacement</text>
    <text x="636" y="170" font-size="10" fill="currentColor">against a budget</text>
    <text x="636" y="194" font-size="9.5" font-style="italic" fill="currentColor">the only tolerance case</text>
    <line x1="8" y1="230" x2="812" y2="230" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="250" font-size="10.5" fill="currentColor">The first three are contract failures — no numeric tolerance can express them, and a suite that only measures displacement will report all three as passing.</text>
    <text x="8" y="268" font-size="10.5" fill="currentColor">Assert the identity and the geometry separately, and in that order.</text>
  </g>
</svg>

The second case is the one that costs most in practice. A driver that writes a default definition rather than nothing produces an artefact that looks complete: it has a CRS, it opens without warnings, every tool downstream accepts it. The data is simply attributed to the wrong system, and the error surfaces weeks later as a systematic offset that someone blames on a datum. Asserting the authority code — not merely that a CRS is present — costs one extra line and catches it at the source.

## Drift-source reference

| Conversion hazard | Mechanism | Symptom |
|-------------------|-----------|---------|
| Axis-order swap | lat/lon vs lon/lat convention | Features mirrored across the diagonal |
| Dropped SRID | format defaults CRS | Layer renders at null island or wrong zone |
| GeoJSON not WGS84 | projected coords written as degrees | Coordinates in the thousands, off-planet |
| Datum-grid mismatch | different PROJ grid version | Sub-metre to metre systematic shift |
| Imprecise `.prj` | rounded WKT parameters | Small consistent offset |

## Step-by-step implementation

The pattern targets **GeoPandas 0.14+**, **pyproj** and **pytest 7+**, and asserts a round trip stays within tolerance.

### Step 1 — Fix a reference point in a known CRS

```python
import geopandas as gpd
from shapely.geometry import Point

# A survey monument in UTM 32N (metric), SRID 25832
ref = gpd.GeoDataFrame(
    {"id": [1]}, geometry=[Point(500000, 5649776)], crs="EPSG:25832"
)
```

### Step 2 — Round-trip through the target format

```python
def roundtrip(gdf: gpd.GeoDataFrame, path: str, driver: str) -> gpd.GeoDataFrame:
    gdf.to_file(path, driver=driver)      # write
    back = gpd.read_file(path)            # read back
    return back.to_crs(gdf.crs)           # normalize to the original CRS
```

### Step 3 — Bound the displacement

```python
def max_displacement(a: gpd.GeoDataFrame, b: gpd.GeoDataFrame) -> float:
    a_m, b_m = a.to_crs(25832), b.to_crs(25832)   # measure in metres
    return a_m.geometry.distance(b_m.geometry, align=False).max()
```

### Step 4 — Assert the SRID survived, not just the coordinates

```python
def test_geopackage_roundtrip_preserves_crs(tmp_path):
    out = roundtrip(ref, tmp_path / "p.gpkg", "GPKG")
    assert out.crs.to_epsg() == 25832, f"SRID drifted to {out.crs.to_epsg()}"
    assert max_displacement(ref, out) <= 0.01     # 1 cm budget
```

Checking the SRID *and* the displacement matters because a layer can round-trip to correct coordinates but lose its declared SRID, which then corrupts the next conversion — the same silent-SRID hazard flagged in [spatial assertion types](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/).

## Choosing the reference points that actually catch drift

A round-trip test is only as good as the points it round-trips, and a single centroid is close to useless. Projection error is not uniform: it is smallest at the projection's origin and grows towards the edges of the valid area, so a check anchored at the middle of a zone can pass while data at the zone boundary is metres out.

A reference set that reliably catches drift has five members, chosen for what each one exercises:

1. **The projection origin** — the false easting and northing point. Drift here is close to zero for any correct transform, so a failure means something structurally wrong rather than a precision issue.
2. **A point near the edge of the valid area** — where scale distortion is greatest and where an incorrect zone or an approximate transform shows up first.
3. **A point just outside the valid area** — the transform should either fail loudly or return infinity; silently returning a plausible-looking coordinate is itself a defect worth catching.
4. **A point on a zone or datum boundary**, if the data crosses one — this is where PROJ may select a different operation for two neighbouring features, producing a discontinuity in the middle of a dataset.
5. **A known monument with a published coordinate in both systems** — the only member of the set that validates the transform against external truth rather than against its own inverse.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Placement of five reference points across a projection zone, with the residual each one detects. The origin sits at the centre with near-zero residual and detects structural errors only. An edge point near the boundary of the valid area carries the largest scale distortion and detects wrong-zone and approximate-transform errors. A point outside the valid area should fail loudly, and silently returning a plausible coordinate is itself the defect. A boundary point detects operation switching between neighbouring features. A monument with published coordinates in both systems is the only point that validates against external truth rather than against the transform's own inverse.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>Five reference points and what each one detects</title>
  <desc>A rectangle represents the valid area of a projection zone, with a dashed line marking a zone boundary at its right edge. Point one sits at the centre, marked as the projection origin with near-zero expected residual, detecting only structural failures. Point two sits near the top-right inside the rectangle, marked as maximum scale distortion, detecting a wrong zone or an approximate transform. Point three sits outside the rectangle and is annotated that the transform must fail loudly rather than return a plausible coordinate. Point four sits on the dashed zone boundary and detects PROJ selecting different operations for adjacent features. Point five, drawn distinctly, is a monument with published coordinates in both systems, and is annotated as the only point validating against external truth.</desc>
  <g font-family="sans-serif">
    <rect x="60" y="30" width="380" height="180" rx="6" stroke-width="1.5"/>
    <text x="68" y="24" font-size="10" fill="currentColor">valid area of the zone</text>
    <line x1="440" y1="20" x2="440" y2="220" stroke-width="1.5" stroke-dasharray="6 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="446" y="18" font-size="9.5" fill="currentColor">zone boundary</text>
    <circle cx="250" cy="120" r="6" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="262" y="118" font-size="10" font-weight="bold" fill="currentColor">1 origin</text>
    <text x="262" y="132" font-size="9" fill="currentColor">residual &#8776; 0 &#183; structural errors only</text>
    <circle cx="408" cy="60" r="6" stroke-width="1.8" stroke="var(--accent-blue, currentColor)"/>
    <text x="396" y="50" text-anchor="end" font-size="10" font-weight="bold" fill="currentColor">2 near the edge</text>
    <text x="396" y="64" text-anchor="end" font-size="9" fill="currentColor">max distortion &#183; wrong zone shows here</text>
    <circle cx="500" cy="160" r="6" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="512" y="158" font-size="10" font-weight="bold" fill="currentColor">3 outside</text>
    <text x="512" y="172" font-size="9" fill="currentColor">must fail loudly, not return a plausible value</text>
    <circle cx="440" cy="196" r="6" stroke-width="1.8" stroke="var(--accent-amber, currentColor)"/>
    <text x="452" y="200" font-size="10" font-weight="bold" fill="currentColor">4 on the boundary</text>
    <text x="452" y="214" font-size="9" fill="currentColor">catches operation switching mid-dataset</text>
    <polygon points="140,68 148,82 132,82" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="158" y="64" font-size="10" font-weight="bold" fill="currentColor">5 monument</text>
    <text x="158" y="78" font-size="9" fill="currentColor">published in both systems</text>
    <text x="158" y="92" font-size="9" fill="currentColor">the only external truth</text>
    <line x1="8" y1="238" x2="792" y2="238" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="258" font-size="10.5" fill="currentColor">A round trip validates the transform against its own inverse, so two compensating errors cancel and the check passes. Only point five breaks that symmetry —</text>
    <text x="8" y="272" font-size="10.5" fill="currentColor">which is why a suite with no externally-published coordinate can be green while the whole dataset sits a metre from where it belongs.</text>
  </g>
</svg>

That last point is the one teams skip and the one that matters most. A round-trip test asks whether $T^{-1}(T(p))$ returns $p$, and the answer is yes for any pair of mutually consistent transforms — including a pair that are both wrong in the same way. If the pipeline selects an operation that omits a datum grid, the forward and inverse both omit it, the residual is essentially zero, and the round-trip test passes while every coordinate sits a metre from truth. Only a coordinate whose value is known independently detects that, which is why one published monument is worth more than a thousand generated points.

## Verification pattern

Run the round-trip across every format your pipeline touches and confirm all stay within budget. A CLI probe of the written file's CRS catches a dropped SRID before the assertion even runs.

```bash
python -c "import geopandas as gpd; print(gpd.read_file('p.gpkg').crs)"
# Expect EPSG:25832, not None or a defaulted 4326
```

### Making the check reproducible across runners

A drift check that gives different answers on two machines is worse than none, because the disagreement is read as flakiness and the check gets retried away. Three things have to be pinned, and only the first is obvious.

**The PROJ data package version**, which supplies the EPSG database and the grid shift files. A transform that resolves to a high-accuracy operation on a machine with the full grid package resolves to a coarser fallback on one without it, and the two differ by exactly the amount the grid was correcting for. Record the version in the log line; install the package explicitly in the image rather than relying on whatever the base layer happened to ship.

**The operation itself, not just the endpoints.** Asking for a transform between two CRSs lets PROJ choose among candidate operations by its own ranking, which can change between releases. Where the accuracy matters, select the operation explicitly and assert on its reported accuracy, so an upgrade that would silently substitute a different path fails instead.

**Axis-order handling at construction.** Whether a transformer yields easting-northing or northing-easting depends on the authority definition unless you say otherwise, and the two are indistinguishable when a test point happens to be near the diagonal. Construct with explicit axis ordering and pick reference points that are unambiguous — never a point whose two coordinates are numerically close.

| What is unpinned | Symptom on another machine | Fix |
|------------------|----------------------------|-----|
| PROJ data version | Constant offset of 0.1–2 m | Install and record the grid package version |
| Operation selection | Offset appears after an upgrade | Select the operation by name; assert accuracy |
| Axis order default | Coordinates mirrored, or nothing at all | Construct with explicit ordering; avoid near-diagonal points |
| Grid file availability | Works locally, drifts in CI | Fail the run when a required grid is absent |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 214" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why a round-trip test cannot detect a transform that is wrong in both directions. The forward transform omits a datum grid and displaces the point by one metre. The inverse transform omits the same grid and displaces it back by one metre. The round-trip residual is therefore zero and the test passes, while the intermediate coordinate — the one actually written to the artefact — sits a metre from truth. A published monument coordinate is shown breaking the symmetry, because it compares the intermediate value against an external reference rather than against the starting point.">
  <rect class="svg-bg" x="0" y="0" width="800" height="214" fill="var(--bg)"/>
  <title>Two compensating errors give a zero round-trip residual</title>
  <desc>A cycle of three states. The source coordinate is transformed forward by an operation missing its datum grid, arriving one metre from the true projected position; this intermediate value is what gets written to the artefact. The inverse transform, missing the same grid, moves it back by the same vector, returning exactly the source coordinate. The round-trip residual is zero, so a round-trip assertion passes. Alongside, a published monument coordinate is compared directly against the intermediate value and reveals the one-metre offset, because it is the only comparison that does not use the transform's own inverse as its reference.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="160" height="56" rx="8" stroke-width="1.5"/>
    <text x="88" y="54" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">source p</text>
    <text x="88" y="71" text-anchor="middle" font-size="9.5" fill="currentColor">geographic</text>
    <rect x="300" y="30" width="200" height="56" rx="8" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="400" y="54" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">T(p) — written to the file</text>
    <text x="400" y="71" text-anchor="middle" font-size="9.5" fill="currentColor">1 m from truth</text>
    <rect x="632" y="30" width="160" height="56" rx="8" stroke-width="1.5"/>
    <text x="712" y="54" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">T&#8315;&#185;(T(p)) = p</text>
    <text x="712" y="71" text-anchor="middle" font-size="9.5" fill="currentColor">residual = 0</text>
    <g stroke="var(--accent-purple, currentColor)" stroke-width="1.6">
      <line x1="168" y1="58" x2="294" y2="58"/><polygon points="289,53 299,58 289,63" fill="var(--accent-purple, currentColor)" stroke="none"/>
      <line x1="500" y1="58" x2="626" y2="58"/><polygon points="621,53 631,58 621,63" fill="var(--accent-purple, currentColor)" stroke="none"/>
    </g>
    <text x="231" y="20" text-anchor="middle" font-size="9.5" fill="currentColor">grid omitted &#8594; &#43;1 m</text>
    <text x="563" y="20" text-anchor="middle" font-size="9.5" fill="currentColor">grid omitted &#8594; &#8722;1 m</text>
    <text x="400" y="110" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">the round-trip assertion passes — the errors cancelled</text>
    <rect x="256" y="130" width="288" height="46" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="400" y="150" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">published monument coordinate</text>
    <text x="400" y="167" text-anchor="middle" font-size="9.5" fill="currentColor">compares T(p) against external truth &#8594; 1 m detected</text>
    <line x1="400" y1="86" x2="400" y2="126" stroke-width="1.5" stroke="var(--brand, currentColor)" stroke-dasharray="5 4"/>
    <polygon points="395,120 405,120 400,130" fill="var(--brand, currentColor)" stroke="none"/>
    <line x1="8" y1="192" x2="792" y2="192" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="208" font-size="10.5" fill="currentColor">Any assertion that uses a transform&#8217;s own inverse as its reference is blind to errors the inverse shares — which is most of the interesting ones.</text>
  </g>
</svg>

The last row deserves a dedicated assertion rather than a comment. Checking at start-up that the specific grid files the pipeline depends on are present, and failing loudly if they are not, converts the most common cause of environment-dependent drift into a clear message at the beginning of the run instead of a puzzling numeric difference at the end of it.

## Failure modes and edge cases

1. **GeoJSON as a projected store.** Writing a UTM layer to GeoJSON without `to_crs(4326)` produces coordinates GeoJSON readers misinterpret; always reproject to WGS84 for GeoJSON.
2. **Axis-order swap.** Some drivers honour the CRS's declared axis order (lat/lon) and others assume lon/lat; a swap mirrors features — test a point off the diagonal so a swap is detectable.
3. **Anti-meridian features.** A geometry crossing ±180° can round-trip with an inverted bounding box; measure displacement per vertex, not per bounds.
4. **Datum-grid version.** Two runs with different PROJ grids shift by up to a metre with no code change; pin the grid, per [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/).
5. **Symmetric point.** A reference point at the CRS origin or on the axis of symmetry hides an axis swap; choose an asymmetric coordinate.

## Conclusion

CRS drift across format conversions is caught by a round-trip test that bounds coordinate displacement *and* asserts the SRID survived, measured in metres against a CRS-appropriate tolerance. Because drift changes position without changing structure, this is the check that stops correctly-shaped data from landing in the wrong place. For the wider parity context, return to [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/).

## Related

- [Comparing GeoJSON vs Shapefile Outputs in Tests](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/)
- [Automating CRS Validation in CI Pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/)
- Parent: [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/)
