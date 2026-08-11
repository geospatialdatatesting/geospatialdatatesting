---
title: "Async Execution for Large Datasets"
description: "A pipeline-first pattern for validating multi-terabyte geospatial datasets with non-blocking I/O, bounded concurrency, memory-safe chunking, and deterministic tolerance propagation across workers."
slug: async-execution-for-large-datasets
type: guide
breadcrumb: "Async Execution for Large Datasets"
datePublished: 2025-09-12
dateModified: 2026-06-25
math: true
---
# Async Execution for Large Datasets

Async execution is the throughput pattern within [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/) that lets a validation suite keep up with enterprise-scale geospatial data without sacrificing deterministic outcomes. Modern GIS QA pipelines routinely ingest multi-terabyte vector mosaics, LiDAR point clouds, and raster time series where a synchronous, feature-by-feature loop introduces unacceptable latency, memory exhaustion, and CI/CD timeout failures. This pattern reshapes validation from a monolithic blocking process into a streaming architecture built on non-blocking I/O, bounded concurrency, and strict memory-safe execution boundaries — so that the same [strict tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) you enforce on a thousand-feature fixture still hold when you validate a billion features across a worker pool.

The core idea is that concurrency must never change the verdict. An async pipeline that produces different pass/fail results depending on scheduling order is not a faster validator — it is a non-deterministic one. Everything below is organized around preserving exact, reproducible verdicts while scaling horizontally.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 320" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Decision flowchart for choosing an async execution strategy. An I/O-bound validation rule maps to asyncio coroutines; a CPU-bound rule branches on memory headroom to either a ProcessPoolExecutor when memory is ample or a hybrid orchestrator when memory is tight.">
  <rect class="svg-bg" x="0" y="0" width="820" height="320" fill="var(--bg)"/>
  <title>Choosing an async execution strategy</title>
  <desc>A validation rule applied to a chunk reaches a first decision: is the work I/O-bound or CPU-bound. I/O-bound work (asset retrieval, format reads) routes to asyncio coroutines with a Semaphore bound. CPU-bound work (topology, CRS) reaches a second decision on memory headroom: ample memory routes to a ProcessPoolExecutor with cpu_count workers, tight memory routes to a hybrid orchestrator that pairs a process pool with a bounded queue and backpressure.</desc>
  <defs>
    <marker id="ah-dec" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="var(--brand, currentColor)" stroke="none"/>
    </marker>
  </defs>
  <g font-family="sans-serif">
    <!-- Start -->
    <rect x="10" y="130" width="120" height="60" rx="8" stroke-width="1.5"/>
    <text x="70" y="156" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Validation rule</text>
    <text x="70" y="174" text-anchor="middle" font-size="10" fill="currentColor">applied to a chunk</text>
    <!-- Diamond 1 -->
    <polygon points="230,112 290,160 230,208 170,160" stroke-width="1.5"/>
    <text x="230" y="156" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">I/O-bound</text>
    <text x="230" y="172" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">or CPU?</text>
    <!-- Diamond 2 -->
    <polygon points="380,205 445,250 380,295 315,250" stroke-width="1.5"/>
    <text x="380" y="246" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Memory</text>
    <text x="380" y="262" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">headroom?</text>
    <!-- Result boxes -->
    <rect x="560" y="30" width="250" height="64" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="685" y="56" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">asyncio coroutines</text>
    <text x="685" y="76" text-anchor="middle" font-size="9.5" fill="currentColor">event loop + Semaphore · non-blocking I/O</text>
    <rect x="560" y="128" width="250" height="64" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="685" y="154" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">ProcessPoolExecutor</text>
    <text x="685" y="174" text-anchor="middle" font-size="9.5" fill="currentColor">real parallelism · cpu_count workers</text>
    <rect x="560" y="226" width="250" height="64" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="685" y="252" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Hybrid orchestrator</text>
    <text x="685" y="272" text-anchor="middle" font-size="9.5" fill="currentColor">process pool + bounded queue + backpressure</text>
    <!-- Edges -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <polyline points="130,160 170,160" marker-end="url(#ah-dec)"/>
      <polyline points="230,112 230,62 560,62" marker-end="url(#ah-dec)"/>
      <polyline points="230,208 230,250 315,250" marker-end="url(#ah-dec)"/>
      <polyline points="380,205 380,160 560,160" marker-end="url(#ah-dec)"/>
      <polyline points="445,250 505,250 505,258 560,258" marker-end="url(#ah-dec)"/>
    </g>
    <!-- Edge labels -->
    <text x="395" y="54" text-anchor="middle" font-size="10" font-style="italic" fill="currentColor">I/O-bound</text>
    <text x="272" y="242" text-anchor="middle" font-size="10" font-style="italic" fill="currentColor">CPU-bound</text>
    <text x="468" y="152" text-anchor="middle" font-size="10" font-style="italic" fill="currentColor">ample</text>
    <text x="533" y="244" text-anchor="middle" font-size="10" font-style="italic" fill="currentColor">tight</text>
  </g>
</svg>

The runtime shape that carries this is a streaming producer/consumer pipeline: a chunker partitions the dataset, a bounded queue paces the work, a fixed pool of workers validates each chunk, and a result sink aggregates verdicts while feeding memory pressure back to the chunker.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 44 832 227" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Streaming validation pipeline. A large dataset is partitioned by a chunker, paced through a bounded queue, fanned out to three worker coroutines, and aggregated into a result sink; the sink feeds a backpressure signal back to the chunker when memory crosses its threshold.">
  <rect class="svg-bg" x="-6" y="44" width="832" height="227" fill="var(--bg)"/>
  <title>Streaming async validation pipeline with backpressure</title>
  <desc>Left to right: a large dataset feeds a chunker that partitions by spatial index or feature count. The chunker pushes into a bounded queue with a maxsize of N. The queue fans out to three worker coroutines that each validate a chunk. The workers converge on a result sink that records pass, fail, and metrics. A dashed feedback arrow runs from the sink back to the chunker, labelled memory over threshold and backpressure, pausing enqueue until in-flight chunks drain.</desc>
  <defs>
    <marker id="ah-pipe" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="var(--brand, currentColor)" stroke="none"/>
    </marker>
  </defs>
  <g font-family="sans-serif">
    <rect x="10" y="120" width="110" height="56" rx="8" stroke-width="1.5"/>
    <text x="65" y="152" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Large dataset</text>
    <rect x="150" y="120" width="130" height="56" rx="8" stroke-width="1.5"/>
    <text x="215" y="145" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Chunker</text>
    <text x="215" y="161" text-anchor="middle" font-size="9" fill="currentColor">spatial index / count</text>
    <rect x="310" y="120" width="120" height="56" rx="8" stroke-width="1.5"/>
    <text x="370" y="145" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Bounded queue</text>
    <text x="370" y="161" text-anchor="middle" font-size="9" fill="currentColor">maxsize = N</text>
    <rect x="470" y="60" width="150" height="44" rx="8" stroke-width="1.5"/>
    <text x="545" y="86" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Worker coroutine 1</text>
    <rect x="470" y="126" width="150" height="44" rx="8" stroke-width="1.5"/>
    <text x="545" y="152" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Worker coroutine 2</text>
    <rect x="470" y="192" width="150" height="44" rx="8" stroke-width="1.5"/>
    <text x="545" y="218" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Worker coroutine 3</text>
    <rect x="660" y="110" width="150" height="76" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="735" y="138" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Result sink</text>
    <text x="735" y="156" text-anchor="middle" font-size="9.5" fill="currentColor">pass / fail</text>
    <text x="735" y="170" text-anchor="middle" font-size="9.5" fill="currentColor">+ metrics</text>
    <!-- Forward edges -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <polyline points="120,148 150,148" marker-end="url(#ah-pipe)"/>
      <polyline points="280,148 310,148" marker-end="url(#ah-pipe)"/>
      <polyline points="430,148 450,148 450,82 470,82" marker-end="url(#ah-pipe)"/>
      <polyline points="430,148 470,148" marker-end="url(#ah-pipe)"/>
      <polyline points="430,148 450,148 450,214 470,214" marker-end="url(#ah-pipe)"/>
      <polyline points="620,82 640,82 640,148 660,148" marker-end="url(#ah-pipe)"/>
      <polyline points="620,148 660,148" marker-end="url(#ah-pipe)"/>
      <polyline points="620,214 640,214 640,148 660,148" marker-end="url(#ah-pipe)"/>
    </g>
    <!-- Backpressure feedback -->
    <polyline points="735,186 735,255 215,255 215,176" stroke="var(--brand, currentColor)" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#ah-pipe)"/>
    <text x="475" y="248" text-anchor="middle" font-size="10" font-style="italic" fill="currentColor">memory over threshold · backpressure</text>
  </g>
</svg>

## Execution strategy taxonomy

Choosing a concurrency model is a function of what each validation rule actually does to a chunk. I/O-bound checks (asset retrieval, format parity reads) starve under threads but thrive on coroutines; CPU-bound checks (topology, reprojection) need real parallelism via processes. The table below maps the common spatial workloads to a recommended model, the unit each chunk should be measured in, and a starting bound for concurrency.

| Workload | Concurrency model | Chunk unit | Tolerance strategy | Starting bound |
| --- | --- | --- | --- | --- |
| Asset retrieval (S3/GCS/object store) | `asyncio` + `aiobotocore` | bytes (multipart) | n/a (transport only) | 16–64 in-flight requests |
| Attribute & metadata checks | `asyncio` task group | feature count | exact match / normalized | 1k–10k features per batch |
| Cross-format parity reads | `asyncio` + thread offload | feature count | geometry hash + attribute delta | 8–16 concurrent file pairs |
| Geometry validity (`is_valid`, ring closure) | `ProcessPoolExecutor` | spatial-index tiles | absolute XY tolerance | `os.cpu_count()` workers |
| Topology rules (adjacency, slivers) | `ProcessPoolExecutor` | spatial-index tiles | snap tolerance + DE-9IM | `os.cpu_count()` workers |
| CRS / reprojection verification | `ProcessPoolExecutor` | spatial-index tiles | relative error bound | `os.cpu_count()` workers |

The recurring split is I/O-bound versus CPU-bound. A single orchestrator can host both: an `asyncio` event loop dispatches I/O coroutines directly and pushes CPU-bound work onto a process pool via `loop.run_in_executor`, keeping the loop responsive while heavy geometry math runs on dedicated cores.

## Pipeline-first architecture and memory-safe execution

Memory safety is non-negotiable when processing large spatial datasets. Loading an entire GeoParquet, Shapefile, or GPKG layer into RAM before validation guarantees an OOM kill in a containerized CI runner. The pattern enforces a streaming, chunk-based ingestion strategy: data is partitioned by spatial index (H3, S2, or quadtree tiles) or by feature count, then dispatched to worker coroutines through a bounded queue.

```yaml
# async_validation_config.yaml
execution:
  mode: async
  chunk_strategy: spatial_index
  chunk_size_mb: 256
  max_concurrent_workers: 8
  backpressure_threshold: 0.75
  memory_limit_mb: 4096
  timeout_per_chunk_s: 120
  retry_policy:
    max_attempts: 3
    exponential_backoff: true
```

The design decouples ingestion, validation execution, and result aggregation. Workers pull chunks from a bounded queue, apply validation rules, and push structured results — pass/fail, error geometries, metric deltas — to a centralized sink. The bound on the queue is what makes the pipeline memory-safe: it caps the number of in-flight chunks so peak resident memory is roughly `max_concurrent_workers × chunk_size_mb` plus per-worker overhead, regardless of total dataset size.

Backpressure closes the loop. When the sink observes that resident memory has crossed `backpressure_threshold` of `memory_limit_mb`, it stops the chunker from enqueuing new work until in-flight chunks drain. In `asyncio`, an `asyncio.Queue(maxsize=N)` provides this for free: `await queue.put(chunk)` suspends the producer when the queue is full, so the chunker naturally paces itself to consumer throughput without a manual polling loop.

## Bounded concurrency and the orchestrator

The orchestrator owns the event loop and the lifecycle of the worker set. Bounded concurrency means there is always an explicit ceiling on simultaneous work — never an unbounded `asyncio.gather` over a generator of a billion features. A `Semaphore` (for coroutine fan-out) or a fixed-size queue with a fixed worker count (for the producer/consumer shape) both express the bound; the queue shape is preferred for validation because it gives you backpressure and graceful drain in one structure.

```python
# inline sketch: a Semaphore caps coroutine fan-out
sem = asyncio.Semaphore(max_concurrent_workers)

async def guarded(chunk):
    async with sem:            # never more than N validations at once
        return await validate_chunk(chunk)
```

## Strict tolerance configuration and state management

Spatial QA requires deterministic tolerance enforcement across distributed workers, and async execution introduces a real state-propagation hazard: tolerance thresholds, CRS definitions, and precision rules must be serialized into every worker context without drift. A worker that inherits a slightly different `xy_tolerance` — or silently falls back to a process-default CRS — will produce verdicts that disagree with its siblings.

The pattern is to freeze configuration into an immutable object at pipeline bootstrap, validate it once, and inject the same frozen instance into each worker. Tolerance configuration must explicitly define:

- **Geometric precision** — coordinate rounding and vertex snapping thresholds applied before any spatial predicate is evaluated.
- **CRS alignment** — mandatory on-the-fly reprojection or a strict CRS-match gate that fails fast rather than distorting metrics silently.
- **Attribute drift limits** — acceptable variance for numeric fields, string normalization rules, and null-handling policy.

For numeric comparisons the verdict should rest on a relative error bound rather than a raw difference, so the threshold scales with coordinate magnitude. A measured value $\hat{x}$ passes against expected $x$ when

$$\frac{\lvert \hat{x} - x \rvert}{\max(\lvert x \rvert,\ \varepsilon_0)} \le \tau$$

where $\tau$ is the configured relative tolerance and $\varepsilon_0$ guards the division near zero. Freezing $\tau$ and $\varepsilon_0$ at bootstrap is what eliminates the floating-point accumulation and per-worker environment divergence that otherwise make concurrent runs non-reproducible. This directly supports [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/): ring-closure checks, self-intersection detection, and minimum-area thresholds are then evaluated against identical mathematical baselines on every core.

## Domain-specific worker routing

Async execution does not replace spatial validation logic; it accelerates its application by routing each validation domain to the pool best suited to its computational profile.

- **Topology rule enforcement** — CPU-intensive operations such as adjacency validation, sliver-polygon detection, and network connectivity checks are offloaded to isolated `ProcessPoolExecutor` instances, then aggregated into a single violation report keyed by feature ID and rule code. See [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) for the rule set itself.
- **Attribute and metadata checks** — lightweight schema validation, enum compliance, and metadata-completeness checks run on high-throughput I/O coroutines, parallelizing across thousands of features per second without saturating CPU cores. The check definitions live in [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/).
- **Cross-format parity testing** — async workers read source and target formats (for example GeoJSON to GeoParquet) concurrently, compute geometry hashes, and compare attribute deltas so that disk or network latency never stalls the parity loop. The comparison contract is defined in [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/).

## Production-grade Python implementation

The orchestrator below partitions a GeoParquet dataset by row-group, validates each chunk inside a process pool with frozen tolerances, and asserts an aggregate verdict from `pytest`. It targets Shapely 2.x, GeoPandas 0.14+, and pytest 7+.

```python
# test_async_validation.py
import asyncio
import os
from dataclasses import dataclass
from concurrent.futures import ProcessPoolExecutor

import geopandas as gpd
import pyarrow.parquet as pq
import pytest
from shapely import make_valid  # Shapely 2.x
from shapely.validation import explain_validity


@dataclass(frozen=True)
class Tolerances:
    xy_tolerance: float = 1e-6      # ~0.1 m near the equator in EPSG:4326
    min_area: float = 1e-9
    target_crs: str = "EPSG:4326"


def validate_chunk(parquet_path: str, row_group: int, tol: Tolerances) -> dict:
    """Runs in a worker process: pure, deterministic, no shared mutable state."""
    table = pq.ParquetFile(parquet_path).read_row_group(row_group)
    gdf = gpd.GeoDataFrame.from_arrow(table)

    # Strict CRS gate — fail fast rather than silently reproject.
    if gdf.crs is None or gdf.crs.to_string() != tol.target_crs:
        return {"row_group": row_group, "failures": ["crs_mismatch"], "count": len(gdf)}

    failures = []
    for fid, geom in zip(gdf.index, gdf.geometry, strict=True):
        if geom is None or geom.is_empty:
            failures.append((fid, "empty_geometry"))
            continue
        if not geom.is_valid:
            failures.append((fid, explain_validity(geom)))
            continue
        if geom.area < tol.min_area and geom.geom_type in ("Polygon", "MultiPolygon"):
            failures.append((fid, "below_min_area"))
    return {"row_group": row_group, "failures": failures, "count": len(gdf)}


async def run_validation(parquet_path: str, tol: Tolerances, max_workers: int) -> dict:
    loop = asyncio.get_running_loop()
    n_groups = pq.ParquetFile(parquet_path).num_row_groups
    sem = asyncio.Semaphore(max_workers)  # bound in-flight chunks

    with ProcessPoolExecutor(max_workers=max_workers) as pool:
        async def one(rg: int) -> dict:
            async with sem:  # backpressure: never exceed max_workers chunks
                return await loop.run_in_executor(pool, validate_chunk, parquet_path, rg, tol)

        results = await asyncio.gather(*(one(rg) for rg in range(n_groups)))

    total = sum(r["count"] for r in results)
    failures = [f for r in results for f in r["failures"]]
    return {"features": total, "failures": failures}


@pytest.mark.parametrize("dataset", ["fixtures/parcels_50m.parquet"])
def test_large_dataset_is_valid(dataset):
    tol = Tolerances()  # frozen config injected identically into every worker
    report = asyncio.run(run_validation(dataset, tol, max_workers=os.cpu_count()))
    assert report["failures"] == [], (
        f"{len(report['failures'])} invalid features across {report['features']}"
    )
```

Two properties make this deterministic: `validate_chunk` is a pure function of `(path, row_group, tol)` with no shared mutable state, and the frozen `Tolerances` dataclass is pickled identically into every process. Reordering chunks or changing `max_workers` cannot change the failure set — only how fast it is produced.

## PostGIS / database-side counterparts

When the dataset already lives in PostGIS, push the heavy geometry work to the database and let the async layer parallelize over spatial partitions rather than over rows in Python. Each coroutine validates one tile of a spatial grid, and `ST_SubdivideHints`-style tiling keeps per-query memory bounded.

```sql
-- Validate one tile; the async layer fans this out per grid cell.
SELECT feature_id, ST_IsValidReason(geom) AS reason
FROM   parcels
WHERE  geom && ST_TileEnvelope(:zoom, :x, :y)   -- GiST-indexed bbox prefilter
  AND  NOT ST_IsValid(geom);
```

```python
# Async fan-out over tiles with asyncpg; bound concurrency with a pool size.
import asyncpg

async def validate_tiles(dsn, tiles, pool_size=8):
    pool = await asyncpg.create_pool(dsn, min_size=pool_size, max_size=pool_size)
    sem = asyncio.Semaphore(pool_size)

    async def one(z, x, y):
        async with sem, pool.acquire() as conn:
            return await conn.fetch(
                "SELECT feature_id, ST_IsValidReason(geom) AS reason "
                "FROM parcels WHERE geom && ST_TileEnvelope($1,$2,$3) "
                "AND NOT ST_IsValid(geom)", z, x, y)

    rows = await asyncio.gather(*(one(z, x, y) for (z, x, y) in tiles))
    return [r for batch in rows for r in batch]
```

Bounding the connection pool to the same number as the semaphore prevents the classic failure where async fan-out opens thousands of connections and exhausts `max_connections` on the server.

## Pipeline integration and observability

Platform and DevOps teams should treat async spatial validation as a first-class CI/CD stage, governed by the same precision rules as the rest of the [core geospatial QA architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/). Three controls matter most.

- **Resource guardrails** — set `memory_limit_mb` and a CPU quota in the Kubernetes or Compose manifest, and pin native dependency versions (libgeos, PROJ, GDAL) in the runner image so floating-point behavior is identical between local and CI. A `SIGTERM`-aware drain routine should finish in-flight chunks before the process exits, so a graceful shutdown never reports false failures.
- **Structured telemetry** — instrument workers with OpenTelemetry or Prometheus and track `chunks_processed`, `validation_failures`, `backpressure_events`, and `worker_pool_utilization`, correlated by a trace ID so a slow spatial predicate can be isolated to a specific tile. Emit failures as machine-readable records (feature ID, rule code, reason) rather than log strings.
- **Retry and circuit breaking** — apply exponential backoff to transient I/O failures (object-store throttling, network timeouts) and a circuit breaker to fail fast when a downstream service degrades, preserving runner capacity instead of burning the CI budget on doomed retries.

For fixtures large enough to exercise this path, generate them with the [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) patterns rather than copying production extracts into the repo.

## Where the Concurrency Limit Should Actually Come From

The number passed to a semaphore is usually chosen by feel, and that is why so many async validation pipelines either crawl or fall over. The limit is not a preference; it is derived from whichever resource the workload is actually bounded by, and the three cases give three different formulas.

For an **I/O-bound** stage — reading tiles from object storage, querying a remote service — the limit is set by the downstream system's tolerance, not by your machine. Start from the connection pool size or the provider's concurrent-request budget, and stay below it; exceeding it converts a fast pipeline into a source of throttling errors and retries that make the stage slower than a serial one. For a **CPU-bound** stage the ceiling is core count, and the useful number is cores minus one so the event loop stays responsive. For a **memory-bound** stage the limit is the container memory divided by the peak footprint of a single unit of work, which for geometry means the largest partition rather than the average one.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three formulas for a concurrency limit, one per bottleneck. For an I/O-bound stage the limit comes from the downstream connection pool or request budget, and exceeding it produces throttling and retries. For a CPU-bound stage the limit is core count minus one, leaving the event loop responsive; exceeding it produces context-switch thrash. For a memory-bound stage the limit is the container memory divided by the peak footprint of the largest partition, and exceeding it produces an out-of-memory kill that presents as a vanished worker. A footer notes that the binding constraint is the smallest of the three, so all three must be computed.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Deriving the concurrency limit from the binding resource</title>
  <desc>Three cards, one per bottleneck. The I/O-bound card gives the limit as the downstream pool size or request budget, and names throttling and retry storms as the symptom of exceeding it. The CPU-bound card gives the limit as core count minus one and names context-switch thrash as the symptom. The memory-bound card gives the limit as container memory divided by the peak footprint of the largest partition, and names an out-of-memory kill, which appears as a worker that simply vanished, as the symptom. A footer states that the effective limit is the minimum of the three, so a pipeline that computes only one of them will eventually be limited by a resource it never measured.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="252" height="164" rx="9" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="134" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">I/O-bound</text>
    <text x="24" y="82" font-size="10.5" font-weight="bold" fill="currentColor">limit = downstream pool size</text>
    <text x="24" y="102" font-size="10" fill="currentColor">or the provider&#8217;s request budget</text>
    <text x="24" y="130" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">EXCEEDING IT GIVES</text>
    <text x="24" y="150" font-size="10" fill="currentColor">throttling, then a retry storm</text>
    <text x="24" y="170" font-size="10" fill="currentColor">slower than running serially</text>
    <rect x="274" y="26" width="252" height="164" rx="9" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="400" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">CPU-bound</text>
    <text x="290" y="82" font-size="10.5" font-weight="bold" fill="currentColor">limit = cores &#8722; 1</text>
    <text x="290" y="102" font-size="10" fill="currentColor">one core left for the event loop</text>
    <text x="290" y="130" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">EXCEEDING IT GIVES</text>
    <text x="290" y="150" font-size="10" fill="currentColor">context-switch thrash</text>
    <text x="290" y="170" font-size="10" fill="currentColor">throughput falls as limit rises</text>
    <rect x="540" y="26" width="252" height="164" rx="9" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="666" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Memory-bound</text>
    <text x="556" y="82" font-size="10.5" font-weight="bold" fill="currentColor">limit = memory / peak partition</text>
    <text x="556" y="102" font-size="10" fill="currentColor">largest partition, not the mean</text>
    <text x="556" y="130" font-size="10" font-weight="bold" fill="currentColor" letter-spacing=".03em">EXCEEDING IT GIVES</text>
    <text x="556" y="150" font-size="10" fill="currentColor">an OOM kill</text>
    <text x="556" y="170" font-size="10" fill="currentColor">reads as &#8220;the worker vanished&#8221;</text>
    <line x1="8" y1="212" x2="792" y2="212" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="232" font-size="10.5" fill="currentColor">The effective limit is the minimum of the three. A pipeline that computes only one of them is eventually bounded by a resource nobody measured —</text>
    <text x="8" y="250" font-size="10.5" fill="currentColor">and the memory case is the one that fails without an error message you can search for.</text>
  </g>
</svg>

Because the effective limit is the minimum of the three, a pipeline should compute all three and take the smallest, rather than tuning whichever one it happens to have measured. The values also move independently over time: a storage provider raises its request budget, a runner gets more cores, a dataset grows so the largest partition doubles. Deriving the limit at start-up from configuration and observed machine properties, rather than hard-coding a literal, means the pipeline adapts instead of quietly running at yesterday's ceiling.

The memory case deserves the "largest partition, not the mean" caveat because spatial data is heavily skewed. A country-level dataset partitioned by administrative area has one partition containing a capital city with two orders of magnitude more geometry than the median. Sizing concurrency from the average produces a pipeline that runs beautifully for hours and then dies on the one partition that mattered — and because an out-of-memory kill leaves no traceback, the symptom is a job that simply stops, which is the hardest failure mode to attribute.

## Common failure modes and gotchas

1. **Unbounded fan-out.** `asyncio.gather` over a generator of every feature schedules them all at once; resident memory tracks the dataset, not the worker bound. Always gate fan-out with a `Semaphore` or a `maxsize` queue.
2. **Tolerance drift between workers.** A worker that re-reads config from the environment, or inherits a process-default CRS, produces verdicts that disagree with its siblings. Freeze tolerances at bootstrap and pickle one immutable instance into every process.
3. **Chunk boundaries splitting features.** Partitioning by byte offset can cut a multi-part feature across two chunks, hiding a topology violation that only appears when the parts are evaluated together. Partition by spatial index or complete feature, never mid-record.
4. **Connection-pool exhaustion.** PostGIS fan-out that acquires a connection per coroutine without a bounded pool will exceed `max_connections` and fail under load. Bind pool size to the concurrency semaphore.
5. **Anti-meridian and polar tiles.** Spatial-index chunking near ±180° longitude or the poles produces envelopes that wrap or degenerate; a tile prefilter can then silently drop features. Test the chunker explicitly against anti-meridian and polar fixtures.
6. **Lost exceptions in detached tasks.** A coroutine launched with `asyncio.create_task` and never awaited can fail silently, so a chunk is skipped and the suite reports green. Await every task (or use `asyncio.TaskGroup` on Python 3.11+, which propagates the first exception).
7. **CPU work on the event loop.** Running Shapely topology checks directly inside a coroutine blocks the loop and serializes everything; offload CPU-bound predicates to `run_in_executor` with a process pool.

## Conclusion

Async execution turns geospatial QA from a sequential bottleneck into a horizontally scalable stage without ever changing a verdict: memory-safe chunking caps peak RAM, bounded concurrency caps in-flight work, and frozen tolerances keep every worker mathematically identical. Apply it as the throughput layer of [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/), and the same deterministic checks that guard a small fixture will guard a petabyte-scale dataset with predictable latency and audit-ready traceability.

## Related

- [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/)
- [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/)
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/)
- [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/)
- [Setting Up Spatial Tolerance Thresholds in Assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/)
- Up: [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/)
