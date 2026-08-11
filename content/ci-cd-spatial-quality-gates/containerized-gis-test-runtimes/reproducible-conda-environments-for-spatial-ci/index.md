---
title: "Reproducible Conda Environments for Spatial CI"
description: "Lock the full GDAL/GEOS/PROJ stack with conda-forge for deterministic spatial CI — explicit lockfiles, pinned channels, conda-lock across platforms and a runtime assertion that the solved environment matches the lock."
slug: reproducible-conda-environments-for-spatial-ci
type: article
breadcrumb: "Reproducible Conda Environments"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Reproducible Conda Environments for Spatial CI

Teams that resolve the spatial stack through conda-forge get the C libraries and their Python bindings solved together, which sidesteps the ABI mismatches that plague mixed apt-and-wheel installs — but only if the environment is locked. This guide sits beneath [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) and shows how to turn a conda `environment.yml` from a re-solving, drifting spec into a byte-reproducible lockfile that produces the same GDAL, GEOS and PROJ on every CI run and every developer machine. The failure this prevents is subtle: an `environment.yml` with loose version ranges re-solves on each run, so two builds a week apart can carry different GEOS builds and disagree on a topology verdict without any code change.

## Why environment.yml alone is not reproducible

A plain `environment.yml` lists what you want, not what the solver chose. Each time conda resolves it, it picks the newest compatible builds from the channel at that moment, so the resolved GEOS or PROJ can change as conda-forge publishes updates. Reproducibility requires capturing the *solved* set — exact package builds, in dependency order, per platform — as a lockfile that CI installs verbatim rather than re-solving. That is what `conda-lock` produces.

### Intent, solution, and installation are three different artefacts

The confusion that makes conda environments feel unreproducible comes from treating one file as all three things. An `environment.yml` states *intent* — what you want and from where. A solve turns that intent into a *solution*: exact builds, exact versions, for one platform. Installation then materialises that solution. Only the middle artefact is reproducible, and only if it is committed.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three artefacts in a conda workflow and which one is reproducible. The environment file states intent, naming packages and channels with loose version ranges, and re-solving it later can produce a different answer as the channel changes. The solve produces a lock file with exact versions and build strings for one platform, and this is the artefact that is reproducible and must be committed. Installation from the lock file materialises the same environment on any machine. A warning shows the common mistake of installing directly from the environment file in CI, which re-solves and therefore reproduces nothing.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Intent, solution, installation — only the middle one is reproducible</title>
  <desc>Three stages left to right. The environment file states intent: package names, channels and loose version ranges, with a note that re-solving it months later can legitimately produce a different answer because the channel has moved. The solve produces a lock file containing exact versions and build strings for a specific platform, marked as the only reproducible artefact and the one that must be committed. Installation reads the lock file and materialises an identical environment on any machine of that platform. Beneath, a warning path shows installing directly from the environment file in continuous integration, which performs a fresh solve on every run and therefore reproduces nothing.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="40" width="230" height="86" rx="9" stroke-width="1.4"/>
    <text x="123" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">environment.yml</text>
    <text x="24" y="88" font-size="9.5" fill="currentColor">intent: names, channels, ranges</text>
    <text x="24" y="106" font-size="9.5" fill="currentColor">re-solving later may differ &#8212; legitimately</text>
    <rect x="284" y="40" width="230" height="86" rx="9" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="399" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">the lock file</text>
    <text x="300" y="88" font-size="9.5" fill="currentColor">exact versions + build strings</text>
    <text x="300" y="106" font-size="9.5" font-weight="bold" fill="currentColor">the only reproducible artefact &#8212; commit it</text>
    <rect x="560" y="40" width="232" height="86" rx="9" stroke-width="1.4"/>
    <text x="676" y="66" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">installation</text>
    <text x="576" y="88" font-size="9.5" fill="currentColor">materialises the same environment</text>
    <text x="576" y="106" font-size="9.5" fill="currentColor">on any machine of that platform</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="238" y1="83" x2="278" y2="83"/><polygon points="273,78 283,83 273,88" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="514" y1="83" x2="554" y2="83"/><polygon points="549,78 559,83 549,88" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="258" y="34" text-anchor="middle" font-size="9" fill="currentColor">solve</text>
    <text x="534" y="34" text-anchor="middle" font-size="9" fill="currentColor">install</text>
    <rect x="8" y="164" width="784" height="52" rx="8" stroke-width="1.5" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="186" font-size="11" font-weight="bold" fill="currentColor">The common mistake: installing straight from environment.yml in CI.</text>
    <text x="24" y="206" font-size="10" fill="currentColor">That performs a fresh solve on every run, so two runs a week apart can install different builds of GEOS from identical source.</text>
    <path d="M123 126 C 123 146, 123 150, 123 160" stroke-width="1.4" stroke-dasharray="4 3" stroke="var(--accent-amber, currentColor)"/>
    <polygon points="118,154 128,154 123,164" fill="var(--accent-amber, currentColor)" stroke="none"/>
    <line x1="8" y1="238" x2="792" y2="238" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="258" font-size="10.5" fill="currentColor">The distinction matters most for spatial stacks, because the packages that move are the compiled ones whose behaviour differs between builds.</text>
  </g>
</svg>

## Lock-strategy reference

| Artifact | Reproducible? | Cross-platform? | Use for |
|----------|---------------|-----------------|---------|
| `environment.yml` (ranges) | No — re-solves | Yes | Human-editable source of intent |
| `conda list --explicit` | Yes, per platform | No | Single-OS pinning |
| `conda-lock` multi-platform lock | Yes | Yes | CI across Linux/macOS runners |
| Built container image | Yes | Per image | Fastest gate startup |

## Step-by-step implementation

The workflow targets **conda-lock**, **conda-forge** and a Linux CI runner, with the same lock reusable locally.

### Step 1 — Declare intent with a pinned channel

Pin the channel to conda-forge only and disable channel mixing so a package never resolves from an unexpected source.

```yaml
# environment.yml — source of intent, not the lock
name: gis-test
channels: [conda-forge]
channel_priority: strict
dependencies:
  - python=3.12
  - gdal=3.9.2
  - geos=3.12.1
  - proj=9.4.1
  - geopandas=0.14.*
  - shapely=2.0.*
  - pytest=7.*
```

### Step 2 — Solve once and lock

```bash
pip install conda-lock
conda-lock lock -f environment.yml -p linux-64 -p osx-arm64
# produces conda-lock.yml with exact builds per platform — commit it
```

### Step 3 — Install from the lock in CI

```yaml
# .github/workflows/spatial.yml
      - uses: mamba-org/setup-micromamba@v1
        with:
          environment-file: conda-lock.yml     # install the lock, never re-solve
          environment-name: gis-test
```

### Step 4 — Assert the solved stack at runtime

A session fixture fails fast if the environment CI actually built does not match the pinned versions — the same guard the [containerized runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) work uses for Docker images.

```python
# conftest.py
import pytest, shapely, pyproj
from osgeo import gdal

@pytest.fixture(scope="session", autouse=True)
def assert_conda_stack():
    assert shapely.geos_version == (3, 12, 1)
    assert pyproj.proj_version_str.startswith("9.4.1")
    assert gdal.__version__.startswith("3.9.2")
```

## Why the platform matters more here than elsewhere

A lock file is per-platform, and that constraint has sharper consequences for spatial work than for ordinary Python. The compiled stack differs between a developer's machine and the runner in ways that are invisible until a geometry result changes: different compilers, different optimisation flags, occasionally a different upstream patch level of GEOS carried by the same package version.

The workable arrangement is to solve for every platform the team actually uses and commit all of the resulting locks, then select by platform at install time. Solving only for the runner's platform saves a moment and gives developers an environment nobody verified; solving only for the developer's platform gives a gate running on something the lock never described.

| Symptom | Usual cause | Fix |
|---------|-------------|-----|
| Works locally, geometry differs in CI | Locks solved for one platform only | Solve and commit a lock per platform |
| Lock file changes on every solve | Loose ranges in the intent file | Constrain the intent, re-solve deliberately |
| Install is slow despite the lock | Solver still running | Install from the lock, never from intent |
| A package version differs from the lock | Something installed outside conda afterwards | Assert the resolved stack at start-up |
| The lock cannot be solved at all | Conflicting pins across the spatial stack | Relax the binding, never the C library |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="One intent file solved into several platform-specific lock files. A single environment file is solved once per platform, producing a lock for Linux on x86-64, a lock for Linux on ARM64 and a lock for macOS on ARM64. Each lock is committed, and installation selects the lock matching the current platform. A note warns that solving for only one platform leaves either the developers or the runner using an environment that no lock file ever described.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>One intent, one lock per platform</title>
  <desc>A single environment file feeds a solve step that runs once per target platform, producing three committed lock files: Linux on x86-64, Linux on ARM64, and macOS on ARM64. At install time the lock matching the current platform is selected. Annotations record which population each lock serves — the CI runners, the ARM build agents and the developers' laptops. A closing warning states that solving for only one platform leaves either the developers or the runner operating in an environment no lock file ever described, which is where "works locally" reports come from.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="96" width="170" height="60" rx="9" stroke-width="1.5"/>
    <text x="93" y="122" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">environment.yml</text>
    <text x="93" y="139" text-anchor="middle" font-size="9.5" fill="currentColor">one statement of intent</text>
    <rect x="234" y="96" width="130" height="60" rx="9" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="299" y="122" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">solve</text>
    <text x="299" y="139" text-anchor="middle" font-size="9.5" fill="currentColor">once per platform</text>
    <g stroke-width="1.5" stroke="var(--brand, currentColor)">
      <rect x="424" y="26" width="220" height="52" rx="8"/>
      <rect x="424" y="100" width="220" height="52" rx="8"/>
      <rect x="424" y="174" width="220" height="52" rx="8"/>
    </g>
    <g font-size="10.5" font-weight="bold" fill="currentColor">
      <text x="440" y="48">linux-64.lock</text>
      <text x="440" y="122">linux-aarch64.lock</text>
      <text x="440" y="196">osx-arm64.lock</text>
    </g>
    <g font-size="9" fill="currentColor">
      <text x="440" y="66">the CI runners</text>
      <text x="440" y="140">ARM build agents</text>
      <text x="440" y="214">developer laptops</text>
    </g>
    <rect x="676" y="100" width="116" height="52" rx="8" stroke-width="1.5"/>
    <text x="734" y="122" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">install</text>
    <text x="734" y="138" text-anchor="middle" font-size="9" fill="currentColor">select by platform</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="178" y1="126" x2="228" y2="126"/><polygon points="223,121 233,126 223,131" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M364 116 C 396 116, 392 52, 418 52" fill="none"/><polygon points="413,47 423,52 413,57" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="364" y1="126" x2="418" y2="126"/><polygon points="413,121 423,126 413,131" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M364 136 C 396 136, 392 200, 418 200" fill="none"/><polygon points="413,195 423,200 413,205" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M644 52 C 664 52, 660 116, 670 116" fill="none"/><polygon points="665,111 675,116 665,121" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="644" y1="126" x2="670" y2="126"/><polygon points="665,121 675,126 665,131" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M644 200 C 664 200, 660 136, 670 136" fill="none"/><polygon points="665,131 675,136 665,141" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="240" x2="792" y2="240" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="258" font-size="10.5" fill="currentColor">Solving for one platform only leaves either the developers or the runner in an environment no lock ever described &#8212; the origin of most &#8220;works locally&#8221; reports.</text>
  </g>
</svg>

The last row of the table is worth expanding, because it is where teams make the wrong trade under pressure. When a solve fails, the temptation is to relax the C library pin — allowing a range on GEOS or PROJ — because that usually resolves the conflict immediately. It also reintroduces exactly the non-determinism the lock exists to remove. The correct move is to relax the *binding* version instead, or to accept an older stack until the conflict clears upstream, because the binding's exact version rarely changes a geometric result and the engine's always can.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What to relax when a solve conflicts. The dependency stack is drawn in three tiers: the C engines GEOS, PROJ and GDAL at the base, the Python bindings above them, and the application code on top. When a solve cannot be satisfied, relaxing the application or binding tier is safe because neither changes geometric results, while relaxing the engine tier resolves the conflict at the cost of reintroducing the non-determinism the lock exists to prevent. The engines tier is therefore marked as the last thing to loosen, not the first.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Relax from the top of the stack, never from the bottom</title>
  <desc>A three-tier dependency stack. The base tier holds the compiled engines GEOS, PROJ and GDAL and is marked as the last thing to relax, because loosening it changes geometric results and reintroduces the non-determinism the lock exists to prevent. The middle tier holds the Python bindings and is marked as safe to relax first, since the binding version rarely affects a geometric outcome. The top tier holds the application's own dependencies and is marked as safest of all. Arrows on the right indicate the order in which pins should be loosened when a solve cannot be satisfied: top tier first, base tier last and only deliberately.</desc>
  <g font-family="sans-serif">
    <rect x="120" y="26" width="420" height="52" rx="8" stroke-width="1.4"/>
    <text x="330" y="48" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">application dependencies</text>
    <text x="330" y="66" text-anchor="middle" font-size="9.5" fill="currentColor">no effect on geometry</text>
    <rect x="120" y="92" width="420" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="330" y="114" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">python bindings</text>
    <text x="330" y="132" text-anchor="middle" font-size="9.5" fill="currentColor">rarely changes a geometric result</text>
    <rect x="120" y="158" width="420" height="52" rx="8" stroke-width="1.8" stroke="var(--accent-purple, currentColor)"/>
    <text x="330" y="180" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">GEOS · PROJ · GDAL</text>
    <text x="330" y="198" text-anchor="middle" font-size="9.5" fill="currentColor">changing this changes answers</text>
    <text x="572" y="46" font-size="10.5" font-weight="bold" fill="currentColor">relax first</text>
    <text x="572" y="112" font-size="10.5" font-weight="bold" fill="currentColor">relax second</text>
    <text x="572" y="178" font-size="10.5" font-weight="bold" fill="currentColor">relax last, deliberately</text>
    <text x="572" y="194" font-size="9.5" fill="currentColor">and re-run the drift checks</text>
    <line x1="556" y1="52" x2="556" y2="184" stroke-width="1.5"/>
    <polygon points="551,178 561,178 556,188" fill="currentColor" stroke="none"/>
    <line x1="8" y1="226" x2="792" y2="226" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="244" font-size="10.5" fill="currentColor">Under deadline pressure the instinct is the reverse, because loosening the engine pin clears the conflict fastest. It also removes the guarantee.</text>
  </g>
</svg>

## Verification pattern

Confirm the lock installs identically by resolving the environment on a clean machine and diffing the explicit package list; an empty diff proves reproducibility.

```bash
micromamba create -n verify -f conda-lock.yml
micromamba run -n verify conda list --explicit | sha256sum
# The hash must match across machines and runs
```

## Failure modes and edge cases

1. **Ranges instead of a lock.** `geos>=3.12` re-solves as conda-forge publishes builds; commit `conda-lock.yml`, not the loose `environment.yml`, for CI.
2. **Channel mixing.** Without `channel_priority: strict`, a package can resolve from `defaults` with a different GEOS build than conda-forge; pin the channel.
3. **Platform-specific lock on the wrong runner.** A `linux-64` explicit lock fails on an `osx-arm64` runner; use `conda-lock`'s multi-platform lock for mixed fleets.
4. **Stale lock after an intent change.** Editing `environment.yml` without re-running `conda-lock` leaves CI installing the old solved set; regenerate the lock in the same commit.
5. **Micromamba vs conda solver drift.** Solving with one tool and installing with another can differ; standardize on one resolver and lock with it.

### Where conda beats a wheel-based image, and where it does not

Conda earns its place when the spatial stack is the hard part of the environment: it resolves the compiled libraries and the Python bindings together, from one channel, with one solver, which removes the class of problem where a wheel's bundled engine and a system package disagree. For a data-science-shaped project with GDAL, rasterio, PROJ, and a scientific stack alongside them, nothing else resolves that cleanly.

It costs image size and start-up time, and those costs land on every CI run. A slim wheel-based image starts faster and pulls less, which matters when the gate has a five-minute budget and the runner is cold. Where the spatial dependencies are few and the wheels are well-maintained, the wheel route is the cheaper answer and the reproducibility gap is closed by hash-pinning rather than by a solver.

A reasonable rule: use conda when the environment is the difficulty, and wheels when the environment is routine and speed is the constraint. What is not reasonable is mixing the two in one environment. Installing a spatial package with pip into a conda environment that already provides its C library produces two engines and an ABI question, which is the least debuggable configuration available.

### Refreshing the lock without losing the guarantee

A lock is not permanent, and the refresh should be a scheduled, reviewable event rather than a reaction to a broken build. Re-solve on a cadence, commit the resulting lock as its own change, and run the full suite against it before it becomes the pinned lock. Because the diff of a lock file is unreadable, the review that matters is the test run rather than the file — which is why the refresh should never be bundled into a change that also alters code.

## Conclusion

Reproducible conda environments for spatial CI come from locking the solved stack, not the loose spec: pin the channel, solve once with `conda-lock`, install the lock verbatim in CI, and assert the versions at runtime. That turns conda-forge's unified GDAL/GEOS/PROJ resolution into a deterministic gate runtime, free of the ABI mismatches that come from mixing package sources. For the alternative Docker-pinning path and the broader runtime picture, return to [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/).

Commit the lock files alongside the intent file so a reader can see both what was asked for and what was resolved.

Assert the solved stack at start-up as well, so a manual change inside a running environment cannot go unnoticed.

Treat a lock refresh as its own change, never bundled with code.

## Related

- [Pinning GDAL/PROJ Versions in Docker Test Images](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/)
- [Caching GDAL/PROJ Wheels in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/)
- Parent: [Containerized GIS Test Runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/)
