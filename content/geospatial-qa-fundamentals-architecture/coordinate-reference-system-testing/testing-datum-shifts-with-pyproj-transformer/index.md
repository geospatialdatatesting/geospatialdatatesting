---
title: "Testing Datum Shifts with pyproj Transformer"
description: "Pin and test datum transformations with pyproj 3.6+ — selecting the operation explicitly instead of letting PROJ rank it, asserting the reported accuracy, handling always_xy, and catching the grid-file fallback that moves every coordinate by a metre."
slug: testing-datum-shifts-with-pyproj-transformer
type: article
breadcrumb: "Testing Datum Shifts"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: true
---
# Testing Datum Shifts with pyproj Transformer

A datum shift is the part of a coordinate transformation that changes the reference frame rather than the map projection, and it is where the largest silent errors in a spatial pipeline come from. This guide sits beneath [coordinate reference system testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) and shows how to construct a `pyproj.Transformer` whose behaviour is pinned rather than inferred, how to assert that PROJ selected the operation you intended, and how to detect the fallback that occurs when a datum grid file is unavailable. The specific defect this prevents is the one that produces no error at all: a transformation that succeeds, returns plausible coordinates, and places every feature one to two metres from where it belongs.

## Why the default transformer is not deterministic

`Transformer.from_crs(src, dst)` asks PROJ for *a* path between two coordinate reference systems, and between many datum pairs there are several. A high-accuracy path uses a datum grid — a file of interpolated shifts derived from survey observations — and typically reports sub-decimetre accuracy. A low-accuracy path uses a seven-parameter Helmert transformation or, worse, no shift at all, and can be metres out at the edges of the area.

PROJ ranks the candidates and returns the best one *it can actually use*, which is the key qualification. If the grid file is absent from the environment, the high-accuracy operation is not available, the ranking silently promotes the next candidate, and the transformation proceeds. No exception is raised, because from PROJ's point of view nothing went wrong: it was asked for a transformation and it supplied one.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How PROJ selects a transformation and why the choice can change silently. A request for a transformation between two datums produces a ranked list of candidate operations. The top candidate uses a datum grid file and reports sub-decimetre accuracy. The second uses a Helmert parameter set and reports about one metre. The third is a null transformation reporting several metres. PROJ returns the highest-ranked candidate whose requirements are satisfied, so an environment missing the grid file silently receives the second candidate. Nothing in the returned coordinates indicates which one was used.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>Candidate operations and the silent promotion</title>
  <desc>A request for a transformation between two datums yields a ranked list of three candidate operations. The first uses a datum grid file and reports accuracy better than a decimetre. The second uses a Helmert parameter set and reports roughly one metre. The third performs no shift at all and reports several metres. PROJ returns the highest-ranked candidate whose requirements the environment satisfies, so when the grid file is absent the second candidate is used instead of the first, with no error raised. A closing note records that nothing in the returned coordinates reveals which candidate was applied.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="100" width="150" height="56" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="124" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">from_crs(src, dst)</text>
    <text x="83" y="141" text-anchor="middle" font-size="9" fill="currentColor">no operation named</text>
    <rect x="222" y="26" width="330" height="52" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="238" y="48" font-size="11" font-weight="bold" fill="currentColor">1 &#183; grid-file operation</text>
    <text x="238" y="66" font-size="9.5" fill="currentColor">accuracy &lt; 0.1 m &#183; needs the grid present</text>
    <rect x="222" y="102" width="330" height="52" rx="8" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="238" y="124" font-size="11" font-weight="bold" fill="currentColor">2 &#183; Helmert parameters</text>
    <text x="238" y="142" font-size="9.5" fill="currentColor">accuracy &#8776; 1 m &#183; always available</text>
    <rect x="222" y="178" width="330" height="52" rx="8" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="238" y="200" font-size="11" font-weight="bold" fill="currentColor">3 &#183; null transformation</text>
    <text x="238" y="218" font-size="9.5" fill="currentColor">accuracy &#8776; several m &#183; last resort</text>
    <rect x="596" y="102" width="196" height="52" rx="8" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="612" y="124" font-size="10.5" font-weight="bold" fill="currentColor">grid absent &#8594; you get 2</text>
    <text x="612" y="142" font-size="9" fill="currentColor">no exception, no warning</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M158 116 C 190 116, 186 52, 216 52" fill="none"/><polygon points="211,47 221,52 211,57" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="158" y1="128" x2="216" y2="128"/><polygon points="211,123 221,128 211,133" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M158 140 C 190 140, 186 204, 216 204" fill="none"/><polygon points="211,199 221,204 211,209" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="552" y1="128" x2="590" y2="128"/><polygon points="585,123 595,128 585,133" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="248" x2="792" y2="248" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="266" font-size="10.5" fill="currentColor">Nothing in the returned coordinates says which candidate ran. The difference between rows one and two is roughly a metre, everywhere, in the same direction.</text>
  </g>
</svg>

The consequence is an environment-dependent pipeline: correct on a machine with the full PROJ data package, quietly one metre out on one without it. Because the offset is constant, no per-feature check notices, and the data looks entirely reasonable until someone overlays it on an authoritative reference.

## Parameter reference

| Construct | Purpose | Failure it prevents |
|-----------|---------|---------------------|
| `Transformer.from_crs(a, b, always_xy=True)` | Fixes coordinate order to easting-northing | Latitude/longitude inversion |
| `TransformerGroup(a, b)` | Lists every candidate operation | Blind reliance on PROJ's ranking |
| `.transformers[i].description` | Names the operation actually selected | Silent substitution after an upgrade |
| `.accuracy` | Reported accuracy in metres | A coarse fallback passing as precise |
| `.unavailable_operations` | Candidates PROJ could not use | A missing grid file, named explicitly |
| `Transformer.from_pipeline(...)` | Pins an exact operation string | Any re-ranking at all |
| `errcheck=True` | Raises rather than returning infinity | Out-of-domain input passing silently |

## Step-by-step implementation

The pattern below targets **pyproj 3.6+** against **PROJ 9.x**, and produces a transformer whose behaviour is asserted rather than assumed.

### Step 1 — Enumerate the candidates before choosing

`TransformerGroup` exposes what `from_crs` hides. Run it once, in development, to see what your environment actually offers.

```python
from pyproj.transformer import TransformerGroup

group = TransformerGroup("EPSG:4326", "EPSG:27700")
for t in group.transformers:
    print(f"{t.accuracy:>6} m  {t.description}")
for missing in group.unavailable_operations:
    print("UNAVAILABLE:", missing.name)     # names the grid file you are missing
```

The `unavailable_operations` list is the important half. An entry there means PROJ knows of a better operation and cannot use it, which is exactly the condition that produces a silent metre of error.

### Step 2 — Construct the transformer explicitly

Once the intended operation is known, stop asking PROJ to choose. Always set `always_xy` so coordinate order is fixed regardless of the authority definition.

```python
from pyproj import Transformer

# always_xy=True → (easting, northing) / (lon, lat) in both directions
TF = Transformer.from_crs("EPSG:4326", "EPSG:27700", always_xy=True, errcheck=True)
```

`errcheck=True` matters more than it looks: without it, a coordinate outside the transformation's domain returns infinity rather than raising, and the infinity propagates as `NaN` through everything downstream.

### Step 3 — Assert the operation and its accuracy

This is the assertion that turns a working transformer into a pinned one. It fails when the environment changes underneath the pipeline, which is precisely when you want to know.

```python
import pytest
from pyproj.transformer import TransformerGroup

EXPECTED_ACCURACY_M = 0.1

def test_datum_operation_is_the_intended_one():
    group = TransformerGroup("EPSG:4326", "EPSG:27700")
    assert not group.unavailable_operations, (
        f"PROJ knows a better operation it cannot use: "
        f"{[o.name for o in group.unavailable_operations]}"
    )
    best = group.transformers[0]
    assert best.accuracy <= EXPECTED_ACCURACY_M, (
        f"selected operation reports {best.accuracy} m, expected <= {EXPECTED_ACCURACY_M}; "
        f"description: {best.description}"
    )
```

### Step 4 — Verify against an externally-known coordinate

A round trip cannot detect an error its inverse shares, so at least one point must have a value known from outside the transformation. A published survey monument with coordinates in both systems is the canonical source.

```python
# A monument with published values in both frames.
MONUMENT_WGS84 = (-1.542324, 53.797416)
MONUMENT_BNG   = (429157.19, 434005.51)   # published easting, northing
TOLERANCE_M    = 0.05

def test_monument_lands_where_it_is_published():
    east, north = TF.transform(*MONUMENT_WGS84)
    dx = east - MONUMENT_BNG[0]
    dy = north - MONUMENT_BNG[1]
    drift = (dx ** 2 + dy ** 2) ** 0.5
    assert drift <= TOLERANCE_M, f"monument is {drift:.3f} m from its published position"
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four assertions layered over one transformer, ordered by what each can detect. The availability assertion checks that PROJ has no better operation it cannot use, catching a missing grid file. The accuracy assertion checks the selected operation's reported accuracy against a budget, catching a coarse fallback. The monument assertion compares a transformed coordinate against an externally published value, catching compensating errors. The domain assertion confirms that a point outside the valid area raises rather than returning infinity. Each catches a class the ones above it cannot.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Four assertions over one transformer</title>
  <desc>Four stacked assertions applied to a single transformer. The availability assertion confirms that PROJ has no higher-ranked operation it was unable to use, which catches an absent datum grid file. The accuracy assertion confirms that the operation actually selected reports an accuracy within the configured budget, which catches a coarse fallback presenting as precise. The monument assertion compares a transformed coordinate against a value published independently, which is the only one able to catch errors shared by the forward and inverse transformations. The domain assertion confirms that a coordinate outside the valid area raises an exception rather than returning infinity. Each assertion catches a class that the ones above it cannot see.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="580" height="44" rx="7" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="45" font-size="11" font-weight="bold" fill="currentColor">1 &#183; availability &#8212; no unavailable_operations</text>
    <text x="24" y="61" font-size="9" fill="currentColor">catches: a datum grid file missing from this environment</text>
    <text x="604" y="52" font-size="9.5" fill="currentColor">costs: one lookup</text>
    <rect x="8" y="80" width="580" height="44" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="99" font-size="11" font-weight="bold" fill="currentColor">2 &#183; accuracy &#8212; selected operation within budget</text>
    <text x="24" y="115" font-size="9" fill="currentColor">catches: a coarse fallback presenting as precise</text>
    <text x="604" y="106" font-size="9.5" fill="currentColor">costs: one lookup</text>
    <rect x="8" y="134" width="580" height="44" rx="7" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="153" font-size="11" font-weight="bold" fill="currentColor">3 &#183; monument &#8212; matches a published coordinate</text>
    <text x="24" y="169" font-size="9" fill="currentColor">catches: errors shared by forward and inverse &#8212; nothing else can</text>
    <text x="604" y="160" font-size="9.5" fill="currentColor">costs: one transform</text>
    <rect x="8" y="188" width="580" height="44" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="207" font-size="11" font-weight="bold" fill="currentColor">4 &#183; domain &#8212; out-of-area input raises</text>
    <text x="24" y="223" font-size="9" fill="currentColor">catches: infinity propagating as NaN downstream</text>
    <text x="604" y="214" font-size="9.5" fill="currentColor">costs: one transform</text>
    <text x="8" y="252" font-size="10.5" fill="currentColor">All four together are under a second, and each covers a class the others are blind to.</text>
  </g>
</svg>

## Verify the fix

Run the assertions as a start-up guard rather than as ordinary tests, so a mis-provisioned environment fails before the suite spends minutes producing misleading geometry results:

```bash
pytest -q tests/test_datum.py --maxfail=1
```

A single command with `--maxfail=1` is right here because these assertions are dependent: if the grid file is missing, every subsequent numeric result is a consequence rather than a cause, and reporting all of them buries the one that matters.

## Where to pin, and how hard

There are three strengths of pinning available, and they trade reproducibility against maintenance. Choosing deliberately is better than defaulting to the weakest, which is what `from_crs` alone amounts to.

**Assert the outcome.** Keep `from_crs`, and add the availability and accuracy assertions above. PROJ still chooses, but a change in what it chooses fails the suite. This is the right default for most pipelines: it survives a data-package upgrade that improves the operation, and it fails one that degrades it.

**Name the operation.** Look up the operation's identifier and construct from it, so PROJ performs no ranking at all. Appropriate when a regulator or a downstream consumer requires a specific transformation by name, and the cost is that a genuinely better operation will not be adopted without a code change.

**Pin the full pipeline string.** Construct from an explicit PROJ pipeline definition, which fixes every step including the grid file used. Maximum reproducibility, maximum maintenance: the string is opaque to most readers and must be regenerated whenever anything about the transformation is intentionally changed.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three strengths of pinning a datum transformation, with what each fixes and what it costs. Asserting the outcome leaves PROJ to choose but fails the suite when the choice changes, adopting improvements automatically and catching degradations. Naming the operation removes the ranking entirely, guaranteeing a specific transformation but requiring a code change to adopt a better one. Pinning the full pipeline string fixes every step including the grid file, giving maximum reproducibility at the cost of an opaque definition that must be regenerated by hand.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Three strengths of pinning, and their trade-offs</title>
  <desc>Three options in increasing order of strictness. Asserting the outcome keeps the automatic selection but adds availability and accuracy assertions, so an improved operation is adopted silently while a degraded one fails the suite; it is marked as the sensible default. Naming the operation constructs the transformer from a specific operation identifier so no ranking occurs, guaranteeing exactly which transformation runs but requiring a deliberate code change before a better one can be used. Pinning the full pipeline string fixes every step of the transformation including which grid file is applied, giving the strongest reproducibility guarantee at the cost of a definition most readers cannot interpret and which must be regenerated by hand whenever the transformation is intentionally changed.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">STRENGTH</text>
    <text x="300" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHAT IT FIXES</text>
    <text x="560" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHAT IT COSTS</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="38" width="264" height="52" rx="7" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="24" y="60" font-size="11" font-weight="bold" fill="currentColor">Assert the outcome</text>
    <text x="24" y="78" font-size="9" fill="currentColor">from_crs + availability + accuracy</text>
    <text x="300" y="60" font-size="10" fill="currentColor">a change in choice fails</text>
    <text x="300" y="78" font-size="10" fill="currentColor">improvements adopted freely</text>
    <text x="560" y="68" font-size="10" fill="currentColor">nothing &#8212; the sensible default</text>
    <rect x="8" y="102" width="264" height="52" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="124" font-size="11" font-weight="bold" fill="currentColor">Name the operation</text>
    <text x="24" y="142" font-size="9" fill="currentColor">construct from an identifier</text>
    <text x="300" y="124" font-size="10" fill="currentColor">no ranking happens at all</text>
    <text x="300" y="142" font-size="10" fill="currentColor">exactly one transformation</text>
    <text x="560" y="132" font-size="10" fill="currentColor">a better path needs a code change</text>
    <rect x="8" y="166" width="264" height="52" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="188" font-size="11" font-weight="bold" fill="currentColor">Pin the pipeline string</text>
    <text x="24" y="206" font-size="9" fill="currentColor">every step, including the grid</text>
    <text x="300" y="188" font-size="10" fill="currentColor">byte-level reproducibility</text>
    <text x="300" y="206" font-size="10" fill="currentColor">nothing is inferred</text>
    <text x="560" y="188" font-size="10" fill="currentColor">opaque to readers;</text>
    <text x="560" y="206" font-size="10" fill="currentColor">regenerated by hand</text>
    <line x1="8" y1="234" x2="792" y2="234" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="254" font-size="10.5" fill="currentColor">Start at the top row. Move down only when something external &#8212; a regulator, a contract, a reproducibility requirement &#8212; demands it.</text>
  </g>
</svg>

The first row is right for the large majority of pipelines, and the reason is worth stating: pinning too hard has a real cost. A transformation named explicitly will not benefit when a national mapping agency publishes an improved grid, and nobody will notice for years, because the assertion that would have surfaced the improvement was replaced by a hard-coded choice. Asserting the outcome keeps the upgrade path open while still failing when the environment degrades.

## Failure modes and edge cases

1. **Assuming a symmetric transformation.** The forward and inverse can select different operations when one direction has a grid and the other does not. Assert the operation in both directions, not just the one your pipeline uses most.
2. **Points near the diagonal.** A monument whose easting and northing are numerically close makes an axis-order swap undetectable. Choose a reference point whose two coordinates differ substantially.
3. **A transformation that is correct and irrelevant.** Testing EPSG:4326 to EPSG:3857 exercises a projection with no datum change at all, so it passes regardless of grid availability. Test the pair your data actually crosses.
4. **Vertical components.** A horizontal transformation says nothing about heights. If elevation is carried, the vertical datum needs its own operation assertion and its own budget, and the difference between an ellipsoidal and a geoid-based height can be tens of metres.
5. **Caching the transformer across CRSs.** A module-level transformer built for one pair silently applies to another if a caller passes different data. Key any cache on the CRS pair, or construct per use.
6. **Grid files present but wrong version.** Two data packages can both contain a grid of the same name with different contents. Assert the package version alongside the operation, or the check proves only that a file exists.

## Conclusion

A `Transformer` constructed with `from_crs` and no further assertions is a request for whatever PROJ can manage in the current environment, and that is not a specification. Enumerating the candidates, pinning the operation, asserting its reported accuracy, and validating one externally-published coordinate converts a datum shift from an environment-dependent behaviour into a tested contract — which is the whole point of treating [coordinate reference system testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) as a layer of its own.

## Related

- [Coordinate Reference System Testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) — the parent layer and the three properties this guide pins.
- [Asserting CRS Round-Trip Accuracy in pytest](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/asserting-crs-round-trip-accuracy-in-pytest/) — the fidelity gate that complements this operation check.
- [Detecting Missing PROJ Grid Files in CI](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/detecting-missing-proj-grid-files-in-ci/) — turning the availability assertion into a start-up guard.
- [Containerized GIS Test Runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) — pinning the PROJ data package that decides which operations exist.
