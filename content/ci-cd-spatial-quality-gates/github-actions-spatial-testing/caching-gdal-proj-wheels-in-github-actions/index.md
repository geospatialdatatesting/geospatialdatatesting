---
title: "Caching GDAL/PROJ Wheels in GitHub Actions"
description: "Keep the spatial pre-merge gate fast by caching GDAL and PROJ wheels in GitHub Actions — a lockfile-keyed pip cache, wheelhouse prebuilds, restore-key fallbacks and cache-poisoning safeguards for reproducible installs."
slug: caching-gdal-proj-wheels-in-github-actions
type: article
breadcrumb: "Caching GDAL/PROJ Wheels"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Caching GDAL/PROJ Wheels in GitHub Actions

The fast pre-merge tier of a spatial gate only stays fast if installing the geometry stack is fast, and GDAL, PROJ and their bindings are among the heaviest wheels in the Python ecosystem. This guide sits beneath [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/) and shows how to cache those wheels so a sub-minute gate is not dominated by a cold install, while keeping the cache deterministic enough that it never masks a dependency change. The tension is real: a cache that is too sticky serves stale binaries and undermines the version pinning the [containerized GIS test runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) work depends on, while no cache at all can add 30–60 seconds to every push.

## Why the install dominates a fast gate

An uncached `pip install geopandas` on a runner resolves and downloads Shapely, pyproj, fiona and pyogrio — each carrying bundled or linked GEOS, PROJ and GDAL binaries — then compiles nothing but still writes tens of megabytes. On a warm public runner the download and unpack routinely take longer than the spatial assertions themselves. Because the pre-merge tier's whole value is feedback in under a minute, the install is the single biggest lever, and caching the resolved wheels turns a repeated 40-second cost into a few seconds of restore.

### What the key must contain, and what it must not

A cache is only as safe as its key, and a spatial dependency cache has more inputs than most. Every property that could change the installed bytes has to appear in the key, or a restore will serve an environment that does not match the lockfile — which is worse than no cache, because it looks like a working pin.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Which inputs belong in a dependency cache key and which do not. Four inputs must be present: a hash of the lockfile, the runner operating system and architecture, the Python version including its ABI tag, and a manual cache-bust counter. Three must be absent: the branch name, a date stamp and the commit SHA, because each either causes needless misses or lets a stale entry persist. A note explains that a key missing the architecture is what lets an ARM runner restore an x86 wheel set.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Cache key inputs: required and forbidden</title>
  <desc>Two lists. The required inputs are a hash of the lockfile, so any dependency change invalidates the entry; the runner operating system and CPU architecture, so a wheel built for one platform is never restored on another; the Python version with its ABI tag, since compiled wheels are ABI-specific; and a manual bust counter that lets a human invalidate everything without editing the lockfile. The forbidden inputs are the branch name, which causes every branch to miss and refill the cache; a date stamp, which expires entries that were still valid; and the commit SHA, which guarantees a miss on every single run. A closing note identifies a missing architecture component as the reason an ARM runner can restore an x86 wheel set and fail at import.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Must be in the key</text>
    <g stroke-width="1.5" stroke="var(--brand, currentColor)">
      <rect x="8" y="32" width="370" height="40" rx="7"/>
      <rect x="8" y="80" width="370" height="40" rx="7"/>
      <rect x="8" y="128" width="370" height="40" rx="7"/>
      <rect x="8" y="176" width="370" height="40" rx="7"/>
    </g>
    <g font-size="10.5" font-weight="bold" fill="currentColor"><text x="24" y="50">hash of the lockfile</text><text x="24" y="98">runner OS + architecture</text><text x="24" y="146">Python version + ABI tag</text><text x="24" y="194">manual bust counter</text></g>
    <g font-size="9" fill="currentColor"><text x="24" y="65">any dependency change invalidates</text><text x="24" y="113">a wheel is platform-specific</text><text x="24" y="161">compiled wheels are ABI-specific</text><text x="24" y="209">lets a human invalidate everything</text></g>
    <text x="412" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Must not be in the key</text>
    <g stroke-width="1.4" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)">
      <rect x="412" y="32" width="380" height="40" rx="7"/>
      <rect x="412" y="80" width="380" height="40" rx="7"/>
      <rect x="412" y="128" width="380" height="40" rx="7"/>
    </g>
    <g font-size="10.5" font-weight="bold" fill="currentColor"><text x="428" y="50">branch name</text><text x="428" y="98">a date stamp</text><text x="428" y="146">the commit SHA</text></g>
    <g font-size="9" fill="currentColor"><text x="428" y="65">every branch misses and refills</text><text x="428" y="113">expires entries that were still valid</text><text x="428" y="161">guarantees a miss on every run</text></g>
    <line x1="8" y1="238" x2="792" y2="238" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="256" font-size="10.5" fill="currentColor">A key missing the architecture is how an ARM runner restores an x86 wheel set and fails at import &#8212; with a message about a missing symbol, not about a cache.</text>
  </g>
</svg>

The manual bust counter is worth including even though it is never needed in theory. In practice a cache occasionally holds something wrong — a partially-written entry, a wheel built from a source that has since been yanked — and without a way to invalidate everything, the only remedies are editing the lockfile pointlessly or waiting for expiry. One number in the key turns that into a one-line change.

## Cache key reference

| Key ingredient | Why it belongs in the key | Effect if omitted |
|----------------|---------------------------|-------------------|
| Lockfile hash (`requirements.lock`) | Cache must invalidate when a dependency changes | Stale wheels served after an upgrade |
| Python version | Wheels are ABI-specific per minor version | Wrong-ABI wheel restored, import errors |
| Runner OS | manylinux vs macOS wheels differ | Platform-mismatched cache hit |
| Cache "generation" salt | Manual bust for a poisoned cache | No way to force a clean rebuild |

## Step-by-step implementation

The pattern below targets **actions/cache@v4** and a hash-pinned lockfile, producing a cache that hits when dependencies are unchanged and rebuilds cleanly when they change.

### Step 1 — Produce a hash-pinned lockfile

Resolve dependencies once and commit a lockfile with hashes, so every install is byte-identical and the cache key has something stable to hash.

```bash
pip install pip-tools
pip-compile --generate-hashes -o requirements.lock pyproject.toml
```

### Step 2 — Key the cache on the lockfile

{% raw %}
```yaml
      - name: Cache spatial wheels
        uses: actions/cache@v4
        with:
          path: ~/.cache/pip
          key: pip-${{ runner.os }}-py3.12-${{ hashFiles('requirements.lock') }}-g1
          restore-keys: |
            pip-${{ runner.os }}-py3.12-
```
{% endraw %}

The trailing `-g1` is a manual generation salt: bump it to `-g2` to force a clean rebuild if a cache is ever poisoned. The `restore-keys` fallback lets an unchanged-OS run reuse most of a previous cache even when the lockfile changed, so an upgrade downloads only the deltas.

### Step 3 — Install with hashes, from cache

```yaml
      - name: Install spatial stack
        run: pip install --require-hashes -r requirements.lock
```

`--require-hashes` ties the install to the exact artifacts the lockfile pins, so a cache hit cannot smuggle in a different wheel than the one you resolved.

### Step 4 — Prebuild a wheelhouse for private or source builds

If you build GDAL/PROJ bindings from source (for an exact version not on PyPI), build them once into a wheelhouse artifact and cache that directory, so downstream jobs install from local wheels instead of recompiling.

{% raw %}
```yaml
      - name: Restore wheelhouse
        uses: actions/cache@v4
        with:
          path: wheelhouse
          key: wheelhouse-${{ runner.os }}-gdal3.9.2-proj9.4.1
      - run: pip install --no-index --find-links=wheelhouse geopandas
```
{% endraw %}

## Caching the wheel, not the environment

There are two things a job can restore, and confusing them produces most cache-related surprises. Restoring the **downloaded artefacts** — the wheel files themselves — leaves the installation step to run normally, so the environment is always built the same way and only the network is skipped. Restoring the **installed environment** skips the installation too, which is faster and considerably more fragile: an installed tree carries absolute paths, compiled extensions bound to a specific interpreter, and anything a post-install step wrote.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two things a job can restore from cache and what each skips. Restoring the wheel download cache skips only the network fetch, leaving the install step to run normally, so the resulting environment is always constructed the same way. Restoring the installed site-packages tree skips the install as well, which is faster but carries absolute paths and interpreter-bound compiled extensions, so a change in runner image or Python patch version can produce an environment that imports but misbehaves. The recommendation is to cache downloads by default and installed environments only with a key that includes the interpreter build.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Cache the downloads, or cache the installed tree</title>
  <desc>Two restore strategies compared across a three-step pipeline of fetch, install and run. In the first, the wheel download cache is restored so the fetch step is skipped while the install step still executes, producing an environment built identically every time. In the second, the installed site-packages tree is restored so both fetch and install are skipped, which is faster but carries absolute paths and compiled extensions bound to a particular interpreter build, meaning a runner image change or a Python patch bump can yield an environment that imports successfully and behaves differently. A recommendation marks the first as the default and the second as acceptable only when the cache key includes the exact interpreter build.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Cache the downloads &#8212; default</text>
    <rect x="8" y="32" width="180" height="46" rx="7" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--brand, currentColor)"/>
    <text x="98" y="52" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">fetch</text>
    <text x="98" y="68" text-anchor="middle" font-size="9" fill="currentColor">skipped &#8212; restored</text>
    <rect x="206" y="32" width="180" height="46" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="296" y="52" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">install</text>
    <text x="296" y="68" text-anchor="middle" font-size="9" fill="currentColor">runs every time</text>
    <rect x="404" y="32" width="180" height="46" rx="7" stroke-width="1.4"/>
    <text x="494" y="52" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">run</text>
    <rect x="602" y="32" width="190" height="46" rx="7" stroke-width="1.4"/>
    <text x="618" y="52" font-size="9.5" fill="currentColor">environment built the same</text>
    <text x="618" y="68" font-size="9.5" fill="currentColor">way on every run</text>
    <text x="8" y="122" font-size="11.5" font-weight="bold" fill="currentColor">Cache the installed tree &#8212; faster, riskier</text>
    <rect x="8" y="134" width="180" height="46" rx="7" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="98" y="154" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">fetch</text>
    <text x="98" y="170" text-anchor="middle" font-size="9" fill="currentColor">skipped</text>
    <rect x="206" y="134" width="180" height="46" rx="7" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="296" y="154" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">install</text>
    <text x="296" y="170" text-anchor="middle" font-size="9" fill="currentColor">skipped too</text>
    <rect x="404" y="134" width="180" height="46" rx="7" stroke-width="1.4"/>
    <text x="494" y="160" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">run</text>
    <rect x="602" y="134" width="190" height="46" rx="7" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="618" y="154" font-size="9.5" fill="currentColor">absolute paths &#183; ABI-bound</text>
    <text x="618" y="170" font-size="9.5" fill="currentColor">extensions travel with it</text>
    <g stroke="currentColor" stroke-width="1.3">
      <line x1="188" y1="55" x2="200" y2="55"/><polygon points="195,50 205,55 195,60" fill="currentColor" stroke="none"/>
      <line x1="386" y1="55" x2="398" y2="55"/><polygon points="393,50 403,55 393,60" fill="currentColor" stroke="none"/>
      <line x1="584" y1="55" x2="596" y2="55"/><polygon points="591,50 601,55 591,60" fill="currentColor" stroke="none"/>
      <line x1="188" y1="157" x2="200" y2="157"/><polygon points="195,152 205,157 195,162" fill="currentColor" stroke="none"/>
      <line x1="386" y1="157" x2="398" y2="157"/><polygon points="393,152 403,157 393,162" fill="currentColor" stroke="none"/>
      <line x1="584" y1="157" x2="596" y2="157"/><polygon points="591,152 601,157 591,162" fill="currentColor" stroke="none"/>
    </g>
    <line x1="8" y1="206" x2="792" y2="206" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="226" font-size="10.5" fill="currentColor">Cache downloads by default. Cache an installed tree only when the key includes the exact interpreter build &#8212; and expect to bust it more often.</text>
    <text x="8" y="248" font-size="10.5" font-weight="bold" fill="currentColor">The failure mode of the second is an environment that imports cleanly and behaves differently, which is the hardest kind to notice.</text>
  </g>
</svg>

There is a third option worth knowing for the awkward cases: build a **wheelhouse** once, as its own scheduled job, and publish it as an artefact or to an internal index. This suits private packages and anything that has to be compiled from source, because it moves the expensive build out of the gate entirely and turns every subsequent install into a fast, offline operation against known bytes. It costs a job and a little plumbing, and it is the only arrangement that makes a source-built spatial dependency compatible with a five-minute gate.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A prebuilt wheelhouse serving many gate runs. A scheduled build job compiles the source dependency once and publishes the resulting wheels to an internal index or artefact store. Each subsequent gate run installs from that wheelhouse offline, with no compiler and no network fetch from a public index. The comparison notes that without the wheelhouse every gate run pays the compile, which cannot fit inside a five-minute budget.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Build once on a schedule, install everywhere from the wheelhouse</title>
  <desc>A scheduled job compiles the source-built spatial dependency once and publishes the resulting wheels into an internal index or artefact store. Three subsequent gate runs are shown, each installing from that wheelhouse offline with no compiler present and no fetch from a public index. Beneath, the alternative is drawn: without a wheelhouse, every gate run performs the compile itself, which is annotated as incompatible with a five-minute pre-merge budget.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="200" height="60" rx="9" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="108" y="54" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">scheduled build job</text>
    <text x="108" y="72" text-anchor="middle" font-size="9.5" fill="currentColor">compiles once, weekly</text>
    <rect x="256" y="30" width="200" height="60" rx="9" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="356" y="54" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">wheelhouse</text>
    <text x="356" y="72" text-anchor="middle" font-size="9.5" fill="currentColor">internal index or artefact</text>
    <g stroke-width="1.4">
      <rect x="536" y="12" width="256" height="30" rx="6"/>
      <rect x="536" y="48" width="256" height="30" rx="6"/>
      <rect x="536" y="84" width="256" height="30" rx="6"/>
    </g>
    <g font-size="9.5" fill="currentColor">
      <text x="552" y="32">gate run &#8212; installs offline, no compiler</text>
      <text x="552" y="68">gate run &#8212; installs offline, no compiler</text>
      <text x="552" y="104">gate run &#8212; installs offline, no compiler</text>
    </g>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="208" y1="60" x2="250" y2="60"/><polygon points="245,55 255,60 245,65" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M456 52 C 496 52, 496 27, 530 27" fill="none"/><polygon points="525,22 535,27 525,32" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="456" y1="62" x2="530" y2="63"/><polygon points="525,58 535,63 525,68" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M456 72 C 496 72, 496 99, 530 99" fill="none"/><polygon points="525,94 535,99 525,104" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="146" x2="792" y2="146" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="170" font-size="11.5" font-weight="bold" fill="currentColor">Without a wheelhouse</text>
    <g stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)">
      <rect x="8" y="182" width="256" height="30" rx="6"/>
      <rect x="272" y="182" width="256" height="30" rx="6"/>
      <rect x="536" y="182" width="256" height="30" rx="6"/>
    </g>
    <g font-size="9.5" fill="currentColor">
      <text x="24" y="202">gate run &#8212; compiles from source</text>
      <text x="288" y="202">gate run &#8212; compiles from source</text>
      <text x="552" y="202">gate run &#8212; compiles from source</text>
    </g>
    <text x="8" y="238" font-size="10.5" fill="currentColor">Every run pays the compile, which does not fit inside a five-minute budget &#8212; so the gate gets moved to nightly and stops gating.</text>
  </g>
</svg>

## Verification pattern

Confirm the cache both hits and stays correct: check the Actions log for a `Cache restored` line, and assert the installed engine versions match what the lockfile intends, so a stale cache surfaces immediately rather than as a mysterious tolerance failure downstream.

```bash
python -c "import shapely, pyproj; print(shapely.geos_version, pyproj.proj_version_str)"
# Expect the exact GEOS/PROJ the lockfile pins, e.g. (3, 12, 1) 9.4.1
```

## Failure modes and edge cases

1. **Cache key without the lockfile hash.** Keying on the branch or a static string serves the same wheels forever; a dependency bump is silently ignored until the salt changes.
2. **Cross-OS restore-key bleed.** A `restore-keys` prefix that omits `runner.os` can restore Linux wheels onto a macOS job; keep the OS in both the key and the fallback.
3. **Python minor-version mismatch.** Upgrading the runner from 3.11 to 3.12 without the version in the key restores wheels built for the wrong ABI, producing import-time failures.
4. **Poisoned cache after a bad build.** A wheelhouse cached from a broken source build sticks until you bump the generation salt — always keep a manual bust mechanism.
5. **`pip` cache vs installed site-packages.** Caching `~/.cache/pip` avoids re-download but still re-installs; for the very fastest gate, prefer a container image that ships the stack pre-installed, per the [containerized runtimes](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/) approach.

### Measuring whether the cache is helping

A cache is easy to configure and easy to leave misconfigured, because a broken cache looks exactly like a working one apart from the duration. Record two numbers from every run: the restore result, hit or miss, and the elapsed time of the install step. A cache with a low hit rate is usually keyed on something that changes too often; one with a high hit rate and no time saving is restoring something the install step does not use.

Both failures are common and both are invisible without the measurement. The second is the more wasteful, since it costs the restore time on every run and returns nothing — and it typically comes from caching a directory the package manager stopped using after an upgrade.

A last operational note: restore keys are a fallback, not a guarantee. A partial-match restore serves an older entry whose contents may not satisfy the current lockfile, and the install step then quietly reconciles the difference. That is usually fine and occasionally not, so treat a restore-key hit as a signal worth recording rather than as an equivalent outcome to an exact hit.

## Conclusion

Caching GDAL/PROJ wheels keeps the pre-merge tier fast without sacrificing determinism: key the cache on a hash-pinned lockfile plus the OS and Python version, install with `--require-hashes`, keep a manual generation salt for poisoning, and verify the restored engine versions on every run. Done this way, the cache saves seconds on every push and never serves a wheel your lockfile did not intend. For the surrounding workflow, return to [GitHub Actions spatial testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/).

Measure the hit rate and the saved seconds before deciding the cache is finished; both are cheap to record and neither is visible otherwise.

The overall aim is narrow: keep the install off the critical path without letting it become a source of ambiguity about what was installed. A cache that is keyed correctly, measured, and bustable meets that; anything looser trades a few seconds for a class of failure that is very hard to attribute.

## Related

- [Gating Pull Requests with pytest-geo in GitHub Actions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/gating-pull-requests-with-pytest-geo-in-github-actions/)
- [Pinning GDAL/PROJ Versions in Docker Test Images](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/)
- Parent: [GitHub Actions Spatial Testing](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/github-actions-spatial-testing/)
