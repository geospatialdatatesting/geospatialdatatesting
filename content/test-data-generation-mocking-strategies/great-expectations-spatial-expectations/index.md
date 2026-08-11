---
title: "Great Expectations Spatial Expectations"
description: "Apply Great Expectations to geospatial data — declarative suites for CRS, schema and geometry contracts, custom column-map expectations for validity and topology, checkpoints as CI gates and published data docs."
slug: great-expectations-spatial-expectations
type: guide
breadcrumb: "Great Expectations Spatial Expectations"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Great Expectations Spatial Expectations

Great Expectations gives spatial teams a declarative way to express a data contract — a suite of expectations over columns that validates, documents and reports in one artifact. This body of work sits within [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) and covers how to bend a tabular validation framework to geospatial data: expressing CRS, schema and domain rules as built-in expectations, writing custom expectations for the genuinely spatial checks (validity, topology, coordinate bounds) that no built-in covers, and wiring a checkpoint into CI so the suite becomes a gate. The reason this needs its own treatment is that Great Expectations has no native concept of a geometry column; making it validate spatial data well is a matter of knowing which rules map onto built-ins and which require the custom-expectation path detailed in [writing custom geometry expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/).

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 240" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How a spatial Great Expectations suite is built. A GeoDataFrame is the input. Its non-geometry columns map to built-in expectations for schema, domain and CRS. Its geometry column requires custom expectations for validity, bounds and topology. Both feed one expectation suite, which a checkpoint runs to produce a pass or fail result and published data docs.">
  <rect class="svg-bg" x="0" y="0" width="780" height="240" fill="var(--bg)"/>
  <title>Composing a spatial expectation suite from built-in and custom expectations</title>
  <desc>A GeoDataFrame input splits into two paths. Non-geometry columns map to built-in expectations for schema, domain and CRS. The geometry column maps to custom expectations for validity, bounds and topology. Both paths feed a single expectation suite; a checkpoint runs it, producing a pass/fail result and data docs.</desc>
  <g font-family="sans-serif">
    <rect x="20" y="96" width="120" height="48" rx="8" stroke-width="1.5"/>
    <text x="80" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">GeoDataFrame</text>
    <text x="80" y="132" text-anchor="middle" font-size="9.5" fill="currentColor">the batch</text>
    <rect x="200" y="40" width="200" height="52" rx="8" stroke-width="1.4"/>
    <text x="300" y="62" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Built-in expectations</text>
    <text x="300" y="79" text-anchor="middle" font-size="9.5" fill="currentColor">schema · domain · CRS</text>
    <rect x="200" y="148" width="200" height="52" rx="8" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="300" y="170" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Custom expectations</text>
    <text x="300" y="187" text-anchor="middle" font-size="9.5" fill="currentColor">validity · bounds · topology</text>
    <rect x="456" y="94" width="150" height="52" rx="8" stroke-width="1.5"/>
    <text x="531" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Expectation suite</text>
    <text x="531" y="132" text-anchor="middle" font-size="9.5" fill="currentColor">one contract</text>
    <rect x="654" y="94" width="112" height="52" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="710" y="114" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Checkpoint</text>
    <text x="710" y="131" text-anchor="middle" font-size="9.5" fill="currentColor">gate + data docs</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="140" y1="112" x2="198" y2="70"/><polygon points="193,66 200,66 197,74" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="140" y1="128" x2="198" y2="170"/><polygon points="193,166 200,174 192,173" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="400" y1="66" x2="454" y2="108"/><polygon points="449,104 456,112 448,111" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="400" y1="174" x2="454" y2="132"/><polygon points="449,128 456,127 453,135" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="606" y1="120" x2="652" y2="120"/><polygon points="647,115 657,120 647,125" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
  </g>
</svg>

The split in that diagram is the whole design: everything non-geometric is a built-in expectation, and everything genuinely spatial is a custom one. The sections below cover both halves, plus the checkpoint that turns the suite into a gate. Whether to reach for Great Expectations at all — versus plain pytest — is the subject of the [pytest-geo vs Great Expectations](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/pytest-geo-vs-great-expectations-for-spatial-validation/) comparison.

## Expectation Coverage Reference

| Rule | Expectation | Built-in or custom |
|------|-------------|--------------------|
| Required field present | `expect_column_to_exist` | Built-in |
| Value domain | `expect_column_values_to_be_in_set` | Built-in |
| Numeric range | `expect_column_values_to_be_between` | Built-in |
| Non-null geometry | `expect_column_values_to_not_be_null` | Built-in (on WKT column) |
| Declared CRS matches | custom `expect_crs_to_be` | Custom |
| Geometry validity | custom `expect_geometry_to_be_valid` | Custom |
| Within bounds | custom `expect_geometry_within_bbox` | Custom |
| No self-overlap | custom, batch-level | Custom |

## Built-In Expectations on the Attribute Columns

The attribute layer of a spatial contract — required fields, dtypes, value domains, numeric ranges — maps directly onto built-in expectations, because those columns are ordinary tabular data. Represent geometry as a WKT or WKB column and even a non-null geometry check becomes a built-in. This is the same attribute-contract discipline as [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/), expressed declaratively.

```python
import great_expectations as gx

ctx = gx.get_context()
batch = ctx.data_sources.pandas_default.read_dataframe(df)   # df has a wkt column
batch.expect_column_to_exist("parcel_id")
batch.expect_column_values_to_not_be_null("wkt")
batch.expect_column_values_to_be_in_set("land_use", ["residential", "commercial"])
batch.expect_column_values_to_be_between("elevation_m", -430, 8849)
```

## Custom Expectations for the Geometry Column

The genuinely spatial rules — is the geometry valid, does it fall inside an expected bounding box, is its CRS the declared one — have no built-in, so they require a custom column-map expectation that parses the WKT and applies a Shapely predicate per row. The full mechanics of subclassing and registering one are in [writing custom geometry expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/); the shape is a per-value function returning a boolean.

```python
from shapely import from_wkt, is_valid

def _is_valid_wkt(value: str) -> bool:
    try:
        return bool(is_valid(from_wkt(value)))
    except Exception:
        return False       # unparseable WKT fails the expectation, never raises
```

## Deciding What Belongs in a Suite at All

Great Expectations is a data-quality tool, and a spatial pipeline has quality concerns that belong in three different places. Putting all of them in a suite produces a slow, brittle artefact that duplicates the test suite; putting none of them there wastes the one tool that produces a report a data steward can read.

The dividing line is **who acts on the failure**. An expectation should exist when the answer is "the team that produces the data" and when the finding is about *this batch* rather than about the code. A pytest assertion should exist when the answer is "the engineer who changed the code". A constraint should exist when the answer is "nobody — it must simply be impossible".

| Concern | Belongs in | Because |
|---------|-----------|---------|
| Attribute domain, nullability, ranges | Expectation suite | Producer acts; the result is a per-batch report |
| Feature counts within expected bounds | Expectation suite | Detects a truncated or doubled load |
| Geometry validity across a batch | Expectation suite via a custom expectation | Producer acts; the fraction matters |
| Tolerance arithmetic in your transform | pytest | Engineer acts; nothing to do with the batch |
| Predicate selection and CRS handling | pytest | A code property, constant across batches |
| Uniqueness of a primary key | Database constraint | Must be impossible, not merely detected |
| No two parcels overlap | Database constraint or topology check | A set property, not a column property |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three destinations for a spatial quality concern, chosen by who acts on the failure. If the producing team acts and the finding is about this batch, it belongs in an expectation suite that yields a per-batch report. If the engineer who changed the code acts and the property is constant across batches, it belongs in a pytest assertion in the merge gate. If nobody should act because the situation must be impossible, it belongs in a database constraint that rejects the write. A note warns that putting a code property into a suite makes it run once per batch forever, and putting a batch property into pytest makes it depend on whichever fixture happened to be loaded.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Choosing between a suite, a test and a constraint</title>
  <desc>A single question — who acts on the failure — branches three ways. The producing team acting on a per-batch finding leads to an expectation suite, whose output is a validation report attached to the batch. The engineer who changed the code acting on a property that is constant across batches leads to a pytest assertion in the pre-merge gate. Nobody acting, because the state must be impossible, leads to a database constraint that rejects the write outright. Two warnings are recorded: a code property placed in a suite runs needlessly on every batch forever, and a batch property placed in pytest becomes dependent on whichever fixture happens to be loaded.</desc>
  <g font-family="sans-serif">
    <rect x="268" y="16" width="264" height="46" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="400" y="45" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Who acts on the failure?</text>
    <rect x="8" y="106" width="242" height="82" rx="9" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="129" y="132" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">The producing team</text>
    <text x="129" y="152" text-anchor="middle" font-size="9.5" fill="currentColor">finding is about this batch</text>
    <text x="129" y="172" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">&#8594; expectation suite</text>
    <rect x="278" y="106" width="244" height="82" rx="9" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="400" y="132" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">The engineer who changed code</text>
    <text x="400" y="152" text-anchor="middle" font-size="9.5" fill="currentColor">property is constant across batches</text>
    <text x="400" y="172" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">&#8594; pytest, in the merge gate</text>
    <rect x="550" y="106" width="242" height="82" rx="9" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="671" y="132" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Nobody — make it impossible</text>
    <text x="671" y="152" text-anchor="middle" font-size="9.5" fill="currentColor">the state must never exist</text>
    <text x="671" y="172" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">&#8594; database constraint</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M300 62 C 240 62, 190 84, 150 100" fill="none"/><polygon points="145,94 156,98 147,106" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="400" y1="62" x2="400" y2="100"/><polygon points="395,94 405,94 400,104" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M500 62 C 560 62, 610 84, 650 100" fill="none"/><polygon points="653,106 644,98 655,94" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="214" x2="792" y2="214" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="234" font-size="10.5" fill="currentColor">Misplacing it in either direction has a cost: a code property in a suite runs on every batch forever for no new information,</text>
    <text x="8" y="252" font-size="10.5" fill="currentColor">and a batch property in pytest becomes a statement about whichever fixture happened to be loaded that day.</text>
  </g>
</svg>

The middle column is where most of the confusion sits, and one test settles it: **would this assertion give a different answer on a different batch of data?** If no, it is about the code and belongs in pytest. If yes, it is about the data and belongs in a suite. Geometry validity is the interesting case, because it is genuinely both — the *rule* is a code property, but the *fraction of features that violate it* is a batch property, which is why validity usually appears as a custom expectation reporting an unexpected fraction rather than as a pass/fail assertion.

## How a Suite Earns Its Keep Over Time

The value of a suite is not the first run; it is the twentieth, when the validation results form a series. Three uses emerge that no assertion-based approach provides.

**Trend detection.** The unexpected fraction for a rule is a time series. A rule at a steady 0.4 per cent that jumps to 3 per cent has detected an upstream change even though the threshold — set at 5 per cent — was never breached. Alerting on the *change* rather than only on the threshold catches problems days earlier.

**Negotiation with producers.** A report showing exactly which rules a batch violated, with counts and samples, is a document two teams can work from. "Your data is bad" starts an argument; "4.1 per cent of features have a null `surface_type`, against a contract of 1 per cent, sample attached" starts a fix.

**Onboarding a new source.** Pointing an existing suite at a new dataset produces an immediate, structured account of how that dataset differs from what the pipeline expects. That is a day-one gap analysis for free, and it is far more reliable than reading a specification the producer wrote about their own data.

None of these survive if the validation results are discarded after each run. Persisting them — even as JSON in object storage keyed by batch and suite version — is the cheap step that converts a checking tool into a monitoring one.

## Checkpoints as CI Gates

A suite becomes a gate when a checkpoint runs it and returns a `success` flag you convert to an exit code — the integration model from [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/). The same run publishes data docs, so a failure is both a red gate and a browsable report a data owner can read.

```python
import sys, great_expectations as gx

result = gx.get_context().run_checkpoint(checkpoint_name="parcels_spatial")
sys.exit(0 if result.success else 1)      # non-zero blocks the merge
```

## Pipeline Integration

Pin the Great Expectations version alongside the spatial stack — its API shifted across 0.15→0.18+, so an unpinned upgrade can break suite syntax exactly like an unpinned GEOS breaks a predicate, the concern the [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) work formalizes. Run the checkpoint in the same job that runs the rest of the spatial gate, and treat the generated data docs as an artifact so failures are reviewable without re-running.

## Keeping the Gate Fast Enough to Keep

A checkpoint that takes twenty minutes will be moved to a nightly schedule, and a nightly gate does not block anything. Three techniques keep the pre-merge checkpoint in the range where it stays a gate.

**Split by cost, not by subject.** Column-level rules over a batch are cheap and run on everything. Geometry-level rules are expensive and run on a sample pre-merge and the full batch nightly. Splitting the suite in two along that line, rather than by "attributes" versus "geometry", is what keeps the fast one fast as the schema grows.

**Push the predicate to the store where possible.** A suite executing against a database backend can express most column rules as SQL that the engine evaluates over an index, rather than pulling the batch into memory first. The difference on a multi-million-row table is minutes against seconds, and the rules read identically.

**Sample deterministically, and say so.** When a rule runs against a subset, the sample must be reproducible from the batch identifier, and the report must record that it was a sample and how large. An undocumented sample produces the worst of both worlds: a result nobody trusts and a runtime nobody understands.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Splitting one expectation suite into a fast pre-merge checkpoint and a full nightly checkpoint. The fast checkpoint runs column rules over the whole batch, pushed down to the store, plus geometry rules over a deterministic sample, and completes in seconds so it can block a merge. The nightly checkpoint runs every rule over the full batch and completes in minutes, feeding the trend series. An arrow shows a rule graduating from nightly to pre-merge once it has been made cheap enough, and the note records that the split is by cost rather than by subject.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>One suite, two checkpoints, split by cost</title>
  <desc>A single expectation suite feeds two checkpoints. The pre-merge checkpoint runs column rules across the entire batch with the predicates pushed down to the store, plus geometry rules across a deterministic sample, completing in seconds and therefore able to block a merge. The nightly checkpoint runs every rule against the full batch, completing in minutes, and its results feed the trend series used for alerting on change. An arrow from the nightly checkpoint back to the pre-merge one marks a rule graduating once it has been made cheap enough to run on every change. A footer states that the split is by evaluation cost rather than by subject matter.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="90" width="150" height="60" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="114" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">One suite</text>
    <text x="83" y="132" text-anchor="middle" font-size="9.5" fill="currentColor">versioned JSON</text>
    <rect x="242" y="26" width="310" height="72" rx="9" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="397" y="50" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Pre-merge checkpoint &#183; seconds</text>
    <text x="258" y="70" font-size="9.5" fill="currentColor">column rules &#183; full batch &#183; pushed down to the store</text>
    <text x="258" y="88" font-size="9.5" fill="currentColor">geometry rules &#183; deterministic sample, size recorded</text>
    <rect x="242" y="142" width="310" height="72" rx="9" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="397" y="166" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Nightly checkpoint &#183; minutes</text>
    <text x="258" y="186" font-size="9.5" fill="currentColor">every rule &#183; full batch &#183; no sampling</text>
    <text x="258" y="204" font-size="9.5" fill="currentColor">results persisted &#8594; the trend series</text>
    <rect x="596" y="26" width="196" height="72" rx="9" stroke-width="1.4"/>
    <text x="612" y="50" font-size="10.5" font-weight="bold" fill="currentColor">can block a merge</text>
    <text x="612" y="70" font-size="9.5" fill="currentColor">fast enough to stay a gate</text>
    <rect x="596" y="142" width="196" height="72" rx="9" stroke-width="1.4"/>
    <text x="612" y="166" font-size="10.5" font-weight="bold" fill="currentColor">alerts on change</text>
    <text x="612" y="186" font-size="9.5" fill="currentColor">not only on the threshold</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M158 108 C 200 108, 200 62, 236 62" fill="none"/><polygon points="231,57 241,62 231,67" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M158 132 C 200 132, 200 178, 236 178" fill="none"/><polygon points="231,173 241,178 231,183" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="552" y1="62" x2="590" y2="62"/><polygon points="585,57 595,62 585,67" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="552" y1="178" x2="590" y2="178"/><polygon points="585,173 595,178 585,183" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <path d="M232 150 C 200 150, 208 106, 236 100" fill="none" stroke-width="1.4" stroke-dasharray="5 4"/>
    <polygon points="231,104 241,98 240,109" fill="currentColor" stroke="none"/>
    <text x="150" y="238" font-size="10" fill="currentColor">a rule graduates once it is cheap enough</text>
    <text x="480" y="238" font-size="10.5" font-weight="bold" fill="currentColor">Split by cost, never by subject.</text>
  </g>
</svg>

## Frequently Asked Questions

### Do we need a data context, or can suites be built in code?

Both work, and the choice is about who edits them. A file-based context gives you suites as reviewable JSON, generated documentation, and a place to persist validation results — which is most of the value for a team with a data steward. Building suites in code is simpler for a pipeline whose rules are derived from a schema anyway, and avoids a directory structure nobody else touches. What you lose is the artefact a non-programmer can read, so decide on that basis rather than on ergonomics.

### How do expectations coexist with the pytest suite without duplicating rules?

By keeping them on opposite sides of the batch-versus-code line and sharing the *values* rather than the rules. Thresholds live in one versioned configuration file that both read, so a tolerance is defined once. The rules themselves should not overlap: if a rule appears in both places, one of the two is testing the wrong thing, and it is almost always the pytest copy asserting on a fixture that happens to satisfy a data contract.

### What is the right batch size for validation?

The unit your pipeline actually produces — one delivery, one partition, one day. Validating a smaller slice produces fractions that swing wildly and trend badly; validating an accumulation of several deliveries hides which one was bad. Matching the batch to the delivery also makes the result attributable, which is the property that lets you send the report to a producer.

### Should a failed checkpoint block the pipeline or quarantine the batch?

Quarantine, in almost every case. Blocking leaves the pipeline stopped and the data unavailable, which turns a quality problem into an availability incident; quarantining routes the batch aside, keeps yesterday's good data serving, and gives a human the artefact to look at. Reserve outright blocking for the small set of failures where serving stale data is safer than serving nothing.

### How much of the suite should be generated from the schema?

As much as is mechanical — type, nullability, column presence, and any enumeration the schema already declares. Regenerating those on every schema change keeps them accurate at no cost. Everything that encodes judgement, particularly tolerated fractions and value ranges derived from domain knowledge, stays hand-written, and the two should live in separate files so a regeneration can never overwrite a decision.

## Reading a Validation Result Well

The structured result is the artefact this whole approach exists to produce, and getting value from it is a skill worth stating explicitly. Four fields carry almost all of the signal.

**The unexpected fraction**, not the boolean. A rule that failed at 0.02 per cent and a rule that failed at 40 per cent are different problems with different owners, and the pass/fail flag flattens them into the same thing.

**The unexpected sample.** A handful of actual offending values usually identifies the cause outright — a single upstream system emitting a legacy code, a batch where one municipality used a different convention. Reading the sample is nearly always faster than reasoning about the rule.

**The element count.** A rule evaluated against far fewer rows than expected means the batch was truncated, or a filter upstream removed more than intended, and that is often a bigger problem than the rule's own result.

**The suite and expectation version.** Without it, comparing today's result against last month's compares two different questions, and the trend that looked like improving data quality may just be a loosened threshold.

A report that surfaces those four for every failing rule turns validation output into something a producer can act on without a conversation. One that shows only a list of red rule names produces a meeting instead.

## Common Failure Modes and Gotchas

1. **Expecting a geometry built-in to exist.** There is no `expect_column_values_to_be_valid_geometry`; validity, bounds and topology all require custom expectations.
2. **Custom expectation that raises on bad input.** A per-value function must return `False` on unparseable WKT, not raise, or one malformed row aborts the whole suite.
3. **Unpinned framework version.** A minor Great Expectations upgrade can change the suite API; pin it so the syntax matches the runtime.
4. **CRS checked as a string.** Comparing `crs` as text (`"EPSG:3857"` vs `"epsg:3857"`) gives false failures; normalize to the authority code before asserting.
5. **Batch-level topology as a column-map.** No-overlap is a relationship across rows, not a per-value check; implement it as a batch-level expectation, not a column-map one.

### Where the suite lives in the repository

Treat the suite directory as source, not as generated output. It belongs beside the pipeline code, in review, with the same branch protection — because a change to a threshold is a change to what the system accepts, and reviewing it is the only moment anyone will notice a loosened rule. Storing suites in an object bucket that the pipeline reads at runtime removes that review step entirely, and the predictable result is a set of thresholds nobody remembers agreeing to.

The validation *results*, by contrast, are genuinely generated output and belong in storage rather than in the repository. Keeping the two apart — definitions in git, results in a bucket keyed by batch — is what makes the trend queryable without turning the repository into a data store.

A related discipline is to keep the number of suites small. One suite per dataset, versioned, is manageable; one per pipeline stage multiplies quickly and leaves nobody able to say which rules a given batch was actually checked against. Where different stages genuinely need different rules, express that as separate checkpoints referencing the same suite rather than as separate suites.

## Conclusion

Making Great Expectations validate spatial data is a clean division of labour: built-in expectations for the attribute columns, custom column-map and batch-level expectations for the geometry, and a checkpoint that turns the whole suite into a CI gate with published data docs. Built this way, a spatial contract is enforced, documented and reviewable in one artifact. For the data-generation context this sits in, return to [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/).

One organisational note worth stating: give each suite a named owner, recorded in the suite metadata rather than in a wiki. A suite without an owner accumulates rules nobody can explain, and the first time one fires unexpectedly the whole file gets disabled because there is no one to ask whether the rule was right. Naming an owner costs a line and is the difference between a suite that is maintained and one that is merely present.

## Related Pages

- [Building a Spatial Expectation Suite for GeoPackages](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/building-a-spatial-expectation-suite-for-geopackages/)
- [Wiring Great Expectations Checkpoints into pytest](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/wiring-great-expectations-checkpoints-into-pytest/)
- [Writing Custom Geometry Expectations in Great Expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/)
- [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/)
- [pytest-geo vs Great Expectations for Spatial Validation](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/pytest-geo-vs-great-expectations-for-spatial-validation/)
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/)
- Parent: [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/)
