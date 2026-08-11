---
title: "Validating Shared Boundaries Between Adjacent Polygons"
description: "Two polygons that look adjacent are usually not sharing vertices — how to test that a shared edge is genuinely shared, detect near-coincident boundaries, and gate the coordinate-level agreement that gap checks miss."
slug: validating-shared-boundaries-between-adjacent-polygons
type: article
breadcrumb: "Validating Shared Boundaries"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: true
---

# Validating Shared Boundaries Between Adjacent Polygons

Two parcels that render as neighbours with no visible gap are, in most datasets, not sharing a boundary at all. They share a *region* of space to within a few micrometres, with different vertex counts along the common edge and coordinates that differ in the last few decimal places. This guide sits within [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) and covers testing that an edge is genuinely shared rather than merely close.

The distinction matters because near-coincident boundaries are stable under rendering and unstable under everything else. Dissolve them and slivers appear. Simplify them and the two sides diverge. Reproject them and the divergence grows. A gap-and-overlap check will pass throughout, because the discrepancy is far below any area threshold worth setting.

## Root cause: adjacency is asserted by area, not by geometry

The standard no-gaps check unions the layer and measures the holes. A hole of $10^{-11}$ square metres is below every sane tolerance, so a boundary that disagrees at the eleventh decimal place passes. But the failure is not about area — it is that the two polygons have different *vertex sequences* along an edge they both claim.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three relationships between two neighbouring polygons that all pass an area-based gap check. In a truly shared boundary the two polygons use identical vertices along the common edge, so dissolve, simplify and reprojection all behave. In a near-coincident boundary the vertices differ in the last decimal places, so the sliver area is negligible and the gap check passes, but simplification moves the two sides apart and dissolve leaves slivers. In a differing-density boundary both sides trace the same line but one has extra vertices, so the geometries agree in space yet cannot be compared vertex by vertex and simplification diverges.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Three boundary relationships that all pass an area-based gap check</title>
  <desc>Three ways two neighbouring polygons can meet are compared, all of which satisfy an area-based no-gaps check. In the first, the boundary is genuinely shared: both polygons use exactly the same vertices along the common edge, so dissolving, simplifying and reprojecting all behave predictably. In the second, the boundary is near-coincident: the two sides differ in the final decimal places, so the enclosed sliver has negligible area and the gap check passes, but simplification pulls the sides apart and dissolving leaves visible slivers. In the third, both sides trace the same line but one carries additional vertices, so the geometries agree in space yet cannot be compared vertex by vertex and simplification moves them differently.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11" font-weight="bold" fill="currentColor">truly shared</text>
    <g stroke-width="1.7" stroke="var(--brand, currentColor)">
      <path d="M20 44 L 130 44 L 130 150 L 20 150 Z" fill="none"/>
      <path d="M130 44 L 240 44 L 240 150 L 130 150 Z" fill="none"/>
    </g>
    <g fill="var(--brand, currentColor)" stroke="none">
      <circle cx="130" cy="44" r="3.2"/><circle cx="130" cy="97" r="3.2"/><circle cx="130" cy="150" r="3.2"/>
    </g>
    <text x="20" y="180" font-size="10" fill="currentColor">identical vertices on both sides</text>
    <text x="20" y="200" font-size="10" fill="currentColor">dissolve, simplify, reproject: safe</text>
    <text x="20" y="228" font-size="10" font-style="italic" fill="currentColor">gap check passes &#8212; correctly</text>
    <text x="286" y="20" font-size="11" font-weight="bold" fill="currentColor">near-coincident</text>
    <g stroke-width="1.7" stroke="var(--accent-purple, currentColor)">
      <path d="M298 44 L 406 44 L 408 150 L 298 150 Z" fill="none"/>
      <path d="M411 44 L 518 44 L 518 150 L 413 150 Z" fill="none"/>
    </g>
    <g fill="var(--accent-purple, currentColor)" stroke="none">
      <circle cx="406" cy="44" r="3.2"/><circle cx="408" cy="150" r="3.2"/>
      <circle cx="411" cy="44" r="3.2"/><circle cx="413" cy="150" r="3.2"/>
    </g>
    <text x="298" y="180" font-size="10" fill="currentColor">sides differ in the last decimals</text>
    <text x="298" y="200" font-size="10" fill="currentColor">simplify pulls them apart; slivers</text>
    <text x="298" y="228" font-size="10" font-style="italic" fill="currentColor">gap check passes &#8212; wrongly</text>
    <text x="564" y="20" font-size="11" font-weight="bold" fill="currentColor">differing vertex density</text>
    <g stroke-width="1.7" stroke="var(--accent-amber, currentColor)">
      <path d="M576 44 L 684 44 L 684 150 L 576 150 Z" fill="none"/>
      <path d="M684 44 L 792 44 L 792 150 L 684 150 Z" fill="none"/>
    </g>
    <g fill="var(--accent-amber, currentColor)" stroke="none">
      <circle cx="684" cy="44" r="3.2"/><circle cx="684" cy="150" r="3.2"/>
      <circle cx="678" cy="70" r="2.6"/><circle cx="678" cy="97" r="2.6"/><circle cx="678" cy="124" r="2.6"/>
    </g>
    <text x="564" y="180" font-size="10" fill="currentColor">same line, one side has extra points</text>
    <text x="564" y="200" font-size="10" fill="currentColor">no vertex-by-vertex comparison possible</text>
    <text x="564" y="228" font-size="10" font-style="italic" fill="currentColor">gap check passes &#8212; ambiguously</text>
  </g>
</svg>

The three cases need different tests. The first is what you want. The second is a defect. The third is usually acceptable but must be a deliberate decision, because it rules out the cheapest form of the check.

## Step-by-step implementation

### Step 1 — Find the adjacent pairs efficiently

Comparing every pair is $O(n^2)$ and unnecessary. A spatial index reduces it to the pairs whose envelopes interact:

```python
import geopandas as gpd
from shapely import STRtree


def adjacent_pairs(gdf: gpd.GeoDataFrame, buffer: float = 1e-6):
    """Yield (i, j) index pairs whose geometries touch or nearly touch, i < j."""
    geoms = list(gdf.geometry)
    tree = STRtree(geoms)

    for i, geom in enumerate(geoms):
        # Query on a slightly grown envelope so near-misses are caught too.
        for j in tree.query(geom.buffer(buffer)):
            j = int(j)
            if j <= i:
                continue
            if geom.buffer(buffer).intersects(geoms[j]):
                yield i, j
```

Growing the query geometry by a small buffer is what makes the near-coincident case visible: two polygons separated by $10^{-9}$ metres do not `touch()`, so an unbuffered query misses exactly the pairs this check exists to find. The trade-off between index strategies is covered in [R-tree vs GiST index performance](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/rtree-vs-gist-index-performance-in-test-environments/).

### Step 2 — Extract the shared edge and measure the disagreement

For each pair, the shared portion is the intersection of the two boundaries. What matters is how far the two sides wander from it:

```python
from shapely.geometry.base import BaseGeometry


def boundary_disagreement(a: BaseGeometry, b: BaseGeometry) -> float:
    """Maximum separation between the two polygons' versions of their common edge.

    Returns 0.0 for a truly shared boundary and the sliver width otherwise.
    """
    shared = a.boundary.intersection(b.boundary)
    if shared.is_empty:
        return float("inf")            # not adjacent at all

    # The symmetric difference of the two polygons along the edge is the sliver.
    sliver = a.symmetric_difference(b).difference(a.union(b).buffer(-1e-9))
    if sliver.is_empty:
        return 0.0

    # Hausdorff distance from the sliver back to the shared edge is its width.
    return shared.hausdorff_distance(sliver)
```

Hausdorff distance is the right measure here rather than area, because it is scale-free with respect to edge length. A one-micrometre disagreement along a 10 km boundary and along a 10 m boundary are the same defect and produce the same number, whereas the sliver *areas* differ by three orders of magnitude and would need different thresholds.

Formally, for the two boundary representations $E_a$ and $E_b$ the quantity being bounded is

$$d_H(E_a, E_b) = \max\left\{\sup_{p \in E_a} \inf_{q \in E_b} \lVert p - q \rVert,\ \sup_{q \in E_b} \inf_{p \in E_a} \lVert p - q \rVert\right\}$$

which is zero exactly when the two sides describe the same point set.

### Step 3 — Choose a threshold from the data's precision, not from taste

The threshold should come from the source data's coordinate precision. A dataset captured at millimetre precision in a projected CRS has a natural floor of $10^{-3}$ m; anything below that is noise and anything above it is a real disagreement.

| Source precision | CRS | Threshold | Rationale |
|------------------|-----|-----------|-----------|
| Survey-grade, projected | EPSG:27700 | `1e-3` m | Matches capture precision |
| Digitised from imagery | EPSG:3857 | `1e-2` m | Below one pixel at max zoom |
| Geographic degrees | EPSG:4326 | `1e-9` deg | ~0.1 mm at the equator |
| Generalised for display | any | not applicable | Boundaries are not expected to match |

Deriving the threshold rather than guessing it is what keeps the gate from being loosened every time it fires. Note the degree row: a tolerance expressed in degrees is not a distance, and the same numeric value means a different physical distance at different latitudes — a reason to run this check in a projected CRS wherever possible.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 50 800 190" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The check pipeline for shared boundaries. Build a spatial index over the layer, query each geometry with a small buffer so near-misses are included, take each candidate pair and compute the Hausdorff distance between the two sides' versions of the common edge, then compare that distance against a threshold derived from the source data's capture precision. Pairs at exactly zero are truly shared, pairs within the threshold are acceptable, and pairs above it are reported with both feature identifiers and the measured separation.">
  <rect class="svg-bg" x="0" y="50" width="800" height="190" fill="var(--bg)"/>
  <title>From layer to reported boundary disagreement</title>
  <desc>The check is drawn as a pipeline. A spatial index is built over the layer. Each geometry is queried against the index using a slightly buffered envelope so that near-misses, which do not strictly touch, are still returned as candidates. Each candidate pair has the Hausdorff distance computed between the two polygons' versions of their common edge. That distance is compared against a threshold derived from the source data's capture precision rather than chosen by preference. Pairs measuring exactly zero are truly shared, pairs within the threshold are accepted, and pairs above it are reported together with both feature identifiers and the measured separation.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="70" width="140" height="60" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="78" y="96" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">STRtree over</text>
    <text x="78" y="114" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">the layer</text>
    <rect x="186" y="70" width="160" height="60" rx="8" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="266" y="94" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">buffered query</text>
    <text x="266" y="114" text-anchor="middle" font-size="9" fill="currentColor">near-misses included</text>
    <rect x="384" y="70" width="176" height="60" rx="8" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="472" y="94" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Hausdorff distance</text>
    <text x="472" y="114" text-anchor="middle" font-size="9" fill="currentColor">per candidate pair</text>
    <rect x="598" y="70" width="194" height="60" rx="8" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="695" y="94" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">compare to threshold</text>
    <text x="695" y="114" text-anchor="middle" font-size="9" fill="currentColor">derived from capture precision</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="148" y1="100" x2="180" y2="100"/><polygon points="175,95 185,100 175,105" fill="currentColor" stroke="none"/>
      <line x1="346" y1="100" x2="378" y2="100"/><polygon points="373,95 383,100 373,105" fill="currentColor" stroke="none"/>
      <line x1="560" y1="100" x2="592" y2="100"/><polygon points="587,95 597,100 587,105" fill="currentColor" stroke="none"/>
    </g>
    <line x1="8" y1="158" x2="792" y2="158" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="182" font-size="10.5" fill="currentColor">distance = 0</text>
    <text x="200" y="182" font-size="10.5" fill="currentColor">truly shared &#8212; the vertices are identical on both sides</text>
    <text x="8" y="206" font-size="10.5" fill="currentColor">0 &lt; distance &#8804; threshold</text>
    <text x="200" y="206" font-size="10.5" fill="currentColor">accepted &#8212; within the precision the source data was captured at</text>
    <text x="8" y="230" font-size="10.5" fill="currentColor">distance &gt; threshold</text>
    <text x="200" y="230" font-size="10.5" fill="currentColor">reported &#8212; both feature ids plus the measured separation</text>
  </g>
</svg>

### Step 4 — Write the gate

```python
import pytest

THRESHOLD_M = 1e-3          # survey-grade capture, EPSG:27700


def test_adjacent_boundaries_agree(parcels):
    assert parcels.crs.is_projected, "run this check in a projected CRS"

    failures = []
    for i, j in adjacent_pairs(parcels):
        d = boundary_disagreement(parcels.geometry.iloc[i],
                                  parcels.geometry.iloc[j])
        if d == float("inf"):
            continue                    # envelopes interact, boundaries do not
        if d > THRESHOLD_M:
            failures.append((parcels.id.iloc[i], parcels.id.iloc[j], d))

    failures.sort(key=lambda f: -f[2])
    assert not failures, (
        f"{len(failures)} adjacent pairs disagree beyond {THRESHOLD_M} m; "
        f"worst: {failures[:5]}"
    )
```

Sorting by descending separation before the assertion is a small thing that changes how the failure is used: the message names the five worst offenders, which are almost always one upstream problem rather than five, so the first investigation resolves the batch.

## Repairing a disagreement

When the check fires, the repair is a snap to a common precision — but snapping the whole layer is a blunt instrument that moves vertices which were correct. The targeted version snaps only the pairs that failed:

```python
from shapely import set_precision


def snap_pair(a, b, grid: float = 1e-3):
    """Force both polygons onto the same coordinate grid so the edge becomes shared."""
    return set_precision(a, grid), set_precision(b, grid)
```

`set_precision` collapses coordinates onto a fixed grid and rebuilds the geometry, which makes two near-coincident edges become identical when the disagreement is smaller than the grid. It can also collapse genuinely small features, so run the [validity and area checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/repairing-invalid-geometries-with-make-valid-safely/) afterwards rather than trusting the result.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 244" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What a dissolve does to a near-coincident boundary. Where two polygons share their boundary exactly, the union removes the internal edge cleanly and produces one polygon with no holes. Where the two sides disagree by a micrometre, the union preserves a hairline interior ring at every disagreement, producing a polygon with many invisible holes that every later area calculation and containment test carries. Running the boundary check before the dissolve turns that into a named failure with two feature identifiers attached.">
  <rect class="svg-bg" x="0" y="0" width="800" height="244" fill="var(--bg)"/>
  <title>What a dissolve does to an exact boundary and to a near-coincident one</title>
  <desc>Two dissolve outcomes are compared. Where two neighbouring polygons share their boundary exactly, the union removes the internal edge cleanly and produces a single polygon with no interior rings. Where the two sides disagree by a micrometre, the union preserves a hairline interior ring at every point of disagreement, producing a polygon carrying many invisible holes that no visual inspection will find and that every later area calculation, containment test and rendering pass will carry. A closing note observes that running the boundary check before the dissolve converts that outcome into a named failure with both feature identifiers attached.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11" font-weight="bold" fill="currentColor">exact shared boundary</text>
    <g stroke-width="1.7" stroke="var(--brand, currentColor)">
      <path d="M20 42 L 130 42 L 130 132 L 20 132 Z" fill="none"/>
      <path d="M130 42 L 240 42 L 240 132 L 130 132 Z" fill="none"/>
    </g>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="256" y1="87" x2="296" y2="87"/><polygon points="291,82 301,87 291,92" fill="currentColor" stroke="none"/>
    </g>
    <text x="278" y="76" text-anchor="middle" font-size="9" fill="currentColor">dissolve</text>
    <g stroke-width="1.8" stroke="var(--brand, currentColor)">
      <path d="M312 42 L 532 42 L 532 132 L 312 132 Z" fill="none"/>
    </g>
    <text x="20" y="158" font-size="10" fill="currentColor">one polygon, no interior rings &#8212; the internal edge is gone</text>
    <line x1="560" y1="24" x2="560" y2="150" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="580" y="60" font-size="10.5" fill="currentColor">This is the outcome the</text>
    <text x="580" y="82" font-size="10.5" fill="currentColor">boundary check exists to</text>
    <text x="580" y="104" font-size="10.5" fill="currentColor">guarantee before a dissolve</text>
    <text x="580" y="126" font-size="10.5" fill="currentColor">is ever run.</text>
    <line x1="8" y1="172" x2="792" y2="172" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="196" font-size="11" font-weight="bold" fill="currentColor">near-coincident boundary</text>
    <text x="228" y="196" font-size="10.5" fill="currentColor">&#8594; the union keeps a hairline interior ring at every disagreement</text>
    <text x="8" y="218" font-size="10.5" fill="currentColor">Dozens of holes smaller than a grain of sand: invisible to inspection, carried by every later area and containment result.</text>
    <text x="8" y="240" font-size="10.5" font-style="italic" fill="currentColor">Check first and it is one named failure with two feature ids; check afterwards and it is a polygon with sixty rings and no cause.</text>
  </g>
</svg>

## Failure modes and edge cases

**Corner touches are adjacency of a different kind.** Two polygons meeting at a single point produce a `Point` intersection of their boundaries, not a `LineString`. `boundary_disagreement` will report zero because there is no sliver, which is correct but means corner-only neighbours contribute nothing to the check. Filter to pairs whose boundary intersection has non-zero length if you want line-adjacency specifically.

**Multi-part polygons produce several shared edges.** A `MultiPolygon` neighbour may share edges in two disconnected places; the intersection is then a `MultiLineString` and the Hausdorff distance is taken over all of it, which is the behaviour you want but makes the reported figure a maximum over several edges rather than one.

**The check is quadratic in dense clusters.** An index keeps the average case near linear, but a layer where thousands of small polygons share a bounding box degenerates. Cap candidate pairs per feature and report the cap rather than letting the suite run for an hour — the [runtime budget pattern](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/performance-benchmarking-spatial-suites/setting-runtime-budgets-for-spatial-test-suites/) applies directly.

**Coincident boundaries across a layer join are a separate problem.** Two layers from different sources will almost never agree at the vertex level, and requiring them to is a specification error, not a data defect. Run this check within a layer; between layers, assert containment or overlap rather than boundary identity.

**Reprojection breaks previously shared boundaries.** Vertices that were identical in the source CRS transform to values differing in the final bits, so a layer that passed before reprojection can fail after. Run the check in the CRS the data is delivered in, and if the pipeline reprojects, run it again afterwards.

## Why this check belongs upstream of the dissolve

The clearest argument for running a boundary check at all is what happens when it is skipped and a dissolve runs anyway. Dissolving a layer on an attribute merges polygons sharing that value, and the merge is a union: where the two sides agreed exactly, the internal edge disappears cleanly, and where they disagreed by a micrometre, the union keeps a hairline interior ring. The result is a polygon with dozens of invisible holes, each smaller than a grain of sand, which no visual inspection will find and which every subsequent area calculation, containment test and rendering pass will carry.

Running the boundary check before the dissolve turns that into a named failure with two feature identifiers attached. Running it afterwards means investigating a polygon with sixty interior rings and no record of which neighbours produced them. The ordering costs nothing and is the difference between a defect that names its cause and one that does not.

## Conclusion

An area-based gap check answers "is there a hole", which is not the question a shared boundary poses. Index the layer, query with a small buffer so near-misses are candidates, measure the Hausdorff distance between the two sides of each common edge, and compare it against a threshold derived from the source data's capture precision. Repair by snapping only the failing pairs to a common grid, and re-run validity checks afterwards because snapping is itself a transformation.

## Related

- [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) — the parent strategy this fits into
- [Enforcing No Gaps / No Overlaps with PostGIS](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/enforcing-no-gaps-no-overlaps-with-postgis/) — the area-based check this complements
- [Repairing Invalid Geometries with make_valid Safely](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/repairing-invalid-geometries-with-make-valid-safely/) — what to run after snapping
- [Validating Polygon Topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/) — the layer-level validity pass
- [R-tree vs GiST Index Performance in Test Environments](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/rtree-vs-gist-index-performance-in-test-environments/) — making the candidate-pair query fast
