---
title: "Validating Polygon Topology with GeoPandas"
description: "Step-by-step guide to validating polygon topology with GeoPandas and Shapely 2.x — diagnose self-intersections and slivers, snap precision deterministically, repair with make_valid, and gate the result in CI with a runnable pytest assertion."
slug: validating-polygon-topology-with-geopandas
type: article
breadcrumb: "Validating Polygon Topology with GeoPandas"
datePublished: 2025-11-18
dateModified: 2026-06-25
math: true
---
# Validating polygon topology with GeoPandas

Validating polygon topology with GeoPandas is the problem of proving — deterministically and at scale — that every polygon in a `GeoDataFrame` is well-formed under the OGC Simple Features model before it reaches a spatial join, a tiling engine, or a rasteriser. The specific tools are GeoPandas 0.14+, the Shapely 2.x vectorised geometry API, and the GEOS engine underneath both; the predicate at the centre of it all is `GeoSeries.is_valid`, paired with `shapely.validation.explain_validity` for diagnostics and `shapely.make_valid` for repair. This page sits beneath [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/), the structural-integrity layer of the [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/) discipline, and walks through the exact code an engineer runs to turn a noisy `is_valid` boolean into a versioned, auditable QA gate.

A boolean alone is not a test. A production check has to say *which* feature failed, *why* GEOS rejected it, whether the failure survives precision snapping, and whether it can be repaired without distorting the geometry beyond an agreed tolerance. The rest of this page builds that check from the predicate up.

## Why polygon topology degrades in the first place

Polygon invalidity is almost never authored directly; it is manufactured by transformations that the engineer did not realise were lossy. Understanding the mechanism is what lets you choose the right tolerance instead of guessing.

- **Floating-point overlay residue.** `union`, `intersection`, and `difference` are computed in IEEE-754 doubles. When two near-collinear edges are clipped, the intersection point lands a few ULPs off the true line, producing a **sliver** — a polygon with non-zero but sub-millimetre area. GEOS still considers many slivers valid, but they break R-tree indexing and inflate vertex counts.
- **Self-intersection and bowties.** Aggressive generalisation (Douglas–Peucker) or hand digitisation can drag one edge across another, so the exterior ring crosses itself. GEOS reports this as `Self-intersection` and the geometry fails `is_valid`.
- **Ring degeneracy on reprojection.** A linear ring needs at least four coordinates (the first repeated as the last). Reprojecting dense WGS84 vertices into a coarse projected grid can collapse coincident points, dropping a ring below four vertices or leaving it unclosed.
- **Interior rings escaping the shell.** After an overlay, a hole can poke outside its exterior ring or two holes can overlap. GEOS flags `Holes are nested` or `Interior is disconnected`.
- **Precision collapse during CRS transformation.** Converting high-precision EPSG:4326 degrees to a metre-based CRS without an explicit grid introduces noise at the last representable digit, which is enough to flip `is_valid` non-deterministically between GEOS builds.

The remedy that ties these together is precision snapping: by quantising every coordinate to a fixed grid *before* validation, you collapse numerical noise into exact equality and make the check reproducible across machines.

## Parameter and signature reference

The three Shapely 2.x callables below are the whole toolkit. Note that all of them are vectorised — apply them to a `GeoSeries` directly rather than looping in Python.

| Callable (Shapely 2.x) | Signature | Returns | Role in the gate |
|------------------------|-----------|---------|------------------|
| `GeoSeries.is_valid` | `is_valid` (property) | `Series[bool]` | The pass/fail predicate |
| `shapely.validation.explain_validity` | `explain_validity(geom)` | `str` | Human-readable failure reason |
| `shapely.set_precision` | `set_precision(geom, grid_size, mode='valid_output')` | geometry | Deterministic coordinate snap |
| `shapely.make_valid` | `make_valid(geom, method='linework')` | geometry | Structural repair |
| `GeoSeries.is_simple` | `is_simple` (property) | `Series[bool]` | Detect self-intersection separately |

The `grid_size` you pass to `set_precision` must be expressed in the units of the active CRS, so derive it the same way you would when [setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/). A practical sliver-area floor is the square of the linear grid size:

$$A_{\min} = g^2, \qquad \text{keep feature} \iff \operatorname{area}(p) \ge A_{\min}$$

where $g$ is the `grid_size`. To confirm a repair did not move the boundary too far, bound the one-sided Hausdorff distance between the original ring $P$ and the repaired ring $P'$:

$$d_H(P, P') = \max_{a \in P}\ \min_{b \in P'} \lVert a - b \rVert \ \le\ \varepsilon$$

with $\varepsilon$ set to one grid cell. A repair that exceeds $\varepsilon$ should be quarantined, not silently accepted.

### What snapping actually does to a coordinate

`set_precision` is the least intuitive step in the gate, and skipping it is the most common reason a validity check passes locally and fails in CI. The operation is arithmetic rather than geometric: every ordinate is divided by the grid size, rounded to the nearest integer, and multiplied back. Two vertices that differed only in the last few binary digits land on the same grid node and become genuinely identical — which is what makes the subsequent `is_valid` result reproducible across GEOS builds instead of merely likely.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 246" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How precision snapping collapses floating-point noise into exact equality. Before snapping, two vertices that should coincide sit a fraction of a grid cell apart, so the ring is not closed and GEOS may or may not report it as valid depending on the build. Snapping divides each ordinate by the grid size, rounds to the nearest integer and multiplies back, moving both vertices onto the same grid node. After snapping the vertices are bitwise identical, the ring closes, and the validity result is the same on every engine.">
  <rect class="svg-bg" x="0" y="0" width="820" height="246" fill="var(--bg)"/>
  <title>Precision snapping turns near-equality into exact equality</title>
  <desc>Two panels separated by the arithmetic that connects them. The before panel shows a magnified grid cell containing two vertices a fraction of a cell apart, with a caption noting the ring does not close and that GEOS validity is build-dependent. Between the panels the operation is written out: the ordinate is divided by the grid size, rounded to the nearest integer, then multiplied by the grid size again. The after panel shows both vertices coincident on a single grid node, with a caption noting the coordinates are now bitwise identical, the ring closes, and validity is reproducible on every engine.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Before — two vertices that should coincide</text>
    <g stroke-width="1" stroke-dasharray="3 3">
      <line x1="30" y1="44" x2="230" y2="44"/><line x1="30" y1="94" x2="230" y2="94"/><line x1="30" y1="144" x2="230" y2="144"/>
      <line x1="30" y1="44" x2="30" y2="144"/><line x1="130" y1="44" x2="130" y2="144"/><line x1="230" y1="44" x2="230" y2="144"/>
    </g>
    <circle cx="126" cy="90" r="4" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <circle cx="135" cy="97" r="4" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="30" y="172" font-size="10" fill="currentColor">separated by ~1e-9 of a grid cell</text>
    <text x="30" y="190" font-size="10" fill="currentColor">ring does not close</text>
    <text x="30" y="208" font-size="10" font-weight="bold" fill="currentColor">is_valid differs by GEOS build</text>
    <rect x="272" y="66" width="248" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="396" y="90" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">round(ordinate / g) &#215; g</text>
    <text x="396" y="110" text-anchor="middle" font-size="9.5" fill="currentColor">g = grid_size, in CRS units</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="240" y1="94" x2="266" y2="94"/><polygon points="261,89 271,94 261,99" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="522" y1="94" x2="548" y2="94"/><polygon points="543,89 553,94 543,99" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="562" y="20" font-size="11.5" font-weight="bold" fill="currentColor">After — one grid node, exactly</text>
    <g stroke-width="1" stroke-dasharray="3 3">
      <line x1="584" y1="44" x2="784" y2="44"/><line x1="584" y1="94" x2="784" y2="94"/><line x1="584" y1="144" x2="784" y2="144"/>
      <line x1="584" y1="44" x2="584" y2="144"/><line x1="684" y1="44" x2="684" y2="144"/><line x1="784" y1="44" x2="784" y2="144"/>
    </g>
    <circle cx="684" cy="94" r="5.5" stroke-width="2" stroke="var(--brand, currentColor)"/>
    <text x="584" y="172" font-size="10" fill="currentColor">coordinates now bitwise identical</text>
    <text x="584" y="190" font-size="10" fill="currentColor">ring closes</text>
    <text x="584" y="208" font-size="10" font-weight="bold" fill="currentColor">is_valid reproducible everywhere</text>
    <line x1="8" y1="226" x2="812" y2="226" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="242" font-size="10.5" fill="currentColor">The grid size is a contract with your data, not a cleanup knob: choose it below the smallest real feature dimension and above the noise the pipeline generates.</text>
  </g>
</svg>

## Step-by-step implementation

### Step 1 — Snap precision deterministically

Quantise coordinates to a grid before anything else. This is the single most effective step for reproducibility, because it removes the floating-point noise that makes `is_valid` machine-dependent.

```python
import geopandas as gpd
from shapely import set_precision

# GeoPandas 0.14+, Shapely 2.x, GEOS 3.11+
def snap_grid(gdf: gpd.GeoDataFrame, grid_size: float = 0.001) -> gpd.GeoDataFrame:
    gdf = gdf.copy()
    # grid_size is in CRS units; 0.001 == 1 mm in a metre-based projected CRS
    gdf["geometry"] = set_precision(gdf.geometry.values, grid_size=grid_size)
    return gdf
```

### Step 2 — Assess validity and capture the reason

Run the vectorised predicate, then attach the diagnostic string so a failure is self-explaining in CI logs.

```python
from shapely.validation import explain_validity

def assess(gdf: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    gdf = gdf.copy()
    gdf["is_valid"] = gdf.geometry.is_valid
    # explain_validity returns "Valid Geometry" or e.g. "Self-intersection[12.0 4.5]"
    gdf["validity_reason"] = gdf.geometry.apply(explain_validity)
    return gdf
```

### Step 3 — Isolate, repair, and bound the drift

Separate the invalid rows, repair them with `make_valid`, and measure how far the repair moved the boundary so you can accept or quarantine each one.

```python
from shapely import make_valid, hausdorff_distance

def repair(gdf: gpd.GeoDataFrame, eps: float = 0.001) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame]:
    invalid = gdf[~gdf["is_valid"]].copy()
    if invalid.empty:
        return gdf, invalid

    original = invalid.geometry.copy()
    invalid["geometry"] = make_valid(invalid.geometry.values, method="linework")
    invalid["repair_valid"] = invalid.geometry.is_valid
    # one-sided Hausdorff drift in CRS units; reject repairs that move the boundary > eps
    invalid["drift"] = hausdorff_distance(original.values, invalid.geometry.values)
    invalid["accepted"] = invalid["repair_valid"] & (invalid["drift"] <= eps)
    return gdf, invalid
```

### Step 4 — Route results and emit a structured audit trail

Valid features and accepted repairs proceed; anything else is quarantined with enough context for a human to trace it upstream.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 564" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Routing flowchart for the polygon topology gate. A staged GeoDataFrame is snapped to a precision grid with set_precision, then tested with is_valid. Valid features go straight to the curated partition. Invalid features are repaired with make_valid and the Hausdorff drift is measured; if the drift is within epsilon the repaired feature joins the curated partition, otherwise it is sent to the quarantine partition and raised for engineering review and an upstream fix.">
  <rect class="svg-bg" x="0" y="0" width="680" height="564" fill="var(--bg)"/>
  <title>How each polygon is routed from precision snapping through validity and drift checks into a curated or quarantine partition</title>
  <desc>A staged GeoDataFrame is snapped with set_precision, then checked by is_valid. Valid geometries flow to the curated partition. Invalid geometries are repaired with make_valid and their Hausdorff drift is compared against epsilon: within tolerance they also join the curated partition, while over-tolerance repairs are routed to the quarantine partition for engineering review and an upstream fix.</desc>
  <g font-family="sans-serif">
    <!-- Connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="200" y1="56" x2="200" y2="80"/>
      <line x1="200" y1="124" x2="200" y2="144"/>
      <line x1="200" y1="220" x2="200" y2="252"/>
      <line x1="200" y1="300" x2="200" y2="334"/>
      <line x1="200" y1="410" x2="200" y2="444"/>
      <line x1="200" y1="492" x2="200" y2="506"/>
      <polyline points="295,182 525,182 525,255"/>
      <polyline points="295,372 525,372 525,303"/>
    </g>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="195,80 205,80 200,89"/>
      <polygon points="195,144 205,144 200,153"/>
      <polygon points="195,252 205,252 200,261"/>
      <polygon points="195,334 205,334 200,343"/>
      <polygon points="195,444 205,444 200,453"/>
      <polygon points="195,506 205,506 200,515"/>
      <polygon points="520,246 530,246 525,255"/>
      <polygon points="520,312 530,312 525,303"/>
    </g>
    <!-- Edge labels -->
    <g font-size="10" fill="currentColor" stroke="none">
      <text x="305" y="176" text-anchor="start" font-weight="bold">yes</text>
      <text x="190" y="240" text-anchor="end" font-weight="bold">no</text>
      <text x="305" y="366" text-anchor="start" font-weight="bold">yes</text>
      <text x="190" y="430" text-anchor="end" font-weight="bold">no</text>
    </g>
    <!-- Nodes -->
    <g>
      <rect x="90" y="12" width="220" height="44" rx="8" stroke-width="1.5"/>
      <text x="200" y="39" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Staged GeoDataFrame</text>
      <rect x="90" y="80" width="220" height="44" rx="8" stroke-width="1.5"/>
      <text x="200" y="107" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">set_precision · grid snap</text>
      <polygon points="200,144 295,182 200,220 105,182" stroke-width="1.5"/>
      <text x="200" y="187" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">is_valid?</text>
      <rect x="90" y="252" width="220" height="48" rx="8" stroke-width="1.5"/>
      <text x="200" y="273" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">make_valid</text>
      <text x="200" y="290" text-anchor="middle" font-size="10" fill="currentColor">+ Hausdorff drift</text>
      <polygon points="200,334 295,372 200,410 105,372" stroke-width="1.5"/>
      <text x="200" y="377" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">drift ≤ eps?</text>
      <rect x="90" y="444" width="220" height="48" rx="8" stroke-width="1.5"/>
      <text x="200" y="465" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">quarantine</text>
      <text x="200" y="482" text-anchor="middle" font-size="10" fill="currentColor">partition</text>
      <rect x="90" y="506" width="220" height="46" rx="8" stroke-width="1.5"/>
      <text x="200" y="526" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Engineering review</text>
      <text x="200" y="543" text-anchor="middle" font-size="10" fill="currentColor">upstream fix</text>
      <rect x="420" y="255" width="210" height="48" rx="8" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
      <text x="525" y="276" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">curated</text>
      <text x="525" y="293" text-anchor="middle" font-size="10" fill="currentColor">partition</text>
    </g>
  </g>
</svg>

```python
import json, logging
logging.basicConfig(level=logging.INFO, format="%(levelname)s | %(message)s")

def report(invalid: gpd.GeoDataFrame) -> None:
    accepted = int(invalid["accepted"].sum()) if not invalid.empty else 0
    logging.info(json.dumps({
        "check": "polygon_topology",
        "invalid": int(len(invalid)),
        "repaired_accepted": accepted,
        "quarantined": int(len(invalid)) - accepted,
    }))
```

## Verify the fix

A topology gate is only trustworthy if it is itself tested. The pytest below pins the contract: after snapping and repair, every accepted geometry is valid and within tolerance, and a known bowtie is actually caught.

```python
import geopandas as gpd
from shapely import Polygon

def test_bowtie_is_caught_and_repaired():
    bowtie = Polygon([(0, 0), (1, 1), (1, 0), (0, 1), (0, 0)])  # self-intersecting
    gdf = gpd.GeoDataFrame(geometry=[bowtie], crs="EPSG:3857")

    gdf = assess(snap_grid(gdf, grid_size=0.001))
    assert not gdf["is_valid"].iloc[0]            # the gate sees the failure

    _, invalid = repair(gdf, eps=0.001)
    assert invalid["repair_valid"].all()          # make_valid produced valid output
    assert invalid["geometry"].is_valid.all()     # GEOS agrees independently
```

Run it as a pre-merge gate with `pytest -q test_topology.py`; a non-zero exit blocks the merge. For ad-hoc triage, the same predicate is one line of CLI: `python -c "import geopandas as g; d=g.read_file('in.gpkg'); print((~d.is_valid).sum(), 'invalid')"`.

### Where each result should end up

A gate that only returns a boolean forces every failure into the same bucket, which is why teams end up re-running locally to find out what happened. The four outcomes of this pipeline want four different destinations, and wiring them explicitly is what makes the check operable rather than merely correct.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The four outcomes of the polygon topology gate and where each one is routed. Valid after snapping goes straight to the curated partition with only a counter emitted. Repaired within the drift budget also joins the curated partition but additionally records the measured drift as a metric so a trend can be watched. Repaired beyond the budget is written to a quarantine GeoPackage with the feature identifier, so an engineer can open it in a desktop GIS. Unrepairable geometry fails the build and pages the pipeline owner. Each destination is annotated with the artefact it produces.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Four gate outcomes, four destinations</title>
  <desc>Four rows pairing an outcome with its destination and artefact. Valid after snapping is routed to the curated partition and emits only a pass counter. Repaired within the drift budget is routed to the curated partition and additionally records the measured Hausdorff drift as a metric so the trend is visible over time. Repaired beyond the budget is routed to a quarantine GeoPackage carrying the feature identifier and the reason string, so it can be opened directly in a desktop GIS. Unrepairable geometry fails the build and notifies the pipeline owner, because no automated action remains.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">OUTCOME</text>
    <text x="300" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">DESTINATION</text>
    <text x="546" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">ARTEFACT IT LEAVES</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="264" height="40" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="61" font-size="11.5" font-weight="bold" fill="currentColor">Valid after snapping</text>
    <text x="300" y="61" font-size="11" fill="currentColor">curated partition</text>
    <text x="546" y="61" font-size="10" fill="currentColor">pass counter only</text>
    <rect x="8" y="88" width="264" height="40" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="113" font-size="11.5" font-weight="bold" fill="currentColor">Repaired, drift &#8804; &#949;</text>
    <text x="300" y="113" font-size="11" fill="currentColor">curated partition</text>
    <text x="546" y="113" font-size="10" fill="currentColor">drift metric — watch the trend</text>
    <rect x="8" y="140" width="264" height="40" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="165" font-size="11.5" font-weight="bold" fill="currentColor">Repaired, drift &gt; &#949;</text>
    <text x="300" y="165" font-size="11" fill="currentColor">quarantine GeoPackage</text>
    <text x="546" y="165" font-size="10" fill="currentColor">feature id + reason, openable in a GIS</text>
    <rect x="8" y="192" width="264" height="40" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="217" font-size="11.5" font-weight="bold" fill="currentColor">Unrepairable</text>
    <text x="300" y="217" font-size="11" fill="currentColor">build fails</text>
    <text x="546" y="217" font-size="10" fill="currentColor">notify the pipeline owner</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="280" y1="56" x2="294" y2="56"/><polygon points="289,51 299,56 289,61" fill="currentColor" stroke="none"/>
      <line x1="280" y1="108" x2="294" y2="108"/><polygon points="289,103 299,108 289,113" fill="currentColor" stroke="none"/>
      <line x1="280" y1="160" x2="294" y2="160"/><polygon points="289,155 299,160 289,165" fill="currentColor" stroke="none"/>
      <line x1="280" y1="212" x2="294" y2="212"/><polygon points="289,207 299,212 289,217" fill="currentColor" stroke="none"/>
    </g>
  </g>
</svg>

The second row is the one worth instrumenting properly. Repairs within budget are individually harmless and collectively diagnostic: a stable rate is normal floating-point residue, while a step change means something upstream started producing worse geometry. Tracking the count and the drift distribution as metrics turns that into an early warning weeks before any single feature exceeds the budget and turns the build red.

## Failure modes and edge cases

1. **Empty and null geometries.** `set_precision` on an empty `POLYGON EMPTY` returns empty, and `is_valid` reports `True` for it — a vacuous pass. Filter `gdf.geometry.is_empty` and `gdf.geometry.isna()` explicitly before the gate, or empties slip into curated data and break downstream predicates.
2. **Anti-meridian wrap.** A polygon spanning ±180° longitude in EPSG:4326 is geometrically valid but renders as a planet-wide horizontal smear after any planar overlay. `is_valid` will not catch it; add a width check (`bounds` spanning > 180°) or split on the dateline before validation.
3. **`make_valid` changes geometry type.** Repairing a self-intersecting `Polygon` frequently yields a `MultiPolygon` or even a `GeometryCollection` mixing lines and polygons. Assert the output type (`geom_type`) and, if your schema requires polygons, extract polygonal parts with `shapely.get_parts` and drop stray linework.
4. **Grid too coarse.** If `grid_size` exceeds the smallest real feature dimension, `set_precision` collapses legitimate narrow polygons to invalid or empty geometries — a false failure. Tie $g$ to the data's true minimum feature size, never to a round number.
5. **GEOS version skew.** `is_valid` results can differ between GEOS 3.10 and 3.11 on borderline boundary-touching cases. Pin the GEOS/Shapely build in the CI container so the gate is reproducible; an unpinned runner turns a deterministic check into a flaky one.

By snapping precision first, capturing `explain_validity`, bounding repair drift with Hausdorff distance, and pinning GEOS in CI, polygon topology validation becomes a deterministic, auditable gate rather than an opaque boolean — exactly the structural-integrity contract that the broader catalogue of [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) is built on.

## Related

- [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) — the parent reference for validity, ring, sliver, and precision checks.
- [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) — adjacency, containment, and exclusion rules that run after per-feature validity passes.
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/) — pairing geometry validity with CRS, dtype, and feature-id integrity.
- [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) — confirming a valid polygon survives serialisation to GeoJSON and GeoPackage.
- [Setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) — deriving the `grid_size` and `eps` values used above from the CRS unit.
