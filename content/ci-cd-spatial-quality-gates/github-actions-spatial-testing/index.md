---
title: "GitHub Actions Spatial Testing"
description: "Run spatial validation as a required GitHub Actions status check — matrix builds across GDAL/PROJ versions, cached spatial wheels, pytest-geo gates that block the merge, and structured artifacts for failed geometry."
slug: github-actions-spatial-testing
type: guide
breadcrumb: "GitHub Actions Spatial Testing"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# GitHub Actions Spatial Testing

GitHub Actions is where most teams enforce their first spatial quality gate, because a workflow can be wired as a required status check that physically blocks a merge until the spatial assertions pass. This pattern sits beneath [CI/CD spatial quality gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/) and covers the concrete mechanics: how to install the GDAL/PROJ stack quickly, how to run the fast pre-merge tier on every push, how to matrix across engine versions so an upgrade cannot silently change a result, and how to surface a failed geometry as a downloadable artifact instead of a wall of console text. The reason spatial CI on Actions needs its own treatment is that the default `actions/setup-python` step does not solve the hard part — the binary geometry libraries behind Shapely, GeoPandas and pyproj — and getting that wrong is what produces "passes locally, fails in CI" reports.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 36 808 170" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="GitHub Actions spatial workflow. A pull request triggers a workflow whose first job restores a cache of spatial wheels, then runs a matrix of jobs across two GDAL and PROJ version pairs. Each matrix job runs pytest-geo assertions and uploads failed-geometry artifacts. A required status check aggregates the matrix and blocks or allows the merge.">
  <rect class="svg-bg" x="-4" y="36" width="808" height="170" fill="var(--bg)"/>
  <title>GitHub Actions spatial workflow from pull request to required status check</title>
  <desc>A pull request triggers a workflow. A setup job restores a spatial-wheel cache. A matrix then fans out across two GDAL and PROJ pairs; each matrix job runs pytest-geo and uploads failed-geometry artifacts. A required status check aggregates the matrix result and gates the merge.</desc>
  <g font-family="sans-serif">
    <rect x="12" y="98" width="96" height="46" rx="23" stroke-width="1.5"/>
    <text x="60" y="120" text-anchor="middle" font-size="11.5" fill="currentColor">Pull</text>
    <text x="60" y="135" text-anchor="middle" font-size="11.5" fill="currentColor">request</text>
    <rect x="136" y="98" width="120" height="46" rx="8" stroke-width="1.4"/>
    <text x="196" y="118" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Restore cache</text>
    <text x="196" y="133" text-anchor="middle" font-size="9.5" fill="currentColor">spatial wheels</text>
    <!-- matrix -->
    <rect x="300" y="52" width="184" height="44" rx="8" stroke-width="1.4"/>
    <text x="392" y="72" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">GDAL 3.8 · PROJ 9.3</text>
    <text x="392" y="87" text-anchor="middle" font-size="9.5" fill="currentColor">pytest-geo</text>
    <rect x="300" y="146" width="184" height="44" rx="8" stroke-width="1.4"/>
    <text x="392" y="166" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">GDAL 3.9 · PROJ 9.4</text>
    <text x="392" y="181" text-anchor="middle" font-size="9.5" fill="currentColor">pytest-geo</text>
    <rect x="524" y="98" width="120" height="46" rx="8" stroke-width="1.4"/>
    <text x="584" y="118" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Artifacts</text>
    <text x="584" y="133" text-anchor="middle" font-size="9.5" fill="currentColor">failed geometry</text>
    <rect x="676" y="94" width="112" height="54" rx="27" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="732" y="116" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Required</text>
    <text x="732" y="131" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">check</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="108" y1="121" x2="134" y2="121"/><polygon points="129,116 139,121 129,126" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="256" y1="115" x2="298" y2="78"/><polygon points="293,75 300,74 297,82" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="256" y1="127" x2="298" y2="164"/><polygon points="293,160 300,168 292,167" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="484" y1="74" x2="522" y2="112"/><polygon points="517,108 524,116 516,115" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="484" y1="168" x2="522" y2="130"/><polygon points="516,127 524,126 521,134" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="644" y1="121" x2="674" y2="121"/><polygon points="669,116 679,121 669,126" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
  </g>
</svg>

Every spatial workflow decomposes into the same four responsibilities: provision the binary stack reproducibly, run assertions as ordered tiers, matrix across the engine versions you support, and report failures as reviewable artifacts. The sections below take each in turn, with the two hardest — [gating pull requests with pytest-geo](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/gating-pull-requests-with-pytest-geo-in-github-actions/) and [caching GDAL/PROJ wheels](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/) — expanded in their own worked guides.

## Workflow Responsibility Reference

| Responsibility | Actions primitive | What it prevents | Typical budget |
|----------------|-------------------|------------------|----------------|
| Provision stack | Container `image:` or cached wheels | Engine-version drift between runs | 5–40 s |
| Run assertions | `pytest` step, ordered markers | Slow checks blocking fast feedback | < 60 s (pre-merge) |
| Matrix engines | `strategy.matrix` | An upgrade silently changing a result | ×N job time |
| Report failures | `actions/upload-artifact` | Non-reproducible console-only failures | negligible |
| Enforce | Branch protection required check | Merging a spatial regression | 0 |

## Provisioning the Spatial Stack

The single most consequential choice in a spatial workflow is how the geometry libraries reach the runner. Three approaches dominate, and they trade reproducibility against speed. A container `image:` on the job gives exact GDAL, GEOS and PROJ versions with no install step, at the cost of pulling the image. Pinned wheels via `pip install` are fast when cached but only reproducible if every binary dependency is pinned. System packages via `apt` are fastest to write but least reproducible, because the distribution can bump GDAL under you. For a gate that must be deterministic, prefer a container or fully pinned wheels — the details of building that image live under [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/).

```yaml
# .github/workflows/spatial.yml — container gives an exact, pinned stack
jobs:
  spatial:
    runs-on: ubuntu-24.04
    container:
      image: ghcr.io/acme/gis-test:gdal3.9.2-proj9.4.1   # pinned, not :latest
    steps:
      - uses: actions/checkout@v4
      - run: pip install -e '.[test]'      # app + pinned test extras
      - run: pytest -q -m "geometry and not slow"   # fast tier only
```

## Ordered Assertion Tiers

Spatial assertions must run cheapest-first so a missing CRS never blocks behind a million-vertex Hausdorff comparison. Express the tiers with `pytest` markers and select them per gate: the pre-merge job runs `not slow`, the nightly job runs everything. The [spatial assertion types](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) taxonomy maps directly onto these markers — metadata and validity are fast, geometric tolerance checks are moderate, cross-engine joins are slow.

```python
# conftest.py — register markers so unknown-marker warnings do not mask real ones
def pytest_configure(config):
    for m in ("geometry", "topology", "crs", "slow"):
        config.addinivalue_line("markers", f"{m}: spatial test tier")
```

```python
# tests/test_geometry.py
import pytest, geopandas as gpd
from shapely import is_valid

@pytest.mark.geometry
def test_all_geometries_valid():
    gdf = gpd.read_file("tests/fixtures/parcels.gpkg")
    invalid = gdf[~gdf.geometry.map(is_valid)]
    assert invalid.empty, f"{len(invalid)} invalid geometries: {list(invalid.index)}"
```

## Matrix Testing Across Engine Versions

Because GEOS and PROJ can change a result across builds, matrix the workflow over the engine versions your production runtimes actually use. A matrix that spans the version you run today and the version you plan to upgrade to turns an upgrade from a surprise into a green or red check before you cut over.

{% raw %}
```yaml
strategy:
  fail-fast: false          # let every cell report, do not cancel on first red
  matrix:
    include:
      - { image: "ghcr.io/acme/gis-test:gdal3.8.4-proj9.3.1" }
      - { image: "ghcr.io/acme/gis-test:gdal3.9.2-proj9.4.1" }
container:
  image: ${{ matrix.image }}
```
{% endraw %}

Set `fail-fast: false` so a failure in one engine pair does not cancel the others — when an upgrade regresses, you want to see exactly which version pair broke, not just that something did.

## Reporting Failed Geometry as Artifacts

A spatial failure is far more debuggable as a file than as a stack trace. Serialize the offending features to GeoJSON on failure and upload them, so a reviewer can open the geometry in a viewer rather than reconstruct it from coordinates in a log — and so no raw coordinate needs to be pasted into a public log, which matters for the [security boundaries](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) around location PII.

```python
# conftest.py — dump failing geometry for artifact upload
import json, os, pytest

@pytest.fixture
def geom_recorder():
    failures = []
    yield failures
    if failures:
        os.makedirs("artifacts", exist_ok=True)
        with open("artifacts/failed_geometry.geojson", "w") as fh:
            json.dump({"type": "FeatureCollection", "features": failures}, fh)
```

```yaml
      - name: Upload failed geometry
        if: failure()
        uses: actions/upload-artifact@v4
        with: { name: failed-geometry, path: artifacts/ }
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How a spatial workflow's jobs should depend on one another. A single setup job resolves the container and restores the dependency cache, and three assertion jobs depend on it: contract checks, geometry checks and parity checks, which run concurrently. A required status check depends on all three. A separate matrix job depends only on setup and reports independently without feeding the required check, so an upstream engine release cannot block a merge. A note contrasts this with a single sequential job in which a slow check delays every other result.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Job graph: one setup, parallel assertions, an advisory matrix</title>
  <desc>A dependency graph of workflow jobs. A setup job resolves the pinned container and restores the dependency cache. Three assertion jobs — contract, geometry and parity — each depend on setup and run concurrently. A required status check job depends on all three and is the one branch protection enforces. Separately, a matrix job depends only on setup, runs the same suite against a candidate engine version, and reports on its own without feeding the required check, so an upstream release cannot block merges. A note observes that collapsing all of this into one sequential job makes the slowest check the latency of every result.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="104" width="150" height="56" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="128" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">setup</text>
    <text x="83" y="145" text-anchor="middle" font-size="9" fill="currentColor">container + cache</text>
    <g stroke-width="1.5" stroke="var(--accent-blue, currentColor)">
      <rect x="238" y="30" width="170" height="50" rx="8"/>
      <rect x="238" y="106" width="170" height="50" rx="8"/>
      <rect x="238" y="182" width="170" height="50" rx="8"/>
    </g>
    <g font-size="11" font-weight="bold" fill="currentColor" text-anchor="middle">
      <text x="323" y="52">contract</text>
      <text x="323" y="128">geometry</text>
      <text x="323" y="204">parity</text>
    </g>
    <g font-size="9" fill="currentColor" text-anchor="middle">
      <text x="323" y="68">schema · CRS</text>
      <text x="323" y="144">validity · topology</text>
      <text x="323" y="220">formats round-trip</text>
    </g>
    <rect x="486" y="106" width="180" height="50" rx="8" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="576" y="128" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">required check</text>
    <text x="576" y="145" text-anchor="middle" font-size="9" fill="currentColor">branch protection enforces this</text>
    <rect x="486" y="20" width="290" height="50" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="502" y="42" font-size="11" font-weight="bold" fill="currentColor">matrix &#8212; candidate engine version</text>
    <text x="502" y="58" font-size="9" fill="currentColor">reports independently &#183; never required</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <path d="M158 118 C 196 118, 194 55, 232 55" fill="none"/><polygon points="227,50 237,55 227,60" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="158" y1="131" x2="232" y2="131"/><polygon points="227,126 237,131 227,136" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M158 146 C 196 146, 194 207, 232 207" fill="none"/><polygon points="227,202 237,207 227,212" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M408 55 C 442 55, 444 118, 480 118" fill="none"/><polygon points="475,113 485,118 475,123" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="408" y1="131" x2="480" y2="131"/><polygon points="475,126 485,131 475,136" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M408 207 C 442 207, 444 144, 480 144" fill="none"/><polygon points="475,139 485,144 475,149" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <path d="M96 104 C 96 60, 300 24, 480 40" fill="none" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <polygon points="475,35 486,41 474,45" fill="var(--accent-amber, currentColor)" stroke="none"/>
    <line x1="8" y1="244" x2="792" y2="244" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="258" font-size="10.5" fill="currentColor">Collapsed into one sequential job, the slowest check becomes the latency of every result &#8212; and a parity failure hides behind a geometry failure.</text>
  </g>
</svg>

## Enforcing the Gate with Branch Protection

The workflow only becomes a gate when branch protection marks it required. Point the required check at the aggregating job (not each matrix cell) so the rule reads "spatial suite passed" regardless of how many engine pairs ran. This is the same enforcement model whether the assertions are written with pytest or delegated to Great Expectations — the choice between them is covered in [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/).

## What a Spatial Workflow Should Emit Besides a Verdict

A workflow that returns only pass or fail throws away most of what the run knew. Four artefacts, each cheap to produce, turn a red build from a starting point for investigation into a finished diagnosis — and they are the difference between a gate people trust and one they re-run.

**The quarantine dataset.** Every feature that failed, written as a GeoPackage with the rule name and the reason attached, uploaded as an artefact. An engineer downloads it, opens it in a desktop GIS, and sees the problem. Nothing else in a CI report substitutes for looking at the geometry.

**The structured run summary.** Engine versions, input content hash, source revision, per-rule counts. One machine-readable file that answers "was this the data or the environment" without a second run.

**Inline annotations on the diff.** Where a failure maps to a line — a changed threshold, an altered transformation — an annotation puts it in front of the reviewer rather than in a log they must open.

**The metric series.** Counts and measured drift, pushed to wherever the team watches trends, so a rule that is quietly degrading is visible before it crosses a threshold.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four outputs of a spatial CI job beyond the pass or fail verdict, each with its consumer. A quarantine GeoPackage carrying failing features goes to an engineer who opens it in a desktop GIS. A structured run summary carrying engine versions, the input hash and per-rule counts answers whether the cause was data or environment. Inline diff annotations put failures in front of the reviewer. A metric series carrying counts and measured drift goes to the dashboard where a degrading rule becomes visible before it breaches its threshold. The verdict itself is shown as only one of five outputs.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Five outputs, only one of which is the verdict</title>
  <desc>A workflow run fans out into five outputs. The verdict, pass or fail, goes to the merge gate. A quarantine GeoPackage containing every failing feature with its rule and reason goes to an engineer, who opens it directly in a desktop GIS. A structured run summary carrying engine versions, the input content hash, the source revision and per-rule counts answers whether the cause was the data or the environment. Inline annotations attach failures to the relevant lines of the diff for the reviewer. A metric series of counts and measured drift is pushed to the dashboard where a slowly degrading rule becomes visible before it breaches any threshold.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="104" width="150" height="60" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="130" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">workflow run</text>
    <text x="83" y="147" text-anchor="middle" font-size="9.5" fill="currentColor">pinned container</text>
    <rect x="230" y="12" width="290" height="42" rx="7" stroke-width="1.4"/>
    <text x="246" y="38" font-size="10.5" font-weight="bold" fill="currentColor">verdict &#8212; pass or fail</text>
    <text x="560" y="38" font-size="10" fill="currentColor">&#8594; the merge gate</text>
    <rect x="230" y="62" width="290" height="42" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="246" y="80" font-size="10.5" font-weight="bold" fill="currentColor">quarantine.gpkg</text>
    <text x="246" y="96" font-size="9" fill="currentColor">failing features + rule + reason</text>
    <text x="560" y="88" font-size="10" fill="currentColor">&#8594; open it in a GIS</text>
    <rect x="230" y="112" width="290" height="42" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="246" y="130" font-size="10.5" font-weight="bold" fill="currentColor">run summary</text>
    <text x="246" y="146" font-size="9" fill="currentColor">engine versions, input hash, counts</text>
    <text x="560" y="138" font-size="10" fill="currentColor">&#8594; data or environment?</text>
    <rect x="230" y="162" width="290" height="42" rx="7" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="246" y="180" font-size="10.5" font-weight="bold" fill="currentColor">inline annotations</text>
    <text x="246" y="196" font-size="9" fill="currentColor">attached to the diff</text>
    <text x="560" y="188" font-size="10" fill="currentColor">&#8594; the reviewer sees it</text>
    <rect x="230" y="212" width="290" height="42" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="246" y="230" font-size="10.5" font-weight="bold" fill="currentColor">metric series</text>
    <text x="246" y="246" font-size="9" fill="currentColor">counts and measured drift</text>
    <text x="560" y="238" font-size="10" fill="currentColor">&#8594; degradation, before the breach</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <path d="M158 120 C 196 120, 190 33, 224 33" fill="none"/><polygon points="219,28 229,33 219,38" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M158 126 C 196 126, 190 83, 224 83" fill="none"/><polygon points="219,78 229,83 219,88" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="158" y1="133" x2="224" y2="133"/><polygon points="219,128 229,133 219,138" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M158 142 C 196 142, 190 183, 224 183" fill="none"/><polygon points="219,178 229,183 219,188" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M158 148 C 196 148, 190 233, 224 233" fill="none"/><polygon points="219,228 229,233 219,238" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
  </g>
</svg>

The quarantine artefact is the one with the highest return and the lowest adoption. Writing failing features to a file costs a few lines in a fixture teardown, and it removes the single most common reason a spatial failure takes an afternoon: the engineer cannot see what failed. A rule name and a feature identifier tell you *that* something is wrong; the geometry tells you *what*, usually in seconds.

## Keeping the Matrix Honest

A version matrix is the standard answer to engine drift, and it is easy to build one that costs a great deal and proves very little. Three properties separate a useful matrix from an expensive one.

**It must vary only what it claims to vary.** A matrix whose entries differ in GEOS version *and* base image *and* Python version cannot attribute a failure to any of them. One axis per matrix, and where several axes genuinely matter, run several matrices rather than a cross-product nobody can read.

**It must not block the merge.** The pinned combination gates; the matrix informs. Making a matrix entry required turns every upstream release into a merge outage, and the predictable response is to remove the entry rather than to investigate it.

**Its failures need an owner and a cadence.** A matrix that goes red and stays red for a quarter has become decoration. Reviewing it weekly, with someone accountable, is what keeps it a signal.

| Matrix design | Cost | What a failure tells you |
|---------------|------|--------------------------|
| One axis: GEOS version, everything else pinned | Low | An engine change altered a result |
| One axis: PROJ data package | Low | A grid change moved coordinates |
| Cross-product of four axes | High | Something changed — unclear what |
| Matrix entries required for merge | Low compute, high disruption | Upstream released; your merges stopped |

The most valuable single matrix in a spatial project is usually the narrowest one: the current pinned GEOS against the next release, on the same image, running the same suite. It costs one extra job, it answers the question that upgrade planning actually asks, and its failures are unambiguous.

## Common Failure Modes and Gotchas

1. **`setup-python` without the binary stack.** Installing Python does not install GDAL; the `pip install shapely` wheel bundles its own GEOS, but `fiona`/`pyogrio` need GDAL present. Use a container or a spatial-aware install action.
2. **`:latest` image tags.** A floating tag makes the runtime non-deterministic; a rebuild of `:latest` can change GEOS and break a previously green gate. Always pin.
3. **`fail-fast: true` on a matrix.** The default cancels sibling jobs on the first failure, hiding which engine pair actually regressed.
4. **Uncached wheels in the fast lane.** A cold GDAL/PROJ install can dominate a sub-minute gate; without a cache the pre-merge tier stops being fast — see the [caching guide](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/).
5. **Raw coordinates in logs.** Echoing failing geometry into the job log can leak location PII; write it to an artifact instead.
6. **Required check pointed at a matrix cell.** If branch protection requires one specific cell, dropping that engine from the matrix silently disables the gate.

## Frequently Asked Questions

### Should the spatial stack come from a container or from a setup action?

A container, for anything whose result depends on the geometry engine. A setup action installs into the runner's image, which means the surrounding system libraries are whatever the runner ships this week — and that is exactly the variable a spatial gate needs fixed. Running the job inside a pinned image makes the compiled layer identical to what a developer gets locally, which is the whole point.

### How do we keep the workflow file readable as the suite grows?

Move logic out of the YAML. A workflow that calls one script per job stays short, and the script is testable locally in a way a workflow step never is. The rule of thumb: if a step contains a conditional, it belongs in a script. Workflows that accumulate shell logic become the least-reviewed, least-tested code in the repository, and spatial pipelines accumulate it faster than most because of environment handling.

### Is it worth caching fixtures as well as dependencies?

Only if they are expensive to generate and their generator is hashable. A cache keyed on a hash of the generator source plus its configuration is safe; one keyed on a branch name or a date is how a stale fixture survives for weeks and quietly weakens every test that uses it. When in doubt, regenerate — deterministic generation is usually fast, and the correctness guarantee is worth more than the seconds.

### What should happen when the workflow itself changes?

Run the full suite, including anything usually deferred. A change to the gate is the one case where the cheap-fast split does not apply, because the thing under test is the gate rather than the data. Scoping the workflow's own changes to a reduced run is how a broken nightly job ships unnoticed.

### How do we handle secrets for a private data source in a spatial job?

Keep them out of the pre-merge lane entirely, by making that lane run against generated fixtures. Pull requests from forks cannot access secrets in most configurations, and a gate that only works for internal branches is not a gate. Where a job genuinely needs credentials — a nightly run against a real store — put it on a separate workflow with its own trigger, so the fast lane never depends on them.

### Should annotations be produced for every failure?

For failures that map to a line, yes. For a data failure with no diff location — a fixture that drifted, an upstream dataset that changed — an annotation attached to an arbitrary line is worse than none, because it implies a cause that is not there. Those belong in the job summary and the quarantine artefact, where their actual context lives.

### Keeping the fast lane fast as the suite grows

The pre-merge lane degrades gradually and nobody notices until it is too slow to be useful. Two habits keep it honest. First, record the lane's duration as a metric and alert on the trend rather than on a threshold — a lane that has grown from ninety seconds to four minutes over a quarter is a problem long before it crosses five. Second, require that any new test declares which lane it belongs in, and make the fast lane's membership a deliberate decision rather than the default.

The alternative, discovered by most teams eventually, is a periodic emergency in which someone spends a week splitting a suite that grew organically. Measuring from the start turns that into a series of small decisions made while the context is still fresh.

### Reusable workflows across repositories

Once more than one repository gates on spatial rules, the workflows drift apart within a quarter. A reusable workflow, called from each repository with a small set of inputs, keeps the gate's shape identical everywhere while letting each project name its own paths and markers.

What belongs in the reusable definition is the structure: the container, the job graph, the artefact handling, the summary format. What belongs in the caller is everything project-specific. The failure mode to avoid is a reusable workflow with a dozen inputs, which is a copy of every caller's specifics wearing a shared name — at that point the sharing has cost more than it saved.

## Conclusion

A GitHub Actions spatial gate is four disciplined choices: a pinned binary stack, cost-ordered assertion tiers, a matrix over the engine versions you support, and failures reported as artifacts — all enforced by a required status check. Built this way, the workflow blocks a spatial regression at the pull request rather than discovering it in production, and it does so reproducibly. For the platform-neutral gate architecture these workflows implement, return to [CI/CD spatial quality gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/).

The workflow is infrastructure, and it deserves the same review standard as the code it protects: small jobs, named clearly, doing one thing each, with logic in scripts that can be run by hand. A gate nobody can read is a gate nobody will fix.

### The smallest useful spatial workflow

It is worth knowing what the minimum looks like, because teams frequently postpone the gate while designing something comprehensive. A workflow that runs on pull requests, inside a pinned image, executing the contract checks alone — schema present, CRS declared and correct, geometry valid — and marked as a required check, is perhaps twenty lines and catches a substantial share of real regressions.

Everything else in this section is an improvement on that base rather than a prerequisite for it. Matrix runs, quarantine artefacts, caching and annotations each add value, and none of them is worth delaying the first enforced check for. The gate that exists imperfectly today prevents more regressions than the complete one that ships next quarter.

## Related Pages

- [Matrix Testing Across GDAL and PROJ Versions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/matrix-testing-across-gdal-and-proj-versions/)
- [Gating Pull Requests with pytest-geo in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/gating-pull-requests-with-pytest-geo-in-github-actions/)
- [Caching GDAL/PROJ Wheels in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/)
- [GitLab CI Spatial Gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/gitlab-ci-spatial-gates/)
- [Containerized GIS Test Runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/)
- Parent: [CI/CD Spatial Quality Gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/)
