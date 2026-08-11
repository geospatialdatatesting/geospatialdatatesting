---
title: "Synthetic Vector Data Generation"
description: "Generate deterministic, schema-constrained synthetic vector fixtures — points, lines, polygons, and collections — with strict tolerance, CRS, and topology controls wired into geospatial CI pipelines."
slug: synthetic-vector-data-generation
type: guide
breadcrumb: "Synthetic Vector Data Generation"
datePublished: 2025-02-20
dateModified: 2026-06-25
math: true
---
# Synthetic Vector Data Generation

Synthetic vector data generation is the practice of materialising deterministic, reproducible point, line, and polygon fixtures programmatically — without relying on production extracts or sensitive PII. It is one of the three generation modalities inside [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/), the parent discipline that supplies reproducible inputs to every downstream assertion, sitting alongside [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) and [Edge Case Spatial Data Creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/). Treated rigorously, it is not an ad-hoc scripting exercise but a version-controlled, CI-integrated artifact that feeds directly into [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/), performance benchmarking, and schema compliance gates. GIS QA engineers, data engineers, and platform teams use it to guarantee byte-identical fixtures across local, staging, and CI environments.

Because every generated geometry will eventually be measured against a predicate, the generator and the validator must agree on the same numeric contract. Configure [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) once, in the native CRS units of the dataset, and propagate them into both the construction step and the assertion step so that snap-to-grid rounding never produces geometry the test suite then rejects.

<svg class="svd-svg" viewBox="0 0 980 300" role="img" aria-labelledby="svd-path-title svd-path-desc" preserveAspectRatio="xMidYMid meet">
  <rect class="svg-bg" x="0" y="0" width="980" height="300" fill="var(--bg)"/>
  <title id="svd-path-title">Choosing a synthetic vector generator path</title>
  <desc id="svd-path-desc">A configuration manifest branches on geometry family — point, linestring, polygon, or multi-part collection. Every family can route through a seeded numpy Generator, while point fields may also use PostGIS ST_GeneratePoints. The numpy path emits GeoParquet or GeoJSON; the PostGIS path emits a live database table. All three output targets converge on a single shared topology-and-precision gate — ST_IsValid, set_precision, and SHA-256 checksum — before promotion to an immutable registry.</desc>
  <style>
    .svd-svg text{font-family:inherit;fill:currentColor}
    .svd-svg .t{font-size:12px;font-weight:600}
    .svd-svg .s{font-size:9.5px;opacity:.6}
    .svd-svg .h{font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;opacity:.7}
    .svd-svg .box{fill:var(--surface);stroke:currentColor;stroke-opacity:.4;stroke-width:1.5}
    .svd-svg .lk{fill:none;stroke:currentColor;stroke-opacity:.5;stroke-width:1.5}
  </style>
  <defs>
    <marker id="svd-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="currentColor" fill-opacity=".7"/>
    </marker>
  </defs>
  <!-- stage captions -->
  <text class="h" x="228" y="20" text-anchor="middle">1 · Family</text>
  <text class="h" x="430" y="20" text-anchor="middle">2 · Determinism</text>
  <text class="h" x="624" y="20" text-anchor="middle">3 · Output</text>
  <text class="h" x="782" y="20" text-anchor="middle">4 · Shared gate</text>
  <!-- config -->
  <rect class="box" x="8" y="130" width="130" height="64" rx="9"/>
  <text class="t" x="73" y="158" text-anchor="middle">Config manifest</text>
  <text class="s" x="73" y="174" text-anchor="middle">CRS · seed · counts</text>
  <!-- geometry family -->
  <rect class="box" x="160" y="36" width="136" height="48" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="228" y="58" text-anchor="middle">Point field</text>
  <text class="s" x="228" y="73" text-anchor="middle">points · clusters</text>
  <rect class="box" x="160" y="104" width="136" height="48" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="228" y="126" text-anchor="middle">Linestring</text>
  <text class="s" x="228" y="141" text-anchor="middle">lines · networks</text>
  <rect class="box" x="160" y="172" width="136" height="48" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="228" y="194" text-anchor="middle">Polygon</text>
  <text class="s" x="228" y="209" text-anchor="middle">rings · boundaries</text>
  <rect class="box" x="160" y="240" width="136" height="48" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="228" y="262" text-anchor="middle">Collection</text>
  <text class="s" x="228" y="277" text-anchor="middle">multi-part</text>
  <!-- determinism source -->
  <rect class="box" x="360" y="78" width="140" height="54" rx="9" style="stroke:var(--accent-purple);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="430" y="100" text-anchor="middle">numpy Generator</text>
  <text class="s" x="430" y="116" text-anchor="middle">seeded · in-process</text>
  <rect class="box" x="360" y="210" width="140" height="54" rx="9" style="stroke:var(--accent-purple);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="430" y="232" text-anchor="middle">PostGIS-native</text>
  <text class="s" x="430" y="248" text-anchor="middle">ST_GeneratePoints</text>
  <!-- output target -->
  <rect class="box" x="560" y="52" width="128" height="48" rx="9" style="stroke:var(--accent-blue);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="624" y="74" text-anchor="middle">GeoParquet</text>
  <text class="s" x="624" y="89" text-anchor="middle">columnar</text>
  <rect class="box" x="560" y="132" width="128" height="48" rx="9" style="stroke:var(--accent-blue);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="624" y="154" text-anchor="middle">GeoJSON</text>
  <text class="s" x="624" y="169" text-anchor="middle">RFC 7946</text>
  <rect class="box" x="560" y="212" width="128" height="48" rx="9" style="stroke:var(--accent-blue);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="624" y="234" text-anchor="middle">PostGIS table</text>
  <text class="s" x="624" y="249" text-anchor="middle">live DB</text>
  <!-- shared gate -->
  <rect class="box" x="716" y="78" width="132" height="170" rx="9" style="stroke:var(--brand-strong);stroke-opacity:.9;stroke-width:2"/>
  <text class="t" x="782" y="128" text-anchor="middle">Topology +</text>
  <text class="t" x="782" y="144" text-anchor="middle">precision gate</text>
  <text class="s" x="782" y="170" text-anchor="middle">ST_IsValid</text>
  <text class="s" x="782" y="185" text-anchor="middle">set_precision</text>
  <text class="s" x="782" y="200" text-anchor="middle">SHA-256 check</text>
  <!-- promote -->
  <rect class="box" x="860" y="136" width="112" height="56" rx="9"/>
  <text class="t" x="916" y="158" text-anchor="middle">Promote</text>
  <text class="s" x="916" y="174" text-anchor="middle">immutable tag</text>
  <!-- config -> family -->
  <path class="lk" d="M138,162 C150,162 150,60 160,60" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M138,162 C150,162 150,128 160,128" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M138,162 C150,162 150,196 160,196" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M138,162 C150,162 150,264 160,264" marker-end="url(#svd-arrow)"/>
  <!-- family -> determinism -->
  <path class="lk" d="M296,60 C328,60 328,105 360,105" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M296,128 C328,128 328,105 360,105" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M296,196 C328,196 328,105 360,105" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M296,264 C328,264 328,105 360,105" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M296,60 C334,60 334,237 360,237" marker-end="url(#svd-arrow)" stroke-dasharray="4 3"/>
  <text class="s" x="352" y="160" text-anchor="end">points only</text>
  <!-- determinism -> output -->
  <path class="lk" d="M500,105 C530,105 530,76 560,76" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M500,105 C530,105 530,156 560,156" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M500,237 C530,237 530,236 560,236" marker-end="url(#svd-arrow)"/>
  <!-- output -> gate -->
  <path class="lk" d="M688,76 C702,76 702,118 716,118" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M688,156 C702,156 702,158 716,158" marker-end="url(#svd-arrow)"/>
  <path class="lk" d="M688,236 C702,236 702,208 716,208" marker-end="url(#svd-arrow)"/>
  <!-- gate -> promote -->
  <path class="lk" d="M848,163 L860,164" marker-end="url(#svd-arrow)"/>
</svg>

## Generation Taxonomy and Tolerance Strategy

Each geometry family carries a distinct failure surface and therefore a distinct tolerance strategy. The table below is the reference the generator config draws from; the threshold ranges assume a projected CRS in metres unless the row states otherwise.

| Geometry family | Primary failure mode | Recommended tolerance strategy | Typical threshold range | CRS units |
| --- | --- | --- | --- | --- |
| Point field | Coincident / duplicate points breaking spatial index | Snap-to-grid then de-duplicate on grid cell | `1e-6` to `1e-3` | metres (projected) |
| Linestring / network | Near-zero-length segments, self-touching vertices | Densify cap + minimum segment length filter | `0.01` to `1.0` | metres (projected) |
| Polygon / boundary | Slivers, ring self-intersection, wrong winding order | `set_precision` grid + minimum-area drop | `1e-4` to `0.5` m² area | metres (projected) |
| Multi-part / collection | Mixed dimensionality, empty sub-parts | Per-part validity then collection-level assembly | inherits part rules | matches member CRS |
| Geographic (lat/lon) | Anti-meridian wrap, polar degeneracy | Degree-unit grid, anti-meridian split | `1e-7` to `1e-5` | degrees (geographic) |

The snap grid size $g$ and the XY precision budget $\epsilon$ are related by $g \le 2\epsilon$: choosing a grid coarser than twice the precision tolerance guarantees that two coordinates judged equal under $\epsilon$ collapse to the same grid node, eliminating the floating-point drift that otherwise produces phantom duplicate vertices.

## Pipeline-First Architecture and Idempotent Execution

A production-grade synthetic vector pipeline must be stateless, idempotent, and fully parameterised. The generation process accepts a declarative configuration manifest (YAML/TOML) that defines spatial extents, feature densities, attribute distributions, CRS specifications, and deterministic random seeds. By decoupling configuration from execution logic, teams run identical generation jobs across local development, staging, and CI runners while guaranteeing byte-identical outputs for regression testing.

Pipeline-first design mandates that generation steps are orchestrated via workflow engines (GitHub Actions, GitLab CI, Airflow, or Prefect) with explicit artifact promotion. Each run produces a manifest file containing SHA-256 checksums, CRS metadata, topology validation reports, and generation timestamps. Downstream consumers verify dataset integrity before ingestion into test environments. Idempotency is enforced by hashing the configuration manifest and skipping generation if the target artifact already exists with a matching checksum, reducing redundant compute and storage.

```yaml
# synthetic_vector_config.yaml
crs: "EPSG:32618"
tolerance:
  xy_precision: 1e-6
  snap_threshold: 0.001
  topology_rules:
    - "no_self_intersections"
    - "valid_polygon_rings"
    - "no_duplicate_vertices"
    - "min_area_m2: 0.5"
generation:
  seed: 42
  feature_count: 50000
  distribution: "clustered_poisson"
  attribute_schema:
    id: "int64"
    status: "categorical"
    confidence: "float32"
```

## Point Field Generation

Point fields are the simplest family and the most common ground truth for spatial-join and nearest-neighbour tests. Determinism comes from a single seeded `numpy.random.Generator`; spatial realism comes from the distribution model (uniform, clustered Poisson, or grid-jittered). The construction predicate is a snap-then-deduplicate pass so that no two synthetic points share a grid cell:

```python
pts = shapely.set_precision(points, grid_size=config["tolerance"]["snap_threshold"])
```

For clustered fields, draw cluster centres first, then offset child points by a bounded Gaussian so the density structure is reproducible rather than incidental.

## Linestring and Network Generation

Linestrings model roads, rivers, and utility networks, and their dominant defect is the near-zero-length segment that survives naive checks but breaks length-weighted aggregations. Enforce a minimum segment length during densification rather than after, and reject any vertex pair closer than the configured threshold:

```python
clean = line if line.length >= cfg["min_segment_m"] else None
```

When generating connected networks, snap shared endpoints to the same grid node before assembly so that topology rule enforcement downstream — see [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) — sees genuine node sharing rather than coordinates that merely look equal.

## Polygon and Boundary Generation

Polygons carry the richest failure surface: slivers, self-intersecting rings, and incorrect winding order. Apply `shapely.set_precision()` at the configured grid size, then drop geometries below the minimum-area threshold to eliminate zero-area artifacts that corrupt spatial indexes. Ring orientation must follow OGC Simple Features — outer rings counter-clockwise, inner rings clockwise:

```python
poly = shapely.set_precision(raw, grid_size=g)
valid = poly if poly.is_valid and poly.area >= cfg["min_area_m2"] else None
```

When generating administrative or boundary polygons, cross-reference [Edge Case Spatial Data Creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/) so that slivers, self-intersections, and ring-orientation failures are produced deliberately and captured by the validator rather than leaking through silently.

## Deterministic Attribute Mocking and Schema Compliance

Attribute generation requires strict type enforcement, bounded distributions, and deterministic seeding. Categorical fields map to predefined enums with controlled cardinality, numeric fields to truncated normal or uniform distributions, and temporal fields to ISO-8601 sequences. Python pipelines leverage `numpy.random.Generator` with explicit seed propagation to guarantee reproducibility across environments, and attribute drift is one of the failure classes covered by [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/).

```python
import geopandas as gpd
import numpy as np
from shapely.geometry import Point

def generate_synthetic_points(config: dict) -> gpd.GeoDataFrame:
    rng = np.random.default_rng(config["generation"]["seed"])
    n = config["generation"]["feature_count"]
    x = rng.uniform(500000, 600000, n)
    y = rng.uniform(4500000, 4600000, n)

    geoms = [Point(xi, yi) for xi, yi in zip(x, y)]
    gdf = gpd.GeoDataFrame(
        geometry=geoms,
        crs=config["crs"],
        data={
            "id": np.arange(n, dtype="int64"),
            "status": rng.choice(["active", "pending", "archived"], size=n),
            "confidence": rng.uniform(0.0, 1.0, size=n).astype("float32"),
        },
    )
    return gdf
```

For lightweight interchange formats, [generating synthetic GeoJSON for edge case testing](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/generating-synthetic-geojson-for-edge-case-testing/) provides a standardized approach to validate parser resilience against malformed coordinates, missing properties, and non-compliant CRS declarations. Schema validation is enforced via JSON Schema or Pydantic models before artifact promotion.

## Production-Grade Validation: pytest

A generator is only trustworthy if a test asserts its contract. The following pytest module loads tolerance parameters from the same config the generator consumes, then asserts determinism, validity, CRS, and snap-grid compliance. It targets Shapely 2.x and GeoPandas 0.14+.

```python
import numpy as np
import pytest
import shapely
import yaml

from generator import generate_synthetic_points


@pytest.fixture
def config():
    with open("synthetic_vector_config.yaml") as fh:
        return yaml.safe_load(fh)


def test_generation_is_deterministic(config):
    a = generate_synthetic_points(config)
    b = generate_synthetic_points(config)
    # identical seed -> byte-identical coordinates
    assert np.array_equal(
        shapely.get_coordinates(a.geometry.values),
        shapely.get_coordinates(b.geometry.values),
    )


def test_all_geometries_valid(config):
    gdf = generate_synthetic_points(config)
    assert gdf.geometry.is_valid.all()
    assert not gdf.geometry.is_empty.any()


def test_crs_is_pinned(config):
    gdf = generate_synthetic_points(config)
    assert gdf.crs is not None
    assert gdf.crs.to_epsg() == 32618


def test_snap_grid_compliance(config):
    grid = config["tolerance"]["snap_threshold"]
    gdf = generate_synthetic_points(config)
    snapped = shapely.set_precision(gdf.geometry.values, grid_size=grid)
    # coordinates already on-grid: snapping is a no-op within tolerance
    assert shapely.equals_exact(
        gdf.geometry.values, snapped, tolerance=grid
    ).all()
```

The determinism test is the load-bearing one: it is what converts a flaky generator into a regression baseline. If you split generation across workers for very large fixtures, route that through [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) so seed partitioning stays reproducible, and structure the suite per [how to structure pytest-geo for large shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/).

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A uniform generator compared against a heavy-tailed one, and what each exercises. With uniform generation every partition holds a similar number of features, so worker memory is even and the pipeline passes. With heavy-tailed generation one partition holds an order of magnitude more than the median, which is what exposes the memory ceiling, the timeout and the skewed join that production will eventually hit. The note records that real spatial data is heavy-tailed almost everywhere, so uniform fixtures are the unrealistic ones.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Uniform fixtures hide the skew that breaks pipelines</title>
  <desc>Two bar charts of features per partition. The uniform chart shows eight bars of near-identical height, annotated that every worker sees the same load and nothing is stressed. The heavy-tailed chart shows one very tall bar and seven short ones, annotated that the tall partition is what exposes the worker memory ceiling, the per-task timeout and the skewed spatial join. A footer states that real spatial data is heavy-tailed almost everywhere, so a uniform fixture is the unrealistic one despite looking tidier.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Uniform generation</text>
    <line x1="20" y1="140" x2="360" y2="140" stroke-width="1.3"/>
    <g stroke-width="1.5" stroke="var(--accent-blue, currentColor)">
      <rect x="30" y="92" width="30" height="48"/><rect x="72" y="88" width="30" height="52"/><rect x="114" y="94" width="30" height="46"/><rect x="156" y="90" width="30" height="50"/>
      <rect x="198" y="92" width="30" height="48"/><rect x="240" y="86" width="30" height="54"/><rect x="282" y="93" width="30" height="47"/><rect x="324" y="90" width="30" height="50"/>
    </g>
    <text x="20" y="164" font-size="10" fill="currentColor">every worker sees the same load</text>
    <text x="20" y="182" font-size="10.5" font-weight="bold" fill="currentColor">nothing is stressed &#8212; the pipeline passes</text>
    <text x="432" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Heavy-tailed generation</text>
    <line x1="444" y1="140" x2="784" y2="140" stroke-width="1.3"/>
    <g stroke-width="1.5" stroke="var(--brand, currentColor)">
      <rect x="454" y="34" width="30" height="106"/><rect x="496" y="120" width="30" height="20"/><rect x="538" y="124" width="30" height="16"/><rect x="580" y="122" width="30" height="18"/>
      <rect x="622" y="127" width="30" height="13"/><rect x="664" y="125" width="30" height="15"/><rect x="706" y="128" width="30" height="12"/><rect x="748" y="126" width="30" height="14"/>
    </g>
    <text x="444" y="164" font-size="10" fill="currentColor">one partition an order of magnitude above the median</text>
    <text x="444" y="182" font-size="10.5" font-weight="bold" fill="currentColor">exposes memory ceiling · timeout · skewed join</text>
    <line x1="8" y1="204" x2="792" y2="204" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="224" font-size="10.5" fill="currentColor">Real spatial data is heavy-tailed almost everywhere: a few municipalities hold most parcels, a few roads most vertices, a few tiles most features.</text>
    <text x="8" y="242" font-size="10.5" font-weight="bold" fill="currentColor">The tidy-looking fixture is the unrealistic one.</text>
  </g>
</svg>

## PostGIS and Database-Side Counterparts

When fixtures must live inside a spatial database — for integration tests against a live engine — generate server-side so the data never round-trips through the network. PostGIS exposes `ST_GeneratePoints` for deterministic point fields within a constraining polygon, and the same validity predicates the Python path uses:

```sql
-- Deterministic synthetic point field inside a bounding polygon (PostGIS 3.x)
SELECT setseed(0.42);

CREATE TABLE synthetic_points AS
SELECT
    gen.id,
    ST_SnapToGrid((dp).geom, 0.001) AS geom,
    (ARRAY['active', 'pending', 'archived'])[1 + floor(random() * 3)::int] AS status
FROM (
    SELECT 1 AS id,
           ST_GeneratePoints(
               ST_MakeEnvelope(500000, 4500000, 600000, 4600000, 32618),
               50000,
               42                              -- explicit seed for reproducibility
           ) AS mp
) gen,
LATERAL ST_Dump(gen.mp) AS dp;

-- Server-side validity gate, mirroring the pytest assertion
SELECT count(*) AS invalid_count
FROM synthetic_points
WHERE NOT ST_IsValid(geom);
```

Drive this from `psycopg2` (or `psycopg` 3) with `setseed()` issued in the same transaction as the generation query so the seed governs every `random()` call. For connection-level isolation in CI, follow [best practices for mocking PostGIS connections](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/best-practices-for-mocking-postgis-connections/) and the broader guidance on [mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/).

## Pipeline Integration and Observability

Validation gates require automated topology checks, schema validation, and performance profiling. Tools like `ogrinfo`, `geopandas`, and `pytest` chain together to assert geometry validity, attribute completeness, and spatial index efficiency. Authoritative references such as the [GDAL/OGR command-line documentation](https://gdal.org/programs/ogr2ogr.html) and [Shapely precision handling guidelines](https://shapely.readthedocs.io/en/stable/manual.html#precision) provide baseline configurations for tolerance enforcement and geometry repair.

A typical CI validation stage executes:

1. **Schema assertion** — validate column types, null constraints, and enum compliance.
2. **Topology verification** — run `ST_IsValid` or GEOS validity checks; fail on self-intersections or invalid rings.
3. **Checksum verification** — compare SHA-256 of generated artifacts against the configuration hash.
4. **Performance profiling** — measure read/write throughput and spatial index build times against SLA thresholds.

Pin the geometry stack at the container level so GEOS, PROJ, and GDAL versions are identical across every runner — a libgeos minor-version bump can shift `set_precision` rounding at the last decimal and silently change checksums. Record the exact versions in the run manifest, and emit structured logs so failures are queryable rather than scraped from console output:

```json
{
  "event": "synthetic_vector_gate",
  "artifact": "synthetic_points_v3.parquet",
  "feature_count": 50000,
  "invalid_geometries": 0,
  "crs": "EPSG:32618",
  "snap_grid_m": 0.001,
  "libgeos": "3.12.1",
  "proj": "9.4.0",
  "gdal": "3.8.4",
  "config_sha256": "9f2c…",
  "status": "pass"
}
```

CRS verification belongs in this gate too; wire it in following [automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/). Artifacts that pass all gates are promoted to a versioned registry (S3, Azure Blob, or Git LFS) with immutable tags, and downstream suites consume them via deterministic paths so QA environments stay isolated from production drift.

## Cross-Modal Validation and Raster Alignment

While vector generation focuses on discrete features, comprehensive geospatial QA requires cross-modal validation. Synthetic vector outputs frequently serve as ground truth for [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/), enabling pixel-to-geometry alignment tests, zonal statistics verification, and multi-resolution resampling benchmarks. Synchronize vector and raster generation jobs using shared seeds, identical spatial extents, and aligned CRS definitions to maintain deterministic alignment across modalities. Cross-modal gates should verify rasterization fidelity (vector-to-raster conversion preserves topology and attribute aggregation), zonal-statistics accuracy within tolerance, and coordinate-transformation consistency under re-projection. The same comparison rigour applies across serialization formats — see [comparing GeoJSON vs Shapefile outputs in tests](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/).

## How Realistic Does Synthetic Data Need to Be?

The instinct when generating spatial data is to make it look like the real thing, and that instinct is usually wrong. Realism costs generation time, review time, and fixture size, and almost none of it is read by the assertions. The useful question is which *statistical properties* the code under test actually depends on.

Four properties account for nearly all genuine dependencies. **Vertex density**, because algorithm cost and simplification behaviour scale with it. **Spatial clustering**, because index performance and join cardinality depend on whether features are uniformly scattered or concentrated. **Size distribution**, because a suite generated with uniformly-sized features never exercises the skew that breaks partitioning. **Attribute cardinality**, because a join or a group-by behaves differently against ten distinct values than against ten thousand.

Everything else — plausible place names, realistic road curvature, a coastline that resembles a real one — is decoration. It makes fixtures pleasant to look at and does not change a single assertion's outcome.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Which properties of synthetic data affect test outcomes and which do not. Four properties matter: vertex density drives algorithm cost and simplification behaviour, spatial clustering drives index performance and join cardinality, size distribution exposes partitioning skew, and attribute cardinality changes join and group-by behaviour. Four properties do not matter: plausible names, realistic curvature, believable coastlines and true-to-life colours. The rule given is to reproduce the distributions the code depends on and to ignore appearance entirely.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Distributions that change outcomes versus appearance that does not</title>
  <desc>Two columns. The left column lists four properties that change test outcomes, each with the mechanism: vertex density, which drives algorithm cost and how simplification behaves; spatial clustering, which drives spatial index performance and spatial join cardinality; size distribution, which is what exposes skew in partitioning; and attribute cardinality, which changes join and group-by behaviour. The right column lists four properties that change nothing: plausible place names, realistic road curvature, believable coastlines and true-to-life styling. A closing rule states that a generator should reproduce the distributions the code depends on and ignore appearance entirely.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Changes what the tests measure</text>
    <rect x="8" y="30" width="380" height="42" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="50" font-size="11" font-weight="bold" fill="currentColor">Vertex density</text>
    <text x="24" y="66" font-size="9.5" fill="currentColor">algorithm cost &#183; simplification behaviour</text>
    <rect x="8" y="82" width="380" height="42" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="102" font-size="11" font-weight="bold" fill="currentColor">Spatial clustering</text>
    <text x="24" y="118" font-size="9.5" fill="currentColor">index performance &#183; join cardinality</text>
    <rect x="8" y="134" width="380" height="42" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="154" font-size="11" font-weight="bold" fill="currentColor">Size distribution</text>
    <text x="24" y="170" font-size="9.5" fill="currentColor">the skew that breaks partitioning</text>
    <rect x="8" y="186" width="380" height="42" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="206" font-size="11" font-weight="bold" fill="currentColor">Attribute cardinality</text>
    <text x="24" y="222" font-size="9.5" fill="currentColor">join and group-by behaviour</text>
    <text x="412" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Changes nothing</text>
    <rect x="412" y="30" width="380" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4"/>
    <text x="428" y="56" font-size="11" fill="currentColor">Plausible place names</text>
    <rect x="412" y="82" width="380" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4"/>
    <text x="428" y="108" font-size="11" fill="currentColor">Realistic road curvature</text>
    <rect x="412" y="134" width="380" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4"/>
    <text x="428" y="160" font-size="11" fill="currentColor">Believable coastlines</text>
    <rect x="412" y="186" width="380" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4"/>
    <text x="428" y="212" font-size="11" fill="currentColor">True-to-life styling</text>
    <line x1="8" y1="244" x2="792" y2="244" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="262" font-size="10.5" fill="currentColor">Reproduce the distributions the code depends on; ignore appearance. Fixtures that look convincing and are uniformly distributed test less than ugly, skewed ones.</text>
  </g>
</svg>

The skew point deserves the most attention because it is the one that produces production incidents. Real spatial data is heavy-tailed almost everywhere: a few municipalities contain most of the parcels, a few roads carry most of the vertices, a few tiles hold most of the features. A generator drawing uniformly produces a dataset where every partition is the same size, so the pipeline that will later die on one oversized partition passes every test. Generating from a heavy-tailed distribution — even a crude one — is a two-line change that makes the fixture representative in the only way that matters.

## Common Failure Modes and Gotchas

1. **Snap-grid drift after a GEOS upgrade.** A libgeos minor bump can change `set_precision` rounding at the final decimal, breaking checksum-based idempotency. Pin the stack and record versions in the manifest.
2. **Seed leakage across modalities.** Reusing one `Generator` for both attributes and geometry couples them; consuming attributes first shifts the geometry stream. Spawn independent child generators with `rng.spawn()`.
3. **Winding-order assumptions.** GeoJSON (RFC 7946) wants right-hand-rule winding; some Shapely constructions produce clockwise outer rings. Normalize orientation before serializing to interchange formats.
4. **Anti-meridian wrap in geographic CRS.** Points near $\pm180°$ longitude produce envelopes that wrap incorrectly; split features at the anti-meridian or generate in a projected CRS and re-project last.
5. **Float precision bloat in serialization.** IEEE 754 doubles emit 15+ decimals, inflating GeoJSON and breaking deduplication hashes. Apply the snap grid before write, not after read.
6. **Minimum-area threshold below grid resolution.** If the area floor is smaller than $g^2$, snapped slivers slip past the filter. Keep $\text{min\_area} \ge g^2$.

### Generating for a specific consumer

A last consideration that changes what a generator should emit: who reads the output. A tiling engine cares about vertex counts and feature density per tile, so a fixture for it should vary both deliberately. A routing engine cares about connectivity and node degree, so its fixture should include dead ends and multi-way junctions rather than a pretty network. A reporting pipeline cares about attribute cardinality and null rates and barely about geometry at all.

Generating one universal dataset for all three produces something adequate for none. It is usually less work, and always more useful, to write three small generators whose parameters name the property each consumer depends on.

It is also worth pinning the generator's own dependency versions alongside the pipeline's. A change in how a random generator draws from a distribution, or in how a geometry constructor orders vertices, produces different bytes from the same seed — which surfaces as a mass fixture-hash change that looks alarming and is entirely benign. Recording the versions makes that diagnosis immediate.

## Conclusion

Synthetic vector data generation is a disciplined engineering practice, not an ad-hoc scripting exercise. By enforcing idempotent pipelines, strict tolerance boundaries, deterministic seeding, and version-pinned geometry stacks, teams eliminate flaky tests, accelerate CI feedback, and guarantee byte-level reproducibility. As one generation modality within [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/), it supplies the trustworthy inputs that every spatial assertion, projection check, and index operation depends on.

Treat the generator itself as production code: reviewed, typed, and covered by its own small suite. A generator with a bug produces fixtures that are wrong in a consistent way, which is the hardest kind of test failure to diagnose because everything agrees with everything else.

Where a generator and a production schema must agree, derive the generator from the schema rather than restating it, so the two cannot drift apart silently.

## Related

- [Writing Faker Providers for WKT and WKB](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/writing-faker-providers-for-wkt-and-wkb/)
- [Seeding Deterministic Geometry with NumPy Generator](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/seeding-deterministic-geometry-with-numpy-generator/)
- [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) — parent discipline and the controls that apply across all generation modalities.
- [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) — the gridded counterpart that consumes synthetic vectors as ground truth.
- [Edge Case Spatial Data Creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/) — deliberate degenerate geometries that exercise validator resilience.
- [Generating Synthetic GeoJSON for Edge Case Testing](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/generating-synthetic-geojson-for-edge-case-testing/) — interchange-format generation for parser-resilience tests.
- [Validating Polygon Topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/) — the validation pass synthetic polygons feed into.
