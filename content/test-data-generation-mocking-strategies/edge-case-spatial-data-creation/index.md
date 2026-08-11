---
title: "Edge Case Spatial Data Creation"
description: "How to deterministically generate degenerate, invalid, and boundary-condition geometries — zero-area polygons, self-intersections, anti-meridian crossings, precision-truncated vertices — as version-controlled fixtures that stress-test geospatial validators in memory-safe CI."
slug: edge-case-spatial-data-creation
type: guide
breadcrumb: "Edge Case Spatial Data"
datePublished: 2025-02-25
dateModified: 2026-06-25
mermaid: false
math: true
---
# Edge Case Spatial Data Creation

Edge case spatial data creation is the practice of *deliberately* synthesising the geometries that break naive validators — zero-area slivers, self-intersecting rings, near-coincident vertices, anti-meridian crossings, and empty or `NaN`-bearing coordinates — so that a pipeline's failure handling is proven *before* a real dataset triggers it in production. As one of the three generation modalities under [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/), it complements [synthetic vector data generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/), which produces *nominal* features, by producing the deliberately malformed ones. Where nominal fixtures confirm the happy path, edge-case fixtures confirm that `make_valid`, snap-to-grid, and rejection routing behave deterministically. This page covers the taxonomy of spatial edge cases, a config-driven generator built on the Shapely 2.x API, its PostGIS counterparts, how the suite slots into memory-safe CI gates, and the failure modes that quietly let degenerate geometry slip through.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 400" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Decision flowchart for edge-case generation. A generation request branches into five edge-case families: degenerate, topology-violating, precision-truncated, boundary-condition and empty or null. All five feed a deterministic seeded synthesiser that emits expected-invalid geometry, which passes through a validation gate combining is_valid and a tolerance check. An output classified as expected-invalid is kept as a fixture; one that is accidentally valid is sent back to the synthesiser to be regenerated with tighter parameters.">
  <rect class="svg-bg" x="0" y="0" width="780" height="400" fill="var(--bg)"/>
  <title>How a generation request is routed through five edge-case families to a validation gate</title>
  <desc>A request fans out to five family boxes — degenerate, topology, precision, boundary and empty or null. Their outputs are collected into a single deterministic seeded synthesiser that emits expected-invalid geometry. A validation gate applying is_valid plus a tolerance check then splits the result: expected-invalid geometries are kept as fixtures, while accidentally valid ones loop back to the synthesiser for regeneration with tighter parameters.</desc>
  <g font-family="sans-serif">
    <!-- Request -->
    <rect x="280" y="8" width="220" height="40" rx="8" stroke-width="1.5"/>
    <text x="390" y="33" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Generation request</text>
    <!-- Fan-out bus -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="390" y1="48" x2="390" y2="62"/>
      <line x1="80" y1="62" x2="700" y2="62"/>
      <line x1="80" y1="62" x2="80" y2="70"/>
      <line x1="235" y1="62" x2="235" y2="70"/>
      <line x1="390" y1="62" x2="390" y2="70"/>
      <line x1="545" y1="62" x2="545" y2="70"/>
      <line x1="700" y1="62" x2="700" y2="70"/>
    </g>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="75,70 85,70 80,79"/>
      <polygon points="230,70 240,70 235,79"/>
      <polygon points="385,70 395,70 390,79"/>
      <polygon points="540,70 550,70 545,79"/>
      <polygon points="695,70 705,70 700,79"/>
    </g>
    <!-- Family boxes -->
    <g>
      <rect x="8" y="79" width="144" height="56" rx="8" stroke-width="1.5"/>
      <text x="80" y="104" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Degenerate</text>
      <text x="80" y="121" text-anchor="middle" font-size="9.5" fill="currentColor">zero-area · sliver</text>
      <rect x="163" y="79" width="144" height="56" rx="8" stroke-width="1.5"/>
      <text x="235" y="104" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Topology</text>
      <text x="235" y="121" text-anchor="middle" font-size="9.5" fill="currentColor">self-intersect</text>
      <rect x="318" y="79" width="144" height="56" rx="8" stroke-width="1.5"/>
      <text x="390" y="104" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Precision</text>
      <text x="390" y="121" text-anchor="middle" font-size="9.5" fill="currentColor">grid-snapped</text>
      <rect x="473" y="79" width="144" height="56" rx="8" stroke-width="1.5"/>
      <text x="545" y="104" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Boundary</text>
      <text x="545" y="121" text-anchor="middle" font-size="9.5" fill="currentColor">anti-meridian</text>
      <rect x="628" y="79" width="144" height="56" rx="8" stroke-width="1.5"/>
      <text x="700" y="104" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Empty / null</text>
      <text x="700" y="121" text-anchor="middle" font-size="9.5" fill="currentColor">NaN · Inf</text>
    </g>
    <!-- Collector bus -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="80" y1="135" x2="80" y2="142"/>
      <line x1="235" y1="135" x2="235" y2="142"/>
      <line x1="390" y1="135" x2="390" y2="142"/>
      <line x1="545" y1="135" x2="545" y2="142"/>
      <line x1="700" y1="135" x2="700" y2="142"/>
      <line x1="80" y1="142" x2="700" y2="142"/>
      <line x1="390" y1="142" x2="390" y2="152"/>
    </g>
    <polygon points="385,152 395,152 390,161" fill="var(--brand, currentColor)" stroke="none"/>
    <!-- Synthesiser band -->
    <rect x="120" y="161" width="540" height="40" rx="8" stroke-width="1.5"/>
    <text x="390" y="185" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Deterministic synthesiser · seeded PRNG → expected-invalid geometry</text>
    <line x1="390" y1="201" x2="390" y2="213" stroke="var(--brand, currentColor)" stroke-width="1.5"/>
    <polygon points="385,213 395,213 390,222" fill="var(--brand, currentColor)" stroke="none"/>
    <!-- Validation gate diamond -->
    <polygon points="390,222 550,272 390,322 230,272" stroke-width="1.5"/>
    <text x="390" y="268" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Validation gate</text>
    <text x="390" y="284" text-anchor="middle" font-size="10" fill="currentColor">is_valid + tolerance</text>
    <!-- Outcome bus -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="390" y1="322" x2="390" y2="334"/>
      <line x1="215" y1="334" x2="565" y2="334"/>
      <line x1="215" y1="334" x2="215" y2="346"/>
      <line x1="565" y1="334" x2="565" y2="346"/>
    </g>
    <polygon points="210,346 220,346 215,355" fill="var(--brand, currentColor)" stroke="none"/>
    <polygon points="560,346 570,346 565,355" fill="var(--brand, currentColor)" stroke="none"/>
    <text x="205" y="330" text-anchor="end" font-size="9.5" fill="currentColor">invalid</text>
    <text x="575" y="330" text-anchor="start" font-size="9.5" fill="currentColor">valid</text>
    <!-- Outcome boxes -->
    <rect x="100" y="355" width="230" height="44" rx="8" stroke-width="1.5"/>
    <text x="215" y="376" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Expected-invalid →</text>
    <text x="215" y="391" text-anchor="middle" font-size="11" fill="currentColor">kept as fixture</text>
    <rect x="450" y="355" width="230" height="44" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="565" y="376" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Accidentally-valid →</text>
    <text x="565" y="391" text-anchor="middle" font-size="11" fill="currentColor">regenerate, tighter params</text>
    <!-- Loop back to synthesiser -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="680" y1="377" x2="712" y2="377"/>
      <line x1="712" y1="377" x2="712" y2="181"/>
      <line x1="712" y1="181" x2="664" y2="181"/>
    </g>
    <polygon points="664,176 664,186 655,181" fill="var(--brand, currentColor)" stroke="none"/>
  </g>
</svg>

## Why Edge Cases Need a Generator, Not a Snapshot

Harvesting malformed geometry from production extracts is non-reproducible: the broken feature that crashed yesterday's run may be cleaned, re-projected, or deleted before you can pin it as a regression fixture. A generator instead encodes the *defect class* as code, seeds it with a fixed PRNG state, and emits byte-identical output on every runner. This makes edge cases first-class artifacts that version alongside the validator they exercise, exactly as nominal fixtures do. The discipline decomposes into five families, each with its own synthesis strategy and tolerance policy.

## Taxonomy and Tolerance Strategy

The table below maps each edge-case family to how it is generated, the tolerance strategy a downstream validator should apply, a typical threshold range, and the CRS units that threshold is expressed in. Thresholds are unit-sensitive: a `0.001` snap distance means one millimetre in `EPSG:32618` (metres) but roughly 111 metres in `EPSG:4326` (decimal degrees), so every threshold must be paired with the CRS that gives it meaning.

| Edge-case family | How it is generated | Tolerance strategy | Typical threshold | CRS units |
|---|---|---|---|---|
| Degenerate (zero-area, zero-length) | Collapse vertices to a line or point; emit a one- or two-point ring | Area / length floor below which the feature is collapsed, not failed | $A_{min}\in[10^{-9},10^{-6}]$ | projected (m², m) |
| Topology-violating (self-intersection, bowtie) | Reorder ring vertices to cross; overlap two rings | DE-9IM predicate check, then `make_valid` repair | exact predicate | CRS-independent |
| Precision-truncated | Round ordinates to a coarse grid; inject ULP-level drift | Relative epsilon on coordinate equality | $\varepsilon\in[10^{-9},10^{-6}]$ | CRS map units |
| Boundary-condition (anti-meridian, pole) | Place vertices at $\pm180°$ longitude or $\pm90°$ latitude | Wrap-aware envelope; projected-area check | $\pm180°,\pm90°$ | degrees |
| Empty / null | Emit empty `GeometryCollection`; set ordinate to `NaN`/`Inf` | Explicit empty/finite guard before any predicate | n/a | n/a |

The relative-epsilon strategy used for precision-truncated cases compares two ordinates $a$ and $b$ as equal when

$$ |a - b| \le \varepsilon \cdot \max(|a|,\,|b|,\,1) $$

which keeps the comparison stable across the wide dynamic range of projected coordinates, where a fixed absolute tolerance would be too loose near the origin and too tight far from it. For geometry-level drift after a snap or round-trip, bound the [Hausdorff distance](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) $d_H(G, G')$ rather than comparing vertices pairwise, since snapping can add or remove vertices while keeping the shape within tolerance.

## Degenerate Geometries

A degenerate geometry has collapsed below the dimensionality its type implies: a polygon whose ring encloses zero area, or a line whose two endpoints are coincident. The defining test is an area or length floor, not validity — a zero-area polygon can be topologically `valid` yet semantically meaningless. Generate the canonical case by feeding a `Polygon` constructor a ring whose vertices are collinear, then assert the floor with `geom.area < A_min`.

```python
import shapely  # Shapely 2.x

collapsed = shapely.Polygon([(0, 0), (1, 1), (2, 2), (0, 0)])  # collinear → zero area
assert collapsed.area == 0.0  # degenerate, even though is_valid may be True
```

## Topology Violations

Topology violations are the geometries that fail the [OGC Simple Features](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) validity model: self-intersecting linestrings, "bowtie" polygons whose exterior ring crosses itself, rings wound in the wrong orientation, and duplicate consecutive vertices. These are the cases `make_valid` exists to repair, so the fixture must reliably trip `is_valid`.

```python
bowtie = shapely.Polygon([(0, 0), (1, 1), (1, 0), (0, 1), (0, 0)])  # exterior crosses itself
assert not shapely.is_valid(bowtie)
repaired = shapely.make_valid(bowtie)  # → MultiPolygon of the two triangles
```

## Precision-Truncated Coordinates

Precision truncation models what happens when coordinates round-trip through a coarse serialisation grid (GeoJSON's default six decimals, a shapefile's float bound) or accumulate floating-point drift across transformations. Generate it with `shapely.set_precision`, which snaps ordinates to a fixed grid size and can itself collapse near-coincident vertices — exactly the artifact you want to test against.

```python
fine = shapely.Polygon([(0, 0), (0, 1e-7), (1, 1), (1, 0), (0, 0)])
snapped = shapely.set_precision(fine, grid_size=1e-3)  # near-coincident edge collapses
```

## Boundary Conditions

Boundary-condition cases sit on the discontinuities of the coordinate system itself: the $\pm180°$ anti-meridian, the poles, and the valid-range limits of a projected CRS. A polygon spanning the dateline wraps incorrectly under naive longitude containment, so generate it explicitly with vertices on both sides of $\pm180°$ and validate it with a wrap-aware envelope rather than a min/max bounding box.

```python
antimeridian = shapely.Polygon([(179, 0), (-179, 0), (-179, 1), (179, 1), (179, 0)])
# minx/maxx span ~358° — a naive bbox filter will treat this as global
```

## Empty and Non-Finite Geometries

The final family covers geometries that carry no usable coordinates: empty `GeometryCollection` objects, and ordinates set to `NaN` or `Inf`. These crash predicates that assume finite input, so a robust validator must guard for them *before* any spatial operation. Generate the empty case directly and the non-finite case with a NumPy coordinate array.

```python
import numpy as np
empty = shapely.GeometryCollection()
nan_pt = shapely.points(np.array([[np.nan, np.nan]]))[0]
assert empty.is_empty and not np.isfinite(nan_pt.x)
```

## Production-Grade Generator

The generator below is a deterministic factory that reads its tolerance matrix from config, emits one fixture per edge-case family, and gates each output to confirm it is *expectedly* invalid before writing it. It uses the Shapely 2.x top-level functional API throughout and a seeded `numpy.random.Generator` for reproducibility. Pair it with [pytest-geo](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/) to drive the suite.

```python
# edge_case_factory.py — Shapely 2.x, NumPy-backed, deterministic
from dataclasses import dataclass
import numpy as np
import shapely
import yaml


@dataclass(frozen=True)
class Tolerances:
    area_floor: float        # A_min — collapse below this
    grid_size: float         # set_precision snap grid
    rel_epsilon: float       # relative ordinate equality

    @classmethod
    def from_config(cls, path: str) -> "Tolerances":
        cfg = yaml.safe_load(open(path))["tolerance"]
        return cls(cfg["area_floor"], cfg["grid_size"], cfg["rel_epsilon"])


def make_edge_cases(tol: Tolerances, seed: int = 1729) -> dict[str, object]:
    """Return one deterministic fixture per edge-case family."""
    rng = np.random.default_rng(seed)  # seeded → byte-identical output
    jitter = rng.uniform(0, tol.grid_size / 4)  # sub-grid noise, snapped away below

    cases = {
        "degenerate": shapely.Polygon([(0, 0), (1, 1), (2, 2), (0, 0)]),
        "bowtie": shapely.Polygon([(0, 0), (1, 1), (1, 0), (0, 1), (0, 0)]),
        "precision": shapely.set_precision(
            shapely.Polygon([(0, 0), (jitter, 1e-7), (1, 1), (1, 0), (0, 0)]),
            grid_size=tol.grid_size,
        ),
        "antimeridian": shapely.Polygon(
            [(179, 0), (-179, 0), (-179, 1), (179, 1), (179, 0)]
        ),
        "empty": shapely.GeometryCollection(),
    }
    return cases


def classify(geom, tol: Tolerances) -> str:
    """Deterministic bucket used for downstream routing and structured logs."""
    if geom.is_empty:
        return "empty"
    if geom.area < tol.area_floor and geom.geom_type.endswith("Polygon"):
        return "degenerate"
    if not shapely.is_valid(geom):
        return "topology-violating"
    minx, _, maxx, _ = geom.bounds
    if maxx - minx > 180:
        return "boundary-condition"
    return "nominal"
```

The matching pytest module asserts each fixture lands in its expected bucket — a regression here means the generator silently produced a *valid* geometry and the edge case is no longer being exercised.

```python
# test_edge_cases.py — pytest 7+
import pytest
from edge_case_factory import Tolerances, make_edge_cases, classify

TOL = Tolerances.from_config("tolerances.yaml")

@pytest.fixture(scope="session")
def cases():
    return make_edge_cases(TOL, seed=1729)

@pytest.mark.parametrize("name,bucket", [
    ("degenerate", "degenerate"),
    ("bowtie", "topology-violating"),
    ("antimeridian", "boundary-condition"),
    ("empty", "empty"),
])
def test_case_lands_in_expected_bucket(cases, name, bucket):
    assert classify(cases[name], TOL) == bucket  # fails if case became valid

def test_factory_is_deterministic():
    a = make_edge_cases(TOL, seed=1729)
    b = make_edge_cases(TOL, seed=1729)
    assert all(a[k].equals(b[k]) for k in a)  # byte-identical across runs
```

The companion `tolerances.yaml` keeps the thresholds out of code so they can be tuned per CRS without touching the generator:

```yaml
# tolerances.yaml
crs_authority: "EPSG:32618"   # UTM 18N — metres, so floors are in m²/m
tolerance:
  area_floor: 1.0e-9          # collapse polygons below 1 nm²
  grid_size: 1.0e-3           # snap to the millimetre
  rel_epsilon: 1.0e-9         # relative ordinate equality
```

## PostGIS and Database-Side Counterparts

When the pipeline validates inside a database rather than in process, the same edge cases must be generated and checked server-side so the SQL gate matches the Python one. PostGIS exposes the equivalent validity model through `ST_IsValid`, the human-readable `ST_IsValidReason`, and the repair routine `ST_MakeValid`, mirroring Shapely's `make_valid`.

```sql
-- Generate and inspect a self-intersecting polygon server-side
WITH bowtie AS (
  SELECT ST_GeomFromText(
    'POLYGON((0 0, 1 1, 1 0, 0 1, 0 0))', 32618
  ) AS geom
)
SELECT
  ST_IsValid(geom)                AS valid,        -- false
  ST_IsValidReason(geom)          AS reason,       -- 'Self-intersection[...]'
  ST_Area(ST_MakeValid(geom))     AS repaired_area
FROM bowtie;
```

For the degenerate floor and anti-meridian families, the same classification logic lives in SQL — `ST_Area(geom) < :area_floor` for collapse, and `ST_XMax(geom) - ST_XMin(geom) > 180` to flag a dateline-spanning extent (normalise first with `ST_ShiftLongitude` where the source uses a `0–360°` convention). Run these through `psycopg2` with parameterised tolerances so the threshold matrix is shared with the Python generator rather than duplicated:

```python
import psycopg2

CHECK = """
SELECT ST_IsValid(g), ST_Area(g) < %(area_floor)s
FROM (SELECT ST_GeomFromWKB(%(wkb)s, 32618) AS g) s;
"""

with psycopg2.connect(dsn) as conn, conn.cursor() as cur:
    cur.execute(CHECK, {"wkb": geom.wkb, "area_floor": 1e-9})
    is_valid, is_degenerate = cur.fetchone()
```

## Pipeline Integration

Edge-case generation is a first-class pipeline stage, not an ad-hoc script. Each run loads the version-pinned tolerance matrix, hashes it into the artifact manifest, and emits a structured log so a failure is traceable to the exact config and seed that produced it. The synthesised fixtures feed both [synthetic vector workflows](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) — to build multi-layer GeoPackages that mix nominal and malformed features — and [raster mocking techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/), where degenerate boundaries and precision limits propagate into nodata handling and extent clipping.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 -2 796 146" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Edge-case generation pipeline strip with six stages, left to right. Stage one: commit. Stage two: load the version-pinned tolerance matrix from YAML. Stage three: a seeded factory emits five edge-case families. Stage four: a validation gate buckets each output by family. Stage five: a structured JSON log records the config hash, seed, per-bucket counts and peak resident memory. Stage six: the gate decides to merge or block.">
  <rect class="svg-bg" x="-8" y="-2" width="796" height="146" fill="var(--bg)"/>
  <title>The edge-case generation stage as a six-step pipeline strip</title>
  <desc>A left-to-right pipeline: commit, then load the version-pinned tolerance matrix from YAML, then a seeded factory emits five edge-case families, then a validation gate buckets each output by family, then a structured JSON log captures the config hash, seed, per-bucket counts and peak resident memory, and finally the gate either merges or blocks the change.</desc>
  <g font-family="sans-serif">
    <!-- Stage 1: commit -->
    <rect x="8" y="48" width="112" height="80" rx="8" stroke-width="1.5"/>
    <text x="64" y="93" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Commit</text>
    <!-- Stage 2: tolerance matrix -->
    <rect x="138" y="48" width="112" height="80" rx="8" stroke-width="1.5"/>
    <text x="194" y="80" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Load tolerance</text>
    <text x="194" y="95" text-anchor="middle" font-size="11" fill="currentColor">matrix · YAML</text>
    <text x="194" y="110" text-anchor="middle" font-size="9.5" fill="currentColor">version-pinned</text>
    <!-- Stage 3: factory -->
    <rect x="268" y="48" width="112" height="80" rx="8" stroke-width="1.5"/>
    <text x="324" y="80" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Seeded factory</text>
    <text x="324" y="95" text-anchor="middle" font-size="11" fill="currentColor">emits 5</text>
    <text x="324" y="110" text-anchor="middle" font-size="11" fill="currentColor">families</text>
    <!-- Stage 4: validation gate -->
    <rect x="398" y="48" width="112" height="80" rx="8" stroke-width="1.5"/>
    <text x="454" y="80" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Validation gate</text>
    <text x="454" y="95" text-anchor="middle" font-size="11" fill="currentColor">bucket each</text>
    <text x="454" y="110" text-anchor="middle" font-size="11" fill="currentColor">by family</text>
    <!-- Stage 5: structured log -->
    <rect x="528" y="48" width="112" height="80" rx="8" stroke-width="1.5"/>
    <text x="584" y="80" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Structured log</text>
    <text x="584" y="95" text-anchor="middle" font-size="9.5" fill="currentColor">hash · seed</text>
    <text x="584" y="110" text-anchor="middle" font-size="9.5" fill="currentColor">counts · peak RSS</text>
    <!-- Stage 6: merge or block -->
    <rect x="660" y="48" width="112" height="80" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="716" y="88" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Merge</text>
    <text x="716" y="104" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">or block</text>
    <!-- Connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="120" y1="88" x2="138" y2="88"/>
      <line x1="250" y1="88" x2="268" y2="88"/>
      <line x1="380" y1="88" x2="398" y2="88"/>
      <line x1="510" y1="88" x2="528" y2="88"/>
      <line x1="640" y1="88" x2="660" y2="88"/>
    </g>
    <g fill="var(--brand, currentColor)" stroke="none">
      <polygon points="138,83 138,93 147,88"/>
      <polygon points="268,83 268,93 277,88"/>
      <polygon points="398,83 398,93 407,88"/>
      <polygon points="528,83 528,93 537,88"/>
      <polygon points="660,83 660,93 669,88"/>
    </g>
    <text x="390" y="24" text-anchor="middle" font-size="11" font-style="italic" fill="currentColor">Edge-case generation stage — config-hashed, seeded, memory-bounded</text>
  </g>
</svg>

Memory safety is the constraint that shapes the whole stage. High-cardinality edge-case synthesis routinely triggers out-of-memory conditions in naive implementations, so the generator yields features iteratively rather than materialising a full collection, reads and writes through chunked I/O with `pyogrio` or `fiona`, and runs inside a container with a hard memory cgroup and swap disabled — so an allocation defect surfaces as a deterministic OOM kill instead of being masked by OS paging. Each CI run produces an immutable manifest carrying:

- the configuration hash and tolerance-matrix snapshot;
- the PRNG seed and generation timestamp;
- per-bucket validation counts (how many degenerate, topology-violating, precision-truncated, boundary, and empty cases were emitted);
- peak resident memory and batch throughput.

Pin `libgeos` and `PROJ` in the runner image: a floating dependency version can change axis order or topology snapping between runs, which silently alters whether a borderline fixture is classified as valid and breaks the reproducibility the whole stage exists to guarantee. Wire the suite into the same gate the rest of [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) uses, running it on every PR that touches a geospatial transformation module.

## Proving the Generator Still Generates Defects

An edge-case suite has a failure mode of its own, and it is quiet: the generator stops producing the defect it claims to. A refactor normalises a coordinate, a library upgrade repairs on construction, a snap tolerance changes — and the fixture that used to be a bowtie is now a valid polygon. Every test still passes, and the coverage is gone.

The defence is a **meta-assertion**: each generator is accompanied by a test asserting that its output *is* defective in the named way. A bowtie generator must produce something for which `is_valid` returns false; an empty-geometry generator must produce something for which `is_empty` returns true; an anti-meridian generator must produce something whose naive bounding box spans more than 180 degrees. These tests are trivial to write and they are the only thing standing between a defect suite and a slow slide into testing nothing.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 240" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How an edge-case suite silently loses its coverage, and the meta-assertion that prevents it. Without a meta-assertion the generator quietly starts producing valid geometry after a refactor, the pipeline handles it correctly, the test passes, and nobody learns that the defect is no longer being generated. With a meta-assertion the generator's output is checked first: if it is not defective in the named way, that test fails immediately with a message saying the generator stopped generating the defect.">
  <rect class="svg-bg" x="0" y="0" width="800" height="240" fill="var(--bg)"/>
  <title>The meta-assertion that keeps a defect suite honest</title>
  <desc>Two sequences. Without a meta-assertion: a refactor normalises the generator's output, the geometry is now valid, the pipeline handles it correctly, the test passes and the loss of coverage is invisible. With a meta-assertion: the generator's output is checked against the defect it claims to produce before anything else runs, so a generator that has quietly started producing valid geometry fails immediately with a message naming the defect it was supposed to create.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Without a meta-assertion</text>
    <rect x="8" y="30" width="164" height="40" rx="7" stroke-width="1.4"/>
    <text x="90" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">refactor normalises</text>
    <rect x="196" y="30" width="164" height="40" rx="7" stroke-width="1.4" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="278" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">output now valid</text>
    <rect x="384" y="30" width="164" height="40" rx="7" stroke-width="1.4"/>
    <text x="466" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">pipeline handles it</text>
    <rect x="572" y="30" width="220" height="40" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="682" y="47" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">test passes</text>
    <text x="682" y="63" text-anchor="middle" font-size="9" fill="currentColor">coverage lost, invisibly</text>
    <text x="8" y="118" font-size="11.5" font-weight="bold" fill="currentColor">With a meta-assertion</text>
    <rect x="8" y="130" width="164" height="40" rx="7" stroke-width="1.4"/>
    <text x="90" y="155" text-anchor="middle" font-size="10.5" fill="currentColor">refactor normalises</text>
    <rect x="196" y="130" width="240" height="40" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="316" y="147" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">assert not is_valid(fixture)</text>
    <text x="316" y="163" text-anchor="middle" font-size="9" fill="currentColor">checked before anything else</text>
    <rect x="460" y="130" width="332" height="40" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="626" y="147" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">fails: &#8220;generator no longer produces a bowtie&#8221;</text>
    <text x="626" y="163" text-anchor="middle" font-size="9" fill="currentColor">the loss is reported, not absorbed</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="172" y1="50" x2="190" y2="50"/><polygon points="185,45 195,50 185,55" fill="currentColor" stroke="none"/>
      <line x1="360" y1="50" x2="378" y2="50"/><polygon points="373,45 383,50 373,55" fill="currentColor" stroke="none"/>
      <line x1="548" y1="50" x2="566" y2="50"/><polygon points="561,45 571,50 561,55" fill="currentColor" stroke="none"/>
    </g>
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <line x1="172" y1="150" x2="190" y2="150"/><polygon points="185,145 195,150 185,155" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="436" y1="150" x2="454" y2="150"/><polygon points="449,145 459,150 449,155" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="196" x2="792" y2="196" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="216" font-size="10.5" fill="currentColor">Every generator in an edge-case suite needs one of these. They take a line each and they are the only defence against a defect suite that has quietly</text>
    <text x="8" y="234" font-size="10.5" fill="currentColor">become a suite of well-formed geometry passing tests that no longer mean anything.</text>
  </g>
</svg>

### Naming fixtures after the defect, not the shape

A small convention pays for itself repeatedly: name each fixture for the defect it provokes rather than for what it looks like. `bowtie_polygon` describes a shape and tells a reader nothing about why it exists; `polygon_failing_ogc_validity` states the contract being probed and survives a change in how the defect is constructed. The same applies to the tests that consume them — a test named for the pipeline behaviour it pins, such as `test_invalid_geometry_is_quarantined_not_repaired`, remains meaningful after the fixture is regenerated a different way.

The payoff shows up during triage. When a suite reports four failures, defect-named fixtures let an engineer group them by cause from the names alone, before opening a single file. Shape-named ones require reading the generator to work out what each was for, which is the step that turns a five-minute triage into an afternoon.

## Common Failure Modes and Gotchas

1. **The edge case quietly becomes valid.** A refactor of the generator — or a bumped `GEOS` — can turn a bowtie into a valid `MultiPolygon`, so the fixture stops exercising the failure path. Always assert the *expected* invalidity (`assert not is_valid`), not just that the geometry exists.
2. **Tolerance threshold without a CRS.** An `area_floor` of `1e-9` is one square nanometre in metres but a vast region in decimal degrees. Pin the `crs_authority` next to every threshold and validate that fixtures are generated in the CRS the floor assumes.
3. **`set_precision` collapsing more than intended.** Snapping to a coarse `grid_size` can merge vertices you meant to keep distinct, emitting an empty or degenerate result instead of the precision-truncated one. Verify the snapped geometry's type after generation.
4. **Anti-meridian handled with a naive bounding box.** A polygon spanning $\pm180°$ produces a `minx/maxx` envelope ~358° wide, so a plain bbox filter treats it as global and either drops or double-counts it. Use a wrap-aware envelope and normalise with `ST_ShiftLongitude` server-side.
5. **`NaN`/`Inf` ordinates reaching a predicate.** Non-finite coordinates crash or silently corrupt DE-9IM evaluation. Guard with `np.isfinite` and an `is_empty` check before any spatial operation, and route non-finite input to explicit rejection.
6. **Materialising the whole fixture set in memory.** Building every edge case into one `GeoDataFrame` for convenience defeats the memory-safety goal. Yield features iteratively and stream them to a GeoPackage so the OOM behaviour you are testing for is real.

A last practical note: keep the edge-case suite separate from the representative-data suite, even when both run in the same job. They fail for different reasons and are read by different people, and mixing them means a producer-facing report is cluttered with deliberately-broken fixtures that were never real data.

## Conclusion

Edge case spatial data creation turns the geometries that crash production into deterministic, version-controlled fixtures: five defect families, each generated from a seeded factory, classified against a CRS-aware tolerance matrix, and gated in memory-safe CI. Get the expected-invalidity assertions, the relative-epsilon comparisons, and the pinned `GEOS`/`PROJ` runtime right, and your validators are proven against the dateline, the sliver, and the `NaN` *before* a real dataset finds them first. For the wider generation discipline these fixtures belong to — nominal vectors, mock rasters, and the controls that govern them — return to [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/).

## Related

- [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) — the nominal-feature counterpart these malformed fixtures are mixed with.
- [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) — where precision limits and degenerate boundaries propagate into nodata and clipping tests.
- [Spatial Assertion Types Explained](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) — the predicate taxonomy that classifies each edge case.
- [Setting Up Spatial Tolerance Thresholds in Assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) — how the tolerance matrix in this page is consumed downstream.
- [How to Structure pytest-geo for Large Shapefiles](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/how-to-structure-pytest-geo-for-large-shapefiles/) — wiring the generator into a memory-safe test suite.
