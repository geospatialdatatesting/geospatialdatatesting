---
title: "Wiring Great Expectations Checkpoints into pytest"
description: "Run a Great Expectations checkpoint as a pytest test without losing the validation report — one test per expectation, readable failures, and the boundary between data validation and code testing."
slug: wiring-great-expectations-checkpoints-into-pytest
type: article
breadcrumb: "Checkpoints into pytest"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---

# Wiring Great Expectations Checkpoints into pytest

The obvious way to run a Great Expectations checkpoint from pytest is one test that calls `checkpoint.run()` and asserts `result.success`. It works, and it throws away almost everything the checkpoint produced: a suite of forty expectations collapses to a single boolean, and the failure message names the checkpoint rather than the expectation that failed. This guide sits within [Great Expectations spatial expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/) and covers wiring the two tools together so the checkpoint's detail survives into pytest's output.

The technique is to run the checkpoint once per session and parametrise pytest over its individual results. Each expectation becomes a named test, and the failure that reaches CI says which expectation failed, on how many rows, and which rows they were.

## Root cause: one assertion discards a structured report

A validation result is a tree — checkpoint, then validation, then one result per expectation, each carrying a success flag, an unexpected count, and a sample of offending rows. Asserting on the root collapses that tree to a leaf.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two ways to surface a checkpoint result in pytest. Asserting on the checkpoint's overall success produces one test whose failure names only the checkpoint, hides how many expectations failed, and gives no offending rows. Parametrising pytest over the individual expectation results produces one named test per expectation, so the failure names the expectation, reports the unexpected count and carries example row identifiers, and unrelated expectations continue to report independently.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>One assertion versus one test per expectation</title>
  <desc>Two ways of surfacing a Great Expectations checkpoint result inside pytest are compared. In the first, a single test asserts on the checkpoint's overall success flag; its failure message names only the checkpoint, does not say how many of the expectations failed, provides no offending row identifiers, and stops at the first problem so the rest of the report is never seen. In the second, the checkpoint runs once and pytest is parametrised over the individual expectation results, so each expectation becomes a separately named test whose failure names that expectation, reports its unexpected row count, carries a sample of example row identifiers, and leaves every unrelated expectation free to report its own verdict independently.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="360" height="210" rx="10" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="188" y="52" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">assert result.success</text>
    <text x="28" y="86" font-size="10.5" fill="currentColor">1 test for 40 expectations</text>
    <text x="28" y="112" font-size="10.5" fill="currentColor">failure names the checkpoint only</text>
    <text x="28" y="138" font-size="10.5" fill="currentColor">no unexpected count</text>
    <text x="28" y="164" font-size="10.5" fill="currentColor">no offending row identifiers</text>
    <text x="28" y="190" font-size="10.5" fill="currentColor">one failure hides the other 39</text>
    <line x1="28" y1="206" x2="348" y2="206" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="28" y="228" font-size="10" font-style="italic" fill="currentColor">the report was produced, then discarded</text>
    <rect x="432" y="26" width="360" height="210" rx="10" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="612" y="52" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">parametrise over results</text>
    <text x="452" y="86" font-size="10.5" fill="currentColor">40 named tests, checkpoint runs once</text>
    <text x="452" y="112" font-size="10.5" fill="currentColor">failure names the expectation</text>
    <text x="452" y="138" font-size="10.5" fill="currentColor">unexpected count in the message</text>
    <text x="452" y="164" font-size="10.5" fill="currentColor">example row ids in the message</text>
    <text x="452" y="190" font-size="10.5" fill="currentColor">every expectation reports independently</text>
    <line x1="452" y1="206" x2="772" y2="206" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="452" y="228" font-size="10" font-style="italic" fill="currentColor">the report becomes the test output</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="368" y1="130" x2="426" y2="130"/><polygon points="421,125 431,130 421,135" fill="currentColor" stroke="none"/>
    </g>
  </g>
</svg>

## Step-by-step implementation

### Step 1 — Run the checkpoint once, in a session fixture

The checkpoint is expensive — it reads the layer and evaluates every expectation — so it must not run once per test. A session-scoped fixture runs it exactly once and hands the results to everything that follows:

```python
import pytest
import great_expectations as gx


@pytest.fixture(scope="session")
def validation_results(gpkg_path):
    """Run the spatial checkpoint once; return its per-expectation results."""
    context = gx.get_context()
    checkpoint = context.get_checkpoint("parcels_checkpoint")
    result = checkpoint.run(
        batch_request={"path": str(gpkg_path), "layer": "parcels"},
    )
    # A checkpoint may validate several batches; flatten to one list.
    flattened = []
    for validation in result.run_results.values():
        flattened.extend(validation["validation_result"].results)
    return flattened
```

Returning the flattened list rather than the raw result object is what makes the next step possible, and it keeps the checkpoint's internal structure — which changes between Great Expectations releases — confined to one function.

### Step 2 — Turn each result into a named test

pytest's parametrisation happens at collection time, before fixtures run, so the results cannot be parametrised over directly. `pytest_generate_tests` bridges the gap by running the checkpoint at collection:

```python
# conftest.py
import great_expectations as gx

_RESULTS_CACHE = {}


def _results(gpkg_path):
    if gpkg_path not in _RESULTS_CACHE:
        context = gx.get_context()
        checkpoint = context.get_checkpoint("parcels_checkpoint")
        out = checkpoint.run(batch_request={"path": str(gpkg_path),
                                            "layer": "parcels"})
        flat = []
        for validation in out.run_results.values():
            flat.extend(validation["validation_result"].results)
        _RESULTS_CACHE[gpkg_path] = flat
    return _RESULTS_CACHE[gpkg_path]


def pytest_generate_tests(metafunc):
    if "expectation_result" not in metafunc.fixturenames:
        return
    path = metafunc.config.getoption("--gpkg")
    results = _results(path)
    metafunc.parametrize(
        "expectation_result",
        results,
        ids=[_test_id(r) for r in results],
    )


def _test_id(result) -> str:
    cfg = result.expectation_config
    column = cfg.kwargs.get("column")
    name = cfg.type.removeprefix("expect_")
    return f"{column}-{name}" if column else name
```

The `ids` argument is doing the real work here. Without it, pytest labels the tests `expectation_result0` through `expectation_result39`, which is no better than the single assertion. With it, a failing run reports `test_expectation[geometry-column_geometries_to_be_valid]`, which names the problem in the test identifier itself — visible in CI summaries, in test-history dashboards, and in the flake-tracking described in [detecting flaky spatial tests](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/detecting-flaky-spatial-tests-with-rerun-statistics/).

### Step 3 — Write one assertion with a message worth reading

```python
def test_expectation(expectation_result, layer):
    r = expectation_result
    if r.success:
        return

    cfg = r.expectation_config
    unexpected = r.result.get("unexpected_count", "?")
    total = r.result.get("element_count", "?")
    sample_idx = (r.result.get("partial_unexpected_index_list") or [])[:5]
    sample_ids = list(layer.loc[sample_idx, "id"]) if sample_idx else []

    pytest.fail(
        f"{cfg.type} failed on column {cfg.kwargs.get('column')!r}: "
        f"{unexpected}/{total} rows unexpected"
        + (f"; example ids: {sample_ids}" if sample_ids else "")
        + (f"; kwargs: {cfg.kwargs}" if cfg.kwargs else ""),
        pytrace=False,
    )
```

`pytrace=False` suppresses the Python traceback, which for a data failure is pure noise — nobody investigating an invalid-geometry report needs to see the frames inside the assertion helper. What they need is the expectation name, the ratio, and five identifiers, and that is exactly what remains.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 248" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What each part of a good data-validation failure message contributes. The expectation name says which rule was broken. The column name says where. The unexpected count over the element count says how bad it is and whether it is a systemic or isolated problem. The example row identifiers give the reader somewhere to start looking. The expectation keyword arguments record the threshold that was applied, so a reader can judge whether the rule or the data is wrong. A traceback contributes nothing and is suppressed.">
  <rect class="svg-bg" x="0" y="0" width="800" height="248" fill="var(--bg)"/>
  <title>The five parts of a useful validation failure message</title>
  <desc>Each component of a well-formed data-validation failure message is listed with what it contributes to the reader. The expectation name identifies which rule was broken. The column name says where in the layer the problem is. The unexpected count relative to the total element count says how severe the problem is and whether it is systemic or isolated. A short list of example row identifiers gives the reader a concrete place to begin investigating. The expectation's keyword arguments record the threshold that was actually applied, letting a reader judge whether the data is wrong or the rule has become too strict. A Python traceback contributes nothing to any of these questions and is deliberately suppressed.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">MESSAGE PART</text>
    <text x="330" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">QUESTION IT ANSWERS</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="300" height="34" rx="6" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="58" font-size="10" fill="currentColor">expect_column_geometries_to_be_valid</text>
    <text x="330" y="58" font-size="10.5" fill="currentColor">which rule was broken</text>
    <rect x="8" y="78" width="300" height="34" rx="6" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="100" font-size="10" fill="currentColor">column &#39;geometry&#39;</text>
    <text x="330" y="100" font-size="10.5" fill="currentColor">where in the layer</text>
    <rect x="8" y="120" width="300" height="34" rx="6" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="142" font-size="10" fill="currentColor">3412/184092 rows unexpected</text>
    <text x="330" y="142" font-size="10.5" fill="currentColor">how bad &#8212; systemic or isolated</text>
    <rect x="8" y="162" width="300" height="34" rx="6" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="184" font-size="10" fill="currentColor">example ids: [8812, 8814, 9001, ...]</text>
    <text x="330" y="184" font-size="10.5" fill="currentColor">where to start looking</text>
    <rect x="8" y="204" width="300" height="34" rx="6" stroke-width="1.6"/>
    <text x="24" y="226" font-size="10" fill="currentColor">kwargs: {&#39;mostly&#39;: 0.99}</text>
    <text x="330" y="226" font-size="10.5" fill="currentColor">was the rule or the data wrong</text>
    <text x="620" y="58" font-size="10" font-style="italic" fill="currentColor">a traceback answers</text>
    <text x="620" y="78" font-size="10" font-style="italic" fill="currentColor">none of these &#8212;</text>
    <text x="620" y="98" font-size="10" font-style="italic" fill="currentColor">pass pytrace=False</text>
  </g>
</svg>

### Step 4 — Keep the validation report as an artefact

pytest output is ephemeral; the checkpoint's own Data Docs are not, and they are the thing a data owner will actually open. Write them from a session-scoped finaliser and attach the path:

```python
@pytest.fixture(scope="session", autouse=True)
def build_data_docs(request):
    yield
    context = gx.get_context()
    context.build_data_docs()
    print("\nvalidation report:",
          context.get_docs_sites_urls()[0]["site_url"])
```

Uploading that directory as a CI artefact turns a red build into something a non-engineer can investigate, which is usually the point of running Great Expectations rather than plain assertions in the first place.

## Making the results reviewable over time

A single validation run answers whether the data is acceptable today. What a team usually needs is whether it is getting better or worse, and neither pytest nor a checkpoint answers that on its own — both report a verdict and discard the number behind it.

The missing piece is small: record the unexpected fraction for every expectation on every run, keyed by expectation name and run timestamp, and append it to a file or a metrics backend. A validity rate that has been sitting at 0.4% for six months is a known characteristic of the source; the same 0.4% after three months at 0.05% is an incident, and only the history distinguishes them.

```python
def record_rates(results, sink):
    for r in results:
        total = r.result.get("element_count") or 0
        unexpected = r.result.get("unexpected_count") or 0
        if total:
            sink.write(f"{r.expectation_config.type}\t{unexpected / total:.6f}\n")
```

Writing the rate even when the expectation passed is the part that matters, and it is the part usually skipped. A number recorded only on failure produces a series with gaps exactly where the good news was, which makes the trend unreadable at precisely the moment somebody asks whether things are improving.

## Where the boundary between the two tools falls

| Check | Belongs to | Why |
|-------|-----------|-----|
| Incoming layer's schema and value ranges | Great Expectations | The audience is the data owner |
| Geometry validity rate in source data | Great Expectations | A report, not a stack trace |
| Feature count against the previous run | Great Expectations | Trend, not boolean |
| Round-trip parity across formats | pytest | Your code's behaviour |
| CRS transformation accuracy | pytest | Your code's behaviour |
| Topology rules your pipeline produces | pytest | Your code's behaviour |
| The expectations themselves work | pytest | Custom expectations are code |

The last row is easy to overlook and matters: a custom expectation is code with a metric implementation behind it, and it needs unit tests of its own. An expectation that silently returns success for every input passes every checkpoint it appears in, which is the quietest possible failure. [Writing custom geometry expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/) covers the tests those need.

## Running the checkpoint against more than one batch

Most suites start against a single file and eventually need to run against several — one GeoPackage per region, one per delivery date, or one per upstream supplier. The parametrisation above extends to that case naturally, and the extension is worth making early because retrofitting it later means changing every test identifier.

The change is to make the parametrised unit a pair of batch and expectation rather than an expectation alone. The identifier then reads `north-geometry-column_geometries_to_be_valid`, which distinguishes a supplier whose data has always been poor from one that has just regressed — a distinction the aggregated view actively hides.

Two practical constraints follow. First, the collection-time run now costs the sum of every batch's validation, so a marker or command-line option gating the whole thing stops being a nicety. Second, the number of generated tests is the product of batches and expectations, which reaches the hundreds quickly; that is fine for pytest, and it will overwhelm a CI summary view unless the identifiers are ordered batch-first so the grouping is readable.

Where batches genuinely differ in contract — one supplier legitimately lacks a column another has — resist the urge to add conditionals inside a shared suite. Separate suites per contract, each with its own name, keeps every expectation meaningful for the data it describes and keeps the failure report free of expectations that were never going to apply.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 238" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Where the checkpoint runs relative to pytest's lifecycle. The checkpoint executes during collection, before any fixture runs, because parametrisation is decided at collection time. Its per-expectation results become the parameters, so each expectation is a separately named test by the time execution begins. The consequence is that even a collect-only invocation or a run filtered to unrelated tests will execute the checkpoint, which is why it must be gated behind a marker or a command-line option.">
  <rect class="svg-bg" x="0" y="0" width="800" height="238" fill="var(--bg)"/>
  <title>The checkpoint runs at collection, not at execution</title>
  <desc>pytest's lifecycle is drawn as two phases. During collection, before any fixture has run, the checkpoint executes and its per-expectation results become the parametrisation, so by the time execution begins each expectation already exists as a separately named test. During execution, each of those tests simply reads its own result and either passes or fails with a message naming the expectation. The consequence noted alongside is that even an invocation that only collects tests, or one filtered to unrelated tests, will still execute the checkpoint, which is why it must be gated behind a marker or a command-line option rather than left to run unconditionally.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11" font-weight="bold" fill="currentColor" letter-spacing=".04em">COLLECTION</text>
    <rect x="8" y="34" width="168" height="52" rx="8" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="92" y="58" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">pytest_generate_tests</text>
    <text x="92" y="76" text-anchor="middle" font-size="9" fill="currentColor">no fixtures have run yet</text>
    <rect x="212" y="34" width="168" height="52" rx="8" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="296" y="58" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">checkpoint runs</text>
    <text x="296" y="76" text-anchor="middle" font-size="9" fill="currentColor">once, cached by path</text>
    <rect x="416" y="34" width="200" height="52" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="516" y="58" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">results become parameters</text>
    <text x="516" y="76" text-anchor="middle" font-size="9" fill="currentColor">ids name column and rule</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="176" y1="60" x2="206" y2="60"/><polygon points="201,55 211,60 201,65" fill="currentColor" stroke="none"/>
      <line x1="380" y1="60" x2="410" y2="60"/><polygon points="405,55 415,60 405,65" fill="currentColor" stroke="none"/>
      <line x1="516" y1="86" x2="516" y2="112"/><polygon points="511,107 516,117 521,107" fill="currentColor" stroke="none"/>
    </g>
    <text x="8" y="140" font-size="11" font-weight="bold" fill="currentColor" letter-spacing=".04em">EXECUTION</text>
    <rect x="416" y="124" width="200" height="52" rx="8" stroke-width="1.6"/>
    <text x="516" y="148" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">one test per expectation</text>
    <text x="516" y="166" text-anchor="middle" font-size="9" fill="currentColor">reads its own result, reports</text>
    <line x1="8" y1="194" x2="792" y2="194" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="216" font-size="10.5" fill="currentColor">Because the work happens at collection, even <tspan font-style="italic">pytest --collect-only</tspan> or a run filtered to unrelated tests will execute the checkpoint.</text>
    <text x="8" y="234" font-size="10.5" font-style="italic" fill="currentColor">Gate it behind a marker or a command-line option, or every pytest invocation pays for the validation.</text>
  </g>
</svg>

## Failure modes and edge cases

**Collection-time execution slows every pytest invocation.** `pytest_generate_tests` runs during collection, so even `pytest --collect-only` or a run filtered to unrelated tests will execute the checkpoint. Guard it on a marker or a command-line option so the spatial validation only runs when it is being asked for.

**The checkpoint result structure changes between releases.** Great Expectations reorganised its result objects substantially at 0.16 and again at 0.18. Confine access to one adapter function, as `_results` does, so a version bump is one edit rather than forty.

**Skipping is not the same as passing.** A checkpoint that finds no batch — wrong path, missing layer — can return success with zero validations. Assert that the flattened result list is non-empty before parametrising, or an entire suite silently evaporates.

**Parametrised tests share the fixture, so failures are not independent in cost.** If the checkpoint itself raises, every parametrised test errors identically and the report is forty copies of one message. Catch the checkpoint failure at collection and emit a single explicit error instead.

**Data Docs write to disk on every run.** Under `pytest-xdist`, several workers will build docs concurrently into the same directory. Build them from the controlling process only — gate on `PYTEST_XDIST_WORKER` being unset — or the last writer wins non-deterministically.

## Conclusion

Run the checkpoint once at collection, parametrise pytest over the individual expectation results with identifiers that name column and rule, and make the failure message carry the unexpected ratio, example identifiers, and the kwargs that were applied. Keep the Data Docs as a build artefact for the audience who will not read CI logs, and keep the two tools' responsibilities separate: data validation reports on what arrived, pytest asserts on what your code did.

## Related

- [Great Expectations Spatial Expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/) — the parent strategy this fits into
- [Building a Spatial Expectation Suite for GeoPackages](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/building-a-spatial-expectation-suite-for-geopackages/) — the suite this checkpoint runs
- [Writing Custom Geometry Expectations in Great Expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/) — the expectations themselves
- [pytest-geo vs Great Expectations for Spatial Validation](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/pytest-geo-vs-great-expectations-for-spatial-validation/) — choosing which tool owns which check
- [Gating Pull Requests with pytest-geo in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/gating-pull-requests-with-pytest-geo-in-github-actions/) — where the combined suite runs
