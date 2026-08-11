---
title: "Attribute & Metadata Checks"
description: "A schema-as-code pattern for validating the non-geometric contract of spatial features: type and domain assertions, nullability, cross-field business logic, CRS declaration consistency, and ISO 19115 metadata conformance — gated deterministically in CI."
slug: attribute-metadata-checks
type: guide
breadcrumb: "Attribute & Metadata Checks"
datePublished: 2025-09-12
dateModified: 2026-06-25
math: true
---
# Attribute & Metadata Checks

Attribute and metadata checks are the contract layer within [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/): the assertions that validate everything about a spatial feature *except* the geometry itself. Where [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) guard the coordinate tuple, this pattern guards the columns beside it — the `zoning_code`, the `survey_date`, the `epsg` declaration, the dataset-level lineage record — and the catalog metadata that makes a layer discoverable and auditable. These fields drive joins, styling, routing logic, regulatory reporting, and access control, so a silent type coercion or a missing controlled-vocabulary value corrupts downstream analytics just as surely as a self-intersecting polygon. This reference targets GIS QA engineers, data engineers, Python developers, and platform/DevOps teams who need a declarative, version-controlled way to assert the non-geometric contract and gate it before data reaches production.

The governing principle is *schema-as-code*: validation rules are declarative artifacts, version-controlled alongside the pipeline, evaluated deterministically, and decoupled from any single execution engine so the same contract runs against PostGIS, GeoParquet, GeoPackage, or a Shapefile. Like the [strict tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) that govern geometric assertions, attribute thresholds — acceptable null rates, numeric drift bounds, enum sets — are parameters, never hard-coded literals buried inside a check.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 270" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Taxonomy tree of the attribute and metadata contract. The root splits into per-feature attribute checks and per-dataset metadata checks. Attribute checks fan into type and domain, nullability and cardinality, cross-field business logic, and CRS or SRID declaration. Metadata checks fan into required-field completeness, lineage and checksum provenance, and standards conformance.">
  <rect class="svg-bg" x="0" y="0" width="1000" height="270" fill="var(--bg)"/>
  <title>Taxonomy of attribute and metadata checks</title>
  <desc>A top-down tree. The root node, the attribute and metadata contract, branches into two category nodes: attribute checks evaluated per feature, and metadata checks evaluated per dataset. The attribute category fans down to four leaf checks — type and domain, nullability and cardinality, cross-field business logic, and CRS or SRID declaration. The metadata category fans down to three leaf checks — required-field completeness, lineage and checksum provenance, and standards conformance.</desc>
  <g font-family="sans-serif">
    <!-- Connectors -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <line x1="500" y1="52" x2="250" y2="92"/>
      <line x1="500" y1="52" x2="745" y2="92"/>
      <line x1="250" y1="138" x2="65" y2="176"/>
      <line x1="250" y1="138" x2="185" y2="176"/>
      <line x1="250" y1="138" x2="305" y2="176"/>
      <line x1="250" y1="138" x2="425" y2="176"/>
      <line x1="745" y1="138" x2="595" y2="176"/>
      <line x1="745" y1="138" x2="720" y2="176"/>
      <line x1="745" y1="138" x2="845" y2="176"/>
    </g>
    <!-- Root -->
    <rect x="385" y="12" width="230" height="40" rx="8" stroke-width="1.6"/>
    <text x="500" y="30" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Attribute &amp; metadata</text>
    <text x="500" y="46" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">contract</text>
    <!-- Category: attribute -->
    <rect x="120" y="94" width="260" height="44" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="250" y="114" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Attribute checks</text>
    <text x="250" y="130" text-anchor="middle" font-size="10" fill="currentColor">per feature · embarrassingly parallel</text>
    <!-- Category: metadata -->
    <rect x="615" y="94" width="260" height="44" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="745" y="114" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">Metadata checks</text>
    <text x="745" y="130" text-anchor="middle" font-size="10" fill="currentColor">per dataset · run once at manifest</text>
    <!-- Attribute leaves -->
    <g>
      <rect x="10" y="176" width="110" height="62" rx="6" stroke-width="1.2"/>
      <text x="65" y="203" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Type &amp;</text>
      <text x="65" y="219" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">domain</text>
      <text x="65" y="232" text-anchor="middle" font-size="9" fill="currentColor">exact set / regex</text>
      <rect x="130" y="176" width="110" height="62" rx="6" stroke-width="1.2"/>
      <text x="185" y="203" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Nullability &amp;</text>
      <text x="185" y="219" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">cardinality</text>
      <text x="185" y="232" text-anchor="middle" font-size="9" fill="currentColor">rate ceiling · keys</text>
      <rect x="250" y="176" width="110" height="62" rx="6" stroke-width="1.2"/>
      <text x="305" y="203" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Cross-field</text>
      <text x="305" y="219" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">business logic</text>
      <text x="305" y="232" text-anchor="middle" font-size="9" fill="currentColor">predicate invariants</text>
      <rect x="370" y="176" width="110" height="62" rx="6" stroke-width="1.2"/>
      <text x="425" y="203" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">CRS / SRID</text>
      <text x="425" y="219" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">declaration</text>
      <text x="425" y="232" text-anchor="middle" font-size="9" fill="currentColor">fail fast · no reproject</text>
    </g>
    <!-- Metadata leaves -->
    <g>
      <rect x="540" y="176" width="110" height="62" rx="6" stroke-width="1.2"/>
      <text x="595" y="203" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Required-field</text>
      <text x="595" y="219" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">completeness</text>
      <text x="595" y="232" text-anchor="middle" font-size="9" fill="currentColor">ISO 19115 mandatory</text>
      <rect x="665" y="176" width="110" height="62" rx="6" stroke-width="1.2"/>
      <text x="720" y="203" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Lineage &amp;</text>
      <text x="720" y="219" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">checksum</text>
      <text x="720" y="232" text-anchor="middle" font-size="9" fill="currentColor">SHA-256 provenance</text>
      <rect x="790" y="176" width="110" height="62" rx="6" stroke-width="1.2"/>
      <text x="845" y="203" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Standards</text>
      <text x="845" y="219" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">conformance</text>
      <text x="845" y="232" text-anchor="middle" font-size="9" fill="currentColor">controlled vocabulary</text>
    </g>
  </g>
</svg>

## Assertion taxonomy

Every attribute or metadata rule resolves to one of a small set of assertion families. Each family has a natural tolerance strategy: some demand exact equality, others tolerate bounded numeric drift, and a few are governed by a *rate* threshold rather than a per-row verdict. The table maps the families to a recommended strategy, a typical threshold range, and the scope at which the check runs.

| Assertion family | Tolerance strategy | Typical threshold | Scope | Severity |
| --- | --- | --- | --- | --- |
| Data type / casting | exact, no implicit coercion | 0 mismatches | per feature | hard gate |
| Domain / enum membership | exact set / regex | 0 out-of-set values | per feature | hard gate |
| Numeric range / bounds | inclusive min–max | per-field config | per feature | hard gate |
| Numeric drift vs reference | relative error bound | `1e-6`–`1e-3` | per feature | hard gate |
| Nullability rate | proportion threshold | `0`–`0.05` null fraction | per column | warn → gate |
| Cardinality / uniqueness | exact duplicate count | 0 duplicate keys | per column | hard gate |
| Cross-field predicate | boolean assertion | 0 violations | per feature | hard gate |
| CRS / SRID declaration | exact match to expected | single authoritative code | per dataset | hard gate |
| Metadata completeness | required-field presence | 100% of mandatory fields | per dataset | hard gate |
| Lineage checksum | byte-exact SHA-256 | exact match | per dataset | hard gate |
| Vocabulary conformance | exact set / taxonomy | 0 unmapped terms | per dataset | warn → gate |

The recurring divide is *per-feature* versus *per-dataset*. Per-feature checks are embarrassingly parallel and slot directly into the chunked worker model described in [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/); per-dataset metadata checks run once at the manifest level and are cheap. Numeric drift and null-rate thresholds are the only families that carry real tolerance math — everything else is an exact-match predicate.

## Data-type and domain assertions

A type assertion enforces the declared storage type without silent coercion: an integer column must reject `"12.0"`, a date column must reject `"0000-00-00"`, and a float column must not absorb a string that pandas would happily upcast to `object`. A domain assertion narrows the type further to an allowed set — an enumerated `land_use` taxonomy, a regex for a parcel identifier, or a referential check against a lookup table. The predicate is exact: zero out-of-set values pass.

```python
SCHEMA = {
    "parcel_id": {"dtype": "string", "regex": r"^[0-9]{2}-[0-9]{4}-[0-9]{3}$"},
    "land_use":  {"dtype": "string", "enum": {"residential", "commercial", "industrial", "vacant"}},
    "assessed_value": {"dtype": "int64", "min": 0, "max": 50_000_000},
}
```

The critical anti-pattern is letting the reader infer types. `geopandas.read_file` and `pyarrow` will silently promote a malformed integer column to `object` or `double`; the type check must run against an *explicitly declared* expectation, not against whatever dtype the loader guessed.

## Nullability, cardinality, and sentinel handling

Missingness in spatial data is rarely a clean `NULL`. It hides as an empty string, whitespace padding, or a sentinel value — `-9999` for no-data elevation, `0000-00-00` for an unset date, `0` for an unmeasured field. A nullability check must first *normalize* these to a true null, then assert against a rate threshold rather than demanding zero nulls, because most real columns tolerate some missingness. For a column with $n$ rows and $m$ effective nulls, the column passes when the null fraction stays under the configured ceiling $\rho$:

$$\frac{m}{n} \le \rho, \qquad \rho \in [0,\ 0.05]\ \text{typical}$$

Cardinality is the complementary check: primary-key columns (`parcel_id`, `feature_uuid`) must be unique, so the duplicate count is asserted at exactly zero.

```python
SENTINELS = {"", " ", "-9999", "0000-00-00", "N/A", "null"}

def effective_nulls(series):
    normalized = series.astype("string").str.strip()
    return normalized.isna() | normalized.isin(SENTINELS)
```

## Cross-field and business-logic assertions

The highest-value attribute checks are relational: they assert an invariant *between* columns rather than within one. A temporal interval must be ordered (`end_date >= start_date`); a derived field must equal its formula (`area_ha == ST_Area(geom) / 10000` within tolerance); a conditional rule fires only when a predicate holds (`if status == 'sold' then sale_price is not null`). These encode domain rules that no single-column schema can express.

```python
def cross_field_violations(gdf):
    bad_interval = gdf["end_date"] < gdf["start_date"]
    sold_no_price = (gdf["status"] == "sold") & gdf["sale_price"].isna()
    return gdf.index[bad_interval | sold_no_price]
```

Where a cross-field rule depends on the geometry — a computed area, a centroid-in-region test — it becomes the natural prerequisite for [topology rule enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/): a parcel with an invalid `zoning_code` should fail the attribute gate before any adjacency or coverage rule consumes a spatial index slot on it.

## CRS / SRID declaration consistency

A spatial dataset carries its coordinate reference system in two places that must agree: the declared metadata (the GeoParquet CRS field, the `.prj` sidecar, the PostGIS `srid` column) and the actual coordinate magnitudes. A declaration check asserts the declared code matches the single authoritative EPSG code the pipeline expects, and fails fast rather than reprojecting silently — because a silent reprojection turns a metadata bug into corrupted coordinates. This is the attribute-side mirror of the CRS work covered in [automating CRS validation in CI pipelines](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/).

```python
EXPECTED_CRS = "EPSG:4326"

def assert_crs(gdf):
    declared = None if gdf.crs is None else gdf.crs.to_string()
    assert declared == EXPECTED_CRS, f"CRS declaration {declared!r} != {EXPECTED_CRS}"
```

A coordinate-magnitude sanity check complements the declaration: if the CRS claims `EPSG:4326` but X values exceed ±180 or Y exceeds ±90, the declaration is lying. Full precision-loss detection across conversions is its own topic — see [testing coordinate precision loss during conversion](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/testing-coordinate-precision-loss-during-conversion/).

## Metadata completeness and standards conformance

Dataset-level metadata is validated separately from per-feature attributes. A completeness check asserts that every mandatory field required by the target standard — ISO 19115, FGDC, INSPIRE, or an internal catalog schema — is present and non-empty: `title`, `abstract`, `spatial_reference`, `temporal_extent`, `lineage`, `contact`. A conformance check goes further and asserts each field's value belongs to a controlled vocabulary (topic categories, keyword thesauri, role codes) so the dataset is discoverable and federates cleanly across catalogs.

```python
ISO_19115_MANDATORY = {
    "title", "abstract", "spatial_reference",
    "temporal_extent", "lineage", "responsible_party",
}

def missing_metadata(record: dict) -> set:
    present = {k for k, v in record.items() if v not in (None, "", [])}
    return ISO_19115_MANDATORY - present
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How three ways of expressing absence behave differently through the same aggregation. A true null is skipped by an average, so the result is correct but the row count drops silently. A sentinel value of minus nine thousand nine hundred and ninety-nine is treated as a real measurement, so the average is dragged far below any plausible value. An empty string in a numeric column fails type coercion, so the whole load aborts. The recommended treatment is to convert every sentinel to a null at ingestion, assert that no sentinel survives, and record the converted count as a metric.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>Null, sentinel and empty string through the same average</title>
  <desc>Three parallel paths from a source column into the same average calculation. The null path is skipped by the aggregate, giving an arithmetically correct answer but a quietly reduced denominator that hides missing data. The sentinel path, carrying minus nine thousand nine hundred and ninety-nine, is treated as a genuine measurement and pulls the average far below any plausible value. The empty-string path fails type coercion outright and aborts the load. Beneath the three, a recommended treatment converts sentinels to nulls at ingestion, asserts that none survive, and emits the converted count as a metric so that silent absence becomes visible.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">HOW ABSENCE IS ENCODED</text>
    <text x="300" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">THROUGH avg(value)</text>
    <text x="560" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">CONSEQUENCE</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="150" height="40" rx="7" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="83" y="61" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">NULL</text>
    <text x="300" y="61" font-size="10.5" fill="currentColor">skipped by the aggregate</text>
    <text x="560" y="55" font-size="10" fill="currentColor">answer correct, denominator</text>
    <text x="560" y="70" font-size="10" fill="currentColor">silently smaller</text>
    <rect x="8" y="90" width="150" height="40" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="83" y="115" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">&#8722;9999</text>
    <text x="300" y="115" font-size="10.5" fill="currentColor">counted as a measurement</text>
    <text x="560" y="109" font-size="10" fill="currentColor">average dragged below any</text>
    <text x="560" y="124" font-size="10" fill="currentColor">plausible value</text>
    <rect x="8" y="144" width="150" height="40" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="83" y="169" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">&#34;&#34; (empty)</text>
    <text x="300" y="169" font-size="10.5" fill="currentColor">type coercion fails</text>
    <text x="560" y="163" font-size="10" fill="currentColor">load aborts &#8212; the only one</text>
    <text x="560" y="178" font-size="10" fill="currentColor">that announces itself</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="166" y1="56" x2="290" y2="56"/><polygon points="285,51 295,56 285,61" fill="currentColor" stroke="none"/>
      <line x1="166" y1="110" x2="290" y2="110"/><polygon points="285,105 295,110 285,115" fill="currentColor" stroke="none"/>
      <line x1="166" y1="164" x2="290" y2="164"/><polygon points="285,159 295,164 285,169" fill="currentColor" stroke="none"/>
    </g>
    <line x1="8" y1="200" x2="792" y2="200" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="212" width="784" height="52" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="234" font-size="11" font-weight="bold" fill="currentColor">Treatment: convert every declared sentinel to NULL at ingestion, assert no sentinel survives, and emit the converted count as a metric.</text>
    <text x="24" y="254" font-size="10.5" fill="currentColor">The metric is the point — it turns the first row&#8217;s silent denominator change into a number somebody can watch.</text>
  </g>
</svg>

## Lineage, provenance, and checksum verification

Lineage validation detects silent corruption and unauthorized modification between pipeline stages. The pattern computes a `SHA-256` digest of each source artifact at ingestion, embeds it in the metadata record, and re-verifies it before any downstream stage consumes the file. A mismatch means the bytes changed in transit — a partial upload, a re-serialization, or tampering — regardless of what the file extension claims.

```python
import hashlib

def sha256(path, chunk=1 << 20):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(chunk), b""):
            h.update(block)
    return h.hexdigest()

def verify_lineage(path, manifest):
    actual = sha256(path)
    assert actual == manifest["sha256"], f"lineage mismatch for {path}"
```

## Production-grade Python implementation

The harness below compiles the schema into a `pytest` suite that runs each assertion family against a loaded `GeoDataFrame`, with all thresholds injected from a frozen config object rather than hard-coded. It targets GeoPandas 0.14+, Shapely 2.x, and pytest 7+, and returns a structured failure list (feature ID + rule code) so the result is machine-readable for CI artifacts.

```python
# test_attribute_contract.py
from dataclasses import dataclass, field

import geopandas as gpd
import pytest


@dataclass(frozen=True)
class AttributeContract:
    expected_crs: str = "EPSG:4326"
    null_rate_ceiling: float = 0.05
    enums: dict = field(default_factory=lambda: {
        "land_use": {"residential", "commercial", "industrial", "vacant"},
    })
    numeric_bounds: dict = field(default_factory=lambda: {
        "assessed_value": (0, 50_000_000),
    })


SENTINELS = {"", " ", "-9999", "0000-00-00", "N/A", "null"}


def _effective_nulls(series):
    s = series.astype("string").str.strip()
    return s.isna() | s.isin(SENTINELS)


def validate(gdf: gpd.GeoDataFrame, c: AttributeContract) -> list[tuple]:
    failures: list[tuple] = []

    # 1. CRS declaration — fail fast, never reproject silently.
    declared = None if gdf.crs is None else gdf.crs.to_string()
    if declared != c.expected_crs:
        failures.append(("__dataset__", f"crs_mismatch:{declared}"))

    # 2. Enum / domain membership.
    for col, allowed in c.enums.items():
        bad = gdf.index[~gdf[col].isin(allowed) & gdf[col].notna()]
        failures += [(fid, f"enum_violation:{col}") for fid in bad]

    # 3. Numeric bounds.
    for col, (lo, hi) in c.numeric_bounds.items():
        bad = gdf.index[(gdf[col] < lo) | (gdf[col] > hi)]
        failures += [(fid, f"out_of_bounds:{col}") for fid in bad]

    # 4. Null-rate ceiling (per column, rate-based not per row).
    for col in gdf.columns.drop("geometry"):
        rate = _effective_nulls(gdf[col]).mean()
        if rate > c.null_rate_ceiling:
            failures.append(("__dataset__", f"null_rate:{col}={rate:.3f}"))

    # 5. Cross-field business logic.
    bad_interval = gdf.index[gdf["end_date"] < gdf["start_date"]]
    failures += [(fid, "interval_disorder") for fid in bad_interval]

    return failures


@pytest.mark.parametrize("dataset", ["fixtures/parcels.gpkg"])
def test_attribute_contract(dataset):
    contract = AttributeContract()  # frozen thresholds, version-controlled
    gdf = gpd.read_file(dataset)
    failures = validate(gdf, contract)
    assert not failures, f"{len(failures)} attribute violations: {failures[:10]}"
```

For teams already standardized on expectation suites, the same contract expresses cleanly as Great Expectations checks (0.18+), which produce a Data Docs artifact alongside the pass/fail verdict:

```python
import great_expectations as gx

ctx = gx.get_context()
batch = ctx.sources.pandas_default.read_dataframe(gdf.drop(columns="geometry"))

batch.expect_column_values_to_be_in_set(
    "land_use", ["residential", "commercial", "industrial", "vacant"])
batch.expect_column_values_to_be_between("assessed_value", 0, 50_000_000)
batch.expect_column_values_to_not_be_null("parcel_id", mostly=1.0)
batch.expect_column_values_to_be_unique("parcel_id")
```

Because both forms read thresholds from a single declared source, fixtures that exercise the edge cases — empty enums, sentinel-laden nulls, disordered intervals — should be generated with the [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) patterns rather than hand-copied from production.

## PostGIS / database-side counterparts

When the layer lives in PostGIS, the cheapest place to assert most of this contract is the database, pushing set membership, null rates, and SRID checks into SQL so only the verdict crosses the wire. A `CHECK` constraint or a validation query enforces the same rules the Python harness does, server-side.

```sql
-- Per-feature domain + cross-field violations in one pass.
SELECT parcel_id,
       (land_use NOT IN ('residential','commercial','industrial','vacant')) AS bad_enum,
       (assessed_value < 0 OR assessed_value > 50000000)                    AS bad_bounds,
       (end_date < start_date)                                              AS bad_interval
FROM   parcels
WHERE  land_use NOT IN ('residential','commercial','industrial','vacant')
   OR  assessed_value < 0 OR assessed_value > 50000000
   OR  end_date < start_date;

-- SRID declaration must match the authoritative code for every row.
SELECT DISTINCT ST_SRID(geom) AS srid
FROM   parcels
WHERE  ST_SRID(geom) <> 4326;

-- Column-level null rate, evaluated as a single aggregate.
SELECT count(*) FILTER (WHERE land_use IS NULL)::float / count(*) AS null_rate
FROM   parcels;
```

A `psycopg2` wrapper runs these as part of the same orchestration as the Python checks, so a dataset already resident in the database is validated without a full round-trip into a `GeoDataFrame`. Keeping the SQL and the Python contract in sync is itself a parity concern, closely related to [cross-format parity testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/): the same enum set and bounds must survive whether the check runs in pandas or in Postgres.

## Pipeline integration

Attribute and metadata checks are the earliest hard gate in the pipeline, slotting beneath the [core geospatial QA architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) as the prerequisite that lets every later geometric and topological stage assume a clean contract. Three integration controls keep them deterministic and observable.

- **Pre-merge and ingestion gates.** Run the contract as a pre-commit hook on fixture changes and as a required check in the orchestration DAG (Airflow, Prefect, Dagster, or GitHub Actions). Reject non-compliant payloads at the ingestion edge: route valid features to staging and quarantine failures with their structured `(feature_id, rule_code)` payload rather than dropping them silently.
- **Schema-drift monitoring.** Version the contract object and diff it across runs. Alert on unexpected column additions, type mutations, or a deprecated field reappearing — drift in the *schema* is as significant as a row-level violation, and a versioned expectation suite makes the change reviewable in a pull request.
- **Observability and pinned runtimes.** Emit pass/fail ratios, per-column null distributions, and check latency to OpenTelemetry or Prometheus for SLO tracking, and pin the native stack (GDAL, PROJ, libgeos) in the runner image so type inference and CRS resolution behave identically between local and CI. Idempotent, side-effect-free checks make safe retries and parallel reprocessing trivial.

## Attribute Defects the Geometry Suite Will Never See

The reason this family needs its own gate is that its failures are invisible to every geometric predicate. Each of the defects below leaves the geometry untouched and perfectly valid, which is exactly why they survive into production and are found by a confused analyst rather than by CI.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 288" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Five attribute defects that leave geometry valid, with the consumer symptom each produces. A duplicated feature identifier makes joins fan out and totals inflate. A sentinel value such as minus nine thousand nine hundred and ninety-nine treated as real data drags averages far below zero. A silently widened enumeration lets an unmapped category fall out of a dashboard. A unit change from hectares to square metres multiplies a column by ten thousand. A truncated field name after a driver round-trip breaks every downstream reference by name. In all five cases the geometry validity check passes.">
  <rect class="svg-bg" x="0" y="0" width="820" height="288" fill="var(--bg)"/>
  <title>Five attribute defects, all with valid geometry</title>
  <desc>Five rows, each naming an attribute defect, the symptom a consumer reports, and the assertion that catches it. Duplicate feature identifier: joins fan out and totals inflate; caught by a uniqueness assertion. Sentinel value treated as data: averages collapse towards a large negative number; caught by declaring sentinels and asserting they are absent or converted. Enumeration widened upstream: rows vanish from a grouped report; caught by asserting the value set against the declared domain. Unit change from hectares to square metres: a column jumps by a factor of ten thousand; caught by a range assertion tied to the declared unit. Field name truncated by a driver: downstream lookups by name fail; caught by asserting the schema after the write rather than before. A footer records that geometry validity passes in every one of the five cases.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">ATTRIBUTE DEFECT</text>
    <text x="290" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHAT THE CONSUMER SEES</text>
    <text x="576" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">ASSERTION THAT CATCHES IT</text>
    <line x1="8" y1="26" x2="812" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="52" font-size="11" font-weight="bold" fill="currentColor">Duplicate feature id</text>
    <text x="290" y="52" font-size="10.5" fill="currentColor">joins fan out, totals inflate</text>
    <rect x="576" y="36" width="236" height="24" rx="5" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="590" y="52" font-size="10" fill="currentColor">uniqueness on the id column</text>
    <text x="8" y="96" font-size="11" font-weight="bold" fill="currentColor">Sentinel read as data</text>
    <text x="290" y="96" font-size="10.5" fill="currentColor">averages collapse to &#8722;9999</text>
    <rect x="576" y="80" width="236" height="24" rx="5" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="590" y="96" font-size="10" fill="currentColor">declared sentinels absent</text>
    <text x="8" y="140" font-size="11" font-weight="bold" fill="currentColor">Enumeration widened</text>
    <text x="290" y="140" font-size="10.5" fill="currentColor">rows vanish from a grouped report</text>
    <rect x="576" y="124" width="236" height="24" rx="5" stroke-width="1.4" stroke="var(--accent-blue, currentColor)"/>
    <text x="590" y="140" font-size="10" fill="currentColor">value set within declared domain</text>
    <text x="8" y="184" font-size="11" font-weight="bold" fill="currentColor">Unit changed upstream</text>
    <text x="290" y="184" font-size="10.5" fill="currentColor">a column jumps by 10 000&#215;</text>
    <rect x="576" y="168" width="236" height="24" rx="5" stroke-width="1.4" stroke="var(--accent-blue, currentColor)"/>
    <text x="590" y="184" font-size="10" fill="currentColor">range bound tied to the unit</text>
    <text x="8" y="228" font-size="11" font-weight="bold" fill="currentColor">Field name truncated</text>
    <text x="290" y="228" font-size="10.5" fill="currentColor">lookups by name return nothing</text>
    <rect x="576" y="212" width="236" height="24" rx="5" stroke-width="1.4" stroke="var(--accent-purple, currentColor)"/>
    <text x="590" y="228" font-size="10" fill="currentColor">schema asserted after the write</text>
    <line x1="8" y1="250" x2="812" y2="250" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="270" font-size="10.5" fill="currentColor">In all five rows the geometry is valid and every topological predicate passes. That is the entire argument for a separate attribute gate.</text>
  </g>
</svg>

The last row is worth singling out because it is the one that a well-run in-memory suite still misses. Field-name truncation happens *in the driver during the write*, so a schema assertion against the `GeoDataFrame` passes and the artefact on disk is nonetheless wrong. The assertion has to read the written file back, which is the same discipline cross-format parity testing applies to geometry — and the reason attribute checks and parity checks are usually written together even though they belong to different families.

## Common failure modes and gotchas

1. **Loader-inferred types mask violations.** `read_file` and `pyarrow` upcast a malformed integer column to `object` or `double`, so a naive dtype check passes against the *guessed* type. Assert against an explicitly declared schema, never against the loaded dtype.
2. **Sentinels counted as valid data.** `-9999`, `0`, and `0000-00-00` are not null to pandas, so a null-rate check reads them as present and a bounds check may pass them. Normalize the sentinel set before any nullability or numeric assertion.
3. **Silent CRS reprojection.** A check that auto-reprojects a mismatched CRS hides a metadata bug and corrupts coordinates downstream. Fail fast on a declaration mismatch; never reproject inside a validation step.
4. **Whitespace and Unicode in enums.** A trailing space or a non-breaking space makes `"vacant "` fail set membership against `"vacant"`. Strip and NFC-normalize string columns before enum and regex checks.
5. **Encoding-driven false failures.** A Shapefile `.dbf` read with the wrong code page (CP1252 vs UTF-8) mangles accented domain values and fails conformance for a non-data reason. Pin the encoding in the reader and test against an accented fixture.
6. **Float equality on derived fields.** Asserting `area_ha == ST_Area(geom)/10000` with `==` fails on floating-point noise. Use a relative error bound, the same way [strict tolerance thresholds](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) govern geometric comparisons.
7. **Metadata checked but lineage trusted.** Validating that a `sha256` field *exists* is not the same as recomputing and comparing it. A present-but-stale checksum passes a completeness check while the bytes have already drifted — always re-verify, never just assert presence.
8. **Per-row gate on a tolerant column.** Hard-failing a column that legitimately carries 3% nulls floods the quarantine and erodes trust in the gate. Reserve hard gates for keys and domains; use a rate ceiling for naturally sparse fields.

## Conclusion

Attribute and metadata checks are what turn a geometrically valid dataset into a *trustworthy* one: a schema-as-code contract that asserts types, domains, cross-field invariants, CRS declarations, and standards-conformant lineage with the same determinism and version control that govern spatial tolerances. Treat them as the first hard gate of [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/), and every downstream geometric and topological assertion inherits a clean, audit-ready contract instead of inheriting silent data debt.

## Related

- [Geometry Validation Patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/)
- [Topology Rule Enforcement](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/topology-rule-enforcement/)
- [Cross-Format Parity Testing](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/)
- [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/)
- [Testing Coordinate Precision Loss During Conversion](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/testing-coordinate-precision-loss-during-conversion/)
- Up: [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/)
