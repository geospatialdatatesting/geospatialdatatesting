---
title: "R-tree vs GiST Index Performance in Test Environments"
description: "Compare in-memory R-tree indexes against PostGIS GiST for spatial joins in tests — build and query cost, determinism of result ordering, memory footprint and when testing against the production index type matters."
slug: rtree-vs-gist-index-performance-in-test-environments
type: article
breadcrumb: "R-tree vs GiST Performance"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: true
---
# R-tree vs GiST Index Performance in Test Environments

When a test performs a spatial join, the index behind it drives both how fast the test runs and, subtly, what order results come back in. This comparison sits beneath [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/) and weighs an in-memory R-tree — Shapely's `STRtree` or the index behind GeoPandas `sjoin` — against a PostGIS GiST index, on the axes that matter for a test suite: build and query cost, determinism of result ordering, memory footprint, and whether the test must exercise the same index type production uses. Both accelerate the same operation — finding candidate geometries whose bounding boxes intersect a query box — but they live in different places, and picking the wrong one either slows the suite or lets it pass against an index that does not match production.

## The root difference: in-memory structure vs database access method

An R-tree is an in-memory tree you build over a set of geometries and query directly from Python; a GiST index is a PostgreSQL access method the planner uses to answer a spatial query. Both give an average query complexity of

$$O(\log n)$$

for a well-balanced tree over $n$ geometries, versus the $O(n)$ of a brute-force scan — so the asymptotics are similar. The practical differences are elsewhere: the R-tree has no round-trip and no persistence but must be rebuilt each run and held in RAM, while GiST is persistent, planner-optimized, and shared with production but requires a database and returns rows in planner-determined order.

### Both indexes do the same two-phase work

The performance argument makes more sense once it is clear that neither structure answers a spatial query directly. Both do the same thing: use bounding boxes to produce a small candidate set, then run the exact geometric predicate on the survivors. The index is a filter, and everything that differs between them is about where that filter lives and what it costs to build.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 36 816 217" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The two-phase shape shared by both index types. Phase one is a bounding-box filter that reduces millions of features to a handful of candidates and is cheap per comparison. Phase two runs the exact GEOS predicate on the candidates only and is expensive per comparison. An annotation notes that the total cost is dominated by how many candidates survive phase one, which is the only thing the index choice really controls, and that a query whose predicate cannot use a box filter skips phase one entirely and pays phase two on everything.">
  <rect class="svg-bg" x="-8" y="36" width="816" height="217" fill="var(--bg)"/>
  <title>Filter, then refine — the shape both indexes share</title>
  <desc>A two-phase pipeline. Phase one, the bounding-box filter, takes the full feature set and reduces it to a small candidate set; each comparison is a cheap rectangle overlap test. Phase two, the refinement, runs the exact geometric predicate through GEOS on the candidates only; each comparison is expensive. Annotations record that total query cost is dominated by the number of candidates surviving phase one, which is what the index choice actually influences, and that a query whose predicate cannot be expressed as a box test skips phase one entirely and pays the expensive phase on every feature.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="70" width="170" height="70" rx="9" stroke-width="1.5"/>
    <text x="93" y="98" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">all features</text>
    <text x="93" y="118" text-anchor="middle" font-size="9.5" fill="currentColor">millions</text>
    <rect x="248" y="70" width="200" height="70" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="348" y="94" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">1 · box filter</text>
    <text x="348" y="112" text-anchor="middle" font-size="9.5" fill="currentColor">rectangle overlap</text>
    <text x="348" y="128" text-anchor="middle" font-size="9.5" fill="currentColor">cheap per comparison</text>
    <rect x="518" y="70" width="200" height="70" rx="9" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="618" y="94" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">2 · exact predicate</text>
    <text x="618" y="112" text-anchor="middle" font-size="9.5" fill="currentColor">GEOS, on candidates only</text>
    <text x="618" y="128" text-anchor="middle" font-size="9.5" fill="currentColor">expensive per comparison</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="178" y1="105" x2="242" y2="105"/><polygon points="237,100 247,105 237,110" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="448" y1="105" x2="512" y2="105"/><polygon points="507,100 517,105 507,110" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="210" y="60" text-anchor="middle" font-size="9.5" fill="currentColor">millions</text>
    <text x="480" y="60" text-anchor="middle" font-size="9.5" fill="currentColor">a handful</text>
    <line x1="8" y1="168" x2="792" y2="168" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="190" font-size="10.5" fill="currentColor">Total cost is dominated by how many candidates survive phase one &#8212; which is the only quantity the index choice really controls.</text>
    <text x="8" y="212" font-size="10.5" font-weight="bold" fill="currentColor">A predicate the planner cannot reduce to a box test skips phase one entirely and pays phase two on every feature.</text>
    <text x="8" y="234" font-size="10.5" fill="currentColor">That single failure explains far more slow spatial queries than any difference between the two structures.</text>
  </g>
</svg>

## Comparison reference

| Axis | R-tree (in-memory) | GiST (PostGIS) |
|------|--------------------|----------------|
| Location | Python process | PostgreSQL |
| Build cost | Rebuilt per run, $O(n\log n)$ | Persisted, built once |
| Query cost | $O(\log n)$ avg, no round-trip | $O(\log n)$ avg + query overhead |
| Result ordering | Insertion / array order | Planner-determined |
| Memory | Whole set in RAM | Buffer cache |
| Matches production join | Only if prod is in-process | Yes, when prod uses PostGIS |
| Setup in CI | None | Needs a database service |

## Where the R-tree wins

For a join against an in-memory fixture that fits in RAM, an R-tree is the fastest path and needs no database in CI. Shapely 2.x's `STRtree` builds once and answers many queries, which is ideal for validating an in-process transform's output.

```python
# Shapely STRtree: in-memory candidate lookup, no database
from shapely import STRtree
import geopandas as gpd

zones = gpd.read_file("tests/fixtures/zones.gpkg")
points = gpd.read_file("tests/fixtures/points.gpkg")

tree = STRtree(zones.geometry.values)          # build once, O(n log n)
for pt in points.geometry:
    idx = tree.query(pt, predicate="within")   # O(log n) average
    assert len(idx) == 1, "point must fall in exactly one zone"
```

GeoPandas `sjoin` uses the same in-memory index under the hood, so a whole-frame join is one call — the right tool when the data is already in a GeoDataFrame, echoing the [Shapely vs PostGIS](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/shapely-vs-postgis-for-in-pipeline-topology-checks/) placement logic.

## Where GiST wins

When the join under test is a query you also run in production, testing against a GiST index exercises the same access method and planner behaviour, catching ordering and cardinality differences an in-memory index would hide. It is also the only option when the data is too large to hold in memory.

```sql
-- PostGIS: the same join production runs, backed by GiST
CREATE INDEX ON zones USING GIST (geom);      -- built once
SELECT p.id, z.id
FROM points p JOIN zones z ON ST_Within(p.geom, z.geom);
```

Because the planner decides join order, a test that asserts on row order must sort explicitly — relying on the incidental order a GiST scan returns is how a suite passes locally and fails when the planner picks a different plan on the CI database.

## Determinism: the trap in both

Neither index guarantees a stable result order for free. An R-tree query returns candidate indices in the tree's internal order, and a GiST-backed query returns rows in planner order; both can change when the data or statistics change. Any assertion over a joined result must impose an explicit sort before comparing, or it becomes a flaky gate. This is the same determinism discipline the [spatial assertion types](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) work insists on — pin the order, then assert.

```python
# Impose a deterministic order before asserting on a join result
joined = gpd.sjoin(points, zones, predicate="within").sort_values(["id_left", "id_right"])
assert list(joined["id_right"]) == expected_ids
```

## Where the build cost lands in a test run

The performance question that matters in a *test environment* is not query speed — both structures answer a query in microseconds at fixture scale — it is where the index construction cost falls and how many times you pay it. That is a fixture-scope question dressed up as an index question.

An in-memory tree is built once per process and dies with it, so under `pytest-xdist` every worker rebuilds it. A database index is built once when the table is populated and persists for the life of the container, so all workers share it — but the container itself has to start, and the table has to be loaded. Which arrangement is cheaper depends entirely on the ratio of workers to tests.

| | In-memory tree | Database index |
|---|---|---|
| Built | Once per process | Once per table load |
| Under 8 xdist workers | Built 8 times | Built once, shared |
| Setup before first query | Milliseconds | Container start plus load |
| Survives a process restart | No | Yes, for the container's life |
| Cost scales with | Worker count | Data volume |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 248" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Total index construction cost as the number of parallel workers grows, for an in-memory tree and for a database index. The in-memory line starts near zero and rises linearly, because each worker builds its own copy. The database line starts high, reflecting container start and table load, and stays flat because all workers share one index. The two lines cross at a moderate worker count, and the annotation notes that the crossing point moves left as the fixture grows, so the right answer changes with dataset size rather than being fixed.">
  <rect class="svg-bg" x="0" y="0" width="800" height="248" fill="var(--bg)"/>
  <title>Index build cost against worker count</title>
  <desc>A chart of total index construction cost versus the number of parallel test workers. The in-memory tree line begins at almost zero for a single worker and rises in a straight line, since each worker constructs its own copy of the tree. The database index line begins high, because the container must start and the table must be loaded, and then stays flat as workers are added because they all share the same index. The lines cross at a moderate worker count. An annotation records that the crossing point shifts to the left as the fixture grows, so which structure is cheaper is a function of dataset size and parallelism rather than a fixed property of either.</desc>
  <g font-family="sans-serif">
    <line x1="70" y1="10" x2="70" y2="170" stroke-width="1.4"/>
    <line x1="70" y1="170" x2="740" y2="170" stroke-width="1.4"/>
    <text x="10" y="20" font-size="10" fill="currentColor">build</text>
    <text x="10" y="34" font-size="10" fill="currentColor">cost</text>
    <text x="640" y="192" font-size="10" fill="currentColor">xdist workers</text>
    <line x1="78" y1="164" x2="700" y2="24" stroke-width="2.2" stroke="var(--accent-blue, currentColor)"/>
    <line x1="78" y1="84" x2="700" y2="80" stroke-width="2.2" stroke="var(--accent-purple, currentColor)"/>
    <text x="560" y="40" font-size="10.5" font-weight="bold" fill="currentColor">in-memory tree — once per worker</text>
    <text x="560" y="102" font-size="10.5" font-weight="bold" fill="currentColor">database index — once, shared</text>
    <circle cx="430" cy="82" r="6" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <line x1="430" y1="88" x2="430" y2="164" stroke-width="1.3" stroke-dasharray="4 3"/>
    <text x="430" y="212" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">crossing point</text>
    <text x="430" y="228" text-anchor="middle" font-size="9.5" fill="currentColor">moves left as the fixture grows</text>
    <text x="86" y="102" font-size="9.5" fill="currentColor">container start + load</text>
    <line x1="8" y1="242" x2="792" y2="242" stroke-width="1" stroke-dasharray="3 3"/>
  </g>
</svg>

The practical reading: for a small fixture and a handful of workers, the in-memory tree is obviously right and a database is overhead. For a large fixture under high parallelism the position reverses, and it reverses *silently* — the suite simply gets slower as the team adds workers, with no failure to investigate. Measuring the index build separately from the queries, once, is what makes that visible before it becomes a mystery.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why an index choice changes result ordering and how to make an assertion immune to it. An in-memory tree returns candidates in insertion order while a database index returns them in index traversal order, so the same query yields the same set in two different sequences. An assertion comparing a list therefore fails when the index changes, while an assertion comparing a set, or a list sorted by a stable key, passes under both. The rule stated is never to assert on order that no ORDER BY guaranteed.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Same set, different order — and the assertion that survives it</title>
  <desc>One query is shown running against two index types. The in-memory tree returns the matching features in insertion order; the database index returns the identical set in index traversal order. Two assertions are then compared: one that compares the returned list directly, which fails whenever the index or planner changes even though the result set is identical, and one that compares sets or sorts by a stable key first, which passes under both. A closing rule states that no assertion should depend on an order that no explicit ordering clause guaranteed.</desc>
  <g font-family="sans-serif">
    <rect x="300" y="20" width="200" height="42" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="400" y="46" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">one query, one result set</text>
    <rect x="60" y="96" width="280" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="200" y="118" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">in-memory tree</text>
    <text x="200" y="136" text-anchor="middle" font-size="9.5" font-family="monospace" fill="currentColor">[7, 3, 12, 5]  &#183; insertion order</text>
    <rect x="460" y="96" width="280" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="600" y="118" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">database index</text>
    <text x="600" y="136" text-anchor="middle" font-size="9.5" font-family="monospace" fill="currentColor">[3, 5, 7, 12]  &#183; traversal order</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M340 52 C 260 52, 240 88, 200 92" fill="none"/><polygon points="205,87 195,92 205,97" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M460 52 C 540 52, 560 88, 600 92" fill="none"/><polygon points="595,87 605,92 595,97" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <rect x="60" y="172" width="330" height="46" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="76" y="192" font-size="10" font-family="monospace" fill="currentColor">assert result == [7, 3, 12, 5]</text>
    <text x="76" y="210" font-size="9.5" font-weight="bold" fill="currentColor">fails on the other index &#8212; same set</text>
    <rect x="410" y="172" width="330" height="46" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="426" y="192" font-size="10" font-family="monospace" fill="currentColor">assert set(result) == {3, 5, 7, 12}</text>
    <text x="426" y="210" font-size="9.5" font-weight="bold" fill="currentColor">passes under both</text>
    <text x="8" y="242" font-size="10.5" fill="currentColor">Rule: never assert on an order that no explicit ordering clause guaranteed. Index choice is exactly the kind of thing that changes underneath you.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **Asserting on unsorted join order.** Both indexes return implementation-ordered results; sort explicitly or the gate flakes.
2. **Rebuilding the R-tree in a loop.** Constructing an `STRtree` per query instead of once turns an $O(\log n)$ lookup into repeated $O(n\log n)$ builds.
3. **Testing R-tree when production is GiST.** An in-memory join can pass while the production query returns different cardinality at boundary-touching geometries.
4. **No GiST index in the test database.** Forgetting `CREATE INDEX ... USING GIST` makes the planner do a sequential scan, so the test measures nothing like production performance.
5. **Empty and null geometries.** Both indexes skip null geometry; a join that should flag an unmatched point silently drops it — assert expected match counts, not just the matches found.

### What to measure before choosing

Two numbers settle this for a given suite, and both take minutes to obtain. First, the index build time at your fixture size, measured on its own rather than inside a test — construct the tree, or create the index and load the table, and time only that. Second, the query time for a representative predicate, run enough times to be stable.

If build time dominates query time by an order of magnitude, which it usually does at fixture scale, then the index structure is nearly irrelevant to the suite's runtime and the decision should be made on other grounds: whether the production path uses the database, whether the assertion needs set-level semantics, whether a container is already running for other reasons. Choosing an index for query performance in a test suite is optimising the smaller number, and it is the reason this comparison is more often about fixtures than about trees.

## Conclusion

R-tree and GiST share $O(\log n)$ average query cost, so the choice is about placement and fidelity: an in-memory R-tree for fast joins against fixtures that fit in RAM, a GiST index when the join mirrors a production query or the data is too large to load. Whichever you pick, impose an explicit result order before asserting, because neither guarantees a stable one. For the full tool-selection framework, return to [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/).

When production and test disagree about which index answers a query, the test is measuring something production never does — which is worth checking before either structure is optimised.

Record the index type the test used in the run summary, so a later performance question can be answered without re-running anything.

## Related

- [Shapely vs PostGIS for In-Pipeline Topology Checks](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/shapely-vs-postgis-for-in-pipeline-topology-checks/)
- [pytest-geo vs Great Expectations for Spatial Validation](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/pytest-geo-vs-great-expectations-for-spatial-validation/)
- Parent: [Choosing Spatial Testing Tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/)
