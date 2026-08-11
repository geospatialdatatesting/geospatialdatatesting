---
title: "Asserting Raster Band Statistics in pytest"
description: "Write band-statistic assertions that discriminate — masking nodata before computing, asserting the valid-cell count alongside every value, choosing relative versus absolute bounds by band semantics, and avoiding the dtype overflow that makes a difference look positive."
slug: asserting-raster-band-statistics-in-pytest
type: article
breadcrumb: "Raster Band Statistics"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: true
---
# Asserting Raster Band Statistics in pytest

A band statistic — a mean, a minimum, a valid-cell count — is the cheapest summary a raster offers and the easiest to assert wrongly. This guide sits beneath [raster and grid assertions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/) and shows how to write statistics assertions with rasterio 1.3+ and NumPy that actually discriminate: masking the fill before computing, asserting the population alongside the value, choosing the bound form from the band's semantics rather than by habit, and casting before any arithmetic so a difference cannot wrap into a positive number.

The failure this prevents is not a wrong number that looks wrong. It is a plausible number computed over the wrong population, which passes review, passes CI, and is discovered months later when a total does not reconcile.

## Root cause: the statistic and the population are two claims

`band.mean()` answers a question, and the question includes an unstated clause: *over which cells?* If nodata is unmasked, the answer covers fill as well as measurements. If a window was read, it covers that window. If a mask was applied upstream, it covers whatever survived. Every one of those produces a number, and none of them raises.

The consequence is that asserting a value alone is only half an assertion. The other half is the count of cells that contributed — the population — and it is the half that discriminates. A mean of 11.9 over 8,412 valid cells and a mean of 11.9 over 10,000 cells including 1,588 zeros are different results from a suite's point of view, and only the count tells them apart.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How the same array yields different statistics depending on what is counted. Reading the array raw includes every cell, so the fill value contributes to the mean and the count is the full cell total. Reading with masking enabled excludes the declared nodata cells, so the mean covers measurements only and the count is smaller. Reading a window covers only part of the raster, giving a third valid but different answer. All three produce a number and none raises, so only asserting the contributing cell count distinguishes them.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>One array, three populations, three means</title>
  <desc>A single band is read three ways. Reading it raw includes every cell, so the declared fill value contributes to the mean and the contributing count equals the full cell total. Reading it with masking enabled excludes the fill cells, so the mean covers measurements only and the contributing count is smaller. Reading a window covers only a sub-region, producing a third answer that is equally valid and equally different. All three calls return a number and none of them raises an error, so the only way a test can tell which population it measured is to assert the contributing cell count alongside the value.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="94" width="150" height="60" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="120" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">one band</text>
    <text x="83" y="138" text-anchor="middle" font-size="9" fill="currentColor">10 000 cells, 1 588 fill</text>
    <rect x="230" y="24" width="330" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="246" y="46" font-size="11" font-weight="bold" fill="currentColor">read raw &#8212; fill included</text>
    <text x="246" y="64" font-size="9.5" fill="currentColor">mean 11.9 &#183; contributing cells 10 000</text>
    <rect x="230" y="98" width="330" height="52" rx="8" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="246" y="120" font-size="11" font-weight="bold" fill="currentColor">read masked &#8212; fill excluded</text>
    <text x="246" y="138" font-size="9.5" fill="currentColor">mean 14.2 &#183; contributing cells 8 412</text>
    <rect x="230" y="172" width="330" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="246" y="194" font-size="11" font-weight="bold" fill="currentColor">read a window</text>
    <text x="246" y="212" font-size="9.5" fill="currentColor">mean 13.4 &#183; contributing cells 2 048</text>
    <rect x="596" y="98" width="196" height="52" rx="8" stroke-width="1.5"/>
    <text x="612" y="120" font-size="10.5" font-weight="bold" fill="currentColor">all three return a number</text>
    <text x="612" y="138" font-size="9" fill="currentColor">none of them raises</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M158 110 C 192 110, 188 50, 224 50" fill="none"/><polygon points="219,45 229,50 219,55" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="158" y1="124" x2="224" y2="124"/><polygon points="219,119 229,124 219,129" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M158 138 C 192 138, 188 198, 224 198" fill="none"/><polygon points="219,193 229,198 219,203" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="560" y1="124" x2="590" y2="124"/><polygon points="585,119 595,124 585,129" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="240" x2="792" y2="240" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="260" font-size="10.5" fill="currentColor">Asserting only the value cannot distinguish these three. Asserting the contributing count alongside it distinguishes all of them, and costs one line.</text>
  </g>
</svg>

## Parameter reference

| Element | Choice that discriminates | Common mistake |
|---------|---------------------------|----------------|
| Read call | `src.read(1, masked=True)` | `src.read(1)` — fill included |
| Population | Assert `valid_count` explicitly | Assert only the statistic |
| Bound form | Relative epsilon for magnitudes | Absolute for a quantity spanning orders |
| Bound form | Absolute for bounded quantities | Relative near zero |
| Arithmetic dtype | Cast to `float64` before differences | `uint8` subtraction wraps |
| Range check | Assert min and max against physical limits | Trust the mean alone |
| Failure message | Statistic, value, expected, population | "statistics differ" |

## Step-by-step implementation

The gate targets **rasterio 1.3+**, **NumPy** and **pytest 7+**.

### Step 1 — Read masked, always

Masking is a read-time decision, and getting it wrong contaminates everything downstream. Make it the only way the fixture is opened.

```python
import rasterio
import numpy as np

def read_band(path: str, band: int = 1) -> np.ma.MaskedArray:
    """Read one band with the declared nodata masked out."""
    with rasterio.open(path) as src:
        if src.nodata is None:
            raise AssertionError(f"{path}: no nodata declared — masking is not possible")
        return src.read(band, masked=True)
```

Raising when nodata is undeclared is deliberate. A raster with no declared fill either genuinely has none — in which case the contract should say so — or has fill that nothing will mask, which is the defect this whole guide exists to prevent.

### Step 2 — Compute the statistic and its population together

Returning both from one function makes it impossible to assert one without the other.

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class BandStats:
    mean: float
    minimum: float
    maximum: float
    valid_cells: int
    total_cells: int

def band_stats(arr: np.ma.MaskedArray) -> BandStats:
    valid = int(arr.count())            # unmasked cells only
    return BandStats(
        mean=float(arr.mean()),
        minimum=float(arr.min()),
        maximum=float(arr.max()),
        valid_cells=valid,
        total_cells=int(arr.size),
    )
```

### Step 3 — Assert the population first

The order matters for the same reason it matters elsewhere: a wrong population makes every value assertion meaningless, so failing on it first names the cause rather than a consequence.

```python
import pytest

EXPECTED_VALID = 8412
EXPECTED_MEAN = 14.2
REL_EPS = 0.01                     # 1% — the band is a magnitude, not a bounded ratio

def test_band_statistics(dem_path):
    stats = band_stats(read_band(dem_path))

    assert stats.valid_cells == EXPECTED_VALID, (
        f"population changed: {stats.valid_cells} valid of {stats.total_cells} "
        f"(expected {EXPECTED_VALID}) — the mean below is not comparable"
    )
    assert abs(stats.mean - EXPECTED_MEAN) / EXPECTED_MEAN <= REL_EPS, (
        f"mean {stats.mean:.3f} outside {REL_EPS:.1%} of {EXPECTED_MEAN} "
        f"over {stats.valid_cells} cells"
    )
```

### Step 4 — Bound the range as well as the centre

A mean can be correct while individual cells are impossible. For any physically bounded quantity, the range assertion is the one that catches an overshoot from interpolation or a wrapped dtype.

```python
def test_band_values_are_physically_possible(reflectance_path):
    stats = band_stats(read_band(reflectance_path))
    assert 0.0 <= stats.minimum, f"negative reflectance: {stats.minimum}"
    assert stats.maximum <= 1.0, f"reflectance above unity: {stats.maximum}"
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Choosing between a relative and an absolute bound from the band's semantics. A magnitude such as elevation or population density spans orders of magnitude, so a relative epsilon scales with the value and an absolute bound is either too tight at the low end or too loose at the high end. A bounded ratio such as reflectance or a percentage occupies a fixed range, so an absolute bound is meaningful everywhere while a relative one becomes meaningless as values approach zero. A count occupies a discrete range where an exact assertion is usually right. Choosing by habit rather than by semantics produces bounds that fail for correct data at one end of the range.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Bound form follows the band's semantics</title>
  <desc>Three band semantics with the bound form each requires. A magnitude such as elevation or population density spans several orders of magnitude, so a relative epsilon is correct because it scales with the value, whereas an absolute bound is simultaneously too tight at the low end of the range and too loose at the high end. A bounded ratio such as reflectance or a percentage occupies a fixed interval, so an absolute bound applies uniformly while a relative bound becomes meaningless as the value approaches zero. A count is discrete and usually admits an exact assertion. A closing note records that choosing the bound form by habit rather than by the band's semantics produces assertions that fail for correct data at one end of the range.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">BAND SEMANTICS</text>
    <text x="252" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">USE</text>
    <text x="440" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">BECAUSE</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="38" width="220" height="52" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="60" font-size="11" font-weight="bold" fill="currentColor">Magnitude</text>
    <text x="24" y="78" font-size="9" fill="currentColor">elevation, density, count per cell</text>
    <text x="252" y="68" font-size="10.5" font-weight="bold" fill="currentColor">relative epsilon</text>
    <text x="440" y="60" font-size="10" fill="currentColor">spans orders of magnitude &#8212; an absolute bound</text>
    <text x="440" y="78" font-size="10" fill="currentColor">is too tight low and too loose high</text>
    <rect x="8" y="102" width="220" height="52" rx="7" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="124" font-size="11" font-weight="bold" fill="currentColor">Bounded ratio</text>
    <text x="24" y="142" font-size="9" fill="currentColor">reflectance, percentage, index</text>
    <text x="252" y="132" font-size="10.5" font-weight="bold" fill="currentColor">absolute bound</text>
    <text x="440" y="124" font-size="10" fill="currentColor">fixed interval &#8212; a relative bound becomes</text>
    <text x="440" y="142" font-size="10" fill="currentColor">meaningless as the value approaches zero</text>
    <rect x="8" y="166" width="220" height="52" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="188" font-size="11" font-weight="bold" fill="currentColor">Discrete class</text>
    <text x="24" y="206" font-size="9" fill="currentColor">land cover, category code</text>
    <text x="252" y="196" font-size="10.5" font-weight="bold" fill="currentColor">exact set equality</text>
    <text x="440" y="188" font-size="10" fill="currentColor">any interpolation is itself the defect &#8212;</text>
    <text x="440" y="206" font-size="10" fill="currentColor">an intermediate value must not exist</text>
    <line x1="8" y1="234" x2="792" y2="234" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="254" font-size="10.5" fill="currentColor">Choosing by habit rather than by semantics produces bounds that fail for correct data at one end of the range and pass for defects at the other.</text>
  </g>
</svg>

## Verify the fix

Provoke the population failure once to confirm the assertion order works:

```bash
pytest -q tests/test_band_stats.py -v
```

Temporarily read without `masked=True` and confirm the *count* assertion fails first, with a message naming both counts. If instead the mean assertion fails first, the ordering is wrong and a future reader will be sent to investigate a value that was never the problem.

## The dtype trap in difference assertions

Comparing two bands is the most common raster assertion after a single statistic, and it has a failure mode that produces no error and a confidently wrong answer. Unsigned integer arithmetic wraps: subtracting 10 from 4 in `uint8` yields 250, not −6. A difference raster computed that way has a plausible dtype, a plausible range, and values that are the arithmetic complement of the truth in exactly the cells where the second band exceeds the first.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why an unsigned difference wraps and what casting fixes. Subtracting two unsigned eight-bit bands where the second value exceeds the first produces a wrapped result of 250 rather than negative 6, and the resulting difference raster looks plausible while being wrong wherever the second band was larger. Casting both bands to a signed or floating type before the subtraction produces the correct negative value. The note records that a mean over the wrapped raster is also plausible, so only a range assertion or the cast itself catches the defect.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>uint8 subtraction wraps; casting first does not</title>
  <desc>Two computations of the same difference. In the first, two unsigned eight-bit bands are subtracted directly; where the second value of ten exceeds the first value of four the result wraps to two hundred and fifty instead of negative six, and the resulting difference raster is plausible in dtype and range while being wrong in every cell where the second band was larger. In the second, both bands are cast to a signed or floating type before the subtraction, so the same cells yield negative six as intended. A closing note records that a mean computed over the wrapped raster is also plausible, so the defect is caught only by a range assertion or by the cast itself.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Direct subtraction on uint8</text>
    <rect x="8" y="32" width="150" height="44" rx="7" stroke-width="1.4"/>
    <text x="83" y="52" text-anchor="middle" font-size="10.5" fill="currentColor">band A cell = 4</text>
    <text x="83" y="68" text-anchor="middle" font-size="10.5" fill="currentColor">band B cell = 10</text>
    <rect x="196" y="32" width="200" height="44" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="212" y="52" font-size="10.5" font-family="monospace" fill="currentColor">A - B  # uint8</text>
    <text x="212" y="68" font-size="9" fill="currentColor">wraps below zero</text>
    <rect x="434" y="32" width="180" height="44" rx="7" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="450" y="59" font-size="11" font-weight="bold" fill="currentColor">result = 250</text>
    <rect x="652" y="32" width="140" height="44" rx="7" stroke-width="1.4"/>
    <text x="668" y="52" font-size="9.5" fill="currentColor">dtype plausible</text>
    <text x="668" y="68" font-size="9.5" fill="currentColor">range plausible</text>
    <text x="8" y="128" font-size="11.5" font-weight="bold" fill="currentColor">Cast first</text>
    <rect x="8" y="140" width="150" height="44" rx="7" stroke-width="1.4"/>
    <text x="83" y="160" text-anchor="middle" font-size="10.5" fill="currentColor">band A cell = 4</text>
    <text x="83" y="176" text-anchor="middle" font-size="10.5" fill="currentColor">band B cell = 10</text>
    <rect x="196" y="140" width="200" height="44" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="212" y="160" font-size="10.5" font-family="monospace" fill="currentColor">A.astype(&#34;f8&#34;) - B</text>
    <text x="212" y="176" font-size="9" fill="currentColor">signed arithmetic</text>
    <rect x="434" y="140" width="180" height="44" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="450" y="167" font-size="11" font-weight="bold" fill="currentColor">result = &#8722;6</text>
    <rect x="652" y="140" width="140" height="44" rx="7" stroke-width="1.4"/>
    <text x="668" y="167" font-size="9.5" fill="currentColor">as intended</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="158" y1="54" x2="190" y2="54"/><polygon points="185,49 195,54 185,59" fill="currentColor" stroke="none"/>
      <line x1="396" y1="54" x2="428" y2="54"/><polygon points="423,49 433,54 423,59" fill="currentColor" stroke="none"/>
      <line x1="614" y1="54" x2="646" y2="54"/><polygon points="641,49 651,54 641,59" fill="currentColor" stroke="none"/>
      <line x1="158" y1="162" x2="190" y2="162"/><polygon points="185,157 195,162 185,167" fill="currentColor" stroke="none"/>
      <line x1="396" y1="162" x2="428" y2="162"/><polygon points="423,157 433,162 423,167" fill="currentColor" stroke="none"/>
      <line x1="614" y1="162" x2="646" y2="162"/><polygon points="641,157 651,162 641,167" fill="currentColor" stroke="none"/>
    </g>
    <line x1="8" y1="212" x2="792" y2="212" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="232" font-size="10.5" fill="currentColor">A mean over the wrapped raster is also plausible. Only a range assertion &#8212; or performing the cast in the first place &#8212; catches this.</text>
  </g>
</svg>

## Choosing which statistics are worth asserting

Not every summary a band offers is worth a test. Three are, one is conditional, and two are usually noise.

**The valid-cell count** is the most valuable single number in a raster suite, because it is sensitive to almost every structural defect — a changed mask, a truncated read, a shifted window, an extra fill value — and insensitive to the ordinary variation that makes value assertions brittle. If a suite asserts one thing about a band, this is the one.

**The mean** is the workhorse: sensitive enough to catch a scaling error, a unit change or a wrong band, and stable enough not to move when a handful of cells do. Bound it relatively for magnitudes and absolutely for ratios.

**The min and max** are the range assertion, and they catch what the mean cannot: interpolation overshoot, wrapped arithmetic, and impossible values in a physically bounded quantity. They are cheap and they fail loudly.

**The standard deviation** is conditional. It catches a smoothing or sharpening that leaves the mean untouched, which is genuinely useful after any resampling — and it is unstable on small fixtures, so it belongs on production-shaped data in a scheduled run rather than in a fast lane.

**The median and the mode** are usually noise in a continuous band, because both move discontinuously with small changes in the data and produce failures nobody can attribute. The exception is a categorical band, where the mode is the dominant class and asserting it is exactly right.

The general principle is to prefer statistics that move for the reasons you care about and stay still otherwise. A suite full of assertions that fail for legitimate data variation trains a team to widen thresholds, and once that habit exists the sensitivity that would have caught a real defect has already been spent.

## Failure modes and edge cases

1. **A fully-masked band.** If every cell is nodata, `mean()` on a masked array returns a masked value rather than a number, and comparisons against it are neither true nor false. Assert `valid_cells > 0` before any statistic.
2. **Float nodata compared by equality.** A nodata value of `-9999.0` stored as `float32` may not compare exactly equal to the declared `float64` constant, leaving a few fill cells unmasked. Compare with a tolerance, or declare the value in the band's own dtype.
3. **NaN in the data.** NaN is not masked by a nodata declaration and propagates through every statistic, turning a mean into NaN — which compares `False` against any bound, so an assertion using `<=` silently passes. Check for finiteness explicitly.
4. **Relative bounds near zero.** A relative epsilon on a quantity whose expected value is close to zero produces an absurdly tight bound. Switch to an absolute bound whenever the expected value can approach zero.
5. **Statistics cached in the file.** Some drivers store precomputed statistics in metadata, and those can be stale relative to the pixel data. Compute from the array rather than reading the cached values, or assert that the two agree.
6. **Comparing across different windows.** Two statistics computed over different windows are not comparable however close their values look. Recording the window alongside the statistic makes that visible in the report rather than in someone's assumption.

## Conclusion

A band statistic assertion is two claims, and most suites make only one of them. Reading masked, asserting the contributing cell count before the value, choosing the bound form from the band's semantics, and casting before any difference converts a check that passes over plausible-looking errors into one that names the population it measured — the statistics layer of [raster and grid assertions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/).

## Related

- [Raster and Grid Assertions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/) — the parent family and where statistics sit within it.
- [Testing Nodata and Mask Handling in rasterio](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/testing-nodata-and-mask-handling-in-rasterio/) — building the mask these statistics depend on.
- [Comparing Resampled Rasters with Tolerance](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/raster-and-grid-assertions/comparing-resampled-rasters-with-tolerance/) — which statistics survive a resampling and which do not.
- [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) — fixtures whose declared nodata is actually present in the array.
