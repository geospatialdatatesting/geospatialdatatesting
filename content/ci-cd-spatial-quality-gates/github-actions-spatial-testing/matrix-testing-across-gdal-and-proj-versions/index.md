---
title: "Matrix Testing Across GDAL and PROJ Versions"
description: "A GitHub Actions matrix that runs a spatial suite against several GDAL and PROJ builds — which combinations are worth the minutes, how to keep the matrix from exploding, and reading a partial failure."
slug: matrix-testing-across-gdal-and-proj-versions
type: article
breadcrumb: "Matrix Testing GDAL and PROJ"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---

# Matrix Testing Across GDAL and PROJ Versions

A spatial test suite that passes on one GDAL build tells you the code works with that build. Every consumer of your library, every deployment target, and every developer laptop runs a different one, and the differences are not cosmetic — driver behaviour, transformation pipelines, and validity semantics all change across releases. This guide sits within [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/) and covers building a matrix that catches those differences without consuming your entire CI budget.

The trap is that the full matrix is enormous. Python versions times GDAL versions times PROJ versions times operating systems reaches the hundreds quickly, most of the combinations do not exist as installable artefacts, and a matrix that takes an hour gets disabled. The work is in choosing which axes actually vary the behaviour you care about.

## Root cause: the geospatial stack has three independently versioned layers

Python packages pin a Python API; the C libraries beneath them have their own release cadence and their own compatibility rules. A `geopandas` version says almost nothing about which GEOS or PROJ is underneath it.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 260" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The layered geospatial stack and where behaviour actually changes. The Python layer holds GeoPandas, Shapely, rasterio and pyproj, and pinning it fixes the API surface only. The binding layer holds the compiled wheels, which decide which C library each Python package talks to. The C library layer holds GEOS, PROJ and GDAL, and it is where geometry validity semantics, transformation pipelines and driver behaviour actually live. The data layer holds PROJ transformation grids, which change results without any version number changing at all.">
  <rect class="svg-bg" x="0" y="0" width="800" height="260" fill="var(--bg)"/>
  <title>Four layers, three of them versioned independently</title>
  <desc>The geospatial stack is drawn as four stacked layers with a note on what each one determines. The Python layer contains GeoPandas, Shapely, rasterio and pyproj, and pinning versions there fixes only the API surface your code calls. The binding layer contains the compiled wheels, which decide which C library build each Python package actually talks to and which can change without any Python version changing. The C library layer contains GEOS, PROJ and GDAL, and this is where geometry validity semantics, coordinate transformation pipelines and format driver behaviour genuinely live. The data layer contains the PROJ transformation grid files, which alter numerical results without any version number changing at all, because grids are downloaded rather than pinned.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="24" width="440" height="46" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="26" y="44" font-size="11" font-weight="bold" fill="currentColor">Python packages</text>
    <text x="26" y="62" font-size="9.5" fill="currentColor">geopandas &#183; shapely &#183; rasterio &#183; pyproj</text>
    <text x="470" y="53" font-size="10.5" fill="currentColor">pinning fixes the API surface only</text>
    <rect x="8" y="82" width="440" height="46" rx="8" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="26" y="102" font-size="11" font-weight="bold" fill="currentColor">compiled wheels</text>
    <text x="26" y="120" font-size="9.5" fill="currentColor">manylinux binaries, conda builds</text>
    <text x="470" y="111" font-size="10.5" fill="currentColor">decides which C library is loaded</text>
    <rect x="8" y="140" width="440" height="46" rx="8" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="26" y="160" font-size="11" font-weight="bold" fill="currentColor">C libraries</text>
    <text x="26" y="178" font-size="9.5" fill="currentColor">GEOS &#183; PROJ &#183; GDAL</text>
    <text x="470" y="169" font-size="10.5" fill="currentColor">where behaviour actually changes</text>
    <rect x="8" y="198" width="440" height="46" rx="8" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="26" y="218" font-size="11" font-weight="bold" fill="currentColor">transformation grids</text>
    <text x="26" y="236" font-size="9.5" fill="currentColor">PROJ data, downloaded not pinned</text>
    <text x="470" y="227" font-size="10.5" fill="currentColor">changes results with no version bump</text>
    <g stroke="currentColor" stroke-width="1.3">
      <line x1="228" y1="70" x2="228" y2="78"/><polygon points="223,73 228,83 233,73" fill="currentColor" stroke="none"/>
      <line x1="228" y1="128" x2="228" y2="136"/><polygon points="223,131 228,141 233,131" fill="currentColor" stroke="none"/>
      <line x1="228" y1="186" x2="228" y2="194"/><polygon points="223,189 228,199 233,189" fill="currentColor" stroke="none"/>
    </g>
  </g>
</svg>

The bottom layer is the one people forget. PROJ grid files are downloaded at runtime by default, so two runs of the same pinned stack can produce different datum-shift results depending on whether the grid cache was warm — a problem covered directly in [detecting missing PROJ grid files in CI](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/detecting-missing-proj-grid-files-in-ci/).

## Choosing the axes

A matrix should vary what changes behaviour and hold constant what does not.

| Axis | Vary it? | Reason |
|------|----------|--------|
| GDAL version | **Yes** | Driver behaviour, GeoPackage and FlatGeobuf semantics |
| PROJ version | **Yes** | Transformation pipeline selection, datum handling |
| GEOS version | **Yes**, coupled to GDAL | Validity, `make_valid`, predicate edge cases |
| Python version | Oldest and newest only | Rarely the source of spatial differences |
| Operating system | One extra, not all | Path handling and wheel differences, not geometry |
| Package manager | Both if you support both | conda-forge and PyPI ship different C builds |

Varying GEOS independently of GDAL is usually not possible with pre-built distributions and rarely worth building from source. Treating the three C libraries as one coupled axis — a *stack version* — collapses the matrix without losing much coverage.

## Step-by-step implementation

### Step 1 — Define the stack combinations explicitly

Rather than a cross-product, list the combinations that exist and matter:

```yaml
name: spatial-matrix

on: [push, pull_request]

jobs:
  test:
    runs-on: ${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        include:
          # Oldest stack still supported by consumers.
          - os: ubuntu-latest
            python: "3.10"
            stack: "gdal=3.6 proj=9.1 geos=3.11"
            label: floor
          # Current conda-forge default.
          - os: ubuntu-latest
            python: "3.12"
            stack: "gdal=3.8 proj=9.3 geos=3.12"
            label: current
          # Newest available, allowed to fail.
          - os: ubuntu-latest
            python: "3.12"
            stack: "gdal=3.9 proj=9.4 geos=3.12"
            label: leading
          # One non-Linux target for path and wheel differences.
          - os: macos-latest
            python: "3.12"
            stack: "gdal=3.8 proj=9.3 geos=3.12"
            label: macos
```

`fail-fast: false` is essential and frequently omitted. With it left at the default, the first failing combination cancels the rest, and a partial matrix result is exactly the information you need to tell a version-specific problem from a general one.

### Step 2 — Install the pinned stack reproducibly

conda-forge is the only distribution that lets you pin the C libraries directly, which is why spatial matrices generally use it rather than pip:

```yaml
    steps:
      - uses: actions/checkout@v4

      - uses: conda-incubator/setup-miniconda@v3
        with:
          miniforge-version: latest
          python-version: ${{ matrix.python }}
          channels: conda-forge
          channel-priority: strict

      - name: Install the pinned spatial stack
        shell: bash -el {0}
        run: |
          conda install -y ${{ matrix.stack }} \
            geopandas rasterio pyproj pytest pytest-xdist

      - name: Record the versions actually installed
        shell: bash -el {0}
        run: |
          python - <<'PY'
          import pyproj, rasterio, shapely, geopandas
          print("GEOS   ", shapely.geos_version_string)
          print("PROJ   ", pyproj.proj_version_str)
          print("GDAL   ", rasterio.__gdal_version__)
          print("gpd    ", geopandas.__version__)
          PY
```

Printing the resolved versions is not decoration. A conda solve can satisfy `gdal=3.6` with several builds, and when a matrix cell fails the first question is always which libraries it actually had. Without that step the answer requires re-running the job.

### Step 3 — Let the leading-edge cell fail without failing the build

A matrix that includes the newest release will break when that release changes something, and blocking every pull request on a library you have not adopted yet is how matrices get deleted:

```yaml
    continue-on-error: ${{ matrix.label == 'leading' }}
```

The cell still runs and still reports, so the change is visible the day it lands; it just does not gate merges. Reviewing those results weekly is what turns an upgrade from an emergency into a scheduled task.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 246" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Reading a partial matrix failure. If every cell fails, the defect is in the code and the stack version is irrelevant. If only the floor cell fails, the code has adopted a feature newer than the declared minimum, so either the minimum or the code must move. If only the leading cell fails, an upcoming release changed behaviour and the work is scheduled rather than urgent. If only the non-Linux cell fails, the cause is path handling or a wheel difference rather than geometry. Each pattern points at a different investigation, which is why fail-fast must be disabled.">
  <rect class="svg-bg" x="0" y="0" width="800" height="246" fill="var(--bg)"/>
  <title>What each matrix failure pattern tells you</title>
  <desc>Four patterns of partial matrix failure are listed with the conclusion each supports. When every cell fails, the defect is in the code itself and the stack version is irrelevant to it. When only the floor cell fails, the code has begun relying on a feature newer than the declared minimum supported version, so either the minimum must be raised or the code must stop using it. When only the leading-edge cell fails, an upcoming library release has changed behaviour, which makes the work scheduled rather than urgent. When only the non-Linux cell fails, the cause is almost always path handling or a wheel packaging difference rather than anything to do with geometry. Because each pattern points at a completely different investigation, fail-fast must be disabled so the whole pattern is visible.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHICH CELLS FAIL</text>
    <text x="300" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHAT IT MEANS</text>
    <text x="620" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">URGENCY</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="268" height="42" rx="7" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="26" y="62" font-size="10.5" font-weight="bold" fill="currentColor">all cells</text>
    <text x="300" y="62" font-size="10.5" fill="currentColor">the defect is in the code</text>
    <text x="620" y="62" font-size="10.5" fill="currentColor">blocks the merge</text>
    <rect x="8" y="88" width="268" height="42" rx="7" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="26" y="114" font-size="10.5" font-weight="bold" fill="currentColor">floor only</text>
    <text x="300" y="114" font-size="10.5" fill="currentColor">code uses something newer than the minimum</text>
    <text x="620" y="114" font-size="10.5" fill="currentColor">blocks the merge</text>
    <rect x="8" y="140" width="268" height="42" rx="7" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="26" y="166" font-size="10.5" font-weight="bold" fill="currentColor">leading only</text>
    <text x="300" y="166" font-size="10.5" fill="currentColor">an upcoming release changed behaviour</text>
    <text x="620" y="166" font-size="10.5" fill="currentColor">scheduled work</text>
    <rect x="8" y="192" width="268" height="42" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="26" y="218" font-size="10.5" font-weight="bold" fill="currentColor">non-Linux only</text>
    <text x="300" y="218" font-size="10.5" fill="currentColor">path handling or wheel packaging, not geometry</text>
    <text x="620" y="218" font-size="10.5" fill="currentColor">blocks the merge</text>
  </g>
</svg>

### Step 4 — Assert the stack rather than assuming it

The matrix declares what should be installed; a test asserts what is. Without it, a solver that quietly resolved `gdal=3.6` to something else produces a green cell that proves nothing:

```python
import os
import re
import pytest
import pyproj
import shapely
import rasterio


def _major_minor(v: str) -> tuple[int, int]:
    m = re.match(r"(\d+)\.(\d+)", v)
    return (int(m[1]), int(m[2]))


@pytest.mark.skipif("EXPECTED_GDAL" not in os.environ,
                    reason="not running under the version matrix")
def test_installed_stack_matches_the_matrix_cell():
    assert _major_minor(rasterio.__gdal_version__) == \
        _major_minor(os.environ["EXPECTED_GDAL"])
    assert _major_minor(pyproj.proj_version_str) == \
        _major_minor(os.environ["EXPECTED_PROJ"])
    assert _major_minor(shapely.geos_version_string) == \
        _major_minor(os.environ["EXPECTED_GEOS"])
```

Comparing only major and minor is deliberate: patch releases are what conda will legitimately vary, and pinning to them makes the matrix fail for reasons that are not about your code.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 34 800 198" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why the matrix asserts the versions it installed. The workflow file declares an intended stack for each cell, the package solver resolves that declaration to concrete builds, and the two can differ because a loose pin admits several builds. A version assertion inside the test suite compares what was resolved against what was declared, so a cell that silently received a different library reports a named failure instead of a misleading green result.">
  <rect class="svg-bg" x="0" y="34" width="800" height="198" fill="var(--bg)"/>
  <title>Declared stack, resolved stack, and the assertion between them</title>
  <desc>Three stages are drawn in sequence. The workflow file declares an intended library stack for each matrix cell. The package solver resolves that declaration into concrete builds, and because a loose pin admits several builds the resolved stack can differ from the declared one. A version assertion running inside the test suite compares the resolved versions against the declared ones, so a cell that quietly received a different GDAL, PROJ or GEOS build reports a named failure rather than producing a green result that proves nothing about the version it was supposed to cover.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="52" width="196" height="72" rx="9" stroke-width="1.7" stroke="var(--accent-blue, currentColor)"/>
    <text x="106" y="80" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">declared</text>
    <text x="106" y="100" text-anchor="middle" font-size="9.5" fill="currentColor">gdal=3.6 proj=9.1 geos=3.11</text>
    <text x="106" y="116" text-anchor="middle" font-size="9" fill="currentColor">in the workflow file</text>
    <rect x="284" y="52" width="196" height="72" rx="9" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="382" y="80" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">resolved</text>
    <text x="382" y="100" text-anchor="middle" font-size="9.5" fill="currentColor">whatever the solver picked</text>
    <text x="382" y="116" text-anchor="middle" font-size="9" fill="currentColor">a loose pin admits several builds</text>
    <rect x="560" y="52" width="232" height="72" rx="9" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="676" y="80" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">assertion in the suite</text>
    <text x="676" y="100" text-anchor="middle" font-size="9.5" fill="currentColor">compares the two, major.minor</text>
    <text x="676" y="116" text-anchor="middle" font-size="9" fill="currentColor">names the mismatch if any</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="204" y1="88" x2="278" y2="88"/><polygon points="273,83 283,88 273,93" fill="currentColor" stroke="none"/>
      <line x1="480" y1="88" x2="554" y2="88"/><polygon points="549,83 559,88 549,93" fill="currentColor" stroke="none"/>
    </g>
    <text x="241" y="76" text-anchor="middle" font-size="9" fill="currentColor">solve</text>
    <text x="517" y="76" text-anchor="middle" font-size="9" fill="currentColor">check</text>
    <line x1="8" y1="152" x2="792" y2="152" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="176" font-size="10.5" fill="currentColor">Without the assertion, a cell labelled &#8220;floor&#8221; that actually installed the current stack passes and covers nothing.</text>
    <text x="8" y="200" font-size="10.5" fill="currentColor">The failure it produces is cheap to read: declared 3.6, resolved 3.8, in the cell whose whole purpose was 3.6.</text>
    <text x="8" y="224" font-size="10.5" font-style="italic" fill="currentColor">Compare major and minor only &#8212; patch releases are what the solver may legitimately vary.</text>
  </g>
</svg>

## Keeping the matrix affordable

Four cells at five minutes each is twenty CI-minutes per push, which is sustainable; twenty cells is not. Three techniques keep it down without losing coverage.

Run the full matrix on a schedule and a reduced one on pull requests — typically just the `current` cell — so ordinary development pays for one job and version drift is still caught nightly. Cache the conda environment keyed on the matrix stack string, which is stable and turns a two-minute solve into a ten-second restore; the approach mirrors [caching GDAL and PROJ wheels](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/). And mark the tests that are genuinely version-sensitive, running only those across the full matrix while the bulk of the suite runs once — a suite where 5% of tests touch transformation behaviour does not need the other 95% repeated four times.

## Deciding when to raise the floor

The floor cell encodes a promise to consumers, and the question of when to move it comes up every time a new library feature would simplify some code. The decision is easier when it is made against evidence rather than preference.

The evidence that matters is what your consumers actually run. For a library published to PyPI or conda-forge, download statistics broken down by dependency version approximate it. For an internal package, the deployment targets are known exactly and the answer is simply the oldest one still in service. Either way, the floor should be a fact about the world rather than a number chosen when the matrix was first written and never revisited.

Raising it is a breaking change for anyone below the new line, so it belongs in a minor or major release with a note, not in a patch. Lowering it is almost never worth doing: supporting an older stack retroactively means testing combinations nobody asked for, and the request is usually better answered by pinning the consumer than by widening the matrix.

A useful discipline is to review the floor on a fixed cadence — once per release cycle — rather than when a feature tempts you. Reviewing it under pressure to use a new function produces a decision about that function; reviewing it on schedule produces a decision about support.

## Failure modes and edge cases

**Not every combination exists.** conda-forge does not build every GDAL against every PROJ, and an impossible pin produces a solver error that reads like a network failure. Verify each cell resolves before committing the matrix, and keep the list short enough that verification is feasible.

**`fail-fast` defaults to true.** Left alone, it cancels the informative cells the moment one fails, which is the opposite of what a matrix is for.

**Grid files change results without a version change.** Pin `PROJ_NETWORK=OFF` and ship the grids you depend on, or two runs of the same cell can disagree.

**Cache keys must include the stack.** A cache keyed only on the lock file will serve one cell's environment to another, and the version assertion above is what catches it — which is a good reason to keep that assertion even when the matrix looks correct.

**macOS and Windows runners cost more minutes.** GitHub bills them at a multiple of Linux, so one non-Linux cell is a deliberate budget choice, not an oversight to be corrected by adding more.

## Conclusion

Treat GEOS, PROJ, and GDAL as one coupled axis and pick three or four named stacks — a supported floor, the current default, a leading edge allowed to fail, and one non-Linux cell — rather than a cross-product. Disable fail-fast so the failure *pattern* is visible, print and assert the versions that were actually installed, and run the full matrix on a schedule with a single cell on pull requests. That shape catches version-specific regressions while costing a few minutes per push.

## Related

- [GitHub Actions Spatial Testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/) — the parent strategy this fits into
- [Caching GDAL/PROJ Wheels in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/) — making each matrix cell cheap
- [Pinning GDAL/PROJ Versions in Docker Test Images](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/) — the container equivalent of a matrix cell
- [Detecting Missing PROJ Grid Files in CI](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/detecting-missing-proj-grid-files-in-ci/) — the layer beneath the version pin
- [Reproducible Conda Environments for Spatial CI](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/reproducible-conda-environments-for-spatial-ci/) — locking what the matrix installs
