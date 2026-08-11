---
title: "Repairing Invalid Geometries with make_valid Safely"
description: "make_valid never fails, which is exactly the problem — how to repair invalid geometry in a pipeline while asserting the repair preserved type, area, and identity rather than silently discarding them."
slug: repairing-invalid-geometries-with-make-valid-safely
type: article
breadcrumb: "Repairing with make_valid Safely"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: true
---

# Repairing Invalid Geometries with make_valid Safely

`shapely.make_valid` always returns something. That is its defining property and the reason it is dangerous in a pipeline: a bow-tie polygon becomes a `MultiPolygon`, a zero-area sliver becomes a `LineString`, and a polygon whose ring is entirely degenerate becomes an empty `GeometryCollection` — and every one of those outcomes is reported as success. This guide sits within [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) and covers repairing invalid geometry while asserting that the repair preserved what the downstream code assumes.

The rule the rest of this follows: repair is a transformation, not a fix. Anything a transformation can change is something a test must pin down.

## Root cause: validity and identity are different properties

An invalid geometry violates the Simple Features rules — a self-intersecting exterior ring, an interior ring outside its shell, a repeated point producing a zero-length segment. `make_valid` produces a geometry that satisfies those rules and is as close as the algorithm can manage to the input. "As close as it can manage" is not a guarantee about type, area, or count, and code downstream of the repair almost always assumes all three.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four ways make_valid changes a geometry while reporting success. A self-intersecting bow-tie polygon becomes a MultiPolygon of two parts, so a downstream Polygon type assumption breaks. A polygon with a zero-width spike becomes a GeometryCollection mixing a polygon and a linestring, so area-based aggregation silently drops the line part. A polygon with a fully degenerate ring becomes an empty GeometryCollection, so the feature vanishes from the output without any error. A polygon with a duplicated point is repaired in place, preserving type and area, which is the only outcome most code is written for.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Four outcomes of make_valid, all reported as success</title>
  <desc>Four repair outcomes are compared. A self-intersecting bow-tie polygon becomes a MultiPolygon of two parts, breaking any downstream assumption that the geometry is a single Polygon. A polygon carrying a zero-width spike becomes a GeometryCollection mixing a polygon with a linestring, so area-based aggregation silently drops the linear part. A polygon whose ring is entirely degenerate becomes an empty GeometryCollection, so the feature disappears from the output with no error raised anywhere. A polygon containing only a duplicated point is repaired in place with its type and area preserved, which is the single outcome most pipeline code is actually written to handle.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">INVALID INPUT</text>
    <text x="270" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">make_valid OUTPUT</text>
    <text x="536" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHAT SILENTLY BREAKS</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="240" height="46" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="56" font-size="10.5" font-weight="bold" fill="currentColor">bow-tie (self-intersecting ring)</text>
    <text x="24" y="74" font-size="9" fill="currentColor">one Polygon in</text>
    <text x="270" y="56" font-size="10.5" fill="currentColor">MultiPolygon, 2 parts</text>
    <text x="270" y="74" font-size="9" fill="currentColor">type changed</text>
    <text x="536" y="64" font-size="10" fill="currentColor">a Polygon type assumption downstream</text>
    <rect x="8" y="94" width="240" height="46" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="114" font-size="10.5" font-weight="bold" fill="currentColor">polygon with a zero-width spike</text>
    <text x="24" y="132" font-size="9" fill="currentColor">one Polygon in</text>
    <text x="270" y="114" font-size="10.5" fill="currentColor">GeometryCollection</text>
    <text x="270" y="132" font-size="9" fill="currentColor">polygon &#43; linestring</text>
    <text x="536" y="122" font-size="10" fill="currentColor">area aggregation drops the line part</text>
    <rect x="8" y="152" width="240" height="46" rx="7" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="172" font-size="10.5" font-weight="bold" fill="currentColor">fully degenerate ring</text>
    <text x="24" y="190" font-size="9" fill="currentColor">one Polygon in</text>
    <text x="270" y="172" font-size="10.5" fill="currentColor">empty GeometryCollection</text>
    <text x="270" y="190" font-size="9" fill="currentColor">nothing at all</text>
    <text x="536" y="180" font-size="10" fill="currentColor">the feature vanishes, no error raised</text>
    <rect x="8" y="210" width="240" height="46" rx="7" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="24" y="230" font-size="10.5" font-weight="bold" fill="currentColor">duplicated point</text>
    <text x="24" y="248" font-size="9" fill="currentColor">one Polygon in</text>
    <text x="270" y="230" font-size="10.5" fill="currentColor">Polygon, same area</text>
    <text x="270" y="248" font-size="9" fill="currentColor">repaired in place</text>
    <text x="536" y="238" font-size="10" fill="currentColor">nothing &#8212; the case code expects</text>
  </g>
</svg>

Only the last row is what most pipeline code was written for, and it is the least common in real data. The other three pass through unnoticed and surface much later — as a count that does not reconcile, an area total that drifts, or a feature that quietly stopped existing.

## The three invariants worth asserting

For a repair to be safe in a pipeline, three things must hold, and each is checkable in one line.

| Invariant | Check | Why it matters |
|-----------|-------|----------------|
| Type is preserved or explicitly widened | `geom_type` in an allowed set | A `GeometryCollection` breaks writers and joins |
| Area is preserved within tolerance | $\lvert A_{out} - A_{in}\rvert / A_{in} \le \varepsilon$ | Large loss means the repair discarded real extent |
| Nothing became empty | `not geom.is_empty` | An empty result is data loss reported as success |

The area check is the one that carries the most information. A valid repair of a bow-tie preserves total area exactly, because the two lobes are simply separated. A repair that loses more than a fraction of a percent has thrown something away, and the threshold $\varepsilon$ is the knob that separates acceptable cleanup from silent deletion.

## Step-by-step implementation

### Step 1 — Repair, then normalise the type

`make_valid` may return a `GeometryCollection`; the pipeline almost certainly cannot accept one. Extract the parts matching the input's dimension and rebuild:

```python
from shapely import make_valid
from shapely.geometry import MultiPolygon, Polygon
from shapely.geometry.base import BaseGeometry


def repair_polygonal(geom: BaseGeometry) -> BaseGeometry:
    """make_valid, then keep only the polygonal parts of the result."""
    if geom.is_valid:
        return geom

    fixed = make_valid(geom)

    if fixed.geom_type == "GeometryCollection":
        parts = [g for g in fixed.geoms if g.geom_type in ("Polygon", "MultiPolygon")]
        if not parts:
            raise ValueError("repair produced no polygonal geometry")
        fixed = parts[0] if len(parts) == 1 else MultiPolygon(
            [p for g in parts for p in (g.geoms if g.geom_type == "MultiPolygon" else [g])]
        )
    if fixed.is_empty:
        raise ValueError("repair produced an empty geometry")
    return fixed
```

Raising rather than returning the empty result is the important decision. An empty geometry flowing onward is indistinguishable from a feature that legitimately has no extent, and by the time anyone notices, the row that produced it is unidentifiable.

### Step 2 — Assert the area survived

```python
AREA_TOLERANCE = 1e-9        # relative


def repair_with_area_check(geom: BaseGeometry, tol: float = AREA_TOLERANCE):
    before = geom.area
    fixed = repair_polygonal(geom)
    after = fixed.area

    if before > 0:
        drift = abs(after - before) / before
        if drift > tol:
            raise ValueError(
                f"repair changed area by {drift:.2%} "
                f"({before:.6f} -> {after:.6f})"
            )
    return fixed
```

`geom.area` on an invalid polygon is well defined in GEOS but not always meaningful — a bow-tie's computed area is the *difference* of its two lobes, not their sum, because the ring winds in opposite directions. That is why bow-tie repairs frequently trip this check with a large positive drift, and why the correct response is to widen the tolerance for known bow-ties rather than to remove the check. The [self-intersecting polygon guide](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/detecting-and-fixing-self-intersecting-polygons/) covers detecting that case specifically.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 258" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why a bow-tie polygon's computed area misleads. The two lobes of a bow-tie are traced in opposite winding directions, so the shoelace area of the ring gives their difference rather than their sum. A symmetric bow-tie therefore reports an area near zero while covering real extent, and the repaired MultiPolygon reports the true combined area, producing a very large apparent drift that is in fact a correct repair.">
  <rect class="svg-bg" x="0" y="0" width="800" height="258" fill="var(--bg)"/>
  <title>Why the area of a bow-tie polygon misleads a drift check</title>
  <desc>A bow-tie polygon is drawn as two triangular lobes meeting at a crossing point, with arrows showing that the ring traces one lobe clockwise and the other counter-clockwise. Because the shoelace formula sums signed contributions, the computed area of the ring is the difference between the two lobes rather than their sum, so a symmetric bow-tie reports an area close to zero despite covering real extent. The repaired result is shown as a MultiPolygon of two separate parts whose combined area is the true covered extent, which makes the apparent drift enormous even though the repair is correct.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11" font-weight="bold" fill="currentColor">invalid: one ring, two lobes, opposite winding</text>
    <g stroke-width="1.8" stroke="var(--accent-purple, currentColor)">
      <path d="M40 60 L 200 190 L 200 60 L 40 190 Z" fill="none"/>
    </g>
    <g stroke="currentColor" stroke-width="1.3">
      <path d="M74 86 L 92 100" fill="none"/><polygon points="86,96 96,103 90,93" fill="currentColor" stroke="none"/>
      <path d="M166 164 L 148 150" fill="none"/><polygon points="154,154 144,147 150,157" fill="currentColor" stroke="none"/>
    </g>
    <text x="120" y="82" text-anchor="middle" font-size="9.5" fill="currentColor">clockwise</text>
    <text x="120" y="176" text-anchor="middle" font-size="9.5" fill="currentColor">counter-clockwise</text>
    <text x="40" y="222" font-size="10.5" fill="currentColor">signed contributions cancel</text>
    <text x="40" y="242" font-size="10.5" fill="currentColor">reported area &#8776; 0</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="252" y1="125" x2="326" y2="125"/><polygon points="321,120 331,125 321,130" fill="currentColor" stroke="none"/>
    </g>
    <text x="289" y="114" text-anchor="middle" font-size="9.5" fill="currentColor">make_valid</text>
    <text x="352" y="20" font-size="11" font-weight="bold" fill="currentColor">valid: MultiPolygon, two parts, consistent winding</text>
    <g stroke-width="1.8" stroke="var(--brand, currentColor)">
      <path d="M366 60 L 526 60 L 446 125 Z" fill="none"/>
      <path d="M366 190 L 526 190 L 446 125 Z" fill="none"/>
    </g>
    <text x="366" y="222" font-size="10.5" fill="currentColor">reported area = true covered extent</text>
    <text x="366" y="242" font-size="10.5" fill="currentColor">apparent drift is enormous, repair is correct</text>
    <line x1="556" y1="36" x2="556" y2="248" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="576" y="66" font-size="10.5" fill="currentColor">Widen the tolerance for geometries</text>
    <text x="576" y="88" font-size="10.5" fill="currentColor">already identified as bow-ties.</text>
    <text x="576" y="122" font-size="10.5" fill="currentColor">Do not widen it globally &#8212; that</text>
    <text x="576" y="144" font-size="10.5" fill="currentColor">is what hides real area loss on</text>
    <text x="576" y="166" font-size="10.5" fill="currentColor">every other repair in the batch.</text>
    <text x="576" y="200" font-size="10.5" font-style="italic" fill="currentColor">Classify first, then choose the</text>
    <text x="576" y="222" font-size="10.5" font-style="italic" fill="currentColor">tolerance the class deserves.</text>
  </g>
</svg>

### Step 3 — Record what was repaired, per feature

A repair that runs silently over a whole layer is a data change with no record. Emit one row per repair so the change is reviewable:

```python
from dataclasses import dataclass


@dataclass(frozen=True)
class RepairRecord:
    feature_id: str
    reason: str          # from shapely.validation.explain_validity
    type_before: str
    type_after: str
    area_before: float
    area_after: float


def repair_layer(gdf, id_col="id"):
    from shapely.validation import explain_validity

    records, repaired = [], []
    for fid, geom in zip(gdf[id_col], gdf.geometry):
        if geom is None or geom.is_valid:
            repaired.append(geom)
            continue
        fixed = repair_with_area_check(geom)
        records.append(RepairRecord(
            feature_id=str(fid),
            reason=explain_validity(geom),
            type_before=geom.geom_type,
            type_after=fixed.geom_type,
            area_before=geom.area,
            area_after=fixed.area,
        ))
        repaired.append(fixed)

    gdf = gdf.copy()
    gdf["geometry"] = repaired
    return gdf, records
```

`explain_validity` gives the specific failure — `Self-intersection[529012 180334]` — with coordinates, which is what makes an individual repair investigable rather than merely counted.

### Step 4 — Gate on the repair rate, not on zero repairs

Requiring zero invalid geometries in real data is a gate that gets disabled within a month. Requiring the rate not to *increase* is a gate that survives:

```python
import pytest

MAX_REPAIR_RATE = 0.005          # 0.5% of features, agreed with the data owner


def test_repair_rate_within_budget(source_layer):
    gdf, records = repair_layer(source_layer)
    rate = len(records) / len(gdf)
    assert rate <= MAX_REPAIR_RATE, (
        f"{len(records)}/{len(gdf)} features required repair ({rate:.2%})"
    )


def test_no_repair_changed_geometry_type(source_layer):
    _, records = repair_layer(source_layer)
    changed = [r for r in records if r.type_before != r.type_after]
    assert not changed, f"{len(changed)} repairs changed type: {changed[:3]}"
```

The second test is the one that catches the failure this guide is about. A type change is always worth a human decision, and a pipeline that widens `Polygon` to `MultiPolygon` on its own will eventually hand a `MultiPolygon` to a writer or a join that cannot take one.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 42 800 192" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Where a repair belongs in a pipeline. Repairing at read time, immediately after loading the source, means every downstream stage sees valid geometry and the repair log references source feature identifiers a data owner can look up. Stages that can themselves create invalidity — reprojection, simplification and clipping — each need a validity assertion on their output so the blame is localised. Repairing at write time instead references identifiers the pipeline invented and cannot say which stage introduced the problem.">
  <rect class="svg-bg" x="0" y="42" width="800" height="192" fill="var(--bg)"/>
  <title>Repair once at the entry point, assert after every transforming stage</title>
  <desc>A pipeline is drawn from source to output. A repair pass sits immediately after the source is read, so every downstream stage sees valid geometry and the repair log references source feature identifiers that a data owner can look up directly. Three transforming stages follow — reprojection, simplification and clipping — each of which can itself create invalidity, and each carries a cheap validity assertion on its output so that a failure names the stage responsible. A note contrasts this with repairing at write time, which references identifiers the pipeline invented and cannot indicate which stage introduced the problem.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="60" width="118" height="52" rx="8" stroke-width="1.6"/>
    <text x="67" y="90" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">source read</text>
    <rect x="150" y="60" width="118" height="52" rx="8" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="209" y="84" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">repair</text>
    <text x="209" y="101" text-anchor="middle" font-size="8.5" fill="currentColor">log keyed by source id</text>
    <rect x="292" y="60" width="106" height="52" rx="8" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="345" y="90" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">reproject</text>
    <rect x="422" y="60" width="106" height="52" rx="8" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="475" y="90" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">simplify</text>
    <rect x="552" y="60" width="106" height="52" rx="8" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="605" y="90" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">clip</text>
    <rect x="682" y="60" width="110" height="52" rx="8" stroke-width="1.6"/>
    <text x="737" y="90" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">write</text>
    <g stroke="currentColor" stroke-width="1.3">
      <line x1="126" y1="86" x2="144" y2="86"/><polygon points="139,81 149,86 139,91" fill="currentColor" stroke="none"/>
      <line x1="268" y1="86" x2="286" y2="86"/><polygon points="281,81 291,86 281,91" fill="currentColor" stroke="none"/>
      <line x1="398" y1="86" x2="416" y2="86"/><polygon points="411,81 421,86 411,91" fill="currentColor" stroke="none"/>
      <line x1="528" y1="86" x2="546" y2="86"/><polygon points="541,81 551,86 541,91" fill="currentColor" stroke="none"/>
      <line x1="658" y1="86" x2="676" y2="86"/><polygon points="671,81 681,86 671,91" fill="currentColor" stroke="none"/>
      <line x1="345" y1="112" x2="345" y2="134"/><polygon points="340,129 345,139 350,129" fill="currentColor" stroke="none"/>
      <line x1="475" y1="112" x2="475" y2="134"/><polygon points="470,129 475,139 480,129" fill="currentColor" stroke="none"/>
      <line x1="605" y1="112" x2="605" y2="134"/><polygon points="600,129 605,139 610,129" fill="currentColor" stroke="none"/>
    </g>
    <text x="345" y="158" text-anchor="middle" font-size="9.5" fill="currentColor">assert is_valid</text>
    <text x="475" y="158" text-anchor="middle" font-size="9.5" fill="currentColor">assert is_valid</text>
    <text x="605" y="158" text-anchor="middle" font-size="9.5" fill="currentColor">assert is_valid</text>
    <line x1="8" y1="182" x2="792" y2="182" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="206" font-size="10.5" fill="currentColor">Each of the three stages can create invalidity, so each needs its own assertion &#8212; the assertion is what names the guilty stage.</text>
    <text x="8" y="228" font-size="10.5" font-style="italic" fill="currentColor">Repairing at the write step instead logs identifiers the pipeline invented and cannot say where the problem entered.</text>
  </g>
</svg>

## Failure modes and edge cases

**`buffer(0)` is not a substitute.** The older idiom repairs many polygons and silently deletes others — a bow-tie's smaller lobe disappears entirely, with no collection and no warning. `make_valid` at least tells you the structure changed. Prefer it, and if legacy code uses `buffer(0)`, the area check above is what exposes the difference.

**GEOS version changes the result.** `make_valid` gained a structure-preserving mode in GEOS 3.10 and its behaviour on collapsed rings has changed across releases. Repair output is therefore a function of your GEOS build, which is a strong reason to [pin GEOS, PROJ, and GDAL in the test image](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/) and to store repaired output as a fixture only alongside the version that produced it.

**Repair is not idempotent across a reprojection.** A geometry valid in EPSG:27700 can become invalid after transformation to EPSG:4326 because the coordinates move and near-degenerate rings collapse at the new precision. Repair after the final transformation, not before, or you will repair twice with different results.

**Interior rings that touch the shell at one point are valid.** They look wrong and some tools flag them; `is_valid` accepts them. A repair pass that "fixes" them is changing correct data.

**Null geometry is not invalid geometry.** `None` in a `GeoDataFrame` geometry column has `is_valid` undefined and will raise or return `False` depending on the version. Handle it explicitly, as `repair_layer` does, so a null row does not become a silently repaired empty polygon.

## Where the repair belongs in the pipeline

Repair placement decides whether the record of what changed is useful. Repairing at read time, immediately after loading the source, means every downstream stage sees valid geometry and the repair log lines up with source feature identifiers that a data owner can actually look up. Repairing at write time means the log references identifiers the pipeline invented, and the invalidity may have been introduced by an intermediate step rather than present in the source — which is a different problem with a different owner.

The exception is any stage that can itself create invalidity. Reprojection, simplification, and clipping all can, so a pipeline containing them needs a validity assertion after each rather than a single repair at the front. The assertion is cheap: `assert gdf.geometry.is_valid.all()` over a stage's output costs a fraction of the stage itself and localises the blame precisely. Repair once at the boundary where data enters, assert everywhere it is transformed, and reserve a second repair pass for the specific stage that a failing assertion identifies.

## Conclusion

`make_valid` is the right tool and its guarantee is narrower than it looks: valid output, not equivalent output. Wrap it so the result's type is normalised, its area is compared against the input within a tolerance you chose deliberately, empties raise instead of flowing onward, and every repair leaves a record. Then gate on the repair *rate* rather than on perfection, so the check keeps running once real data arrives.

## Related

- [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) — the parent strategy this fits into
- [Detecting and Fixing Self-Intersecting Polygons](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/detecting-and-fixing-self-intersecting-polygons/) — classifying the invalidity before repairing it
- [Validating Polygon Topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/) — the layer-level checks that run after repair
- [Validating Shared Boundaries Between Adjacent Polygons](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/validating-shared-boundaries-between-adjacent-polygons/) — what repair can quietly break between neighbours
- [Pinning GDAL/PROJ Versions in Docker Test Images](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/) — making repair output reproducible
