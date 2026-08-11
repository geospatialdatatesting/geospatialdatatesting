---
title: "Validating Attribute Schemas with Great Expectations"
description: "Enforce a geospatial attribute contract with Great Expectations — required fields, dtypes, value domains, CRS and non-null geometry as a declarative suite, run as a checkpoint gate with published data docs."
slug: validating-attribute-schemas-with-great-expectations
type: article
breadcrumb: "Attribute Schemas with Great Expectations"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Validating Attribute Schemas with Great Expectations

The attribute layer of a spatial dataset — the fields, dtypes, value domains and CRS that every downstream consumer assumes — is where silent corruption most often hides, and a declarative Great Expectations suite is a natural way to gate it. This guide sits beneath [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/) and shows how to express a geospatial attribute contract as a suite: required columns, typed and range-bounded values, a constrained land-use domain, a declared CRS and a non-null geometry column — then run it as a checkpoint that gates the pipeline and publishes browsable data docs. The reason to reach for Great Expectations here rather than pytest is audience: the attribute contract is often the interface between a data producer and a non-developer consumer, and a data-docs report is something both can read.

## Why the attribute layer needs its own gate

A geometry can be perfectly valid while its attributes are wrong: a parcel with a null `parcel_id`, a land-use code outside the agreed set, an elevation of 90,000 metres, or a layer whose declared CRS silently reverted to a default. None of those are caught by [geometry validation patterns](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/geometry-validation-patterns/) — they are contract violations, not shape defects. Expressing them as a suite makes the contract explicit, versioned and reviewable, so a producer cannot quietly change a domain without the gate turning red.

### What a suite gives you that assertions do not

Everything Great Expectations checks could be written as a pytest assertion, so the honest question is what the extra machinery buys. Three things, and none of them is the checking itself.

The first is a **declarative artefact**. A suite is JSON, so it can be diffed, reviewed, generated, and read by someone who does not write Python. When a producer asks "what exactly do you require of this column", a suite answers without anyone reading test code. The second is **structured results**. A failed expectation reports the column, the rule, the observed value, the count of unexpected rows, and a sample of them — as data, not as an assertion message — which is what makes an automated report or a dashboard possible. The third is **partial success**. A pytest assertion is binary; an expectation returns the unexpected *fraction*, so a rule can be configured to tolerate a small percentage while still reporting the trend. That single property is what lets a rule enter as an observation and be tightened later.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Comparison of a plain assertion and an expectation on the same rule. The assertion returns a single boolean and an error message, so the only available outcomes are pass and fail and the failure carries no counts. The expectation returns a structured result containing the rule, the column, the observed unexpected count, the unexpected fraction and a sample of offending values, which supports a tolerated fraction, a trend over runs and a report a non-programmer can read. A note states that the difference matters most when a rule is being introduced against imperfect existing data.">
  <rect class="svg-bg" x="0" y="0" width="820" height="268" fill="var(--bg)"/>
  <title>Assertion result versus expectation result on the same rule</title>
  <desc>Two panels. The assertion panel shows a single boolean outcome with an error string, giving only pass or fail, no count of offending rows, no sample, and no way to tolerate a fraction. The expectation panel shows a structured result object carrying the expectation type, the column name, the number of unexpected rows, the unexpected fraction as a percentage, and a list of sample offending values; from that it supports a configured tolerance fraction, a trend line across runs, and a human-readable report. A footer notes that the structured form is what allows a new rule to be introduced against data that is already imperfect, by observing before enforcing.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="380" height="176" rx="9" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="198" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Plain assertion</text>
    <rect x="28" y="66" width="340" height="42" rx="6" stroke-width="1.3"/>
    <text x="44" y="84" font-size="10.5" font-family="monospace" fill="currentColor">False</text>
    <text x="44" y="100" font-size="10" fill="currentColor">&#34;surface_type contained unexpected values&#34;</text>
    <text x="28" y="134" font-size="10" fill="currentColor">&#8722; no count of offending rows</text>
    <text x="28" y="154" font-size="10" fill="currentColor">&#8722; no sample to look at</text>
    <text x="28" y="174" font-size="10" fill="currentColor">&#8722; no way to tolerate a fraction</text>
    <text x="28" y="194" font-size="10" fill="currentColor">&#8722; binary — cannot be observed first</text>
    <rect x="432" y="26" width="380" height="176" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="622" y="52" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Expectation result</text>
    <rect x="452" y="66" width="340" height="60" rx="6" stroke-width="1.3" stroke="var(--brand, currentColor)"/>
    <text x="468" y="84" font-size="10" font-family="monospace" fill="currentColor">expectation: values_to_be_in_set</text>
    <text x="468" y="100" font-size="10" font-family="monospace" fill="currentColor">column: surface_type</text>
    <text x="468" y="116" font-size="10" font-family="monospace" fill="currentColor">unexpected: 41 rows &#183; 0.8% &#183; [&#34;grvl&#34;, &#8230;]</text>
    <text x="452" y="150" font-size="10" fill="currentColor">&#43; tolerate a configured fraction</text>
    <text x="452" y="170" font-size="10" fill="currentColor">&#43; trend the fraction across runs</text>
    <text x="452" y="190" font-size="10" fill="currentColor">&#43; a report a non-programmer can read</text>
    <line x1="8" y1="224" x2="812" y2="224" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="246" font-size="10.5" fill="currentColor">The difference matters most when introducing a rule against data that is already imperfect: the structured form lets you observe the 0.8 per cent,</text>
    <text x="8" y="262" font-size="10.5" fill="currentColor">agree a target with the producer, and enforce once it is met — instead of choosing between a red build and no rule at all.</text>
  </g>
</svg>

## Expectation reference

| Contract rule | Expectation | Failure it catches |
|---------------|-------------|--------------------|
| Field must exist | `expect_column_to_exist` | Renamed or dropped column |
| No missing ids | `expect_column_values_to_not_be_null` | Null primary key |
| Value domain | `expect_column_values_to_be_in_set` | Unknown category code |
| Numeric range | `expect_column_values_to_be_between` | Out-of-range measurement |
| Type | `expect_column_values_to_be_of_type` | String where numeric expected |
| Non-null geometry | `expect_column_values_to_not_be_null` | Missing geometry cell |

## Step-by-step implementation

The suite targets **Great Expectations 0.18+** and a GeoDataFrame flattened to a WKT column, and gates on the checkpoint result.

### Step 1 — Represent geometry as a serializable column

Great Expectations works on tabular batches, so serialize the geometry to WKT so both attributes and a geometry presence check live in one frame.

```python
import geopandas as gpd

gdf = gpd.read_file("data/parcels.gpkg")
df = gdf.assign(wkt=gdf.geometry.to_wkt()).drop(columns="geometry")
df["srid"] = gdf.crs.to_epsg()           # carry CRS as a column for a domain check
```

### Step 2 — Build the attribute suite

```python
import great_expectations as gx

ctx = gx.get_context()
batch = ctx.data_sources.pandas_default.read_dataframe(df)

batch.expect_column_to_exist("parcel_id")
batch.expect_column_values_to_not_be_null("parcel_id")
batch.expect_column_values_to_be_in_set("land_use",
                                        ["residential", "commercial", "agricultural"])
batch.expect_column_values_to_be_between("elevation_m", -430, 8849)
batch.expect_column_values_to_be_in_set("srid", [3857])     # CRS contract
batch.expect_column_values_to_not_be_null("wkt")
```

### Step 3 — Save the suite and wire a checkpoint

```python
suite = batch.save_expectation_suite(expectation_suite_name="parcels_attributes")
checkpoint = ctx.add_or_update_checkpoint(
    name="parcels_attributes",
    validations=[{"batch_request": batch.batch_request,
                  "expectation_suite_name": "parcels_attributes"}],
)
```

### Step 4 — Gate on the checkpoint

```python
import sys
result = ctx.run_checkpoint(checkpoint_name="parcels_attributes")
sys.exit(0 if result.success else 1)     # non-zero blocks the merge
```

For the genuinely spatial rules — validity, bounds, topology — extend this suite with the custom expectations from [writing custom geometry expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/), so one suite covers both attributes and geometry.

## Where geometry fits in a tabular tool

Great Expectations reasons about columns, and a geometry column is not a type it understands. That mismatch is the whole design problem of using it on spatial data, and there are exactly three workable answers.

**Project the geometry into scalar columns.** Derive `area`, `vertex_count`, `bounds_minx` and friends as ordinary numeric columns, then express the rules on those. This is the highest-leverage option: it needs no custom code, the expectations are the built-in numeric ones, and the derived columns are exactly the quantities a data steward wants to see in a report anyway. Its limit is that it can only express properties that survive being reduced to a number — it cannot say anything about shape.

**Serialise the geometry to WKT and use string expectations.** Useful for a narrow set of rules: geometry type prefix, non-null, not `EMPTY`, length below a cap. It is cheap and requires nothing custom, but WKT string comparisons are a trap for anything numeric, because two identical geometries can serialise differently.

**Write a custom expectation.** The correct answer for genuine geometric predicates — validity, containment within an envelope, minimum vertex spacing. It costs real effort to write and maintain, so reserve it for rules that the first two options cannot express and that matter enough to justify a maintained class.

| Rule you want to express | Cheapest workable approach |
|--------------------------|----------------------------|
| Geometry column is never null | WKT string, not-null expectation |
| All features are polygons | Derived `geom_type` column, value set |
| Area within a plausible range | Derived `area` column, numeric range |
| Vertex count below a cap | Derived `vertex_count` column, numeric range |
| Feature lies inside the served extent | Derived bounds columns, four numeric ranges |
| Geometry is OGC-valid | Custom expectation — nothing else expresses it |
| No two features overlap | Not a column rule at all — belongs in a topology check |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 260" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A geometry column being projected into scalar columns so that ordinary expectations apply. The geometry column feeds derived columns for geometry type, area, vertex count and the four bounds values. Each derived column is then covered by a standard built-in expectation: a value set for geometry type, numeric ranges for area, vertex count and bounds. A separate branch shows the two rules that cannot be projected: OGC validity, which requires a custom expectation, and pairwise overlap, which is not a column property at all and belongs to a topology check.">
  <rect class="svg-bg" x="0" y="0" width="800" height="260" fill="var(--bg)"/>
  <title>Projecting a geometry column into columns a tabular tool can check</title>
  <desc>A geometry column on the left fans out into four derived scalar columns: geometry type, area, vertex count, and bounds as four numbers. Each derived column is paired with the built-in expectation that covers it — a value-set expectation for geometry type and numeric range expectations for the rest. Below, a separate group holds the two rules that cannot be reduced to a column: OGC validity, which needs a custom expectation, and pairwise non-overlap, which is a set property and belongs in a topology check rather than in a column suite.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="70" width="140" height="56" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="78" y="94" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">geometry</text>
    <text x="78" y="111" text-anchor="middle" font-size="9.5" fill="currentColor">not a tabular type</text>
    <rect x="242" y="20" width="164" height="34" rx="6" stroke-width="1.3"/>
    <text x="256" y="42" font-size="10.5" font-family="monospace" fill="currentColor">geom_type</text>
    <rect x="242" y="62" width="164" height="34" rx="6" stroke-width="1.3"/>
    <text x="256" y="84" font-size="10.5" font-family="monospace" fill="currentColor">area</text>
    <rect x="242" y="104" width="164" height="34" rx="6" stroke-width="1.3"/>
    <text x="256" y="126" font-size="10.5" font-family="monospace" fill="currentColor">vertex_count</text>
    <rect x="242" y="146" width="164" height="34" rx="6" stroke-width="1.3"/>
    <text x="256" y="168" font-size="10.5" font-family="monospace" fill="currentColor">bounds_min/max</text>
    <rect x="460" y="20" width="240" height="34" rx="6" stroke-width="1.4" stroke="var(--accent-blue, currentColor)"/>
    <text x="474" y="42" font-size="10" fill="currentColor">values_to_be_in_set</text>
    <rect x="460" y="62" width="240" height="34" rx="6" stroke-width="1.4" stroke="var(--accent-blue, currentColor)"/>
    <text x="474" y="84" font-size="10" fill="currentColor">values_to_be_between</text>
    <rect x="460" y="104" width="240" height="34" rx="6" stroke-width="1.4" stroke="var(--accent-blue, currentColor)"/>
    <text x="474" y="126" font-size="10" fill="currentColor">values_to_be_between</text>
    <rect x="460" y="146" width="240" height="34" rx="6" stroke-width="1.4" stroke="var(--accent-blue, currentColor)"/>
    <text x="474" y="168" font-size="10" fill="currentColor">values_to_be_between &#215; 4</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <path d="M148 88 C 200 88, 190 37, 236 37" fill="none"/><polygon points="231,32 241,37 231,42" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M148 94 C 200 94, 196 79, 236 79" fill="none"/><polygon points="231,74 241,79 231,84" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M148 104 C 200 104, 196 121, 236 121" fill="none"/><polygon points="231,116 241,121 231,126" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M148 112 C 200 112, 190 163, 236 163" fill="none"/><polygon points="231,158 241,163 231,168" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="410" y1="37" x2="454" y2="37"/><polygon points="449,32 459,37 449,42" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="410" y1="79" x2="454" y2="79"/><polygon points="449,74 459,79 449,84" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="410" y1="121" x2="454" y2="121"/><polygon points="449,116 459,121 449,126" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="410" y1="163" x2="454" y2="163"/><polygon points="449,158 459,163 449,168" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="198" x2="792" y2="198" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="218" font-size="10.5" font-weight="bold" fill="currentColor">Cannot be projected:</text>
    <text x="150" y="218" font-size="10.5" fill="currentColor">OGC validity &#8594; custom expectation &#183; pairwise non-overlap &#8594; not a column property, use a topology check</text>
    <text x="8" y="242" font-size="10.5" fill="currentColor">Derive the columns once, in the same step that loads the frame, so the suite and the report both see the quantities a steward actually asks about.</text>
  </g>
</svg>

The derived-column route has a side benefit worth naming: the same columns make an excellent *drift* signal. Tracking the distribution of `area` and `vertex_count` between runs catches upstream changes — a simplification tolerance altered, a different extract boundary — long before any individual value breaches its range. That is a monitoring capability you get free, and it is usually more valuable in the first year than any single expectation in the suite.

## Verification pattern

Prove the gate blocks by feeding it a batch with a deliberate contract violation and asserting the checkpoint reports failure.

```python
bad = df.copy()
bad.loc[0, "land_use"] = "industrial"        # not in the agreed domain
result = ctx.run_checkpoint(checkpoint_name="parcels_attributes",
                            batch_request={"dataframe": bad})
assert result.success is False               # the gate must reject it
```

### Keeping the suite from rotting

A suite is code with none of code's safety nets: no type checker reads it, no linter notices when a column disappears, and an expectation naming a column that no longer exists usually reports success rather than failure. Three habits keep it honest.

**Assert the column set itself**, first, before any column-level rule. A `table_columns_to_match_set` expectation turns a renamed or dropped column into an immediate, comprehensible failure instead of a suite that silently stops checking half of what it claims to. Without it, deleting a column makes a suite *greener*, which is the worst possible incentive.

**Generate what can be generated, hand-write what carries judgement.** Type, nullability, and column presence can be derived from a schema definition, and regenerating them on every schema change keeps them accurate for free. Value domains, ranges, and tolerated fractions encode decisions and must be written and reviewed by a person. Mixing the two in one file makes the generated parts unreviewable and the judged parts liable to be overwritten.

**Version the suite with the pipeline, and record which version ran.** A validation result that does not name the suite version cannot be compared against last week's, which removes the trend signal that was one of the main reasons to use expectations at all.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 246" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why a column-set expectation must run before column-level rules. Without it, dropping a column removes the rules that referenced it, so the suite reports fewer failures and appears to improve while coverage has silently fallen. With it, the dropped column is caught by the column-set check and the run fails immediately with a message naming the missing column. The contrast is summarised as: deleting data should never make a suite greener.">
  <rect class="svg-bg" x="0" y="0" width="800" height="246" fill="var(--bg)"/>
  <title>A dropped column makes an unguarded suite greener</title>
  <desc>Two sequences compared. In the unguarded suite, the schema loses a column, the expectations that referenced it evaluate against nothing, the failure count falls, and the run reports success even though coverage has decreased. In the guarded suite, a column-set expectation runs first, detects that the observed column set no longer matches the declared one, and fails the run with a message naming the missing column before any column-level rule executes. A closing line states the principle: deleting data must never make a suite greener.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">No column-set expectation</text>
    <rect x="8" y="30" width="150" height="40" rx="7" stroke-width="1.4"/>
    <text x="83" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">column dropped</text>
    <rect x="182" y="30" width="176" height="40" rx="7" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="270" y="48" text-anchor="middle" font-size="10.5" fill="currentColor">its rules evaluate</text>
    <text x="270" y="63" text-anchor="middle" font-size="10.5" fill="currentColor">against nothing</text>
    <rect x="382" y="30" width="150" height="40" rx="7" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="457" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">failure count falls</text>
    <rect x="556" y="30" width="236" height="40" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="674" y="48" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">run reports success</text>
    <text x="674" y="63" text-anchor="middle" font-size="9.5" fill="currentColor">coverage silently reduced</text>
    <text x="8" y="118" font-size="11.5" font-weight="bold" fill="currentColor">With a column-set expectation first</text>
    <rect x="8" y="130" width="150" height="40" rx="7" stroke-width="1.4"/>
    <text x="83" y="155" text-anchor="middle" font-size="10.5" fill="currentColor">column dropped</text>
    <rect x="182" y="130" width="176" height="40" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="270" y="148" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">columns_to_match_set</text>
    <text x="270" y="163" text-anchor="middle" font-size="9.5" fill="currentColor">runs before anything else</text>
    <rect x="382" y="130" width="410" height="40" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="587" y="148" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">run fails, naming the missing column</text>
    <text x="587" y="163" text-anchor="middle" font-size="9.5" fill="currentColor">before a single column-level rule executes</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="158" y1="50" x2="176" y2="50"/><polygon points="171,45 181,50 171,55" fill="currentColor" stroke="none"/>
      <line x1="358" y1="50" x2="376" y2="50"/><polygon points="371,45 381,50 371,55" fill="currentColor" stroke="none"/>
      <line x1="532" y1="50" x2="550" y2="50"/><polygon points="545,45 555,50 545,55" fill="currentColor" stroke="none"/>
    </g>
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <line x1="158" y1="150" x2="176" y2="150"/><polygon points="171,145 181,150 171,155" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="358" y1="150" x2="376" y2="150"/><polygon points="371,145 381,150 371,155" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="196" x2="792" y2="196" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="218" font-size="10.5" font-weight="bold" fill="currentColor">The principle: deleting data must never make a suite greener.</text>
    <text x="8" y="238" font-size="10.5" fill="currentColor">Any check whose coverage depends on the data it is checking needs a guard that asserts the shape before the content.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **CRS compared as a string.** `"EPSG:3857"` vs `"epsg:3857"` gives a false failure; normalize to the integer authority code, as above with `srid`.
2. **Geometry dropped, not serialized.** Removing the geometry column without a WKT surrogate means the suite cannot even check geometry presence.
3. **`mostly` hiding violations.** A domain expectation with `mostly=0.98` tolerates 2% unknown codes; use `1.0` for a hard contract.
4. **Type expectation on nullable columns.** `expect_column_values_to_be_of_type` can fail on pandas nullable dtypes; assert the dtype explicitly or coerce first.
5. **Suite drift from the producer.** If the producer adds a valid new land-use code, the frozen domain rejects it; version the suite and update it deliberately, not by loosening `mostly`.

## Conclusion

A Great Expectations attribute suite turns the contract every consumer assumes — fields, types, domains, CRS, geometry presence — into an explicit, versioned gate that publishes a report both producer and consumer can read. Combined with custom geometry expectations, one checkpoint covers the whole spatial contract. For the broader attribute-checking context, return to [attribute and metadata checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/).

## Related

- [Testing Coordinate Precision Loss During Conversion](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/testing-coordinate-precision-loss-during-conversion/)
- [Writing Custom Geometry Expectations in Great Expectations](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/great-expectations-spatial-expectations/writing-custom-geometry-expectations-in-great-expectations/)
- Parent: [Attribute & Metadata Checks](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/attribute-metadata-checks/)
