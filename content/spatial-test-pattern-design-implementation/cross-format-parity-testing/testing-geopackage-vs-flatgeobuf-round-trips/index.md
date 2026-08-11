---
title: "Testing GeoPackage vs FlatGeobuf Round Trips"
description: "GeoPackage and FlatGeobuf disagree about types, nulls, and layer identity — a round-trip test that pins down exactly which differences your pipeline may tolerate and which must fail."
slug: testing-geopackage-vs-flatgeobuf-round-trips
type: article
breadcrumb: "GeoPackage vs FlatGeobuf Round Trips"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---

# Testing GeoPackage vs FlatGeobuf Round Trips

GeoPackage is a SQLite database with a spatial contract; FlatGeobuf is a flat, streamable buffer with a fixed schema and an optional packed R-tree. They store nearly the same information and they disagree in ways that a naive comparison either misses entirely or reports as failure when it is not. This guide sits within [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) and covers writing a round-trip test that distinguishes the two.

The premise worth stating plainly: a round trip is not expected to be lossless. It is expected to be lossless *in the properties your pipeline depends on*, and the job of the test is to write those properties down.

## Root cause: two different data models, one comparison

A round trip means writing a `GeoDataFrame` to one format, reading it back, and comparing. The comparison fails for three quite different reasons, and treating them alike is what makes these tests either flaky or useless.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 258" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three categories of round-trip difference and how each should be handled. Representation differences, such as integer width promotion or a datetime losing sub-second precision, are expected and should be normalised before comparison. Semantic differences, such as an empty geometry becoming null or a distinction between null and empty string collapsing, change meaning and must fail the test. Capability differences, such as one format supporting multiple layers or a specific geometry type the other does not, are structural facts that should be asserted explicitly rather than discovered by a failing comparison.">
  <rect class="svg-bg" x="0" y="0" width="800" height="258" fill="var(--bg)"/>
  <title>Three categories of round-trip difference</title>
  <desc>Round-trip differences are grouped into three categories, each with a different correct response. Representation differences, such as an integer column being promoted to a wider width or a datetime losing sub-second precision, are expected consequences of the format's storage model and should be normalised away before the comparison runs. Semantic differences, such as an empty geometry being read back as null, or the distinction between a null and an empty string collapsing, change what the data means and must cause the test to fail. Capability differences, such as one format supporting multiple layers in a single file or accepting a geometry type the other rejects, are structural facts about the formats that should be asserted deliberately rather than discovered through a confusing comparison failure.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="24" width="248" height="212" rx="10" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="132" y="50" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">representation</text>
    <text x="26" y="82" font-size="10" fill="currentColor">int32 read back as int64</text>
    <text x="26" y="104" font-size="10" fill="currentColor">datetime loses sub-second parts</text>
    <text x="26" y="126" font-size="10" fill="currentColor">column order differs</text>
    <text x="26" y="148" font-size="10" fill="currentColor">CRS is the same, WKT text differs</text>
    <line x1="26" y1="168" x2="238" y2="168" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="26" y="192" font-size="10.5" font-weight="bold" fill="currentColor">normalise before comparing</text>
    <text x="26" y="214" font-size="9.5" font-style="italic" fill="currentColor">expected; failing on these is noise</text>
    <rect x="276" y="24" width="248" height="212" rx="10" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="400" y="50" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">semantic</text>
    <text x="294" y="82" font-size="10" fill="currentColor">empty geometry becomes null</text>
    <text x="294" y="104" font-size="10" fill="currentColor">null and empty string collapse</text>
    <text x="294" y="126" font-size="10" fill="currentColor">coordinate precision truncated</text>
    <text x="294" y="148" font-size="10" fill="currentColor">Z or M dimension dropped</text>
    <line x1="294" y1="168" x2="506" y2="168" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="294" y="192" font-size="10.5" font-weight="bold" fill="currentColor">must fail the test</text>
    <text x="294" y="214" font-size="9.5" font-style="italic" fill="currentColor">the data now means something else</text>
    <rect x="544" y="24" width="248" height="212" rx="10" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="668" y="50" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">capability</text>
    <text x="562" y="82" font-size="10" fill="currentColor">multi-layer files</text>
    <text x="562" y="104" font-size="10" fill="currentColor">mixed geometry types per layer</text>
    <text x="562" y="126" font-size="10" fill="currentColor">spatial index storage</text>
    <text x="562" y="148" font-size="10" fill="currentColor">appending to an existing file</text>
    <line x1="562" y1="168" x2="774" y2="168" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="562" y="192" font-size="10.5" font-weight="bold" fill="currentColor">assert explicitly</text>
    <text x="562" y="214" font-size="9.5" font-style="italic" fill="currentColor">a fact, not a defect</text>
  </g>
</svg>

Most failing round-trip suites fail on the left column and get deleted. A suite that normalises representation, asserts capability, and fails only on semantics is one that keeps earning its runtime.

## Where the two formats actually differ

| Property | GeoPackage | FlatGeobuf | Consequence for a test |
|----------|-----------|------------|------------------------|
| Layers per file | Many | One | Multi-layer round trips need one file per layer |
| Geometry types | Mixed allowed per layer | Declared once in the header | Mixed input silently promotes or fails |
| Attribute nulls | Full SQL null support | Present, but readers vary | Assert nulls explicitly on both sides |
| Column types | SQLite affinity, loose | Fixed typed columns | Integer widths can change on the way back |
| Spatial index | R-tree in a side table | Packed Hilbert R-tree inline | Index presence is not a data property |
| Appending | Supported | Not supported | Append tests belong to GeoPackage only |
| Streaming reads | No | Yes | Only FlatGeobuf supports partial reads |

The geometry-type row is the one that produces the most surprising failures. FlatGeobuf writes the geometry type into its header, so a layer containing both `Polygon` and `MultiPolygon` is written with a single declared type and every feature is coerced to it. Read back, all your polygons are multipolygons — a representation change that is easy to mistake for a semantic one, and vice versa.

## Step-by-step implementation

### Step 1 — Build a fixture that contains the hard cases

A round-trip test over ordinary data proves very little. The fixture should carry the cases the formats disagree about:

```python
import geopandas as gpd
import numpy as np
import pandas as pd
from shapely.geometry import Point, Polygon, MultiPolygon
from shapely import wkt


def parity_fixture() -> gpd.GeoDataFrame:
    """A small layer holding every property the two formats can disagree about."""
    geoms = [
        Point(0.0, 0.0),
        Polygon([(0, 0), (1, 0), (1, 1), (0, 1)]),
        MultiPolygon([Polygon([(2, 2), (3, 2), (3, 3), (2, 3)])]),
        wkt.loads("POLYGON EMPTY"),                    # empty, not null
        None,                                          # null geometry
    ]
    return gpd.GeoDataFrame(
        {
            "id":       pd.array([1, 2, 3, 4, 5], dtype="int32"),
            "name":     ["a", "", None, "d", "e"],     # empty string vs null
            "measure":  [1.5, np.nan, 3.25, 0.0, -1.0],
            "flag":     pd.array([True, False, None, True, False], dtype="boolean"),
            "geometry": geoms,
        },
        crs="EPSG:27700",
    )
```

Row 4 and row 5 are the pair that matters most: an empty geometry and a null geometry are different facts, and a format or driver that conflates them has changed the meaning of every feature that legitimately has no extent.

### Step 2 — Normalise before comparing

Write the normalisation as an explicit function so the test reads as a list of tolerated differences:

```python
def normalise(gdf: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    """Erase the differences the pipeline does not care about."""
    out = gdf.copy()
    # Column order is a storage detail; put attributes in a stable order.
    out = out[sorted(out.columns.drop("geometry")) + ["geometry"]]
    # Integer width is a storage detail, not a data property.
    for col in out.select_dtypes(include=["int32", "int64", "Int32", "Int64"]):
        out[col] = out[col].astype("Int64")
    # Row order is not guaranteed by either format.
    out = out.sort_values("id").reset_index(drop=True)
    return out
```

Everything this function touches is a difference you have decided to accept. Everything it does not touch is a difference that will fail the test. That inversion — enumerate what is tolerated rather than what is required — is what keeps the suite honest as the formats' drivers change.

### Step 3 — Round-trip through both formats and compare all three

```python
import pytest
from geopandas.testing import assert_geodataframe_equal


@pytest.fixture
def written(tmp_path):
    gdf = parity_fixture()
    gpkg = tmp_path / "layer.gpkg"
    fgb = tmp_path / "layer.fgb"
    gdf.to_file(gpkg, layer="parcels", driver="GPKG")
    gdf.to_file(fgb, driver="FlatGeobuf")
    return gdf, gpd.read_file(gpkg, layer="parcels"), gpd.read_file(fgb)


def test_geopackage_round_trip_preserves_semantics(written):
    original, from_gpkg, _ = written
    assert_geodataframe_equal(
        normalise(original), normalise(from_gpkg),
        check_dtype=False, check_crs=True,
    )


def test_flatgeobuf_round_trip_preserves_semantics(written):
    original, _, from_fgb = written
    assert_geodataframe_equal(
        normalise(original), normalise(from_fgb),
        check_dtype=False, check_crs=True,
    )


def test_the_two_formats_agree_with_each_other(written):
    _, from_gpkg, from_fgb = written
    assert_geodataframe_equal(
        normalise(from_gpkg), normalise(from_fgb), check_dtype=False,
    )
```

The third test is the one people skip and the one that pays. Both formats can round-trip against themselves consistently while disagreeing with each other, and if the pipeline emits one format and a consumer reads the other, that disagreement is the bug.

### Step 4 — Assert the null-versus-empty distinction directly

`assert_geodataframe_equal` will catch this, but the failure message is unreadable. A dedicated test names the problem:

```python
def test_empty_and_null_geometry_stay_distinct(written):
    original, from_gpkg, from_fgb = written
    for label, gdf in (("gpkg", from_gpkg), ("fgb", from_fgb)):
        by_id = gdf.set_index("id")
        empty = by_id.geometry.loc[4]
        null = by_id.geometry.loc[5]
        assert empty is not None and empty.is_empty, f"{label}: empty became null"
        assert null is None, f"{label}: null became {null!r}"
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 236" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why the empty-versus-null geometry distinction matters downstream. A null geometry means the attribute row exists but its location is unknown, so a spatial join should exclude it and an area sum should skip it. An empty geometry means the location is known to be nothing, so a spatial join should still exclude it but an area sum should count it as zero and a feature count should include it. Collapsing the two changes feature counts and area totals in ways no error message will explain.">
  <rect class="svg-bg" x="0" y="0" width="800" height="236" fill="var(--bg)"/>
  <title>Null geometry and empty geometry mean different things</title>
  <desc>The two states are compared by what each implies downstream. A null geometry means the attribute row exists but its location is unknown, so a spatial join should exclude the row, an area sum should skip it entirely, and a feature count for a map extent should not include it. An empty geometry means the location is known and is nothing at all, so a spatial join should still exclude the row, but an area sum should count it as exactly zero and a feature count should include it as a real feature. Collapsing the two states changes feature counts and area totals downstream in ways that no error message will ever explain.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">DOWNSTREAM OPERATION</text>
    <text x="380" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">NULL GEOMETRY</text>
    <text x="596" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">EMPTY GEOMETRY</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="56" font-size="10.5" fill="currentColor">meaning</text>
    <text x="380" y="56" font-size="10.5" fill="currentColor">location unknown</text>
    <text x="596" y="56" font-size="10.5" fill="currentColor">location known to be nothing</text>
    <text x="8" y="92" font-size="10.5" fill="currentColor">spatial join</text>
    <text x="380" y="92" font-size="10.5" fill="currentColor">excluded</text>
    <text x="596" y="92" font-size="10.5" fill="currentColor">excluded</text>
    <text x="8" y="128" font-size="10.5" fill="currentColor">area sum</text>
    <text x="380" y="128" font-size="10.5" fill="currentColor">skipped entirely</text>
    <text x="596" y="128" font-size="10.5" fill="currentColor">counted as exactly zero</text>
    <text x="8" y="164" font-size="10.5" fill="currentColor">feature count for an extent</text>
    <text x="380" y="164" font-size="10.5" fill="currentColor">not a feature</text>
    <text x="596" y="164" font-size="10.5" fill="currentColor">a real feature</text>
    <line x1="8" y1="186" x2="792" y2="186" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="196" width="784" height="34" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="219" font-size="10.5" fill="currentColor">Collapse the two and feature counts and area totals shift &#8212; with no error anywhere to explain why.</text>
  </g>
</svg>

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 236" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three comparisons a round-trip suite should run rather than two. The original frame is compared against the GeoPackage read-back, and against the FlatGeobuf read-back, and finally the two read-backs are compared against each other. The third comparison is the one usually omitted and the one that catches a producer and a consumer disagreeing, because both formats can round-trip consistently against themselves while differing from one another.">
  <rect class="svg-bg" x="0" y="0" width="800" height="236" fill="var(--bg)"/>
  <title>Three comparisons, not two</title>
  <desc>A round-trip test is drawn as an original in-memory frame written to two formats and read back from each. Three comparisons are marked. The first compares the original against the GeoPackage read-back. The second compares the original against the FlatGeobuf read-back. The third compares the two read-backs against each other, and it is the comparison usually omitted; it is also the one that catches a producer and a consumer disagreeing, because each format can round-trip perfectly consistently against itself while still differing from the other.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="88" width="150" height="60" rx="9" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="83" y="114" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">original frame</text>
    <text x="83" y="132" text-anchor="middle" font-size="9" fill="currentColor">the parity fixture</text>
    <rect x="322" y="24" width="176" height="56" rx="9" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="410" y="48" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">read back from .gpkg</text>
    <text x="410" y="66" text-anchor="middle" font-size="9" fill="currentColor">normalised</text>
    <rect x="322" y="156" width="176" height="56" rx="9" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="410" y="180" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">read back from .fgb</text>
    <text x="410" y="198" text-anchor="middle" font-size="9" fill="currentColor">normalised</text>
    <g stroke="currentColor" stroke-width="1.4">
      <path d="M158 106 C 240 106, 240 52, 316 52" fill="none"/><polygon points="311,47 321,52 311,57" fill="currentColor" stroke="none"/>
      <path d="M158 130 C 240 130, 240 184, 316 184" fill="none"/><polygon points="311,179 321,184 311,189" fill="currentColor" stroke="none"/>
      <line x1="410" y1="80" x2="410" y2="150"/>
      <polygon points="405,85 410,75 415,85" fill="currentColor" stroke="none"/>
      <polygon points="405,145 410,155 415,145" fill="currentColor" stroke="none"/>
    </g>
    <text x="232" y="74" text-anchor="middle" font-size="9.5" fill="currentColor">1</text>
    <text x="232" y="168" text-anchor="middle" font-size="9.5" fill="currentColor">2</text>
    <text x="424" y="118" font-size="9.5" fill="currentColor">3 &#8212; usually omitted</text>
    <line x1="536" y1="24" x2="536" y2="212" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="556" y="60" font-size="10.5" fill="currentColor">1 and 2 prove each format is</text>
    <text x="556" y="82" font-size="10.5" fill="currentColor">self-consistent.</text>
    <text x="556" y="120" font-size="10.5" fill="currentColor">3 proves a producer writing one</text>
    <text x="556" y="142" font-size="10.5" fill="currentColor">and a consumer reading the other</text>
    <text x="556" y="164" font-size="10.5" fill="currentColor">will agree &#8212; which 1 and 2 do</text>
    <text x="556" y="186" font-size="10.5" fill="currentColor">not establish between them.</text>
  </g>
</svg>

## Choosing which format the pipeline should emit

The round-trip suite is often the first place a team confronts a question it has been avoiding: which format should the pipeline actually produce. The test results make the trade-off concrete rather than theoretical.

GeoPackage earns its place wherever a file must carry several related layers, wherever consumers will query it with SQL, and wherever the output is appended to over time. It is a database, so it supports indexes, views, and metadata tables, and a consumer with SQLite can answer questions without a spatial library at all. The cost is that it is not streamable — a reader must open the file and seek, which rules out serving it directly over HTTP range requests without an intermediate service.

FlatGeobuf earns its place wherever the output is a single layer consumed sequentially or served over the network. Its packed index sits inline, so a client can fetch a byte range covering one region without reading the file, which is what makes it attractive for web delivery. The cost is the single-layer, single-geometry-type constraint and the absence of append.

The decision is rarely either-or in practice: pipelines commonly write GeoPackage as the archival artefact and FlatGeobuf as the delivery artefact from the same source frame. That arrangement is exactly the one the third test above protects, because it is the arrangement in which a producer and a consumer can silently disagree.

## Failure modes and edge cases

**FlatGeobuf declares one geometry type per file.** A mixed layer is written with a promoted type and read back promoted. Decide whether promotion is acceptable, and if it is, normalise `Polygon` to `MultiPolygon` on both sides rather than letting the test discover it. If it is not acceptable, assert `geom_type.nunique() == 1` on the input before writing.

**GDAL version changes the answers.** Both drivers have had behaviour changes across releases — GeoPackage's handling of `Int64` and FlatGeobuf's null support in particular. Pin the stack in the test image, as covered in [pinning GDAL and PROJ versions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/), or the suite will change verdict without any change to your code.

**The CRS survives as a definition, not as a string.** Comparing `crs.to_wkt()` across formats fails on formatting differences that mean nothing. Compare `crs.to_epsg()` where an EPSG code exists and `crs.equals(other)` where it does not — the [CRS drift guide](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/detecting-crs-drift-across-format-conversions/) covers the trap in detail.

**Column order is not preserved by either format reliably.** Sort columns before comparison, as `normalise` does. A test that fails because a column moved teaches nobody anything.

**FlatGeobuf's spatial index is optional and affects the bytes but not the data.** Two files with identical features can have different sizes and different checksums. Never compare files byte-wise; compare the data read from them.

**Large fixtures make the failure unreadable.** Keep the parity fixture to a handful of rows chosen for their awkwardness. A twenty-thousand-row round trip that fails tells you only that something is different somewhere.

## Conclusion

Write down the differences you tolerate as a normalisation function, put the awkward cases — empty geometry, null geometry, empty string, mixed geometry types — into a five-row fixture, and run three comparisons rather than two: each format against the original, and the two formats against each other. That last comparison is where a real mismatch between a producer and a consumer shows up, and it costs one extra assertion.

## Related

- [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/) — the parent strategy this fits into
- [Comparing GeoJSON vs Shapefile Outputs in Tests](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/comparing-geojson-vs-shapefile-outputs-in-tests/) — the same method for the older format pair
- [Detecting CRS Drift Across Format Conversions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/detecting-crs-drift-across-format-conversions/) — the reference-system half of parity
- [Testing Coordinate Precision Loss During Conversion](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/testing-coordinate-precision-loss-during-conversion/) — quantifying what a round trip costs
- [Pinning GDAL/PROJ Versions in Docker Test Images](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/) — keeping the driver behaviour fixed
