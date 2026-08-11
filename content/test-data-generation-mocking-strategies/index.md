---
title: "Test Data Generation & Mocking Strategies"
description: "A production-grade reference for generating deterministic synthetic geospatial fixtures — vector, raster, and edge-case geometries — with strict tolerance, CRS, CI/CD, and governance controls."
slug: test-data-generation-mocking-strategies
type: overview
breadcrumb: "Test Data Generation & Mocking"
datePublished: 2025-02-18
dateModified: 2026-07-13
math: true
---
# Test Data Generation & Mocking Strategies

Test data generation and mocking is the engineering discipline that produces deterministic, schema-constrained spatial fixtures so that every geometric assertion, projection, and spatial index operation can be validated without touching production extracts. It is the supply chain for everything else in geospatial QA: this discipline sits at the root of [geospatial data testing](https://www.geospatialdatatesting.org/) alongside the sibling disciplines of [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) and [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/), feeding both with reproducible inputs. Traditional QA that relies on static production snapshots or hand-crafted fixtures introduces non-determinism, coordinate drift, and hidden topological defects that surface only at scale. A rigorous implementation enforces deterministic seeding, explicit tolerance boundaries, and schema-first mocking so that engineering teams can validate spatial logic across ephemeral environments with byte-level reproducibility.

## What This Discipline Covers

In the context of a spatial data pipeline, test data generation is the stage that materialises inputs *before* validation runs: it converts a declarative contract (geometry types, CRS, attribute schema, edge-case requirements) into concrete fixtures that flow into unit, integration, and end-to-end stages. It is distinct from validation itself — the assertions live in [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/) — and distinct from the mocking of *connections and services*, which is covered under [mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/). Here the concern is the *data itself*: synthetic vectors, mock rasters, and deliberately malformed geometries, each generated programmatically and versioned as a first-class artifact.

The discipline decomposes into three generation modalities and a set of cross-cutting controls. The modalities are [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) for points, lines, and polygons; [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) for multi-band and multi-dimensional arrays; and [Edge Case Spatial Data Creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/) for the degenerate geometries that break naive validators. The cross-cutting controls — precision policy, fixture versioning, [CI/CD integration](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/), and governance — apply uniformly across all three, and the generated fixtures feed declarative contracts through [Great Expectations spatial expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/).

## Architectural Foundations for Spatial Test Data

Production spatial testing requires a fundamental shift from ad-hoc sample files to programmatic fixture generation. The architecture must decouple test data creation from validation logic, treating spatial mocks as versioned artifacts with explicit metadata contracts. That separation of concerns rests on three non-negotiable principles:

* **Deterministic Seeding:** All coordinate generation, attribute sampling, and topology construction must derive from fixed random seeds or closed-form mathematical generators. This guarantees identical outputs across local workstations, GitHub Actions runners, and staging clusters.
* **Schema-First Mocking:** GeoJSON, (Geo)Parquet, PostGIS, and GDAL-compatible formats require strict schema enforcement before geometry construction. Attribute types, nullable constraints, and spatial reference identifiers (SRIDs) are validated prior to geometry instantiation to prevent silent type coercion during serialization.
* **Ephemeral Fixture Lifecycle:** Test data should be generated in-memory or within isolated temporary directories, with explicit teardown hooks to prevent disk bloat and cross-test contamination. Memory-mapped arrays and GDAL Virtual Datasets (VRTs) are strongly preferred for large vector/raster mocks to minimise I/O overhead.

<figure class="diagram">
<svg class="tdg-svg" viewBox="0 0 980 320" role="img" aria-labelledby="tdg-flow-title tdg-flow-desc" preserveAspectRatio="xMidYMid meet">
  <rect class="svg-bg" x="0" y="0" width="980" height="320" fill="var(--bg)"/>
  <title id="tdg-flow-title">Canonical test-data generation flow</title>
  <desc id="tdg-flow-desc">A schema contract and a deterministic seed feed a programmatic generator, which fans out to three modalities — synthetic vectors, mock rasters, and edge-case geometries — that converge on a single ephemeral fixture; the fixture is validated against its own contract and then torn down.</desc>
  <style>
    .tdg-svg text{font-family:inherit;fill:currentColor}
    .tdg-svg .t{font-size:13px;font-weight:600}
    .tdg-svg .s{font-size:10px;opacity:.62}
    .tdg-svg .box{fill:var(--surface);stroke:currentColor;stroke-opacity:.42;stroke-width:1.5}
    .tdg-svg .lk{fill:none;stroke:currentColor;stroke-opacity:.55;stroke-width:1.6}
  </style>
  <defs>
    <marker id="tdg-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="currentColor" fill-opacity=".75"/>
    </marker>
  </defs>
  <!-- inputs -->
  <rect class="box" x="8" y="56" width="132" height="52" rx="9"/>
  <text class="t" x="74" y="80" text-anchor="middle">Schema contract</text>
  <text class="s" x="74" y="96" text-anchor="middle">types · SRID · nullability</text>
  <rect class="box" x="8" y="196" width="132" height="44" rx="9"/>
  <text class="t" x="74" y="223" text-anchor="middle">Deterministic seed</text>
  <!-- generator -->
  <rect class="box" x="172" y="122" width="132" height="56" rx="9" style="stroke:var(--accent-purple);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="238" y="147" text-anchor="middle">Programmatic</text>
  <text class="t" x="238" y="164" text-anchor="middle">generation</text>
  <!-- modalities -->
  <rect class="box" x="336" y="32" width="132" height="52" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="402" y="63" text-anchor="middle">Synthetic vectors</text>
  <rect class="box" x="336" y="126" width="132" height="52" rx="9" style="stroke:var(--accent-blue);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="402" y="157" text-anchor="middle">Mock rasters</text>
  <rect class="box" x="336" y="220" width="132" height="52" rx="9" style="stroke:var(--accent-amber);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="402" y="244" text-anchor="middle">Edge-case</text>
  <text class="t" x="402" y="261" text-anchor="middle">geometries</text>
  <!-- fixture -->
  <rect class="box" x="506" y="122" width="132" height="56" rx="9"/>
  <text class="t" x="572" y="147" text-anchor="middle">Ephemeral fixture</text>
  <text class="s" x="572" y="164" text-anchor="middle">in-memory / temp dir</text>
  <!-- validate -->
  <rect class="box" x="674" y="122" width="132" height="56" rx="9" style="stroke:var(--brand-strong);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="740" y="147" text-anchor="middle">Validate</text>
  <text class="s" x="740" y="164" text-anchor="middle">against contract</text>
  <!-- teardown -->
  <rect class="box" x="840" y="126" width="128" height="48" rx="9"/>
  <text class="t" x="904" y="155" text-anchor="middle">Teardown</text>
  <!-- links -->
  <path class="lk" d="M140,82 C158,82 158,140 172,140" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M140,218 C158,218 158,164 172,164" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M304,142 C320,142 320,58 336,58" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M304,152 L336,152" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M304,162 C320,162 320,246 336,246" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M468,58 C488,58 488,142 506,142" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M468,152 L506,152" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M468,246 C488,246 488,162 506,162" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M638,150 L674,150" marker-end="url(#tdg-arrow)"/>
  <path class="lk" d="M806,150 L840,150" marker-end="url(#tdg-arrow)"/>
</svg>
</figure>

The diagram above shows the canonical flow: a schema contract and a seed enter the generator, which fans out to the three modalities, converges on an ephemeral fixture, and is validated against its own contract before teardown. The remaining sections walk each stage in production detail.

## Deterministic Vector Synthesis

The first generation stage is vector synthesis, and it is where [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) provides the foundational patterns for deterministic point, line, and polygon fixtures that align with production indexing strategies. Vector mocking requires precise control over geometry primitives, coordinate sequences, and spatial-index behaviour. Production implementations typically lean on Shapely 2.x and GeoPandas 0.14+ to construct geometries programmatically while bypassing file-I/O bottlenecks, enforcing CRS consistency, validating topology at generation time, and simulating realistic attribute distributions without sanitised production extracts.

When architecting synthetic vector pipelines, engineers must prioritise coordinate precision, bounding-box constraints, and spatial-index alignment. Key implementation considerations include:

* **WKT/GeoJSON serialization control:** Avoid implicit float truncation by explicitly fixing decimal precision during serialization. Use `shapely.set_precision()` on a defined grid size before `shapely.to_wkt()` so the same precision model governs both construction and output, preventing the precision loss that silently breaks spatial joins.
* **CRS & SRID enforcement:** Mock geometries must carry explicit EPSG codes. Relying on an implicit `None` CRS causes downstream projection failures in `pyproj` and PostGIS `ST_Transform`. A `GeoDataFrame` constructed without `crs=` should be treated as a generation error, not a warning.
* **Spatial-index pre-alignment:** Generate bounding boxes that intentionally overlap or align with the production R-tree / STRtree partitioning scheme to exercise index-pruning logic under CI conditions rather than only in production.

The snippet below shows the version-correct Shapely 2.x precision idiom — note that `set_precision` returns a *new* geometry and is applied before serialization, not after:

```python
import numpy as np
from shapely import Point, set_precision, to_wkt

rng = np.random.default_rng(42)               # deterministic seed
xs = rng.uniform(500_000, 600_000, 1_000)     # EPSG:32618 easting (metres)
ys = rng.uniform(4_500_000, 4_600_000, 1_000) # northing (metres)

# 1 mm grid: every coordinate snaps to the same precision model the
# production pipeline uses, so WKT round-trips are byte-stable.
geoms = [set_precision(Point(x, y), grid_size=0.001) for x, y in zip(xs, ys)]
wkt = [to_wkt(g, rounding_precision=3) for g in geoms]
```

Vector outputs frequently double as ground truth for raster validation, so they are generated first and their extents and seeds are shared downstream — covered next.

## Raster & Multi-Dimensional Mocking

The second stage is raster synthesis, and [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) covers production-ready approaches for simulating multi-band imagery, DEMs, and time-series stacks without storage penalties. Raster mocking introduces complexity that vector mocking does not: band alignment, affine transform matrices, compression codecs, nodata handling, and CRS projection artifacts. Unlike vectors, raster fixtures require deterministic pixel arrays, an explicit geotransform, and metadata sidecars to simulate real sensor outputs.

Engineers should generate raster mocks with `rasterio` and `xarray`, constructing in-memory datasets with controlled dimensions, dtypes, and chunking. Critical patterns include:

* **Affine-transform determinism:** Hardcode the `Affine` transform so pixel-to-world mapping is identical across runs. The transform — origin, pixel size, rotation — is the raster equivalent of a CRS contract and must be pinned, never inferred.
* **Compression & tiling simulation:** Mock compressed, tiled formats (LZW, DEFLATE, ZSTD) to validate read/write throughput and memory footprint under constrained CI runner resources, where an uncompressed full-resolution array would exhaust the runner.
* **Chunked I/O validation:** Use `rasterio.windows` to verify that spatial clipping and windowed reads behave identically across local and distributed execution.

The example below builds a deterministic two-band raster entirely in memory using a `MemoryFile`, with a pinned transform and an explicit CRS — no disk artifact is created:

```python
import numpy as np
import rasterio
from rasterio.io import MemoryFile
from rasterio.transform import from_origin

rng = np.random.default_rng(7)
band = rng.integers(0, 255, size=(256, 256), dtype="uint8")
transform = from_origin(500_000, 4_600_000, 10.0, 10.0)  # 10 m pixels, pinned

profile = dict(driver="GTiff", height=256, width=256, count=2,
               dtype="uint8", crs="EPSG:32618", transform=transform,
               compress="deflate", tiled=True, blockxsize=128, blockysize=128)

with MemoryFile() as mem:
    with mem.open(**profile) as dst:
        dst.write(band, 1)
        dst.write(band[::-1, :], 2)   # second band: deterministic mirror
    with mem.open() as src:
        assert src.transform == transform   # transform survives round-trip
```

Because the raster shares its seed and extent with the vector stage, cross-modal checks — rasterising a synthetic polygon layer and asserting zonal-statistic parity — become deterministic, which feeds directly into the parity strategy in [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/).

## Edge Cases & Topological Stress Testing

The third stage deliberately manufactures failure. [Edge Case Spatial Data Creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/) details methodologies for synthesising sliver polygons, precision-collapse scenarios, and topology violations, and it pairs with the assertion side of [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) and [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/). Real-world spatial logic routinely fails on degenerate geometries, self-intersections, invalid rings, and CRS boundary crossings. Relying solely on happy-path fixtures masks critical vulnerabilities in topology validation and spatial-predicate evaluation, so stress fixtures must intentionally violate OGC Simple Features validity rules to prove that validators catch and route errors correctly.

Implementation priorities include:

* **Self-intersecting & bowtie polygons:** Generate geometries that trigger `ST_IsValid` / GEOS validity failures to verify error-handling middleware actually rejects them rather than serialising garbage downstream.
* **CRS boundary & dateline crossings:** Mock features spanning ±180° longitude or near-polar latitudes to validate coordinate wrapping and reprojection edge cases that silently corrupt area and length calculations.
* **Precision loss & floating-point drift:** Introduce sub-millimetre coordinate perturbations to test tolerance thresholds in spatial joins and overlay operations.
* **Empty and mixed-dimension geometries:** Emit empty geometries, `GEOMETRYCOLLECTION`s, and mixed Z/M coordinate features to confirm that serializers and validators degrade gracefully rather than raising opaque exceptions.

The anti-meridian case is the canonical trap and is worth generating explicitly. A LineString from `179.9°` to `-179.9°` is a ~0.2° hop in reality but a ~359.8° span if longitude wrapping is mishandled — a fixture that asserts the difference is exactly the kind of artifact this stage must produce.

## Precision and Tolerance Policy

Every generation modality shares one cross-cutting concern: how much numerical deviation is acceptable, and in what units. Spatial fixtures must never be compared with exact floating-point equality; instead, every assertion that consumes a fixture works against an explicit tolerance envelope, configured centrally and pinned per CRS. The policy below is the contract that synthetic generators emit and that the validators in [spatial assertion types explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) consume.

| Concern | Geographic CRS (EPSG:4326, degrees) | Projected CRS (EPSG:32618, metres) | Notes |
|---|---|---|---|
| XY snap / grid size | `1e-7` (~1.1 cm at equator) | `1e-3` (1 mm) | Applied via `set_precision` at generation time |
| Round-trip reprojection epsilon | `1e-7` deg | `1e-3` m | Validated after `to_crs()` round-trips |
| Minimum polygon area | `1e-9` deg² | `0.5` m² | Below this, drop as a sliver artifact |
| Hausdorff tolerance (shape parity) | `1e-6` deg | `0.01` m | Shape similarity, not vertex equality |

Tolerance math is bounded, not aspirational. For a generated geometry $g$ and its round-tripped counterpart $g'$ after a forward/inverse CRS transform, the fixture is accepted when the directional Hausdorff distance stays inside the configured envelope $\varepsilon$:

$$d_H(g, g') = \max_{a \in g}\, \min_{b \in g'}\, \lVert a - b \rVert \;\le\; \varepsilon$$

For area-based parity between a synthetic source and its rasterised or reprojected derivative, the relative area delta is bounded by a separate threshold $\tau$:

$$\delta_A = \frac{\lvert A_{\text{out}} - A_{\text{in}} \rvert}{A_{\text{in}}} \;\le\; \tau$$

CRS units matter because the same numeric tolerance means radically different things in degrees versus metres — a `1e-3` tolerance is a millimetre in EPSG:32618 but roughly 100 metres in EPSG:4326. The policy table is therefore always indexed by CRS, never global.

Version pinning is the other half of precision determinism. GEOS, PROJ, and GDAL evolve their geometry and projection algorithms between releases, so an unpinned runtime can change a fixture's coordinates without any code change. Pin the native stack (`libgeos`, `PROJ`, `GDAL`) at the container level and the Python bindings (`shapely==2.x`, `geopandas>=0.14`, `pyproj`, `rasterio`) in `pyproject.toml`, and record the resolved versions in the fixture manifest so a divergence is attributable to a library bump rather than a logic regression.

## Test Data and Fixture Strategy

With precision pinned, fixtures themselves must be treated as versioned artifacts rather than transient scratch files. A fixture is defined by its declarative manifest — spatial extent, feature density, attribute schema, CRS, seed, and the required edge-case set — and the manifest, not the binary output, is the source of truth. Hashing the manifest yields a stable artifact identity: if the manifest hash matches an existing artifact's checksum, generation is skipped, which makes the whole pipeline idempotent and cache-friendly.

Synthetic-data requirements break down by intent:

* **Schema-realistic fixtures** mirror the production attribute contract (types, enums, nullability) at reduced cardinality, used by unit and integration stages.
* **Topology-realistic fixtures** preserve the spatial relationships (adjacency, containment, index density) that production queries depend on, generated with controlled clustering so spatial indexes fragment the way they do in production.
* **Adversarial fixtures** carry the deliberate edge cases — anti-meridian crossings, degenerate and multi-part geometries, mixed Z/M coordinates, empty geometries — that prove validators fail closed.

Fixture versioning follows the artifact, not the test. Each generation run emits a manifest containing SHA-256 checksums, CRS metadata, the resolved library versions, the seed, and a topology-validity report. Downstream consumers verify the checksum before ingestion and resolve fixtures by immutable tag, so a test pinned to `fixture@v3` never silently consumes a regenerated `v4`. Edge-case completeness is itself asserted: the manifest enumerates which adversarial categories the fixture set covers, and a meta-test fails the build if a required category is absent.

How aggressively each stage scales its fixtures is governed by the [GIS test pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) and bounded by the [scoping rules for map data validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/): unit tests consume tiny in-memory fixtures, integration tests consume scoped synthetic layers, and end-to-end tests consume scaled-down snapshots that preserve schema complexity without full-dataset cost.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Where determinism can leak out of a supposedly seeded generator. Four sources are shown feeding the same generation run: an unseeded random module used somewhere in the call chain, the current timestamp used as an identifier or attribute, dictionary or set iteration order in older interpreters, and any use of the process id or hostname. Each produces a fixture whose bytes differ between runs even though a seed was set. The remedy shown is to pass one explicit generator object through the whole call chain and to derive every value from it.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Four leaks that defeat a seeded generator</title>
  <desc>A central generation run receives four contaminating inputs. The first is a call to the global random module somewhere deep in the call chain that was never seeded. The second is the current time used as an identifier, a filename or a timestamp attribute. The third is iteration order over a set or dictionary whose ordering is not guaranteed. The fourth is any use of the process identifier or hostname, typically in a temporary path. Each is drawn as a dashed input marked non-reproducible. The remedy panel states the rule: construct one explicit generator object, pass it down the entire call chain, and derive every value including identifiers and timestamps from it or from the versioned config.</desc>
  <g font-family="sans-serif">
    <rect x="300" y="96" width="200" height="58" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="400" y="120" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">generation run</text>
    <text x="400" y="138" text-anchor="middle" font-size="9.5" fill="currentColor">seed = 20260810</text>
    <rect x="8" y="26" width="212" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="44" font-size="10.5" font-weight="bold" fill="currentColor">unseeded global random</text>
    <text x="24" y="60" font-size="9.5" fill="currentColor">called deep in the chain</text>
    <rect x="8" y="80" width="212" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="98" font-size="10.5" font-weight="bold" fill="currentColor">current timestamp</text>
    <text x="24" y="114" font-size="9.5" fill="currentColor">as id, filename or attribute</text>
    <rect x="8" y="134" width="212" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="152" font-size="10.5" font-weight="bold" fill="currentColor">set / dict iteration order</text>
    <text x="24" y="168" font-size="9.5" fill="currentColor">not guaranteed for sets</text>
    <rect x="8" y="188" width="212" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="206" font-size="10.5" font-weight="bold" fill="currentColor">pid or hostname</text>
    <text x="24" y="222" font-size="9.5" fill="currentColor">usually via a temp path</text>
    <g stroke="var(--accent-amber, currentColor)" stroke-width="1.4">
      <path d="M220 47 C 270 47, 260 110, 294 112" fill="none"/><polygon points="289,107 299,113 288,117" fill="var(--accent-amber, currentColor)" stroke="none"/>
      <line x1="220" y1="101" x2="294" y2="118"/><polygon points="289,113 299,119 288,123" fill="var(--accent-amber, currentColor)" stroke="none"/>
      <line x1="220" y1="155" x2="294" y2="134"/><polygon points="288,129 299,133 289,139" fill="var(--accent-amber, currentColor)" stroke="none"/>
      <path d="M220 209 C 270 209, 260 146, 294 140" fill="none"/><polygon points="288,135 299,139 289,145" fill="var(--accent-amber, currentColor)" stroke="none"/>
    </g>
    <rect x="556" y="80" width="236" height="90" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="674" y="106" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">The remedy</text>
    <text x="572" y="128" font-size="10" fill="currentColor">one explicit generator object,</text>
    <text x="572" y="146" font-size="10" fill="currentColor">threaded through the call chain</text>
    <text x="572" y="162" font-size="10" fill="currentColor">ids and times derived from it</text>
    <line x1="500" y1="125" x2="550" y2="125" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <polygon points="545,120 555,125 545,130" fill="var(--brand, currentColor)" stroke="none"/>
  </g>
</svg>

## CI/CD Integration & Observability

Embedding generation into automated pipelines demands strict lifecycle management and parallel-execution safety. Python-based runners combine `pytest` fixtures with `tempfile`/`contextlib` to guarantee deterministic setup and teardown, and pair synthetic outputs with schema-assertion libraries and spatial-predicate checks before any artifact is promoted.

```python
import pytest
import tempfile
import geopandas as gpd
from shapely.geometry import Point

@pytest.fixture(scope="session")
def deterministic_vector_fixture():
    with tempfile.TemporaryDirectory() as tmpdir:
        gdf = gpd.GeoDataFrame(
            {"id": [1, 2, 3], "geometry": [Point(0, 0), Point(1, 1), Point(2, 2)]},
            crs="EPSG:4326",
        )
        path = f"{tmpdir}/mock_vector.parquet"
        gdf.to_parquet(path)
        yield path
```

Parallel CI execution demands fixture isolation to prevent race conditions during concurrent spatial indexing or database ingestion. Use `pytest-xdist`-compatible temporary directories, scope each worker to its own PostGIS schema or database, and enforce connection-pool limits so concurrent ingestion does not exhaust the server. The same parallelism concerns that govern large-fixture generation are explored under [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/).

The pipeline runs generation in tiered gates:

1. **Pre-merge gate (fast):** Generate small in-memory fixtures, assert schema and `ST_IsValid` topology, and verify the manifest checksum. This must complete in seconds so it can block every pull request.
2. **Nightly job (deep):** Regenerate the full adversarial fixture set at production cardinality, run cross-format and zonal-statistic parity, and profile spatial-index build times against SLA thresholds.
3. **Promotion:** Artifacts passing both tiers are pushed to an immutable registry (S3, Azure Blob, or Git LFS) with version tags that downstream suites resolve deterministically.

Observability turns generation from a black box into a measured stage. Emit metrics in a Prometheus/OpenTelemetry-compatible shape — `fixture_generation_seconds`, `fixture_feature_count`, `topology_invalid_total`, `precision_drift_max` — and tag them with the fixture version and CRS so dashboards can trend drift over time. Generation events should be logged as structured JSON rather than free text, for example:

```json
{
  "event": "fixture_generated",
  "fixture": "synthetic_vectors@v7",
  "crs": "EPSG:32618",
  "seed": 42,
  "feature_count": 50000,
  "topology_invalid": 0,
  "precision_drift_max_m": 0.0008,
  "geos_version": "3.12.1",
  "proj_version": "9.3.1",
  "sha256": "9f2c…",
  "duration_s": 4.81
}
```

A consistent log schema makes a regression attributable: a jump in `topology_invalid` or `precision_drift_max` is immediately tied to a seed, a CRS, and a library version, which is the same evidence the version-pinning policy depends on.

## The Fixture Lifecycle

A fixture is not a file; it is an artefact with a lifecycle, and the discipline of managing that lifecycle is what separates a suite that stays trustworthy from one that quietly stops testing anything. Five stages, each with an obligation.

**Specify.** The fixture exists to provoke a named defect class or to represent a named contract. Writing that down — in the generator, next to the fixture, in a sentence — is what lets a future reader delete it safely when the defect class becomes impossible.

**Generate.** Deterministically, from a seeded generator and a versioned configuration, so the same inputs produce identical bytes on any machine. Anything captured rather than generated inherits provenance and privacy obligations it will keep forever.

**Address.** Hash the serialised content — geometry, CRS, attribute table — so a test can prove which spatial state it ran against. A fixture referenced by filename alone tells you nothing about what it contained on the day a test passed.

**Version.** Alongside the code that consumes it, so a change to the fixture and the change to the assertion arrive in the same commit. Fixtures kept in a separate repository drift out of step and produce failures nobody can attribute.

**Retire.** When the defect class it provokes is prevented by construction, or when the contract it represents no longer exists. A suite that only accumulates fixtures gets slower every quarter while its coverage stays flat.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The five-stage lifecycle of a test fixture with the obligation attached to each stage. Specify records which defect class or contract the fixture exists for. Generate produces it deterministically from a seed and a versioned config. Address hashes the serialised content so a run can prove what it tested against. Version stores it alongside the consuming code so fixture and assertion change together. Retire removes it when the defect class becomes impossible. A return arrow from retire to specify marks the cycle, and a note warns that a suite which never retires fixtures grows slower without growing coverage.">
  <rect class="svg-bg" x="0" y="0" width="820" height="262" fill="var(--bg)"/>
  <title>Five stages of a fixture's life, and what each one owes</title>
  <desc>Five stages arranged left to right with arrows between them. Specify: name the defect class or contract the fixture exists to exercise, so it can later be deleted safely. Generate: build it deterministically from a seed and a versioned configuration so bytes are identical on any machine. Address: hash the serialised geometry, coordinate reference system and attributes so a passing run can prove which state it ran against. Version: keep it beside the consuming code so a fixture change and an assertion change land in the same commit. Retire: delete it once the defect it provokes is prevented by construction. A dashed arrow returns from retire to specify. A footer warns that a suite which never retires fixtures grows slower every quarter while its coverage stays flat.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="40" width="150" height="76" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="83" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Specify</text>
    <text x="83" y="86" text-anchor="middle" font-size="9.5" fill="currentColor">name the defect class</text>
    <text x="83" y="102" text-anchor="middle" font-size="9.5" fill="currentColor">or the contract</text>
    <rect x="176" y="40" width="150" height="76" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="251" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Generate</text>
    <text x="251" y="86" text-anchor="middle" font-size="9.5" fill="currentColor">seeded · versioned config</text>
    <text x="251" y="102" text-anchor="middle" font-size="9.5" fill="currentColor">identical bytes anywhere</text>
    <rect x="344" y="40" width="150" height="76" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="419" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Address</text>
    <text x="419" y="86" text-anchor="middle" font-size="9.5" fill="currentColor">hash geometry + CRS</text>
    <text x="419" y="102" text-anchor="middle" font-size="9.5" fill="currentColor">+ attribute table</text>
    <rect x="512" y="40" width="150" height="76" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="587" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Version</text>
    <text x="587" y="86" text-anchor="middle" font-size="9.5" fill="currentColor">beside the consuming code</text>
    <text x="587" y="102" text-anchor="middle" font-size="9.5" fill="currentColor">one commit, both changes</text>
    <rect x="680" y="40" width="132" height="76" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="746" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Retire</text>
    <text x="746" y="86" text-anchor="middle" font-size="9.5" fill="currentColor">defect now impossible</text>
    <text x="746" y="102" text-anchor="middle" font-size="9.5" fill="currentColor">by construction</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="158" y1="78" x2="170" y2="78"/><polygon points="165,73 175,78 165,83" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="326" y1="78" x2="338" y2="78"/><polygon points="333,73 343,78 333,83" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="494" y1="78" x2="506" y2="78"/><polygon points="501,73 511,78 501,83" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="662" y1="78" x2="674" y2="78"/><polygon points="669,73 679,78 669,83" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <path d="M746 116 C 746 162, 83 162, 83 120" stroke-width="1.4" stroke-dasharray="5 4"/>
    <polygon points="78,124 88,124 83,116" fill="currentColor" stroke="none"/>
    <text x="415" y="180" text-anchor="middle" font-size="10" fill="currentColor">the class comes back in a new form &#8212; specify it again</text>
    <line x1="8" y1="204" x2="812" y2="204" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="224" font-size="10.5" fill="currentColor">The stage teams skip is the last one. A suite that only ever adds fixtures gets slower every quarter while its coverage stays flat —</text>
    <text x="8" y="242" font-size="10.5" fill="currentColor">and the fixtures nobody dares delete are exactly the ones whose purpose was never written down at stage one.</text>
  </g>
</svg>

The retire stage has a useful trigger that is easy to automate: a fixture whose test has not failed in two years, against a defect class that a constraint or a type now prevents, is a candidate for deletion. Reviewing that list once a year takes an hour and is the only mechanism most suites have for getting smaller.

The address stage is the one that pays off unexpectedly. When a test fails on a runner and passes locally, the first question is whether the two ran against the same data — and a content hash answers it in seconds rather than through an afternoon of comparing files. It also makes the fixture cache safe: a cache keyed on the hash can never serve stale content, because different content is a different key.

## Security and Governance

Synthetic data is the strongest privacy control a spatial QA program has, but only if the generation boundary is enforced. Mock environments must never inherit production credentials, network routes, or write permissions — the guarantees detailed under [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) apply directly to the generation stage. Ephemeral runners should provision read-only roles, block outbound production endpoints by network policy, and rotate any mock credentials at pipeline initialization.

Spatial injection is a generation-specific risk that ordinary input fuzzing misses. When fixtures are produced from templated WKT/WKB or rendered into SQL for PostGIS ingestion, a malformed or hostile coordinate string can break out of its statement. Generators must therefore parameterise every geometry through the database driver (`psycopg`'s parameter binding, never string interpolation), validate WKT/WKB through a parser before it reaches the server, and treat any geometry that fails to parse as a rejected fixture rather than a literal to forward. The adversarial fixtures from the edge-case stage double as the corpus for these injection tests.

Governance scopes generation by data classification. Even though outputs are synthetic, the *schema* and *spatial extent* of a fixture can leak structural information about sensitive sources, so generation rules are tiered: public-classification fixtures may use real attribute enums and extents; restricted-classification fixtures must perturb extents, generalise attribute distributions, and strip any identifying schema fields. Every generation run records, in its manifest, which classification it targeted and which scoping rules it applied, producing an audit trail that ties each fixture back to an approved policy.

## Conclusion

By treating test data as a first-class engineering artifact — deterministically seeded, schema-first, precision-pinned, and governance-scoped — geospatial teams eliminate the non-deterministic failures that plague snapshot-based QA. The three generation modalities of synthetic vectors, mock rasters, and adversarial edge cases, bound together by an explicit tolerance policy and an observable CI/CD lifecycle, give every downstream assertion a reproducible input. That reproducibility is what lets a spatial pipeline ship changes with confidence rather than hope, and it is the foundation the rest of production-grade spatial engineering is built on.

For authoritative validity definitions, consult the [OGC Simple Features specification](https://www.ogc.org/publications/standard/sfa/), and structure session-level versus function-level generation around [pytest fixture scopes](https://docs.pytest.org/en/stable/how-to/fixtures.html).

## Related

* [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) — deterministic point, line, and polygon fixtures.
* [Fixture Versioning and Provenance](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/) — hashing, storing, and attributing the fixtures a suite depends on.
* [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) — in-memory multi-band, DEM, and time-series mocks.
* [Edge Case Spatial Data Creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/) — slivers, dateline crossings, and topology violations.
* [Great Expectations Spatial Expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/) — declarative CRS, schema, and geometry contracts as a suite.
* [Generating synthetic GeoJSON for edge-case testing](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/generating-synthetic-geojson-for-edge-case-testing/) — parser-resilience fixtures.
* [Mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) — mocking the connections and services that consume these fixtures.
* [Cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) — asserting fixtures survive format and CRS round-trips.

Up one level: [Geospatial Data Testing & QA](https://www.geospatialdatatesting.org/).
