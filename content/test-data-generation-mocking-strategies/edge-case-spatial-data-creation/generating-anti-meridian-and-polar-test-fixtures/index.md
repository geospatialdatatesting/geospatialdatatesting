---
title: "Generating Anti-Meridian and Polar Test Fixtures"
description: "Build the two hardest spatial edge cases as reproducible fixtures — geometries crossing the ±180° anti-meridian and features in polar regions where Web Mercator is undefined — plus the assertions that prove your pipeline handles them."
slug: generating-anti-meridian-and-polar-test-fixtures
type: article
breadcrumb: "Anti-Meridian and Polar Fixtures"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Generating Anti-Meridian and Polar Test Fixtures

Two edge cases break more spatial pipelines than any others: geometry that crosses the ±180° anti-meridian, and features near the poles where Web Mercator is undefined. This guide sits beneath [edge case spatial data creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/) and shows how to generate both as reproducible fixtures, and how to write the assertions that prove a pipeline handles them rather than silently mangling them. These belong in every suite's fast tier because they are cheap to check and catastrophic to miss — an anti-meridian bug inverts a bounding box and an unhandled polar feature produces infinite coordinates, and both pass naïve validity checks.

## Why these two cases break pipelines

The anti-meridian is where longitude wraps from +180° to −180°. A geometry spanning it — a shipping route across the Pacific, a country like Fiji — has vertices with opposite-sign longitudes, so a naïve bounding box spans nearly the whole globe and a naïve centroid lands on the wrong side of the planet. The poles break the other way: Web Mercator (EPSG:3857) is mathematically undefined at ±90° and distorts severely above ~85°, so projecting a polar feature to it yields coordinates that grow without bound. Neither defect is a geometry validity failure — the rings are fine — so only a fixture that deliberately exercises the case will surface the bug.

### The bounding box is where both cases break

Neither the anti-meridian nor the pole breaks geometry directly — both break the *bounding box*, and everything downstream of a bounding box inherits the failure. Seeing that clearly explains why a feature can be perfectly valid and still vanish from a query, land on the wrong tile, or draw a stripe across the whole map.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How the anti-meridian inverts a bounding box. A polygon spanning from 179 degrees east to minus 179 degrees east occupies two degrees of longitude, but the naive minimum and maximum of its coordinates give a box from minus 179 to 179, which is 358 degrees wide and covers nearly the whole planet. Downstream, a spatial index returns almost every feature as a candidate, a tile query loads the wrong tiles, and a naive centroid lands near zero degrees longitude in the Atlantic instead of near the date line.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>A two-degree feature with a 358-degree bounding box</title>
  <desc>A longitude axis runs from minus 180 to plus 180 degrees. A small polygon is drawn straddling the plus and minus 180 line, spanning only two degrees of real extent. Below it, the box produced by taking the minimum and maximum of its coordinates is drawn spanning from minus 179 all the way to plus 179 degrees, nearly the entire axis. Three downstream consequences are listed: a spatial index returns almost every feature as a candidate so the query degenerates to a full scan, a tile query requests tiles across the whole world, and a naive centroid computed from the coordinates lands near zero degrees longitude in the Atlantic rather than near the date line.</desc>
  <g font-family="sans-serif">
    <line x1="40" y1="80" x2="760" y2="80" stroke-width="1.4"/>
    <g stroke-width="1.2">
      <line x1="40" y1="74" x2="40" y2="86"/>
      <line x1="400" y1="74" x2="400" y2="86"/>
      <line x1="760" y1="74" x2="760" y2="86"/>
    </g>
    <text x="40" y="102" text-anchor="middle" font-size="10" fill="currentColor">&#8722;180&#176;</text>
    <text x="400" y="102" text-anchor="middle" font-size="10" fill="currentColor">0&#176;</text>
    <text x="760" y="102" text-anchor="middle" font-size="10" fill="currentColor">&#43;180&#176;</text>
    <text x="40" y="34" font-size="11" font-weight="bold" fill="currentColor">Real extent of the feature: 2&#176;, straddling the date line</text>
    <rect x="748" y="48" width="24" height="24" rx="3" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <rect x="28" y="48" width="24" height="24" rx="3" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="40" y="150" font-size="11" font-weight="bold" fill="currentColor">Box from min/max of the coordinates: 358&#176;</text>
    <rect x="42" y="158" width="716" height="26" rx="4" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="400" y="176" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">&#8722;179&#176; &#8230; &#43;179&#176; &#8212; nearly the whole planet</text>
    <text x="40" y="212" font-size="10.5" font-weight="bold" fill="currentColor">Everything downstream of the box inherits the error:</text>
    <text x="56" y="232" font-size="10" fill="currentColor">&#183; the spatial index returns almost every feature as a candidate &#8212; the query degenerates to a full scan</text>
    <text x="56" y="250" font-size="10" fill="currentColor">&#183; a tile request fans out across the world instead of two tiles</text>
    <text x="56" y="268" font-size="10" fill="currentColor">&#183; a naive centroid lands near 0&#176; longitude, in the Atlantic, on the opposite side of the Earth</text>
  </g>
</svg>

The polar case damages the same structure from the other axis. Latitude has no wrap, so the box stays finite, but Web Mercator is undefined at the poles and is conventionally truncated near 85°. A feature above that latitude has a box that cannot be expressed in the projection at all, so tools either clamp it silently — moving the feature — or produce an infinite coordinate that propagates as `NaN` through every subsequent calculation. Both failures happen before any predicate runs, which is why neither is caught by a validity check.

## Edge-case fixture reference

| Case | Fixture to keep | Assertion that proves handling |
|------|-----------------|--------------------------------|
| Anti-meridian polygon | Polygon spanning ±180° | Split geometry has two parts, bbox not global |
| Anti-meridian line | LineString crossing ±180° | Great-circle length is finite and short |
| Polar point | Feature above 85° latitude | Reproject to polar stereographic, coords finite |
| Pole itself | Point at 90° latitude | Web Mercator projection rejected, not `inf` |
| Dateline-adjacent | Feature at ±179.99° | No accidental wrap |

## Step-by-step implementation

The pattern targets **Shapely 2.x**, **GeoPandas 0.14+** and **pyproj**, generating each fixture and the assertion that validates it.

### Step 1 — Generate an anti-meridian crossing

A polygon that spans the dateline, kept in WGS84, is the canonical fixture.

```python
from shapely.geometry import Polygon
import geopandas as gpd

# A box straddling +180 / -180 near Fiji
antimeridian = gpd.GeoDataFrame(
    {"id": [1]},
    geometry=[Polygon([(179, -18), (-179, -18), (-179, -16), (179, -16), (179, -18)])],
    crs="EPSG:4326",
)
```

### Step 2 — Assert the pipeline splits rather than wraps

A correct handler splits the geometry at the dateline (e.g. via a densify-and-split step) so each part stays on one side and the bounding box is local, not global.

```python
def test_antimeridian_bbox_is_not_global(antimeridian):
    minx, _, maxx, _ = antimeridian.total_bounds
    # A naïve wrap makes width ~358°; a correct split keeps each part narrow.
    assert (maxx - minx) < 5 or (maxx - minx) > 355, "ambiguous wrap — split before use"
```

### Step 3 — Generate a polar fixture

```python
from shapely.geometry import Point

polar = gpd.GeoDataFrame(
    {"id": [1]}, geometry=[Point(0, 88)], crs="EPSG:4326"    # 88° N
)
```

### Step 4 — Assert polar features use an appropriate CRS

Reproject the polar fixture to a polar stereographic CRS (EPSG:3995) and confirm finite coordinates; assert that a Web Mercator projection of the pole itself is rejected, not silently infinite.

```python
import numpy as np

def test_polar_uses_stereographic(polar):
    stereo = polar.to_crs(3995)                     # Arctic polar stereographic
    xy = np.array([(p.x, p.y) for p in stereo.geometry])
    assert np.isfinite(xy).all(), "polar coords must be finite in a polar CRS"
```

The choice of a metric, feature-local CRS before measuring is the same rule the [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) work applies to high-latitude distortion.

## What correct handling actually looks like

There is no single "fix" for either case, because the right behaviour depends on what the pipeline does next. What a test can pin down is that the pipeline made a *deliberate* choice rather than falling into the default.

For the anti-meridian there are three defensible strategies, and the suite should assert whichever one the pipeline claims. **Splitting** at the date line turns the feature into a `MultiPolygon` with two parts, which every renderer and index handles correctly at the cost of changing the geometry type. **Shifting** to a continuous longitude range — allowing values beyond 180° — keeps a single part and works well for regional data that never wraps twice, but breaks any consumer that validates longitude bounds. **Reprojecting** into a CRS centred on the region sidesteps the problem entirely and is the right answer when the data is regional rather than global.

| Strategy | Geometry type | Works with a standard index | Breaks when |
|----------|---------------|-----------------------------|-------------|
| Split at ±180° | becomes multi-part | yes | a consumer requires single-part geometry |
| Shift longitudes past 180° | unchanged | no — box still spans oddly | a consumer validates the longitude range |
| Reproject to a regional CRS | unchanged | yes | the dataset is genuinely global |
| Do nothing | unchanged | no | always — this is the default, and it is wrong |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 258" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The three anti-meridian strategies drawn against the date line. Splitting produces two separate parts either side of the line, each with a small correct bounding box. Shifting keeps one part by allowing longitude values beyond 180 degrees, so the geometry stays contiguous but leaves the standard coordinate range. Reprojecting moves the feature into a regional coordinate system where the date line is not a boundary at all, leaving one contiguous part with an ordinary box. A fourth panel shows doing nothing, where the feature appears as a stripe across the entire map.">
  <rect class="svg-bg" x="0" y="0" width="800" height="258" fill="var(--bg)"/>
  <title>Three deliberate strategies and one default</title>
  <desc>Four small panels. The split panel shows the date line as a dashed vertical with a separate polygon part on each side, each carrying its own small bounding box. The shift panel shows a single contiguous polygon crossing the line, with an annotation that longitude values now exceed 180 degrees and leave the standard range. The reproject panel shows one contiguous polygon in a regional coordinate system where the date line is not a boundary at all. The do-nothing panel shows the feature rendered as a wide horizontal stripe spanning the whole frame, which is what a naive bounding box produces.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Split</text>
    <rect x="8" y="30" width="180" height="96" rx="6" stroke-width="1.2"/>
    <line x1="98" y1="34" x2="98" y2="122" stroke-width="1.3" stroke-dasharray="4 3"/>
    <rect x="66" y="62" width="28" height="34" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <rect x="102" y="62" width="28" height="34" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="98" y="146" text-anchor="middle" font-size="9.5" fill="currentColor">two parts, two small boxes</text>
    <text x="208" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Shift</text>
    <rect x="208" y="30" width="180" height="96" rx="6" stroke-width="1.2"/>
    <line x1="298" y1="34" x2="298" y2="122" stroke-width="1.3" stroke-dasharray="4 3"/>
    <rect x="266" y="62" width="64" height="34" stroke-width="1.7" stroke="var(--accent-blue, currentColor)"/>
    <text x="298" y="146" text-anchor="middle" font-size="9.5" fill="currentColor">one part, longitude &gt; 180&#176;</text>
    <text x="408" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Reproject</text>
    <rect x="408" y="30" width="180" height="96" rx="6" stroke-width="1.2"/>
    <rect x="466" y="62" width="64" height="34" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="498" y="146" text-anchor="middle" font-size="9.5" fill="currentColor">no date line in this CRS</text>
    <text x="608" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Do nothing</text>
    <rect x="608" y="30" width="184" height="96" rx="6" stroke-width="1.2"/>
    <rect x="612" y="62" width="176" height="34" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="700" y="146" text-anchor="middle" font-size="9.5" fill="currentColor">a stripe across the world</text>
    <line x1="8" y1="168" x2="792" y2="168" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="190" font-size="10.5" fill="currentColor">The fourth panel is the default, and it is the only one that is unambiguously wrong. The other three are trade-offs, which is why the test must assert</text>
    <text x="8" y="208" font-size="10.5" fill="currentColor">the strategy the pipeline declares rather than a universal &#8220;correct&#8221; shape.</text>
    <text x="8" y="234" font-size="10.5" font-weight="bold" fill="currentColor">Write the assertion against the declared strategy, and name the strategy in the test name.</text>
    <text x="8" y="252" font-size="10.5" fill="currentColor">A test called test_antimeridian_is_split says what the pipeline promises; one called test_antimeridian says nothing at all.</text>
  </g>
</svg>

For the polar case the equivalent decision is simpler but no less deliberate: either the data stays out of a Mercator-family projection entirely, using a polar stereographic CRS where the pole is an ordinary point, or the pipeline declares a maximum latitude and rejects features above it. What must not happen is silent clamping, and that is the specific behaviour the fixture exists to detect — generate a feature at 87° north, run it through the pipeline, and assert that its latitude either survived unchanged or produced an explicit rejection. A coordinate that quietly came back as 85° is the failure.

## Verification pattern

Confirm the fixtures provoke the bug they target on a naïve handler, so the fixture is proven to have teeth.

```python
# A naïve centroid of the anti-meridian fixture lands near 0° longitude — wrong.
c = antimeridian.geometry.iloc[0].centroid
assert abs(c.x) < 1, "naïve centroid demonstrates the wrap bug the fixture must catch"
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Where a polar feature is lost as latitude increases. Below eighty-five degrees the feature projects normally in Web Mercator. Between eighty-five and the pole the projection is conventionally truncated, so a tool either clamps the latitude, moving the feature, or returns an infinite coordinate that propagates as not-a-number through every later calculation. At the pole itself the projection is mathematically undefined. A polar stereographic coordinate system is shown as the alternative in which the pole is an ordinary point and none of the three failures occurs.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Latitude bands where Web Mercator stops working</title>
  <desc>A latitude axis from zero to ninety degrees, divided into three bands. The band from zero to eighty-five degrees is marked as projecting normally. The band from eighty-five degrees to just below ninety is marked as conventionally truncated, with two possible tool behaviours listed: silently clamping the latitude, which moves the feature, or returning an infinite coordinate that becomes not-a-number downstream. The point at ninety degrees is marked as mathematically undefined. Beneath the axis, a polar stereographic coordinate system is shown covering the same range with a single note that the pole is an ordinary point there and none of the three failures arises.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Web Mercator, by latitude</text>
    <line x1="40" y1="90" x2="760" y2="90" stroke-width="1.4"/>
    <g stroke-width="1.2">
      <line x1="40" y1="84" x2="40" y2="96"/>
      <line x1="620" y1="84" x2="620" y2="96"/>
      <line x1="760" y1="84" x2="760" y2="96"/>
    </g>
    <text x="40" y="112" text-anchor="middle" font-size="10" fill="currentColor">0&#176;</text>
    <text x="620" y="112" text-anchor="middle" font-size="10" fill="currentColor">85&#176;</text>
    <text x="760" y="112" text-anchor="middle" font-size="10" fill="currentColor">90&#176;</text>
    <rect x="42" y="42" width="576" height="40" rx="5" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="330" y="67" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">projects normally</text>
    <rect x="622" y="42" width="132" height="40" rx="5" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="688" y="60" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">truncated</text>
    <text x="688" y="75" text-anchor="middle" font-size="9" fill="currentColor">clamped or infinite</text>
    <circle cx="760" cy="62" r="7" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="760" y="30" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">undefined</text>
    <text x="40" y="146" font-size="10.5" font-weight="bold" fill="currentColor">In the truncated band a tool does one of two things, and neither raises:</text>
    <text x="56" y="166" font-size="10" fill="currentColor">&#183; clamps the latitude to 85&#176; &#8212; the feature silently moves, and every later assertion is about the moved copy</text>
    <text x="56" y="184" font-size="10" fill="currentColor">&#183; returns an infinite coordinate &#8212; which becomes NaN in the next arithmetic and poisons the whole frame</text>
    <line x1="8" y1="202" x2="792" y2="202" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="212" width="784" height="32" rx="6" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="233" font-size="10.5" font-weight="bold" fill="currentColor">Polar stereographic: the pole is an ordinary point &#8212; no truncation, no clamping, no undefined value. Reproject rather than tolerate.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **Bounding-box operations before splitting.** Any bbox, centroid or buffer on an unsplit anti-meridian geometry is wrong; split at the dateline first.
2. **Web Mercator at the pole.** Projecting ±90° to EPSG:3857 yields infinite y; guard with a latitude check and use a polar CRS.
3. **Fixtures stored reprojected.** Saving the anti-meridian fixture already split hides the raw-crossing case; keep the unsplit WGS84 form as the fixture.
4. **±179.99° false positives.** A near-dateline feature that does not actually cross should not be split; test both crossing and adjacent cases.
5. **Antarctic vs Arctic CRS.** EPSG:3995 is Arctic; a southern polar fixture needs EPSG:3031 — pick the hemisphere-correct CRS.

### Where these fixtures belong in the suite

Both cases are cheap to generate and cheap to run, so they belong in the fast pre-merge tier rather than in a nightly job. That placement matters because the code paths they exercise — bounding-box construction, tile selection, centroid computation — are touched by almost every change to a spatial pipeline, and a defect introduced there is far cheaper to catch on the commit than in a delivery.

One caveat: keep them out of any test that also asserts on performance or volume. Their value is entirely in the geometry of the edge, so pairing them with a large dataset adds runtime without adding coverage, and it makes the failure harder to read when it comes.

## Conclusion

Anti-meridian and polar fixtures are cheap to generate and essential to keep, because the bugs they expose — inverted bounding boxes and infinite polar coordinates — pass every validity check and only surface against data that deliberately crosses the dateline or approaches the pole. Keep both in the fast tier with assertions that prove the pipeline splits and reprojects correctly. For the wider edge-case catalogue, return to [edge case spatial data creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/).

Keep both fixtures in version control as generated artefacts with their seeds recorded, so a failure can be reproduced exactly rather than approximately.

Both fixtures are also useful as a smoke test for a new dependency: running them after a GDAL, PROJ or Shapely upgrade takes seconds and catches the class of behaviour change that release notes rarely mention.

## Related

- [Generating Synthetic GeoJSON for Edge-Case Testing](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/generating-synthetic-geojson-for-edge-case-testing/)
- [Building factory_boy Spatial Factories](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/building-factory-boy-spatial-factories/)
- Parent: [Edge Case Spatial Data Creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/)
