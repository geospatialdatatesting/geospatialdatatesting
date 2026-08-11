---
title: "Shapely vs PostGIS for In-Pipeline Topology Checks"
description: "When to run topology validation in-process with Shapely versus server-side in PostGIS — memory limits, ingestion gating, cross-engine GEOS agreement, benchmark trade-offs and how to keep both consistent."
slug: shapely-vs-postgis-for-in-pipeline-topology-checks
type: article
breadcrumb: "Shapely vs PostGIS Topology"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Shapely vs PostGIS for In-Pipeline Topology Checks

A topology rule — no self-intersections, no gaps, no overlaps — can be enforced in-process with Shapely or pushed to PostGIS, and the right choice depends on where the data lives, how large it is, and whether the same rule must also gate ingestion. This comparison sits beneath [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/) and works through the decision on the axes that decide it in practice: memory footprint, whether the check must also run as a database constraint, cross-engine agreement between GEOS builds, and raw throughput. Both call into GEOS for the actual predicates, so the question is rarely correctness of a single check — it is where the check belongs in the pipeline.

## The root difference: where the data already is

Shapely operates on geometries already in Python memory, so an in-process check is free of a database round-trip but bounded by RAM — loading a million-row layer to validate it can exhaust the runner. PostGIS operates where the data is stored, so a server-side check scales past memory and can double as an ingestion constraint that stops bad geometry from ever landing, at the cost of needing a database in the test environment. Because both delegate to GEOS, a rule expressed in each *should* agree — but only if the two GEOS builds match, which is exactly the pinning problem the [containerized runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) work addresses.

### The data-movement cost that decides it

The comparison is often argued on library ergonomics, and it is almost always settled by data movement. A topology rule evaluated where the data already sits costs a query. The same rule evaluated elsewhere costs a serialisation, a transfer, a deserialisation, the query, and then the same three steps back if anything is written — and at layer scale those dominate everything the predicate itself does.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two evaluation paths for the same topology rule when the data lives in PostGIS. The in-database path runs a single query against the indexed table and returns a small result. The in-process path serialises every row to WKB, transfers it over the connection, deserialises it into Shapely objects, evaluates the same predicate, and would have to reverse all three steps to write anything back. Each of the four extra steps is marked as scaling with the number of features while the predicate itself does not.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>Evaluating a rule where the data is, versus moving the data to it</title>
  <desc>Two paths from the same PostGIS table to the same verdict. The upper path issues one indexed query and returns a small result set, with a single step. The lower path serialises every row to well-known binary, transfers it across the connection, deserialises it into Shapely geometry objects, runs the identical predicate, and must reverse the serialisation, transfer and deserialisation to persist any result. Each of the extra steps is marked as scaling with the number of features, while the predicate evaluation itself is the same work in both paths.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="96" width="130" height="60" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="73" y="122" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">PostGIS table</text>
    <text x="73" y="139" text-anchor="middle" font-size="9.5" fill="currentColor">indexed, in place</text>
    <text x="160" y="34" font-size="11" font-weight="bold" fill="currentColor">In-database</text>
    <rect x="160" y="44" width="240" height="44" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="280" y="63" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">one indexed query</text>
    <text x="280" y="79" text-anchor="middle" font-size="9" fill="currentColor">predicate runs beside the data</text>
    <rect x="424" y="44" width="180" height="44" rx="8" stroke-width="1.4"/>
    <text x="514" y="70" text-anchor="middle" font-size="11" fill="currentColor">small result set</text>
    <text x="160" y="180" font-size="11" font-weight="bold" fill="currentColor">In-process</text>
    <g stroke-width="1.4" stroke="var(--accent-purple, currentColor)">
      <rect x="160" y="190" width="118" height="44" rx="7"/>
      <rect x="290" y="190" width="118" height="44" rx="7"/>
      <rect x="420" y="190" width="118" height="44" rx="7"/>
    </g>
    <rect x="550" y="190" width="118" height="44" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <g font-size="9.5" fill="currentColor">
      <text x="219" y="210" text-anchor="middle">serialise WKB</text>
      <text x="219" y="226" text-anchor="middle">per row</text>
      <text x="349" y="210" text-anchor="middle">transfer</text>
      <text x="349" y="226" text-anchor="middle">over the wire</text>
      <text x="479" y="210" text-anchor="middle">deserialise</text>
      <text x="479" y="226" text-anchor="middle">to Shapely</text>
      <text x="609" y="210" text-anchor="middle">same predicate</text>
      <text x="609" y="226" text-anchor="middle">same work</text>
    </g>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M138 112 C 150 112, 150 66, 154 66" fill="none"/><polygon points="149,61 159,66 149,71" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="400" y1="66" x2="418" y2="66"/><polygon points="413,61 423,66 413,71" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M138 140 C 150 140, 150 212, 154 212" fill="none"/><polygon points="149,207 159,212 149,217" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="278" y1="212" x2="286" y2="212"/><polygon points="281,207 291,212 281,217" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="408" y1="212" x2="416" y2="212"/><polygon points="411,207 421,212 411,217" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="538" y1="212" x2="546" y2="212"/><polygon points="541,207 551,212 541,217" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="160" y="254" font-size="9.5" fill="currentColor">three of these four steps scale with feature count &#8212; the predicate does not</text>
    <text x="8" y="270" font-size="10.5" fill="currentColor">Reverse all three again if anything must be written back. That round trip, not the library, is what the choice is really about.</text>
  </g>
</svg>

The corollary is that the argument flips entirely when the data is *not* already in the database. A frame produced two transformation steps earlier, held in memory, gains nothing from a round trip into PostGIS for a validity check — and loading it to run a query is the same cost in the other direction. Where the data already sits is not a detail of the comparison; it is the comparison.

## Comparison reference

| Axis | Shapely (in-process) | PostGIS (server-side) |
|------|----------------------|------------------------|
| Data location | Already in GeoDataFrames | Already in the database |
| Memory bound | Limited by runner RAM | Scales past memory |
| Doubles as ingestion gate | No | Yes (constraint / trigger) |
| Round-trip cost | None | Query per check |
| Engine | GEOS via Shapely | GEOS via PostGIS |
| Cross-engine risk | — | Divergence if GEOS builds differ |
| Best fixture size | Fits in memory | Large / production-scale |

## Where Shapely wins

When the test already holds the data as a GeoDataFrame and the fixture fits in memory, in-process Shapely is simplest and fastest — no database to stand up, no round-trip, and the failing geometry is right there to serialize into an artifact. It is the natural fit for the fast pre-merge tier.

```python
# Shapely / GeoPandas: in-memory topology validation
import geopandas as gpd
from shapely import is_valid

gdf = gpd.read_file("tests/fixtures/parcels.gpkg")
invalid = gdf[~gdf.geometry.map(is_valid)]
assert invalid.empty, f"{len(invalid)} invalid geometries"

# no-overlap check via a self-spatial-join on the in-memory frame
pairs = gpd.sjoin(gdf, gdf, predicate="overlaps")
assert pairs.empty, "overlapping parcels detected"
```

## Where PostGIS wins

When the data lives in PostGIS, is too large to load, or the identical rule must gate ingestion so invalid geometry cannot persist, the server-side check wins. Pushing the predicate to the database avoids moving millions of rows into Python and lets the same SQL run both as a test and as a production constraint — the [enforcing no-gaps/no-overlaps with PostGIS](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/enforcing-no-gaps-no-overlaps-with-postgis/) pattern shows the ingestion-gate form.

```sql
-- PostGIS: validity + overlap gate that also scales past memory
SELECT id FROM parcels WHERE NOT ST_IsValid(geom);

SELECT a.id, b.id
FROM parcels a
JOIN parcels b ON a.id < b.id AND ST_Overlaps(a.geom, b.geom);
```

Drive it from the same suite with `psycopg2` so database and in-process checks share one test run:

```python
import psycopg2
with psycopg2.connect(dsn) as conn, conn.cursor() as cur:
    cur.execute("SELECT count(*) FROM parcels WHERE NOT ST_IsValid(geom);")
    (bad,) = cur.fetchone()
    assert bad == 0, f"{bad} invalid geometries in DB"
```

## Keeping both consistent

The one real hazard in mixing the two is cross-engine disagreement: PostGIS and your local Shapely wheel can link different GEOS builds and return different results at the boundary of a predicate. Pin both to the same GEOS version and add a cross-engine test that runs a known edge case through each and asserts they agree, so a divergence surfaces in CI rather than as a "passes locally, fails in the database" report.

## Where the two engines can legitimately disagree

Both call into GEOS, so the instinct is that they must agree — and for the overwhelming majority of inputs they do. The exceptions are narrow, predictable, and worth knowing, because a team that does not know them treats a genuine difference as a flaky test.

**Boundary-touching cases.** Predicates that hinge on whether shared boundaries count are the most common source of a legitimate difference, particularly when one side has snapped coordinates and the other has not. Two polygons that touch exactly agree everywhere; two that touch within a few ULPs may not.

**Precision models.** PostGIS can carry a precision setting on a geometry column, and a value inserted through it is snapped on write. The same geometry held in memory is not. Comparing the in-memory original against the stored copy then compares two slightly different geometries, and the difference is the column doing what it was configured to do.

**Engine versions.** The database's GEOS and the Python process's GEOS are two separate builds and can differ by a minor version. Nothing guarantees identical behaviour at the edges across that gap, which is why both belong in the structured log.

**Empty and null handling.** SQL distinguishes an empty geometry from a null row; Python code frequently collapses both into a falsy value. A rule that treats "no geometry" as a case will diverge across the two unless the distinction is preserved deliberately.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A consistency test that runs one fixture through both engines and compares the verdicts. The shared fixture is sent to the in-process Shapely implementation and to the PostGIS implementation, and a comparator checks the two verdicts. Agreement means the rule is genuinely portable. Disagreement is treated as a defect in the rule and investigated against four known causes: boundary-touching cases, a column precision model, differing GEOS builds, and empty versus null handling. The note states that a disagreement is never noise to be retried.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>One fixture, two engines, one comparator</title>
  <desc>A shared fixture branches to two implementations of the same topology rule: an in-process Shapely version and a PostGIS version. Both verdicts feed a comparator. Agreement marks the rule as genuinely portable across engines. Disagreement is routed to an investigation panel listing the four known legitimate causes: boundary-touching predicates, a precision model configured on the database column, differing GEOS builds between the database and the Python process, and empty geometry versus null row handling. A closing note states that a disagreement is a defect in the rule and never noise to be retried away.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="96" width="140" height="56" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="78" y="120" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">one fixture</text>
    <text x="78" y="137" text-anchor="middle" font-size="9.5" fill="currentColor">seeded, versioned</text>
    <rect x="204" y="34" width="180" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="294" y="58" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Shapely rule</text>
    <text x="294" y="75" text-anchor="middle" font-size="9.5" fill="currentColor">in-process</text>
    <rect x="204" y="162" width="180" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="294" y="186" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">PostGIS rule</text>
    <text x="294" y="203" text-anchor="middle" font-size="9.5" fill="currentColor">server-side</text>
    <rect x="426" y="96" width="140" height="56" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="496" y="120" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">comparator</text>
    <text x="496" y="137" text-anchor="middle" font-size="9.5" fill="currentColor">verdicts must match</text>
    <rect x="606" y="30" width="186" height="44" rx="8" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="699" y="50" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">agree</text>
    <text x="699" y="66" text-anchor="middle" font-size="9.5" fill="currentColor">rule is portable</text>
    <rect x="606" y="92" width="186" height="122" rx="8" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="699" y="112" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">disagree — investigate</text>
    <text x="620" y="134" font-size="9.5" fill="currentColor">1 &#183; boundary-touching case</text>
    <text x="620" y="152" font-size="9.5" fill="currentColor">2 &#183; column precision model</text>
    <text x="620" y="170" font-size="9.5" fill="currentColor">3 &#183; differing GEOS builds</text>
    <text x="620" y="188" font-size="9.5" fill="currentColor">4 &#183; empty versus null</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M148 112 C 178 112, 172 60, 198 60" fill="none"/><polygon points="193,55 203,60 193,65" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M148 136 C 178 136, 172 188, 198 188" fill="none"/><polygon points="193,183 203,188 193,193" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M384 60 C 412 60, 406 112, 420 112" fill="none"/><polygon points="415,107 425,112 415,117" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M384 188 C 412 188, 406 136, 420 136" fill="none"/><polygon points="415,131 425,136 415,141" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M566 112 C 588 112, 584 52, 600 52" fill="none"/><polygon points="595,47 605,52 595,57" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M566 136 C 588 136, 584 152, 600 152" fill="none"/><polygon points="595,147 605,152 595,157" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="238" x2="792" y2="238" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="258" font-size="10.5" fill="currentColor">A disagreement is a defect in the rule &#8212; never noise to be retried away. The four causes above are the entire list worth checking first.</text>
  </g>
</svg>

The consistency test is cheap enough to justify wherever a rule genuinely exists in both places, and it has a second benefit beyond catching divergence: it documents that the duplication was deliberate. A rule implemented twice without one is indistinguishable from a rule someone forgot to delete.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 244" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A decision path for a topology rule based on where the data sits and what the rule spans. If the data is already in PostGIS and the rule spans multiple features, the check belongs in the database. If the data is in PostGIS but the rule concerns a single feature, either location works and cost decides. If the data is an in-memory frame and the rule spans multiple features, an in-process spatial join is right up to fixture scale and a database becomes right beyond it. If the data is in memory and the rule is per-feature, the check belongs in process without qualification.">
  <rect class="svg-bg" x="0" y="0" width="800" height="244" fill="var(--bg)"/>
  <title>Two questions, four answers</title>
  <desc>A two-by-two grid crossing where the data lives against what the rule spans. Data already in PostGIS with a rule spanning multiple features gives a database check, because the index makes it tractable. Data in PostGIS with a per-feature rule gives either location, decided on cost. An in-memory frame with a multi-feature rule gives an in-process spatial join up to fixture scale, with a database becoming correct beyond it. An in-memory frame with a per-feature rule gives an in-process check without qualification.</desc>
  <g font-family="sans-serif">
    <text x="230" y="30" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor" letter-spacing=".03em">RULE SPANS MANY FEATURES</text>
    <text x="580" y="30" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor" letter-spacing=".03em">RULE IS PER-FEATURE</text>
    <text x="8" y="82" font-size="11" font-weight="bold" fill="currentColor">Data in</text>
    <text x="8" y="98" font-size="11" font-weight="bold" fill="currentColor">PostGIS</text>
    <text x="8" y="178" font-size="11" font-weight="bold" fill="currentColor">Data in</text>
    <text x="8" y="194" font-size="11" font-weight="bold" fill="currentColor">a frame</text>
    <rect x="100" y="44" width="260" height="72" rx="8" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="230" y="74" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">database</text>
    <text x="230" y="94" text-anchor="middle" font-size="9.5" fill="currentColor">the index makes it tractable</text>
    <rect x="440" y="44" width="280" height="72" rx="8" stroke-width="1.4"/>
    <text x="580" y="74" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">either — decide on cost</text>
    <text x="580" y="94" text-anchor="middle" font-size="9.5" fill="currentColor">no round trip either way at fixture scale</text>
    <rect x="100" y="140" width="260" height="72" rx="8" stroke-width="1.4" stroke="var(--accent-blue, currentColor)"/>
    <text x="230" y="170" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">in-process join</text>
    <text x="230" y="190" text-anchor="middle" font-size="9.5" fill="currentColor">up to fixture scale; database beyond it</text>
    <rect x="440" y="140" width="280" height="72" rx="8" stroke-width="1.7" stroke="var(--accent-blue, currentColor)"/>
    <text x="580" y="170" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">in-process</text>
    <text x="580" y="190" text-anchor="middle" font-size="9.5" fill="currentColor">no qualification needed</text>
  </g>
</svg>

## Failure modes and edge cases

1. **Loading a huge layer into Shapely.** Reading a production-scale table into a GeoDataFrame to check validity OOMs the runner; push the check to PostGIS.
2. **GEOS build mismatch.** Different GEOS behind PostGIS and Shapely diverge on boundary-touching predicates; pin both and cross-check.
3. **In-process check that should gate ingestion.** Validating only in Python leaves the database ingestion path unguarded, so bad geometry still lands from other writers.
4. **`sjoin` self-overlap O(n²) blowup.** A self-spatial-join without an index degrades badly on large in-memory frames; ensure the frame is spatially indexed or move the join to a GiST-backed query — see [R-tree vs GiST](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/rtree-vs-gist-index-performance-in-test-environments/).
5. **Snap-to-grid slivers.** Both engines can emit sub-centimetre overlap fragments after union/difference; guard overlap assertions with an area floor so artifacts do not read as defects.

## Conclusion

Shapely and PostGIS both delegate topology to GEOS, so the decision is about placement, not correctness: in-process Shapely when the data is in memory and the fixture is small, PostGIS when the data lives in the database, is too large to load, or the rule must also gate ingestion. Pin GEOS on both sides and cross-check the boundary cases, and the two stay consistent. For the wider tool-selection framework, return to [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/).

The decision is rarely permanent. A rule that starts in-process because the data was in a frame moves naturally into the database the first time the pipeline persists earlier — and the move is small if the threshold was already in configuration and the assertion was written against a property rather than against a specific engine's output format.

Where a pipeline genuinely spans both — reading from a database, transforming in memory, writing back — put each rule at the point where its data is already materialised, and resist the urge to standardise on one side for consistency's sake. Consistency of *placement rules* is what matters; consistency of tooling costs round trips.

Record which engine a rule ran against in the structured log, so a later disagreement can be attributed without re-running either side.

Neither engine is the default; the data's location is, and that changes as a pipeline evolves.

## Related

- [pytest-geo vs Great Expectations for Spatial Validation](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/pytest-geo-vs-great-expectations-for-spatial-validation/)
- [R-tree vs GiST Index Performance in Test Environments](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/rtree-vs-gist-index-performance-in-test-environments/)
- Parent: [Choosing Spatial Testing Tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/)
