---
title: "Detecting Missing PROJ Grid Files in CI"
description: "Fail a CI run when a required PROJ datum grid is absent instead of silently transforming a metre off — enumerating unavailable operations, asserting the data package version, and turning the check into a start-up guard that runs before the suite."
slug: detecting-missing-proj-grid-files-in-ci
type: article
breadcrumb: "Missing PROJ Grid Files"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---
# Detecting Missing PROJ Grid Files in CI

A PROJ datum grid is a file of interpolated shifts, derived from survey observations, that turns an approximate datum transformation into an accurate one. When the file is absent PROJ does not fail — it silently selects a coarser operation and carries on, moving every coordinate by one to two metres in the same direction. This guide sits beneath [coordinate reference system testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) and shows how to detect that condition explicitly in CI, before a suite spends minutes producing geometry results that are all consequences of it. The check is three lines long, runs in milliseconds, and eliminates the most common cause of a pipeline that is correct locally and quietly wrong on a runner.

## Why the absence is invisible

Nothing about a missing grid file looks like an error from inside the process. PROJ enumerates the operations available between two datums, discards the ones whose requirements it cannot satisfy, and returns the best of what remains. From its perspective the request succeeded: a transformation was asked for, a transformation was supplied. The returned coordinates are well-formed, finite, in the right units, and plausible.

What changes is accuracy, and accuracy is not visible in a single coordinate. It is only visible against an external reference — which is exactly what a CI environment lacks by default. The result is an environment-dependent pipeline whose difference from the correct one is a constant offset, and a constant offset is invisible to every per-feature check in a spatial suite.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The same pipeline running in two environments that differ only by a grid file. On the developer machine the full PROJ data package is present, the high-accuracy operation is selected, and coordinates land within a decimetre of truth. On the CI runner the package is a minimal one, the grid file is absent, the coarser operation is selected, and every coordinate lands about a metre away in the same direction. Both runs report success, both produce valid geometry, and the only difference visible anywhere is in the coordinates themselves.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Same code, two environments, one metre apart</title>
  <desc>Two parallel pipelines. On the developer machine the complete PROJ data package is installed, the high-accuracy grid-based operation is available and selected, and transformed coordinates land within a decimetre of the published truth; the run reports success. On the continuous integration runner a minimal package is installed, the grid file is absent, PROJ falls back to a Helmert operation, and every transformed coordinate lands roughly one metre away in a consistent direction; this run also reports success. Both produce valid geometry and pass every per-feature check. A footer records that the only observable difference is in the coordinate values, which nothing in the suite compares against an external reference.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Developer machine &#8212; full data package</text>
    <rect x="8" y="32" width="150" height="44" rx="7" stroke-width="1.4"/>
    <text x="83" y="59" text-anchor="middle" font-size="10.5" fill="currentColor">same code</text>
    <rect x="176" y="32" width="200" height="44" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="192" y="52" font-size="10.5" font-weight="bold" fill="currentColor">grid present</text>
    <text x="192" y="68" font-size="9" fill="currentColor">high-accuracy operation selected</text>
    <rect x="394" y="32" width="180" height="44" rx="7" stroke-width="1.4"/>
    <text x="410" y="59" font-size="10.5" fill="currentColor">within 0.1 m of truth</text>
    <rect x="592" y="32" width="200" height="44" rx="7" stroke-width="1.4"/>
    <text x="608" y="59" font-size="10.5" font-weight="bold" fill="currentColor">run reports success</text>
    <text x="8" y="128" font-size="11.5" font-weight="bold" fill="currentColor">CI runner &#8212; minimal package</text>
    <rect x="8" y="140" width="150" height="44" rx="7" stroke-width="1.4"/>
    <text x="83" y="167" text-anchor="middle" font-size="10.5" fill="currentColor">same code</text>
    <rect x="176" y="140" width="200" height="44" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="192" y="160" font-size="10.5" font-weight="bold" fill="currentColor">grid absent</text>
    <text x="192" y="176" font-size="9" fill="currentColor">Helmert fallback selected</text>
    <rect x="394" y="140" width="180" height="44" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="410" y="160" font-size="10.5" font-weight="bold" fill="currentColor">~1 m away</text>
    <text x="410" y="176" font-size="9" fill="currentColor">same direction, every feature</text>
    <rect x="592" y="140" width="200" height="44" rx="7" stroke-width="1.4"/>
    <text x="608" y="167" font-size="10.5" font-weight="bold" fill="currentColor">run reports success</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="158" y1="54" x2="170" y2="54"/><polygon points="165,49 175,54 165,59" fill="currentColor" stroke="none"/>
      <line x1="376" y1="54" x2="388" y2="54"/><polygon points="383,49 393,54 383,59" fill="currentColor" stroke="none"/>
      <line x1="574" y1="54" x2="586" y2="54"/><polygon points="581,49 591,54 581,59" fill="currentColor" stroke="none"/>
      <line x1="158" y1="162" x2="170" y2="162"/><polygon points="165,157 175,162 165,167" fill="currentColor" stroke="none"/>
      <line x1="376" y1="162" x2="388" y2="162"/><polygon points="383,157 393,162 383,167" fill="currentColor" stroke="none"/>
      <line x1="574" y1="162" x2="586" y2="162"/><polygon points="581,157 591,162 581,167" fill="currentColor" stroke="none"/>
    </g>
    <line x1="8" y1="212" x2="792" y2="212" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="232" font-size="10.5" fill="currentColor">Both runs are green, both produce valid geometry, and every per-feature check passes in both.</text>
    <text x="8" y="252" font-size="10.5" font-weight="bold" fill="currentColor">The only observable difference is in coordinates that nothing compares against an external reference.</text>
  </g>
</svg>

## Detection reference

| Signal | What it tells you | Cost |
|--------|-------------------|------|
| `TransformerGroup(...).unavailable_operations` | PROJ knows a better operation and cannot use it | One lookup |
| `pyproj.datadir.get_data_dir()` | Where PROJ is actually looking | Free |
| Presence of the named grid file on that path | Whether the specific file exists | One stat call |
| `pyproj.show_versions()` output | Library and data package versions in force | Free |
| Selected operation's `.accuracy` | Whether the chosen path meets the budget | One lookup |
| A transformed monument coordinate | Whether the result is right, not just available | One transform |

## Step-by-step implementation

The guard below targets **pyproj 3.6+** and runs before any test collects.

### Step 1 — Ask PROJ what it could not use

`unavailable_operations` is the direct answer, and it names the missing resource rather than merely reporting that something is absent.

```python
from pyproj.transformer import TransformerGroup

def missing_operations(src: str, dst: str) -> list[str]:
    """Operations PROJ knows about but cannot perform in this environment."""
    group = TransformerGroup(src, dst)
    return [op.name for op in group.unavailable_operations]
```

An empty list means PROJ has everything it knows how to use for that CRS pair. A non-empty one means a better transformation exists and this environment cannot reach it — which is precisely the condition that produces a silent metre.

### Step 2 — Confirm where PROJ is looking

A grid package installed somewhere PROJ does not search is indistinguishable from one that is not installed. Reporting the search path in the failure message removes an entire round of investigation.

```python
import pyproj
from pathlib import Path

def data_dir_report() -> str:
    d = Path(pyproj.datadir.get_data_dir())
    return f"PROJ_DATA={d} exists={d.exists()} entries={len(list(d.glob('*'))) if d.exists() else 0}"
```

### Step 3 — Turn it into a session guard

A guard runs before collection, so a mis-provisioned environment produces one clear message instead of a suite full of geometry failures that are all downstream of it.

```python
# conftest.py
import pytest

REQUIRED_PAIRS = [("EPSG:4326", "EPSG:27700"), ("EPSG:4326", "EPSG:2154")]

@pytest.fixture(scope="session", autouse=True)
def proj_environment_guard():
    problems = []
    for src, dst in REQUIRED_PAIRS:
        missing = missing_operations(src, dst)
        if missing:
            problems.append(f"{src}->{dst}: unavailable {missing}")
    if problems:
        pytest.exit(
            "PROJ is missing datum grids required by this pipeline:\n  "
            + "\n  ".join(problems)
            + f"\n{data_dir_report()}",
            returncode=3,
        )
```

Using a distinct return code matters: it lets the CI job report an environment fault rather than a validation failure, which is the difference between an engineer looking at the runtime and an engineer looking at geometry.

### Step 4 — Pin the package version, not just its presence

Two data packages can both contain a grid of the same name with different contents, so presence is a weaker guarantee than it appears. Record the version and assert it.

```python
def test_proj_data_version_is_pinned():
    import pyproj
    # The version string is recorded in the image build and asserted here.
    assert pyproj.proj_version_str.startswith("9."), pyproj.proj_version_str
    # A behavioural check catches the case where versions are right and files are not.
    tf = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:27700", always_xy=True)
    east, north = tf.transform(-1.542324, 53.797416)
    assert abs(east - 429157.19) < 0.05 and abs(north - 434005.51) < 0.05
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="-8 0 690 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four checks in increasing order of strength, and what each still misses. Checking that a data directory exists misses a directory that is present but empty. Checking that the named grid file is on disk misses a file whose contents differ from the expected version. Checking that PROJ reports no unavailable operations misses the case where the grid is present but the wrong revision. Transforming a published monument coordinate and comparing against its known value misses nothing, because it tests the outcome rather than the inputs.">
  <rect class="svg-bg" x="-8" y="0" width="690" height="262" fill="var(--bg)"/>
  <title>Four checks, from weakest to strongest</title>
  <desc>Four checks arranged in increasing strength. Checking that the PROJ data directory exists is the weakest, and still passes when the directory is present but empty. Checking that the specifically named grid file is on disk is stronger, but still passes when the file is a different revision with the same name. Checking that PROJ reports no unavailable operations is stronger again, and still passes when the grid present is not the revision the pipeline was calibrated against. Transforming a published monument coordinate and comparing the result against its externally known value is the strongest, because it tests the outcome rather than any of the inputs, and it misses nothing.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="600" height="42" rx="7" stroke-width="1.3" stroke-dasharray="4 4"/>
    <text x="24" y="48" font-size="10.5" font-weight="bold" fill="currentColor">1 &#183; the data directory exists</text>
    <text x="24" y="64" font-size="9" fill="currentColor">still passes when the directory is empty</text>
    <text x="628" y="56" font-size="9.5" fill="currentColor">weakest</text>
    <rect x="8" y="82" width="600" height="42" rx="7" stroke-width="1.4"/>
    <text x="24" y="100" font-size="10.5" font-weight="bold" fill="currentColor">2 &#183; the named grid file is on disk</text>
    <text x="24" y="116" font-size="9" fill="currentColor">still passes when the file is a different revision</text>
    <rect x="8" y="134" width="600" height="42" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="152" font-size="10.5" font-weight="bold" fill="currentColor">3 &#183; no unavailable_operations</text>
    <text x="24" y="168" font-size="9" fill="currentColor">still passes when the revision is not the calibrated one</text>
    <rect x="8" y="186" width="600" height="42" rx="7" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="24" y="204" font-size="10.5" font-weight="bold" fill="currentColor">4 &#183; a published monument lands where it should</text>
    <text x="24" y="220" font-size="9" fill="currentColor">tests the outcome, not the inputs &#8212; misses nothing</text>
    <text x="628" y="212" font-size="9.5" font-weight="bold" fill="currentColor">strongest</text>
    <line x1="620" y1="40" x2="620" y2="216" stroke-width="1.4"/>
    <polygon points="615,210 625,210 620,220" fill="currentColor" stroke="none"/>
    <text x="8" y="252" font-size="10.5" fill="currentColor">Run the cheap ones for a clear message and the last one for the guarantee. Together they are under a second.</text>
  </g>
</svg>

## Verify the fix

Provoke the failure deliberately once, to confirm the guard actually fires:

```bash
PROJ_DATA=/nonexistent pytest -q tests/ 2>&1 | head -5
```

The session should exit immediately with the guard's message naming the unavailable operations and the search path. If instead the suite runs and the geometry tests fail, the guard is not wired as an autouse session fixture and is proving nothing.

## Where the grid package should come from

The most durable arrangement is to install the data package in the container image at a pinned version, alongside the PROJ library, and to set the search path explicitly rather than relying on a default. That places the grid on the same footing as the engine itself, which is the point: they version independently, and a pipeline that pins one and floats the other has pinned nothing that matters. The mechanics belong to [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/).

Two alternatives are worth knowing and neither is suitable for a gate. PROJ can fetch grids from a network endpoint on demand, which is convenient for exploratory work and introduces a network dependency plus a cache into what is supposed to be a deterministic check. And some package managers ship a minimal grid set by default, adding the full set only as a separate package — which is the specific reason so many pipelines are correct on a developer's conda environment and wrong on a slim CI image.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three ways a PROJ grid can reach a runtime, compared on determinism. Installing the data package in the image at a pinned version is deterministic and offline, and is the only option suitable for a gate. Fetching grids from a network endpoint on demand introduces a network dependency and a cache, so two runs can differ. Relying on whatever the package manager installed by default is the least deterministic, because a minimal grid set is a common default and the difference is silent.">
  <rect class="svg-bg" x="0" y="0" width="660" height="250" fill="var(--bg)"/>
  <title>Three sources for a grid, one suitable for a gate</title>
  <desc>Three provisioning options compared. Installing the data package into the container image at an explicitly pinned version, with the search path set, is deterministic, works offline, and is marked as the only option suitable for a gate. Fetching grids from a network endpoint on demand introduces both a network dependency and a cache, so two runs of the same pipeline can use different data. Relying on whatever the package manager happened to install is least deterministic of all, because shipping a minimal grid set by default is common and the resulting difference is entirely silent.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="470" height="56" rx="8" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="24" y="52" font-size="11.5" font-weight="bold" fill="currentColor">Pinned package in the image, explicit search path</text>
    <text x="24" y="72" font-size="9.5" fill="currentColor">deterministic &#183; offline &#183; version recorded in the run summary</text>
    <text x="500" y="62" font-size="10.5" font-weight="bold" fill="currentColor">use this for a gate</text>
    <rect x="8" y="98" width="470" height="56" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="120" font-size="11.5" font-weight="bold" fill="currentColor">Network fetch on demand</text>
    <text x="24" y="140" font-size="9.5" fill="currentColor">network dependency &#183; a cache between runs &#183; two runs can differ</text>
    <text x="500" y="130" font-size="10.5" fill="currentColor">exploratory work only</text>
    <rect x="8" y="166" width="470" height="56" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="188" font-size="11.5" font-weight="bold" fill="currentColor">Whatever the package manager installed</text>
    <text x="24" y="208" font-size="9.5" fill="currentColor">a minimal grid set is a common default &#183; the difference is silent</text>
    <text x="500" y="198" font-size="10.5" fill="currentColor">the usual cause of this bug</text>
  </g>
</svg>

### Reporting it as what it is

The last piece is the report. An environment fault surfaced through the same channel as a validation failure sends an engineer to look at geometry, and that investigation is entirely wasted before it starts. Three details make the distinction visible without anyone reading a log.

Use a **distinct exit code** for the guard, separate from the one pytest returns for a failing assertion, so the CI job can label the run as an infrastructure result. Emit a **one-line job summary** naming the missing operation and the search path, so the failure is legible from the pipeline list. And route the notification to whoever owns the **runtime image** rather than to the author of the change, because the change did not cause it and the author cannot fix it.

That last point is the one that decides whether the check stays. A guard that reliably blocks merges for a problem the merging engineer cannot address will be removed within a month, however correct it is. Pointing it at the right owner makes it a useful signal rather than an obstacle, and the fix — a version bump in the image definition — is usually a two-line change once the right person sees it.

## Failure modes and edge cases

1. **Checking presence rather than availability.** A grid file on disk that PROJ cannot read — wrong permissions, wrong path, wrong format version — passes a file-existence check and still produces the fallback. Ask PROJ what it can use rather than asking the filesystem what exists.
2. **A guard that runs as a test.** Written as an ordinary test it executes somewhere in the middle of the suite, after dozens of geometry failures have already been reported. Wire it as an autouse session fixture so it runs first.
3. **Only guarding the CRS pairs you remembered.** Derive the required pairs from the pipeline's configuration rather than hard-coding a list, or a new transformation added later escapes the guard entirely.
4. **Assuming the fallback is always worse.** For some datum pairs the parameter-based operation is the published, official transformation and the grid is a refinement. Assert the accuracy budget rather than assuming grid-or-nothing.
5. **Ignoring the vertical component.** Height transformations use separate geoid models with the same failure mode and a much larger magnitude — tens of metres rather than one. Guard them separately if the pipeline carries elevation.
6. **A network-fetch fallback masking the problem.** If PROJ is configured to fetch grids over the network, the guard passes on a runner with connectivity and the pipeline becomes dependent on an external service. Disable network fetching in CI so the absence is loud.

## Conclusion

A missing datum grid is the clearest example of an environment fault that presents as a data problem, and it is trivially detectable. Asking PROJ which operations it could not use, reporting where it searched, running the check as a session guard with its own exit code, and anchoring it with one externally-published coordinate converts hours of confused geometry investigation into a single message at the start of the run — the availability half of [coordinate reference system testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/).

## Related

- [Coordinate Reference System Testing](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/) — the parent layer and where this guard sits within it.
- [Testing Datum Shifts with pyproj Transformer](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/testing-datum-shifts-with-pyproj-transformer/) — pinning the operation whose availability this guard checks.
- [Pinning GDAL/PROJ Versions in Docker Test Images](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/) — installing the data package so the guard has nothing to report.
- [Asserting CRS Round-Trip Accuracy in pytest](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/asserting-crs-round-trip-accuracy-in-pytest/) — the numerical check whose systematic-offset signature this guard explains.
