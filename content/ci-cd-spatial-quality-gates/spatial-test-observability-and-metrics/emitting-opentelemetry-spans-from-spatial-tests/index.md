---
title: "Emitting OpenTelemetry Spans from Spatial Tests"
description: "Instrument a spatial suite with OpenTelemetry so stages, rules and engine calls are traceable — span structure that matches the pipeline, attributes that stay low-cardinality, and the sampling decision that keeps a gate fast."
slug: emitting-opentelemetry-spans-from-spatial-tests
type: article
breadcrumb: "OpenTelemetry Spans"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---
# Emitting OpenTelemetry Spans from Spatial Tests

A span is a timed, attributed record of one unit of work, and a spatial suite is full of units of work worth recording: a fixture build, a reprojection, a topology pass over a coverage, a database round trip. This guide sits beneath [spatial test observability and metrics](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/) and covers instrumenting a pytest suite with OpenTelemetry: which spans are worth creating, what attributes to attach without exploding cardinality, and how to keep the instrumentation from becoming the slowest thing in a fast gate.

The value is specific. Metrics tell you a stage got slower; a trace tells you *which part* of it did, and for spatial work the answer is frequently surprising — a suite that appears to be spending its time on geometry is often spending it on fixture I/O or on a database connection that is re-established per test.

## Root cause: a suite's cost is not where people assume

Spatial validation feels compute-bound, so the instinct when a suite slows is to look at the predicates. In practice the time is usually somewhere else: reading a fixture from disk, building a spatial index that could have been session-scoped, establishing a connection, or serialising a frame to hand to another process.

Those costs are invisible in a test-level timing report, which attributes everything to whichever test happened to trigger the work. A span tree separates them, because the fixture build is its own span with its own duration regardless of which test caused it to run.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How a test-level duration hides where the time went. A single test reported as taking four seconds is decomposed by spans into fixture read, index build, the geometry predicate itself and a database round trip. The predicate accounts for a small fraction while the index build and the fixture read dominate. A test-level report attributes all four seconds to the test, so an engineer optimising it starts on the predicate, which is the smallest component.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>One four-second test, decomposed by span</title>
  <desc>A single test whose reported duration is four seconds is broken into its constituent spans. The fixture read occupies a large share, the spatial index build occupies a larger one, the geometry predicate under test occupies only a small slice, and a database round trip accounts for the remainder. Above the decomposition, a test-level report is shown attributing the entire four seconds to the test name alone. The annotation records that an engineer working from the test-level report begins by optimising the predicate, which is the smallest of the four components, while the index build that dominates is invisible because it is a fixture rather than a test.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">What a test-level report shows</text>
    <rect x="8" y="32" width="700" height="34" rx="6" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="54" font-size="10.5" font-weight="bold" fill="currentColor">test_no_overlaps &#8212; 4.0 s</text>
    <text x="724" y="54" font-size="9.5" fill="currentColor">one number</text>
    <text x="8" y="106" font-size="11.5" font-weight="bold" fill="currentColor">What the spans show</text>
    <rect x="8" y="118" width="238" height="30" rx="5" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="138" font-size="10" fill="currentColor">fixture.read &#8212; 1.3 s</text>
    <rect x="254" y="118" width="290" height="30" rx="5" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="270" y="138" font-size="10" font-weight="bold" fill="currentColor">index.build &#8212; 1.6 s</text>
    <rect x="552" y="118" width="72" height="30" rx="5" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="562" y="138" font-size="9.5" fill="currentColor">predicate</text>
    <rect x="632" y="118" width="76" height="30" rx="5" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="642" y="138" font-size="9.5" fill="currentColor">db.query</text>
    <text x="562" y="164" font-size="9" fill="currentColor">0.4 s</text>
    <text x="642" y="164" font-size="9" fill="currentColor">0.7 s</text>
    <line x1="8" y1="196" x2="792" y2="196" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="216" font-size="10.5" fill="currentColor">Working from the top row, an engineer optimises the predicate &#8212; the smallest of the four components.</text>
    <text x="8" y="236" font-size="10.5" font-weight="bold" fill="currentColor">The index build that dominates is invisible, because it is a fixture rather than a test.</text>
    <text x="8" y="258" font-size="10.5" fill="currentColor">Session-scoping that one fixture removes more time than any change to the assertion could.</text>
  </g>
</svg>

## Span reference

| Span | Parent | Attributes worth attaching |
|------|--------|----------------------------|
| `suite.session` | root | engine versions, image digest, code revision |
| `fixture.build` | session | fixture name, generator, seed, feature count |
| `fixture.read` | session or test | format, feature count, byte size |
| `index.build` | test or fixture | index type, entry count |
| `rule.evaluate` | test | rule name, population, violations found |
| `crs.transform` | rule | source and target authority codes |
| `db.query` | rule | operation name, rows returned |

Every attribute in that column is deliberately low-cardinality. A feature identifier or a geometry never appears, for the same reason it never appears in a metric label — traces are stored, queried and retained, and an identifier turns a bounded dataset into an unbounded one.

## Step-by-step implementation

The instrumentation targets the **OpenTelemetry Python SDK** and **pytest 7+**.

### Step 1 — Start a session span and put the environment on it

The root span carries what every child inherits, which is how a trace becomes attributable without repeating the fingerprint on every span.

```python
# conftest.py
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.resources import Resource
import pytest, os, shapely, pyproj

def pytest_configure(config):
    resource = Resource.create({
        "service.name": "spatial-suite",
        "geos.version": shapely.geos_version_string,
        "proj.version": pyproj.proj_version_str,
        "vcs.revision": os.environ.get("GIT_SHA", "unknown"),
    })
    trace.set_tracer_provider(TracerProvider(resource=resource))
```

### Step 2 — Wrap the expensive fixtures, not the tests

Spans on tests duplicate what pytest already reports. Spans on the *work* are what add information.

```python
tracer = trace.get_tracer("spatial-suite")

@pytest.fixture(scope="session")
def parcels():
    with tracer.start_as_current_span("fixture.build") as span:
        gdf = build_parcels(seed=20260811)
        span.set_attribute("fixture.name", "parcels")
        span.set_attribute("fixture.features", len(gdf))
        span.set_attribute("fixture.seed", 20260811)
        return gdf
```

### Step 3 — Make each rule its own span

A rule span with the population and violation count on it is the single most useful record this instrumentation produces, because it is simultaneously a timing and a result.

```python
from contextlib import contextmanager

@contextmanager
def rule_span(name: str, population: int):
    with tracer.start_as_current_span("rule.evaluate") as span:
        span.set_attribute("rule.name", name)
        span.set_attribute("rule.population", population)
        yield span

def test_no_overlaps(parcels):
    with rule_span("topology.no_overlap", len(parcels)) as span:
        violations = find_overlaps(parcels)
        span.set_attribute("rule.violations", len(violations))
        assert not violations, f"{len(violations)} overlapping parcels"
```

Setting the violation count *before* the assertion matters: an assertion that raises still leaves the span with its attributes, so a failing run is as informative as a passing one.

### Step 4 — Decide sampling before it costs anything

Full tracing on every run of a fast gate is usually wasted — nobody looks at the trace of a green run. Sample so that the cost lands where the value is.

```python
from opentelemetry.sdk.trace.sampling import ParentBased, TraceIdRatioBased

# Trace every scheduled run; sample pre-merge runs lightly.
ratio = 1.0 if os.environ.get("CI_SCHEDULE") else 0.05
trace.set_tracer_provider(
    TracerProvider(resource=resource, sampler=ParentBased(TraceIdRatioBased(ratio)))
)
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Where tracing cost should be spent. Pre-merge runs are frequent and rarely inspected, so a low sampling ratio is appropriate and keeps the gate fast. Scheduled runs are infrequent and are the ones examined when a trend is investigated, so they are traced in full. Failed runs of any kind are traced in full regardless of sampling, because a failure is exactly when the trace is wanted. The note records that sampling is a cost decision and that failing runs must be exempt from it.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Sampling by what the trace will be used for</title>
  <desc>Three run categories with their appropriate sampling ratios. Pre-merge runs are frequent and their traces are rarely inspected, so a low sampling ratio around five per cent keeps the gate fast while still producing occasional traces for reference. Scheduled runs are infrequent and are the ones examined when someone investigates a trend, so they are traced in full. Failed runs of any category are traced in full regardless of the configured ratio, because a failure is precisely the moment a trace is wanted. A closing note frames sampling as a cost decision and stresses that failing runs must be exempted from it.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">RUN CATEGORY</text>
    <text x="272" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">SAMPLE</text>
    <text x="430" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">BECAUSE</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="38" width="250" height="52" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="60" font-size="11" font-weight="bold" fill="currentColor">Pre-merge</text>
    <text x="24" y="78" font-size="9" fill="currentColor">many per day, rarely inspected</text>
    <text x="272" y="68" font-size="11" font-weight="bold" fill="currentColor">~5%</text>
    <text x="430" y="60" font-size="10" fill="currentColor">the gate must stay fast;</text>
    <text x="430" y="78" font-size="10" fill="currentColor">a sample is enough for reference</text>
    <rect x="8" y="102" width="250" height="52" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="124" font-size="11" font-weight="bold" fill="currentColor">Scheduled</text>
    <text x="24" y="142" font-size="9" fill="currentColor">few per week, always inspected</text>
    <text x="272" y="132" font-size="11" font-weight="bold" fill="currentColor">100%</text>
    <text x="430" y="124" font-size="10" fill="currentColor">this is the run somebody opens</text>
    <text x="430" y="142" font-size="10" fill="currentColor">when investigating a trend</text>
    <rect x="8" y="166" width="250" height="52" rx="7" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="188" font-size="11" font-weight="bold" fill="currentColor">Any failing run</text>
    <text x="24" y="206" font-size="9" fill="currentColor">exempt from the ratio</text>
    <text x="272" y="196" font-size="11" font-weight="bold" fill="currentColor">100%</text>
    <text x="430" y="188" font-size="10" fill="currentColor">a failure is exactly when</text>
    <text x="430" y="206" font-size="10" fill="currentColor">the trace is wanted</text>
    <line x1="8" y1="238" x2="792" y2="238" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="258" font-size="10.5" fill="currentColor">Sampling is a cost decision, and the one category that must never be sampled away is the one people actually look at.</text>
  </g>
</svg>

## Verify the fix

Run with a console exporter and confirm the span tree has the shape you expect:

```bash
OTEL_TRACES_EXPORTER=console pytest -q tests/ -k topology
```

The output should show `fixture.build` as a sibling of the tests rather than a child of one, and each `rule.evaluate` should carry a population and a violation count. A fixture span nested inside the first test that used it means the fixture is function-scoped when it should not be — which is a finding in itself.

## Reading a trace to find the actual cost

The reason to instrument at all is the question a trace answers and a metric cannot: within one slow stage, which part is slow. Three patterns recur in spatial suites and each is recognisable from the span tree alone.

**A fixture span repeated per test** means a session-scoped resource is being rebuilt. This is the most common finding and usually the largest win, because the fix is a scope annotation rather than an algorithmic change.

**A `db.query` span whose duration exceeds its row count by orders of magnitude** means the query is not using an index — the planner could not reduce the predicate to a bounding-box test, which is the failure described in detail under [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/).

**A `crs.transform` span appearing inside a per-feature loop** means the transformer is being constructed repeatedly rather than once. Construction dominates transformation for small inputs, so this shows up as a large number of short spans whose total exceeds everything else.

None of the three is visible in a test-level timing report, and all three are obvious in a span tree after ten seconds of looking. That asymmetry is the entire argument for the instrumentation.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three span-tree shapes that identify a specific defect. A fixture span repeated once per test identifies a session-scoped resource being rebuilt, fixed by a scope annotation. A database query span whose duration is disproportionate to its row count identifies a query that could not use its index. Many short transform spans inside a loop identify a transformer being constructed per feature rather than once. Each shape is obvious in a trace and invisible in a test-level timing report.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Three recognisable span-tree shapes</title>
  <desc>Three diagnostic patterns drawn as span arrangements. The first shows an identical fixture span repeated once beneath each test, identifying a resource that should be session-scoped being rebuilt for every test; the remedy is a scope annotation. The second shows a single database query span whose length is grossly disproportionate to the small number of rows it returned, identifying a query whose predicate the planner could not reduce to an index lookup. The third shows a long run of very short transform spans nested inside a loop, identifying a transformer being constructed per feature instead of once. A closing note records that all three are obvious in a trace within seconds and none is visible in a test-level timing report.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11" font-weight="bold" fill="currentColor">Fixture repeated per test</text>
    <g stroke-width="1.4" stroke="var(--accent-amber, currentColor)">
      <rect x="20" y="30" width="80" height="16" rx="3"/><rect x="20" y="52" width="80" height="16" rx="3"/><rect x="20" y="74" width="80" height="16" rx="3"/><rect x="20" y="96" width="80" height="16" rx="3"/>
    </g>
    <g stroke-width="1.3">
      <rect x="106" y="30" width="34" height="16" rx="3"/><rect x="106" y="52" width="34" height="16" rx="3"/><rect x="106" y="74" width="34" height="16" rx="3"/><rect x="106" y="96" width="34" height="16" rx="3"/>
    </g>
    <text x="20" y="132" font-size="9.5" fill="currentColor">the same build, four times</text>
    <text x="20" y="150" font-size="9.5" font-weight="bold" fill="currentColor">&#8594; scope it to the session</text>
    <text x="276" y="18" font-size="11" font-weight="bold" fill="currentColor">Query long, rows few</text>
    <rect x="288" y="52" width="220" height="20" rx="3" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="298" y="66" font-size="9" fill="currentColor">db.query &#8212; 2.9 s</text>
    <text x="288" y="96" font-size="9.5" fill="currentColor">rows returned: 14</text>
    <text x="288" y="132" font-size="9.5" fill="currentColor">duration disproportionate to result</text>
    <text x="288" y="150" font-size="9.5" font-weight="bold" fill="currentColor">&#8594; the index was not used</text>
    <text x="556" y="18" font-size="11" font-weight="bold" fill="currentColor">Many short transforms</text>
    <g stroke-width="1.2" stroke="var(--accent-blue, currentColor)">
      <rect x="568" y="40" width="10" height="14" rx="2"/><rect x="582" y="40" width="10" height="14" rx="2"/><rect x="596" y="40" width="10" height="14" rx="2"/><rect x="610" y="40" width="10" height="14" rx="2"/>
      <rect x="624" y="40" width="10" height="14" rx="2"/><rect x="638" y="40" width="10" height="14" rx="2"/><rect x="652" y="40" width="10" height="14" rx="2"/><rect x="666" y="40" width="10" height="14" rx="2"/>
      <rect x="568" y="60" width="10" height="14" rx="2"/><rect x="582" y="60" width="10" height="14" rx="2"/><rect x="596" y="60" width="10" height="14" rx="2"/><rect x="610" y="60" width="10" height="14" rx="2"/>
      <rect x="624" y="60" width="10" height="14" rx="2"/><rect x="638" y="60" width="10" height="14" rx="2"/><rect x="652" y="60" width="10" height="14" rx="2"/><rect x="666" y="60" width="10" height="14" rx="2"/>
    </g>
    <text x="568" y="96" font-size="9.5" fill="currentColor">crs.transform &#215; 4 200</text>
    <text x="556" y="132" font-size="9.5" fill="currentColor">construction dominates transformation</text>
    <text x="556" y="150" font-size="9.5" font-weight="bold" fill="currentColor">&#8594; build the transformer once</text>
    <line x1="8" y1="200" x2="792" y2="200" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="222" font-size="10.5" fill="currentColor">All three are obvious in a trace within seconds. None of them appears in a test-level timing report, which attributes every cost to whichever test triggered it.</text>
    <text x="8" y="242" font-size="10.5" font-weight="bold" fill="currentColor">That asymmetry is the whole argument for instrumenting the work rather than the tests.</text>
  </g>
</svg>

### Connecting the suite's trace to the pipeline's

A spatial test suite usually validates a pipeline that is itself instrumented, and the two traces are far more useful joined than separate. When the suite's spans share a trace context with the pipeline run they validate, a single view shows the transformation and the assertion that checked it — which is what makes it possible to say that a rule failed because a specific upstream stage produced something unusual, rather than merely that it failed.

The mechanics are ordinary context propagation: the pipeline emits a trace identifier, the CI job passes it into the suite's environment, and the session span is created as a child of it rather than as a root. Nothing spatial about it, and it changes what questions the trace can answer.

Where the pipeline is not instrumented, a weaker link is still worth having: put the pipeline's run identifier on the session span as an attribute. It does not join the traces, but it makes them correlatable by query, which covers most of the value for a fraction of the work.

One caution about propagating context into a parallel suite. Under xdist each worker is a separate process, and a naively-shared context makes every worker's spans children of the same parent, producing a trace that is technically correct and visually unreadable. Give each worker its own child span of the session and let its work nest beneath that — the worker identifier is a low-cardinality attribute and exactly the right thing to slice by when one worker behaves differently from the others.

## Failure modes and edge cases

1. **Spans on every test.** Duplicates what the runner already reports and multiplies the trace volume for no new information. Instrument the work, not the test function.
2. **High-cardinality attributes.** A feature identifier or a WKT string on a span makes the trace store expensive and the data unqueryable. Attach counts and names; keep identifiers in logs.
3. **Instrumentation that dominates a fast gate.** Exporting synchronously on every span turns a two-minute lane into a four-minute one. Batch the export, and sample pre-merge runs.
4. **Losing the trace when the process dies.** An out-of-memory kill leaves spans unexported. A batching exporter with a short flush interval loses less, and the session span's absence is itself a signal worth alerting on.
5. **Sampling away failures.** A ratio sampler applied uniformly discards the traces that matter. Exempt failing runs explicitly.
6. **Attributes set after the assertion.** An assertion that raises skips everything after it, so a failing span carries no result attributes. Set them before the comparison.

## Conclusion

Instrumenting the work rather than the tests turns a suite from something that reports durations into something that explains them. A session span carrying the environment, fixture and rule spans carrying counts and populations, low-cardinality attributes throughout, and a sampling policy that spends the budget on scheduled and failing runs gives the diagnostic layer that [spatial test observability and metrics](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/) needs beneath its aggregate view.

## Related

- [Spatial Test Observability and Metrics](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/) — the parent layer and the metric families these spans feed.
- [Tracking Geometry Drift as a Service-Level Objective](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/tracking-geometry-drift-as-a-service-level-objective/) — the aggregate view these traces sit beneath.
- [Detecting Flaky Spatial Tests with Rerun Statistics](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/detecting-flaky-spatial-tests-with-rerun-statistics/) — using the same instrumentation to measure instability.
- [Parallelizing Spatial Tests with pytest-xdist](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/parallelizing-spatial-tests-with-pytest-xdist/) — where the repeated-fixture finding usually leads.
