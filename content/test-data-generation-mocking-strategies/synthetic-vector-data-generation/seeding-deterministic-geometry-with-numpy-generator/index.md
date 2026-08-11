---
title: "Seeding Deterministic Geometry with NumPy Generator"
description: "np.random.default_rng gives spatial fixtures reproducibility that survives parallel workers and library upgrades — spawning per-worker streams, vectorised geometry construction, and recording the seed in the failure."
slug: seeding-deterministic-geometry-with-numpy-generator
type: article
breadcrumb: "Seeding with NumPy Generator"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: true
---

# Seeding Deterministic Geometry with NumPy Generator

A spatial fixture generator that is not reproducible produces a suite with two failure modes instead of one: the bug you were looking for, and the bug you cannot reproduce. `np.random.default_rng` solves this properly — better than `random.seed`, better than `np.random.seed` — and the reason is worth understanding rather than taking on faith. This guide sits within [synthetic vector data generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) and covers building geometry generators on NumPy's `Generator` API.

The short version: the legacy `np.random.seed` mutates a single global state that every library in the process shares, so any dependency that draws a random number changes your fixture. `default_rng` returns an object you own, and passing that object around is what makes a generated fixture depend on your seed and nothing else.

## Root cause: global random state is shared state

`np.random.seed(42)` sets the state of one process-wide `RandomState`. GeoPandas, scikit-learn, hypothesis, and any test helper that draws a sample all consume from it. Add a dependency, reorder two tests, or upgrade a library that now shuffles internally, and your "deterministic" fixture changes.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Global random state compared with an owned Generator. With np.random.seed, one process-wide state is consumed by your fixture and by every library in the process, so adding a dependency, reordering tests or upgrading a library that draws internally all change the generated fixture. With np.random.default_rng, the seed produces an object your generator owns and passes explicitly, so nothing else can consume from it and the fixture depends on the seed alone.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Shared global state versus an owned Generator</title>
  <desc>Two approaches to seeding are compared. Under np.random.seed a single process-wide random state exists, and it is consumed by the fixture generator and equally by every other library in the process, so adding a dependency, reordering two tests, or upgrading a library that now draws random numbers internally will all silently change the geometry the fixture produces. Under np.random.default_rng the seed produces a Generator object that the fixture code owns and passes explicitly to the functions that need it, so no other library can consume from that stream and the generated fixture depends on the seed and nothing else.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11" font-weight="bold" fill="currentColor">np.random.seed &#8212; one shared state</text>
    <rect x="118" y="36" width="152" height="46" rx="8" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="194" y="56" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">global RandomState</text>
    <text x="194" y="73" text-anchor="middle" font-size="9" fill="currentColor">one per process</text>
    <g stroke="currentColor" stroke-width="1.3">
      <line x1="118" y1="59" x2="76" y2="59"/><polygon points="81,54 71,59 81,64" fill="currentColor" stroke="none"/>
      <path d="M194 82 L 194 104 L 60 104 L 60 122" fill="none"/><polygon points="55,117 60,127 65,117" fill="currentColor" stroke="none"/>
      <path d="M194 82 L 194 122" fill="none"/><polygon points="189,117 194,127 199,117" fill="currentColor" stroke="none"/>
      <path d="M194 82 L 194 104 L 330 104 L 330 122" fill="none"/><polygon points="325,117 330,127 335,117" fill="currentColor" stroke="none"/>
    </g>
    <text x="66" y="63" text-anchor="end" font-size="10" fill="currentColor">seed</text>
    <text x="60" y="144" text-anchor="middle" font-size="9.5" fill="currentColor">your fixture</text>
    <text x="194" y="144" text-anchor="middle" font-size="9.5" fill="currentColor">a dependency</text>
    <text x="330" y="144" text-anchor="middle" font-size="9.5" fill="currentColor">a test helper</text>
    <text x="8" y="176" font-size="10" fill="currentColor">add a dependency &#8594; fixture changes</text>
    <text x="8" y="198" font-size="10" fill="currentColor">reorder two tests &#8594; fixture changes</text>
    <text x="8" y="220" font-size="10" fill="currentColor">upgrade a library that draws &#8594; fixture changes</text>
    <text x="8" y="248" font-size="10" font-style="italic" fill="currentColor">the seed does not determine the output</text>
    <line x1="420" y1="14" x2="420" y2="252" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="444" y="20" font-size="11" font-weight="bold" fill="currentColor">default_rng &#8212; an object you own</text>
    <rect x="556" y="36" width="152" height="46" rx="8" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="632" y="56" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">Generator</text>
    <text x="632" y="73" text-anchor="middle" font-size="9" fill="currentColor">passed explicitly</text>
    <g stroke="currentColor" stroke-width="1.3">
      <line x1="556" y1="59" x2="514" y2="59"/><polygon points="519,54 509,59 519,64" fill="currentColor" stroke="none"/>
      <line x1="632" y1="82" x2="632" y2="122"/><polygon points="627,117 632,127 637,117" fill="currentColor" stroke="none"/>
    </g>
    <text x="504" y="63" text-anchor="end" font-size="10" fill="currentColor">seed</text>
    <text x="632" y="144" text-anchor="middle" font-size="9.5" fill="currentColor">your fixture only</text>
    <text x="444" y="176" font-size="10" fill="currentColor">dependencies cannot reach this stream</text>
    <text x="444" y="198" font-size="10" fill="currentColor">test order is irrelevant</text>
    <text x="444" y="220" font-size="10" fill="currentColor">upgrades cannot consume from it</text>
    <text x="444" y="248" font-size="10" font-style="italic" fill="currentColor">the seed alone determines the output</text>
  </g>
</svg>

There is a second reason, less often mentioned and equally important: `Generator` guarantees stream compatibility across NumPy versions for its core distributions in a way the legacy `RandomState` did not always provide, so a fixture generated today reproduces after an upgrade.

## Step-by-step implementation

### Step 1 — Generate coordinates as arrays, not in a loop

Building geometry one vertex at a time wastes both the vectorised generator and Shapely 2.x's array interface. Draw the whole batch at once:

```python
import numpy as np
import shapely
from shapely import Point, Polygon


def random_points(rng: np.random.Generator, n: int, extent) -> np.ndarray:
    """n points inside extent, as a Shapely geometry array."""
    minx, miny, maxx, maxy = extent
    xs = rng.uniform(minx, maxx, size=n)
    ys = rng.uniform(miny, maxy, size=n)
    return shapely.points(xs, ys)          # vectorised construction
```

`shapely.points` builds the whole array in one call into GEOS, which is roughly an order of magnitude faster than a list comprehension over `Point(...)` for any batch worth generating. The same applies to `shapely.polygons` and `shapely.linestrings`.

### Step 2 — Build valid polygons by construction

Rejection sampling — generate, check `is_valid`, retry — is the obvious approach and the wrong one, because the retry loop consumes a variable number of draws and therefore destroys reproducibility across code changes. Construct shapes that cannot be invalid instead:

```python
def random_convex_polygons(
    rng: np.random.Generator, n: int, extent, vertices: int = 6,
    radius: float = 200.0,
) -> np.ndarray:
    """n convex polygons — valid by construction, no rejection sampling."""
    minx, miny, maxx, maxy = extent
    cx = rng.uniform(minx, maxx, size=(n, 1))
    cy = rng.uniform(miny, maxy, size=(n, 1))

    # Angles sorted along axis 1: vertices are visited in angular order,
    # so the ring cannot cross itself.
    angles = np.sort(rng.uniform(0, 2 * np.pi, size=(n, vertices)), axis=1)
    radii = radius * rng.uniform(0.5, 1.0, size=(n, vertices))

    xs = cx + radii * np.cos(angles)
    ys = cy + radii * np.sin(angles)

    # Close each ring by repeating the first vertex.
    xs = np.concatenate([xs, xs[:, :1]], axis=1)
    ys = np.concatenate([ys, ys[:, :1]], axis=1)

    rings = shapely.linearrings(np.stack([xs, ys], axis=-1))
    return shapely.polygons(rings)
```

The angular-sort trick makes validity a property of the construction rather than something to check afterwards, and the fixed draw count — exactly $n \times (2 + 2v)$ values regardless of outcome — is what keeps the stream position predictable. That predictability is what lets a later change to one generator leave the others' output untouched.

### Step 3 — Give every worker an independent stream

Under `pytest-xdist`, several workers generate fixtures concurrently. Seeding them identically produces identical data, which hides ordering bugs; seeding them from the clock destroys reproducibility. `SeedSequence.spawn` gives each worker a stream that is independent, reproducible, and derived from one root seed:

```python
import os
import numpy as np
import pytest

ROOT_SEED = 20260811


@pytest.fixture(scope="session")
def rng() -> np.random.Generator:
    """A Generator unique to this xdist worker but derived from one root seed."""
    worker = os.environ.get("PYTEST_XDIST_WORKER", "gw0")
    index = int(worker.removeprefix("gw")) if worker.startswith("gw") else 0
    child = np.random.SeedSequence(ROOT_SEED).spawn(64)[index]
    return np.random.default_rng(child)
```

`spawn` is not the same as seeding with `ROOT_SEED + index`. Nearby seeds can produce correlated streams; `SeedSequence` runs the root through a hashing step designed so that spawned children are statistically independent. With four workers you would not notice the difference, and with sixty-four generating overlapping extents you would.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 240" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three ways to seed parallel test workers. Seeding every worker identically makes all workers generate the same data, which hides ordering and isolation bugs. Seeding each worker from the clock or process id makes runs unreproducible, so a failure cannot be replayed. Spawning children from one SeedSequence gives each worker a statistically independent stream that is still fully determined by a single root seed, so runs are both varied across workers and reproducible as a whole.">
  <rect class="svg-bg" x="0" y="0" width="800" height="240" fill="var(--bg)"/>
  <title>Three seeding strategies for parallel workers</title>
  <desc>Three approaches to seeding parallel test workers are compared. Seeding every worker with the same value makes all of them generate identical data, which wastes the parallelism and hides ordering and isolation defects. Seeding each worker from the clock or its process identifier makes every run different, so a failure observed in continuous integration cannot be replayed locally. Spawning child sequences from a single SeedSequence gives every worker a stream that is statistically independent of the others while remaining entirely determined by one root seed, so the workers generate different data and the run as a whole still reproduces exactly.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">STRATEGY</text>
    <text x="256" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WORKERS DIFFER?</text>
    <text x="452" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">RUN REPRODUCIBLE?</text>
    <text x="660" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">VERDICT</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="40" width="228" height="48" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="26" y="62" font-size="10.5" font-weight="bold" fill="currentColor">same seed everywhere</text>
    <text x="26" y="80" font-size="9" fill="currentColor">default_rng(42) in every worker</text>
    <text x="256" y="70" font-size="10.5" fill="currentColor">no &#8212; identical data</text>
    <text x="452" y="70" font-size="10.5" fill="currentColor">yes</text>
    <text x="660" y="70" font-size="10.5" fill="currentColor">hides isolation bugs</text>
    <rect x="8" y="100" width="228" height="48" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="26" y="122" font-size="10.5" font-weight="bold" fill="currentColor">seed from clock or pid</text>
    <text x="26" y="140" font-size="9" fill="currentColor">default_rng() with no argument</text>
    <text x="256" y="130" font-size="10.5" fill="currentColor">yes</text>
    <text x="452" y="130" font-size="10.5" fill="currentColor">no &#8212; cannot replay</text>
    <text x="660" y="130" font-size="10.5" fill="currentColor">failures are unusable</text>
    <rect x="8" y="160" width="228" height="48" rx="7" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="26" y="182" font-size="10.5" font-weight="bold" fill="currentColor">SeedSequence.spawn</text>
    <text x="26" y="200" font-size="9" fill="currentColor">one root seed, n independent children</text>
    <text x="256" y="190" font-size="10.5" fill="currentColor">yes &#8212; independent</text>
    <text x="452" y="190" font-size="10.5" fill="currentColor">yes</text>
    <text x="660" y="190" font-size="10.5" fill="currentColor">use this</text>
    <text x="8" y="232" font-size="10" font-style="italic" fill="currentColor">Adding the root seed to a worker index is not equivalent &#8212; nearby seeds can produce correlated streams.</text>
  </g>
</svg>

### Step 4 — Put the seed in the failure message

A reproducible generator is only useful if the seed reaches whoever reads the failure. A `conftest.py` hook prints it once per session:

```python
def pytest_report_header(config):
    worker = os.environ.get("PYTEST_XDIST_WORKER", "gw0")
    return f"spatial fixture root seed: {ROOT_SEED} (worker {worker})"
```

And an assertion helper attaches it to the individual failure, which matters more:

```python
def assert_all_valid(geoms, seed: int, extent):
    invalid = [g for g in geoms if not shapely.is_valid(g)]
    assert not invalid, (
        f"{len(invalid)} invalid geometries from seed={seed} "
        f"extent={extent}; first: {invalid[0].wkt[:120]}"
    )
```

Someone reading a CI log gets the exact command to reproduce, which is the entire point of the seeding discipline. Without it, determinism is a property nobody can use.

## Verifying the generator is actually deterministic

```python
import pytest
import numpy as np


def test_same_seed_gives_identical_geometry():
    a = random_convex_polygons(np.random.default_rng(9), 50, EXTENT)
    b = random_convex_polygons(np.random.default_rng(9), 50, EXTENT)
    assert (shapely.to_wkb(a) == shapely.to_wkb(b)).all()


def test_different_seeds_give_different_geometry():
    a = random_convex_polygons(np.random.default_rng(9), 50, EXTENT)
    b = random_convex_polygons(np.random.default_rng(10), 50, EXTENT)
    assert not (shapely.to_wkb(a) == shapely.to_wkb(b)).all()


def test_workers_get_independent_streams():
    children = np.random.SeedSequence(ROOT_SEED).spawn(4)
    batches = [random_points(np.random.default_rng(c), 100, EXTENT)
               for c in children]
    wkbs = [set(shapely.to_wkb(b)) for b in batches]
    for i in range(len(wkbs)):
        for j in range(i + 1, len(wkbs)):
            assert not wkbs[i] & wkbs[j], f"workers {i} and {j} overlap"
```

The second test is the one people leave out, and it catches the generator that returns a constant — which passes the first test perfectly.

## When a fixture should stop being generated

Generation is the right default and it has a boundary. A generated fixture describes a *distribution* — polygons of roughly this size, in roughly this extent, with roughly this vertex count — and some tests need a specific shape rather than a sample from a distribution.

The signal that generation has stopped helping is when a test's assertion has to describe the fixture back to itself. If a test computes the expected answer from the same generator that produced the input, it is asserting that arithmetic is consistent rather than that the code under test is correct, and it will pass against an implementation that is entirely wrong. A regression test for a specific bug has the same problem: the geometry that triggered the bug is a particular shape, and regenerating something statistically similar does not reproduce it.

For those cases, commit the geometry as literal WKT in the test file, where a reviewer can read it. Five lines of WKT next to the assertion that depends on them is clearer than any generator call, and it cannot drift when the generator's parameters change. Keep generation for volume and for property assertions; keep literals for regressions and for anything where the exact shape is part of the specification.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 240" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why rejection sampling breaks stream stability. A generator that draws a fixed number of values per feature always leaves the stream at the same position, so a later change to one generator leaves the others' output untouched. A generator that draws until a condition is satisfied consumes a variable number of values, so changing the condition shifts every subsequent draw and every downstream fixture changes even though nothing about them was edited.">
  <rect class="svg-bg" x="0" y="0" width="800" height="240" fill="var(--bg)"/>
  <title>Fixed draw counts keep the stream position predictable</title>
  <desc>Two generators are compared by how many values each consumes from the random stream. A generator that draws a fixed number of values per feature always leaves the stream at the same position afterwards, so a later change to one generator leaves every other generator's output untouched and diffs stay small and explainable. A generator that draws repeatedly until a condition is satisfied consumes a variable number of values, so changing that condition shifts every subsequent draw in the stream, and every downstream fixture changes even though nothing about those fixtures was edited.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11" font-weight="bold" fill="currentColor">fixed draw count &#8212; valid by construction</text>
    <line x1="20" y1="60" x2="560" y2="60" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <g stroke-width="1.5" stroke="var(--brand, currentColor)">
      <line x1="20" y1="52" x2="20" y2="68"/><line x1="155" y1="52" x2="155" y2="68"/>
      <line x1="290" y1="52" x2="290" y2="68"/><line x1="425" y1="52" x2="425" y2="68"/>
      <line x1="560" y1="52" x2="560" y2="68"/>
    </g>
    <text x="87" y="46" text-anchor="middle" font-size="9.5" fill="currentColor">feature 1</text>
    <text x="222" y="46" text-anchor="middle" font-size="9.5" fill="currentColor">feature 2</text>
    <text x="357" y="46" text-anchor="middle" font-size="9.5" fill="currentColor">feature 3</text>
    <text x="492" y="46" text-anchor="middle" font-size="9.5" fill="currentColor">feature 4</text>
    <text x="20" y="86" font-size="9.5" fill="currentColor">every feature consumes the same number of values</text>
    <text x="580" y="64" font-size="10.5" font-weight="bold" fill="currentColor">position: predictable</text>
    <line x1="8" y1="108" x2="792" y2="108" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="132" font-size="11" font-weight="bold" fill="currentColor">rejection sampling &#8212; draw until valid</text>
    <line x1="20" y1="172" x2="560" y2="172" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <g stroke-width="1.5" stroke="var(--accent-purple, currentColor)">
      <line x1="20" y1="164" x2="20" y2="180"/><line x1="98" y1="164" x2="98" y2="180"/>
      <line x1="310" y1="164" x2="310" y2="180"/><line x1="392" y1="164" x2="392" y2="180"/>
      <line x1="560" y1="164" x2="560" y2="180"/>
    </g>
    <text x="59" y="158" text-anchor="middle" font-size="9.5" fill="currentColor">1</text>
    <text x="204" y="158" text-anchor="middle" font-size="9.5" fill="currentColor">2 (3 retries)</text>
    <text x="351" y="158" text-anchor="middle" font-size="9.5" fill="currentColor">3</text>
    <text x="476" y="158" text-anchor="middle" font-size="9.5" fill="currentColor">4 (2 retries)</text>
    <text x="20" y="198" font-size="9.5" fill="currentColor">retry count varies, so the stream position after feature 1 is not fixed</text>
    <text x="580" y="176" font-size="10.5" font-weight="bold" fill="currentColor">position: unstable</text>
    <text x="8" y="230" font-size="10.5" font-style="italic" fill="currentColor">Change the acceptance condition and every fixture downstream of it changes, though none of them were edited.</text>
  </g>
</svg>

## Failure modes and edge cases

**Drawing a variable number of values breaks stream stability.** Any conditional draw — "if the polygon is too small, draw another radius" — means a downstream change to the condition shifts every subsequent value. Draw a fixed shape and discard, rather than drawing until satisfied.

**`shapely.linearrings` requires at least four coordinates.** A ring with three distinct vertices plus its closing point is the minimum; asking for `vertices=2` raises rather than producing a degenerate polygon. Validate the parameter at the top of the generator so the error names the cause.

**Uniform sampling in a geographic CRS is not uniform on the ground.** Points drawn uniformly in latitude cluster toward the poles by a factor of $1/\cos\varphi$. For fixtures meant to be spatially representative, sample in a projected CRS or draw $\sin\varphi$ uniformly and take the arcsine.

**`default_rng` accepts a `SeedSequence`, an int, or `None`.** Passing `None` silently seeds from the operating system, so a missing argument produces a generator that looks correct and is not reproducible. Make the parameter required in your own helpers rather than defaulting it.

**Generated fixtures should not be committed.** A generator plus a seed is smaller, reviewable, and cannot drift from the code that produced it. If a fixture must be committed — because it is slow to build or shared across languages — record the seed and generator version alongside it, as covered in [recording fixture provenance metadata in CI](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/recording-fixture-provenance-metadata-in-ci/).

## Conclusion

Own the random stream rather than sharing the global one, construct geometry vectorised and valid-by-construction so the draw count is fixed, spawn per-worker children from a single root seed so parallel runs are both varied and reproducible, and print the seed where a failing run will show it. The result is a fixture generator whose output is a pure function of one integer you control.

## Related

- [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) — the parent strategy this fits into
- [Writing Faker Providers for WKT and WKB](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/writing-faker-providers-for-wkt-and-wkb/) — the same discipline applied to Faker's stream
- [Building Factory Boy Spatial Factories](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/building-factory-boy-spatial-factories/) — attaching generated geometry to model instances
- [Parallelizing Spatial Tests with pytest-xdist](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/parallelizing-spatial-tests-with-pytest-xdist/) — the execution model the spawn pattern serves
- [Recording Fixture Provenance Metadata in CI](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/recording-fixture-provenance-metadata-in-ci/) — storing the seed with the artefact
