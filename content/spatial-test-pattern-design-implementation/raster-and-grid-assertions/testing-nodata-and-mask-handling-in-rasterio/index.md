---
title: "Testing Nodata and Mask Handling in rasterio"
description: "Test the raster mask itself, not just the values behind it — declared versus present nodata, the difference between a mask and a validity mask, alpha bands, float sentinel comparison, and the inverted-mask bug that halves a dataset."
slug: testing-nodata-and-mask-handling-in-rasterio
type: article
breadcrumb: "Nodata and Mask Handling"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---
# Testing Nodata and Mask Handling in rasterio

A raster mask decides which cells count. Everything downstream of it — statistics, overlays, exports, reprojections — is computed over whichever population the mask defines, so a mask that is wrong produces answers that are internally consistent and externally false. This guide sits beneath [raster and grid assertions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/) and shows how to test masking with rasterio 1.3+ directly: asserting that the declared nodata is actually present, that the mask's polarity is the one the code assumes, that float sentinels compare exactly, and that an alpha band and a nodata value do not disagree.

The defect worth naming up front is polarity. NumPy's masked arrays use `True` to mean *masked out*; rasterio's `dataset_mask` uses `255` to mean *valid*. Code that mixes the two conventions produces a mask that is exactly inverted, and an inverted mask does not error — it silently computes every statistic over the fill instead of over the data.

## Root cause: four ways a raster says "no value here"

Rasterio exposes several mechanisms for the same idea, and they are not equivalent. Knowing which one a dataset uses is a prerequisite for testing it, because an assertion written against the wrong mechanism passes vacuously.

**A declared nodata value** is a single number in the metadata. Cells equal to it are fill. It is the most common mechanism, the cheapest to check, and the one that fails when the value is declared but never written.

**An alpha band** is an extra band whose values encode per-cell validity or transparency. It carries more information than a sentinel — partial validity is expressible — and it is independent of the data bands' values, so no legitimate measurement can be mistaken for fill.

**An internal mask band** is a separate per-band or per-dataset mask stored inside the file. It is the most explicit mechanism and the least commonly present.

**No mechanism at all** is a real state and a dangerous one. The raster has fill cells with some conventional value that nothing declares, so every consumer must know the convention out of band, and one that does not will treat the fill as data.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four mechanisms by which a raster marks cells as having no value, with what each expresses and how it fails. A declared nodata value marks cells equal to a sentinel, expresses only fully valid or fully invalid, and fails when the value is declared but never written into the array. An alpha band encodes per-cell validity independently of the data values, expresses partial validity, and fails when it disagrees with a nodata value declared alongside it. An internal mask band is the most explicit mechanism and fails mainly by being absent when code assumes it. No mechanism at all means the convention lives outside the file, and any consumer unaware of it treats fill as measurement.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>Four mechanisms, four failure modes</title>
  <desc>Four rows describing the mechanisms a raster can use to mark cells as having no value. A declared nodata value marks any cell equal to a sentinel number; it expresses only a binary valid or invalid state, and its characteristic failure is being declared in the metadata while never actually appearing in the array, so masking is never exercised. An alpha band encodes validity per cell independently of the data values, can express partial validity, and characteristically fails by disagreeing with a nodata value declared alongside it. An internal mask band is the most explicit mechanism and characteristically fails by being absent when code assumes its presence. Having no mechanism at all places the convention outside the file entirely, so any consumer unaware of it treats the fill as measurement.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">MECHANISM</text>
    <text x="260" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">EXPRESSES</text>
    <text x="500" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">HOW IT FAILS</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="38" width="230" height="46" rx="7" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="24" y="58" font-size="11" font-weight="bold" fill="currentColor">Declared nodata value</text>
    <text x="24" y="74" font-size="9" fill="currentColor">a single sentinel number</text>
    <text x="260" y="66" font-size="10" fill="currentColor">valid or invalid, nothing between</text>
    <text x="500" y="58" font-size="10" fill="currentColor">declared but never written &#8212;</text>
    <text x="500" y="74" font-size="10" fill="currentColor">masking is never exercised</text>
    <rect x="8" y="96" width="230" height="46" rx="7" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="116" font-size="11" font-weight="bold" fill="currentColor">Alpha band</text>
    <text x="24" y="132" font-size="9" fill="currentColor">a separate validity band</text>
    <text x="260" y="124" font-size="10" fill="currentColor">partial validity, per cell</text>
    <text x="500" y="116" font-size="10" fill="currentColor">disagrees with a nodata value</text>
    <text x="500" y="132" font-size="10" fill="currentColor">declared alongside it</text>
    <rect x="8" y="154" width="230" height="46" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="174" font-size="11" font-weight="bold" fill="currentColor">Internal mask band</text>
    <text x="24" y="190" font-size="9" fill="currentColor">stored in the file</text>
    <text x="260" y="182" font-size="10" fill="currentColor">explicit per-band validity</text>
    <text x="500" y="182" font-size="10" fill="currentColor">absent when code assumes it exists</text>
    <rect x="8" y="212" width="230" height="46" rx="7" stroke-width="1.5" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="232" font-size="11" font-weight="bold" fill="currentColor">Nothing declared</text>
    <text x="24" y="248" font-size="9" fill="currentColor">a convention, held elsewhere</text>
    <text x="260" y="240" font-size="10" fill="currentColor">nothing the file can state</text>
    <text x="500" y="232" font-size="10" fill="currentColor">a consumer unaware of the</text>
    <text x="500" y="248" font-size="10" fill="currentColor">convention treats fill as data</text>
  </g>
</svg>

## Mask reference

| Call | Returns | Convention | Use for |
|------|---------|-----------|---------|
| `src.read(1, masked=True)` | Masked array | `True` = masked out | Statistics over valid cells |
| `src.dataset_mask()` | `uint8` array | `255` = valid | Whole-dataset validity |
| `src.read_masks(1)` | `uint8` array | `255` = valid | Per-band validity |
| `src.nodata` | Scalar or `None` | — | Asserting the declaration |
| `arr.mask` | Boolean array | `True` = masked out | Comparing mask shape |
| `arr.count()` | Integer | — | The contributing population |

The polarity column is the whole reason for the table. Two of these use `True`-means-invalid and two use `255`-means-valid, and code that converts between them without thinking produces an inverted mask that computes over exactly the wrong cells.

## Step-by-step implementation

The assertions target **rasterio 1.3+** and **NumPy**.

### Step 1 — Assert the declaration and the presence

Both halves are required. A declared value that never appears means masking is untested; a value that appears without being declared means it is being counted as data.

```python
import rasterio
import numpy as np

def test_nodata_is_declared_and_present(raster_path):
    with rasterio.open(raster_path) as src:
        assert src.nodata is not None, "no nodata declared — fill would be read as data"
        raw = src.read(1)
        present = int(np.count_nonzero(raw == src.nodata))
    assert present > 0, (
        f"nodata {src.nodata} is declared but appears in 0 cells — "
        "masking is never exercised by this fixture"
    )
```

### Step 2 — Pin the polarity explicitly

Never convert between conventions implicitly. Convert once, in a named helper, and assert the conversion in its own test.

```python
def valid_mask(src, band: int = 1) -> np.ndarray:
    """Boolean array where True means the cell carries a real measurement."""
    return src.read_masks(band) == 255        # rasterio: 255 = valid

def test_mask_polarity(raster_path):
    with rasterio.open(raster_path) as src:
        valid = valid_mask(src)
        arr = src.read(1, masked=True)
    # numpy masked arrays use True = masked OUT, so the two must be inverses.
    assert np.array_equal(valid, ~arr.mask), "mask polarity conventions disagree"
```

That equality is the assertion that catches an inverted mask, and it is worth writing even when nothing currently converts between the two — because the day something does, this is the test that fails instead of a statistic quietly halving.

### Step 3 — Compare float sentinels with a tolerance

A nodata of `-9999.0` declared as `float64` and stored as `float32` may not compare exactly equal, leaving a handful of fill cells unmasked. The masking rasterio performs handles this correctly; a hand-rolled comparison frequently does not.

```python
def test_float_sentinel_masks_every_fill_cell(dem_path):
    with rasterio.open(dem_path) as src:
        arr = src.read(1, masked=True)
        raw = src.read(1)
        near_fill = np.isclose(raw, src.nodata, rtol=0, atol=1e-3)
    unmasked_fill = int(np.count_nonzero(near_fill & ~arr.mask))
    assert unmasked_fill == 0, (
        f"{unmasked_fill} cells are within 1e-3 of the nodata value but were not masked — "
        "a float precision mismatch between the declared and stored sentinel"
    )
```

### Step 4 — Assert alpha and nodata agree

When both mechanisms are present they are two claims about the same thing, and nothing forces them to match.

```python
def test_alpha_and_nodata_agree(rgba_path):
    with rasterio.open(rgba_path) as src:
        if src.count < 4 or src.nodata is None:
            import pytest; pytest.skip("no alpha band or no declared nodata")
        alpha_valid = src.read(4) > 0
        sentinel_valid = src.read(1) != src.nodata
    disagreements = int(np.count_nonzero(alpha_valid != sentinel_valid))
    assert disagreements == 0, f"{disagreements} cells where alpha and nodata disagree"
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What an inverted mask does to a statistic. With the correct polarity a mean is computed over the eight thousand four hundred valid cells and reports a plausible measurement. With the polarity inverted the same call computes over the sixteen hundred fill cells instead, and because the fill is a single repeated value the result is that value exactly, with a standard deviation of zero. The note observes that a standard deviation of exactly zero on a continuous band is the clearest available signal of an inverted mask, and that nothing raises in either case.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>An inverted mask computes over the fill</title>
  <desc>Two computations of the same statistic differing only in mask polarity. With the correct polarity the mean is taken over the eight thousand four hundred cells carrying measurements and reports a plausible value with a normal spread. With the polarity inverted, the same call computes over the sixteen hundred fill cells instead; because the fill is one repeated sentinel the mean equals that sentinel exactly and the standard deviation is exactly zero. A closing note records that a standard deviation of precisely zero on a continuous band is the clearest available symptom of an inverted mask, and that neither computation raises an error.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="40" width="370" height="150" rx="9" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="193" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">correct polarity</text>
    <text x="24" y="94" font-size="10" fill="currentColor">computed over 8 400 measurement cells</text>
    <text x="24" y="118" font-size="11" font-weight="bold" fill="currentColor">mean = 14.2</text>
    <text x="24" y="140" font-size="11" font-weight="bold" fill="currentColor">std  = 3.8</text>
    <text x="24" y="168" font-size="9.5" font-style="italic" fill="currentColor">a plausible measurement with a normal spread</text>
    <rect x="422" y="40" width="370" height="150" rx="9" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="607" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">polarity inverted</text>
    <text x="438" y="94" font-size="10" fill="currentColor">computed over 1 600 fill cells</text>
    <text x="438" y="118" font-size="11" font-weight="bold" fill="currentColor">mean = &#8722;9999.0</text>
    <text x="438" y="140" font-size="11" font-weight="bold" fill="currentColor">std  = 0.0</text>
    <text x="438" y="168" font-size="9.5" font-style="italic" fill="currentColor">one repeated value &#8212; and no error raised</text>
    <line x1="8" y1="212" x2="792" y2="212" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="232" font-size="10.5" fill="currentColor">A standard deviation of exactly zero on a continuous band is the clearest available symptom of an inverted mask.</text>
    <text x="8" y="252" font-size="10.5" font-weight="bold" fill="currentColor">Asserting a non-zero spread costs one line and catches the whole class.</text>
  </g>
</svg>

## Verify the fix

Invert the polarity deliberately once and confirm the suite fails:

```bash
pytest -q tests/test_masks.py -v
```

The polarity test should fail with its own message, and the statistics tests should fail with implausible values. If the statistics pass while the polarity test fails, the statistics are not using the mask at all — which is a third defect worth knowing about.

## Choosing a mechanism for new outputs

When a pipeline writes a raster, the mechanism it uses to mark fill is a decision worth making rather than inheriting from a default. Three considerations settle it.

**Can a legitimate measurement equal the sentinel?** If yes, a nodata value is unusable — the fill and the data are indistinguishable — and an alpha or mask band is required. This is why a sentinel of `0` is dangerous for any quantity that can legitimately be zero, and why `-9999` is conventional for elevation and useless for a signed difference raster.

**Does partial validity need to be expressed?** A cell that is half-covered by a resampled input has a meaningful intermediate alpha value and no meaningful sentinel. Only the alpha mechanism expresses it.

**What will consumers actually read?** A mask mechanism nobody downstream honours is worse than none, because it creates a false sense of coverage. Choosing the mechanism the consuming tools support is more important than choosing the most expressive one.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A three-question decision for choosing a fill mechanism when writing a raster. First, can a real measurement equal the sentinel value? If yes, a nodata value cannot be used and an alpha or mask band is required. Second, does partial validity need expressing? If yes, only an alpha band can carry it. Third, will consumers honour the mechanism? If not, choose the one they do support, because an unread mask creates false confidence. Otherwise a declared nodata value is the simplest sufficient choice.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Choosing the fill mechanism for a new output</title>
  <desc>Three sequential questions. The first asks whether a legitimate measurement could equal the sentinel value; if it could, a declared nodata value is unusable because fill and data become indistinguishable, so an alpha or mask band is required. The second asks whether partial validity must be expressed, such as a cell only half covered by a resampled input; if so, only an alpha band can carry that information. The third asks whether the downstream consumers actually honour the chosen mechanism, since a mask nothing reads creates false confidence about coverage. If none of the three forces a change, a declared nodata value is the simplest sufficient choice.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="330" height="46" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="50" font-size="11" font-weight="bold" fill="currentColor">1 &#183; Can a real measurement equal the sentinel?</text>
    <text x="24" y="66" font-size="9" fill="currentColor">zero for a difference raster; &#8722;9999 for a depth</text>
    <rect x="382" y="30" width="410" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="398" y="50" font-size="10.5" font-weight="bold" fill="currentColor">yes &#8594; a nodata value is unusable</text>
    <text x="398" y="66" font-size="9" fill="currentColor">fill and data are indistinguishable; use alpha or a mask band</text>
    <rect x="8" y="92" width="330" height="46" rx="7" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="112" font-size="11" font-weight="bold" fill="currentColor">2 &#183; Must partial validity be expressed?</text>
    <text x="24" y="128" font-size="9" fill="currentColor">a cell half covered by a resampled input</text>
    <rect x="382" y="92" width="410" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="398" y="112" font-size="10.5" font-weight="bold" fill="currentColor">yes &#8594; only an alpha band carries it</text>
    <text x="398" y="128" font-size="9" fill="currentColor">a sentinel is binary by construction</text>
    <rect x="8" y="154" width="330" height="46" rx="7" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="174" font-size="11" font-weight="bold" fill="currentColor">3 &#183; Will consumers honour it?</text>
    <text x="24" y="190" font-size="9" fill="currentColor">check the tools, not the specification</text>
    <rect x="382" y="154" width="410" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="398" y="174" font-size="10.5" font-weight="bold" fill="currentColor">no &#8594; use what they do read</text>
    <text x="398" y="190" font-size="9" fill="currentColor">an unread mask creates false confidence about coverage</text>
    <line x1="8" y1="220" x2="792" y2="220" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="240" font-size="10.5" fill="currentColor">If none of the three forces a change, a declared nodata value is the simplest mechanism that is sufficient &#8212; and the easiest to assert.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **A sentinel that is a legitimate value.** Zero as nodata for a difference raster masks every cell where the two inputs agreed, which is usually most of them. Choose a sentinel outside the physically possible range.
2. **Mask polarity flipped in a helper.** The most common instance is negating a rasterio mask to feed NumPy without checking, which produces statistics over the fill. The polarity test above is the only thing that catches it before a number is questioned.
3. **A fully-masked band.** Statistics over an entirely masked array return masked values rather than numbers, and comparisons against them are neither true nor false. Assert a non-zero valid count first.
4. **NaN treated as fill.** NaN is not the declared nodata and is not masked by it, but it propagates through every statistic. Check finiteness separately, and decide deliberately whether NaN should be masked.
5. **An alpha band on a dataset that also declares nodata.** Two mechanisms means two claims and no arbiter. Assert they agree, or remove one.
6. **Masks lost on write.** A driver that does not support an internal mask silently drops it, so a round trip loses coverage information that every previous test confirmed was correct. Read the artefact back and assert the mask survived.

## Conclusion

A mask is a claim about which cells count, and it is testable independently of the values it governs. Asserting that the declared fill is present, pinning the polarity in one place with a test that proves the conversion, comparing float sentinels with a tolerance, and reconciling alpha against nodata turns the mask from an assumption into a contract — the coverage half of [raster and grid assertions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/).

Record the mask's valid-cell count in the run summary alongside the statistics it governs, so a coverage change is visible as a number rather than inferred from a value that moved.

## Related

- [Raster and Grid Assertions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/) — the parent family and where masking sits within it.
- [Asserting Raster Band Statistics in pytest](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/asserting-raster-band-statistics-in-pytest/) — the statistics that depend on this mask being right.
- [Comparing Resampled Rasters with Tolerance](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/comparing-resampled-rasters-with-tolerance/) — how a mask changes shape under resampling.
- [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) — building fixtures whose fill is both declared and present.
