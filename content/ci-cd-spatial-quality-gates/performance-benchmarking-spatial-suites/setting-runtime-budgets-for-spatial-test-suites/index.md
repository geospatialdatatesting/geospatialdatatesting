---
title: "Setting Runtime Budgets for Spatial Test Suites"
description: "Choose and enforce a runtime budget per CI lane — allocating minutes across container start, dependency restore and each check family, deciding what runs on a sample, and alerting on the trend before the budget is breached."
slug: setting-runtime-budgets-for-spatial-test-suites
type: article
breadcrumb: "Runtime Budgets"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---
# Setting Runtime Budgets for Spatial Test Suites

A runtime budget is a decision about what a lane may cost, made before the lane grows rather than after somebody complains. This guide sits beneath [performance benchmarking spatial suites](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/performance-benchmarking-spatial-suites/) and covers the practical mechanics: choosing the number from how people behave rather than from what the suite currently takes, allocating it across the stages a spatial gate actually has, deciding which checks run against a sample, and enforcing it through a trend alert instead of a per-test assertion.

The budget's purpose is not efficiency. It is to keep the pre-merge lane inside the window in which an engineer waits for the result, because a gate that is read after merging has stopped being a gate.

## Root cause: the budget is set by behaviour, not by engineering

There are three durations that matter, and none of them is a property of the code. Below roughly five minutes an engineer waits and acts on the result. Between five and fifteen they context-switch and come back. Past fifteen they start the next task, and whatever the gate says arrives as an interruption rather than as feedback.

That means the budget is chosen first and the suite fitted to it, not the other way round. A team that measures the current runtime and declares it the budget has described the status quo; a team that picks four minutes and then decides what fits has made an engineering decision with consequences.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 44 800 206" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three behavioural bands that decide a runtime budget. Below about five minutes an engineer waits for the result and acts on it, so the gate functions as feedback. Between five and fifteen minutes they context-switch and return, so the result arrives late but is still connected to the change. Past fifteen minutes they have started another task and the result arrives as an interruption. The budget is chosen from these bands and the suite fitted to it, rather than the current runtime being declared the budget.">
  <rect class="svg-bg" x="0" y="44" width="800" height="206" fill="var(--bg)"/>
  <title>Three bands, and where a gate stops working</title>
  <desc>A time axis divided into three behavioural bands. The first, below about five minutes, is labelled as the band in which an engineer waits for the result and acts on it immediately, so the gate functions as feedback. The second, between five and fifteen minutes, is labelled as the band in which the engineer context-switches to something else and returns, so the result arrives late but is still mentally connected to the change that caused it. The third, past fifteen minutes, is labelled as the band in which another task has already begun and the gate's result arrives as an interruption rather than as feedback. A note states that the budget is chosen from these bands and the suite fitted to it, rather than the current runtime being adopted as the budget.</desc>
  <g font-family="sans-serif">
    <line x1="20" y1="120" x2="780" y2="120" stroke-width="1.5"/>
    <rect x="20" y="60" width="240" height="46" rx="7" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="140" y="80" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">waits for it</text>
    <text x="140" y="98" text-anchor="middle" font-size="9.5" fill="currentColor">the gate is feedback</text>
    <rect x="268" y="60" width="250" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="393" y="80" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">context-switches, returns</text>
    <text x="393" y="98" text-anchor="middle" font-size="9.5" fill="currentColor">late, but still connected</text>
    <rect x="526" y="60" width="254" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="653" y="80" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">has started something else</text>
    <text x="653" y="98" text-anchor="middle" font-size="9.5" fill="currentColor">arrives as an interruption</text>
    <g stroke-width="1.3">
      <line x1="264" y1="114" x2="264" y2="126"/><line x1="522" y1="114" x2="522" y2="126"/>
    </g>
    <text x="264" y="142" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">~5 min</text>
    <text x="522" y="142" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">~15 min</text>
    <line x1="8" y1="176" x2="792" y2="176" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="198" font-size="10.5" fill="currentColor">Pick the band first and fit the suite to it. Measuring the current runtime and calling it the budget describes the status quo and commits to nothing.</text>
    <text x="8" y="220" font-size="10.5" font-weight="bold" fill="currentColor">The number is a product decision about engineer attention, not a property of the code.</text>
    <text x="8" y="240" font-size="10.5" fill="currentColor">Everything below is about what fits inside it once the number is chosen.</text>
  </g>
</svg>

## Allocation reference

A four-minute pre-merge budget for a spatial gate divides roughly as follows. The numbers are a starting point; the *shape* is the durable part, because it puts the cheap high-yield checks on everything and represents the expensive ones by a sample.

| Stage | Share | Runs against | Deferred to nightly |
|-------|-------|--------------|---------------------|
| Container start | ~30 s | — | Image rebuild |
| Dependency restore | ~20 s | Cached, keyed on a lockfile | Fresh resolution |
| Schema and CRS contract | ~15 s | Every feature | — |
| Geometry validity | ~60 s | Every feature | — |
| Topology rules | ~90 s | One coherent spatial subset | Full-coverage dissolve |
| Cross-format parity | ~45 s | Primary output format only | Every output format |
| Service-level checks | 0 | Nothing | Tiles, routing, joins at volume |

Two features of that table are worth stating explicitly. The cheapest checks run against **everything**, because their cost is linear and their yield is high. The expensive ones are represented by a **coherent sample** rather than omitted — coherent because a random sample of features destroys adjacency and makes topology checks meaningless.

## Step-by-step implementation

### Step 1 — Measure the current shape before changing anything

The allocation only makes sense against a measurement, and the measurement is one line per stage.

```python
# conftest.py — record per-stage duration without asserting on it
import time, json, os
from collections import defaultdict

STAGE_TIME = defaultdict(float)

def record_stage(name: str):
    class _Timer:
        def __enter__(self): self.t = time.perf_counter(); return self
        def __exit__(self, *exc): STAGE_TIME[name] += time.perf_counter() - self.t
    return _Timer()

def pytest_sessionfinish(session, exitstatus):
    Path(os.environ.get("STAGE_REPORT", "stages.json")).write_text(
        json.dumps(dict(STAGE_TIME), indent=2, sort_keys=True))
```

### Step 2 — Enforce the lane, not the test

A per-test timeout catches a hang; the lane budget catches accumulation. Both are useful and they are different mechanisms.

```yaml
      - name: Spatial gate
        timeout-minutes: 6            # a hard stop, above the 4-minute budget
        run: pytest -q -m "not slow" --timeout=60
```

The per-test timeout guards against one test hanging forever; the job timeout guards against the lane as a whole. Setting the job timeout somewhat above the budget leaves room for ordinary variance while still bounding the worst case.

### Step 3 — Alert on the trend, not on the limit

The limit fires when the lane is already unusable. The trend fires while there is time to act.

```python
def test_lane_duration_trend(recent_durations):
    """recent_durations: last 20 runs of the pre-merge lane, in seconds."""
    baseline = sorted(recent_durations[:10])[5]     # median of the older half
    recent = sorted(recent_durations[10:])[5]       # median of the newer half
    growth = (recent - baseline) / baseline
    assert growth <= 0.25, (
        f"pre-merge lane median grew {growth:.0%} over the window "
        f"({baseline:.0f}s → {recent:.0f}s) — budget is 240s"
    )
```

### Step 4 — Make the sample coherent, and say so

A topology check over a random subset is meaningless because adjacency is destroyed. Sample by tile or administrative area, and record what was sampled.

```python
@pytest.fixture(scope="session")
def coverage_subset(full_coverage, request):
    """One coherent area, not a random sample — adjacency must survive."""
    area = os.environ.get("SAMPLE_AREA", "district-07")
    subset = full_coverage[full_coverage["district"] == area]
    request.config.stash["sampled_area"] = area
    request.config.stash["sampled_features"] = len(subset)
    return subset
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why a random sample destroys a topology check while a coherent one does not. In the full coverage, parcels tile an area with shared boundaries. A random sample keeps scattered parcels that no longer touch each other, so gap and overlap checks find nothing because there is nothing adjacent left to check. A coherent sample keeps one contiguous district, so every shared boundary inside it is preserved and the checks measure what they measure at full scale. The note records that the sampled area must also be recorded, or two runs are not comparable.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Random sampling destroys adjacency; coherent sampling preserves it</title>
  <desc>Three panels of a parcel coverage. The full coverage shows parcels tiling an area with every boundary shared between neighbours. The randomly sampled version retains scattered individual parcels that no longer touch one another, so gap and overlap checks find nothing to check and report success vacuously. The coherently sampled version retains one contiguous district in which every shared boundary is preserved, so the same checks measure exactly what they would measure over the full coverage, only over less of it. A closing note records that the identity of the sampled area must itself be recorded, or two runs sampling different areas are not comparable.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11" font-weight="bold" fill="currentColor">Full coverage</text>
    <g stroke-width="1.3">
      <rect x="16" y="32" width="52" height="40"/><rect x="68" y="32" width="52" height="40"/><rect x="120" y="32" width="52" height="40"/><rect x="172" y="32" width="52" height="40"/>
      <rect x="16" y="72" width="52" height="40"/><rect x="68" y="72" width="52" height="40"/><rect x="120" y="72" width="52" height="40"/><rect x="172" y="72" width="52" height="40"/>
      <rect x="16" y="112" width="52" height="40"/><rect x="68" y="112" width="52" height="40"/><rect x="120" y="112" width="52" height="40"/><rect x="172" y="112" width="52" height="40"/>
    </g>
    <text x="16" y="176" font-size="9.5" fill="currentColor">every boundary is shared</text>
    <text x="288" y="20" font-size="11" font-weight="bold" fill="currentColor">Random sample</text>
    <g stroke-width="1.4" stroke="var(--accent-purple, currentColor)">
      <rect x="296" y="32" width="52" height="40"/><rect x="400" y="72" width="52" height="40"/><rect x="348" y="112" width="52" height="40"/><rect x="452" y="32" width="52" height="40"/>
    </g>
    <text x="296" y="176" font-size="9.5" fill="currentColor">nothing is adjacent to anything</text>
    <text x="296" y="194" font-size="9.5" font-weight="bold" fill="currentColor">gap and overlap checks pass vacuously</text>
    <text x="560" y="20" font-size="11" font-weight="bold" fill="currentColor">Coherent sample</text>
    <g stroke-width="1.4" stroke="var(--brand, currentColor)">
      <rect x="568" y="32" width="52" height="40"/><rect x="620" y="32" width="52" height="40"/><rect x="672" y="32" width="52" height="40"/>
      <rect x="568" y="72" width="52" height="40"/><rect x="620" y="72" width="52" height="40"/><rect x="672" y="72" width="52" height="40"/>
    </g>
    <text x="568" y="176" font-size="9.5" fill="currentColor">one contiguous district</text>
    <text x="568" y="194" font-size="9.5" font-weight="bold" fill="currentColor">the checks measure what they should</text>
    <line x1="8" y1="216" x2="792" y2="216" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="238" font-size="10.5" fill="currentColor">Record which area was sampled. Two runs over different districts are not comparable, and a sample that silently rotates makes the series meaningless.</text>
    <text x="8" y="256" font-size="10.5" font-weight="bold" fill="currentColor">A vacuously passing topology check is worse than a slow one &#8212; it reports coverage it does not have.</text>
  </g>
</svg>

## Verify the fix

Run the lane and confirm the stage breakdown adds up to what the budget assumed:

```bash
pytest -q -m "not slow" && jq 'to_entries | sort_by(-.value) | .[:5]' stages.json
```

The top five stages should be the ones the allocation table anticipated. A stage that dominates and is not in the table is the finding — usually a fixture that is rebuilt per test, which is the cost described under [performance benchmarking spatial suites](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/performance-benchmarking-spatial-suites/).

## When the budget cannot be met

Sometimes the suite genuinely does not fit, and there are only four honest responses. Choosing among them explicitly is much better than the default, which is to let the lane grow until somebody stops using it.

**Move a check to the scheduled tier.** The cheapest response and the one with a real cost: the check no longer gates, so a regression it would have caught reaches the default branch and is found the next morning. Acceptable for expensive checks whose failures are rare.

**Reduce the sample.** Halve the coherent subset, and record that the coverage is now smaller. This preserves the check's presence in the gate while reducing its sensitivity, which is a genuine trade and should be recorded as one.

**Make the check faster.** Usually a fixture scope or an index, and usually the right answer when the measurement has not been taken yet. It is also the response most often assumed to be impossible without measuring.

**Raise the budget.** Legitimate when the previous number was arbitrary and the behavioural band has room — moving from three minutes to four costs little. Illegitimate as a repeated response, because each increment is small and the accumulation is what puts the lane past fifteen minutes.

The one response that is not on the list is to leave the lane growing and say nothing. That is what happens by default, and it converts a gate into a report over the course of a year without anybody deciding to.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four responses when a suite does not fit its budget, with what each costs. Moving a check to the scheduled tier is cheapest and costs gate coverage, so a regression it would have caught reaches the default branch. Reducing the coherent sample keeps the check in the gate and costs sensitivity. Making the check faster costs engineering time and costs nothing else, and is the right answer when no measurement has been taken. Raising the budget costs engineer attention and is legitimate once but corrosive as a habit. Doing nothing is listed as the default that silently converts a gate into a report.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Four responses to a suite that does not fit</title>
  <desc>Four explicit responses when a suite exceeds its budget, each with its cost. Moving a check to the scheduled tier is the cheapest to implement and costs gate coverage, since a regression it would have caught now reaches the default branch and is found the following morning. Reducing the coherent sample keeps the check in the gate and costs sensitivity, which is a genuine trade that should be recorded. Making the check faster costs engineering time and nothing else, and is usually the right answer when no measurement has yet been taken. Raising the budget costs engineer attention and is legitimate as a one-off when the previous number was arbitrary, but corrosive as a repeated response. A fifth row records doing nothing as the default that silently converts a gate into a report over the course of a year.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">RESPONSE</text>
    <text x="330" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">COSTS</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="300" height="34" rx="6" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="58" font-size="10.5" font-weight="bold" fill="currentColor">move it to the scheduled tier</text>
    <text x="330" y="58" font-size="10" fill="currentColor">gate coverage &#8212; the regression reaches the branch</text>
    <rect x="8" y="80" width="300" height="34" rx="6" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="102" font-size="10.5" font-weight="bold" fill="currentColor">reduce the coherent sample</text>
    <text x="330" y="102" font-size="10" fill="currentColor">sensitivity &#8212; record it as a trade</text>
    <rect x="8" y="124" width="300" height="34" rx="6" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="24" y="146" font-size="10.5" font-weight="bold" fill="currentColor">make the check faster</text>
    <text x="330" y="146" font-size="10" fill="currentColor">engineering time &#8212; usually right if unmeasured</text>
    <rect x="8" y="168" width="300" height="34" rx="6" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="190" font-size="10.5" font-weight="bold" fill="currentColor">raise the budget</text>
    <text x="330" y="190" font-size="10" fill="currentColor">attention &#8212; fine once, corrosive as a habit</text>
    <rect x="8" y="208" width="784" height="34" rx="6" stroke-width="1.5" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="230" font-size="10.5" font-weight="bold" fill="currentColor">do nothing &#8212; the default, and the one that converts a gate into a report over a year without anyone deciding to</text>
  </g>
</svg>

### Reviewing the budget on a cadence

A budget set once and never revisited becomes either an obstacle or a fiction. A short quarterly review keeps it honest and takes about twenty minutes.

Three questions cover it. **Is the lane still inside the band?** The measurement answers this directly, and if the lane has drifted past the chosen band the review is the moment to choose one of the four responses rather than to notice a year later. **Has the allocation shifted?** A stage that was ten per cent of the budget and is now forty has changed without anyone deciding, which is worth understanding whether or not the total moved. **Is the sample still coherent and still representative?** A district chosen two years ago may no longer contain the feature types the pipeline now handles, in which case the topology check is running against something unrepresentative and reporting confidence it has not earned.

The review is also the natural place to record deliberate increases. A budget raised from three minutes to four because the suite now checks something it previously did not is a good trade, and writing that down stops a future reader from treating the step as an unexplained regression to be recovered.

## Failure modes and edge cases

1. **Per-test time assertions.** They fail on a busy runner and remove the correctness signal along with the timing one. Use a per-test timeout as a hang guard and a lane budget for accumulation.
2. **A budget on the wrong lane.** Constraining the nightly tier limits something nobody waits for while the pre-merge lane grows unwatched.
3. **A random sample for a topology check.** Adjacency is destroyed, the check passes vacuously, and the gate reports coverage it does not have.
4. **A rotating sample.** If the sampled area changes between runs, the durations and the results are both incomparable. Fix it, and change it deliberately.
5. **Ignoring the fixed costs.** Container start and dependency restore are often half the budget and are the easiest to reduce, yet optimisation effort usually goes to the checks.
6. **A job timeout equal to the budget.** Ordinary variance then fails the job. Set the hard stop above the budget and alert on the trend below it.

## Conclusion

A runtime budget is a decision about engineer attention expressed in seconds. Choosing the number from the behavioural bands, allocating it so cheap checks run against everything and expensive ones against a coherent sample, guarding hangs with a per-test timeout and accumulation with a trend alert keeps a spatial gate inside the window where it functions — which is the operational half of [performance benchmarking spatial suites](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/performance-benchmarking-spatial-suites/).

## Related

- [Performance Benchmarking Spatial Suites](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/performance-benchmarking-spatial-suites/) — the parent layer and the measurements this budget is set against.
- [Benchmarking Spatial Joins with pytest-benchmark](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/performance-benchmarking-spatial-suites/benchmarking-spatial-joins-with-pytest-benchmark/) — measuring the operation that most often breaks a budget.
- [CI/CD Spatial Quality Gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/) — the lane structure this allocation fills in.
- [Caching GDAL/PROJ Wheels in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/) — reducing the fixed costs that dominate a small budget.
