---
title: "Topology Rule Enforcement"
description: "A practitioner reference for topology rule enforcement in spatial pipelines — adjacency, connectivity, containment and exclusion predicates with DE-9IM semantics, version-correct Shapely 2.x and PostGIS counterparts, tolerance config, memory-safe execution, CI wiring and failure modes."
slug: topology-rule-enforcement
type: guide
breadcrumb: "Topology Rule Enforcement"
datePublished: 2025-11-18
dateModified: 2026-06-25
mermaid: false
math: true
---
# Topology Rule Enforcement

A topology rule is a deterministic check that interrogates a *relationship between two or more features* — whether parcels overlap, whether utility lines terminate at a node, whether a building falls inside its declared zone — and returns a pass/fail verdict under an explicit tolerance and snapping model. It matters because relationship defects are invisible to single-feature checks: every geometry in a layer can be individually valid yet collectively wrong, with slivers between adjacent polygons, dangling network ends a few micrometres short of their junctions, or holes that should have been filled by a neighbour. This page sits directly beneath [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/), the implementation layer of the [core geospatial QA architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/), and catalogues the relationship-level rules that run *after* geometry is structurally clean but *before* attribute and service checks. It is written for GIS QA engineers, data engineers, and platform teams who need topology checks that behave identically on a laptop and a memory-constrained CI runner.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 264" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Taxonomy of topology rules. A single root, the topology rule, branches into four relational categories. Adjacency and coverage asks whether features tile space, with predicates no-overlap, gap-free coverage and shared boundary. Connectivity asks whether the network is wired, with predicates endpoint snap, node incidence and no dangles. Containment asks whether a feature is inside its parent, with predicates within, contains and point-on-surface. Exclusion asks whether layers are kept apart, with predicates disjoint and must-not-intersect.">
  <rect class="svg-bg" x="0" y="0" width="1000" height="264" fill="var(--bg)"/>
  <title>The four categories of topology rule and their predicates</title>
  <desc>A top-down tree. The root node, a topology rule, fans into four category nodes — adjacency and coverage, connectivity, containment, and exclusion — each annotated with the relational question it answers. Below each category sits a leaf node listing the named spatial predicates that evaluate that category of rule.</desc>
  <g font-family="sans-serif">
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <line x1="500" y1="52" x2="125" y2="86"/>
      <line x1="500" y1="52" x2="375" y2="86"/>
      <line x1="500" y1="52" x2="625" y2="86"/>
      <line x1="500" y1="52" x2="875" y2="86"/>
      <line x1="125" y1="136" x2="125" y2="164"/>
      <line x1="375" y1="136" x2="375" y2="164"/>
      <line x1="625" y1="136" x2="625" y2="164"/>
      <line x1="875" y1="136" x2="875" y2="164"/>
    </g>
    <!-- Root -->
    <rect x="400" y="12" width="200" height="40" rx="8" stroke-width="1.6"/>
    <text x="500" y="37" text-anchor="middle" font-size="14" font-weight="bold" fill="currentColor">Topology rule</text>
    <!-- Categories -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <rect x="10" y="86" width="230" height="50" rx="8"/>
      <rect x="260" y="86" width="230" height="50" rx="8"/>
      <rect x="510" y="86" width="230" height="50" rx="8"/>
      <rect x="760" y="86" width="230" height="50" rx="8"/>
    </g>
    <g text-anchor="middle" fill="currentColor">
      <text x="125" y="108" font-size="13" font-weight="bold">Adjacency &amp; coverage</text>
      <text x="125" y="125" font-size="10" font-style="italic">do features tile space?</text>
      <text x="375" y="108" font-size="13" font-weight="bold">Connectivity</text>
      <text x="375" y="125" font-size="10" font-style="italic">is the network wired?</text>
      <text x="625" y="108" font-size="13" font-weight="bold">Containment</text>
      <text x="625" y="125" font-size="10" font-style="italic">is it inside its parent?</text>
      <text x="875" y="108" font-size="13" font-weight="bold">Exclusion</text>
      <text x="875" y="125" font-size="10" font-style="italic">are layers kept apart?</text>
    </g>
    <!-- Leaves -->
    <g stroke-width="1.2">
      <rect x="10" y="164" width="230" height="86" rx="6"/>
      <rect x="260" y="164" width="230" height="86" rx="6"/>
      <rect x="510" y="164" width="230" height="86" rx="6"/>
      <rect x="760" y="164" width="230" height="86" rx="6"/>
    </g>
    <g text-anchor="middle" fill="currentColor" font-size="11.5">
      <text x="125" y="192">no-overlap</text>
      <text x="125" y="211">gap-free coverage</text>
      <text x="125" y="230">shared boundary</text>
      <text x="375" y="192">endpoint snap</text>
      <text x="375" y="211">node incidence</text>
      <text x="375" y="230">no dangles</text>
      <text x="625" y="192">within · contains</text>
      <text x="625" y="211">point-on-surface</text>
      <text x="625" y="230">covered-by</text>
      <text x="875" y="201">disjoint</text>
      <text x="875" y="220">must-not-intersect</text>
    </g>
  </g>
</svg>

Each branch answers a different relational question. Adjacency and coverage rules ask *do these features tile space correctly* — no two parcels overlapping, no gap between them. Connectivity rules ask *is this network wired* — every line endpoint coincident with a node within tolerance, no dangling stubs. Containment rules ask *is this feature where its parent says it is* — a point inside its polygon, a polygon inside its administrative boundary. Exclusion rules ask *are these features kept apart* — a building disjoint from a flood mask. A mature suite layers all four and, exactly as the [GIS test pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) prescribes, runs the cheapest index-prefilterable predicates before the expensive boundary-touching ones.

## Rule Taxonomy and Tolerance Reference

The table below maps each topology rule to the spatial predicate that evaluates it, the tolerance strategy it requires, a typical threshold range, and the CRS unit that threshold is expressed in. A threshold is meaningless without its unit: a snap of `1e-6` is sub-micrometre in a projected CRS measured in metres but roughly 0.1 m in EPSG:4326 degrees at the equator. Read this table together with the rule for [setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/), which derives the numbers below from the CRS unit and the operation that produced the relationship.

| Topology rule | Predicate / DE-9IM intent | Tolerance strategy | Typical threshold | Applicable CRS units |
|---------------|---------------------------|--------------------|-------------------|----------------------|
| Must-not-overlap | `overlaps` is `False` | shared-boundary snap | exact after snap | projected |
| Gap-free coverage | union area == extent area | area delta | `1e-4`–`1e-2` m² | projected |
| Must-be-covered-by | `covered_by` is `True` | boundary tolerance | `0`–`0.05` m | projected |
| Endpoint connectivity | `touches` at node | endpoint snap | `0.001`–`0.05` m | projected |
| No dangles | unmatched endpoint count == 0 | snap radius | `≤ snap tolerance` | projected |
| Must-be-within | `within` / `contains` | exact, no tolerance | boolean | any |
| Point-on-surface | `intersects(parent)` | exact | boolean | any |
| Must-be-disjoint | `disjoint` is `True` | buffer guard | `≥ 0` m setback | projected |

Two columns deserve emphasis. First, almost every metric threshold is **projected-only**: signed area, snap radius, and setback distances are linear or areal quantities that only make sense in a CRS whose units are metres. Evaluate them in a geographic CRS and a `0.01` m snap silently becomes a `0.01°` ≈ 1.1 km snap. Second, the *boolean* rules (`within`, `intersects`) carry no tolerance at all — adding an epsilon there masks an ETL defect rather than absorbing float noise.

## DE-9IM: the Model Behind Every Predicate

Every predicate in the table is shorthand for a constraint on the **Dimensionally Extended 9-Intersection Model** (DE-9IM) matrix — the 3×3 matrix recording the dimension of the intersection between the interior, boundary, and exterior of two geometries. Knowing the matrix is what lets you distinguish a true overlap from a features-merely-touching case at a shared edge. The intersection matrix is

$$
M(a,b) = \begin{bmatrix} \dim(I_a \cap I_b) & \dim(I_a \cap B_b) & \dim(I_a \cap E_b) \\ \dim(B_a \cap I_b) & \dim(B_a \cap B_b) & \dim(B_a \cap E_b) \\ \dim(E_a \cap I_b) & \dim(E_a \cap I_b) & \dim(E_a \cap E_b) \end{bmatrix}
$$

where each cell is `-1` (empty, `F`), `0`, `1`, or `2`. Named predicates are pattern matches over this matrix, so a precise rule can target a pattern Shapely's helpers do not expose directly:

```python
from shapely import relate, relate_pattern

# Two parcels share only an edge — valid adjacency, NOT an overlap.
relate(parcel_a, parcel_b)            # e.g. 'FF2F11212'
relate_pattern(parcel_a, parcel_b, "F***1****")  # interiors disjoint, boundaries meet on a line
```

The `F***1****` mask above is exactly the "shares a boundary line but interiors do not intersect" rule that a must-not-overlap coverage layer needs — a constraint `overlaps()` alone cannot express, because two polygons sharing only an edge are *not* "overlapping" yet must still be distinguished from disjoint neighbours.

## Adjacency and Gap-Free Coverage

A coverage layer (parcels, census blocks, land-use polygons) must tile its extent with no overlaps and no gaps. The overlap half is a pairwise predicate; the gap half is an areal identity — the union of the parts must reconstruct the whole within an area delta $\varepsilon_A$:

```python
from shapely import overlaps, union_all

assert not any(overlaps(a, b) for a, b in candidate_pairs)   # no double coverage
gap = extent.area - union_all(parts).area                    # residual uncovered area
assert abs(gap) <= 1e-3                                       # m² floor, projected CRS
```

The area floor exists because `union_all` accumulates floating-point error proportional to vertex count; a non-zero $\varepsilon_A$ absorbs that noise without hiding a real hole. Compute it in a projected CRS, never in degrees.

## Connectivity and Dangle Detection

A network is connected when every line endpoint coincides with a node — another endpoint or a permitted junction — inside a snap tolerance $\tau$. Two endpoints are the "same" node when $\lVert p_i - p_j \rVert \le \tau$. Endpoints with no match within $\tau$ are **dangles**, the classic source of routing failures:

```python
from shapely import touches, snap

snapped = snap(line_a, line_b, tolerance=0.01)   # metres, projected CRS
assert touches(snapped, line_b)                  # endpoints now coincide at a node
```

Choosing $\tau$ is a trade-off: too small and legitimate junctions read as dangles; too large and two distinct nodes collapse into one, silently rewiring the graph. Derive $\tau$ from the capture tolerance of the source survey, not from a round number.

## Containment and Exclusion

Containment asserts a feature lies inside a parent (`within` / `covered_by`); exclusion asserts two layers stay apart (`disjoint`, optionally with a buffered setback). These are largely boolean and tolerance-free, but `covered_by` is the correct choice over `within` whenever a child may legitimately touch its parent's boundary — `within` is `False` for a feature flush against the edge, which produces false failures on coastlines and parcel fits.

```python
from shapely import covered_by, disjoint

assert covered_by(building, zone)            # building inside its zone (boundary-inclusive)
assert disjoint(building, flood_mask.buffer(0))  # buffer(0) cleans the mask first
```

Pre-cleaning matters: these predicates assume valid inputs, which is why topology checks run *after* the [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) have already repaired ring orientation, removed self-intersections, and snapped precision — a self-intersecting parent geometry makes `covered_by` undefined.

## Production-Grade Python Implementation

Production topology validation must operate on a **declarative rule schema** rather than imperative spatial queries scattered through test code. Hardcoded predicates drift across coordinate reference systems and rot under maintenance. Drive a rule engine from config, resolving tolerance to the native linear unit of the target CRS before any predicate runs:

```yaml
# topology_rules.yaml
topology_rules:
  - id: rule_parcel_no_overlap
    description: "Parcel boundaries must not overlap"
    predicate: must_not_overlap
    tolerance_m: 0.01          # metres in the working projected CRS
    snap_mode: shared_boundary
    severity: critical
    action: fail_pipeline
  - id: rule_network_connectivity
    description: "Utility lines must terminate at network nodes"
    predicate: endpoint_touches
    tolerance_m: 0.005
    snap_mode: endpoint_only
    severity: warning
    action: quarantine
```

```python
# test_topology_rules.py — pytest 7+, Shapely 2.x, GeoPandas 0.14+
import yaml
import geopandas as gpd
from shapely import STRtree, overlaps, snap, touches

PREDICATES = {
    "must_not_overlap": lambda a, b, tol: not overlaps(snap(a, b, tol), b),
    "endpoint_touches": lambda a, b, tol: touches(snap(a, b, tol), b),
}

def load_rules(path="topology_rules.yaml"):
    return yaml.safe_load(open(path))["topology_rules"]

def to_metric_tolerance(gdf, tol_m):
    # Reject ambiguous degree-based tolerances up front.
    if gdf.crs is None or gdf.crs.is_geographic:
        raise ValueError("topology tolerances require a projected CRS (metres)")
    return tol_m  # already in the layer's linear unit

def test_topology(rule, gdf: gpd.GeoDataFrame):
    tol = to_metric_tolerance(gdf, rule["tolerance_m"])
    check = PREDICATES[rule["predicate"]]
    tree = STRtree(gdf.geometry.values)          # R-tree prefilter, Shapely 2.x
    violations = []
    for i, geom in enumerate(gdf.geometry.values):
        for j in tree.query(geom):               # only bbox-overlapping candidates
            if j <= i:
                continue                          # deterministic, deduplicated pairs
            if not check(geom, gdf.geometry.values[j], tol):
                violations.append((rule["id"], i, j))
    assert not violations, f"{rule['id']}: {len(violations)} violations e.g. {violations[:3]}"
```

Three details make this deterministic rather than flaky. The `STRtree` index turns an $O(n^2)$ pairwise scan into a candidate prefilter, so only bounding-box-overlapping features reach the expensive predicate. The `j <= i` guard yields each unordered pair exactly once and in a stable order, guaranteeing identical output across parallel runners. And `to_metric_tolerance` hard-rejects a geographic CRS instead of silently evaluating a metre threshold in degrees.

## PostGIS Database-Side Counterparts

For data already in PostGIS, push the same rules server-side so the index and the predicate live next to the data. The `&&` bounding-box operator engages the GiST index before the exact predicate runs, mirroring the `STRtree` prefilter above:

```sql
-- Must-not-overlap: any pair of parcels whose interiors intersect
SELECT a.id, b.id
FROM parcels a
JOIN parcels b
  ON a.id < b.id              -- deterministic, deduplicated pairs
 AND a.geom && b.geom         -- GiST bbox prefilter
WHERE ST_Overlaps(a.geom, b.geom);

-- Dangle nodes: line endpoints not snapped to any other endpoint within 0.01 m
SELECT l.id
FROM lines l
WHERE NOT EXISTS (
  SELECT 1 FROM lines o
  WHERE o.id <> l.id
    AND ST_DWithin(ST_EndPoint(l.geom), o.geom, 0.01)  -- metres in a projected SRID
);
```

`ST_ReducePrecision` (PostGIS 3.1+) is the server-side equivalent of Shapely's `set_precision`; pin the PostGIS GEOS build to match your Shapely wheel so the two engines snap identically, or the same dataset will pass in the database and fail in Python.

## Memory-Safe Execution

Large-scale topology validation triggers out-of-memory failures when a naïve spatial join materialises a full Cartesian product. Bound the work explicitly:

1. **Spatial partitioning.** Split inputs into grid-aligned or quadtree tiles and process only intersecting tile pairs, so complexity scales with local feature density rather than total count.
2. **Index-aware filtering.** Always prefilter with an R-tree (`STRtree`) or GiST index before invoking `overlaps`/`touches`; the predicate is orders of magnitude costlier than a bounding-box test.
3. **Streaming aggregation.** Yield violations as a stream and write them to a Parquet or GeoJSON error layer incrementally rather than holding a full result set in RAM.
4. **Deterministic ordering.** Sort candidate pairs by tile ID and the `i < j` index so output is reproducible across distributed runners — a prerequisite for stable CI diffs.

For datasets exceeding millions of features, decouple the predicate evaluation from blocking I/O by [running async spatial tests with pytest-asyncio](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/running-async-spatial-tests-with-pytest-asyncio/), which parallelises tile processing across a worker pool without loading every tile at once.

## Pipeline Integration and Observability

Topology rules earn their keep only when they run automatically, deterministically, and observably. Wire them into CI as severity-routed gates, and serialise every verdict as structured JSON so platform teams can track relationship-defect rates over time:

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 372" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Severity routing flow for topology verdicts. A topology rule evaluation feeds a severity switch. A critical verdict halts deployment and blocks the merge. A warning verdict routes to a quarantine bucket for manual review. An info verdict appends to an observability stream. Every branch serialises the same structured JSON verdict carrying the rule id, the offending feature uuids, the tolerance delta, and a timestamp.">
  <rect class="svg-bg" x="0" y="0" width="1000" height="372" fill="var(--bg)"/>
  <title>Severity-routed CI gate for topology verdicts</title>
  <desc>A left-to-right flow. A topology rule evaluation node feeds a diamond severity switch. The switch fans out along three labelled edges: critical to a halt-deployment box, warning to a quarantine-bucket box for manual review, and info to an observability-stream box. A monospace strip along the bottom shows the structured JSON verdict that every branch emits — rule id, feature uuids, tolerance delta and timestamp.</desc>
  <defs>
    <marker id="trh-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="currentColor" stroke="none"/>
    </marker>
  </defs>
  <g font-family="sans-serif">
    <!-- Evaluation node -->
    <rect x="24" y="130" width="186" height="64" rx="8" stroke-width="1.6"/>
    <text x="117" y="158" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Topology rule</text>
    <text x="117" y="176" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">evaluation</text>
    <!-- Connector to switch -->
    <line x1="210" y1="162" x2="276" y2="162" stroke="var(--brand, currentColor)" stroke-width="1.5" marker-end="url(#trh-arrow)"/>
    <!-- Severity switch (diamond) -->
    <polygon points="360,104 446,162 360,220 274,162" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="360" y="158" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Violation</text>
    <text x="360" y="174" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">severity</text>
    <!-- Branch connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M420,138 C500,90 540,72 626,72" marker-end="url(#trh-arrow)"/>
      <path d="M446,162 L626,162" marker-end="url(#trh-arrow)"/>
      <path d="M420,186 C500,234 540,252 626,252" marker-end="url(#trh-arrow)"/>
    </g>
    <!-- Branch labels -->
    <g text-anchor="middle" font-size="11" font-style="italic" fill="currentColor">
      <text x="520" y="86">critical</text>
      <text x="536" y="152">warning</text>
      <text x="520" y="240">info</text>
    </g>
    <!-- Outcome boxes -->
    <g stroke-width="1.4">
      <rect x="628" y="44" width="344" height="56" rx="8"/>
      <rect x="628" y="134" width="344" height="56" rx="8"/>
      <rect x="628" y="224" width="344" height="56" rx="8"/>
    </g>
    <g fill="currentColor">
      <text x="800" y="68" text-anchor="middle" font-size="13" font-weight="bold">Halt deployment</text>
      <text x="800" y="86" text-anchor="middle" font-size="10">block the merge · fail-fast</text>
      <text x="800" y="158" text-anchor="middle" font-size="13" font-weight="bold">Quarantine bucket</text>
      <text x="800" y="176" text-anchor="middle" font-size="10">held for manual review</text>
      <text x="800" y="248" text-anchor="middle" font-size="13" font-weight="bold">Observability stream</text>
      <text x="800" y="266" text-anchor="middle" font-size="10">append verdict · track over time</text>
    </g>
    <!-- Structured verdict strip -->
    <rect x="24" y="312" width="948" height="44" rx="6" stroke-width="1.2" stroke-dasharray="5 4" stroke="var(--brand, currentColor)"/>
    <text x="38" y="330" font-size="10" fill="currentColor">Every branch serialises one structured JSON verdict:</text>
    <text x="38" y="348" font-family="monospace" font-size="11" fill="currentColor">{ "rule": "rule_parcel_no_overlap", "features": ["a3f…", "b91…"], "delta_tol_m": 0.004, "ts": "2026-06-25T02:14Z" }</text>
  </g>
</svg>

- **Pre-merge:** must-not-overlap and connectivity on the PR's changed features — fast, fail-fast, blocks the merge.
- **Nightly / full sync:** gap-free coverage and containment across production-scale data on distributed runners.
- **Artifact generation:** emit a machine-readable verdict log plus a `topology_violations.geojson` error layer for QA triage.

Pin `libgeos` and `PROJ` in the container image so the relationship engine is bitwise reproducible; an unpinned PROJ grid shift moves coordinates by metres between builds and surfaces as a flaky connectivity failure. Because the same relationships must hold regardless of storage backend, pair these gates with [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) so a rule that passes on GeoParquet also passes on FlatGeobuf, Shapefile, and PostGIS, and with [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/) so a topologically valid network is also referentially intact — no orphaned segments or mismatched CRS metadata.

## Rule Interactions: Why Fixing One Breaks Another

Topology rules are rarely independent, and the coupling is what makes automated remediation dangerous. Closing a gap between two parcels means extending at least one boundary, which can create an overlap with a third. Snapping a dangling node onto the nearest edge fixes connectivity and can shorten a segment below a minimum-length rule. A repair loop that applies rules in isolation will oscillate — each pass fixing the violation the previous pass created — and eventually terminate on an iteration cap rather than on a clean result.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How independently applied topology repairs oscillate. Closing a gap by extending a boundary creates an overlap with the neighbouring parcel. Removing that overlap by trimming the boundary re-opens the original gap. The cycle repeats until an iteration cap stops it. The alternative shown alongside is to solve the coverage as one constrained problem: build a shared edge set once, so the boundary between two parcels is a single geometry that cannot simultaneously overlap and leave a gap.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Rule-by-rule repair oscillates; a shared edge set does not</title>
  <desc>On the left, a cycle of three states. Gap present: the two parcels do not meet. Extending the boundary to close the gap produces the second state, overlap present. Trimming the boundary to remove the overlap returns to the first state. An arrow closes the loop and a label notes that the process halts only on an iteration cap, never on a clean result. On the right, the alternative: a single shared edge is built once and referenced by both parcels, so the boundary is one geometry rather than two independent ones, and the gap and overlap conditions become impossible by construction rather than by repair.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Repairing rule by rule — oscillates</text>
    <rect x="20" y="40" width="70" height="54" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <rect x="102" y="40" width="70" height="54" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="96" y="112" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">gap</text>
    <rect x="240" y="40" width="78" height="54" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <path d="M304 40 H382 V94 H304" stroke-width="1.6" stroke="var(--accent-amber, currentColor)" fill="none"/>
    <text x="311" y="112" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">overlap</text>
    <g stroke="currentColor" stroke-width="1.5">
      <path d="M186 54 C 212 54, 216 60, 232 60" fill="none"/><polygon points="227,55 237,60 227,65" fill="currentColor" stroke="none"/>
      <path d="M232 82 C 216 82, 212 88, 186 88" fill="none"/><polygon points="191,83 181,88 191,93" fill="currentColor" stroke="none"/>
    </g>
    <text x="209" y="46" text-anchor="middle" font-size="9" fill="currentColor">extend</text>
    <text x="209" y="104" text-anchor="middle" font-size="9" fill="currentColor">trim</text>
    <text x="20" y="146" font-size="10" fill="currentColor">each repair satisfies its own rule and</text>
    <text x="20" y="162" font-size="10" fill="currentColor">violates the neighbouring one</text>
    <text x="20" y="184" font-size="10.5" font-weight="bold" fill="currentColor">halts on an iteration cap, not a clean result</text>
    <line x1="420" y1="30" x2="420" y2="200" stroke-width="1.2" stroke-dasharray="4 4"/>
    <text x="450" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Shared edge set — correct by construction</text>
    <rect x="462" y="40" width="80" height="54" stroke-width="1.4"/>
    <rect x="562" y="40" width="80" height="54" stroke-width="1.4"/>
    <line x1="552" y1="34" x2="552" y2="100" stroke-width="2.6" stroke="var(--brand, currentColor)"/>
    <text x="552" y="118" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">one shared edge</text>
    <text x="462" y="146" font-size="10" fill="currentColor">both parcels reference the same geometry,</text>
    <text x="462" y="162" font-size="10" fill="currentColor">so there is nothing to fall out of step</text>
    <text x="462" y="184" font-size="10.5" font-weight="bold" fill="currentColor">gap and overlap are impossible, not repaired</text>
    <line x1="8" y1="212" x2="792" y2="212" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="232" font-size="10.5" fill="currentColor">The test-suite consequence: assert coverage as a whole — total area against the boundary, and a single dissolved geometry with no interior rings —</text>
    <text x="8" y="248" font-size="10.5" fill="currentColor">rather than asserting each pairwise rule and hoping the set is consistent.</text>
  </g>
</svg>

This is also the argument for storing coverages as a topology rather than as independent polygons where the database supports it. When the shared edge is the stored object and each face references it, the class of defect disappears at the storage layer and the test suite is left checking that the topology was built correctly rather than policing thousands of pairwise relationships forever.

The testing consequence is concrete. Assert the coverage property rather than the pairwise properties: dissolve the layer and check that the result is a single polygon whose area matches the sum of the parts and whose interior contains no rings. That one assertion catches gaps, overlaps, and slivers together, cannot oscillate, and runs in a single pass. Keep the pairwise rules for *diagnosis* — they tell you which pair is at fault once the coverage assertion has already failed — rather than as the gate itself.

## Common Failure Modes and Gotchas

1. **Confusing touch with overlap.** Two polygons sharing only an edge are *not* overlapping, but a careless `intersects` check flags them. Use the DE-9IM mask `F***1****` or `overlaps()` to target true interior intersection.
2. **Snap tolerance too large collapses nodes.** A snap radius bigger than the smallest real gap between distinct junctions merges them, silently rewiring the network graph. Derive $\tau$ from the survey's capture tolerance.
3. **CRS unit mismatch on every metric threshold.** Snap radii, setbacks, and area floors expressed in metres but evaluated in EPSG:4326 are off by a factor of ~100,000. Reproject to a projected CRS before any distance or area predicate.
4. **`within` versus `covered_by` boundary case.** A child feature flush against its parent's boundary is `within == False` but `covered_by == True`. Use `covered_by` for containment unless you genuinely require strict interior containment.
5. **Gap floor applied in degrees.** A coverage area delta of `1e-3` m² evaluated against a geographic CRS either tolerates kilometre holes or rejects everything. Compute union and extent area in a projected CRS.
6. **Running topology before geometry repair.** `overlaps`, `covered_by`, and `touches` are undefined on invalid geometry; a self-intersecting parcel produces a meaningless verdict. Gate topology behind structural validity.
7. **Non-deterministic pair ordering.** Iterating pairs without an `i < j` (or `a.id < b.id`) guard yields duplicates and unstable output, making CI diffs noisy and masking regressions. Enforce a stable, deduplicated pair order.
8. **Unpinned GEOS between Shapely and PostGIS.** Divergent engine builds disagree at the snap boundary and produce "passes locally, fails in CI" reports — pin both and validate cross-engine.

## Conclusion

Topology rule enforcement gives an engineer a decision procedure: identify which relationship a rule actually constrains — adjacency, connectivity, containment, or exclusion — express it as a DE-9IM pattern or named predicate, then apply that rule's tolerance strategy in the correct projected CRS unit. Driven from a declarative schema, prefiltered through a spatial index, executed in memory-safe tiles, and routed by severity into CI gates with serialised verdicts, topology checks become deterministic gates rather than flaky scripts, and relationship defects are rejected at the earliest boundary instead of discovered in a broken routing graph downstream. For how these checks compose with geometry, attribute, and parity patterns into a full validation architecture, return to [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/).

## Related Pages

- [Validating Shared Boundaries Between Adjacent Polygons](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/validating-shared-boundaries-between-adjacent-polygons/)
- [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/)
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/)
- [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/)
- [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/)
- [Running async spatial tests with pytest-asyncio](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/running-async-spatial-tests-with-pytest-asyncio/)
