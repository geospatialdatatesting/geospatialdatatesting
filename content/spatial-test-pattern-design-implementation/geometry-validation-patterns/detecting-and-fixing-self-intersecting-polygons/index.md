---
title: "Detecting and Fixing Self-Intersecting Polygons"
description: "Find and repair self-intersecting polygons with Shapely 2.x — why bowtie and spike geometries occur, is_valid and explain_validity diagnostics, make_valid vs buffer(0) repair, and a pytest gate that blocks invalid geometry."
slug: detecting-and-fixing-self-intersecting-polygons
type: article
breadcrumb: "Self-Intersecting Polygons"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Detecting and Fixing Self-Intersecting Polygons

A self-intersecting polygon — a ring that crosses itself into a bowtie, or doubles back on a spike — is the most common invalid geometry in real spatial data, and it poisons every predicate downstream because operations on it are undefined. This guide sits beneath [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) and shows how to detect self-intersections with Shapely 2.x diagnostics, repair them with the right tool for the defect, and gate against them so invalid geometry never enters the pipeline. The engineering subtlety is that "fix it" is not one operation: `make_valid` and `buffer(0)` repair different defects in different ways, and choosing wrong either fails to fix the geometry or silently changes its area.

## Why self-intersections occur

Self-intersections arise from the digitisation and processing history of the data, not from a single bug. A polygon digitised by hand can have a ring that crosses itself where two vertices were placed out of order. A simplification algorithm run with too coarse a tolerance can collapse a thin neck into a crossing. A union or buffer operation can emit a bowtie at a pinch point. Under the OGC Simple Features model, a valid polygon's rings must not cross, so any of these produces a geometry that `is_valid` rejects and that predicates like `contains` or `area` evaluate unpredictably.

### Four shapes that all report as "self-intersection"

GEOS uses one message for several distinct geometric situations, and the repair that is right for one is wrong for another. Recognising the shape from the reported intersection point is what turns a generic `make_valid` call into a deliberate fix.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 234" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four distinct polygon defects that GEOS reports with the same self-intersection message. A bowtie is a ring whose edges cross once in the middle, splitting it into two lobes of opposite orientation. A spike is a ring with a zero-width protrusion where a vertex doubles back along its own edge. A figure-of-eight touch is a ring that meets itself at exactly one vertex without crossing. A ring-in-ring case is an interior ring that pokes outside its exterior shell. Each is drawn and labelled with the repair that suits it.">
  <rect class="svg-bg" x="0" y="0" width="820" height="234" fill="var(--bg)"/>
  <title>Four geometries behind one GEOS message</title>
  <desc>Four small drawings. First, a bowtie: a closed ring whose two edges cross at a single interior point, producing two triangular lobes with opposite winding; the noted repair is to split into a multipolygon. Second, a spike: an otherwise simple polygon with a zero-width protrusion where the boundary runs out and immediately back along the same line; the noted repair is to remove the degenerate segment. Third, a self-touch: a ring that meets itself at exactly one vertex without crossing, forming a figure of eight; the noted repair is to separate the parts at the pinch point. Fourth, a ring escape: an interior ring whose boundary extends beyond the exterior shell; the noted repair is to re-derive the hole rather than patch the linework.</desc>
  <g font-family="sans-serif">
    <!-- bowtie -->
    <polygon points="30,40 130,40 30,120 130,120" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <circle cx="80" cy="80" r="4.5" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="80" y="152" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Bowtie</text>
    <text x="80" y="170" text-anchor="middle" font-size="9.5" fill="currentColor">edges cross once</text>
    <text x="80" y="186" text-anchor="middle" font-size="9.5" fill="currentColor">lobes wind opposite ways</text>
    <text x="80" y="208" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">→ split to multipolygon</text>
    <!-- spike -->
    <polyline points="220,120 220,44 300,44 300,120 220,120" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <polyline points="262,120 262,74 262,120" stroke-width="1.8" stroke="var(--accent-amber, currentColor)"/>
    <text x="262" y="152" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Spike</text>
    <text x="262" y="170" text-anchor="middle" font-size="9.5" fill="currentColor">boundary doubles back</text>
    <text x="262" y="186" text-anchor="middle" font-size="9.5" fill="currentColor">zero-width protrusion</text>
    <text x="262" y="208" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">→ drop the degenerate run</text>
    <!-- self touch -->
    <polygon points="420,44 490,44 455,82 490,120 420,120 455,82" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <circle cx="455" cy="82" r="4.5" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="455" y="152" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Self-touch</text>
    <text x="455" y="170" text-anchor="middle" font-size="9.5" fill="currentColor">meets at one vertex</text>
    <text x="455" y="186" text-anchor="middle" font-size="9.5" fill="currentColor">no crossing — a pinch</text>
    <text x="455" y="208" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">→ separate at the pinch</text>
    <!-- ring escape -->
    <path d="M606 44 H726 V120 H606 Z" stroke-width="1.8" stroke="var(--accent-purple, currentColor)" fill="none"/>
    <path d="M690 66 H758 V100 H690 Z" stroke-width="1.6" stroke="var(--accent-amber, currentColor)" fill="none"/>
    <text x="672" y="152" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Ring escape</text>
    <text x="672" y="170" text-anchor="middle" font-size="9.5" fill="currentColor">hole crosses the shell</text>
    <text x="672" y="186" text-anchor="middle" font-size="9.5" fill="currentColor">interior is disconnected</text>
    <text x="672" y="208" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">→ re-derive the hole</text>
  </g>
</svg>

The distinction that matters most in production is between the first two. A bowtie is a *real* geometry error: someone digitised or generalised the ring into crossing itself, and repairing it produces two polygons whose combined area differs from the original. A spike is a *degenerate* artefact, usually left by an overlay, and removing it changes the area by essentially nothing. Repairing both with the same call is fine; reporting both with the same severity is not, because the first indicates upstream data loss and the second indicates ordinary floating-point residue.

## Diagnostic and repair reference

| Tool | Purpose | Note |
|------|---------|------|
| `is_valid(geom)` | Boolean validity | First gate, cheap |
| `explain_validity(geom)` | Human-readable reason + location | For debugging the specific defect |
| `make_valid(geom)` | Structure-preserving repair (GEOS ≥ 3.10) | May return a MultiPolygon or GeometryCollection |
| `buffer(0)` | Repair via zero-width buffer | Can drop slivers, changes area subtly |
| `set_precision(geom, grid)` | Snap to a grid before repair | Removes micro self-touches |

## Step-by-step implementation

The pattern targets **Shapely 2.x** and **GeoPandas 0.14+**, detecting then repairing invalid polygons and asserting the repair worked.

### Step 1 — Detect and explain

```python
import geopandas as gpd
from shapely import is_valid
from shapely.validation import explain_validity

gdf = gpd.read_file("data/parcels.gpkg")
invalid = gdf[~gdf.geometry.map(is_valid)]
for idx, geom in invalid.geometry.items():
    print(idx, explain_validity(geom))     # e.g. "Self-intersection[500000 5649776]"
```

### Step 2 — Choose the repair by defect

Prefer `make_valid`, which preserves structure and is explicit about the result type; reserve `buffer(0)` for simple self-touch rings where a small area change is acceptable.

```python
from shapely import make_valid, set_precision

def repair(geom):
    snapped = set_precision(geom, grid_size=1e-6)   # kill micro self-touches
    return make_valid(snapped)                      # structure-preserving repair
```

### Step 3 — Verify the repair did not change the polygon's meaning

A repair that turns one polygon into a MultiPolygon or shifts area by more than a tolerance is a red flag, not a success — bound the area change so a "fix" cannot silently rewrite the geometry.

```python
from shapely import area

def repair_checked(geom, area_tol=1e-3):
    fixed = repair(geom)
    if area(geom) > 0:
        delta = abs(area(fixed) - area(geom)) / area(geom)
        assert delta <= area_tol, f"repair changed area by {delta:.2%}"
    assert is_valid(fixed)
    return fixed
```

The area bound uses the same relative-delta idea as [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/).

### Step 4 — Gate against invalid input

```python
def test_no_self_intersections(gdf):
    bad = gdf[~gdf.geometry.map(is_valid)]
    assert bad.empty, f"{len(bad)} invalid geometries: {list(bad.index)}"
```

## Choosing between the two repair methods

Shapely 2.x exposes `make_valid` with two strategies, and they are not interchangeable. Understanding what each does to a bowtie is the whole decision.

The **linework** method decomposes the ring into its constituent segments, re-noding at every intersection, and reassembles whatever valid polygons that linework can form. Given a bowtie it returns a `MultiPolygon` of two triangles — total area is preserved, and no vertex moves. The **structure** method instead treats the ring as describing an area and rebuilds the boundary of that area, which can dissolve one lobe entirely and return a single polygon of roughly half the original area.

| | `method="linework"` | `method="structure"` |
|---|---|---|
| Vertices | Preserved, plus intersection nodes | May be added and removed freely |
| Bowtie result | `MultiPolygon`, both lobes kept | Often a single polygon, one lobe lost |
| Area behaviour | Total area preserved | Area can change substantially |
| Output type | Frequently changes to multi-part | More often stays single-part |
| Right when | The input is data you must not lose | You need a clean single area and the defect is degenerate |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The same bowtie polygon repaired by the two make_valid strategies, with the measurable consequence of each. The input is a bowtie whose two lobes have equal area. The linework strategy re-nodes at the crossing and returns a multipolygon containing both lobes, preserving total area and every original vertex. The structure strategy rebuilds the described area and returns a single polygon containing one lobe, halving the area. A verdict line states that a repair which changes area must be quarantined rather than accepted silently.">
  <rect class="svg-bg" x="0" y="0" width="820" height="262" fill="var(--bg)"/>
  <title>Linework versus structure on the same bowtie</title>
  <desc>Three panels left to right. The input panel shows a bowtie whose upper and lower lobes are the same size, labelled as total area A. The linework panel shows the same figure re-noded into two separate triangles, both retained, labelled area A preserved and vertices preserved. The structure panel shows a single triangle where one lobe has been dissolved away, labelled area roughly A over two and one lobe lost. A footer states that any repair which changes area belongs in quarantine with the drift recorded, not in the curated output.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Input</text>
    <polygon points="30,40 150,40 30,140 150,140" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <circle cx="90" cy="90" r="4.5" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="90" y="164" text-anchor="middle" font-size="10.5" fill="currentColor">bowtie · total area A</text>
    <text x="90" y="182" text-anchor="middle" font-size="10.5" fill="currentColor">is_valid → False</text>
    <text x="300" y="18" font-size="11.5" font-weight="bold" fill="currentColor">method=&#34;linework&#34;</text>
    <polygon points="300,40 420,40 360,88" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <polygon points="300,140 420,140 360,92" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="360" y="164" text-anchor="middle" font-size="10.5" fill="currentColor">MultiPolygon · both lobes</text>
    <text x="360" y="182" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">area A preserved</text>
    <text x="360" y="200" text-anchor="middle" font-size="10" fill="currentColor">no vertex moved</text>
    <text x="580" y="18" font-size="11.5" font-weight="bold" fill="currentColor">method=&#34;structure&#34;</text>
    <polygon points="580,40 700,40 640,88" stroke-width="1.8" stroke="var(--accent-amber, currentColor)"/>
    <text x="640" y="164" text-anchor="middle" font-size="10.5" fill="currentColor">Polygon · one lobe</text>
    <text x="640" y="182" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">area &#8776; A / 2</text>
    <text x="640" y="200" text-anchor="middle" font-size="10" fill="currentColor">the other lobe is gone</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="176" y1="90" x2="290" y2="66"/><polygon points="285,60 297,64 286,71" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="176" y1="94" x2="570" y2="66"/><polygon points="565,60 577,64 566,71" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="222" x2="812" y2="222" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="242" font-size="10.5" fill="currentColor">A repair that changes area is a data decision, not a cleanup. Measure the delta, and route anything beyond the budget to quarantine rather than into curated output.</text>
  </g>
</svg>

The default should be linework, precisely because it is conservative: it never silently deletes area, so a repair that goes wrong shows up as an unexpected `MultiPolygon` rather than as quietly missing data. Structure is the right choice only when the downstream schema forbids multi-part geometry *and* the defect has been confirmed degenerate — a spike or a hairline self-touch, where the dissolved region is numerically insignificant.

Whichever method runs, the repair must be measured rather than trusted. Record the area ratio and the Hausdorff distance between the original and repaired geometry, compare both against the budget, and let anything outside it fail into quarantine with the feature identifier attached. A repair pipeline without that measurement will eventually accept a `structure` repair that halved a parcel, and nothing downstream will notice until a total is questioned.

## Verification pattern

Confirm the detector catches a known bowtie and the repair validates it, in one runnable check.

```python
from shapely.geometry import Polygon
from shapely import is_valid

bowtie = Polygon([(0, 0), (1, 1), (1, 0), (0, 1), (0, 0)])   # self-intersecting
assert not is_valid(bowtie)
assert is_valid(repair(bowtie))                              # repaired to valid
```

### Where the defect entered, and why that decides the fix

Repairing at the gate is triage, not treatment. A dataset that produces self-intersections every run has a defect further upstream, and the same four stages account for nearly all of them. Locating the stage tells you whether the right response is a repair, a parameter change, or a conversation with a producer.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four pipeline stages where self-intersections are introduced, with the corrective action for each. Digitisation or capture introduces genuine crossings and is fixed by producer-side validation at entry. Generalisation introduces crossings when the simplification tolerance exceeds the local feature width and is fixed by lowering the tolerance or using a topology-preserving simplifier. Overlay operations leave slivers and spikes and are fixed by snapping to a precision grid before the overlay. Reprojection collapses near-coincident vertices and is fixed by densifying before the transform. A footer notes that only the first is a data defect; the other three are parameter choices in your own pipeline.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Which pipeline stage created the self-intersection</title>
  <desc>Four stages arranged left to right along a pipeline. Digitisation or capture produces genuine crossing edges, and the corrective action is validation at the producer's entry point, since the geometry was wrong before it arrived. Generalisation produces crossings where the simplification tolerance exceeds the width of a local feature, and the corrective action is a smaller tolerance or a topology-preserving simplifier. Overlay operations leave slivers and spikes from floating-point clipping, and the corrective action is snapping to a precision grid before the overlay rather than repairing after it. Reprojection collapses near-coincident vertices into degenerate runs, and the corrective action is to densify the geometry before transforming. A footer distinguishes the first stage, which is somebody else's data defect, from the remaining three, which are parameter choices inside your own pipeline.</desc>
  <g font-family="sans-serif">
    <line x1="24" y1="150" x2="776" y2="150" stroke-width="1.4" stroke-dasharray="5 4"/>
    <rect x="8" y="40" width="176" height="72" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="96" y="64" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Digitisation</text>
    <text x="96" y="82" text-anchor="middle" font-size="9.5" fill="currentColor">hand-drawn crossing</text>
    <text x="96" y="98" text-anchor="middle" font-size="9.5" fill="currentColor">genuine geometry error</text>
    <circle cx="96" cy="150" r="6" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="96" y="184" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">validate at the producer</text>
    <text x="96" y="200" text-anchor="middle" font-size="9.5" fill="currentColor">not repairable downstream</text>
    <rect x="204" y="40" width="176" height="72" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="292" y="64" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Generalisation</text>
    <text x="292" y="82" text-anchor="middle" font-size="9.5" fill="currentColor">tolerance &gt; feature width</text>
    <text x="292" y="98" text-anchor="middle" font-size="9.5" fill="currentColor">edge dragged across edge</text>
    <circle cx="292" cy="150" r="6" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="292" y="184" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">lower the tolerance</text>
    <text x="292" y="200" text-anchor="middle" font-size="9.5" fill="currentColor">or preserve topology</text>
    <rect x="400" y="40" width="176" height="72" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="488" y="64" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Overlay</text>
    <text x="488" y="82" text-anchor="middle" font-size="9.5" fill="currentColor">clip residue</text>
    <text x="488" y="98" text-anchor="middle" font-size="9.5" fill="currentColor">slivers and spikes</text>
    <circle cx="488" cy="150" r="6" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="488" y="184" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">snap before, not after</text>
    <text x="488" y="200" text-anchor="middle" font-size="9.5" fill="currentColor">set_precision on inputs</text>
    <rect x="596" y="40" width="176" height="72" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="684" y="64" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Reprojection</text>
    <text x="684" y="82" text-anchor="middle" font-size="9.5" fill="currentColor">vertices collapse</text>
    <text x="684" y="98" text-anchor="middle" font-size="9.5" fill="currentColor">degenerate runs appear</text>
    <circle cx="684" cy="150" r="6" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="684" y="184" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">densify first</text>
    <text x="684" y="200" text-anchor="middle" font-size="9.5" fill="currentColor">then transform</text>
    <g stroke="currentColor" stroke-width="1.3">
      <line x1="96" y1="112" x2="96" y2="142"/><line x1="292" y1="112" x2="292" y2="142"/>
      <line x1="488" y1="112" x2="488" y2="142"/><line x1="684" y1="112" x2="684" y2="142"/>
    </g>
    <line x1="8" y1="226" x2="792" y2="226" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="246" font-size="10.5" fill="currentColor">Only the first stage is somebody else&#8217;s data defect. The other three are parameter choices in your own pipeline — which means a rising invalid-geometry</text>
    <text x="8" y="262" font-size="10.5" fill="currentColor">count after a release is far more often a tolerance you changed than data that got worse.</text>
  </g>
</svg>

That last observation is worth acting on operationally: record the invalid-geometry count as a metric per pipeline run, not just as a pass or fail. A step change in the count that lines up with a deployment points squarely at a generalisation tolerance or a snap grid you altered, and it takes minutes to confirm from the graph. Without the metric, the same investigation starts by suspecting the data and often ends there, because the repaired output looks fine.

## Failure modes and edge cases

1. **`buffer(0)` dropping area.** On a bowtie, `buffer(0)` can return only one lobe, silently halving the area; prefer `make_valid` and bound the area change.
2. **Repair changes geometry type.** `make_valid` may return a `GeometryCollection`; downstream code expecting a `Polygon` breaks — assert or coerce the result type.
3. **Micro self-touch below grid.** Sub-nanometre self-touches from float noise are best removed with `set_precision` before repair, not by a coarse buffer.
4. **Valid but degenerate.** A zero-area "polygon" (all collinear vertices) can pass some checks; assert a minimum area where a real polygon is expected.
5. **Repairing hides the source.** Auto-repairing on ingestion masks an upstream digitisation bug; log every repair so the producer can fix the root cause, echoing the [security boundaries](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) rule of never silently mutating untrusted input.

One last operational note: repair belongs in the ingestion job, never in the read path. A pipeline that calls `make_valid` lazily whenever a consumer asks for geometry pays the repair cost on every read, produces a different result depending on which GEOS build served the request, and — worst of all — leaves the invalid geometry in storage where the next consumer will meet it again. Repair once, at the boundary, write the repaired geometry with its drift measurement recorded, and let everything downstream assume validity as an invariant rather than re-establishing it.

## Conclusion

Self-intersecting polygons are detected with `is_valid` and `explain_validity`, repaired with `make_valid` (with `set_precision` for micro-touches), and verified by bounding the area change so a repair cannot rewrite the geometry — all behind a pytest gate that keeps invalid input out. Because these defects make every downstream predicate undefined, this is the first validity gate a suite should run. For the broader validation context, return to [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/).

## Related

- [Validating Polygon Topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/)
- [Enforcing No-Gaps/No-Overlaps with PostGIS](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/enforcing-no-gaps-no-overlaps-with-postgis/)
- Parent: [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/)
