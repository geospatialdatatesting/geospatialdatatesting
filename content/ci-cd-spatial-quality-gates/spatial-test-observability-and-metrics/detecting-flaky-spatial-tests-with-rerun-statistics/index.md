---
title: "Detecting Flaky Spatial Tests with Rerun Statistics"
description: "Measure spatial test instability instead of retrying it away — recording rerun outcomes, separating ordering and engine causes from genuine timing flakiness, and a quarantine policy that keeps a suite trustworthy."
slug: detecting-flaky-spatial-tests-with-rerun-statistics
type: article
breadcrumb: "Flaky Spatial Tests"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---
# Detecting Flaky Spatial Tests with Rerun Statistics

A flaky test passes and fails against unchanged code and unchanged data. This guide sits beneath [spatial test observability and metrics](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/) and treats flakiness as a measurable property rather than an annoyance to be retried away: recording rerun outcomes as a metric, separating the causes that are specific to spatial work from ordinary timing instability, and running a quarantine policy that keeps the suite's verdict meaningful while the cause is found.

Spatial suites are unusually prone to a specific kind of flakiness, and it is not the timing kind. The dominant causes are **result ordering** and **engine version**, and neither is fixed by a retry — a retry simply reruns until the ordering happens to be the one the assertion expected, which converts a deterministic bug into an intermittent one.

## Root cause: retrying hides the signal it was meant to manage

An automatic retry is attractive because it removes an immediate obstruction. It also destroys the information that would have identified the cause, and it does so silently: the second run's success replaces the first run's failure, and nothing records that a failure happened at all.

The consequence compounds. A suite with retries enabled reports a pass rate that is not the pass rate of any individual run, so the trend is invisible; a test that fails one run in three looks identical to one that has never failed. By the time the instability is bad enough to survive the retries, it has usually been present for months.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What a retry policy hides. Across ten runs a test fails on three attempts and passes on the retry each time. With retries reported as a single outcome the suite records ten passes and the instability is invisible. With each attempt recorded the same runs produce a first-attempt pass rate of seventy per cent, which is a measurable series that can be trended and alerted on. The note records that the retry removed the obstruction and the information at the same time.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Ten runs, reported two ways</title>
  <desc>Ten consecutive runs of a test that fails on its first attempt three times and passes on the retry each time. In the upper strip, where only the final outcome is recorded, all ten runs appear as passes and the instability is entirely invisible. In the lower strip, where every attempt is recorded, the three first-attempt failures are visible and yield a first-attempt pass rate of seventy per cent, which can be trended over time and alerted on. A closing note records that the retry removed the obstruction and the diagnostic information in the same action.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Final outcome only</text>
    <g stroke-width="1.5" stroke="var(--brand, currentColor)">
      <circle cx="60" cy="52" r="10"/><circle cx="130" cy="52" r="10"/><circle cx="200" cy="52" r="10"/><circle cx="270" cy="52" r="10"/><circle cx="340" cy="52" r="10"/>
      <circle cx="410" cy="52" r="10"/><circle cx="480" cy="52" r="10"/><circle cx="550" cy="52" r="10"/><circle cx="620" cy="52" r="10"/><circle cx="690" cy="52" r="10"/>
    </g>
    <text x="8" y="88" font-size="10.5" font-weight="bold" fill="currentColor">10 / 10 pass &#8212; nothing to see</text>
    <text x="8" y="132" font-size="11.5" font-weight="bold" fill="currentColor">Every attempt recorded</text>
    <g stroke-width="1.5" stroke="var(--brand, currentColor)">
      <circle cx="60" cy="164" r="10"/><circle cx="200" cy="164" r="10"/><circle cx="270" cy="164" r="10"/><circle cx="410" cy="164" r="10"/>
      <circle cx="480" cy="164" r="10"/><circle cx="620" cy="164" r="10"/><circle cx="690" cy="164" r="10"/>
    </g>
    <g stroke-width="1.8" stroke="var(--accent-purple, currentColor)">
      <circle cx="130" cy="164" r="10"/><circle cx="340" cy="164" r="10"/><circle cx="550" cy="164" r="10"/>
    </g>
    <g font-size="9" fill="currentColor" text-anchor="middle">
      <text x="130" y="190">retried</text><text x="340" y="190">retried</text><text x="550" y="190">retried</text>
    </g>
    <text x="8" y="216" font-size="10.5" font-weight="bold" fill="currentColor">first-attempt pass rate 70% &#8212; a series that can be trended and alerted on</text>
    <line x1="8" y1="236" x2="792" y2="236" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="258" font-size="10.5" fill="currentColor">The retry removed the obstruction and the information in the same action. Recording the attempt costs nothing and keeps the second.</text>
  </g>
</svg>

## Cause reference

| Cause | Signature | Retry helps? | Fix |
|-------|-----------|-------------|-----|
| Result ordering | Fails on set comparison; passes when sorted | Only by accident | Compare sets, or sort by a stable key |
| Engine version | Fails on one runner image, passes on another | No | Pin the engine; assert the version |
| Shared state under parallelism | Fails only with `-n > 1`; moves between workers | Masks it | Per-worker schema, per-worker temp path |
| Missing grid file | Fails on a subset of runners consistently | No | Guard at start-up |
| Timing or resource | Fails under load; passes when the runner is idle | Yes, genuinely | Raise the timeout, or reduce the work |
| Unseeded randomness | Fails unpredictably, never reproduces | Masks it | Seed the generator; record the seed |

Only one row in that table is a case where a retry is a legitimate remedy rather than a concealment, and it is the least common in spatial suites.

## Step-by-step implementation

The instrumentation targets **pytest 7+** with a rerun plugin, and records rather than hides.

### Step 1 — Record every attempt, not the final outcome

The report hook fires per attempt, which is exactly the granularity needed.

```python
# conftest.py
import json, os
from collections import defaultdict

ATTEMPTS = defaultdict(list)

def pytest_runtest_logreport(report):
    if report.when == "call":
        ATTEMPTS[report.nodeid].append("pass" if report.passed else "fail")

def pytest_sessionfinish(session, exitstatus):
    unstable = {nid: outcomes for nid, outcomes in ATTEMPTS.items()
                if len(set(outcomes)) > 1}
    Path(os.environ.get("FLAKE_REPORT", "flakes.json")).write_text(
        json.dumps({"unstable": unstable, "total": len(ATTEMPTS)}, indent=2)
    )
```

A node whose attempt list contains both outcomes is unstable by definition — no heuristics, no thresholds.

### Step 2 — Attach the environment to every record

Flakiness that correlates with a runner image or an engine version is not flakiness at all, and the correlation is only visible if the fingerprint is recorded alongside.

```python
import shapely, pyproj

def environment_fingerprint() -> dict:
    return {
        "geos": shapely.geos_version_string,
        "proj": pyproj.proj_version_str,
        "image": os.environ.get("IMAGE_DIGEST", "unknown"),
        "workers": os.environ.get("PYTEST_XDIST_WORKER_COUNT", "1"),
    }
```

### Step 3 — Reproduce before quarantining

The three spatial causes are all deterministic given the right conditions, so a reproduction attempt is short and usually conclusive.

```bash
# Ordering: does it pass when the result is sorted?
pytest -q tests/test_join.py::test_cardinality -p no:randomly

# Parallelism: does it only fail with workers?
pytest -q tests/test_join.py::test_cardinality            # serial
pytest -q tests/test_join.py::test_cardinality -n 4        # parallel

# Engine: does it pass on the pinned image and fail on the candidate?
docker run --rm -v "$PWD:/w" -w /w gis-test:pinned pytest -q tests/test_join.py
```

### Step 4 — Quarantine with an expiry, not indefinitely

A quarantined test that never leaves quarantine is a deleted test with extra steps. Attach an owner and a date.

```python
import pytest

@pytest.mark.quarantine(owner="mapping-platform", until="2026-09-30",
                        reason="ordering under xdist; see INC-4812")
def test_join_cardinality(parcels, zones):
    ...
```

A collection hook that fails the run when a quarantine marker's date has passed is what makes the expiry real rather than decorative.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A triage path for an unstable spatial test. First ask whether it fails only under parallel execution; if so the cause is shared state and the fix is per-worker isolation. Otherwise ask whether it fails only on certain runner images; if so the cause is the engine or a missing grid file and the fix is pinning. Otherwise ask whether it passes when the result is sorted; if so the cause is result ordering and the fix is to compare sets. Only if all three are no is the cause timing, which is the single case where a retry is a legitimate remedy.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Three questions before considering a retry</title>
  <desc>A triage sequence for an unstable spatial test. The first question asks whether the failure occurs only when the suite runs in parallel; a yes identifies shared state between workers and the remedy is per-worker schemas and temporary paths. The second asks whether the failure correlates with particular runner images; a yes identifies an engine version difference or a missing datum grid file and the remedy is pinning plus a start-up guard. The third asks whether the test passes when the result set is sorted before comparison; a yes identifies result-ordering dependence and the remedy is to compare sets or sort by a stable key. Only when all three answers are no is the cause genuine timing or resource pressure, which is the one case where an automatic retry is a legitimate remedy rather than a concealment.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="330" height="46" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="50" font-size="11" font-weight="bold" fill="currentColor">1 &#183; Fails only with -n &gt; 1?</text>
    <text x="24" y="66" font-size="9" fill="currentColor">run it serially and compare</text>
    <rect x="382" y="30" width="410" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="398" y="50" font-size="10.5" font-weight="bold" fill="currentColor">yes &#8594; shared state between workers</text>
    <text x="398" y="66" font-size="9" fill="currentColor">per-worker schema and temp path; a retry masks it</text>
    <rect x="8" y="90" width="330" height="46" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="110" font-size="11" font-weight="bold" fill="currentColor">2 &#183; Correlates with a runner image?</text>
    <text x="24" y="126" font-size="9" fill="currentColor">group the attempts by image digest</text>
    <rect x="382" y="90" width="410" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="398" y="110" font-size="10.5" font-weight="bold" fill="currentColor">yes &#8594; engine version or a missing grid</text>
    <text x="398" y="126" font-size="9" fill="currentColor">pin the engine; guard the grid at start-up</text>
    <rect x="8" y="150" width="330" height="46" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="170" font-size="11" font-weight="bold" fill="currentColor">3 &#183; Passes when the result is sorted?</text>
    <text x="24" y="186" font-size="9" fill="currentColor">compare sets instead of sequences</text>
    <rect x="382" y="150" width="410" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="398" y="170" font-size="10.5" font-weight="bold" fill="currentColor">yes &#8594; result ordering</text>
    <text x="398" y="186" font-size="9" fill="currentColor">no ORDER BY guaranteed what the assertion assumed</text>
    <rect x="8" y="210" width="784" height="46" rx="7" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="230" font-size="11" font-weight="bold" fill="currentColor">All three no &#8594; genuine timing or resource pressure &#8212; the one case where a retry is a remedy rather than a concealment.</text>
    <text x="24" y="248" font-size="9.5" fill="currentColor">In spatial suites this is the least common of the four, which is why an automatic retry is the wrong default here.</text>
  </g>
</svg>

## Verify the fix

Run the suite repeatedly against unchanged input and confirm the report is empty:

```bash
for i in $(seq 1 10); do pytest -q tests/ -p no:randomly; done; jq '.unstable | keys' flakes.json
```

Ten identical runs producing an empty unstable list is weak evidence; ten runs with `-n 4` producing an empty list is much stronger, because parallelism is where the spatial causes surface. Running both is the cheap version of a stability check.

## A quarantine policy that keeps the suite honest

Quarantine exists so that one unstable test does not block everybody while its cause is found. It becomes corrosive when it is used as a disposal route, and three rules prevent that.

**Quarantine excludes from the gate, not from the run.** The test still executes and still records attempts; it simply does not fail the build. That preserves the very data needed to diagnose it, which a skip destroys.

**Every quarantine has an owner and a date.** Without both it is permanent. A collection-time check that fails the run when a date has passed is what converts the date from a comment into a commitment.

**The quarantine list is reviewed, and its length is a metric.** A list that grows quarter over quarter is a suite losing coverage, and the number is the honest summary of that. Watching it alongside the pass rate keeps the trade-off visible.

The complementary practice is worth stating: a test that has been stable for a long period and then becomes unstable is far more likely to indicate a real change than one that has always been marginal. Recording *when* instability began — which the attempt series gives free — separates the two, and the first case usually points at the environment or an upstream input rather than at the test.

### Measuring the suite, not only the tests

Individual test stability is the obvious metric and not the most useful one. Two suite-level numbers say more about whether the gate can be trusted, and both fall out of the same attempt records.

**First-attempt suite pass rate.** The fraction of runs in which every test passed on its first attempt. This is the number that describes what an engineer actually experiences, and it degrades long before any individual test looks bad — twenty tests each failing one run in fifty produces a suite that fails roughly one run in three.

**Time lost to instability.** Attempts multiplied by their duration, summed over a period. Expressed in hours per month it converts a vague irritation into a figure that can be weighed against the effort of fixing the cause, which is usually the argument that gets the work scheduled.

Both are worth putting next to the pass rate on whatever page the team already looks at. The second in particular changes conversations: "the suite is a bit flaky" is easy to defer, and "instability cost eleven engineer-hours last month" is not.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How individually rare instability compounds into a frequently failing suite. Twenty tests each failing one run in fifty look individually stable, but the probability that at least one fails is about one run in three, so the suite appears unreliable while no single test does. The suite-level first-attempt pass rate is therefore the number that describes what an engineer experiences, and it degrades long before any individual test looks bad enough to investigate.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Individually rare, collectively frequent</title>
  <desc>A comparison between per-test and suite-level instability. Twenty tests are shown, each failing approximately one run in fifty, which individually looks stable enough that none would be investigated. The combined probability that at least one of them fails in a given run is calculated at roughly one in three, so the suite as a whole appears unreliable while no single test does. The conclusion drawn is that the suite-level first-attempt pass rate is the number describing what an engineer actually experiences, and it degrades well before any individual test's rate looks bad enough to prompt action.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Twenty tests, each failing ~1 run in 50</text>
    <g stroke-width="1.3">
      <rect x="8" y="32" width="34" height="20" rx="3"/><rect x="48" y="32" width="34" height="20" rx="3"/><rect x="88" y="32" width="34" height="20" rx="3"/><rect x="128" y="32" width="34" height="20" rx="3"/>
      <rect x="168" y="32" width="34" height="20" rx="3"/><rect x="208" y="32" width="34" height="20" rx="3"/><rect x="248" y="32" width="34" height="20" rx="3"/><rect x="288" y="32" width="34" height="20" rx="3"/>
      <rect x="328" y="32" width="34" height="20" rx="3"/><rect x="368" y="32" width="34" height="20" rx="3"/><rect x="408" y="32" width="34" height="20" rx="3"/><rect x="448" y="32" width="34" height="20" rx="3"/>
      <rect x="488" y="32" width="34" height="20" rx="3"/><rect x="528" y="32" width="34" height="20" rx="3"/><rect x="568" y="32" width="34" height="20" rx="3"/><rect x="608" y="32" width="34" height="20" rx="3"/>
      <rect x="648" y="32" width="34" height="20" rx="3"/><rect x="688" y="32" width="34" height="20" rx="3"/><rect x="728" y="32" width="34" height="20" rx="3"/><rect x="768" y="32" width="24" height="20" rx="3"/>
    </g>
    <text x="8" y="76" font-size="10.5" fill="currentColor">individually: 98% pass rate each &#8212; none looks worth investigating</text>
    <rect x="8" y="102" width="480" height="52" rx="8" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="124" font-size="11.5" font-weight="bold" fill="currentColor">collectively: the suite passes first-attempt ~67% of runs</text>
    <text x="24" y="142" font-size="10" fill="currentColor">roughly one run in three needs a retry, and nobody can say which test to blame</text>
    <rect x="512" y="102" width="280" height="52" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="528" y="124" font-size="10.5" font-weight="bold" fill="currentColor">the number to watch</text>
    <text x="528" y="142" font-size="9.5" fill="currentColor">suite first-attempt pass rate</text>
    <line x1="8" y1="180" x2="792" y2="180" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="202" font-size="10.5" fill="currentColor">Per-test rates stay comfortable while the suite becomes unusable, which is why per-test thresholds never trigger the work.</text>
    <text x="8" y="224" font-size="10.5" font-weight="bold" fill="currentColor">The suite-level rate is what an engineer experiences, and it is the one that justifies fixing anything.</text>
    <text x="8" y="244" font-size="10.5" fill="currentColor">It is also trivially derived from the same attempt records the per-test rates come from.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **Retries enabled by default.** Every spatial cause is concealed and the pass rate becomes meaningless. If retries are used at all, record the attempts and alert on the first-attempt rate.
2. **Randomised test order without a recorded seed.** Order-dependent failures become unreproducible. Randomise deliberately, print the seed, and make it settable.
3. **Quarantine implemented as skip.** A skipped test records nothing, so the cause is never diagnosed and the test is silently dead.
4. **Judging stability from a serial run.** Most spatial flakiness only appears under parallelism. A stability check that never runs with workers proves very little.
5. **Attributing engine flakiness to timing.** A failure that correlates with an image digest is deterministic; treating it as timing produces a retry policy that fails one run in three forever.
6. **No expiry on the quarantine.** The list becomes the place tests go to be forgotten, and the suite's coverage declines invisibly.

## Conclusion

Flakiness in a spatial suite is usually deterministic behaviour observed through a non-deterministic lens — an ordering, an engine, a shared resource — and a retry converts it from a diagnosable bug into a permanent tax. Recording every attempt with its environment fingerprint, triaging through the three spatial causes before reaching for timing, and quarantining with an owner and an expiry keeps the suite's verdict meaningful, which is what [spatial test observability and metrics](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/) is for.

## Related

- [Spatial Test Observability and Metrics](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/) — the parent layer and the absence alert that catches a quarantined rule.
- [Parallelizing Spatial Tests with pytest-xdist](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/parallelizing-spatial-tests-with-pytest-xdist/) — the shared-resource causes in detail.
- [R-tree vs GiST Index Performance in Test Environments](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/rtree-vs-gist-index-performance-in-test-environments/) — why result ordering differs between index types.
- [Containerized GIS Test Runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) — pinning the engine that the image-correlated cause points at.
