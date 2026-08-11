---
title: "Running Async Spatial Tests with pytest-asyncio"
description: "Run async spatial tests with pytest-asyncio without flaky CI — strict asyncio_mode config, isolated event loops per xdist worker, offloading CPU-bound Shapely/GDAL work to thread executors, and a runnable pytest gate for concurrent topology rule checks."
slug: running-async-spatial-tests-with-pytest-asyncio
type: article
breadcrumb: "Running Async Spatial Tests with pytest-asyncio"
datePublished: 2025-11-18
dateModified: 2026-06-25
mermaid: false
math: true
---
# Running async spatial tests with pytest-asyncio

Running async spatial tests with `pytest-asyncio` is the problem of evaluating many spatial relationships concurrently — querying a PostGIS pool with `asyncpg`, fanning out per-feature topology checks, validating raster/vector pairs in parallel — without the event loop conflicts, fixture-scope leaks, and CPU-blocking stalls that make a green test suite flaky on the next CI run. The exact tools are `pytest-asyncio` (≥1.0), the `asyncio` event loop, an async database driver such as `asyncpg`, and the `asyncio.to_thread` offload primitive that keeps synchronous GEOS/GDAL calls off the loop. This page sits beneath [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/), the relationship-validation layer of the [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/) discipline, and shows the precise configuration and code that turns concurrent topology validation into a deterministic, copy-button-ready gate.

Concurrency is not a performance luxury here. A coverage check over a parcel layer is an all-pairs relationship problem; running each pair's `intersects`/`overlaps` predicate sequentially against a synchronous cursor leaves the runner idle on I/O. Async lets the database round-trips overlap while the CPU-bound geometry work is dispatched to a thread pool — but only if the loop is never blocked and every fixture is torn down on the loop that created it.

## Root cause: why async spatial tests destabilise CI

Async spatial failures are rarely about the spatial logic. They come from three structural mismatches between how `pytest-asyncio` manages loops and how spatial libraries behave.

- **Event-loop nesting and policy conflicts.** `pytest-asyncio` creates an isolated event loop per test function by default. Spatial libraries that wrap C extensions — `geopandas`, `shapely`, `rasterio`, the GDAL bindings — may spawn worker threads or hold references to a loop captured at import time. Calling back into the loop from that foreign context raises `RuntimeError: This event loop is already running` or `asyncio.InvalidStateError`. The failure surfaces *intermittently* because it depends on thread scheduling, which is exactly what makes it look like a spatial bug.
- **Fixture scope outliving its loop.** An async fixture (`@pytest_asyncio.fixture`) scoped to `session` or `module` opens an `asyncpg` pool on one loop, but per-function tests run on fresh loops. The pool's connections are now bound to a dead loop, so the next `acquire()` either hangs or raises `got Future attached to a different loop`. Connection exhaustion during parallel topology validation is the same bug wearing a different mask.
- **Blocking the loop with CPU-bound geometry.** `shapely` validity tests, `geopandas.overlay`, and `pyproj` transforms are synchronous and CPU-bound. Awaiting them *directly* inside an `async def` does not yield — it freezes the entire loop, starving every other coroutine until the call returns. Under `pytest-timeout` this trips the deadline and masks the real spatial result behind a timeout.

The unifying fix is a strict loop boundary: pin the loop scope, dispatch every synchronous spatial call through `asyncio.to_thread`, and tear pools down on the loop that created them.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 396" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two contrasted execution paths for an async spatial test. Top, the offloaded path: an async test coroutine awaits an asyncpg fetch, which is non-blocking I/O so the loop yields; it then calls asyncio.to_thread to fan out N per-feature topology checks to a thread pool of w workers running shapely and overlap predicates; asyncio.gather collects the results and asserts. A heartbeat probe on the event loop keeps ticking five out of five because the loop stays free. Bottom, the inline path: the coroutine awaits geom.is_valid inline with no yield, which freezes the event loop and starves every other coroutine, so the heartbeat probe ticks zero out of five after the call begins.">
  <rect class="svg-bg" x="0" y="0" width="1000" height="396" fill="var(--bg)"/>
  <title>Offloaded async path keeps the event loop free; an inline geometry call freezes it</title>
  <desc>A two-lane comparison. The top lane traces the offloaded flow — coroutine, awaited asyncpg fetch that yields the loop, asyncio.to_thread fan-out into a thread pool of CPU-bound spatial checks, then asyncio.gather and assert — followed by an event-loop timeline whose heartbeat ticks continue unbroken (5/5). The bottom lane traces the inline flow — coroutine, an inline geom.is_valid that does not yield, an event-loop-blocked region — followed by a timeline whose heartbeat ticks stop (0/5) as soon as the synchronous call begins.</desc>
  <defs>
    <marker id="ras-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="currentColor" stroke="none"/>
    </marker>
  </defs>
  <g font-family="sans-serif">
    <!-- ===== Lane A: offloaded path ===== -->
    <text x="16" y="24" font-size="13.5" font-weight="bold" fill="currentColor">Offloaded path — the event loop stays free</text>
    <!-- C1 coroutine -->
    <rect x="16" y="44" width="148" height="58" rx="8" stroke-width="1.6"/>
    <text x="90" y="70" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">async test</text>
    <text x="90" y="86" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">coroutine</text>
    <line x1="164" y1="73" x2="194" y2="73" stroke="var(--brand, currentColor)" stroke-width="1.5" marker-end="url(#ras-arrow)"/>
    <!-- C2 asyncpg fetch -->
    <rect x="196" y="44" width="170" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="281" y="70" text-anchor="middle" font-size="11.5" font-weight="bold" font-family="monospace" fill="currentColor">await asyncpg.fetch</text>
    <text x="281" y="88" text-anchor="middle" font-size="9.5" font-style="italic" fill="currentColor">I/O · loop yields</text>
    <line x1="366" y1="73" x2="396" y2="73" stroke="var(--brand, currentColor)" stroke-width="1.5" marker-end="url(#ras-arrow)"/>
    <!-- C3 to_thread -->
    <rect x="398" y="44" width="150" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="473" y="70" text-anchor="middle" font-size="11" font-weight="bold" font-family="monospace" fill="currentColor">asyncio.to_thread</text>
    <text x="473" y="88" text-anchor="middle" font-size="9.5" font-style="italic" fill="currentColor">fan-out × N</text>
    <line x1="548" y1="73" x2="578" y2="92" stroke="var(--brand, currentColor)" stroke-width="1.5" marker-end="url(#ras-arrow)"/>
    <!-- C4 thread pool -->
    <rect x="580" y="40" width="196" height="104" rx="8" stroke-width="1.6"/>
    <text x="678" y="58" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">thread pool · w workers</text>
    <g stroke-width="1.1">
      <rect x="592" y="66" width="172" height="20" rx="4"/>
      <rect x="592" y="92" width="172" height="20" rx="4"/>
      <rect x="592" y="118" width="172" height="20" rx="4"/>
    </g>
    <g text-anchor="middle" font-size="9.5" fill="currentColor">
      <text x="678" y="80">shapely.is_valid (CPU)</text>
      <text x="678" y="106">ST_overlaps check (CPU)</text>
      <text x="678" y="132">… feature N (CPU)</text>
    </g>
    <line x1="776" y1="92" x2="806" y2="73" stroke="var(--brand, currentColor)" stroke-width="1.5" marker-end="url(#ras-arrow)"/>
    <!-- C5 gather -->
    <rect x="808" y="44" width="176" height="58" rx="8" stroke-width="1.6"/>
    <text x="896" y="70" text-anchor="middle" font-size="11" font-weight="bold" font-family="monospace" fill="currentColor">asyncio.gather</text>
    <text x="896" y="88" text-anchor="middle" font-size="9.5" font-style="italic" fill="currentColor">collect · assert</text>
    <!-- Heartbeat timeline A -->
    <text x="16" y="190" font-size="10.5" font-weight="bold" fill="currentColor">event loop:</text>
    <line x1="120" y1="190" x2="812" y2="190" stroke="var(--brand, currentColor)" stroke-width="1.4"/>
    <g fill="currentColor" stroke="none">
      <circle cx="150" cy="190" r="3.8"/>
      <circle cx="205" cy="190" r="3.8"/>
      <circle cx="260" cy="190" r="3.8"/>
      <circle cx="315" cy="190" r="3.8"/>
      <circle cx="370" cy="190" r="3.8"/>
      <circle cx="425" cy="190" r="3.8"/>
      <circle cx="480" cy="190" r="3.8"/>
      <circle cx="535" cy="190" r="3.8"/>
      <circle cx="590" cy="190" r="3.8"/>
      <circle cx="645" cy="190" r="3.8"/>
      <circle cx="700" cy="190" r="3.8"/>
      <circle cx="755" cy="190" r="3.8"/>
    </g>
    <text x="824" y="194" font-size="10" font-weight="bold" fill="currentColor">free · 5/5</text>
    <text x="16" y="214" font-size="10" font-style="italic" fill="currentColor" opacity="0.85">Awaited I/O plus the thread offload interleave the coroutines — the heartbeat probe ticks 5/5.</text>
    <!-- ===== Lane B: inline path ===== -->
    <text x="16" y="258" font-size="13.5" font-weight="bold" fill="currentColor">Inline path — one synchronous call freezes the loop</text>
    <!-- C1 coroutine -->
    <rect x="16" y="278" width="148" height="58" rx="8" stroke-width="1.6"/>
    <text x="90" y="304" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">async test</text>
    <text x="90" y="320" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">coroutine</text>
    <line x1="164" y1="307" x2="194" y2="307" stroke="var(--brand, currentColor)" stroke-width="1.5" marker-end="url(#ras-arrow)"/>
    <!-- C2 inline is_valid -->
    <rect x="196" y="278" width="190" height="58" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="291" y="304" text-anchor="middle" font-size="11" font-weight="bold" font-family="monospace" fill="currentColor">await geom.is_valid</text>
    <text x="291" y="322" text-anchor="middle" font-size="9.5" font-style="italic" fill="currentColor">inline · no yield</text>
    <line x1="386" y1="307" x2="416" y2="307" stroke="var(--brand, currentColor)" stroke-width="1.5" marker-end="url(#ras-arrow)"/>
    <!-- C3 blocked -->
    <rect x="418" y="278" width="300" height="58" rx="8" stroke-width="1.7" stroke-dasharray="6 4"/>
    <text x="568" y="303" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">EVENT LOOP BLOCKED</text>
    <text x="568" y="321" text-anchor="middle" font-size="10" font-style="italic" fill="currentColor">every other coroutine starves</text>
    <!-- Heartbeat timeline B -->
    <text x="16" y="360" font-size="10.5" font-weight="bold" fill="currentColor">event loop:</text>
    <line x1="120" y1="360" x2="812" y2="360" stroke="var(--brand, currentColor)" stroke-width="1.4"/>
    <g fill="currentColor" stroke="none">
      <circle cx="150" cy="360" r="3.8"/>
      <circle cx="205" cy="360" r="3.8"/>
    </g>
    <g fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.7">
      <circle cx="260" cy="360" r="3.8"/>
      <circle cx="315" cy="360" r="3.8"/>
      <circle cx="370" cy="360" r="3.8"/>
      <circle cx="425" cy="360" r="3.8"/>
      <circle cx="480" cy="360" r="3.8"/>
      <circle cx="535" cy="360" r="3.8"/>
      <circle cx="590" cy="360" r="3.8"/>
      <circle cx="645" cy="360" r="3.8"/>
      <circle cx="700" cy="360" r="3.8"/>
      <circle cx="755" cy="360" r="3.8"/>
    </g>
    <line x1="232" y1="346" x2="232" y2="374" stroke="currentColor" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.7"/>
    <text x="824" y="364" font-size="10" font-weight="bold" fill="currentColor">stalled · 0/5</text>
    <text x="16" y="392" font-size="10" font-style="italic" fill="currentColor" opacity="0.85">The synchronous call never yields — once it begins (dashed line) the heartbeat probe stops at 0/5.</text>
  </g>
</svg>

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What happens on the event loop when a GEOS call is awaited directly versus offloaded to a thread. In the blocking arrangement a single long GEOS union occupies the loop, so the awaiting database queries, the timeout timers and the cancellation handling all wait behind it, and a test that should have timed out at two seconds only reports at nine. In the offloaded arrangement the GEOS call runs in a worker thread and releases the interpreter lock, so the loop keeps servicing queries and timers throughout and the timeout fires when it should.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>Blocking the event loop with GEOS, and the fix</title>
  <desc>Two timelines. In the blocking timeline a single GEOS union occupies the event loop for nine seconds; queued database queries, timer callbacks and cancellation handling are all shown stacked behind it, and a two-second timeout is marked as firing late at nine seconds because the loop could not run the timer. In the offloaded timeline the GEOS call is dispatched to a worker thread where it releases the global interpreter lock; the event loop timeline stays free, database queries interleave normally, and the two-second timeout fires on schedule and cancels the work.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Awaited on the loop — everything queues behind GEOS</text>
    <text x="8" y="46" font-size="10" fill="currentColor">loop</text>
    <line x1="60" y1="42" x2="770" y2="42" stroke-width="1.3"/>
    <rect x="120" y="30" width="500" height="24" rx="4" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="370" y="47" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">GEOS union &#183; 9 s, no await points inside</text>
    <text x="8" y="82" font-size="10" fill="currentColor">queued</text>
    <g stroke-width="1.3" stroke-dasharray="4 3">
      <rect x="120" y="66" width="120" height="20" rx="4"/>
      <rect x="248" y="66" width="120" height="20" rx="4"/>
      <rect x="376" y="66" width="150" height="20" rx="4"/>
    </g>
    <g font-size="9" fill="currentColor">
      <text x="180" y="80" text-anchor="middle">db query</text>
      <text x="308" y="80" text-anchor="middle">timer callback</text>
      <text x="451" y="80" text-anchor="middle">cancellation handling</text>
    </g>
    <line x1="220" y1="24" x2="220" y2="96" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="226" y="104" font-size="9.5" fill="currentColor">timeout should fire at 2 s</text>
    <text x="624" y="104" font-size="9.5" font-weight="bold" fill="currentColor">actually fires at 9 s</text>
    <text x="8" y="150" font-size="11.5" font-weight="bold" fill="currentColor">Offloaded to a thread — the loop stays responsive</text>
    <text x="8" y="176" font-size="10" fill="currentColor">loop</text>
    <line x1="60" y1="172" x2="770" y2="172" stroke-width="1.3"/>
    <g stroke-width="1.4" stroke="var(--brand, currentColor)">
      <rect x="120" y="160" width="90" height="24" rx="4"/>
      <rect x="222" y="160" width="90" height="24" rx="4"/>
      <rect x="324" y="160" width="90" height="24" rx="4"/>
      <rect x="426" y="160" width="90" height="24" rx="4"/>
    </g>
    <g font-size="9" fill="currentColor">
      <text x="165" y="176" text-anchor="middle">db query</text>
      <text x="267" y="176" text-anchor="middle">timer</text>
      <text x="369" y="176" text-anchor="middle">db query</text>
      <text x="471" y="176" text-anchor="middle">timer</text>
    </g>
    <text x="8" y="216" font-size="10" fill="currentColor">thread</text>
    <line x1="60" y1="212" x2="770" y2="212" stroke-width="1.3"/>
    <rect x="120" y="200" width="500" height="24" rx="4" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="370" y="217" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">GEOS union &#183; GIL released for the duration</text>
    <line x1="220" y1="154" x2="220" y2="232" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--brand, currentColor)"/>
    <text x="226" y="242" font-size="9.5" font-weight="bold" fill="currentColor">timeout fires at 2 s and cancels, as written</text>
    <line x1="8" y1="256" x2="792" y2="256" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="270" font-size="10.5" fill="currentColor">GEOS calls release the interpreter lock, which is precisely what makes a thread the right offload target here rather than a process.</text>
  </g>
</svg>

## Configuration and offload reference

The settings below are the whole contract. `asyncio_mode = "strict"` forces an explicit `@pytest.mark.asyncio` on every coroutine test, so a fixture can never be silently awaited on the wrong loop; `loop_scope` keeps a session pool and its tests on one loop.

| Key / callable | Where | Value / signature | Role in the gate |
|----------------|-------|-------------------|------------------|
| `asyncio_mode` | `pyproject.toml` | `"strict"` | Require explicit `@pytest.mark.asyncio`; no auto-marking |
| `@pytest.mark.asyncio(loop_scope=...)` | test / fixture | `"session" \| "module" \| "function"` | Bind tests and their async fixtures to one loop |
| `@pytest_asyncio.fixture(loop_scope=...)` | `conftest.py` | matches the pool's lifetime | Keep the pool on the loop that created it |
| `asyncio.to_thread(fn, *args)` | test body | `Coroutine` | Offload CPU-bound Shapely/GDAL off the loop |
| `asyncio.gather(*tasks)` | test body | `Future[list]` | Fan-out concurrent predicate evaluation |
| `pytest-xdist --dist` | CLI | `loadfile` | One loop + one GDAL cache per worker |
| `@pytest.mark.timeout(n)` | test | seconds (`pytest-timeout`) | Per-test deadline; `pytest-asyncio` has no `timeout=` |

The reason offloading is mandatory is a throughput argument, not a style preference. For $N$ features each costing $t_{\text{cpu}}$ of synchronous geometry work plus $t_{\text{io}}$ of database wait, a loop-blocking run costs roughly

$$T_{\text{block}} = N \,(t_{\text{cpu}} + t_{\text{io}}),$$

because nothing overlaps. Dispatching the CPU work to a pool of $w$ threads while I/O is awaited concurrently bounds it near

$$T_{\text{async}} \approx \max\!\left(\frac{N\, t_{\text{cpu}}}{w},\; N\, t_{\text{io}}\right),$$

so the win scales with the worker count only while the loop itself stays free. One inline `shapely` call collapses the second formula back into the first.

## Step-by-step implementation

### Step 1 — Pin strict mode and markers

Configure `pytest-asyncio` 1.0+ in `pyproject.toml`. `strict` mode is what prevents an async fixture from being pulled onto a per-function loop by accident.

```toml
[tool.pytest.ini_options]
asyncio_mode = "strict"
addopts = "-v --tb=short --strict-markers"
timeout = 120  # global default from pytest-timeout; per-test override with @pytest.mark.timeout
markers = [
    "spatial_async: async spatial validation (deselect with '-m \"not spatial_async\"')",
]
```

### Step 2 — Scope the database pool to its loop

Give the `asyncpg` pool an explicit `loop_scope` that matches the tests consuming it, and close it in the same fixture so connections never outlive their loop.

```python
# conftest.py — pytest-asyncio >= 1.0, asyncpg >= 0.29
import asyncpg
import pytest_asyncio

@pytest_asyncio.fixture(loop_scope="session", scope="session")
async def async_db_pool():
    """Session pool pinned to the session loop; torn down on that same loop."""
    # asyncpg takes a plain libpq DSN — not the SQLAlchemy "postgresql+asyncpg" form
    pool = await asyncpg.create_pool(
        dsn="postgresql://user:pass@localhost/spatial_db",
        min_size=2,
        max_size=10,
    )
    yield pool
    await pool.close()  # closes on the loop that opened it — no cross-loop Future
```

### Step 3 — Offload CPU-bound geometry to a thread

Never await a Shapely predicate inline. `is_valid` is a property, so wrap it in a callable — `to_thread` needs a function, not its already-evaluated result.

```python
import asyncio
import pytest
from shapely.geometry import shape

@pytest.mark.asyncio(loop_scope="session")
async def test_async_geometry_validation():
    geojson = {"type": "Polygon",
               "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]}
    geom = shape(geojson)
    # property -> wrap in lambda so a callable (not a bool) is dispatched off-loop
    is_valid = await asyncio.to_thread(lambda: geom.is_valid)
    assert is_valid, "Geometry failed validation"
```

### Step 4 — Fan out concurrent topology rule checks

This is the payoff for [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/): fetch candidates with one async round-trip, then evaluate every relationship predicate concurrently in the thread pool. The per-feature function is pure and synchronous so it is trivially poolable.

```python
import asyncio
import pytest
from shapely.wkb import loads as wkb_loads

def _check_overlap_rule(feature_id: int, geom_wkb: bytes) -> dict:
    """CPU-bound relationship check; runs in a thread executor, never on the loop."""
    geom = wkb_loads(geom_wkb)
    # Real logic compares against a prepared spatial index; placeholder validity here.
    return {"id": feature_id, "violates": not geom.is_valid}

@pytest.mark.asyncio(loop_scope="session")
async def test_async_topology_overlap_check(async_db_pool):
    async with async_db_pool.acquire() as conn:
        rows = await conn.fetch(
            "SELECT id, ST_AsEWKB(geom) AS geom "
            "FROM parcels WHERE status = 'pending'"
        )
    tasks = [
        asyncio.to_thread(_check_overlap_rule, r["id"], bytes(r["geom"]))
        for r in rows
    ]
    results = await asyncio.gather(*tasks)
    violations = [r for r in results if r["violates"]]
    assert not violations, f"Topology violations detected: {violations}"
```

### Step 5 — Parallelise cross-format I/O

Concurrent disk reads accelerate the kind of work covered under [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/). Use `aiofiles` for the read and GDAL's `/vsimem/` virtual filesystem to hand the bytes to OGR/GDAL without touching disk twice.

```python
import asyncio
from pathlib import Path
import aiofiles
from osgeo import gdal

gdal.UseExceptions()

@pytest.mark.asyncio(loop_scope="session")
async def test_cross_format_parity():
    async def read_and_validate(path: str) -> bool:
        async with aiofiles.open(path, "rb") as f:
            data = await f.read()
        # Multi-file formats (Shapefile .shx/.dbf) need their sidecars staged in /vsimem/ too.
        vsi = f"/vsimem/{Path(path).name}"
        gdal.FileFromMemBuffer(vsi, data)
        try:
            return gdal.OpenEx(vsi) is not None
        finally:
            gdal.Unlink(vsi)

    results = await asyncio.gather(
        read_and_validate("test.shp"),
        read_and_validate("test.tif"),
    )
    assert all(results), "Cross-format parity check failed"
```

### Matching fixture scope to loop scope

The second-largest source of instability is a fixture whose lifetime does not match the event loop's. An `asyncpg` pool created in one loop and used from another raises an error that names neither the fixture nor the loop, and the message sends most people looking at the database.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 264" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Fixture scope compared against event loop scope, showing which combinations are valid. A function-scoped pool used inside a function-scoped loop is valid but pays connection setup on every test. A session-scoped pool used across function-scoped loops is invalid because the pool's connections are bound to the loop that created them. A session-scoped pool with a session-scoped loop is valid and is the recommended arrangement. A function-scoped pool inside a session-scoped loop is valid but wasteful. The rule extracted is that the pool must never outlive the loop it was created in.">
  <rect class="svg-bg" x="0" y="0" width="800" height="264" fill="var(--bg)"/>
  <title>Which fixture-scope and loop-scope combinations work</title>
  <desc>A two-by-two comparison of pool scope against event loop scope. Function-scoped pool with function-scoped loop: valid, but connection setup is paid on every test. Session-scoped pool with function-scoped loop: invalid, because connections are bound to the loop that opened them and the second test meets a pool attached to a closed loop. Session-scoped pool with session-scoped loop: valid and recommended, since setup happens once and every test shares the same loop. Function-scoped pool with session-scoped loop: valid but wasteful. A closing rule states that a pool must never outlive the loop that created it.</desc>
  <g font-family="sans-serif">
    <text x="212" y="32" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor" letter-spacing=".03em">LOOP: FUNCTION-SCOPED</text>
    <text x="540" y="32" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor" letter-spacing=".03em">LOOP: SESSION-SCOPED</text>
    <text x="8" y="86" font-size="11" font-weight="bold" fill="currentColor">POOL:</text>
    <text x="8" y="102" font-size="11" font-weight="bold" fill="currentColor">function</text>
    <text x="8" y="184" font-size="11" font-weight="bold" fill="currentColor">POOL:</text>
    <text x="8" y="200" font-size="11" font-weight="bold" fill="currentColor">session</text>
    <rect x="96" y="48" width="232" height="76" rx="8" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="212" y="76" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">valid</text>
    <text x="212" y="96" text-anchor="middle" font-size="9.5" fill="currentColor">connection setup on every test</text>
    <text x="212" y="112" text-anchor="middle" font-size="9.5" fill="currentColor">correct but slow</text>
    <rect x="424" y="48" width="232" height="76" rx="8" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="540" y="76" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">valid</text>
    <text x="540" y="96" text-anchor="middle" font-size="9.5" fill="currentColor">pool rebuilt inside one loop</text>
    <text x="540" y="112" text-anchor="middle" font-size="9.5" fill="currentColor">wasteful, not wrong</text>
    <rect x="96" y="146" width="232" height="76" rx="8" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="212" y="174" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">invalid</text>
    <text x="212" y="194" text-anchor="middle" font-size="9.5" fill="currentColor">second test meets a pool</text>
    <text x="212" y="210" text-anchor="middle" font-size="9.5" fill="currentColor">bound to a closed loop</text>
    <rect x="424" y="146" width="232" height="76" rx="8" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="540" y="174" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">valid — recommended</text>
    <text x="540" y="194" text-anchor="middle" font-size="9.5" fill="currentColor">setup paid once</text>
    <text x="540" y="210" text-anchor="middle" font-size="9.5" fill="currentColor">one loop for the whole session</text>
    <text x="672" y="184" font-size="10.5" font-weight="bold" fill="currentColor">&#8592; use this</text>
    <line x1="8" y1="240" x2="792" y2="240" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="258" font-size="10.5" fill="currentColor">The rule behind the grid: a pool must never outlive the loop that created it — and the error when it does names neither the pool nor the loop.</text>
  </g>
</svg>

The practical instruction is therefore to declare the loop scope explicitly rather than accepting the default, and to give every loop-bound resource the same scope as the loop it belongs to. That includes anything less obvious than a connection pool: an HTTP client session, a queue, a semaphore, and any object holding a future. Each of them captures the running loop at construction, and each produces the same unhelpful error when reused across a boundary.

## Verify the fix

The fastest confirmation that the loop is never blocked is a probe test: schedule a heartbeat coroutine alongside an offloaded CPU task and assert the heartbeat kept ticking. If the geometry work were run inline, the heartbeat count would be zero.

```python
import asyncio
import pytest

@pytest.mark.asyncio(loop_scope="session")
async def test_loop_is_not_blocked():
    ticks = 0
    async def heartbeat():
        nonlocal ticks
        for _ in range(5):
            await asyncio.sleep(0.01)
            ticks += 1

    def cpu_bound():            # stand-in for shapely.overlay / is_valid
        return sum(i * i for i in range(2_000_00))

    hb = asyncio.create_task(heartbeat())
    await asyncio.to_thread(cpu_bound)   # offloaded -> loop stays free
    await hb
    assert ticks == 5, "event loop was blocked during CPU-bound spatial work"
```

Run the suite as a pre-merge gate with `pytest -q -m spatial_async`; a non-zero exit blocks the merge. To surface hidden async defects in CI, export `PYTHONASYNCIODEBUG=1` before the run — it logs unawaited coroutines and unclosed spatial file handles that otherwise pass silently.

## Failure modes and edge cases

1. **Session pool on a per-function loop.** The most common failure: a `loop_scope="function"` test consuming a `loop_scope="session"` pool raises `got Future attached to a different loop`. Align the test's `loop_scope` with the fixture's, or scope the pool to `function` and accept the reconnect cost.
2. **`xdist` workers sharing a spatial index.** Under `pytest-xdist`, two workers writing the same R-tree or GDAL cache corrupt it non-deterministically. Use `--dist=loadfile` so a file's tests stay on one worker, and give each worker its own cache directory via `PYTEST_XDIST_WORKER`.
3. **GDAL exceptions swallowed by `gather`.** `asyncio.gather` without `return_exceptions=False` will propagate the first error, but a GDAL C-level abort can bypass Python's exception machinery and kill the worker outright. Call `gdal.UseExceptions()` once at import so OGR errors become catchable `RuntimeError`s.
4. **Empty result set, vacuous pass.** A topology query returning zero rows makes `gather(*[])` succeed instantly and the assertion trivially true. Assert `len(rows) > 0` (or mark the layer as expected-empty) so an upstream query bug cannot disguise itself as a clean gate.
5. **CRS-unit mismatch before the async fan-out.** Tolerance and `ST_DWithin` radii are in CRS units; mixing a degree-based EPSG:4326 geometry with a metre-based threshold yields false passes that no amount of concurrency will catch. Validate the CRS synchronously — and derive the radius the way you would when [setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) — before entering the async context.

By pinning `asyncio_mode = "strict"`, scoping the `asyncpg` pool to its loop, offloading every CPU-bound Shapely/GDAL call through `asyncio.to_thread`, and proving the loop stays free with a heartbeat probe, concurrent spatial validation becomes a deterministic, high-throughput gate rather than a source of flaky CI — the same relationship-level contract that the broader catalogue of [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) is built on.

## Related

- [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) — the parent reference for adjacency, connectivity, containment, and exclusion predicates this page runs concurrently.
- [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) — broader strategies for chunked and streamed validation over datasets too large for one pass.
- [Validating Polygon Topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/) — the per-feature validity gate that runs before these relationship checks.
- [Comparing GeoJSON vs Shapefile Outputs in Tests](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/) — the parity checks parallelised in Step 5.
