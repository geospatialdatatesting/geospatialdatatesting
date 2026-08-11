---
title: "Asserting CRS Round-Trip Accuracy in pytest"
description: "Write a pytest gate that bounds coordinate displacement across a CRS round trip — choosing fixture points that span the projection domain, recording the residual distribution rather than a maximum, and separating systematic offset from magnitude-scaled drift."
slug: asserting-crs-round-trip-accuracy-in-pytest
type: article
breadcrumb: "CRS Round-Trip Accuracy"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: true
---
# Asserting CRS Round-Trip Accuracy in pytest

A round-trip assertion transforms a coordinate into a target reference system and back, then bounds how far it moved. It is the cheapest numerical check available on a spatial pipeline and the most commonly written badly, because the obvious version — one point, one threshold, one maximum — passes in almost every situation including the broken ones. This guide sits beneath [coordinate reference system testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) and shows how to build the version that actually discriminates: a fixture set chosen to span the projection domain, a recorded residual distribution rather than a scalar, and a failure message that names which of the three signature defects occurred.

## Root cause: why a single point proves nothing

Projection error is not uniform across a coordinate reference system. It is smallest at the projection's origin and grows towards the edges of the valid area, because that is what a projection *is* — a mapping that trades distortion in one place for accuracy in another. A round trip measured at the centre of a zone therefore returns a near-zero residual for almost any transformation, correct or not, and a suite anchored there is measuring the projection's design rather than the pipeline's behaviour.

The second reason a naive round trip is weak is structural rather than geographic. The assertion compares $T^{-1}(T(p))$ against $p$, which validates the transformation against its own inverse. Two errors that cancel — as they do whenever the forward and inverse both omit the same datum grid — produce a residual of exactly zero. The check is not merely insensitive in that case; it is blind by construction.

$$r(p) = \lVert T^{-1}(T(p)) - p \rVert, \qquad \text{gate: } \max_{p \in P} r(p) \le \tau$$

Everything useful about the assertion is in how $P$ is chosen and what is recorded besides the maximum.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How round-trip residual varies across a projection zone. The residual is drawn as a curve that is near zero at the projection origin in the centre and rises steeply towards both edges of the valid area. A single test point placed at the origin sits in the flat region and reports a residual far below the tolerance line, so the assertion passes. Test points placed near the edges sit above the tolerance line and would have failed. The conclusion is that where the fixture points are placed decides whether the assertion can discriminate at all.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Residual across a projection zone, and where the fixture points sit</title>
  <desc>A curve of round-trip residual plotted across the width of a projection zone. The curve is close to zero in the centre, at the projection origin, and rises steeply towards each edge of the valid area. A horizontal dashed line marks the tolerance. A single fixture point placed at the centre sits well below the tolerance and reports a comfortable pass. Two further points placed near the left and right edges sit above the tolerance line and would have failed the same assertion. A caption states that the placement of the fixture points, not the threshold, decides whether the assertion can discriminate.</desc>
  <g font-family="sans-serif">
    <line x1="60" y1="30" x2="60" y2="180" stroke-width="1.4"/>
    <line x1="60" y1="180" x2="760" y2="180" stroke-width="1.4"/>
    <text x="10" y="40" font-size="10" fill="currentColor">residual</text>
    <text x="400" y="204" text-anchor="middle" font-size="10" fill="currentColor">position across the zone</text>
    <text x="70" y="196" font-size="9.5" fill="currentColor">west edge</text>
    <text x="400" y="196" text-anchor="middle" font-size="9.5" fill="currentColor">origin</text>
    <text x="750" y="196" text-anchor="end" font-size="9.5" fill="currentColor">east edge</text>
    <path d="M80 44 C 200 150, 320 174, 410 175 C 500 174, 620 150, 740 44" stroke-width="2.2" stroke="var(--brand, currentColor)" fill="none"/>
    <line x1="60" y1="120" x2="760" y2="120" stroke-width="1.4" stroke-dasharray="6 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="66" y="114" font-size="9.5" font-weight="bold" fill="currentColor">tolerance</text>
    <circle cx="410" cy="175" r="6" stroke-width="1.8" stroke="var(--accent-blue, currentColor)"/>
    <text x="410" y="152" text-anchor="middle" font-size="9.5" font-weight="bold" fill="currentColor">the single test point</text>
    <text x="410" y="166" text-anchor="middle" font-size="9" fill="currentColor">passes comfortably</text>
    <circle cx="110" cy="76" r="6" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <circle cx="710" cy="76" r="6" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="124" y="72" font-size="9.5" font-weight="bold" fill="currentColor">would have failed</text>
    <text x="696" y="72" text-anchor="end" font-size="9.5" font-weight="bold" fill="currentColor">would have failed</text>
    <line x1="8" y1="228" x2="792" y2="228" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="248" font-size="10.5" fill="currentColor">The placement of the fixture points, not the threshold, decides whether this assertion can discriminate at all.</text>
    <text x="8" y="264" font-size="10.5" font-weight="bold" fill="currentColor">A centroid drawn from the data lands in the flat region almost every time.</text>
  </g>
</svg>

## Parameter reference

| Element | Choice that discriminates | Choice that does not |
|---------|---------------------------|----------------------|
| Fixture points | Origin, edge, outside, zone boundary, monument | A centroid from the data |
| Reference for comparison | At least one externally-published coordinate | Only the transformation's own inverse |
| Recorded statistic | Mean, p95, max, and the worst coordinate | The maximum alone |
| Tolerance unit | Metres, after projecting | Degrees, as stored |
| Failure message | Rule, point, measured value, threshold | "round trip failed" |
| Transformer construction | `always_xy=True`, `errcheck=True` | Defaults |

## Step-by-step implementation

The gate below targets **pyproj 3.6+**, **pytest 7+** and a projected CRS in metres.

### Step 1 — Declare the fixture set by role

Name each point for what it exercises. The names appear in the failure output, which is what makes a red build interpretable.

```python
import pytest

# Each point is chosen for what it exercises, not sampled from the data.
FIXTURE_POINTS = {
    "origin":        (-2.0, 49.0),      # projection origin — residual should be ~0
    "zone_edge":     (1.76, 55.8),      # maximum scale distortion inside the area
    "outside_area":  (12.0, 55.8),      # must fail loudly, not return a plausible value
    "zone_boundary": (-6.0, 55.0),      # where PROJ may switch operations
}

# Published in both frames — the only external reference in the set.
MONUMENT = {"wgs84": (-1.542324, 53.797416), "target": (429157.19, 434005.51)}

TOLERANCE_M = 0.01
```

### Step 2 — Measure the residual, do not assert yet

Separating measurement from assertion is what allows the distribution to be recorded. A function that returns numbers is also far easier to use from a diagnostic script.

```python
from pyproj import Transformer

FWD = Transformer.from_crs("EPSG:4326", "EPSG:27700", always_xy=True, errcheck=True)
INV = Transformer.from_crs("EPSG:27700", "EPSG:4326", always_xy=True, errcheck=True)

def round_trip_residual_m(lon: float, lat: float) -> float:
    """Displacement in metres after a forward-and-back transform."""
    east, north = FWD.transform(lon, lat)
    lon2, lat2 = INV.transform(east, north)
    # Compare in the projected frame so the residual is already in metres.
    e2, n2 = FWD.transform(lon2, lat2)
    return ((e2 - east) ** 2 + (n2 - north) ** 2) ** 0.5
```

### Step 3 — Assert per point, with the role in the message

Parametrising by name gives one test per role, so a failure identifies which property broke without any further investigation.

```python
@pytest.mark.parametrize("role", ["origin", "zone_edge", "zone_boundary"])
def test_round_trip_within_budget(role):
    lon, lat = FIXTURE_POINTS[role]
    residual = round_trip_residual_m(lon, lat)
    assert residual <= TOLERANCE_M, (
        f"{role}: round-trip residual {residual:.4f} m exceeds {TOLERANCE_M} m "
        f"at ({lon}, {lat})"
    )

def test_outside_valid_area_raises():
    lon, lat = FIXTURE_POINTS["outside_area"]
    with pytest.raises(Exception):
        FWD.transform(lon, lat)     # errcheck=True turns infinity into a raise
```

### Step 4 — Anchor against external truth

The round trip cannot see errors its inverse shares, so one assertion must compare against a value the transformation did not produce.

```python
def test_monument_matches_published_position():
    east, north = FWD.transform(*MONUMENT["wgs84"])
    ex, ny = MONUMENT["target"]
    drift = ((east - ex) ** 2 + (north - ny) ** 2) ** 0.5
    assert drift <= 0.05, (
        f"monument sits {drift:.3f} m from its published position — "
        f"a compensating error the round trip cannot detect"
    )
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Which assertion catches which defect. The origin point catches a structurally wrong transformation such as a swapped axis or an entirely incorrect coordinate reference system. The zone-edge point catches a wrong zone or an approximate transformation. The outside-area point catches a transformation that returns a plausible value instead of failing. The zone-boundary point catches PROJ selecting different operations for neighbouring features. The monument catches compensating errors shared by the forward and inverse transformations. A footer notes that removing any one row removes a class of defect entirely.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Each fixture point and the defect only it can catch</title>
  <desc>Five rows pairing a fixture point with the defect class it is uniquely able to detect. The origin point catches structurally wrong transformations such as a swapped axis order or an entirely incorrect target system, because a correct transformation has essentially no residual there. The zone-edge point catches a wrong zone selection or an approximate transformation, because distortion is greatest at the edge. The outside-area point catches a transformation that returns a plausible coordinate instead of failing for input beyond its valid domain. The zone-boundary point catches PROJ selecting different operations for adjacent features, producing a discontinuity mid-dataset. The published monument catches compensating errors shared by the forward and inverse transformations, which no round trip can see. A footer records that dropping any single row removes an entire defect class from coverage.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">FIXTURE POINT</text>
    <text x="270" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">THE DEFECT ONLY IT CATCHES</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="236" height="34" rx="6" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="58" font-size="10.5" font-weight="bold" fill="currentColor">origin</text>
    <text x="270" y="58" font-size="10" fill="currentColor">structurally wrong transform &#8212; swapped axis, wrong target</text>
    <rect x="8" y="80" width="236" height="34" rx="6" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="102" font-size="10.5" font-weight="bold" fill="currentColor">zone edge</text>
    <text x="270" y="102" font-size="10" fill="currentColor">wrong zone, or an approximate operation</text>
    <rect x="8" y="124" width="236" height="34" rx="6" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="146" font-size="10.5" font-weight="bold" fill="currentColor">outside the valid area</text>
    <text x="270" y="146" font-size="10" fill="currentColor">a plausible value returned instead of a failure</text>
    <rect x="8" y="168" width="236" height="34" rx="6" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="190" font-size="10.5" font-weight="bold" fill="currentColor">zone boundary</text>
    <text x="270" y="190" font-size="10" fill="currentColor">two operations applied within one dataset</text>
    <rect x="8" y="212" width="236" height="34" rx="6" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="234" font-size="10.5" font-weight="bold" fill="currentColor">published monument</text>
    <text x="270" y="234" font-size="10" fill="currentColor">compensating errors &#8212; nothing else can see these</text>
  </g>
</svg>

## Verify the fix

Run the CRS suite on its own, first, so a failure here is not buried among geometry results:

```bash
pytest -q tests/test_crs_roundtrip.py -v
```

Each parametrised case reports its role, so a failing run names the property that broke — `zone_edge` failing alone points at zone selection, while every case failing together points at the operation or the environment.

## Recording the distribution, not the maximum

A gate that emits one number cannot distinguish the two numerical defect signatures, and they have opposite remedies. Record four values per run and the diagnosis becomes immediate: the mean residual, the 95th percentile, the maximum, and the coordinate at which the maximum occurred.

When the mean sits close to the maximum, every point moved by roughly the same amount — a **systematic offset**, almost always a missing datum grid, fixed by installing the grid package rather than by widening the budget. When the mean is far below the maximum and the worst point is at the edge of the domain, the error scales with position — **magnitude-scaled drift**, meaning precision loss or a wrong zone, and the only signature where a tolerance conversation is legitimate.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 258" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two residual distributions that produce the same maximum but mean different things. In the systematic case every fixture point reports nearly the same residual, so the mean sits close to the maximum and the diagnosis is a missing datum grid. In the magnitude-scaled case most points report near-zero residuals while the edge points report large ones, so the mean sits far below the maximum and the diagnosis is precision loss or a wrong zone. A note records that a gate emitting only the maximum reports these two identically.">
  <rect class="svg-bg" x="0" y="0" width="800" height="258" fill="var(--bg)"/>
  <title>Same maximum, opposite diagnoses</title>
  <desc>Two bar charts of per-point residuals sharing an identical maximum value. In the first, labelled systematic, all five bars are nearly the same height, so the mean sits just below the maximum; the diagnosis given is a missing datum grid and the remedy is to install the grid package. In the second, labelled magnitude-scaled, three bars are near zero and two are tall, so the mean sits far below the maximum; the diagnosis is precision loss or an incorrect zone and the remedy is to partition by zone before considering the threshold. A closing note states that a gate reporting only the maximum presents these two situations identically.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Systematic &#8212; mean &#8776; max</text>
    <line x1="20" y1="140" x2="360" y2="140" stroke-width="1.3"/>
    <g stroke-width="1.5" stroke="var(--accent-purple, currentColor)">
      <rect x="34" y="52" width="46" height="88"/><rect x="100" y="56" width="46" height="84"/><rect x="166" y="50" width="46" height="90"/>
      <rect x="232" y="54" width="46" height="86"/><rect x="298" y="52" width="46" height="88"/>
    </g>
    <line x1="20" y1="50" x2="360" y2="50" stroke-width="1.3" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="26" y="44" font-size="9" fill="currentColor">max</text>
    <text x="20" y="164" font-size="10" fill="currentColor">every point moved the same distance</text>
    <text x="20" y="182" font-size="10.5" font-weight="bold" fill="currentColor">&#8594; missing datum grid &#183; install it</text>
    <text x="432" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Magnitude-scaled &#8212; mean &#8810; max</text>
    <line x1="444" y1="140" x2="784" y2="140" stroke-width="1.3"/>
    <g stroke-width="1.5" stroke="var(--accent-blue, currentColor)">
      <rect x="458" y="50" width="46" height="90"/><rect x="524" y="128" width="46" height="12"/><rect x="590" y="132" width="46" height="8"/>
      <rect x="656" y="126" width="46" height="14"/><rect x="722" y="52" width="46" height="88"/>
    </g>
    <line x1="444" y1="50" x2="784" y2="50" stroke-width="1.3" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="450" y="44" font-size="9" fill="currentColor">max</text>
    <text x="444" y="164" font-size="10" fill="currentColor">only the edge points moved</text>
    <text x="444" y="182" font-size="10.5" font-weight="bold" fill="currentColor">&#8594; precision or zone &#183; partition, then re-measure</text>
    <line x1="8" y1="204" x2="792" y2="204" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="224" font-size="10.5" fill="currentColor">A gate that reports only the maximum presents these two identically &#8212; and their remedies are an environment fix and a data-partitioning decision.</text>
    <text x="8" y="244" font-size="10.5" font-weight="bold" fill="currentColor">Emit the distribution as a run artefact; it costs four numbers.</text>
  </g>
</svg>

### Where the gate belongs and how often it runs

The whole fixture set transforms in single-digit milliseconds, so cost is not a reason to defer this check. It belongs in the fast pre-merge tier, running before any geometry assertion, because a CRS failure invalidates every geometric result that follows and reporting it first turns a long red build into a short accurate one.

There is a second placement worth adding: the same assertions, run as a start-up guard rather than as tests. A guard that executes before collection and aborts the session on failure produces one clear message instead of a suite full of geometry failures that are all consequences of the same environment problem. The tests remain useful as a record of what is asserted; the guard is what makes a mis-provisioned runner comprehensible.

For the fuller sweep — dozens of points across the domain rather than five — a nightly schedule is the right home. Its purpose is different: not to gate a change, but to watch the residual distribution over time, so a slow degradation caused by a drifting data package becomes visible as a trend rather than as a sudden threshold breach months later.

## Failure modes and edge cases

1. **Comparing residuals in degrees.** A tolerance of `0.01` is one centimetre in a metric projection and roughly a kilometre in EPSG:4326. Project before measuring, and carry the unit in the constant's name.
2. **A monument near the diagonal.** If the reference point's easting and northing are numerically similar, an axis-order swap produces almost no drift and passes. Choose a point whose coordinates differ substantially.
3. **Reusing one transformer for both directions.** Constructing a single transformer and inverting its arguments can select a different operation than constructing the inverse explicitly. Build both, and assert both.
4. **Silent infinity.** Without `errcheck=True`, an out-of-domain coordinate returns infinity, the residual computes as `NaN`, and a comparison against a threshold is `False` — so the assertion *passes*. Always construct with the check enabled.
5. **Fixture points inside a single zone for multi-zone data.** A dataset spanning two UTM zones needs a fixture set per zone; one set measured in the first zone says nothing about the second.
6. **Treating a stable non-zero residual as acceptable.** A residual that is small but consistently non-zero at the origin indicates a real transformation difference, not floating-point noise. Noise is random in direction; a constant is not.

## Conclusion

A round-trip assertion is worth writing only if it can fail for the right reasons. Choosing fixture points by role rather than by sampling, anchoring at least one comparison against an externally-published coordinate, constructing transformers with explicit axis order and error checking, and recording the residual distribution rather than a maximum turns a check that always passes into one that names its own defect — the fidelity half of [coordinate reference system testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/).

## Related

- [Coordinate Reference System Testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) — the parent layer and the three properties this gate covers one of.
- [Testing Datum Shifts with pyproj Transformer](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/testing-datum-shifts-with-pyproj-transformer/) — pinning the operation whose fidelity this measures.
- [Setting Up Spatial Tolerance Thresholds in Assertions](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/setting-up-spatial-tolerance-thresholds-in-assertions/) — deriving the budget rather than inheriting it.
- [Detecting Missing PROJ Grid Files in CI](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/detecting-missing-proj-grid-files-in-ci/) — catching the environment cause of a systematic offset before the suite runs.
