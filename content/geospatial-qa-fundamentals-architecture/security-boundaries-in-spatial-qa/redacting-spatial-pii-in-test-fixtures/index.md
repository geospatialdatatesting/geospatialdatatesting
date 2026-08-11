---
title: "Redacting Spatial PII in Test Fixtures"
description: "Remove re-identifying detail from spatial fixtures without destroying what the tests read — choosing a redaction strength from the assertion, why attributes leak as readily as coordinates, and redacting at capture rather than at read."
slug: redacting-spatial-pii-in-test-fixtures
type: article
breadcrumb: "Redacting Spatial PII"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---
# Redacting Spatial PII in Test Fixtures

A coordinate is quasi-identifying in a way few other attributes are: a handful of visited points is close to unique for an individual, and a single residential position is effectively an identifier on its own. This guide sits beneath [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) and covers the practical mechanics of redacting a spatial fixture: choosing the weakest treatment that still lets the test observe what it asserts, handling the attributes that leak as readily as the geometry, and doing the work at capture time so the raw data never reaches a repository.

The conclusion most teams arrive at eventually is worth stating first: for the majority of spatial tests, the correct treatment is not redaction at all but synthesis. Most assertions read structure — validity, type, cardinality, CRS — and structure is exactly what a generator reproduces perfectly.

## Root cause: the test rarely reads what makes the data sensitive

A fixture derived from real movement or address data carries positional precision that no assertion in the suite examines. A topology check reads adjacency; a schema check reads columns; a parity check reads a round trip. None of them is sensitive to whether a vertex is at its true position or fifty metres away, and all of them are sensitive to whether the geometry is well-formed.

That mismatch is the whole opportunity. The detail that makes the fixture risky is orthogonal to the detail the tests consume, so it can be removed without weakening anything — provided the removal is chosen against what the assertions actually read rather than against a general sense of caution.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What a fixture carries against what the tests read. The fixture carries exact positions, precise timestamps, rare attribute values, household identifiers and the geometry's structure. The assertions read only the structure, the geometry type, the coordinate reference system and the attribute schema. The overlap between the two sets is small, and everything outside the overlap can be removed without weakening any assertion. The note observes that the risky detail and the tested detail are almost disjoint.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>What the fixture carries and what the tests read</title>
  <desc>Two lists set side by side. The fixture carries exact positions, precise timestamps, rare attribute values, household or person identifiers, and the structural properties of the geometry. The assertions read only the structural properties: whether the geometry is valid, its type, the coordinate reference system, the attribute schema, and feature counts. A small overlap is marked between the two lists, covering only the structural properties. Everything outside the overlap — the positions, timestamps, rare values and identifiers — can be removed without weakening a single assertion. A closing note records that the detail making the fixture risky and the detail the tests consume are almost entirely disjoint.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">What the fixture carries</text>
    <g stroke-width="1.5" stroke="var(--accent-purple, currentColor)">
      <rect x="8" y="32" width="260" height="28" rx="5"/><rect x="8" y="66" width="260" height="28" rx="5"/>
      <rect x="8" y="100" width="260" height="28" rx="5"/><rect x="8" y="134" width="260" height="28" rx="5"/>
    </g>
    <g font-size="10" fill="currentColor">
      <text x="24" y="51">exact positions</text><text x="24" y="85">precise timestamps</text>
      <text x="24" y="119">rare attribute values</text><text x="24" y="153">household identifiers</text>
    </g>
    <rect x="292" y="32" width="216" height="130" rx="7" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="400" y="58" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">the overlap</text>
    <g font-size="10" fill="currentColor" text-anchor="middle">
      <text x="400" y="84">geometry structure</text><text x="400" y="106">type and CRS</text>
      <text x="400" y="128">attribute schema</text><text x="400" y="150">feature counts</text>
    </g>
    <text x="532" y="20" font-size="11.5" font-weight="bold" fill="currentColor">What the assertions read</text>
    <rect x="532" y="32" width="260" height="130" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="548" y="58" font-size="10" fill="currentColor">validity, adjacency, cardinality</text>
    <text x="548" y="82" font-size="10" fill="currentColor">round-trip fidelity</text>
    <text x="548" y="106" font-size="10" fill="currentColor">schema conformance</text>
    <text x="548" y="130" font-size="10" fill="currentColor">counts and totals</text>
    <text x="548" y="152" font-size="9.5" font-style="italic" fill="currentColor">none of it needs a true position</text>
    <line x1="8" y1="188" x2="792" y2="188" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="210" font-size="10.5" fill="currentColor">The detail that makes the fixture risky and the detail the tests consume are almost disjoint.</text>
    <text x="8" y="232" font-size="10.5" font-weight="bold" fill="currentColor">Everything in the left column can go without weakening a single assertion.</text>
    <text x="8" y="252" font-size="10.5" fill="currentColor">Which is why synthesis, rather than redaction, is usually the right answer.</text>
  </g>
</svg>

## Treatment reference

| Treatment | Preserves | Destroys | Use when the test asserts |
|-----------|-----------|----------|---------------------------|
| Truncate coordinate precision | Rough position, coarse topology | Sub-metre position | Format, schema, CRS handling |
| Snap to a grid cell | Cell membership, per-cell counts | Position within a cell | Aggregation and binning |
| Jitter within a radius | Statistical distribution | Individual position | Density, heat-map behaviour |
| Replace with synthetic geometry | Structure and volume only | All real position | Everything else — the default |
| Aggregate to an administrative area | Area-level totals | Point-level anything | Reporting roll-ups |

The fourth row is the default because it is the one that removes the obligation entirely rather than reducing it. A synthesised fixture is not personal data at all, so it needs no retention policy, no access control, and no answer to a deletion request.

## Step-by-step implementation

The treatments target **GeoPandas 0.14+** and **Shapely 2.x**, and run in the job that *produces* the fixture.

### Step 1 — Decide the treatment from the assertion, not from caution

Write the decision down next to the fixture, because a future reader cannot infer it and will otherwise assume the strongest.

```python
# fixtures/spec.py — one line per fixture, reviewed like code
TREATMENTS = {
    "parcels_topology": "synthetic",      # asserts adjacency only
    "density_grid":     "jitter:50m",     # asserts distribution shape
    "region_totals":    "aggregate:lsoa", # asserts roll-up arithmetic
    "format_roundtrip": "synthetic",      # asserts driver behaviour
}
```

### Step 2 — Redact the attributes, not only the geometry

Jittering a point while leaving a household identifier, a timestamp sequence, or a rare categorical value attached re-identifies just as effectively as the coordinate did.

```python
import pandas as pd

QUASI_IDENTIFIERS = ["household_id", "visit_time", "occupation"]

def redact_attributes(gdf, k: int = 5):
    out = gdf.drop(columns=[c for c in QUASI_IDENTIFIERS if c in gdf.columns])
    # Suppress categories with fewer than k members — a rare value is an identifier.
    for col in out.select_dtypes(include="object").columns:
        counts = out[col].value_counts()
        rare = counts[counts < k].index
        out.loc[out[col].isin(rare), col] = "OTHER"
    return out
```

### Step 3 — Apply the geometric treatment

Jitter must be drawn from a seeded generator so the fixture is reproducible, and the radius must exceed the precision an adversary could exploit.

```python
import numpy as np
import shapely

def jitter(gdf, radius_m: float, seed: int):
    rng = np.random.default_rng(seed)
    n = len(gdf)
    angle = rng.uniform(0, 2 * np.pi, n)
    dist = radius_m * np.sqrt(rng.uniform(0, 1, n))     # uniform over the disc
    dx, dy = dist * np.cos(angle), dist * np.sin(angle)
    out = gdf.copy()
    out["geometry"] = shapely.transform(
        gdf.geometry.values, lambda c, i=iter(zip(dx, dy)): c  # applied per feature
    )
    return out
```

### Step 4 — Do it at capture, and never write the raw data

This is the step that decides whether the whole exercise works. A redaction applied when the fixture is *read* leaves the raw data in the repository, in every clone, and in the CI cache.

```python
def build_fixture(source_query: str, out_path: str, seed: int):
    raw = read_from_secure_store(source_query)   # in memory only
    safe = jitter(redact_attributes(raw), radius_m=50, seed=seed)
    safe.to_file(out_path)                       # only the treated data is written
    del raw                                      # never persisted, never logged
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Where redaction must happen. In the late arrangement the raw extract is written to a working directory, committed, cloned by every developer and cached by CI before a redaction step runs at read time, so four copies of the untreated data exist. In the early arrangement the raw data is read into memory in the producing job, treated, and only the treated result is ever written, so no untreated copy exists anywhere downstream.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Redact at capture, not at read</title>
  <desc>Two pipelines. In the late arrangement, the raw extract is written to a working directory, committed to the repository, cloned by every developer and cached by continuous integration, and only then does a redaction step run at read time; four copies of the untreated data are marked as existing outside the redaction's reach. In the early arrangement, the producing job reads the raw data into memory, applies the attribute and geometric treatments there, and writes only the treated result, so no untreated copy exists anywhere downstream and the redaction cannot be bypassed by reading the file directly.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Redacting at read &#8212; four untreated copies already exist</text>
    <rect x="8" y="32" width="130" height="42" rx="7" stroke-width="1.4"/>
    <text x="73" y="58" text-anchor="middle" font-size="10" fill="currentColor">raw extract</text>
    <g stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)">
      <rect x="152" y="32" width="120" height="42" rx="7"/><rect x="286" y="32" width="120" height="42" rx="7"/>
      <rect x="420" y="32" width="120" height="42" rx="7"/><rect x="554" y="32" width="120" height="42" rx="7"/>
    </g>
    <g font-size="9.5" fill="currentColor" text-anchor="middle">
      <text x="212" y="58">working dir</text><text x="346" y="58">repository</text><text x="480" y="58">every clone</text><text x="614" y="58">CI cache</text>
    </g>
    <rect x="688" y="32" width="104" height="42" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="740" y="58" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">redact</text>
    <text x="8" y="98" font-size="10" fill="currentColor">the treatment runs after the data has been copied four times</text>
    <text x="8" y="140" font-size="11.5" font-weight="bold" fill="currentColor">Redacting at capture &#8212; no untreated copy is ever written</text>
    <rect x="8" y="152" width="130" height="42" rx="7" stroke-width="1.4"/>
    <text x="73" y="178" text-anchor="middle" font-size="10" fill="currentColor">raw, in memory</text>
    <rect x="152" y="152" width="150" height="42" rx="7" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="227" y="178" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">redact</text>
    <rect x="316" y="152" width="476" height="42" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="332" y="172" font-size="10" fill="currentColor">treated fixture &#8594; working dir, repository, clones, CI cache</text>
    <text x="332" y="188" font-size="9" fill="currentColor">every downstream copy is already safe</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="138" y1="173" x2="146" y2="173"/><polygon points="141,168 151,173 141,178" fill="currentColor" stroke="none"/>
      <line x1="302" y1="173" x2="310" y2="173"/><polygon points="305,168 315,173 305,178" fill="currentColor" stroke="none"/>
    </g>
    <line x1="8" y1="216" x2="792" y2="216" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="238" font-size="10.5" fill="currentColor">A redaction that runs at read time can be bypassed by reading the file directly, which is what every other tool in the pipeline does.</text>
    <text x="8" y="256" font-size="10.5" font-weight="bold" fill="currentColor">The treatment belongs in the job that produces the fixture, and the raw input must never be persisted.</text>
  </g>
</svg>

## Verify the fix

Assert that the treated fixture no longer carries what it should not:

```bash
pytest -q tests/fixtures/test_redaction.py -v
```

The checks worth having are mechanical: the quasi-identifier columns are absent, no categorical value has fewer than *k* members, and every geometry differs from its source by at least the jitter radius — the last of which requires the source, so it runs in the producing job rather than in the suite.

## Why the Combination Matters More Than Any Field

Re-identification rarely depends on one attribute. It depends on the *combination* of several that are individually unremarkable, and that is why a field-by-field review consistently under-estimates the risk of a spatial fixture.

A position accurate to a hundred metres is not identifying on its own in a city. A timestamp to the nearest hour is not identifying. An occupation is not identifying. The three together, for one person, frequently are — and the geometry contributes far more to that combination than a non-spatial dataset's fields would, because position correlates with almost everything else about a person.

The practical consequence is that redaction has to be assessed against the whole record rather than field by field. Two rules make that tractable without a formal privacy analysis.

**Apply a minimum-count rule to combinations, not just to columns.** If fewer than *k* records share a given combination of the coarsened position, the time bucket and the categorical fields, that combination is identifying regardless of how ordinary each part looks. Suppressing or generalising until every combination reaches *k* is the standard construction, and it is cheap to compute on a fixture-sized dataset.

**Reduce the number of quasi-identifying fields before reducing their precision.** Dropping a column removes its contribution to every combination at once, whereas coarsening it only weakens that contribution. For a test fixture the columns are usually droppable, because the assertions do not read them — which returns to the same observation the whole guide rests on.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How individually harmless fields combine into an identifier. A position coarsened to a hundred metres matches many thousands of people. An hour-resolution timestamp matches many thousands. An occupation matches many thousands. The intersection of the three matches one, which is why a field-by-field review under-estimates the risk. The remedy shown is a minimum-count rule applied to the combination rather than to any single column, and dropping a quasi-identifying column entirely rather than coarsening it.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Three harmless fields, one identifying combination</title>
  <desc>Three fields shown with the population each matches on its own. A position coarsened to a hundred metres matches many thousands of people in an urban area. A timestamp rounded to the hour matches many thousands. A recorded occupation matches many thousands. Their intersection is shown matching a single person, which is why reviewing each field in isolation consistently under-estimates the risk of a spatial fixture. Two remedies are given: apply a minimum-count rule to the combination rather than to any single column, and prefer dropping a quasi-identifying column outright over coarsening it, since dropping removes its contribution to every combination at once.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="34" width="220" height="52" rx="7" stroke-width="1.5"/>
    <text x="24" y="56" font-size="10.5" font-weight="bold" fill="currentColor">position &#177; 100 m</text>
    <text x="24" y="74" font-size="9.5" fill="currentColor">matches many thousands</text>
    <rect x="8" y="98" width="220" height="52" rx="7" stroke-width="1.5"/>
    <text x="24" y="120" font-size="10.5" font-weight="bold" fill="currentColor">timestamp to the hour</text>
    <text x="24" y="138" font-size="9.5" fill="currentColor">matches many thousands</text>
    <rect x="8" y="162" width="220" height="52" rx="7" stroke-width="1.5"/>
    <text x="24" y="184" font-size="10.5" font-weight="bold" fill="currentColor">occupation</text>
    <text x="24" y="202" font-size="9.5" fill="currentColor">matches many thousands</text>
    <rect x="300" y="98" width="180" height="52" rx="7" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="390" y="120" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">the intersection</text>
    <text x="390" y="138" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">matches one</text>
    <g stroke="var(--accent-purple, currentColor)" stroke-width="1.5">
      <path d="M228 60 C 268 60, 264 116, 294 116" fill="none"/><polygon points="289,111 299,116 289,121" fill="var(--accent-purple, currentColor)" stroke="none"/>
      <line x1="228" y1="124" x2="294" y2="124"/><polygon points="289,119 299,124 289,129" fill="var(--accent-purple, currentColor)" stroke="none"/>
      <path d="M228 188 C 268 188, 264 132, 294 132" fill="none"/><polygon points="289,127 299,132 289,137" fill="var(--accent-purple, currentColor)" stroke="none"/>
    </g>
    <rect x="516" y="70" width="276" height="52" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="532" y="92" font-size="10.5" font-weight="bold" fill="currentColor">min-count rule on the combination</text>
    <text x="532" y="110" font-size="9.5" fill="currentColor">generalise until every combination reaches k</text>
    <rect x="516" y="132" width="276" height="52" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="532" y="154" font-size="10.5" font-weight="bold" fill="currentColor">drop the column, do not coarsen it</text>
    <text x="532" y="172" font-size="9.5" fill="currentColor">removes its contribution to every combination</text>
    <line x1="8" y1="228" x2="792" y2="228" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="246" font-size="10.5" fill="currentColor">For a test fixture the columns are usually droppable, because no assertion reads them &#8212; which is where this guide started.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **Redacting geometry and leaving attributes.** A jittered point with a household identifier attached is not redacted. The attribute pass is the half that gets forgotten.
2. **Jitter smaller than the precision it hides.** Moving a residential point by two metres does not prevent re-identification. The radius must exceed the resolution at which the position is meaningful.
3. **A rare category acting as an identifier.** One person with an unusual occupation in a small area is identified by the combination, not by either field. Suppress categories below a threshold.
4. **Unseeded jitter.** A fixture that differs on every generation is not reproducible, so a failing test cannot be re-run against the same data. Seed it and record the seed.
5. **Redacting at read time.** The raw data reaches the repository, the clones and the cache. The treatment must run where the data is produced.
6. **Assuming aggregation is always safe.** An administrative area with very few members leaks nearly as much as a point. Apply a minimum-count rule to areas as well as to categories.

### Reviewing a redaction before it ships

A redaction is a claim, and like any other claim it benefits from being checked by somebody who did not make it. Three questions make that review quick rather than open-ended.

**What does the test actually read?** If the reviewer cannot answer from the assertions, the treatment was chosen against a general sense of caution rather than against a requirement — which usually means it is simultaneously too strong for the test and too weak for the data.

**Could the source be reconstructed?** Jitter that is applied to each feature independently can be partially reversed when the same underlying position appears in several records, because averaging the copies recovers the original. Applying a consistent offset per subject rather than per record removes that, at the cost of preserving relative structure that may itself be identifying.

**Where is the raw data now?** The answer should be "in the secure store and nowhere else". A reviewer who finds a working copy in a developer's directory has found the actual risk, and no amount of treatment applied downstream addresses it.

The review is worth attaching to the fixture rather than to a ticket, because the fixture will outlive both. A short note recording who reviewed the treatment, when, and against which assertions is what allows a future reader to trust it without repeating the analysis — and it is the same discipline that makes a provenance record worth keeping.

## Conclusion

Spatial redaction works when it is chosen against what the assertions read rather than applied uniformly, when the attributes are treated alongside the geometry, and when it happens in the job that produces the fixture rather than the one that consumes it. For most spatial tests the strongest and simplest treatment is to generate rather than derive, which removes the obligation entirely — the outcome [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) points at from the other direction.

## Related

- [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) — the parent layer and the redaction ladder this guide implements.
- [Audit Trail Schemas for Coordinate-Level Access Logs](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/audit-trail-schemas-for-coordinate-level-access-logs/) — recording who read what, when redaction is not enough.
- [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) — the generation-first alternative that avoids the obligation.
- [Fixture Versioning and Provenance](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/) — recording the derivation so the obligation travels with the fixture.
