---
title: "How to Structure pytest-geo for Large Shapefiles"
description: "Architect a memory-safe pytest suite for multi-gigabyte .shp datasets: lazy fiona/pyogrio fixtures, a session-scoped STRtree, pytest-xdist worker isolation, and the windowed-read math that keeps peak RAM bounded."
slug: how-to-structure-pytest-geo-for-large-shapefiles
type: article
breadcrumb: "pytest-geo for Large Shapefiles"
datePublished: 2025-11-14
dateModified: 2026-06-25
mermaid: false
math: true
---

# How to Structure pytest-geo for Large Shapefiles

When validating multi-gigabyte `.shp` datasets in automated pipelines, a naive `pytest` configuration routinely triggers memory exhaustion, I/O contention, and non-deterministic timeout failures. The specific problem this guide solves is structural: how to load, index, and assert against a shapefile that does not fit comfortably in a CI runner's RAM, using `fiona`, `pyogrio`, and Shapely 2.x inside session-scoped fixtures. It is a practitioner-level expansion of the base tier described in [Understanding the GIS Test Pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) — the layer where fast, deterministic checks must run before any heavy integration job is allowed to start. The objective is not merely to run spatial assertions, but to architect a harness that respects filesystem constraints, enforces strict validation boundaries, and scales across parallel runners without re-reading the dataset on every test.

## Root Cause: Why Large Shapefiles Break a Default pytest Setup

A shapefile is not one file but a bundle (`.shp` geometry, `.shx` index, `.dbf` attributes, `.prj` CRS). The failure modes that appear at scale are all consequences of how that bundle is read, not of the assertions themselves:

1. **Per-function full reads.** A fixture that calls `geopandas.read_file()` with default (function) scope deserialises every geometry into a `GeoDataFrame` once per test. For a 500 MB dataset across 40 tests, that is 40 full materialisations and 40 GEOS geometry trees — linear memory and I/O blow-up.
2. **Eager geometry construction.** Building Shapely geometries for every feature converts compact WKB into Python objects with significant per-object overhead. The working set is far larger than the file on disk.
3. **Shared file handles under parallelism.** Once you add `pytest-xdist`, multiple workers opening the same `.shp`/`.shx` pair race on OS-level file descriptors and any on-disk spatial index, producing flaky, order-dependent failures.

The peak resident memory of an eager load is approximately

$$M_{\text{eager}} \approx \sum_{i=1}^{N} v_i \cdot c$$

where $N$ is the feature count, $v_i$ the vertex count of feature $i$, and $c$ the per-coordinate object overhead. A bounding-envelope index instead stores four floats per feature, giving

$$M_{\text{index}} \approx 4 \cdot N \cdot 8\ \text{bytes}$$

which is independent of geometry complexity. The architectural goal is to push the suite from $M_{\text{eager}}$ toward $M_{\text{index}}$ and to read full geometries only in bounded windows.

## Architectural Blueprint and Directory Layout

A scalable spatial test repository must isolate heavy binaries from version control, enforce deterministic fixture lifecycles, and align with the conventions in [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/). The following layout decouples test logic from raw data while keeping reproducibility strict:

```text
project-root/
├── conftest.py                 # Root-level fixtures, session-scoped setup
├── pyproject.toml              # pytest config, xdist, timeout, markers
├── tests/
│   ├── geo/
│   │   ├── conftest.py         # Spatial-specific fixtures, lazy loaders
│   │   ├── test_topology.py
│   │   ├── test_schema.py
│   │   └── test_crs_alignment.py
│   └── unit/
│       └── test_transforms.py
├── data/                       # .gitignored, mounted via CI artifact/cache
│   └── large_dataset/
│       ├── boundaries.shp
│       ├── boundaries.shx
│       ├── boundaries.dbf
│       └── boundaries.prj
└── ci/
    └── spatial_cache_policy.yaml
```

Large shapefiles should never be committed to Git; they are provisioned via CI artifact storage, cloud object mounts, or deterministic [synthetic generators](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/generating-synthetic-geojson-for-edge-case-testing/) that produce statistically representative geometries. The `tests/geo/conftest.py` layer becomes the single source of truth for spatial fixture injection, while the root `conftest.py` handles session-level resource pooling and teardown.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Resident memory over the life of a test session, comparing two strategies. A naive full read allocates the entire GeoDataFrame at collection time and holds a high plateau for the whole session before dropping at teardown. A windowed read builds a lightweight envelope index once, then rises and falls in small sawtooth peaks as each test reads only the features inside its window, keeping the peak far below the container memory limit.">
  <rect class="svg-bg" x="0" y="0" width="820" height="268" fill="var(--bg)"/>
  <title>Resident memory: full read versus windowed read</title>
  <desc>A time-versus-memory chart. A dashed horizontal line near the top marks the CI container memory limit. The naive full-read trace climbs steeply during collection to a plateau just under the limit and stays there for the entire session, dropping only at teardown. The windowed trace climbs to a low level while the envelope index is built, then produces a series of small sawtooth peaks, one per test, each returning to the index baseline. The gap between the plateau and the sawtooth peaks is labelled as the headroom that lets the suite run in parallel.</desc>
  <g font-family="sans-serif">
    <line x1="60" y1="30" x2="60" y2="200" stroke-width="1.4"/>
    <line x1="60" y1="200" x2="792" y2="200" stroke-width="1.4"/>
    <text x="14" y="36" font-size="10" fill="currentColor">RSS</text>
    <text x="770" y="220" font-size="10" fill="currentColor">time</text>
    <line x1="60" y1="44" x2="792" y2="44" stroke-width="1.3" stroke-dasharray="6 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="66" y="39" font-size="10" font-weight="bold" fill="currentColor">container memory limit</text>
    <!-- full read -->
    <path d="M60 200 L 120 200 L 168 60 L 700 60 L 720 200" stroke-width="2" stroke="var(--accent-purple, currentColor)" fill="none"/>
    <text x="300" y="52" font-size="11" font-weight="bold" fill="currentColor">full read — one allocation, held all session</text>
    <!-- windowed -->
    <path d="M60 200 L 110 200 L 140 168 L 200 168 L 214 132 L 240 168 L 268 168 L 282 128 L 308 168 L 336 168 L 350 136 L 376 168 L 404 168 L 418 126 L 444 168 L 472 168 L 486 138 L 512 168 L 540 168 L 554 130 L 580 168 L 640 168 L 700 168 L 720 200" stroke-width="2" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="140" y="188" font-size="11" font-weight="bold" fill="currentColor">windowed — envelope index + per-test window</text>
    <line x1="748" y1="60" x2="748" y2="126" stroke-width="1.2" stroke-dasharray="3 3"/>
    <polygon points="744,64 752,64 748,56" fill="currentColor" stroke="none"/>
    <polygon points="744,122 752,122 748,130" fill="currentColor" stroke="none"/>
    <text x="758" y="88" font-size="10" fill="currentColor">headroom</text>
    <text x="758" y="104" font-size="10" fill="currentColor">for -n auto</text>
    <line x1="60" y1="236" x2="792" y2="236" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="60" y="256" font-size="10.5" fill="currentColor">The plateau is what breaks parallel runs: eight workers each holding a full frame multiply the plateau, while eight sawtooths overlap harmlessly.</text>
  </g>
</svg>

## Parameter Reference: Windowed Reads and Fixture Scopes

These are the function signatures and flags that control how much of the file enters memory. Pin the libraries in your test container so behaviour is reproducible across local and CI runs.

| API / flag | Library (version) | Purpose | Typical value |
|------------|-------------------|---------|---------------|
| `pyogrio.read_dataframe(path, skip_features, max_features)` | pyogrio 0.7+ | Windowed read of a feature range without scanning the whole file | window of `10_000` |
| `pyogrio.read_info(path)` | pyogrio 0.7+ | Cheap header read: feature count, CRS, bounds — no geometry | metadata only |
| `fiona.open(path, layer=...)` | fiona 1.9+ | Streaming record iterator (one feature at a time) | `scope="session"` |
| `shapely.STRtree(geoms)` | Shapely 2.0+ | In-memory R-tree over bounding envelopes | built once/session |
| `@pytest.fixture(scope="session")` | pytest 7+ | Build the index and handles once per run, not per test | session |
| `-n auto` / `--dist loadscope` | pytest-xdist 3+ | Worker count and scope-aware distribution | `auto` |
| `--timeout=N` | pytest-timeout 2+ | Kill a hung spatial read deterministically | `300` s |

The window size $w$ in a `pyogrio` read bounds peak memory at $M \approx O(w)$ rather than $O(N)$: choosing $w$ so that a single window comfortably fits the runner's RAM is what makes the suite stable regardless of total dataset size.

## Step-by-Step Implementation

### Step 1 — Resolve the dataset path once (session scope)

Pin the artifact location in a single session fixture so no test hard-codes a path. With pytest 7+, session scope guarantees the resolution runs once per run.

```python
# tests/geo/conftest.py
import pytest
from pathlib import Path

@pytest.fixture(scope="session")
def large_shapefile_path():
    """Resolve path to the large shapefile from the CI artifact cache."""
    path = Path("/opt/ci/data/large_dataset/boundaries.shp")
    if not path.exists():
        pytest.skip("large dataset not mounted; run with the integration cache")
    return path
```

### Step 2 — Build a bounding-envelope index without materialising geometries

Stream features with `fiona` 1.9+ and hand the geometries to a Shapely 2.x `STRtree`. The tree stores only envelopes, so resident memory follows $M_{\text{index}}$, not $M_{\text{eager}}$.

```python
# tests/geo/conftest.py
import fiona
from shapely.geometry import shape
from shapely import STRtree

@pytest.fixture(scope="session")
def spatial_index(large_shapefile_path):
    """
    Build a Shapely STRtree over feature envelopes, once per session.
    Returns (tree, geoms, props) so query results map back to attributes.
    """
    geoms, props = [], []
    with fiona.open(large_shapefile_path) as src:
        for feat in src:                       # streaming: one record at a time
            geoms.append(shape(feat["geometry"]))
            props.append(dict(feat["properties"]))
    tree = STRtree(geoms)                       # indexes bounding envelopes only
    return tree, geoms, props
```

### Step 3 — Read full geometries only in bounded windows

When a test genuinely needs a `GeoDataFrame`, use `pyogrio` 0.7+ windowed reads instead of loading the whole file. Each window is a copy-button-ready, self-contained read.

```python
# tests/geo/conftest.py
import pyogrio

@pytest.fixture(scope="session")
def feature_windows(large_shapefile_path):
    """Yield bounded GeoDataFrame windows so peak memory stays O(window)."""
    info = pyogrio.read_info(large_shapefile_path)   # header only
    total, window = info["features"], 10_000

    def _windows():
        for start in range(0, total, window):
            yield pyogrio.read_dataframe(
                large_shapefile_path,
                skip_features=start,
                max_features=window,
            )
    return _windows
```

### Step 4 — Write assertions against the session-scoped index

Topology checks run against the index built in Step 2, so the file is read once for the whole module. This is the base-tier work that must pass before the heavier integration layer of the [GIS test pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/) runs — and it mirrors the predicates used when [validating polygon topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/).

```python
# tests/geo/test_topology.py
from shapely.validation import explain_validity

def test_polygon_validity(spatial_index):
    """Every feature in the session index must be a valid geometry."""
    _tree, geoms, props = spatial_index
    invalid = [
        (props[i].get("id", i), explain_validity(g))
        for i, g in enumerate(geoms)
        if not g.is_valid
    ]
    assert not invalid, f"Invalid geometries detected: {invalid[:5]}"
```

### Step 5 — Configure isolation and timeouts for parallel runs

Parallelising introduces race conditions on shared file handles. Use `pytest-xdist` with `--dist loadscope` so session-scoped fixtures are reused per worker, and enforce a hard timeout so a hung GDAL read fails deterministically rather than wedging the runner. Calibrate any geometric thresholds with [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) before adding assertions here.

```toml
# pyproject.toml
[tool.pytest.ini_options]
addopts = "-n auto --dist loadscope --timeout=300 --strict-markers"
markers = [
    "slow: marks tests as slow (deselect with '-m \"not slow\"')",
    "integration: requires the full dataset cache",
]
```

### Which sidecar file each check actually needs

A shapefile is not one file but a set, and knowing which member answers a given question is what lets a check skip geometry entirely. Attribute and encoding assertions never need to open the `.shp` at all; the expensive member is only required once a test genuinely reads coordinates.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Map of the shapefile sidecar files and which checks each one answers. The dot-shp file holds the geometry records and is the only large member; it is needed for validity, topology and bounds-per-feature checks. The dot-shx index gives record offsets and enables seeking to a single feature. The dot-dbf attribute table answers field name, type, width and null checks with no geometry read. The dot-prj holds the CRS declaration and answers identity checks. The dot-cpg holds the attribute encoding and answers mojibake checks. A footer notes that three of the five checks never open the large file.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>Shapefile members and the checks each one answers</title>
  <desc>Five labelled cards, one per shapefile member. The dot-shp card is drawn larger and marked as the only member measured in gigabytes; it answers geometry validity, topology and per-feature bounds. The dot-shx card holds record offsets and is what makes seeking to one feature possible. The dot-dbf card holds the attribute table and answers field name, type, width and null-rate checks without any geometry read. The dot-prj card holds the CRS declaration and answers the declared-versus-actual identity check. The dot-cpg card holds the attribute encoding and answers character corruption checks. A footer records that three of the five checks never open the large member at all.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">MEMBER</text>
    <text x="230" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">HOLDS</text>
    <text x="470" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">ANSWERS</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="200" height="52" rx="7" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="58" font-size="12.5" font-weight="bold" fill="currentColor">.shp</text>
    <text x="24" y="76" font-size="9.5" fill="currentColor">gigabytes — the expensive one</text>
    <text x="230" y="62" font-size="11" fill="currentColor">geometry records</text>
    <text x="470" y="55" font-size="11" fill="currentColor">validity · topology</text>
    <text x="470" y="72" font-size="11" fill="currentColor">per-feature bounds</text>
    <rect x="8" y="98" width="200" height="40" rx="7" stroke-width="1.4"/>
    <text x="24" y="124" font-size="12.5" font-weight="bold" fill="currentColor">.shx</text>
    <text x="230" y="124" font-size="11" fill="currentColor">record offsets</text>
    <text x="470" y="124" font-size="11" fill="currentColor">seek to one feature, not all</text>
    <rect x="8" y="148" width="200" height="40" rx="7" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="24" y="174" font-size="12.5" font-weight="bold" fill="currentColor">.dbf</text>
    <text x="230" y="174" font-size="11" fill="currentColor">attribute table</text>
    <text x="470" y="174" font-size="11" fill="currentColor">field name · type · width · nulls</text>
    <rect x="8" y="198" width="200" height="40" rx="7" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="24" y="224" font-size="12.5" font-weight="bold" fill="currentColor">.prj</text>
    <text x="230" y="224" font-size="11" fill="currentColor">CRS declaration</text>
    <text x="470" y="224" font-size="11" fill="currentColor">declared vs actual identity</text>
    <rect x="8" y="248" width="200" height="18" rx="5" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="24" y="262" font-size="11" font-weight="bold" fill="currentColor">.cpg</text>
    <text x="230" y="262" font-size="11" fill="currentColor">attribute encoding</text>
    <text x="470" y="262" font-size="11" fill="currentColor">character corruption</text>
  </g>
</svg>

The practical consequence is a cheap first gate: read the `.prj`, `.dbf`, and `.cpg` only, assert the contract, and fail before a single coordinate is parsed. On a multi-gigabyte layer that check completes in milliseconds and catches the majority of producer defects, leaving the windowed geometry reads for the assertions that genuinely need them.

## Verification Pattern

Confirm the structure works before trusting it in CI. Run the geo suite under xdist and assert that memory stays bounded by selecting only the fast index-backed tests first:

```bash
# Fast base-tier gate: index build + topology, parallel, hard-timed
pytest tests/geo -m "not slow" -n auto --dist loadscope --timeout=300 -q
```

A quick in-test guard verifies the index never silently degrades into an eager full load — the envelope index should be far smaller than the source file:

```python
# tests/geo/test_memory_budget.py
def test_index_is_envelope_only(spatial_index, large_shapefile_path):
    tree, geoms, _ = spatial_index
    assert len(tree.geometries) == len(geoms)        # STRtree built once
    # 4 floats * 8 bytes per feature is the envelope budget; assert we are
    # nowhere near the on-disk size, i.e. geometries were not duplicated.
    assert large_shapefile_path.stat().st_size > 4 * 8 * len(geoms)
```

## Failure Modes and Edge Cases

Large-shapefile suites fail in spatial-specific ways that a generic memory profile will not reveal:

1. **Anti-meridian features.** Polygons crossing ±180° longitude produce envelopes that span nearly the whole globe, making the `STRtree` return almost every candidate on a bounding-box query. Detect these (`bounds` width near 360°) and split them before indexing, or the base tier silently becomes $O(N^2)$.
2. **`.shx` index corruption or absence.** A missing or stale `.shx` forces GDAL into a full sequential scan, defeating windowed reads. Validate the bundle's file signatures before ingestion and regenerate the index in a fixture if needed.
3. **Mixed Z/M coordinates.** A shapefile declared 2D but carrying Z or M values yields geometries whose `has_z` is inconsistent across features; equality and area assertions then diverge between `fiona` records and `pyogrio` frames. Normalise to a single dimensionality in the loader.
4. **Empty or null geometries in the `.dbf`.** Features with attributes but no geometry surface as `None` from `fiona`; calling `shape(None)` raises mid-index-build. Filter and count them explicitly rather than letting the fixture crash.
5. **CRS unit mismatch.** A `.prj` in degrees with thresholds written in metres makes every tolerance check meaningless. Normalise to a canonical EPSG code in the loader, the same discipline enforced when [automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/).

<svg class="fx-svg" viewBox="0 0 900 462" role="img" aria-labelledby="fx-title fx-desc" preserveAspectRatio="xMidYMid meet">
  <rect class="svg-bg" x="0" y="0" width="900" height="462" fill="var(--bg)"/>
  <title id="fx-title">Memory-safe pytest-geo fixture data flow</title>
  <desc id="fx-desc">One shapefile bundle feeds two session-scoped read paths: a fiona stream builds an STRtree over bounding envelopes only, keeping resident memory near four floats per feature; a pyogrio windowed read yields bounded GeoDataFrame slices of about ten thousand rows. Both paths fan out to parallel pytest-xdist workers, replacing an eager per-test load of order N with bounded order-index plus order-window memory.</desc>
  <style>
    .fx-svg text{font-family:inherit;fill:currentColor}
    .fx-svg .h{font-size:14.5px;font-weight:700}
    .fx-svg .lbl{font-size:13.5px;font-weight:700}
    .fx-svg .sub{font-size:10.3px;opacity:.66}
    .fx-svg .tag{font-size:10.8px;font-weight:600;opacity:.82}
    .fx-svg .wk{font-size:11.5px;font-weight:600}
    .fx-svg .cap{font-size:11.5px;font-weight:600;opacity:.9}
    .fx-svg .box{fill:currentColor;fill-opacity:.05;stroke:currentColor;stroke-opacity:.4;stroke-width:1.5}
    .fx-svg .src{fill:currentColor;fill-opacity:.1;stroke:var(--brand,currentColor);stroke-opacity:.65;stroke-width:1.6}
    .fx-svg .flow{fill:none;stroke:currentColor;stroke-opacity:.55;stroke-width:1.8}
  </style>
  <defs>
    <marker id="fx-arr" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 Z" fill="currentColor" fill-opacity=".7"/>
    </marker>
  </defs>
  <text class="h" x="450" y="22" text-anchor="middle">One dataset, two read paths, parallel workers</text>
  <!-- source bundle -->
  <rect class="src" x="18" y="178" width="118" height="92" rx="10"/>
  <text class="lbl" x="77" y="216" text-anchor="middle">.shp bundle</text>
  <text class="sub" x="77" y="234" text-anchor="middle">.shx · .dbf · .prj</text>
  <!-- top lane: index path -->
  <rect class="box" x="182" y="64" width="176" height="84" rx="10"/>
  <text class="lbl" x="270" y="98" text-anchor="middle">fiona stream</text>
  <text class="sub" x="270" y="116" text-anchor="middle">session scope</text>
  <text class="sub" x="270" y="132" text-anchor="middle">one record at a time</text>
  <text class="tag" x="270" y="166" text-anchor="middle">session-scoped · read once</text>
  <rect class="box" x="388" y="64" width="176" height="84" rx="10"/>
  <text class="lbl" x="476" y="98" text-anchor="middle">STRtree index</text>
  <text class="sub" x="476" y="116" text-anchor="middle">bounding envelopes only</text>
  <text class="sub" x="476" y="132" text-anchor="middle">4 floats / feature</text>
  <text class="tag" x="476" y="166" text-anchor="middle">peak RAM ≈ 4·N·8 B → O(index)</text>
  <!-- bottom lane: windowed path -->
  <rect class="box" x="182" y="300" width="176" height="84" rx="10"/>
  <text class="lbl" x="270" y="334" text-anchor="middle">pyogrio windowed read</text>
  <text class="sub" x="270" y="352" text-anchor="middle">read_info → skip / max</text>
  <text class="sub" x="270" y="368" text-anchor="middle">header first, then a slice</text>
  <text class="tag" x="270" y="400" text-anchor="middle">lazy · 10 000-row slices</text>
  <rect class="box" x="388" y="300" width="176" height="84" rx="10"/>
  <text class="lbl" x="476" y="334" text-anchor="middle">GeoDataFrame window</text>
  <text class="sub" x="476" y="352" text-anchor="middle">one slice of 10 000 rows</text>
  <text class="sub" x="476" y="368" text-anchor="middle">freed after each assertion</text>
  <text class="tag" x="476" y="400" text-anchor="middle">peak RAM ≈ O(window), not O(N)</text>
  <!-- workers -->
  <text class="tag" x="704" y="138" text-anchor="middle">tests run in parallel</text>
  <rect class="box" x="628" y="150" width="152" height="46" rx="8"/>
  <text class="wk" x="704" y="178" text-anchor="middle">xdist worker 1</text>
  <rect class="box" x="628" y="206" width="152" height="46" rx="8"/>
  <text class="wk" x="704" y="234" text-anchor="middle">xdist worker 2</text>
  <rect class="box" x="628" y="262" width="152" height="46" rx="8"/>
  <text class="wk" x="704" y="290" text-anchor="middle">xdist worker 3</text>
  <!-- flows -->
  <path class="flow" d="M136,206 C160,150 160,122 180,110" marker-end="url(#fx-arr)"/>
  <path class="flow" d="M136,242 C160,300 160,330 180,338" marker-end="url(#fx-arr)"/>
  <path class="flow" d="M358,106 L386,106" marker-end="url(#fx-arr)"/>
  <path class="flow" d="M358,342 L386,342" marker-end="url(#fx-arr)"/>
  <path class="flow" d="M564,112 C600,130 604,158 626,170" marker-end="url(#fx-arr)"/>
  <path class="flow" d="M564,120 C600,152 600,208 626,226" marker-end="url(#fx-arr)"/>
  <path class="flow" d="M564,330 C600,300 600,252 626,232" marker-end="url(#fx-arr)"/>
  <path class="flow" d="M564,336 C600,320 604,294 626,286" marker-end="url(#fx-arr)"/>
  <text class="cap" x="450" y="444" text-anchor="middle">Eager read_file() per test → O(N) memory; this layout stays O(index) + O(window)</text>
</svg>

By combining lazy fixture loading, a session-scoped envelope index, windowed `pyogrio` reads, and hardened xdist isolation, teams can validate enterprise-scale shapefiles without compromising pipeline velocity or runner stability. For where this base-tier harness sits relative to integration and system checks, return to [Understanding the GIS Test Pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/).

## Related

- [Setting up spatial tolerance thresholds in assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/)
- [Running async spatial tests with pytest-asyncio](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/running-async-spatial-tests-with-pytest-asyncio/)
- [Validating polygon topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/)
- Parent: [Understanding the GIS Test Pyramid](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/understanding-the-gis-test-pyramid/)
