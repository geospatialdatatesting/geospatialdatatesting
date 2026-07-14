---
title: "Generating Synthetic GeoJSON for Edge Case Testing"
description: "Deterministically generate malformed and boundary-condition GeoJSON — self-intersections, precision drift, anti-meridian wraps, empty geometries — as seeded, RFC 7946-aware fixtures that stress-test parsers and spatial validators in CI."
slug: generating-synthetic-geojson-for-edge-case-testing
type: article
breadcrumb: "Synthetic GeoJSON for Edge Cases"
datePublished: 2025-02-22
dateModified: 2026-06-25
mermaid: false
math: true
---
# Generating synthetic GeoJSON for edge case testing

Generating synthetic GeoJSON for edge case testing is the problem of producing — on demand, and byte-identically across every CI runner — the malformed and boundary-condition feature payloads that quietly break parsers, spatial indexes, and tiling engines. The specific tools are Python 3.11+, the Shapely 2.x geometry API for construction and repair, `numpy.random.Generator` for seeded randomness, and the [GeoJSON specification (RFC 7946)](https://datatracker.ietf.org/doc/html/rfc7946) as the structural contract every fixture must either honour or deliberately violate. This page sits beneath [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/), the deterministic-fixture layer of the [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) discipline, and walks through the exact code that turns a hand-wave like "test the bad inputs" into a versioned, reproducible suite of expected-invalid GeoJSON.

Validation failures rarely originate from clean production extracts; they surface when a parser meets a self-intersecting ring, a coordinate truncated to two decimals, or a polygon that wraps the anti-meridian. Production data seldom contains those anomalies because upstream systems sanitise or reject them — which is precisely why a generator, not a snapshot, must manufacture them so the failure path is proven before a real feed triggers it.

## Why edge-case GeoJSON has to be generated, not harvested

Harvesting a broken feature from yesterday's failed run is non-reproducible: by the time you pin it as a regression fixture, the upstream system may have cleaned, re-projected, or deleted it. A generator instead encodes each *defect class* as code, seeds it with a fixed PRNG state, and emits identical bytes on every machine. The defects themselves arise at three engineering levels that map directly to how GeoJSON is parsed and consumed.

**Structural (RFC 7946) defects** come from the JSON layer: a missing `type`, an improperly nested `features` array, a `bbox` written in `[minY, minX, maxY, maxX]` order instead of `[minX, minY, maxX, maxY]`, or mixed geometry types outside a `FeatureCollection`. These pass `json.loads` but fail a schema gate.

**Topological defects** come from the geometry layer: self-intersecting ("bowtie") polygons, duplicate consecutive vertices, unclosed linear rings, and zero-area slivers. They satisfy a naive coordinate check but fail OGC Simple Features validity, so PostGIS throws, Mapbox GL silently drops the feature, or a tiler emits a corrupted vector tile.

**Numeric defects** come from IEEE 754 double precision: 15+ significant digits bloat serialisation and corrupt deduplication hashes, while truncation to 2–4 decimals on a legacy export shifts a vertex enough to invert winding order. The same floating-point reality drives the need to configure [spatial tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) once, in native CRS units, so the generator and the validator agree on what "equal" means.

<svg class="gej-svg" viewBox="0 0 980 350" role="img" aria-labelledby="gej-flow-title gej-flow-desc" preserveAspectRatio="xMidYMid meet">
  <title id="gej-flow-title">Seeded generation and validity-gating of edge-case GeoJSON fixtures</title>
  <desc id="gej-flow-desc">A seeded config manifest feeds a generator that branches into three defect families — structural RFC 7946 violations, topological invalidities, and numeric precision faults. Each family routes through a single synthesiser into a validity gate built from jsonschema plus shapely.is_valid. Outputs that classify as invalid, empty, or null are kept as expected-invalid fixtures and committed to a version-controlled fixtures directory; outputs that classify as still valid are rejected and looped back to the synthesiser to be regenerated with tighter parameters and a fresh seed.</desc>
  <style>
    .gej-svg text{font-family:inherit;fill:currentColor}
    .gej-svg .t{font-size:12px;font-weight:600}
    .gej-svg .s{font-size:9.5px;opacity:.62}
    .gej-svg .h{font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;opacity:.7}
    .gej-svg .lbl{font-size:9px;font-weight:600;opacity:.75}
    .gej-svg .box{fill:var(--surface);stroke:currentColor;stroke-opacity:.4;stroke-width:1.5}
    .gej-svg .lk{fill:none;stroke:currentColor;stroke-opacity:.5;stroke-width:1.5}
    .gej-svg .loop{fill:none;stroke:currentColor;stroke-opacity:.5;stroke-width:1.5;stroke-dasharray:5 4}
  </style>
  <defs>
    <marker id="gej-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="currentColor" fill-opacity=".7"/>
    </marker>
  </defs>
  <!-- stage captions -->
  <text class="h" x="74"  y="20" text-anchor="middle">1 · Seed</text>
  <text class="h" x="250" y="20" text-anchor="middle">2 · Defect family</text>
  <text class="h" x="432" y="20" text-anchor="middle">3 · Synthesise</text>
  <text class="h" x="612" y="20" text-anchor="middle">4 · Validity gate</text>
  <text class="h" x="788" y="20" text-anchor="middle">5 · Classify</text>
  <!-- config manifest -->
  <rect class="box" x="8" y="150" width="132" height="58" rx="9"/>
  <text class="t" x="74" y="176" text-anchor="middle">Config manifest</text>
  <text class="s" x="74" y="192" text-anchor="middle">seed · CRS · decimals</text>
  <!-- defect families -->
  <rect class="box" x="176" y="70" width="148" height="48" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="250" y="91" text-anchor="middle">Structural</text>
  <text class="s" x="250" y="106" text-anchor="middle">missing type · bbox order</text>
  <rect class="box" x="176" y="152" width="148" height="48" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="250" y="173" text-anchor="middle">Topological</text>
  <text class="s" x="250" y="188" text-anchor="middle">bowtie · unclosed ring</text>
  <rect class="box" x="176" y="234" width="148" height="48" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="250" y="255" text-anchor="middle">Numeric</text>
  <text class="s" x="250" y="270" text-anchor="middle">truncation · coord bloat</text>
  <!-- synthesiser -->
  <rect class="box" x="362" y="150" width="140" height="58" rx="9" style="stroke:var(--accent-purple);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="432" y="176" text-anchor="middle">Synthesiser</text>
  <text class="s" x="432" y="192" text-anchor="middle">one defect per fixture</text>
  <!-- validity gate -->
  <rect class="box" x="540" y="140" width="144" height="78" rx="9" style="stroke:var(--brand-strong);stroke-opacity:.9;stroke-width:2"/>
  <text class="t" x="612" y="168" text-anchor="middle">Validity gate</text>
  <text class="s" x="612" y="187" text-anchor="middle">jsonschema +</text>
  <text class="s" x="612" y="200" text-anchor="middle">shapely.is_valid</text>
  <!-- classify: kept -->
  <rect class="box" x="708" y="86" width="150" height="54" rx="9" style="stroke:var(--accent-blue);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="783" y="109" text-anchor="middle">Expected-invalid</text>
  <text class="s" x="783" y="125" text-anchor="middle">invalid · empty · null</text>
  <!-- classify: regenerate -->
  <rect class="box" x="708" y="220" width="150" height="54" rx="9"/>
  <text class="t" x="783" y="243" text-anchor="middle">Accidentally-valid</text>
  <text class="s" x="783" y="259" text-anchor="middle">reject · regenerate</text>
  <!-- fixtures dir -->
  <rect class="box" x="884" y="86" width="88" height="54" rx="9" style="stroke:var(--brand);stroke-opacity:.6;stroke-width:2"/>
  <text class="t" x="928" y="109" text-anchor="middle">fixtures/</text>
  <text class="s" x="928" y="125" text-anchor="middle">committed</text>
  <!-- config -> families -->
  <path class="lk" d="M140,179 C158,179 158,94 176,94"   marker-end="url(#gej-arrow)"/>
  <path class="lk" d="M140,179 C158,179 158,176 176,176" marker-end="url(#gej-arrow)"/>
  <path class="lk" d="M140,179 C158,179 158,258 176,258" marker-end="url(#gej-arrow)"/>
  <!-- families -> synthesiser -->
  <path class="lk" d="M324,94 C345,94 345,166 362,166"   marker-end="url(#gej-arrow)"/>
  <path class="lk" d="M324,176 L362,178"                 marker-end="url(#gej-arrow)"/>
  <path class="lk" d="M324,258 C345,258 345,192 362,192" marker-end="url(#gej-arrow)"/>
  <!-- synthesiser -> gate -->
  <path class="lk" d="M502,179 L540,179" marker-end="url(#gej-arrow)"/>
  <!-- gate -> kept -->
  <path class="lk" d="M684,162 C696,162 696,113 708,113" marker-end="url(#gej-arrow)"/>
  <text class="lbl" x="690" y="138" text-anchor="start">keep</text>
  <!-- gate -> regenerate -->
  <path class="lk" d="M684,196 C696,196 696,247 708,247" marker-end="url(#gej-arrow)"/>
  <text class="lbl" x="690" y="224" text-anchor="start">valid?</text>
  <!-- kept -> fixtures -->
  <path class="lk" d="M858,113 L884,113" marker-end="url(#gej-arrow)"/>
  <!-- regenerate loop back to synthesiser -->
  <path class="loop" d="M708,250 C620,250 600,316 470,316 C448,316 432,308 432,210" marker-end="url(#gej-arrow)"/>
  <text class="lbl" x="556" y="332" text-anchor="middle">regenerate · tighter params + new seed</text>
</svg>

## Defect families and generation parameters

The table below is the reference the generator config draws from. Each row names a defect family, the GeoJSON-level symptom, the parameter that controls it, and the predicate a downstream check uses to detect it. Threshold ranges assume geographic coordinates (EPSG:4326, degrees) unless noted.

| Defect family | GeoJSON symptom | Generation parameter | Detection predicate | Typical range |
| --- | --- | --- | --- | --- |
| Ring self-intersection | Bowtie polygon, valid JSON | `swap_vertices=(i, j)` | `shapely.is_valid` is `False` | non-adjacent `i, j` |
| Precision truncation | Vertices rounded short | `decimals` | coordinate digit count | `2` to `4` |
| Anti-meridian wrap | Longitude crosses ±180° | `force_dateline=True` | `bbox` width > `180` | `±179.9` to `±180.1` |
| Empty / null geometry | `"coordinates": []` or `null` | `empty_mode` | `geom.is_empty` / `is None` | n/a |
| Winding-order flip | Outer ring clockwise | `reverse_ring=True` | signed area sign | RFC 7946 wants CCW |
| Coordinate bloat | 15+ decimal places | `decimals=None` | byte length per coord | unbounded |

The link between precision and snapping is exact. If the XY precision budget is $\epsilon$ and the snap grid is $g$, then choosing

$$g \le 2\epsilon$$

guarantees that two coordinates judged equal under $\epsilon$ collapse to the same grid node. A coarser grid produces phantom duplicate vertices; a finer one lets floating-point drift survive into the fixture and makes the "expected-invalid" classification non-deterministic. Pick $\epsilon$ from the CRS unit first, then derive `grid_size = 10 ** -decimals` from it — never the other way round.

## Step-by-step implementation

The pipeline is schema-first: enforce JSON structure, then layer geometry construction and controlled perturbation, then classify and serialise. Every step pins its library so the output is reproducible.

### 1. Pin the structural contract (Pydantic 2.x)

Validate the RFC 7946 envelope before any geometry logic runs, so a structural defect is caught at the JSON layer rather than deep inside a spatial index.

```python
from pydantic import BaseModel, field_validator
from typing import Literal

class GeoJSONFeature(BaseModel):
    type: Literal["Feature"]
    geometry: dict | None          # None is a legal RFC 7946 null geometry
    properties: dict | None = None

    @field_validator("geometry")
    @classmethod
    def check_geometry_shape(cls, v):
        if v is None:
            return v               # null geometry is intentionally allowed
        if "type" not in v or "coordinates" not in v:
            raise ValueError("geometry needs both 'type' and 'coordinates'")
        return v
```

### 2. Seed a reproducible generator (NumPy 1.26+)

Use `numpy.random.Generator`, not the legacy global `random` module: it gives an isolated, reproducible stream with no global-state contamination between tests.

```python
import numpy as np

def base_ring(rng: np.random.Generator, n: int = 5) -> list[list[float]]:
    """A seeded, closed, valid lon/lat ring to perturb later."""
    pts = rng.uniform([-179, -85], [179, 85], size=(n, 2))
    ring = [[round(lon, 6), round(lat, 6)] for lon, lat in pts]
    ring.append(ring[0])           # close the ring per RFC 7946
    return ring

# rng = np.random.default_rng(42)  ->  identical fixtures on every runner
```

### 3. Inject one defect per fixture

Keep each fixture to a single, named defect so a failing test points at exactly one root cause. Each branch below corresponds to a row in the parameter table.

```python
import copy

def make_bowtie(ring: list[list[float]]) -> list[list[float]]:
    r = copy.deepcopy(ring)
    r[1], r[3] = r[3], r[1]        # swap non-adjacent vertices -> self-intersection
    return r

def truncate(ring, decimals: int = 2):
    return [[round(x, decimals), round(y, decimals)] for x, y in ring]

def force_dateline(ring):
    return [[(lon % 360) - 180 + 180.05, lat] for lon, lat in ring]  # cross ±180°

DEFECTS = {
    "self_intersecting": lambda r: {"type": "Polygon", "coordinates": [make_bowtie(r)]},
    "precision_drift":   lambda r: {"type": "Polygon", "coordinates": [truncate(r)]},
    "anti_meridian":     lambda r: {"type": "Polygon", "coordinates": [force_dateline(r)]},
    "empty_geometry":    lambda r: {"type": "Polygon", "coordinates": []},
    "null_geometry":     lambda r: None,
}
```

### 4. Classify with Shapely 2.x before writing

Run each candidate through `shapely.is_valid` so the generator can *confirm* a fixture is invalid for the reason intended. An accidentally-valid output is regenerated, never kept. The [Shapely library](https://shapely.readthedocs.io/en/stable/manual.html) supplies both the validity test and `make_valid` for the repair fixtures.

```python
import shapely
from shapely.geometry import shape

def classify(geo_dict: dict | None) -> str:
    if geo_dict is None:
        return "null"
    geom = shape(geo_dict)
    if geom.is_empty:
        return "empty"
    return "valid" if geom.is_valid else "invalid"

# Expected-invalid fixtures must classify as "invalid", "empty", or "null".
```

### 5. Serialise into a versioned fixtures directory

Tag each file with its `failure_mode` and `expected_behavior`, then commit it next to the parser it exercises. The tag is what makes a future regression self-explaining.

```python
import json
from pathlib import Path

def write_fixture(name: str, geometry, out: Path) -> Path:
    feature = {
        "type": "Feature",
        "geometry": geometry,
        "properties": {"failure_mode": name, "expected_behavior": "reject_or_repair"},
    }
    path = out / f"{name}.geojson"
    path.write_text(json.dumps(feature, separators=(",", ":"), sort_keys=True))
    return path
```

## Verification pattern

Wire the fixtures into a parameterised test so the suite proves both halves of the contract: the structural envelope is well-formed, and the geometry is invalid for the documented reason. A non-zero exit blocks the merge.

```python
import json, pytest
from pathlib import Path
from shapely.geometry import shape

CASES = ["self_intersecting", "precision_drift", "anti_meridian", "empty_geometry"]

@pytest.fixture(params=CASES)
def edge_case(request):
    path = Path("tests/fixtures/geojson") / f"{request.param}.geojson"
    return json.loads(path.read_text())

def test_fixture_is_expected_invalid(edge_case):
    geom = shape(edge_case["geometry"])
    # JSON envelope is well-formed, but the geometry must NOT be silently valid.
    assert not (geom.is_valid and not geom.is_empty)
```

For ad-hoc triage the same check is one line of CLI: `python -c "import json,sys; from shapely.geometry import shape; g=shape(json.load(open(sys.argv[1]))['geometry']); print('valid' if g.is_valid and not g.is_empty else 'invalid')" tests/fixtures/geojson/self_intersecting.geojson`.

## Failure modes and edge cases

1. **Accidentally-valid bowties.** Swapping vertices on a near-degenerate ring can yield a still-valid polygon, so `make_bowtie` silently produces a happy-path fixture. Always assert the classification (step 4) and regenerate with a fresh seed offset until `is_valid` is `False`.
2. **Anti-meridian features that pass `is_valid`.** A polygon crossing ±180° in EPSG:4326 is geometrically valid yet renders as a planet-wide smear after any planar overlay. `is_valid` will not flag it; add a `bbox`-width guard (span > 180°) or split on the dateline, exactly as cross-format checks do when [comparing GeoJSON vs Shapefile outputs](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/).
3. **Empty vs null are different defects.** `{"type": "Polygon", "coordinates": []}` parses to a `POLYGON EMPTY` whose `is_valid` is vacuously `True`, while a `null` geometry is a legal RFC 7946 feature with no geometry at all. Test both branches separately; collapsing them hides a real parser divergence.
4. **Precision truncation that flips winding order.** Rounding to two decimals can move a vertex enough to reverse the signed area, turning a counter-clockwise outer ring clockwise — a defect the round-trip surfaces when [testing coordinate precision loss during conversion](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/testing-coordinate-precision-loss-during-conversion/). Assert winding explicitly rather than trusting the truncation to preserve it.
5. **GEOS version skew.** `is_valid` can disagree between GEOS 3.10 and 3.11 on borderline boundary-touching rings, so an unpinned runner turns a deterministic fixture into a flaky test. Pin the GEOS/Shapely build in the CI container — the same discipline that keeps [automated CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/) reproducible.

By pinning the structural contract, seeding the randomness, injecting one named defect per fixture, and classifying every output before it is written, synthetic GeoJSON edge cases become version-controlled artifacts that prove a parser's failure path instead of hoping a real feed never exercises it — exactly the reproducibility contract that the broader practice of [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) is built on.

## Related

- [Edge Case Spatial Data Creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/) — the full taxonomy of degenerate, invalid, and boundary-condition geometries beyond GeoJSON.
- [Validating polygon topology with GeoPandas](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/validating-polygon-topology-with-geopandas/) — the validator side that these fixtures are written to stress.
- [Comparing GeoJSON vs Shapefile outputs in tests](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/) — confirming an edge-case feature survives (or correctly fails) serialisation across formats.
- [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) — the parent reference for deterministic, schema-constrained vector fixtures.
