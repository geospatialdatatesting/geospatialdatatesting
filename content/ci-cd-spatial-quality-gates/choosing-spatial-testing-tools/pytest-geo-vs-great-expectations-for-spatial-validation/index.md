---
title: "pytest-geo vs Great Expectations for Spatial Validation"
description: "A head-to-head comparison of pytest with Shapely and Great Expectations for spatial validation — imperative assertions vs declarative suites, data docs, CI integration and when each is the right gate."
slug: pytest-geo-vs-great-expectations-for-spatial-validation
type: article
breadcrumb: "pytest-geo vs Great Expectations"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# pytest-geo vs Great Expectations for Spatial Validation

Both a pytest suite built on Shapely and a Great Expectations suite can enforce the same spatial contract, and teams routinely agonize over which to standardize on. This comparison sits beneath [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/) and settles the decision on the axes that actually matter in a gate: who authors and reads the rules, whether the output must be a human-readable report, how the checks integrate with CI, and how each behaves as the rule set grows. The short version — imperative pytest for developer-owned geometry logic, declarative Great Expectations for broad column contracts published to non-developers — is only useful with the reasoning behind it, which is what this page provides.

## The root difference: imperative vs declarative

pytest expresses validation as code: a function asserts a condition, and a failure is an exception with a traceback. Great Expectations expresses validation as data: a suite is a list of expectations over columns, and a failure is a structured result rendered into browsable data docs. That distinction cascades into everything else. Imperative checks are maximally flexible — any geometry predicate you can write in Shapely is one assertion away — but they are read by developers and their failures are tracebacks. Declarative expectations are more constrained but self-documenting, reviewable by a data owner who never opens the code, and they produce a report as a first-class artifact.

### Two axes, not one

Framing this as "which is better" hides the trade-off, because the two tools are strong on different axes and neither dominates. Expressiveness — how arbitrary a rule can be — favours the imperative side without limit: anything Python can compute, a test can assert. Auditability — whether a non-programmer can read the rule set, review a change to it, and receive a report from it — favours the declarative side just as decisively.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 292" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A two-axis positioning chart with expressiveness on the horizontal axis and auditability on the vertical. A pytest assertion sits far right and low: any computable rule can be expressed, but the rule set is only readable by programmers and produces no report. An expectation suite sits high and mid-left: rules are declarative JSON that a reviewer can read and that renders as a report, but only rules the framework can express. A database constraint sits low and left: least expressive and unreadable outside the schema, but absolutely enforced. The region combining high expressiveness and high auditability is marked as reachable only by using both tools together.">
  <rect class="svg-bg" x="0" y="0" width="800" height="292" fill="var(--bg)"/>
  <title>Expressiveness against auditability</title>
  <desc>A scatter chart with expressiveness increasing to the right and auditability increasing upward. A pytest assertion is plotted at high expressiveness and low auditability, annotated that any computable rule is expressible but the rule set is readable only by programmers and produces no rendered report. An expectation suite is plotted at moderate expressiveness and high auditability, annotated that the rules are declarative and reviewable and render into a report, but are limited to what the framework can express. A database constraint is plotted at low expressiveness and low auditability but marked as absolutely enforced. The upper-right quadrant, combining both strengths, is shaded and labelled as reachable only by running both tools together with shared thresholds.</desc>
  <g font-family="sans-serif">
    <line x1="70" y1="30" x2="70" y2="230" stroke-width="1.4"/>
    <line x1="70" y1="230" x2="740" y2="230" stroke-width="1.4"/>
    <text x="12" y="40" font-size="10" fill="currentColor">auditability</text>
    <text x="660" y="252" font-size="10" fill="currentColor">expressiveness</text>
    <rect x="420" y="34" width="316" height="90" rx="8" stroke-width="1.3" stroke-dasharray="5 4" stroke="var(--brand, currentColor)"/>
    <text x="578" y="60" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">reachable only with both tools</text>
    <text x="578" y="80" text-anchor="middle" font-size="9.5" fill="currentColor">suite for contracts, pytest for the rest,</text>
    <text x="578" y="96" text-anchor="middle" font-size="9.5" fill="currentColor">one shared thresholds file</text>
    <circle cx="640" cy="196" r="7" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="628" y="184" text-anchor="end" font-size="11" font-weight="bold" fill="currentColor">pytest assertion</text>
    <text x="628" y="200" text-anchor="end" font-size="9.5" fill="currentColor">any computable rule</text>
    <text x="628" y="214" text-anchor="end" font-size="9.5" fill="currentColor">readable by programmers only</text>
    <circle cx="290" cy="150" r="7" stroke-width="1.8" stroke="var(--accent-amber, currentColor)"/>
    <text x="278" y="132" text-anchor="end" font-size="11" font-weight="bold" fill="currentColor">expectation suite</text>
    <text x="278" y="148" text-anchor="end" font-size="9.5" fill="currentColor">declarative, reviewable</text>
    <text x="278" y="162" text-anchor="end" font-size="9.5" fill="currentColor">renders a report</text>
    <text x="278" y="176" text-anchor="end" font-size="9.5" fill="currentColor">framework vocabulary only</text>
    <circle cx="130" cy="206" r="7" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="146" y="202" font-size="11" font-weight="bold" fill="currentColor">database constraint</text>
    <text x="146" y="218" font-size="9.5" fill="currentColor">least expressive &#8212; and absolutely enforced</text>
    <line x1="8" y1="262" x2="792" y2="262" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="282" font-size="10.5" fill="currentColor">Neither point dominates the other. Choosing one tool means choosing which axis to give up, which is why mature estates end up with both.</text>
  </g>
</svg>

The axes also explain why the argument recurs. An engineer evaluating on expressiveness reaches an obvious conclusion; a data steward evaluating on auditability reaches the opposite one; and both are correct about the axis they weighted. Naming the axis before comparing turns a preference argument into a decision about what the organisation actually needs from this particular rule.

## Comparison reference

| Axis | pytest + Shapely | Great Expectations |
|------|------------------|--------------------|
| Rule style | Imperative assertions | Declarative expectation suite |
| Best for | Arbitrary geometry predicates | Column contracts, domains, types |
| Audience | Developers | Data owners + developers |
| Failure output | Traceback | Data docs, structured result |
| Custom geometry rules | Native (any Shapely call) | Needs a [custom expectation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/) |
| CI integration | Exit code, native | Checkpoint returns success flag |
| Overhead at small scale | Minimal | Suite + context boilerplate |

## Where pytest with Shapely wins

When the rule is a geometry predicate — "no polygon self-intersects", "every route connects end to end", "this buffer contains that point within tolerance" — pytest is the natural home, because the check is one Shapely call and lives beside the code that produces the geometry. It also wins when the rules are few and developer-owned, where the ceremony of a Great Expectations context is pure overhead.

```python
# pytest: an arbitrary geometry predicate, no framework overhead
import pytest, geopandas as gpd
from shapely import is_valid, hausdorff_distance

@pytest.mark.geometry
def test_routes_match_reference_within_tolerance():
    got = gpd.read_file("out/routes.gpkg").geometry
    ref = gpd.read_file("tests/fixtures/routes_ref.gpkg").geometry
    for g, r in zip(got, ref):
        assert is_valid(g)
        assert hausdorff_distance(g, r) <= 0.01     # metres, projected CRS
```

This is exactly the tolerance logic from [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/), expressed imperatively.

## Where Great Expectations wins

When the contract spans many columns — required fields, dtypes, value domains, CRS, null policies — and must be reviewed or consumed by people who do not read Python, Great Expectations wins by producing a declarative, self-documenting suite and a data-docs report. It shines as the shared contract between a data producer and consumer, where the expectation suite *is* the interface. Geometry-specific rules require a custom expectation, covered under [Great Expectations spatial expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/).

```python
# Great Expectations: a declarative column contract, rendered to data docs
import great_expectations as gx

ctx = gx.get_context()
batch = ctx.data_sources.pandas_default.read_dataframe(gdf)   # gdf: GeoDataFrame
batch.expect_column_values_to_not_be_null("parcel_id")
batch.expect_column_values_to_be_in_set("land_use", ["residential", "commercial"])
batch.expect_column_values_to_be_between("elevation_m", -430, 8849)
```

## Integrating each into a CI gate

Both integrate cleanly, but differently. pytest gates on its exit code — the model used throughout [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/). Great Expectations runs a checkpoint and gates on the returned `success` flag, which you convert to an exit code.

```python
# ge_gate.py — convert a checkpoint result into a gate exit code
import sys, great_expectations as gx

result = gx.get_context().run_checkpoint(checkpoint_name="parcels_contract")
sys.exit(0 if result.success else 1)
```

Many mature pipelines use both: pytest for geometry predicates and Great Expectations for the column contract, each owning the layer it fits — the anti-pattern is enforcing the *same* rule in both, which the [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/) framework warns against.

## How the choice ages

The two tools diverge more as a rule set grows than they do at the start, and the divergence runs in both directions. A pytest suite gains rules cheaply for a long time and then hits a wall of a different kind: not performance, but *legibility*. Once several hundred assertions exist, nobody can answer "what do we actually require of this dataset" without reading code, and the answer becomes tribal knowledge. An expectation suite has the opposite curve — a higher fixed cost to stand up, then near-flat marginal cost, because each new rule is a line of JSON in a file whose whole purpose is to be read.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two cost curves as the number of rules grows. The pytest curve starts at almost zero setup cost and rises gently at first, then steepens sharply once the rule set is large enough that no one can state the dataset's contract without reading code. The expectation suite curve starts higher because of the initial setup, then stays nearly flat because each additional rule is a line in a file designed to be read. The crossing point is annotated at roughly the scale where a data steward or a producing team starts asking what the dataset is required to satisfy.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>How each approach scales with rule count</title>
  <desc>A chart of total effort against the number of rules. The pytest line begins at essentially zero setup cost and rises slowly, then bends upward steeply past a marked point where the rule set has become too large to summarise without reading source. The expectation suite line begins noticeably higher because of framework setup, then remains close to flat as rules are added. The two lines cross partway along, and the crossing point is annotated as roughly where a producing team or a data steward begins asking what the dataset is required to satisfy. A note observes that the crossing arrives earlier than most teams expect.</desc>
  <g font-family="sans-serif">
    <line x1="70" y1="26" x2="70" y2="196" stroke-width="1.4"/>
    <line x1="70" y1="196" x2="750" y2="196" stroke-width="1.4"/>
    <text x="10" y="36" font-size="10" fill="currentColor">total</text>
    <text x="10" y="50" font-size="10" fill="currentColor">effort</text>
    <text x="660" y="218" font-size="10" fill="currentColor">rules</text>
    <path d="M80 190 C 200 184, 320 168, 420 140 C 500 116, 560 76, 620 34" stroke-width="2.2" stroke="var(--accent-purple, currentColor)" fill="none"/>
    <path d="M80 132 C 220 126, 400 120, 620 112" stroke-width="2.2" stroke="var(--accent-amber, currentColor)" fill="none"/>
    <text x="632" y="38" font-size="10.5" font-weight="bold" fill="currentColor">pytest</text>
    <text x="632" y="116" font-size="10.5" font-weight="bold" fill="currentColor">expectation suite</text>
    <circle cx="392" cy="128" r="6" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <line x1="392" y1="134" x2="392" y2="186" stroke-width="1.3" stroke-dasharray="4 3"/>
    <text x="392" y="234" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">the crossing</text>
    <text x="392" y="250" text-anchor="middle" font-size="9.5" fill="currentColor">someone asks what the dataset must satisfy</text>
    <text x="86" y="150" font-size="9.5" fill="currentColor">suite setup cost</text>
    <text x="86" y="186" font-size="9.5" fill="currentColor">first test is free</text>
    <line x1="8" y1="262" x2="792" y2="262" stroke-width="1" stroke-dasharray="3 3"/>
  </g>
</svg>

The crossing arrives earlier than most teams expect, and it is triggered by an organisational event rather than by a rule count — the first time a producer, an auditor, or a new consumer asks what the pipeline requires. Teams that have only pytest answer that question by exporting a summary somebody hand-maintains, which is a suite with none of the guarantees.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A hybrid arrangement in which both tools share one source of thresholds. A single versioned thresholds file is read by the expectation suite, which enforces producer-facing data contracts and renders the report, and by the pytest suite, which enforces code-owned rules and gates the merge. Neither tool contains a literal threshold. A note records that this is the only arrangement in which tightening a tolerance is a single reviewed change rather than a search across two codebases.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>One thresholds file, two enforcement tools</title>
  <desc>A single versioned thresholds file sits at the centre. An arrow runs from it to an expectation suite, which is annotated as enforcing producer-facing data contracts and producing the rendered report sent to the producing team. A second arrow runs from the same file to a pytest suite, annotated as enforcing code-owned rules and gating the merge with rich assertion messages for engineers. Both tools are marked as containing no literal thresholds of their own. A footer states that this arrangement is what makes tightening a tolerance a single reviewed change rather than a search across two codebases.</desc>
  <g font-family="sans-serif">
    <rect x="286" y="96" width="228" height="60" rx="9" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="400" y="122" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">thresholds.yaml</text>
    <text x="400" y="140" text-anchor="middle" font-size="9.5" fill="currentColor">versioned &#183; reviewed &#183; single source</text>
    <rect x="8" y="46" width="230" height="76" rx="9" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="123" y="72" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">expectation suite</text>
    <text x="24" y="92" font-size="9.5" fill="currentColor">producer-facing contracts</text>
    <text x="24" y="110" font-size="9.5" fill="currentColor">renders the report</text>
    <rect x="8" y="140" width="230" height="76" rx="9" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="123" y="166" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">pytest suite</text>
    <text x="24" y="186" font-size="9.5" fill="currentColor">code-owned rules</text>
    <text x="24" y="204" font-size="9.5" fill="currentColor">gates the merge</text>
    <rect x="562" y="46" width="230" height="76" rx="9" stroke-width="1.4"/>
    <text x="578" y="72" font-size="10.5" font-weight="bold" fill="currentColor">to the producing team</text>
    <text x="578" y="92" font-size="9.5" fill="currentColor">counts, samples, trend</text>
    <rect x="562" y="140" width="230" height="76" rx="9" stroke-width="1.4"/>
    <text x="578" y="166" font-size="10.5" font-weight="bold" fill="currentColor">to the engineer</text>
    <text x="578" y="186" font-size="9.5" fill="currentColor">rule, feature id, value vs threshold</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <path d="M286 116 C 260 116, 262 84, 244 84" fill="none"/><polygon points="249,79 239,84 249,89" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M286 136 C 260 136, 262 178, 244 178" fill="none"/><polygon points="249,173 239,178 249,183" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="238" y1="66" x2="556" y2="66"/><polygon points="551,61 561,66 551,71" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="238" y1="196" x2="556" y2="196"/><polygon points="551,191 561,196 551,201" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="232" x2="792" y2="232" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="248" font-size="10.5" fill="currentColor">Neither tool holds a literal. Tightening a tolerance becomes one reviewed change rather than a search across two codebases that may already disagree.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **Duplicating a rule in both.** The same CRS check in a pytest test and an expectation drifts over time; assign each rule to exactly one tool.
2. **Great Expectations for a single predicate.** Standing up a context and suite to assert one geometry rule is overhead a `pytest` one-liner avoids.
3. **pytest as the non-developer contract.** Burying a column contract in test code hides it from the data owner who needs to review it; that audience needs data docs.
4. **Custom expectation for a trivial geometry rule.** Writing a custom expectation to check validity, when a pytest `is_valid` assertion suffices, adds maintenance for no gain.
5. **Version-API drift.** Great Expectations changed its API across 0.15→0.18+; pin the version so the suite syntax matches the runtime, mirroring the runtime pinning in [containerized runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/).

### A migration path that does not require a rewrite

Teams that start with pytest and later need the auditability rarely have to convert anything. The rules that belong in a suite are, almost by definition, the simple column-level ones — type, domain, nullability, range — and those are quick to express declaratively from scratch. The complex geometric assertions that would be painful to convert are exactly the ones that should stay in pytest anyway.

So the migration is additive: stand up a suite covering the contract a producer needs to see, delete the pytest duplicates of those specific rules, and leave everything else alone. It takes a day, it does not touch the interesting tests, and the end state is the hybrid rather than a replacement. Attempting the opposite — expressing every geometric predicate as a custom expectation — is the version of this that consumes a sprint and produces something harder to read than what it replaced.

## Conclusion

The choice is not about capability — both can enforce most spatial rules — but about ownership and audience: pytest with Shapely for developer-owned geometry predicates, Great Expectations for broad column contracts that non-developers review as data docs. Assign each rule to the tool whose model fits it, never both, and gates stay maintainable as the rule set grows. For the full decision framework, return to [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/).

A closing caution about the comparison itself: benchmark neither on a toy rule. Both tools handle a null check identically well, and any comparison built on one tells you nothing. Evaluate on the rule you actually find hardest — usually a geometric predicate with a negotiated tolerance and a producer who needs to see the result — because that is the rule whose home determines how the rest of the estate is organised.

Whichever tool a rule lands in, record the decision beside the rule rather than in a design document nobody reads at review time.

## Related

- [Shapely vs PostGIS for In-Pipeline Topology Checks](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/shapely-vs-postgis-for-in-pipeline-topology-checks/)
- [Writing Custom Geometry Expectations in Great Expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/)
- Parent: [Choosing Spatial Testing Tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/)
