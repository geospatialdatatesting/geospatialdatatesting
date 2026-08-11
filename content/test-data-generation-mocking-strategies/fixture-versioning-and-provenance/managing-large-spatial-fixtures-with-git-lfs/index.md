---
title: "Managing Large Spatial Fixtures with Git LFS"
description: "Keep repository workflow when a spatial fixture outgrows git — tracking patterns that actually match, why a committed GeoPackage is worse than it looks, migrating existing history, and the CI fetch that must not pull everything."
slug: managing-large-spatial-fixtures-with-git-lfs
type: article
breadcrumb: "Large Fixtures with Git LFS"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---
# Managing Large Spatial Fixtures with Git LFS

A spatial fixture outgrows a repository sooner than a textual one, and the transition is unpleasant because git handles it silently until it does not. This guide sits beneath [fixture versioning and provenance](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/) and covers the practical mechanics of large-file storage for spatial data: which files genuinely belong there, why a committed GeoPackage costs more than its size suggests, how to migrate history without rewriting every developer's clone, and how to make CI fetch only what a job needs.

The decision to reach for large-file storage should come after the decision to generate rather than store. Everything here applies to the residue — the hand-crafted pathology, the incident regression, the production-shaped extract — that genuinely cannot be produced from a seed.

## Root cause: why a binary fixture is expensive in git

Git stores every version of every file forever, and it stores them by content. For a text file that is cheap: successive versions share most of their content and pack efficiently. For a spatial binary it is not, and three properties make it worse than the file size implies.

**Small edits produce entirely new objects.** Rewriting one attribute in a GeoPackage changes internal page layout, so the new version shares almost nothing with the old. Ten revisions of a 40 MB fixture is 400 MB in the repository, permanently, for every clone.

**Compression does not help.** Most spatial formats are already compressed internally, so git's packing achieves little. A 40 MB GeoPackage packs to roughly 40 MB.

**History cannot be pruned selectively.** Once the object is in history, removing it requires rewriting history — which invalidates every existing clone and every reference to a commit hash. The cost of a mistake here is not the disk space; it is the migration.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How repository size grows with revisions of a binary spatial fixture compared with a generator script. Each revision of a forty megabyte fixture adds nearly its full size to history because internal page layout changes and the format is already compressed, so ten revisions cost about four hundred megabytes that every clone pays forever. A generator script producing the same fixture is a few kilobytes per revision, so ten revisions cost almost nothing and the fixture is reconstructed on demand. The note records that history cannot be pruned without rewriting it, which invalidates existing clones.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Repository growth: committed binary versus generator</title>
  <desc>A chart of cumulative repository size against the number of fixture revisions. The committed binary line rises in steep steps, adding close to the full forty megabytes at each revision because a small edit changes the internal page layout and the format is already compressed so packing achieves little; after ten revisions it reaches roughly four hundred megabytes, all of which every clone pays for permanently. The generator line stays almost flat, since each revision is a few kilobytes of source and the fixture is reconstructed on demand from a seed. A note records that removing objects from history requires rewriting it, which invalidates every existing clone and every reference to a commit hash.</desc>
  <g font-family="sans-serif">
    <line x1="66" y1="26" x2="66" y2="180" stroke-width="1.4"/>
    <line x1="66" y1="180" x2="760" y2="180" stroke-width="1.4"/>
    <text x="8" y="36" font-size="10" fill="currentColor">repo size</text>
    <text x="670" y="202" font-size="10" fill="currentColor">fixture revisions</text>
    <path d="M86 176 L 150 160 L 150 146 L 214 146 L 214 128 L 278 128 L 278 110 L 342 110 L 342 92 L 406 92 L 406 74 L 470 74 L 470 56 L 534 56 L 534 40 L 700 40" stroke-width="2.2" stroke="var(--accent-purple, currentColor)" fill="none"/>
    <text x="470" y="32" font-size="10.5" font-weight="bold" fill="currentColor">committed binary &#8212; ~40 MB per revision</text>
    <path d="M86 176 L 700 172" stroke-width="2.2" stroke="var(--brand, currentColor)" fill="none"/>
    <text x="470" y="166" font-size="10.5" font-weight="bold" fill="currentColor">generator script &#8212; a few kB per revision</text>
    <g font-size="9.5" fill="currentColor">
      <text x="86" y="196" text-anchor="middle">1</text>
      <text x="278" y="196" text-anchor="middle">4</text>
      <text x="470" y="196" text-anchor="middle">7</text>
      <text x="662" y="196" text-anchor="middle">10</text>
    </g>
    <text x="708" y="44" font-size="9.5" fill="currentColor">~400 MB</text>
    <line x1="8" y1="222" x2="792" y2="222" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="242" font-size="10.5" fill="currentColor">Every clone pays the full history, forever. Removing an object requires rewriting history, which invalidates every existing clone and commit reference.</text>
    <text x="8" y="260" font-size="10.5" font-weight="bold" fill="currentColor">The cost of the mistake is not disk space &#8212; it is the migration.</text>
  </g>
</svg>

## Decision reference

| Fixture | Store as | Because |
|---------|----------|---------|
| Seeded generator output | Nothing — generate it | Identity is provable from inputs |
| Hand-crafted pathology, < 100 kB | Committed directly | Must be reviewable as an artefact |
| Incident regression, < 1 MB | Committed directly | Its value is that it is exactly this data |
| Production-shaped extract | Large-file storage | Too big to commit, too specific to generate |
| Multi-gigabyte reference layer | Content-addressed store | Shared across suites; dedupes |
| Anything derived from real data | Neither, without review | Carries the source's obligations |

## Step-by-step implementation

The commands target **git-lfs 3.x**.

### Step 1 — Track by directory, not by extension

Tracking `*.gpkg` globally captures every GeoPackage in the repository including the small reviewable ones, which is usually not what is wanted. Track the directory that holds large fixtures instead.

```bash
git lfs install
git lfs track "tests/fixtures/large/**"
git add .gitattributes
```

The attributes file must be committed before the fixtures, or the first fixture lands in ordinary git history and the migration problem starts immediately.

### Step 2 — Verify the pointer, not the file

A tracked file is replaced in git by a small pointer. Confirming that is what proves the tracking pattern matched.

```bash
git add tests/fixtures/large/parcels.gpkg
git cat-file -p :tests/fixtures/large/parcels.gpkg | head -3
# version https://git-lfs.github.com/spec/v1
# oid sha256:9f2a...
# size 41943040
```

If the output is binary rather than three lines of text, the pattern did not match and the file is going into ordinary history.

### Step 3 — Fetch selectively in CI

The default clone fetches every tracked object, which for a repository with many fixtures is most of the cost of the job. Fetch only what the job reads.

```yaml
- uses: actions/checkout@v4
  with:
    lfs: false                      # do not pull everything
- run: |
    git lfs pull --include="tests/fixtures/large/parcels.gpkg"
```

### Step 4 — Assert the fixture is real before using it

A missing large-file object materialises as a pointer file, and a spatial reader given a pointer produces a confusing parse error rather than a clear one.

```python
from pathlib import Path
import pytest

def assert_materialised(path: Path):
    head = path.read_bytes()[:64]
    if head.startswith(b"version https://git-lfs"):
        pytest.exit(
            f"{path} is an unfetched LFS pointer, not data — run 'git lfs pull'",
            returncode=3,
        )
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What a repository contains before and after tracking a fixture with large-file storage. Without tracking, the repository holds the full binary at every revision and a clone transfers all of it. With tracking, the repository holds a small text pointer per revision while the objects live in a separate store, and a clone transfers only the pointers unless a fetch is requested. A selective fetch pulls only the objects a given job reads. A warning notes that a missing object appears as a pointer file, which a spatial reader reports as a parse error rather than as a missing fixture.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Pointers in the repository, objects in the store</title>
  <desc>Two arrangements compared. Without large-file tracking, the repository itself holds the complete binary at every revision, so a clone transfers all of them regardless of which the job needs. With tracking, the repository holds only a small text pointer per revision while the actual objects live in a separate store; a clone transfers just the pointers unless a fetch is explicitly requested, and a selective fetch pulls only the objects a particular job will read. A warning records that a missing object materialises as a pointer file on disk, which a spatial reader reports as a parse error rather than as a missing fixture, so an explicit check for the pointer signature is worth having.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Untracked</text>
    <rect x="8" y="32" width="360" height="64" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="54" font-size="10.5" font-weight="bold" fill="currentColor">repository holds every revision, in full</text>
    <text x="24" y="72" font-size="9.5" fill="currentColor">a clone transfers all of them</text>
    <text x="24" y="88" font-size="9.5" fill="currentColor">whether the job needs them or not</text>
    <text x="412" y="20" font-size="11.5" font-weight="bold" fill="currentColor">Tracked</text>
    <rect x="412" y="32" width="380" height="64" rx="8" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="428" y="54" font-size="10.5" font-weight="bold" fill="currentColor">repository holds a pointer per revision</text>
    <text x="428" y="72" font-size="9.5" fill="currentColor">objects live in a separate store</text>
    <text x="428" y="88" font-size="9.5" fill="currentColor">a clone transfers pointers only</text>
    <rect x="8" y="118" width="360" height="52" rx="8" stroke-width="1.4"/>
    <text x="24" y="140" font-size="10.5" fill="currentColor">clone cost = the whole history</text>
    <text x="24" y="158" font-size="9.5" fill="currentColor">grows with every fixture revision, forever</text>
    <rect x="412" y="118" width="380" height="52" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="428" y="140" font-size="10.5" fill="currentColor">clone cost = kilobytes; fetch what the job reads</text>
    <text x="428" y="158" font-size="9.5" fill="currentColor">git lfs pull --include=&#8230;</text>
    <line x1="8" y1="190" x2="792" y2="190" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="202" width="784" height="48" rx="8" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="224" font-size="10.5" font-weight="bold" fill="currentColor">A missing object appears on disk as a pointer file &#8212; and a spatial reader reports that as a parse error, not a missing fixture.</text>
    <text x="24" y="242" font-size="10" fill="currentColor">Check the first bytes for the pointer signature and fail with a message that says what to run.</text>
  </g>
</svg>

## Verify the fix

Confirm the repository is genuinely smaller and the fixtures still load:

```bash
git count-objects -vH | grep size-pack
pytest -q tests/ -k fixture
```

A pack size that has not changed after tracking means the fixtures were committed before `.gitattributes`, and the objects are already in history. That is the case that requires a migration rather than a configuration change.

## Migrating history that already contains fixtures

When large objects are already in history, tracking them going forward does not shrink anything — the old objects remain. Two paths exist and they differ in disruption rather than in outcome.

**Rewrite history.** Every commit containing a large object is rewritten so the object becomes a pointer. The repository shrinks immediately and completely, and every existing clone becomes invalid: every developer must re-clone, every open branch must be rebased, and every recorded commit hash — in tickets, in deployment records, in release notes — no longer resolves. This is correct when the repository is small enough that a coordinated re-clone is practical.

**Leave history alone and track from now.** New revisions become pointers, old objects stay. Nothing breaks, nobody re-clones, and the repository keeps its existing size without growing further. This is usually the right choice for an established repository, because the disruption of the alternative is larger than the disk it recovers.

The decision rests on one question: is the repository still growing at a rate that matters? If yes, tracking from now solves the future and the past is a fixed cost. If the past is itself the problem — a repository nobody can clone in reasonable time — a rewrite is the only remedy, and it should be scheduled like a migration rather than done on a Friday.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two migration paths for history that already contains large objects. Rewriting history converts past commits so the objects become pointers, shrinking the repository immediately and completely, at the cost of invalidating every clone, every open branch and every recorded commit hash. Tracking from now leaves history untouched so nothing breaks and nobody re-clones, but the existing objects remain and the repository keeps its current size. The deciding question is whether the past is itself the problem or merely a fixed cost.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Rewrite, or track from now</title>
  <desc>Two migration options compared. Rewriting history converts every past commit containing a large object so that the object becomes a pointer; the repository shrinks immediately and completely, but every existing clone is invalidated, every open branch must be rebased, and every commit hash recorded in tickets, deployment records or release notes stops resolving. Tracking from now leaves history untouched so nothing breaks and no developer must re-clone, but the objects already committed remain and the repository keeps its current size while stopping further growth. A closing line gives the deciding question: whether the past is itself the problem, or merely a fixed cost that has already been paid.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="380" height="150" rx="9" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="198" y="56" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Rewrite history</text>
    <text x="24" y="84" font-size="10" fill="currentColor">&#43; repository shrinks completely, at once</text>
    <text x="24" y="104" font-size="10" fill="currentColor">&#43; no residual objects anywhere</text>
    <text x="24" y="130" font-size="10" fill="currentColor">&#8722; every clone becomes invalid</text>
    <text x="24" y="150" font-size="10" fill="currentColor">&#8722; every open branch must be rebased</text>
    <text x="24" y="170" font-size="10" fill="currentColor">&#8722; recorded commit hashes stop resolving</text>
    <rect x="412" y="30" width="380" height="150" rx="9" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="602" y="56" text-anchor="middle" font-size="12.5" font-weight="bold" fill="currentColor">Track from now</text>
    <text x="428" y="84" font-size="10" fill="currentColor">&#43; nothing breaks, nobody re-clones</text>
    <text x="428" y="104" font-size="10" fill="currentColor">&#43; growth stops immediately</text>
    <text x="428" y="130" font-size="10" fill="currentColor">&#8722; existing objects stay in history</text>
    <text x="428" y="150" font-size="10" fill="currentColor">&#8722; the current size is permanent</text>
    <text x="428" y="170" font-size="10" fill="currentColor">&#8722; a clone still pays for the past</text>
    <line x1="8" y1="204" x2="792" y2="204" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="224" font-size="10.5" font-weight="bold" fill="currentColor">The deciding question: is the past itself the problem, or a fixed cost already paid?</text>
    <text x="8" y="244" font-size="10.5" fill="currentColor">For most established repositories the second option is correct, because the disruption of a rewrite exceeds the disk it recovers.</text>
  </g>
</svg>

### Keeping the tracked set small

The most effective thing that can be done about large fixtures is to have fewer of them, and the review question that achieves it is short: *could this be generated?* Applied to each candidate before it is added, it removes most of what would otherwise accumulate.

Three categories genuinely cannot be generated and should be tracked without argument. A **hand-crafted pathology** whose exact vertex arrangement is the point — a geometry that provoked a specific engine bug — cannot be reproduced from a description. An **incident regression** is valuable precisely because it is the data that broke production, and synthesising something similar loses the property that made it worth keeping. A **production-shaped extract** used for performance work has statistical properties that a simple generator will not reproduce faithfully.

Everything else is usually generatable with a day's work on a generator that then serves the whole suite. The comparison worth making is not "generator versus one fixture" but "generator versus every fixture of that shape the team will ever need", and on that basis the generator almost always wins.

A periodic review helps too. Listing the tracked objects by size once a quarter, and asking of the largest few whether they are still referenced by any test, typically finds one or two that outlived their purpose — and while removing them does not shrink history, it does stop them being fetched.

## Failure modes and edge cases

1. **Tracking configured after the first commit.** The fixture is already in ordinary history and tracking it now changes nothing. Commit `.gitattributes` first, always, and verify with `git cat-file` that the staged content is a pointer.
2. **A clone without the extension installed.** Developers who have not installed the tooling receive pointer files and see parse errors from every spatial reader. The materialisation check turns that into a message naming the command to run.
3. **CI pulling everything.** The default checkout fetches all objects, so a repository with fifty fixtures pays for fifty in every job. Disable the automatic pull and fetch by pattern.
4. **A fixture edited in place.** Every save creates a new object in the store, so an iteratively-developed fixture accumulates revisions nobody needs. Develop it outside the repository and commit once.
5. **Storage quota exhausted mid-migration.** A rewrite pushes every historical object at once, which can exceed a quota and leave the repository in a partially-migrated state. Check the projected size before starting.
6. **Assuming tracked means versioned.** Large-file storage versions the *pointer*, and the object store may have its own retention. A fixture whose object has been pruned is unrecoverable even though its pointer is still in history.

## Conclusion

Large-file storage is the right tool for the residue of fixtures that genuinely cannot be generated, and the wrong tool for everything else. Tracking by directory before the first commit, verifying that pointers rather than binaries reach history, fetching selectively in CI, and checking materialisation before a reader touches the file keeps repository workflow intact — while the underlying decision, made in [fixture versioning and provenance](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/), remains to generate wherever generation is possible.

## Related

- [Fixture Versioning and Provenance](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/) — the storage decision this guide implements one branch of.
- [Hashing Spatial Fixtures for Content-Addressed Storage](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/hashing-spatial-fixtures-for-content-addressed-storage/) — the alternative that dedupes and verifies locally.
- [Recording Fixture Provenance Metadata in CI](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/fixture-versioning-and-provenance/recording-fixture-provenance-metadata-in-ci/) — recording which fixture a run actually fetched.
- [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/) — the generation-first default that keeps this guide's scope small.
