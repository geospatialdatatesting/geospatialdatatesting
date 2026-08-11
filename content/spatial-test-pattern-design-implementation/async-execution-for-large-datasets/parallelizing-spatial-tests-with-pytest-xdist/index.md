---
title: "Parallelizing Spatial Tests with pytest-xdist"
description: "Cut spatial suite wall-clock with pytest-xdist — worker-safe fixtures, partitioning large geometry collections across workers, avoiding GEOS thread contention and keeping spatial results deterministic under parallelism."
slug: parallelizing-spatial-tests-with-pytest-xdist
type: article
breadcrumb: "Parallelizing with pytest-xdist"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Parallelizing Spatial Tests with pytest-xdist

Spatial suites are slow because geometry operations are CPU-bound, and the cheapest way to reclaim wall-clock is to run them across cores with pytest-xdist. This guide sits beneath [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) and shows how to parallelize a spatial suite without introducing the flakiness that naïve parallelism causes: worker-safe fixtures, partitioning a large geometry collection so each worker validates a disjoint slice, avoiding double-threading between xdist and GEOS, and keeping results deterministic when the order tests complete is no longer fixed. The distinction from async execution is that xdist parallelizes across *processes* for CPU-bound geometry work, where `asyncio` parallelizes I/O within one process — they solve different halves of the "large dataset" problem.

## Why naïve parallelism makes spatial tests flaky

Three things break when you add `-n auto` to a spatial suite that was written serially. Shared mutable fixtures — a single database, a temp file, a cached GeoDataFrame — become race conditions when multiple workers touch them at once. Result ordering stops being stable, so any assertion that relied on the incidental order of a spatial join now fails intermittently. And CPU oversubscription appears when xdist launches one worker per core while GEOS or a NumPy backend also spawns threads, so the machine thrashes and the suite gets slower, not faster. Fixing all three is what makes parallelism a speedup rather than a new source of flakes.

### The three resources that collide first

Parallel spatial tests do not fail randomly — they fail on the same three shared resources, in the same order, and each has a different remedy. Recognising which one you are hitting from the symptom saves an afternoon of bisecting worker counts.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 288" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three shared resources that break parallel spatial tests, with the symptom and remedy for each. A shared database schema causes tests to see each other's rows, producing failures that move between workers on each run; the remedy is a schema or database per worker keyed on the worker identifier. A shared temporary output path causes truncated or interleaved files and driver errors on write; the remedy is a temporary directory per worker. Thread oversubscription happens when each worker's numerical library spawns as many threads as there are cores, so eight workers request sixty-four threads on an eight-core runner; the symptom is a suite that slows down as workers are added, and the remedy is to pin the thread-count environment variables to one before the workers start.">
  <rect class="svg-bg" x="0" y="0" width="820" height="288" fill="var(--bg)"/>
  <title>Shared schema, shared temp path, oversubscribed threads</title>
  <desc>Three cards. The first, shared database schema, has the symptom that tests observe rows created by other workers so failures move between workers between runs; the remedy is a schema or database named for the worker identifier. The second, shared temporary output path, has the symptom of truncated or interleaved files and driver write errors; the remedy is a per-worker temporary directory. The third, thread oversubscription, explains that each worker's numerical libraries default to one thread per core, so eight workers on an eight-core machine request sixty-four threads; the symptom is throughput falling as workers are added, and the remedy is to set the thread-count environment variables to one before workers are spawned. A footer notes that the first two produce wrong results while the third only produces slow ones, so the third is the easiest to misread.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="260" height="196" rx="9" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="138" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">1 · Shared schema</text>
    <text x="24" y="80" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">SYMPTOM</text>
    <text x="24" y="98" font-size="10" fill="currentColor">workers see each other&#8217;s rows</text>
    <text x="24" y="114" font-size="10" fill="currentColor">the failing test moves each run</text>
    <text x="24" y="142" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">REMEDY</text>
    <text x="24" y="160" font-size="10" fill="currentColor">one schema per worker,</text>
    <text x="24" y="176" font-size="10" fill="currentColor">named from the worker id</text>
    <text x="24" y="202" font-size="10" font-style="italic" fill="currentColor">gives wrong results</text>
    <rect x="284" y="26" width="260" height="196" rx="9" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="414" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">2 · Shared temp path</text>
    <text x="300" y="80" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">SYMPTOM</text>
    <text x="300" y="98" font-size="10" fill="currentColor">truncated or interleaved files</text>
    <text x="300" y="114" font-size="10" fill="currentColor">driver errors on write</text>
    <text x="300" y="142" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">REMEDY</text>
    <text x="300" y="160" font-size="10" fill="currentColor">tmp_path per worker;</text>
    <text x="300" y="176" font-size="10" fill="currentColor">never a fixed filename</text>
    <text x="300" y="202" font-size="10" font-style="italic" fill="currentColor">gives wrong results</text>
    <rect x="560" y="26" width="252" height="196" rx="9" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="686" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">3 · Thread oversubscription</text>
    <text x="576" y="80" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">SYMPTOM</text>
    <text x="576" y="98" font-size="10" fill="currentColor">8 workers &#215; 8 threads = 64</text>
    <text x="576" y="114" font-size="10" fill="currentColor">throughput falls as -n rises</text>
    <text x="576" y="142" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">REMEDY</text>
    <text x="576" y="160" font-size="10" fill="currentColor">pin thread env vars to 1</text>
    <text x="576" y="176" font-size="10" fill="currentColor">before workers spawn</text>
    <text x="576" y="202" font-size="10" font-style="italic" fill="currentColor">gives slow results</text>
    <line x1="8" y1="244" x2="812" y2="244" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="264" font-size="10.5" fill="currentColor">The first two corrupt correctness; the third only costs time — which is why it survives longest, quietly cancelling the speed-up parallelism was added for.</text>
  </g>
</svg>

The third resource deserves emphasis because it is the one that hides. Every worker process independently initialises NumPy, and through it whatever BLAS implementation is installed, which by default sizes its thread pool to the machine's core count. On an eight-core runner with `-n 8` that is sixty-four threads contending for eight cores, and the result is a suite that gets *slower* with more workers while every test still passes. Setting the thread-count environment variables to one before the workers spawn — in the process that launches pytest, not in a fixture, because the libraries read them at import time — restores linear scaling.

## Configuration reference

| Concern | Serial default | xdist-safe form |
|---------|----------------|-----------------|
| Worker count | 1 | `-n auto` (or pinned `-n 4`) |
| Shared DB | one schema | per-worker schema via `worker_id` |
| Temp files | fixed path | `tmp_path_factory` per worker |
| Geometry partition | whole set | slice by `worker_id` hash |
| GEOS threads | implicit | `OMP_NUM_THREADS=1` to avoid oversubscription |
| Result order | insertion | explicit sort before assert |

## Step-by-step implementation

The pattern targets **pytest 7+**, **pytest-xdist 3+**, **GeoPandas 0.14+**, and keeps every worker isolated.

### Step 1 — Isolate shared resources by worker

The `worker_id` fixture that xdist injects is the key to isolation: give each worker its own database schema and temp directory so nothing is shared.

```python
# conftest.py
import pytest

@pytest.fixture(scope="session")
def db_schema(worker_id):
    # worker_id is "master" when serial, "gw0"/"gw1"/... under xdist
    return f"test_{worker_id}"

@pytest.fixture
def work_dir(tmp_path_factory, worker_id):
    return tmp_path_factory.mktemp(f"geo_{worker_id}")
```

### Step 2 — Partition the geometry collection

For a large validation over one collection, slice it deterministically by worker so each row is validated exactly once and no work is duplicated.

```python
import os, geopandas as gpd

def worker_slice(gdf: gpd.GeoDataFrame, worker_id: str) -> gpd.GeoDataFrame:
    n = int(os.environ.get("PYTEST_XDIST_WORKER_COUNT", "1"))
    if worker_id == "master" or n <= 1:
        return gdf
    k = int(worker_id.removeprefix("gw"))
    return gdf.iloc[k::n]          # every n-th row, offset by worker index
```

### Step 3 — Prevent thread oversubscription

Pin the geometry engine to one thread per worker so xdist's process parallelism and GEOS/NumPy thread parallelism do not multiply.

```bash
OMP_NUM_THREADS=1 pytest -n auto -m "not slow"
```

### Step 4 — Keep assertions order-independent

Because tests now finish in nondeterministic order, any assertion over a joined or grouped result must impose an explicit sort first — the same determinism rule the [spatial assertion types](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) work insists on.

```python
def test_join_is_deterministic(points, zones):
    joined = gpd.sjoin(points, zones, predicate="within").sort_index()
    assert list(joined["index_right"]) == expected
```

## Choosing a distribution mode for spatial work

`pytest-xdist` offers several ways to hand tests to workers, and the default is a poor fit for spatial suites. The reason is fixture cost: building a spatial index, loading a projection grid, or standing up a database is expensive per worker, and a scheduler that scatters related tests across all workers forces every worker to pay that cost.

| Mode | How tests are assigned | Fixture cost | Right for spatial suites when |
|------|------------------------|--------------|-------------------------------|
| `--dist load` | Next free worker takes the next test | Every worker builds every session fixture | Tests are independent and fixtures are cheap |
| `--dist loadfile` | All tests in a file go to one worker | Module fixtures built once per file | The usual best default — fixtures are per-module |
| `--dist loadscope` | All tests in a class or module scope go together | Scope fixtures built once | Fixtures are class-scoped and heavy |
| `--dist loadgroup` | Tests marked into the same group go together | You control the grouping explicitly | A shared resource spans several files |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 264" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Comparison of two xdist distribution modes on a suite whose fixture is an expensive spatial index. Under load distribution the tests of one file are scattered across four workers, so all four build the index and the total fixture cost is four times the base. Under loadfile distribution each file goes to a single worker, so the index is built once per worker per file and the fixture cost stays at one times the base per file. A note observes that the difference grows with the number of workers, so the default mode gets worse exactly as the machine gets bigger.">
  <rect class="svg-bg" x="0" y="0" width="820" height="264" fill="var(--bg)"/>
  <title>Fixture cost under load versus loadfile distribution</title>
  <desc>Two panels. In the load panel, four tests from one file are shown assigned to four different workers, and each worker carries its own copy of the expensive spatial index fixture, giving four index builds. In the loadfile panel, the same four tests are all assigned to a single worker which builds the index once, while other workers handle other files. A caption records that the gap widens as the worker count rises, so the default scheduler degrades precisely on the larger machines where parallelism was supposed to help.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">--dist load — index built 4&#215;</text>
    <g stroke-width="1.4">
      <rect x="8" y="30" width="88" height="66" rx="7"/>
      <rect x="104" y="30" width="88" height="66" rx="7"/>
      <rect x="200" y="30" width="88" height="66" rx="7"/>
      <rect x="296" y="30" width="88" height="66" rx="7"/>
    </g>
    <g font-size="9.5" fill="currentColor">
      <text x="52" y="48" text-anchor="middle">worker 0</text>
      <text x="148" y="48" text-anchor="middle">worker 1</text>
      <text x="244" y="48" text-anchor="middle">worker 2</text>
      <text x="340" y="48" text-anchor="middle">worker 3</text>
    </g>
    <g stroke="var(--accent-amber, currentColor)" stroke-width="1.5">
      <rect x="18" y="58" width="68" height="16" rx="4"/>
      <rect x="114" y="58" width="68" height="16" rx="4"/>
      <rect x="210" y="58" width="68" height="16" rx="4"/>
      <rect x="306" y="58" width="68" height="16" rx="4"/>
    </g>
    <g font-size="8.5" fill="currentColor">
      <text x="52" y="70" text-anchor="middle">index build</text>
      <text x="148" y="70" text-anchor="middle">index build</text>
      <text x="244" y="70" text-anchor="middle">index build</text>
      <text x="340" y="70" text-anchor="middle">index build</text>
    </g>
    <g font-size="9" fill="currentColor">
      <text x="52" y="90" text-anchor="middle">test_a</text>
      <text x="148" y="90" text-anchor="middle">test_b</text>
      <text x="244" y="90" text-anchor="middle">test_c</text>
      <text x="340" y="90" text-anchor="middle">test_d</text>
    </g>
    <text x="8" y="122" font-size="11" font-weight="bold" fill="currentColor">fixture cost = 4 &#215; base</text>
    <text x="440" y="18" font-size="11.5" font-weight="bold" fill="currentColor">--dist loadfile — index built 1&#215;</text>
    <g stroke-width="1.4">
      <rect x="440" y="30" width="88" height="66" rx="7" stroke="var(--brand, currentColor)"/>
      <rect x="536" y="30" width="88" height="66" rx="7"/>
      <rect x="632" y="30" width="88" height="66" rx="7"/>
      <rect x="728" y="30" width="84" height="66" rx="7"/>
    </g>
    <g font-size="9.5" fill="currentColor">
      <text x="484" y="48" text-anchor="middle">worker 0</text>
      <text x="580" y="48" text-anchor="middle">worker 1</text>
      <text x="676" y="48" text-anchor="middle">worker 2</text>
      <text x="770" y="48" text-anchor="middle">worker 3</text>
    </g>
    <rect x="450" y="58" width="68" height="16" rx="4" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <text x="484" y="70" text-anchor="middle" font-size="8.5" fill="currentColor">index build</text>
    <text x="484" y="90" text-anchor="middle" font-size="9" fill="currentColor">test_a b c d</text>
    <g font-size="9" fill="currentColor">
      <text x="580" y="90" text-anchor="middle">other file</text>
      <text x="676" y="90" text-anchor="middle">other file</text>
      <text x="770" y="90" text-anchor="middle">other file</text>
    </g>
    <text x="440" y="122" font-size="11" font-weight="bold" fill="currentColor">fixture cost = 1 &#215; base per file</text>
    <line x1="8" y1="150" x2="812" y2="150" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="172" font-size="10.5" fill="currentColor">The gap widens with the worker count, so the default scheduler degrades exactly on the larger machines where parallelism was meant to pay off.</text>
    <text x="8" y="196" font-size="10.5" fill="currentColor">Rule of thumb: if a session or module fixture takes longer than a test, the scheduler — not the worker count — is what limits the suite.</text>
    <text x="8" y="220" font-size="10.5" fill="currentColor">Measure it directly with --durations and compare the fixture setup line against the slowest test before adding workers.</text>
  </g>
</svg>

There is a second, subtler reason to prefer file-level distribution in spatial suites: **determinism of failure attribution**. Under the default scheduler, which worker runs which test changes between runs depending on timing, so a test that fails because of a leaked resource fails in a different place each time and looks like flakiness. Pinning tests to workers by file makes the assignment stable, which turns an intermittent mystery into a reproducible failure — and reproducibility is worth more than the last few per cent of load balance.

## Verification pattern

Confirm the speedup is real and the suite is still deterministic by running it serially and in parallel and comparing outcomes — same pass count, lower wall-clock.

```bash
pytest -q -m "not slow"                 # serial baseline
OMP_NUM_THREADS=1 pytest -q -n auto -m "not slow"   # parallel: same result, faster
```

If the parallel run reports different failures than the serial run, an unisolated fixture or an order-dependent assertion is leaking — fix it before trusting the parallel gate.

### Knowing when to stop adding workers

Parallelism has a ceiling set by whichever resource saturates first, and adding workers past it makes the suite slower rather than faster. For spatial suites that resource is almost never the CPU — it is memory, because each worker holds its own copy of the geometry it is testing.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Suite wall-clock time plotted against worker count, showing where parallelism stops helping. Time falls steeply from one to four workers, flattens between four and six, and rises again past six as memory pressure forces swapping and the container approaches its limit. A dashed line marks the memory ceiling crossed at seven workers. The useful worker count is annotated as the point where the curve flattens, not the core count.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Wall-clock against worker count, with the memory ceiling</title>
  <desc>A curve of total suite duration versus number of xdist workers. Duration drops sharply from one to four workers as work is spread out, flattens between four and six as the fixed fixture cost begins to dominate, and then climbs from seven workers onward as combined worker memory exceeds the container limit and the runner starts swapping. A vertical dashed line marks the memory ceiling. An annotation identifies the flat region as the useful operating point and warns that choosing the worker count from the core count alone lands to the right of it.</desc>
  <g font-family="sans-serif">
    <line x1="60" y1="26" x2="60" y2="176" stroke-width="1.4"/>
    <line x1="60" y1="176" x2="740" y2="176" stroke-width="1.4"/>
    <text x="12" y="34" font-size="10" fill="currentColor">time</text>
    <text x="700" y="196" font-size="10" fill="currentColor">workers</text>
    <g font-size="9.5" fill="currentColor">
      <text x="110" y="192" text-anchor="middle">1</text>
      <text x="200" y="192" text-anchor="middle">2</text>
      <text x="290" y="192" text-anchor="middle">4</text>
      <text x="380" y="192" text-anchor="middle">5</text>
      <text x="470" y="192" text-anchor="middle">6</text>
      <text x="560" y="192" text-anchor="middle">7</text>
      <text x="650" y="192" text-anchor="middle">8</text>
    </g>
    <path d="M110 44 C 160 92, 240 132, 290 142 L 380 145 L 470 146 C 540 150, 600 120, 650 68" stroke-width="2.2" stroke="var(--brand, currentColor)" fill="none"/>
    <g stroke-width="1.5" stroke="var(--brand, currentColor)">
      <circle cx="110" cy="44" r="3.6"/><circle cx="200" cy="106" r="3.6"/><circle cx="290" cy="142" r="3.6"/>
      <circle cx="380" cy="145" r="3.6"/><circle cx="470" cy="146" r="3.6"/><circle cx="560" cy="140" r="3.6"/><circle cx="650" cy="68" r="3.6"/>
    </g>
    <line x1="515" y1="26" x2="515" y2="176" stroke-width="1.4" stroke-dasharray="6 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="521" y="40" font-size="10" font-weight="bold" fill="currentColor">memory ceiling</text>
    <text x="521" y="56" font-size="9.5" fill="currentColor">workers start swapping</text>
    <rect x="272" y="200" width="216" height="22" rx="5" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="380" y="215" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">useful range — the flat part</text>
    <text x="8" y="242" font-size="10.5" fill="currentColor">Pick the worker count from measured memory per worker and the container limit, never from the core count — for geometry-heavy suites the two rarely agree.</text>
  </g>
</svg>

The practical procedure is short. Measure peak resident memory for a single worker running the heaviest module, divide the container limit by that figure, subtract one for the controlling process, and use the result as the cap. Then confirm empirically: run the suite at that count and at one above it, and keep the lower number if the times are close. A suite pinned just below its memory ceiling is stable; one pinned at the core count on a memory-constrained runner produces intermittent worker crashes that read as flaky tests and get retried rather than diagnosed.

## Failure modes and edge cases

1. **Shared database schema.** Two workers writing the same schema corrupt each other's fixtures; derive the schema name from `worker_id`.
2. **Thread oversubscription.** `-n auto` plus multi-threaded GEOS launches cores² threads and slows down; set `OMP_NUM_THREADS=1`.
3. **Order-dependent assertions.** A join whose row order was incidentally stable serially flakes under xdist; sort explicitly before asserting.
4. **Uneven partitions.** Slicing a collection where geometry complexity is clustered (all large polygons in one slice) unbalances workers; interleave with a stride rather than contiguous chunks.
5. **Session fixtures rebuilt per worker.** A `scope="session"` fixture runs once *per worker*, so an expensive build multiplies; cache it to disk keyed by content hash, or accept the per-worker cost.

One habit prevents most of the trouble above: run the suite serially in CI at least once a day, on a schedule, alongside the parallel run. A divergence between the two results is the cleanest possible signal that a test depends on isolation it is not declaring, and it localises the problem to the parallel machinery instead of leaving an engineer to guess whether the data changed. When the serial run is green and the parallel run is red, the fault is never in the assertion.

## Conclusion

pytest-xdist turns a slow, CPU-bound spatial suite into a parallel one, but only after isolating shared resources by `worker_id`, partitioning the geometry deterministically, pinning engine threads to avoid oversubscription, and making every assertion order-independent. Done that way, the suite runs several times faster with identical results. For the complementary I/O-parallel approach, return to [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/).

## Related

- [Running Async Spatial Tests with pytest-asyncio](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/running-async-spatial-tests-with-pytest-asyncio/)
- [How to Structure pytest-geo for Large Shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/)
- Parent: [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/)
