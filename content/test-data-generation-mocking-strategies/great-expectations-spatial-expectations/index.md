---
title: "Great Expectations Spatial Expectations"
description: "Apply Great Expectations to geospatial data — declarative suites for CRS, schema and geometry contracts, custom column-map expectations for validity and topology, checkpoints as CI gates and published data docs."
slug: great-expectations-spatial-expectations
type: guide
breadcrumb: "Great Expectations Spatial Expectations"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Great Expectations Spatial Expectations

Great Expectations gives spatial teams a declarative way to express a data contract — a suite of expectations over columns that validates, documents and reports in one artifact. This body of work sits within [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) and covers how to bend a tabular validation framework to geospatial data: expressing CRS, schema and domain rules as built-in expectations, writing custom expectations for the genuinely spatial checks (validity, topology, coordinate bounds) that no built-in covers, and wiring a checkpoint into CI so the suite becomes a gate. The reason this needs its own treatment is that Great Expectations has no native concept of a geometry column; making it validate spatial data well is a matter of knowing which rules map onto built-ins and which require the custom-expectation path detailed in [writing custom geometry expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/).

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 780 240" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How a spatial Great Expectations suite is built. A GeoDataFrame is the input. Its non-geometry columns map to built-in expectations for schema, domain and CRS. Its geometry column requires custom expectations for validity, bounds and topology. Both feed one expectation suite, which a checkpoint runs to produce a pass or fail result and published data docs.">
  <title>Composing a spatial expectation suite from built-in and custom expectations</title>
  <desc>A GeoDataFrame input splits into two paths. Non-geometry columns map to built-in expectations for schema, domain and CRS. The geometry column maps to custom expectations for validity, bounds and topology. Both paths feed a single expectation suite; a checkpoint runs it, producing a pass/fail result and data docs.</desc>
  <g font-family="sans-serif">
    <rect x="20" y="96" width="120" height="48" rx="8" stroke-width="1.5"/>
    <text x="80" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">GeoDataFrame</text>
    <text x="80" y="132" text-anchor="middle" font-size="9.5" fill="currentColor">the batch</text>
    <rect x="200" y="40" width="200" height="52" rx="8" stroke-width="1.4"/>
    <text x="300" y="62" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Built-in expectations</text>
    <text x="300" y="79" text-anchor="middle" font-size="9.5" fill="currentColor">schema · domain · CRS</text>
    <rect x="200" y="148" width="200" height="52" rx="8" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="300" y="170" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Custom expectations</text>
    <text x="300" y="187" text-anchor="middle" font-size="9.5" fill="currentColor">validity · bounds · topology</text>
    <rect x="456" y="94" width="150" height="52" rx="8" stroke-width="1.5"/>
    <text x="531" y="116" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Expectation suite</text>
    <text x="531" y="132" text-anchor="middle" font-size="9.5" fill="currentColor">one contract</text>
    <rect x="654" y="94" width="112" height="52" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="710" y="114" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Checkpoint</text>
    <text x="710" y="131" text-anchor="middle" font-size="9.5" fill="currentColor">gate + data docs</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="140" y1="112" x2="198" y2="70"/><polygon points="193,66 200,66 197,74" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="140" y1="128" x2="198" y2="170"/><polygon points="193,166 200,174 192,173" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="400" y1="66" x2="454" y2="108"/><polygon points="449,104 456,112 448,111" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="400" y1="174" x2="454" y2="132"/><polygon points="449,128 456,127 453,135" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="606" y1="120" x2="652" y2="120"/><polygon points="647,115 657,120 647,125" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
  </g>
</svg>

The split in that diagram is the whole design: everything non-geometric is a built-in expectation, and everything genuinely spatial is a custom one. The sections below cover both halves, plus the checkpoint that turns the suite into a gate. Whether to reach for Great Expectations at all — versus plain pytest — is the subject of the [pytest-geo vs Great Expectations](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/pytest-geo-vs-great-expectations-for-spatial-validation/) comparison.

## Expectation Coverage Reference

| Rule | Expectation | Built-in or custom |
|------|-------------|--------------------|
| Required field present | `expect_column_to_exist` | Built-in |
| Value domain | `expect_column_values_to_be_in_set` | Built-in |
| Numeric range | `expect_column_values_to_be_between` | Built-in |
| Non-null geometry | `expect_column_values_to_not_be_null` | Built-in (on WKT column) |
| Declared CRS matches | custom `expect_crs_to_be` | Custom |
| Geometry validity | custom `expect_geometry_to_be_valid` | Custom |
| Within bounds | custom `expect_geometry_within_bbox` | Custom |
| No self-overlap | custom, batch-level | Custom |

## Built-In Expectations on the Attribute Columns

The attribute layer of a spatial contract — required fields, dtypes, value domains, numeric ranges — maps directly onto built-in expectations, because those columns are ordinary tabular data. Represent geometry as a WKT or WKB column and even a non-null geometry check becomes a built-in. This is the same attribute-contract discipline as [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/), expressed declaratively.

```python
import great_expectations as gx

ctx = gx.get_context()
batch = ctx.data_sources.pandas_default.read_dataframe(df)   # df has a wkt column
batch.expect_column_to_exist("parcel_id")
batch.expect_column_values_to_not_be_null("wkt")
batch.expect_column_values_to_be_in_set("land_use", ["residential", "commercial"])
batch.expect_column_values_to_be_between("elevation_m", -430, 8849)
```

## Custom Expectations for the Geometry Column

The genuinely spatial rules — is the geometry valid, does it fall inside an expected bounding box, is its CRS the declared one — have no built-in, so they require a custom column-map expectation that parses the WKT and applies a Shapely predicate per row. The full mechanics of subclassing and registering one are in [writing custom geometry expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/); the shape is a per-value function returning a boolean.

```python
from shapely import from_wkt, is_valid

def _is_valid_wkt(value: str) -> bool:
    try:
        return bool(is_valid(from_wkt(value)))
    except Exception:
        return False       # unparseable WKT fails the expectation, never raises
```

## Checkpoints as CI Gates

A suite becomes a gate when a checkpoint runs it and returns a `success` flag you convert to an exit code — the integration model from [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/). The same run publishes data docs, so a failure is both a red gate and a browsable report a data owner can read.

```python
import sys, great_expectations as gx

result = gx.get_context().run_checkpoint(checkpoint_name="parcels_spatial")
sys.exit(0 if result.success else 1)      # non-zero blocks the merge
```

## Pipeline Integration

Pin the Great Expectations version alongside the spatial stack — its API shifted across 0.15→0.18+, so an unpinned upgrade can break suite syntax exactly like an unpinned GEOS breaks a predicate, the concern the [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) work formalizes. Run the checkpoint in the same job that runs the rest of the spatial gate, and treat the generated data docs as an artifact so failures are reviewable without re-running.

## Common Failure Modes and Gotchas

1. **Expecting a geometry built-in to exist.** There is no `expect_column_values_to_be_valid_geometry`; validity, bounds and topology all require custom expectations.
2. **Custom expectation that raises on bad input.** A per-value function must return `False` on unparseable WKT, not raise, or one malformed row aborts the whole suite.
3. **Unpinned framework version.** A minor Great Expectations upgrade can change the suite API; pin it so the syntax matches the runtime.
4. **CRS checked as a string.** Comparing `crs` as text (`"EPSG:3857"` vs `"epsg:3857"`) gives false failures; normalize to the authority code before asserting.
5. **Batch-level topology as a column-map.** No-overlap is a relationship across rows, not a per-value check; implement it as a batch-level expectation, not a column-map one.

## Conclusion

Making Great Expectations validate spatial data is a clean division of labour: built-in expectations for the attribute columns, custom column-map and batch-level expectations for the geometry, and a checkpoint that turns the whole suite into a CI gate with published data docs. Built this way, a spatial contract is enforced, documented and reviewable in one artifact. For the data-generation context this sits in, return to [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/).

## Related Pages

- [Writing Custom Geometry Expectations in Great Expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/)
- [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/)
- [pytest-geo vs Great Expectations for Spatial Validation](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/pytest-geo-vs-great-expectations-for-spatial-validation/)
- [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/)
- Parent: [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/)
