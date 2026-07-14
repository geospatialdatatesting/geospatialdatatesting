---
title: "CI/CD Spatial Quality Gates"
description: "The engineering discipline for wiring spatial data validation into CI/CD — GitHub Actions and GitLab gates, container-pinned GDAL/PROJ runtimes, tool-choice decisions, drift budgets and observable pre-merge and nightly gates."
slug: ci-cd-spatial-quality-gates
type: overview
breadcrumb: "CI/CD Spatial Quality Gates"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: true
---
# CI/CD Spatial Quality Gates

CI/CD Spatial Quality Gates is the engineering discipline that turns spatial validation from a manual review step into an automated, blocking part of the deployment pipeline. It takes the predicates, tolerance policies and fixtures defined across [geospatial QA fundamentals and architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) and gives them a place to run on every push: a set of gates that a change must pass before it can merge or ship. Where the fundamentals answer *what* to assert and [spatial test pattern design](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/) answers *how* to write the checks, this body of work answers *where and when they execute* — which stages run pre-merge, which run nightly, how the runtime is pinned so results are reproducible across machines, and how outcomes become observable metrics rather than console noise. A gate is only trustworthy when the same geometry, the same GEOS build and the same PROJ grid produce the same verdict on a laptop and on a runner; everything here exists to guarantee that.

## What This Discipline Covers

Continuous integration for spatial data differs from ordinary CI in three ways that make a naïve `pytest` step unreliable. First, the answer depends on the binary stack — a self-intersection repair or a datum transform can shift by metres between two GEOS or PROJ builds, so an unpinned runtime produces flaky gates. Second, the fixtures are large and slow, so cost-splitting the suite across pre-merge and scheduled tiers is not optional. Third, the tools that install the spatial stack (system GDAL, wheels, conda) each fail differently in a container, so runtime reproducibility is its own engineering problem. This section covers the concrete platforms teams gate on — the [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/) workflow, the [GitLab CI spatial gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/gitlab-ci-spatial-gates/) stages, and [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) — plus the decision framework for [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/) when more than one library can enforce the same rule.

## Gate Architecture

A spatial quality gate is a deployment control point: a stage that reads a candidate change, runs a bounded set of deterministic checks, and returns a pass/fail that the platform enforces on the merge or release. The architecture that keeps gates both fast and thorough splits checks by cost and pins the runtime that evaluates them. Lightweight, exact checks — schema, CRS declaration, geometry validity — run on every push and must finish in well under a minute so they never become the reason a pull request stalls. Expensive, fixture-heavy checks — full topology audits, spatial joins, CRS round-trip drift — run on a schedule against the larger generated collections, where a multi-minute runtime is acceptable.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 260" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Spatial CI/CD gate architecture. A commit enters a pinned runtime container holding fixed GDAL, GEOS and PROJ versions. Inside, a fast pre-merge lane runs schema, CRS and validity checks and feeds a merge gate. A separate scheduled lane runs topology audits, spatial joins and CRS round-trip drift. Both lanes emit structured outcomes to a metrics sink where drift is tracked as a service-level objective.">
  <title>Spatial CI/CD gate architecture: pinned runtime, two lanes, metrics sink</title>
  <desc>A commit flows into a pinned runtime container that fixes GDAL, GEOS and PROJ versions. Within the container a fast pre-merge lane runs schema, CRS and validity checks and feeds a merge gate; a scheduled lane runs topology audits, spatial joins and CRS round-trip drift against larger fixtures. Both lanes emit structured outcomes to a metrics sink where measured drift becomes a service-level objective.</desc>
  <g font-family="sans-serif">
    <rect x="140" y="12" width="520" height="176" rx="10" stroke-width="1.3" stroke-dasharray="5 4"/>
    <text x="150" y="30" font-size="10.5" fill="currentColor">Pinned runtime · GDAL / GEOS / PROJ fixed</text>
    <!-- commit -->
    <rect x="12" y="82" width="104" height="46" rx="23" stroke-width="1.5"/>
    <text x="64" y="110" text-anchor="middle" font-size="12" fill="currentColor">Commit</text>
    <!-- pre-merge lane -->
    <text x="160" y="52" font-size="10.5" font-weight="bold" fill="currentColor">Pre-merge · every push</text>
    <rect x="160" y="60" width="150" height="46" rx="8" stroke-width="1.4"/>
    <text x="235" y="80" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Schema · CRS</text>
    <text x="235" y="96" text-anchor="middle" font-size="9.5" fill="currentColor">validity · fast · exact</text>
    <rect x="342" y="58" width="112" height="50" rx="25" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="398" y="88" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Merge ✓</text>
    <!-- scheduled lane -->
    <text x="160" y="132" font-size="10.5" font-weight="bold" fill="currentColor">Scheduled · nightly</text>
    <rect x="160" y="140" width="150" height="40" rx="8" stroke-width="1.4"/>
    <text x="235" y="156" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">Topology · joins</text>
    <text x="235" y="171" text-anchor="middle" font-size="9.5" fill="currentColor">large fixtures</text>
    <rect x="342" y="140" width="150" height="40" rx="8" stroke-width="1.4"/>
    <text x="417" y="156" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">CRS round-trip</text>
    <text x="417" y="171" text-anchor="middle" font-size="9.5" fill="currentColor">drift vs budget</text>
    <!-- metrics sink -->
    <rect x="672" y="72" width="116" height="66" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="730" y="98" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Metrics sink</text>
    <text x="730" y="114" text-anchor="middle" font-size="9.5" fill="currentColor">Prometheus · OTel</text>
    <text x="730" y="129" text-anchor="middle" font-size="9.5" fill="currentColor">drift = SLO</text>
    <!-- arrows -->
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="116" y1="105" x2="158" y2="83"/>
      <polygon points="153,80 160,82 155,88" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="116" y1="105" x2="158" y2="158"/>
      <polygon points="153,152 160,158 152,162" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="310" y1="83" x2="340" y2="83"/>
      <polygon points="335,78 345,83 335,88" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <g stroke="currentColor" stroke-width="1.3" stroke-dasharray="4 3">
      <path d="M454 83 C 620 83, 610 100, 670 100" fill="none"/>
      <path d="M492 160 C 640 160, 640 128, 670 120" fill="none"/>
    </g>
    <polygon points="665,95 673,100 665,105" fill="currentColor" stroke="none"/>
    <polygon points="665,115 673,120 665,125" fill="currentColor" stroke="none"/>
  </g>
</svg>

The container boundary in that diagram is load-bearing. Both lanes run inside the same pinned runtime so that a topology verdict emitted by the nightly lane is reproducible by the pre-merge lane and by an engineer debugging locally. This is why the discipline treats the runtime image as a versioned artifact in its own right, rebuilt deliberately rather than floating on whatever the base image resolves to at build time — the mechanics of which are the subject of the container runtime work below.

## Pre-Merge Gates on GitHub Actions and GitLab CI

The first stage that a change hits is the pre-merge gate, and its whole value is speed with exactness: it must catch the cheap, unambiguous failures — a wrong geometry type, a missing CRS, an invalid ring — before a human reviewer spends attention on the diff. On GitHub, this is a required status check wired through [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/), where the practical guide to [gating pull requests with pytest-geo in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/gating-pull-requests-with-pytest-geo-in-github-actions/) shows how to fail the merge on a failing spatial assertion. On GitLab, the equivalent is a pipeline stage described under [GitLab CI spatial gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/gitlab-ci-spatial-gates/), where [configuring GitLab CI spatial validation stages](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/gitlab-ci-spatial-gates/configuring-gitlab-ci-spatial-validation-stages/) covers ordering `validate → test → gate` so a schema failure short-circuits before any expensive spatial maths runs.

The recurring cost problem on both platforms is installing the spatial stack quickly. GDAL and PROJ wheels are large and their transitive binary dependencies are slow to resolve, so an uncached install can dominate a job that should take seconds — the caching strategy in [caching GDAL/PROJ wheels in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/) is what keeps the fast lane fast.

| Gate tier | Trigger | Typical budget | Checks it runs |
|-----------|---------|----------------|----------------|
| Pre-merge | Every push / PR | < 60 s | Schema, CRS declaration, geometry validity, small-fixture topology |
| Merge queue | On merge to main | 1–3 min | Cross-format parity, attribute contracts, index correctness |
| Nightly | Scheduled | 5–30 min | Full topology audit, spatial joins, CRS round-trip drift, raster alignment |
| Release | Tag / deploy | Variable | Service-level fixtures, regression baselines against production sample |

## Containerized, Version-Pinned Runtimes

The reason the same test can pass locally and fail in CI almost always traces back to the binary geometry stack. Shapely and GeoPandas call into GEOS; pyproj calls into PROJ; fiona and pyogrio call into GDAL. Each of those C libraries has its own version and, in PROJ's case, a separately versioned datum-grid database. A `make_valid` result, a buffer's vertex count, or a datum shift can differ across builds, so a gate that does not pin the stack is not deterministic. The [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) work treats the image as the unit of reproducibility: [pinning GDAL/PROJ versions in Docker test images](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/) fixes the exact library and grid versions, and [reproducible conda environments for spatial CI](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/reproducible-conda-environments-for-spatial-ci/) does the same for teams that resolve the stack through conda-forge rather than system packages.

Version pinning has a numeric consequence worth stating explicitly. If a transform's ground error is $\varepsilon_{\text{transform}}$ and your gate's tolerance budget is $\tau$, an engine upgrade that changes the transform can push the observed error past the budget:

$$\varepsilon_{\text{observed}} > \tau \iff \text{gate fails after an unpinned upgrade}$$

Recording the engine versions in every gate outcome is what lets a team answer "did an engine change?" in one query instead of a bisect. The version fields belong in the structured log alongside the measured drift.

## Choosing the Right Tool for a Gate

More than one library can often enforce the same spatial rule, and the right choice at gate-writing time depends on where the data already lives and how expensive the check is. A topology rule can be evaluated in-process with Shapely or pushed to the database with PostGIS; a schema-and-domain contract can be expressed as a `pytest` assertion or as a Great Expectations suite; a spatial join in a test can be backed by an in-memory R-tree or a database GiST index. The [choosing spatial testing tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/) decision work compares the realistic options head to head: [pytest-geo vs Great Expectations for spatial validation](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/pytest-geo-vs-great-expectations-for-spatial-validation/), [Shapely vs PostGIS for in-pipeline topology checks](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/shapely-vs-postgis-for-in-pipeline-topology-checks/), and [R-tree vs GiST index performance in test environments](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/rtree-vs-gist-index-performance-in-test-environments/).

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 220" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Decision guide for placing a spatial check. Start from where the data lives. If it is already in PostGIS, prefer a server-side check pushed to the database. If it is in-process as GeoDataFrames, prefer an in-process check with Shapely or Great Expectations. The choice then splits by whether the rule is a schema-and-domain contract, favouring Great Expectations, or a geometry predicate, favouring pytest with Shapely.">
  <title>Choosing where a spatial check runs, by data location and rule type</title>
  <desc>Starting from where the data lives, a check is placed server-side when the data is already in PostGIS, or in-process when it is held as GeoDataFrames. In-process checks then split: schema-and-domain contracts favour Great Expectations while geometry predicates favour pytest with Shapely.</desc>
  <g font-family="sans-serif">
    <rect x="316" y="10" width="168" height="40" rx="8" stroke-width="1.5"/>
    <text x="400" y="35" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Where is the data?</text>
    <line x1="400" y1="50" x2="400" y2="66" stroke-width="1.5"/>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="180" y1="66" x2="620" y2="66"/>
      <line x1="180" y1="66" x2="180" y2="84"/>
      <line x1="620" y1="66" x2="620" y2="84"/>
      <polygon points="175,79 180,89 185,79" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="615,79 620,89 625,79" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="250" y="62" text-anchor="middle" font-size="9.5" font-style="italic" fill="currentColor">already in PostGIS</text>
    <text x="560" y="62" text-anchor="middle" font-size="9.5" font-style="italic" fill="currentColor">in-process frames</text>
    <rect x="64" y="90" width="232" height="50" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="180" y="112" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Server-side check</text>
    <text x="180" y="129" text-anchor="middle" font-size="9.5" fill="currentColor">PostGIS · GiST · ST_ predicates</text>
    <rect x="504" y="90" width="232" height="50" rx="8" stroke-width="1.5"/>
    <text x="620" y="112" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">In-process check</text>
    <text x="620" y="129" text-anchor="middle" font-size="9.5" fill="currentColor">split by rule type</text>
    <line x1="620" y1="140" x2="620" y2="156" stroke-width="1.5"/>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="520" y1="156" x2="720" y2="156"/>
      <line x1="520" y1="156" x2="520" y2="170"/>
      <line x1="720" y1="156" x2="720" y2="170"/>
      <polygon points="515,165 520,175 525,165" fill="var(--brand, currentColor)" stroke="none"/>
      <polygon points="715,165 720,175 725,165" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <rect x="420" y="176" width="200" height="40" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="520" y="200" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">Great Expectations</text>
    <rect x="632" y="176" width="160" height="40" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="712" y="200" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">pytest + Shapely</text>
    <text x="470" y="171" text-anchor="middle" font-size="9" font-style="italic" fill="currentColor">contract</text>
    <text x="762" y="171" text-anchor="middle" font-size="9" font-style="italic" fill="currentColor">predicate</text>
  </g>
</svg>

## Fixtures and Determinism in the Pipeline

A gate is reproducible only if its inputs are. Spatial fixtures must be content-addressed — hash the serialized geometry, CRS and attribute table — so a regression test provably runs against identical state across CI runs, and so a change to a fixture is a reviewable event rather than a silent shift. The generated collections that feed the nightly tier come from the [test data generation and mocking strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) work; the edge-case set that the fast lane consumes should include at least one fixture per known failure class — anti-meridian crossings, polar features, degenerate and empty geometries, mixed Z/M coordinates. Keeping fixtures small for the pre-merge tier and large for the scheduled tier is what lets the two lanes share assertions while meeting different time budgets, and the [async execution for large datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) patterns make the large-fixture tier tractable.

## Observability: Drift as a Service-Level Objective

A passing suite is not the same as a trustworthy one. The gate should export its outcomes as metrics — counters for pass/fail by stage, histograms of measured drift against the tolerance budget — so that spatial accuracy becomes a service-level objective rather than a binary build status. Pair the metrics with a structured log schema so any failure is reproducible from a single log line.

| Field | Example | Purpose |
|-------|---------|---------|
| `gate` | `pre-merge` | Which gate tier emitted the event |
| `check` | `topology.no_overlaps` | The specific assertion that ran |
| `geometry_hash` | `sha256:9f2a…` | Content address of the input fixture |
| `tolerance` / `measured` | `0.01 m` / `0.004 m` | Budget enforced and value observed |
| `gdal` / `geos` / `proj` | `3.8.4` / `3.12.1` / `9.4.0` | Pinned engine versions |
| `duration_ms` | `840` | Runtime, to keep the fast lane honest |

The engine-version fields are not optional: when a nightly gate regresses, they answer the first question — did the stack change — without a re-run.

## Security and Governance at the Gate

The gate is also a trust boundary. A pull request can carry a hostile fixture — a crafted WKT/WKB payload designed to exploit the parser or, when concatenated into SQL, to inject — so the runner must treat fixture geometry as untrusted input. The defensive parsing patterns live under [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/), and the gate must never echo raw coordinates into its logs, since a single point can re-identify an individual. Governance also decides which gates a change must pass: a documentation change need not run the full nightly spatial audit, while a change to a transform pipeline must. Matching gate depth to what actually changed keeps CI from becoming the bottleneck teams route around, following the same classification logic as [scoping rules for map data validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/).

## Conclusion

CI/CD spatial quality gates are what make spatial validation continuous: deterministic checks, split by cost across pre-merge and scheduled tiers, executed inside a version-pinned runtime, and instrumented so drift is measured rather than merely detected. Wired this way, a spatial regression is caught at the gate that owns it, traced to an engine or fixture change from a single log line, and prevented from ever reaching the map a user sees.

## Related

- [GitHub Actions Spatial Testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/) — required status checks that fail the merge on a failing spatial assertion.
- [GitLab CI Spatial Gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/gitlab-ci-spatial-gates/) — ordered pipeline stages for validate, test and gate.
- [Containerized GIS Test Runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) — pinning GDAL, GEOS and PROJ so gates are reproducible.
- [Choosing Spatial Testing Tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/) — head-to-head decisions between libraries that enforce the same rule.
- [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/) — the predicates and tolerance policy these gates enforce.
- [Async Execution for Large Datasets](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/) — making the nightly, large-fixture tier tractable.
