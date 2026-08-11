---
title: "Gating Pull Requests with pytest-geo in GitHub Actions"
description: "Make a spatial pytest suite a required GitHub Actions status check that blocks a pull request merge — conditional workflow triggers, an aggregating job, exit-code propagation and annotated failures on the diff."
slug: gating-pull-requests-with-pytest-geo-in-github-actions
type: article
breadcrumb: "Gating PRs with pytest-geo"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Gating Pull Requests with pytest-geo in GitHub Actions

A spatial test suite only prevents regressions if a failing assertion physically stops the merge. This guide sits beneath [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/) and shows exactly how to turn a `pytest` run of your spatial checks into a *required status check* on GitHub, so a pull request that breaks topology, CRS or schema validation cannot be merged until it is fixed. The parts that trip teams up are not the assertions themselves — those come from [spatial assertion types](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/spatial-assertion-types-explained/) — but the wiring: making the check appear on the pull request, ensuring a failing test produces a non-zero exit that the platform sees, and configuring branch protection to require the right job.

## Why a green suite still lets regressions through

Three configuration gaps let a spatial regression merge even when tests exist. First, the workflow never runs on the pull request because it is triggered only on `push` to a branch, so GitHub has no check to require. Second, a test failure does not propagate: a `continue-on-error` step, a piped command that swallows the exit code, or a shell that returns the last command's status masks the failure. Third — the most common — the suite runs and reports, but branch protection was never told to require it, so the red check is advisory. Closing all three is what makes the gate real.

### The four ways a "passing" gate lets a regression through

A green check is not the same as an enforced gate, and the gap between them has exactly four common causes. Each is invisible from the pull request, which is why they persist for months.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 280" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four reasons a green status check fails to gate anything. First, the job is not listed as a required check, so a merge proceeds regardless of its result. Second, the test command's exit code is swallowed by a shell pipeline or a continue-on-error setting, so a failing suite reports success. Third, path filters exclude the changed files, so the job is skipped and skipped counts as green. Fourth, the suite silently collects zero tests because a marker was renamed, and a run with no tests exits successfully. Each is annotated with the check that detects it.">
  <rect class="svg-bg" x="0" y="0" width="800" height="280" fill="var(--bg)"/>
  <title>Four ways a green check gates nothing</title>
  <desc>Four failure modes with detections. First, the workflow is not configured as a required status check, so a merge is allowed whatever it reports; detected by reading branch protection rather than by trusting the workflow. Second, the exit code is lost — swallowed by a shell pipeline or by a continue-on-error setting — so a failing suite reports success; detected by deliberately breaking a test and confirming the check goes red. Third, path filters skip the job for the changed files, and a skipped job is reported as green; detected by checking whether the job ran at all rather than whether it passed. Fourth, the suite collects zero tests because a marker expression no longer matches anything, and pytest exits successfully; detected by asserting a minimum collected count.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">FAILURE MODE</text>
    <text x="300" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHY IT LOOKS GREEN</text>
    <text x="560" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">HOW TO DETECT IT</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="264" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="56" font-size="11" font-weight="bold" fill="currentColor">Not a required check</text>
    <text x="24" y="72" font-size="9" fill="currentColor">branch protection never mentions it</text>
    <text x="300" y="62" font-size="10" fill="currentColor">merge proceeds regardless</text>
    <text x="560" y="62" font-size="10" fill="currentColor">read the protection rule, not the YAML</text>
    <rect x="8" y="94" width="264" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="114" font-size="11" font-weight="bold" fill="currentColor">Exit code swallowed</text>
    <text x="24" y="130" font-size="9" fill="currentColor">a pipe, or continue-on-error</text>
    <text x="300" y="120" font-size="10" fill="currentColor">failing suite reports success</text>
    <text x="560" y="120" font-size="10" fill="currentColor">break a test on purpose, expect red</text>
    <rect x="8" y="152" width="264" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="172" font-size="11" font-weight="bold" fill="currentColor">Path filter skipped it</text>
    <text x="24" y="188" font-size="9" fill="currentColor">changed files not matched</text>
    <text x="300" y="178" font-size="10" fill="currentColor">skipped reports as green</text>
    <text x="560" y="178" font-size="10" fill="currentColor">assert the job ran, not that it passed</text>
    <rect x="8" y="210" width="264" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="230" font-size="11" font-weight="bold" fill="currentColor">Zero tests collected</text>
    <text x="24" y="246" font-size="9" fill="currentColor">a marker was renamed</text>
    <text x="300" y="236" font-size="10" fill="currentColor">an empty run exits 0</text>
    <text x="560" y="236" font-size="10" fill="currentColor">assert a minimum collected count</text>
  </g>
</svg>

The fourth is the most insidious because it arrives through an ordinary refactor. Renaming a marker, moving a directory, or tightening a selection expression can silently reduce the collected set to nothing, and a run that collects nothing exits successfully. Asserting a floor on the collected count — a single line in configuration — converts that from an invisible loss of coverage into an immediate, obvious failure.

## Configuration reference

| Setting | Value that gates | Value that silently fails open |
|---------|------------------|-------------------------------|
| Trigger | `on: pull_request` | `on: push` to a feature branch only |
| Step exit | `run: pytest` (bare) | `run: pytest || true` or piped without `pipefail` |
| Aggregation | Required check points at one summary job | Required check points at a matrix cell that may be dropped |
| Branch protection | "Require status checks to pass" enabled | Check exists but not marked required |
| Annotations | `pytest` + a reporter that emits `::error::` | Plain output, no inline diff annotations |

## Step-by-step implementation

The workflow below targets **pytest 7+**, **Shapely 2.x** and **GeoPandas 0.14+**, and produces a single required check named `spatial-gate`.

### Step 1 — Trigger on the pull request

```yaml
# .github/workflows/spatial-gate.yml
name: spatial-gate
on:
  pull_request:
    branches: [main]        # runs on every PR targeting main
```

### Step 2 — Run the suite so failures propagate

Run `pytest` as a bare step. Do not append `|| true`, and if you pipe output, set `shell: bash` with `pipefail` so the pytest exit code — not `tee`'s — decides the step.

```yaml
jobs:
  spatial-gate:
    runs-on: ubuntu-24.04
    container: { image: "ghcr.io/acme/gis-test:gdal3.9.2-proj9.4.1" }
    steps:
      - uses: actions/checkout@v4
      - run: pip install -e '.[test]'
      - name: Run spatial assertions
        run: pytest -q -m "not slow" --junitxml=report.xml
```

### Step 3 — Emit inline annotations on the diff

A small `conftest.py` hook turns each failure into a GitHub `::error::` annotation so the reviewer sees it on the changed line, not only in the log.

```python
# conftest.py — annotate failures inline on the PR
import os

def pytest_runtest_logreport(report):
    if report.failed and os.environ.get("GITHUB_ACTIONS"):
        loc = report.location  # (path, lineno, domain)
        print(f"::error file={loc[0]},line={(loc[1] or 0) + 1}::{report.nodeid} failed")
```

### Step 4 — Make branch protection require the job

In the repository settings, under branch protection for `main`, enable "Require status checks to pass before merging" and select `spatial-gate`. Point it at this summary job, never at an individual matrix cell — if you later drop that engine from a matrix, a cell-level required check silently disappears and the gate opens.

## Testing the gate itself

Every other check in the repository is verified by the gate; the gate is verified by nobody unless someone arranges it. Two lightweight practices close that hole, and both take minutes.

The first is a **negative-control test**: a test in the suite that is designed to fail, disabled by default, and enabled by an environment variable. A scheduled job runs the workflow with it enabled and asserts that the check goes red. If it does not, something between the assertion and the merge button is broken, and you have learned it on a quiet Tuesday rather than after a regression ships.

The second is an **audit of the protection rule** rather than of the workflow. What blocks a merge is the branch protection configuration, not the YAML, and the two drift apart whenever a job is renamed. A short scheduled script that compares the required check names against the jobs the workflow actually produces catches the rename the day it happens.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two scheduled controls that verify the gate works. The first runs the workflow with a deliberately failing negative-control test enabled and asserts that the required check turns red, proving the path from assertion to merge button is intact. The second compares the job names the workflow produces against the check names branch protection requires, catching a rename that would silently leave the merge unguarded. Both run on a schedule, away from the merge path, so their failures are information rather than disruption.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Two scheduled controls that keep the gate honest</title>
  <desc>Two independent scheduled jobs. The first enables a negative-control test that is designed to fail, runs the gate workflow, and asserts that the required status check reports failure; if it reports success, some link between the assertion and the merge button is broken. The second reads the job names the workflow produces and compares them against the names branch protection lists as required, reporting any mismatch, which is how a renamed job that silently stopped gating is caught. Both are marked as running on a schedule rather than on the merge path, so their own failures inform rather than disrupt.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="34" width="150" height="52" rx="9" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="83" y="56" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">scheduled</text>
    <text x="83" y="72" text-anchor="middle" font-size="9" fill="currentColor">control 1</text>
    <rect x="196" y="34" width="230" height="52" rx="8" stroke-width="1.4"/>
    <text x="212" y="56" font-size="10.5" font-weight="bold" fill="currentColor">enable the failing test</text>
    <text x="212" y="72" font-size="9" fill="currentColor">off by default, on by env var</text>
    <rect x="464" y="34" width="328" height="52" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="480" y="56" font-size="10.5" font-weight="bold" fill="currentColor">assert the required check goes red</text>
    <text x="480" y="72" font-size="9" fill="currentColor">green here means the path to the merge button is broken</text>
    <rect x="8" y="140" width="150" height="52" rx="9" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="83" y="162" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">scheduled</text>
    <text x="83" y="178" text-anchor="middle" font-size="9" fill="currentColor">control 2</text>
    <rect x="196" y="140" width="230" height="52" rx="8" stroke-width="1.4"/>
    <text x="212" y="162" font-size="10.5" font-weight="bold" fill="currentColor">list the workflow&#8217;s job names</text>
    <text x="212" y="178" font-size="9" fill="currentColor">what the run actually produces</text>
    <rect x="464" y="140" width="328" height="52" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="480" y="162" font-size="10.5" font-weight="bold" fill="currentColor">compare against the required check names</text>
    <text x="480" y="178" font-size="9" fill="currentColor">a rename that stopped gating shows up the same day</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="158" y1="60" x2="190" y2="60"/><polygon points="185,55 195,60 185,65" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="426" y1="60" x2="458" y2="60"/><polygon points="453,55 463,60 453,65" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="158" y1="166" x2="190" y2="166"/><polygon points="185,161 195,166 185,171" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="426" y1="166" x2="458" y2="166"/><polygon points="453,161 463,166 453,171" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="222" x2="792" y2="222" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="242" font-size="10.5" fill="currentColor">Both run on a schedule, off the merge path, so their own failures are information rather than disruption.</text>
    <text x="8" y="260" font-size="10.5" font-weight="bold" fill="currentColor">Every other check is verified by the gate. Only these verify the gate.</text>
  </g>
</svg>

There is a third practice worth adopting when the stakes justify it: require the gate on the *default branch* as well, so a direct push cannot bypass what a pull request could not. Teams frequently protect the merge path carefully and leave the administrative override entirely unmonitored, which means the one route most likely to be used under pressure is also the least observed.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 240" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three routes a change can take into the default branch and whether each is gated. A pull request passes through the required status check and is gated. An administrative override bypasses the check and is not gated unless an override is separately logged and reviewed. A direct push by a user with elevated permissions bypasses the check entirely unless the protection rule includes administrators. The note observes that the two ungated routes are the ones used under time pressure, which is exactly when a gate is most valuable.">
  <rect class="svg-bg" x="0" y="0" width="800" height="240" fill="var(--bg)"/>
  <title>Three routes into the default branch</title>
  <desc>Three paths converge on the default branch. The first is a pull request, which passes through the required status check and is therefore gated. The second is an administrative override of a failing check, which bypasses the gate and is only visible if overrides are separately logged and reviewed. The third is a direct push by a user with elevated permissions, which bypasses the check entirely unless the branch protection rule explicitly includes administrators. A closing note observes that both ungated routes are the ones taken under time pressure, which is precisely when the gate would have been most valuable.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="220" height="44" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="24" y="53" font-size="11" font-weight="bold" fill="currentColor">pull request</text>
    <rect x="8" y="88" width="220" height="44" rx="8" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="115" font-size="11" font-weight="bold" fill="currentColor">admin override</text>
    <rect x="8" y="150" width="220" height="44" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="177" font-size="11" font-weight="bold" fill="currentColor">direct push</text>
    <rect x="300" y="26" width="230" height="44" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="316" y="53" font-size="10.5" font-weight="bold" fill="currentColor">required check &#8212; gated</text>
    <rect x="300" y="88" width="230" height="44" rx="8" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="316" y="108" font-size="10" fill="currentColor">bypasses the check</text>
    <text x="316" y="124" font-size="9" fill="currentColor">visible only if overrides are logged</text>
    <rect x="300" y="150" width="230" height="44" rx="8" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="316" y="170" font-size="10" fill="currentColor">bypasses the check</text>
    <text x="316" y="186" font-size="9" fill="currentColor">unless protection includes admins</text>
    <rect x="600" y="88" width="192" height="44" rx="8" stroke-width="1.6"/>
    <text x="696" y="115" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">default branch</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="228" y1="48" x2="294" y2="48"/><polygon points="289,43 299,48 289,53" fill="currentColor" stroke="none"/>
      <line x1="228" y1="110" x2="294" y2="110"/><polygon points="289,105 299,110 289,115" fill="currentColor" stroke="none"/>
      <line x1="228" y1="172" x2="294" y2="172"/><polygon points="289,167 299,172 289,177" fill="currentColor" stroke="none"/>
      <path d="M530 48 C 570 48, 566 104, 594 104" fill="none"/><polygon points="589,99 599,104 589,109" fill="currentColor" stroke="none"/>
      <line x1="530" y1="110" x2="594" y2="110"/><polygon points="589,105 599,110 589,115" fill="currentColor" stroke="none"/>
      <path d="M530 172 C 570 172, 566 118, 594 118" fill="none"/><polygon points="589,113 599,118 589,123" fill="currentColor" stroke="none"/>
    </g>
    <text x="8" y="226" font-size="10.5" fill="currentColor">Both ungated routes are the ones taken under time pressure &#8212; which is exactly when the gate would have been most valuable.</text>
  </g>
</svg>

## Verification pattern

Prove the gate blocks by opening a throwaway pull request that introduces an invalid geometry and confirming the check goes red and the merge button is disabled. A local dry run of the exact command the workflow uses catches most issues before you push:

```bash
pytest -q -m "not slow" --junitxml=report.xml; echo "exit=$?"
```

An `exit=1` here is what GitHub converts into a failing required check. If the suite exits `0` on known-bad data, the propagation is broken — fix Step 2 before trusting the gate.

## Failure modes and edge cases

1. **Fork pull requests lack secrets.** A `pull_request` from a fork runs without repository secrets; if your suite needs a database DSN, use `pull_request_target` cautiously or provide a service container, or the gate errors on forks rather than gating.
2. **Skipped tests read as passing.** If fixtures are missing on the runner, `pytest` may skip the spatial tests and exit `0`; assert collection with `--strict-markers` and a minimum test count so an empty run cannot pass.
3. **Path filters hide the check.** Adding `paths:` to the trigger so the workflow skips non-spatial changes means the required check never reports on those PRs — GitHub then blocks the merge waiting for a check that will never run. Use a passing "no-op" job for filtered paths.
4. **Matrix cell as the required check.** Requiring `spatial-gate (gdal3.8)` instead of the summary job couples the gate to one engine version.
5. **`continue-on-error` upstream.** A lenient earlier step that installs the stack with `continue-on-error: true` can let the suite run against a broken environment and pass trivially.

### What a good failure comment contains

When the gate fails, the comment or annotation it leaves is the only thing most reviewers will read. Four elements make it actionable: the rule that failed, the feature identifier or file where it failed, the measured value against the threshold, and a one-line reproduction command. Anything beyond that is noise; anything less sends the reader to the raw log.

The reproduction command is the element most often omitted and the one that saves the most time. A line the engineer can paste to run exactly the failing check locally, against the same fixture, converts a CI failure into a local debugging session in seconds rather than after a round of guessing at markers and paths.

## Conclusion

A pull request gate is three correct choices — trigger on `pull_request`, let the pytest exit code propagate, and mark the summary job required in branch protection — plus inline annotations so failures land on the diff. With those in place, a spatial regression cannot reach `main`. For the broader workflow shape this fits into, return to [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/).

Where a matrix feeds the gate, point the required check at an aggregating job rather than at individual cells, so a dropped or renamed cell cannot silently remove itself from the requirement.

A gate that has never been observed to fail has not been shown to work.

The wiring described here is unglamorous and it is where the value sits. Assertions are the easy part of a spatial gate; making a failing assertion reliably stop a merge, with a message someone can act on, is what turns a suite into a control.

## Related

- [Caching GDAL/PROJ Wheels in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/caching-gdal-proj-wheels-in-github-actions/)
- [Configuring GitLab CI Spatial Validation Stages](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/gitlab-ci-spatial-gates/configuring-gitlab-ci-spatial-validation-stages/)
- Parent: [GitHub Actions Spatial Testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/)
