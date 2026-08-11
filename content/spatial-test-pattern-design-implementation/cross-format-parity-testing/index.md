---
title: "Cross-Format Parity Testing"
description: "A deterministic validation pattern that guarantees geometric, topological, and attribute fidelity when geospatial datasets are serialized or migrated across GeoJSON, Shapefile, GeoPackage, FlatGeobuf, and PostGIS — with tolerance-aware assertions, PostGIS counterparts, and CI gating."
slug: cross-format-parity-testing
type: guide
breadcrumb: "Cross-Format Parity Testing"
datePublished: 2025-09-12
dateModified: 2026-06-25
math: true
---
# Cross-Format Parity Testing

Cross-format parity testing is the round-trip assertion pattern within [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/) that guarantees geometric, topological, and attribute fidelity when a dataset crosses a format boundary. Every time a feature collection is serialized from one interchange format to another — GeoJSON to Shapefile, GeoPackage to FlatGeobuf, PostGIS to file — driver-specific encoding rules silently rewrite coordinates, truncate field names, coerce types, and repair geometry. A parity test makes those rewrites observable: it writes a known input, reads it back, and asserts that the reconstructed dataset is equivalent to the original under an explicit tolerance model. Without this gate, format-induced loss reaches downstream consumers as corrupt spatial joins, broken routing graphs, and inaccurate regulatory reporting that no upstream schema check would ever catch.

This page defines the parity assertion family, its tolerance strategy, runnable `pytest` and PostGIS implementations, and the CI integration that turns it into a hard merge gate. It sits one level below the [core geospatial QA architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/), and it composes with the same [strict tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) you configure for every other geometric assertion.

<svg class="cfp-svg" viewBox="0 0 980 380" role="img" aria-labelledby="cfp-flow-title cfp-flow-desc" preserveAspectRatio="xMidYMid meet">
  <rect class="svg-bg" x="0" y="0" width="980" height="380" fill="var(--bg)"/>
  <title id="cfp-flow-title">Cross-format parity testing decision flow</title>
  <desc id="cfp-flow-desc">A source dataset is written to a target format and read back in a round-trip loop, normalized for CRS and coordinate precision, then split into four parity check families — geometric, attribute and schema, topological, and metadata and encoding. Their results converge on a single tolerance gate whose outcome either allows the merge or hard-blocks it on geometry or topology drift.</desc>
  <style>
    .cfp-svg text{font-family:inherit;fill:currentColor}
    .cfp-svg .t{font-size:13px;font-weight:600}
    .cfp-svg .s{font-size:10px;opacity:.62}
    .cfp-svg .box{fill:var(--surface);stroke:currentColor;stroke-opacity:.42;stroke-width:1.5}
    .cfp-svg .lk{fill:none;stroke:currentColor;stroke-opacity:.55;stroke-width:1.6}
    .cfp-svg .loop{fill:none;stroke:currentColor;stroke-opacity:.5;stroke-width:1.4;stroke-dasharray:4 4}
  </style>
  <defs>
    <marker id="cfp-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0,0 L10,5 L0,10 z" fill="currentColor" fill-opacity=".75"/>
    </marker>
  </defs>
  <!-- round-trip loop arc -->
  <path class="loop" d="M70,162 C70,126 242,126 242,160" marker-end="url(#cfp-arrow)"/>
  <text class="s" x="156" y="118" text-anchor="middle">round-trip: write → read</text>
  <!-- source -->
  <rect class="box" x="8" y="162" width="124" height="56" rx="9"/>
  <text class="t" x="70" y="186" text-anchor="middle">Source dataset</text>
  <text class="s" x="70" y="202" text-anchor="middle">GeoJSON · GPKG · PostGIS</text>
  <!-- target format -->
  <rect class="box" x="176" y="162" width="132" height="56" rx="9"/>
  <text class="t" x="242" y="186" text-anchor="middle">Target format</text>
  <text class="s" x="242" y="202" text-anchor="middle">driver serialize</text>
  <!-- normalize -->
  <rect class="box" x="350" y="162" width="130" height="56" rx="9" style="stroke:var(--accent-purple);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="415" y="186" text-anchor="middle">Normalize</text>
  <text class="s" x="415" y="202" text-anchor="middle">CRS + precision</text>
  <!-- parity families -->
  <rect class="box" x="496" y="30" width="158" height="50" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="575" y="51" text-anchor="middle">Geometric parity</text>
  <text class="s" x="575" y="67" text-anchor="middle">vertex ε · Hausdorff</text>
  <rect class="box" x="496" y="120" width="158" height="50" rx="9" style="stroke:var(--accent-blue);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="575" y="141" text-anchor="middle">Attribute / schema</text>
  <text class="s" x="575" y="157" text-anchor="middle">names · types · values</text>
  <rect class="box" x="496" y="210" width="158" height="50" rx="9" style="stroke:var(--brand-strong);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="575" y="231" text-anchor="middle">Topological parity</text>
  <text class="s" x="575" y="247" text-anchor="middle">validity · DE-9IM</text>
  <rect class="box" x="496" y="300" width="158" height="50" rx="9" style="stroke:var(--accent-amber);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="575" y="321" text-anchor="middle">Metadata / encoding</text>
  <text class="s" x="575" y="337" text-anchor="middle">EPSG · UTF-8</text>
  <!-- tolerance gate -->
  <polygon class="box" points="732,142 786,190 732,238 678,190" style="stroke:var(--accent-purple);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="732" y="187" text-anchor="middle">Tolerance</text>
  <text class="t" x="732" y="202" text-anchor="middle">gate</text>
  <!-- outcomes -->
  <rect class="box" x="822" y="114" width="150" height="50" rx="9" style="stroke:var(--brand);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="897" y="135" text-anchor="middle">Pass → merge</text>
  <text class="s" x="897" y="151" text-anchor="middle">within thresholds</text>
  <rect class="box" x="822" y="216" width="150" height="50" rx="9" style="stroke:var(--accent-amber);stroke-opacity:.85;stroke-width:2"/>
  <text class="t" x="897" y="237" text-anchor="middle">Block merge</text>
  <text class="s" x="897" y="253" text-anchor="middle">geometry / topology drift</text>
  <!-- links -->
  <path class="lk" d="M132,190 L176,190" marker-end="url(#cfp-arrow)"/>
  <text class="s" x="154" y="234" text-anchor="middle">write</text>
  <path class="lk" d="M308,190 L350,190" marker-end="url(#cfp-arrow)"/>
  <text class="s" x="329" y="234" text-anchor="middle">read back</text>
  <path class="lk" d="M480,190 C488,190 488,55 496,55" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M480,190 C488,190 488,145 496,145" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M480,190 C488,190 488,235 496,235" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M480,190 C488,190 488,325 496,325" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M654,55 C672,55 672,190 678,190" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M654,145 C672,145 672,190 678,190" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M654,235 C672,235 672,190 678,190" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M654,325 C672,325 672,190 678,190" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M786,190 C802,190 802,139 822,139" marker-end="url(#cfp-arrow)"/>
  <path class="lk" d="M786,190 C802,190 802,241 822,241" marker-end="url(#cfp-arrow)"/>
</svg>

## Parity Assertion Taxonomy

A parity test is never a single equality check. It decomposes into four assertion families, each with its own tolerance strategy and threshold range. Conflating them produces unactionable failures: a report that says "datasets differ" tells an engineer nothing, whereas a report scoped to "attribute truncation in field `population_density`" points straight at the driver limitation.

| Assertion family | What it asserts | Tolerance strategy | Typical threshold | Applicable CRS units |
| --- | --- | --- | --- | --- |
| Geometric parity | Vertex coordinates and structure survive serialization | Absolute coordinate epsilon, snap-to-grid | `1e-7`–`1e-6` deg / `0.001`–`0.01` m | Angular (deg), projected (m) |
| Attribute / schema parity | Field names, types, and values map without loss | Exact match with documented exception list | Exact, or `1e-9` relative for floats | Unit-independent |
| Topological parity | Validity and DE-9IM relationships are invariant | Predicate equality after `make_valid` | Boolean (must hold) | Unit-independent |
| Metadata / encoding parity | CRS, encoding, and layer metadata preserved | Exact normalized comparison | Exact (EPSG code, UTF-8) | Unit-independent |

The geometric tolerance is the only family that demands a numeric threshold tied to CRS units. For an angular dataset in EPSG:4326 a tolerance $\varepsilon$ of $10^{-6}$ degrees bounds positional error to roughly 0.11 m at the equator; for a projected CRS in metres you set $\varepsilon$ directly in survey units. The other families are categorical and should be asserted exactly, with a documented, version-controlled exception list for known driver behavior (Shapefile field truncation is *expected*, not a failure).

## Geometric Parity

Geometric parity verifies that the coordinate sequence and structural composition of each feature survive the round trip. The naive trap is bitwise coordinate equality: GDAL and OGR drivers round, reorder, and re-encode coordinates, so an exact comparison fails on geometries that are spatially identical. The correct predicate is tolerance-aware equality, expressed in GeoPandas through `geom_equals_exact`, which compares vertex-by-vertex within an absolute epsilon:

```python
# tolerance-aware vertex comparison (GeoPandas 0.14+, Shapely 2.x)
equal = src.geometry.geom_equals_exact(tgt.geometry, tolerance=1e-6)
```

Where vertex ordering may legitimately differ (driver-flipped ring orientation, reordered multi-parts), fall back to a set-theoretic predicate: two geometries are equivalent when their symmetric difference has negligible area. The relative area delta

$$\delta_A = \frac{\lvert A_{\text{src}} - A_{\text{tgt}} \rvert}{\max(A_{\text{src}},\, A_{\text{tgt}})}$$

should fall below a configured bound (commonly $10^{-9}$). For positional worst-case error rather than averaged area, the directed Hausdorff distance

$$d_H(X, Y) = \max_{x \in X} \min_{y \in Y} \lVert x - y \rVert$$

bounds the largest single-vertex drift introduced by the format conversion and is the most defensible metric for survey-grade gating.

## Attribute and Schema Parity

Attribute serialization is where formats diverge most aggressively. Shapefiles truncate field names to ten characters, cap string fields at 254 bytes, lack native `NULL`, and coerce mixed-type columns; GeoJSON preserves full JSON typing, nested objects, and explicit `null`. A parity test must therefore compare the *logical* schema, not the raw one, applying a documented mapping before assertion. This is the boundary where parity testing hands off to [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/), which own the declarative type-coercion and domain-constraint rules:

```python
# normalize field names to the lowest-common-denominator schema before comparing
def harmonize_columns(gdf, max_len=10):
    gdf.columns = [c[:max_len].lower() for c in gdf.columns]
    return gdf
```

Float-valued attributes need the same relative-error treatment as coordinates — assert `numpy.isclose(a, b, rtol=1e-9)` rather than `==` — while integer, categorical, and temporal columns assert exactly. The driver-specific limitations that justify each exception are documented in the [GDAL Vector Driver Documentation](https://gdal.org/drivers/vector/index.html), and parity assertions must distinguish intentional schema normalization from unintended loss.

## Topological Parity

Geometric closeness does not guarantee spatial correctness. A conversion can stay inside the coordinate tolerance yet introduce sliver polygons, dangling nodes, or broken adjacency — defects that corrupt overlays and network routing while passing a vertex comparison. Topological parity asserts that validity and the DE-9IM relationship matrix are invariant across the boundary, which is exactly the contract that [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) defines and that [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) feed with valid input:

```python
from shapely.validation import make_valid
# validity must be preserved, not silently repaired by the driver
assert make_valid(src_geom).equals(make_valid(tgt_geom))
assert src_geom.relate(neighbor) == tgt_geom.relate(neighbor_tgt)  # DE-9IM invariant
```

Running validity *before* parity assertions keeps the signal clean: malformed rings caught at ingestion never produce false-positive parity failures from a driver's automatic geometry repair.

## Metadata and Encoding Parity

The fourth family covers the metadata that travels alongside geometry: the CRS declaration, character encoding, and layer-level attributes. GeoJSON mandates EPSG:4326 and UTF-8 per RFC 7946; Shapefiles externalize the CRS into a `.prj` sidecar and historically fall back to system encodings such as CP1252, corrupting non-ASCII attribute strings on round trip. Parity here is an exact comparison of normalized values — the EPSG authority code, not the WKT string (which drivers rewrite verbatim while preserving meaning), and an explicit `encoding="utf-8"` on every read and write. Coordinate encoding and rounding behavior should be reconciled against the [OGC Simple Feature Access Standard](https://www.ogc.org/standards/sfa), which governs how coordinate sequences are serialized across conforming drivers.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why a parity test must read the artefact back rather than compare two in-memory frames. In the incorrect arrangement the source frame is compared against a second frame built in memory, so the write and read path is never exercised and driver limits are invisible. In the correct arrangement the source frame is written to the target format, the file on disk is read back into a new frame, and the comparison happens between the source and the round-tripped frame, so field truncation, dimension loss and coordinate rounding all appear in the diff.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Round-trip through the file, not around it</title>
  <desc>Two arrangements. In the first, a source frame is compared directly against another in-memory frame; the write and read path is drawn as bypassed, and a note records that driver truncation, dimension loss and coordinate rounding are all invisible because no file was ever produced. In the second, the source frame is written to the target format, producing a file on disk, which is then read back into a round-tripped frame; the comparison runs between the source frame and the round-tripped frame, and a note records that every driver-imposed change now appears in the difference.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">Comparing around the file — proves nothing about the format</text>
    <rect x="8" y="30" width="150" height="42" rx="7" stroke-width="1.4"/>
    <text x="83" y="56" text-anchor="middle" font-size="11" fill="currentColor">source frame</text>
    <rect x="330" y="30" width="150" height="42" rx="7" stroke-width="1.4"/>
    <text x="405" y="56" text-anchor="middle" font-size="11" fill="currentColor">another frame</text>
    <rect x="524" y="30" width="268" height="42" rx="7" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="540" y="48" font-size="10" fill="currentColor">truncation, dimension loss and rounding</text>
    <text x="540" y="64" font-size="10" font-weight="bold" fill="currentColor">all invisible — no file was written</text>
    <line x1="158" y1="51" x2="324" y2="51" stroke-width="1.5" stroke-dasharray="5 4"/>
    <polygon points="319,46 329,51 319,56" fill="currentColor" stroke="none"/>
    <text x="241" y="42" text-anchor="middle" font-size="9.5" fill="currentColor">compared directly</text>
    <text x="8" y="118" font-size="11.5" font-weight="bold" fill="currentColor">Round-tripping through the file — the driver is under test</text>
    <rect x="8" y="130" width="150" height="42" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="83" y="156" text-anchor="middle" font-size="11" fill="currentColor">source frame</text>
    <rect x="196" y="130" width="150" height="42" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="271" y="150" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">write to format</text>
    <text x="271" y="165" text-anchor="middle" font-size="9" fill="currentColor">driver applies its rules</text>
    <rect x="384" y="130" width="150" height="42" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="459" y="150" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">file on disk</text>
    <text x="459" y="165" text-anchor="middle" font-size="9" fill="currentColor">the actual artefact</text>
    <rect x="572" y="130" width="150" height="42" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="647" y="156" text-anchor="middle" font-size="11" fill="currentColor">read back</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="158" y1="151" x2="190" y2="151"/><polygon points="185,146 195,151 185,156" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="346" y1="151" x2="378" y2="151"/><polygon points="373,146 383,151 373,156" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="534" y1="151" x2="566" y2="151"/><polygon points="561,146 571,151 561,156" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <path d="M647 176 C 647 204, 83 204, 83 178" stroke-width="1.5" stroke-dasharray="5 4" stroke="var(--brand, currentColor)"/>
    <polygon points="78,182 88,182 83,174" fill="var(--brand, currentColor)" stroke="none"/>
    <text x="365" y="220" text-anchor="middle" font-size="10" font-weight="bold" fill="currentColor">compare here — every driver-imposed change is now in the diff</text>
    <line x1="8" y1="234" x2="792" y2="234" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="254" font-size="10.5" fill="currentColor">The file is not an implementation detail of the test; it is the thing being tested. Any parity suite that never touches the filesystem is testing GeoPandas.</text>
  </g>
</svg>

## Production-Grade Python Implementation

The canonical parity test is a `pytest` case that loads a fixture, performs a round trip through the driver under test, and runs all four assertion families with thresholds loaded from a version-controlled config rather than hard-coded inside the test. Parameterizing over target formats turns one test body into a matrix that gates every interchange path the pipeline emits.

```python
# test_cross_format_parity.py — pytest 7+, GeoPandas 0.14+, Shapely 2.x
import json
from pathlib import Path

import geopandas as gpd
import numpy as np
import pytest
from shapely.validation import make_valid

# thresholds externalized to parity_config.json, never inlined
CFG = json.loads(Path("parity_config.json").read_text())
GEOM_TOL = CFG["geometric"]["xy_tolerance"]      # e.g. 1e-6 (degrees)
AREA_RTOL = CFG["geometric"]["area_rtol"]        # e.g. 1e-9
ATTR_RTOL = CFG["attribute"]["float_rtol"]       # e.g. 1e-9


def round_trip(src: gpd.GeoDataFrame, target: Path, driver: str) -> gpd.GeoDataFrame:
    """Write to the target format and re-read — isolates serialization artifacts."""
    src.to_file(target, driver=driver, encoding="utf-8")
    return gpd.read_file(target)


@pytest.mark.parametrize(
    "driver,suffix",
    [("GeoJSON", ".geojson"), ("GPKG", ".gpkg"), ("FlatGeobuf", ".fgb")],
)
def test_format_parity(tmp_path, driver, suffix):
    src = gpd.read_file("fixtures/golden_features.gpkg")
    src["geometry"] = src.geometry.apply(make_valid)

    tgt = round_trip(src, tmp_path / f"out{suffix}", driver)
    assert tgt.crs.to_epsg() == src.crs.to_epsg(), "metadata parity: CRS drifted"

    # geometric parity — tolerance-aware vertex comparison
    equal = src.geometry.geom_equals_exact(tgt.geometry, tolerance=GEOM_TOL)
    if not equal.all():
        # fall back to area-delta for legitimate vertex reordering
        delta = (src.area - tgt.area).abs() / np.maximum(src.area, tgt.area)
        assert (delta < AREA_RTOL).all(), f"geometric parity failed: {delta.max():.2e}"

    # attribute parity — float columns within rtol, others exact
    for col in src.columns.drop("geometry"):
        s, t = src[col], tgt[col[:10].lower()]  # respect driver name truncation
        if np.issubdtype(s.dtype, np.floating):
            assert np.allclose(s, t, rtol=ATTR_RTOL, equal_nan=True)
        else:
            assert (s.values == t.values).all(), f"attribute parity failed: {col}"

    # topological parity — validity preserved, not silently repaired
    assert tgt.geometry.is_valid.all(), "topological parity: driver introduced invalidity"
```

The test isolates serialization artifacts from upstream ETL defects because it begins from a golden fixture, not pipeline output. Source artifacts are opened read-only, intermediate writes are staged in `tmp_path` (or a virtual file system such as `/vsizip/` for archive round trips), and the driver runs inside a container with pinned `libgeos`/`PROJ` binaries so the same vertices serialize identically across CI runners.

## PostGIS and Database-Side Counterparts

When the format boundary is a database rather than a file — loading a Shapefile into PostGIS with `shp2pgsql`, or exporting a table with `ogr2ogr` — the parity assertion moves server-side. PostGIS exposes the same predicates as native functions, which lets you gate large tables without pulling every geometry into Python:

```sql
-- geometric parity within tolerance, expressed as a count of drifted rows
SELECT count(*) AS drifted
FROM   source_features s
JOIN   roundtrip_features r USING (feature_id)
WHERE  NOT ST_DWithin(s.geom, r.geom, 1e-6)         -- positional tolerance
   OR  NOT ST_Equals(ST_SnapToGrid(s.geom, 1e-6),
                     ST_SnapToGrid(r.geom, 1e-6));   -- structural equality

-- topological parity: validity must survive the load
SELECT feature_id, ST_IsValidReason(geom)
FROM   roundtrip_features
WHERE  NOT ST_IsValid(geom);
```

Driving these from `psycopg2` lets the parity stage assert across millions of rows inside the database engine and return only the failing `feature_id` set as a diff manifest. For tables that exceed a single worker's memory or transaction budget, this server-side comparison composes with [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/), which chunks the join across bounded-concurrency workers while propagating the same tolerance values.

## Pipeline Integration and CI Gating

Parity testing earns its value only as an automated stage, not an ad-hoc audit. Slot it into the merge pipeline so it triggers on the events that actually change serialization behavior: schema changes, driver or GDAL/PROJ version bumps, and CRS migrations. Three integration rules keep it deterministic:

- **Container pinning.** Run the parity stage in an image with fixed `libgeos`, `PROJ`, and GDAL versions. An unpinned runner upgrades GDAL underneath you and turns a passing gate into an unexplained coordinate-drift failure.
- **Config-driven thresholds.** Tolerances live in `parity_config.json` under version control, so QA can tighten a survey-grade gate without editing test logic — and every threshold change is reviewable in the diff.
- **Structured diff manifests.** On failure, emit a machine-readable report keyed by `feature_id` and assertion family, listing the exact coordinate drift, truncated attribute, or invalidity reason. Cache artifacts by immutable content hash so identical inputs skip re-validation.

```yaml
# parity gate in CI — fail-fast, hard block on geometry/topology divergence
parity:
  image: ghcr.io/org/gis-runner:gdal-3.9-proj-9.4   # pinned toolchain
  script:
    - pytest test_cross_format_parity.py --junitxml=parity.xml
  artifacts:
    when: on_failure
    paths: [parity_diff.json]
```

Geometry and topology divergence are hard gates that block the merge; metadata-only differences (a rewritten but equivalent CRS WKT string) can be downgraded to warnings. This mirrors the fail-fast posture the rest of the pattern set uses and produces the audit trail downstream consumers rely on.

## Driver Capability Is the Real Contract

Parity failures are rarely bugs. They are a format doing exactly what it was specified to do, meeting data it was never designed to carry. Framing them that way changes the fix: the question is not "why did the driver corrupt this" but "which capability did this format never have, and why did our pipeline assume it".

The capabilities that differ across the common vector formats are few enough to enumerate, and knowing the matrix removes most parity surprises before the first test is written.

| Capability | Shapefile | GeoJSON | GeoPackage | FlatGeobuf | Parquet |
|------------|-----------|---------|------------|------------|---------|
| Field-name length | 10 characters | unlimited | unlimited | unlimited | unlimited |
| Mixed geometry types in one layer | no | yes | yes | one type per file | yes |
| Z and M dimensions | Z and M, patchily | Z only, by convention | Z and M | Z and M | Z and M |
| Native CRS storage | `.prj` sidecar, WKT1 | assumed CRS84 | full definition in a table | full definition | in metadata |
| Null distinguished from zero | no | yes | yes | yes | yes |
| Datetime type | date only, no time | string convention | full datetime | full datetime | full datetime |
| Practical size ceiling | 2 GB per file | none, but memory-bound | none | none | none |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A funnel showing which properties survive a write to each format. A rich source frame carrying long field names, mixed geometry types, Z and M dimensions, nulls and full datetimes passes into three format gates. Writing to Shapefile drops the field names to ten characters, refuses mixed types, loses the null distinction and truncates datetimes to dates. Writing to GeoJSON keeps names and nulls but assumes CRS84 and carries M values only by convention. Writing to GeoPackage preserves all listed properties. The diagram concludes that a parity test should assert the properties the chosen format actually promises, not identity with the source.">
  <rect class="svg-bg" x="0" y="0" width="820" height="274" fill="var(--bg)"/>
  <title>What each format keeps from the same source frame</title>
  <desc>A source frame on the left carries five properties: field names longer than ten characters, mixed geometry types in one layer, Z and M dimensions, a null that is distinct from zero, and a full datetime. Three write paths lead right. The Shapefile path shows four of the five properties struck through, retaining only the Z and M dimensions and that only partially. The GeoJSON path retains names, nulls and datetimes as strings but marks the coordinate reference system as assumed and M values as convention only. The GeoPackage path retains all five. A closing note states that the parity assertion should be written against what the target format promises rather than against identity with the source.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="60" width="176" height="128" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="96" y="84" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Source frame</text>
    <text x="24" y="106" font-size="9.5" fill="currentColor">long field names</text>
    <text x="24" y="124" font-size="9.5" fill="currentColor">mixed geometry types</text>
    <text x="24" y="142" font-size="9.5" fill="currentColor">Z and M dimensions</text>
    <text x="24" y="160" font-size="9.5" fill="currentColor">null &#8800; zero</text>
    <text x="24" y="178" font-size="9.5" fill="currentColor">full datetime</text>
    <rect x="300" y="20" width="230" height="72" rx="8" stroke-width="1.4" stroke="var(--accent-purple, currentColor)"/>
    <text x="415" y="42" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">&#8594; Shapefile</text>
    <text x="316" y="62" font-size="9.5" fill="currentColor">names cut to 10 &#183; one type only</text>
    <text x="316" y="80" font-size="9.5" fill="currentColor">null becomes 0 &#183; time dropped</text>
    <rect x="300" y="102" width="230" height="72" rx="8" stroke-width="1.4" stroke="var(--accent-blue, currentColor)"/>
    <text x="415" y="124" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">&#8594; GeoJSON</text>
    <text x="316" y="144" font-size="9.5" fill="currentColor">names and nulls kept</text>
    <text x="316" y="162" font-size="9.5" fill="currentColor">CRS assumed &#183; M by convention</text>
    <rect x="300" y="184" width="230" height="72" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="415" y="206" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">&#8594; GeoPackage</text>
    <text x="316" y="226" font-size="9.5" fill="currentColor">all five properties survive</text>
    <text x="316" y="244" font-size="9.5" fill="currentColor">CRS stored in full</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M192 106 C 246 106, 246 56, 294 56" fill="none"/><polygon points="289,51 299,56 289,61" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="192" y1="124" x2="294" y2="132"/><polygon points="289,127 299,132 289,137" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M192 160 C 246 160, 246 220, 294 220" fill="none"/><polygon points="289,215 299,220 289,225" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <rect x="558" y="102" width="254" height="72" rx="8" stroke-width="1.5"/>
    <text x="685" y="126" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Assert against the promise</text>
    <text x="574" y="146" font-size="9.5" fill="currentColor">not against identity with the source</text>
    <text x="574" y="164" font-size="9.5" fill="currentColor">a Shapefile that keeps 10 chars is correct</text>
    <line x1="536" y1="138" x2="552" y2="138" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <polygon points="547,133 557,138 547,143" fill="var(--brand, currentColor)" stroke="none"/>
  </g>
</svg>

This reframing has a direct effect on how the assertions are written. A parity test that demands byte-level equivalence between a GeoPackage and a Shapefile will always fail, and the failure carries no information. A parity test that asserts *the properties the target format promises* — that names were truncated deterministically and remain unique, that the geometry survived within tolerance, that the CRS is recoverable — fails only when something genuinely went wrong. The first version gets deleted within a month; the second stays useful for years.

Reading the matrix from the other direction is equally useful: it predicts which pipelines will generate parity work. A flow that ends in GeoPackage from a GeoPackage source has almost nothing to check beyond geometry, while one that fans a rich internal model out to Shapefile for a legacy consumer needs a deliberate assertion for every row of the table. Knowing that before the pipeline is built lets the parity effort be scoped honestly rather than discovered as a series of surprises after the first delivery.

A useful consequence of the matrix is that it tells you where a parity test is *not* needed. Two formats that share every capability relevant to your data — GeoPackage and FlatGeobuf, for most vector work — cannot diverge on the properties in the table, so a parity suite between them earns little beyond a geometry round-trip. Concentrate the effort on the pairs that differ, which in practice means any pair involving Shapefile or GeoJSON, and on the direction that loses capability rather than the one that gains it.

The corollary is that format choice is a testing decision as much as a storage one. If the pipeline needs nulls distinguished from zeros and datetimes with a time component, choosing Shapefile means writing assertions that permit data loss, which is a strange thing to have in a quality suite. It is usually cheaper to change the format than to encode its limitations into every downstream test.

## Common Failure Modes and Gotchas

1. **Bitwise coordinate comparison.** Asserting `==` on coordinates fails on spatially identical geometries the moment a driver rounds to 15 decimals. Always compare within an explicit $\varepsilon$ tied to CRS units.
2. **Tolerance in the wrong units.** A `1e-6` threshold means 0.11 m in EPSG:4326 but 1 micrometre in a metre-based projected CRS. Reproject to a known CRS before applying a numeric tolerance, or maintain per-CRS thresholds.
3. **Treating Shapefile truncation as a failure.** Ten-character field names and 254-byte strings are documented driver behavior. Encode them in an exception list; flag only *undocumented* loss.
4. **Anti-meridian splitting.** GeoJSON exporters split geometries crossing ±180° longitude into multi-parts per RFC 7946, changing the part count without changing the shape. Test with an anti-meridian fixture and assert on dissolved area, not part count.
5. **Encoding fallback corruption.** Omitting `encoding="utf-8"` lets a Shapefile round trip through CP1252 and mangle non-ASCII attributes. Force UTF-8 on every read and write and assert string equality on a fixture containing diacritics.
6. **Silent geometry repair.** A driver may auto-`make_valid` an invalid input, so the round trip "passes" while the geometry has been altered. Validate the source first and assert that validity status is *preserved*, not improved.
7. **Empty and null geometry handling.** Shapefiles drop null geometries; GeoJSON keeps them as `null`. A row-count mismatch after round trip is the tell — assert feature counts before per-feature comparison.

## Conclusion

Cross-format parity testing converts the silent, driver-dependent rewrites of serialization into deterministic, tolerance-gated assertions across four families — geometric, attribute, topological, and metadata. Implemented as a pinned, config-driven CI stage with structured diff manifests, it stops format-induced loss at the merge boundary instead of in production maps. For the full set of patterns this gate composes with, return to [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/).

## Related

- [Testing GeoPackage vs FlatGeobuf Round Trips](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/testing-geopackage-vs-flatgeobuf-round-trips/)
- [Comparing GeoJSON vs Shapefile outputs in tests](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/) — driver-specific divergence and the normalization layer in depth
- [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) — validity gates that feed parity tests clean input
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/) — declarative schema and type-coercion rules
- [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/) — DE-9IM invariants across the boundary
- [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) — scaling parity assertions across worker pools
