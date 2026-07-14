---
title: "GitLab CI Spatial Gates"
description: "Build spatial validation into a GitLab CI pipeline — ordered validate/test/gate stages, pinned GDAL/PROJ service images, merge-request gating with rules, cached spatial dependencies and JUnit-reported geometry failures."
slug: gitlab-ci-spatial-gates
type: guide
breadcrumb: "GitLab CI Spatial Gates"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# GitLab CI Spatial Gates

GitLab CI expresses a spatial quality gate as an ordered pipeline of stages, and that ordering is the whole point: a `.gitlab-ci.yml` lets you run cheap, fail-fast validation before expensive spatial computation ever starts, so a missing CRS or a malformed schema stops the pipeline in seconds rather than after a multi-minute topology audit. This pattern sits beneath [CI/CD spatial quality gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/) and shows how to structure the stages, pin the GDAL/PROJ runtime through an image, gate merge requests with `rules`, and report geometry failures as JUnit so they render inline in the merge request. Where the [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/) model leans on a matrix and required status checks, GitLab leans on stages and pipeline rules — the underlying discipline is identical, but the primitives differ enough to warrant their own treatment.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 180" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A GitLab CI pipeline with four ordered stages. Validate runs schema and CRS checks and fails fast. Test runs geometry and topology assertions. Gate aggregates the merge-request decision. Report publishes a JUnit artifact of geometry failures. Each stage flows into the next, and the gate stage controls whether the merge request can merge.">
  <title>Four-stage GitLab CI spatial pipeline: validate, test, gate, report</title>
  <desc>A left-to-right pipeline. The validate stage runs schema and CRS checks and fails fast. The test stage runs geometry and topology assertions. The gate stage aggregates the merge decision. The report stage publishes a JUnit artifact of failures. Arrows connect each stage to the next.</desc>
  <g font-family="sans-serif">
    <rect x="10" y="58" width="170" height="64" rx="8" stroke-width="1.5"/>
    <text x="95" y="84" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">validate</text>
    <text x="95" y="103" text-anchor="middle" font-size="9.5" fill="currentColor">schema · CRS · fail fast</text>
    <rect x="212" y="58" width="170" height="64" rx="8" stroke-width="1.5"/>
    <text x="297" y="84" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">test</text>
    <text x="297" y="103" text-anchor="middle" font-size="9.5" fill="currentColor">geometry · topology</text>
    <rect x="414" y="56" width="170" height="68" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="499" y="82" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">gate</text>
    <text x="499" y="101" text-anchor="middle" font-size="9.5" fill="currentColor">merge decision</text>
    <rect x="616" y="58" width="170" height="64" rx="8" stroke-width="1.5"/>
    <text x="701" y="84" text-anchor="middle" font-size="13" font-weight="bold" fill="currentColor">report</text>
    <text x="701" y="103" text-anchor="middle" font-size="9.5" fill="currentColor">JUnit artifact</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <line x1="180" y1="90" x2="210" y2="90"/><polygon points="205,85 215,90 205,95" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="382" y1="90" x2="412" y2="90"/><polygon points="407,85 417,90 407,95" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="584" y1="90" x2="614" y2="90"/><polygon points="609,85 619,90 609,95" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
  </g>
</svg>

The stages map onto the same cost tiers every spatial gate uses: `validate` is the fast, exact pre-merge tier; `test` is the moderate geometric tier; `gate` is where a merge-request rule turns the aggregate result into an enforced decision; `report` publishes the evidence. The sections below build each stage, and the full worked configuration lives in [configuring GitLab CI spatial validation stages](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/gitlab-ci-spatial-gates/configuring-gitlab-ci-spatial-validation-stages/).

## Stage and Rule Reference

| Stage | Purpose | Key GitLab primitive | Failure behaviour |
|-------|---------|----------------------|-------------------|
| validate | Schema, CRS declaration, geometry validity | `needs: []`, cheap image | Blocks all later stages |
| test | Geometry, topology, parity assertions | `rules:changes` for spatial paths | Blocks gate |
| gate | Merge-request decision | `rules: if $CI_MERGE_REQUEST_IID` | Fails the pipeline |
| report | JUnit + artifacts | `artifacts:reports:junit` | Non-blocking, always runs |

## Pinning the Runtime with an Image

Every GitLab job runs in a container, which makes runtime pinning natural: set `image:` to an exact GDAL/PROJ tag rather than a floating one. This is the reproducibility boundary — the same image that runs the `validate` stage runs the `test` stage, so a topology verdict is consistent across the pipeline and reproducible by an engineer who pulls the same tag. Building that image reproducibly is covered under [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/).

```yaml
# .gitlab-ci.yml
default:
  image: registry.example.com/gis-test:gdal3.9.2-proj9.4.1   # pinned, never :latest

stages: [validate, test, gate, report]

cache:
  key:
    files: [pyproject.toml]        # cache invalidates when deps change
  paths: [.cache/pip]
```

## The validate Stage: Fail Fast and Cheap

The `validate` stage exists to reject the unambiguous failures before any spatial maths runs. It declares `needs: []` so it starts immediately, and it runs only the fast [spatial assertion types](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) — schema presence, CRS declaration, geometry validity — that finish in seconds.

```yaml
validate:crs-and-schema:
  stage: validate
  needs: []
  script:
    - pytest -q -m "crs or schema" --maxfail=1
```

```python
# tests/test_crs.py — the kind of exact check the validate stage owns
import geopandas as gpd, pytest

@pytest.mark.crs
def test_declared_srid_matches_contract():
    gdf = gpd.read_file("data/parcels.gpkg")
    assert gdf.crs is not None, "layer has no declared CRS"
    assert gdf.crs.to_epsg() == 3857, f"unexpected SRID {gdf.crs.to_epsg()}"
```

## The test Stage: Run Only When Spatial Paths Change

Spatial assertions are worth running only when spatial code or data changed, so scope the `test` stage with `rules:changes`. A change confined to documentation should not spend runner minutes on a topology audit — the same gate-depth-by-change logic as [scoping rules for map data validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/).

```yaml
test:geometry:
  stage: test
  rules:
    - if: $CI_MERGE_REQUEST_IID
      changes: ["src/**/*.py", "data/**/*.gpkg", "tests/fixtures/**"]
  script:
    - pytest -q -m "geometry or topology" --junitxml=report.xml
  artifacts:
    when: always
    reports:
      junit: report.xml
```

## The gate Stage: Enforce on the Merge Request

The `gate` stage turns results into an enforced decision. Restrict it to merge-request pipelines with a `rules: if` guard, and configure the project's merge checks to require a successful pipeline so a red gate physically blocks the merge — GitLab's equivalent of a required status check.

```yaml
gate:spatial:
  stage: gate
  rules:
    - if: $CI_MERGE_REQUEST_IID
  script:
    - echo "All spatial validation stages passed — merge permitted."
```

## Reporting Geometry Failures as JUnit

The `report` stage publishes JUnit XML so failures render inline in the merge request's Tests tab, and it uploads any serialized failing geometry as an artifact. As with any spatial gate, never write raw coordinates into the job log — attach them as a downloadable artifact, in line with the [security boundaries](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) around location data.

```yaml
report:artifacts:
  stage: report
  when: always            # publish evidence even when earlier stages failed
  script: ["ls -la artifacts/ || true"]
  artifacts:
    when: always
    paths: [artifacts/failed_geometry.geojson]
    reports:
      junit: report.xml
```

## Common Failure Modes and Gotchas

1. **Floating `image:` tags.** `gis-test:latest` makes the pipeline non-deterministic — a rebuilt base can change GEOS and flip a previously green gate. Pin the exact GDAL/PROJ tag.
2. **Missing `needs: []` on validate.** Without it, the fast stage waits on the DAG and stops being fast feedback.
3. **Unscoped test stage.** A `test` job without `rules:changes` runs a full topology audit on documentation-only merge requests, wasting runner minutes.
4. **`gate` running on branch pipelines.** Without an `if: $CI_MERGE_REQUEST_IID` guard the gate runs where there is no merge request to gate, producing confusing red pipelines.
5. **Cache keyed on the branch.** Keying the pip cache on the branch instead of `pyproject.toml` re-installs the heavy GDAL/PROJ wheels on every unrelated change.
6. **JUnit not marked `when: always`.** If the report artifact only uploads on success, the one run you most need evidence from — the failing one — has none.

## Conclusion

A GitLab CI spatial gate is an ordered pipeline: a fast-failing `validate` stage, a change-scoped `test` stage, an enforced `gate` stage, and an always-on `report` stage — all inside a pinned GDAL/PROJ image. Structured this way, the pipeline gives seconds-fast feedback on the cheap failures, spends expensive spatial computation only when spatial code changed, and blocks the merge on a real regression with inline evidence. For the platform-neutral architecture behind these stages, return to [CI/CD spatial quality gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/).

## Related Pages

- [Configuring GitLab CI Spatial Validation Stages](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/gitlab-ci-spatial-gates/configuring-gitlab-ci-spatial-validation-stages/)
- [GitHub Actions Spatial Testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/)
- [Containerized GIS Test Runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/)
- [Choosing Spatial Testing Tools](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/choosing-spatial-testing-tools/)
- Parent: [CI/CD Spatial Quality Gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/)
