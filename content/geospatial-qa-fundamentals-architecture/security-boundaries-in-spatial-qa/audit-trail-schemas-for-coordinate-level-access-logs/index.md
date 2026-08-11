---
title: "Audit Trail Schemas for Coordinate-Level Access Logs"
description: "Design an audit record for spatial data access that is useful without becoming a second copy of the data — identity, extent rather than geometry, purpose, and the retention question a log of positions creates."
slug: audit-trail-schemas-for-coordinate-level-access-logs
type: article
breadcrumb: "Audit Trail Schemas"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---
# Audit Trail Schemas for Coordinate-Level Access Logs

An audit trail for spatial data has a problem no other audit trail has: recording what somebody accessed means recording *where*, and a log of positions is itself location data. This guide sits beneath [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) and covers designing a record that answers the questions an audit exists to answer — who, what, when, why — without becoming a second, less-protected copy of the dataset it is auditing.

The central design decision is what stands in for "what was accessed". Logging the geometry reproduces the data; logging nothing useful makes the audit worthless. The answer is almost always an *extent* plus a *count*, which is enough to reconstruct the scope of an access without reconstructing its content.

## Root cause: the log inherits the data's classification

A conventional access log records an identifier and an action. A spatial access log that records a query envelope has recorded a position, and a position is the thing the access control existed to protect. The consequence is that the audit trail acquires the same classification as the data — the same retention limits, the same access restrictions, the same obligations under a deletion request.

That is manageable when it is a deliberate design decision and disastrous when it is discovered later, because logs are routinely shipped to systems chosen for volume rather than for confidentiality, replicated across regions, and retained far longer than the data they describe.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How an audit log inherits the classification of the data it audits. The protected dataset sits behind access control with a retention limit and a deletion obligation. An audit record that carries the query geometry reproduces positions from that dataset, so the log now carries the same obligations while living in a log system chosen for volume rather than confidentiality, replicated widely and retained longer. An audit record carrying only an extent identifier and a count records the scope of the access without reproducing its content, so it can live under ordinary log handling.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>What the log inherits depends on what it records</title>
  <desc>A protected dataset is shown behind access control, carrying a retention limit and an obligation to honour deletion requests. Two audit designs are compared. The first records the query geometry, so the log contains positions drawn from the protected dataset and therefore inherits its classification, while physically living in a log system chosen for volume rather than confidentiality, replicated across regions and retained longer than the source. The second records only an extent identifier and a feature count, capturing the scope of the access without reproducing any content, so it can be handled as an ordinary operational log.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="94" width="180" height="66" rx="9" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="98" y="118" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">protected dataset</text>
    <text x="98" y="136" text-anchor="middle" font-size="9" fill="currentColor">access control &#183; retention limit</text>
    <text x="98" y="152" text-anchor="middle" font-size="9" fill="currentColor">deletion obligation</text>
    <rect x="248" y="26" width="300" height="70" rx="8" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="264" y="48" font-size="11" font-weight="bold" fill="currentColor">record: the query geometry</text>
    <text x="264" y="68" font-size="9.5" fill="currentColor">positions reproduced in the log</text>
    <text x="264" y="86" font-size="9.5" fill="currentColor">the log inherits the classification</text>
    <rect x="592" y="26" width="200" height="70" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="608" y="48" font-size="10" fill="currentColor">shipped for volume</text>
    <text x="608" y="66" font-size="10" fill="currentColor">replicated widely</text>
    <text x="608" y="84" font-size="10" fill="currentColor">retained longer</text>
    <rect x="248" y="158" width="300" height="70" rx="8" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="264" y="180" font-size="11" font-weight="bold" fill="currentColor">record: extent id &#43; count</text>
    <text x="264" y="200" font-size="9.5" fill="currentColor">scope captured, content not</text>
    <text x="264" y="218" font-size="9.5" fill="currentColor">ordinary log handling applies</text>
    <rect x="592" y="158" width="200" height="70" rx="8" stroke-width="1.4"/>
    <text x="608" y="188" font-size="10" fill="currentColor">no inherited obligation</text>
    <text x="608" y="208" font-size="10" fill="currentColor">no second copy exists</text>
    <g stroke="currentColor" stroke-width="1.4">
      <path d="M188 112 C 218 112, 216 60, 242 60" fill="none"/><polygon points="237,55 247,60 237,65" fill="currentColor" stroke="none"/>
      <path d="M188 142 C 218 142, 216 192, 242 192" fill="none"/><polygon points="237,187 247,192 237,197" fill="currentColor" stroke="none"/>
      <line x1="548" y1="60" x2="586" y2="60"/><polygon points="581,55 591,60 581,65" fill="currentColor" stroke="none"/>
      <line x1="548" y1="192" x2="586" y2="192"/><polygon points="581,187 591,192 581,197" fill="currentColor" stroke="none"/>
    </g>
  </g>
</svg>

## Schema reference

| Field | Example | Answers | Sensitive? |
|-------|---------|---------|-----------|
| `actor` | `svc:tile-renderer` or a user id | Who | No |
| `actor_type` | `human` / `service` / `ci_job` | Which review applies | No |
| `action` | `read` / `export` / `aggregate` | What kind of access | No |
| `dataset` | `parcels_v3` | Which data | No |
| `extent_ref` | `tile:12/2045/1372` or `lsoa:E01000123` | Where, coarsely | No, if the unit is coarse |
| `feature_count` | `412` | How much | No |
| `purpose` | `incident:INC-4812` | Why | No |
| `at` | ISO timestamp | When | No |
| `query_geometry` | — | Where, precisely | **Yes — omit** |

The last row is the one that decides everything. A named extent — a tile identifier, an administrative code, a grid cell — carries the scope without carrying a position, and it is what makes the record ordinary rather than sensitive.

## Step-by-step implementation

### Step 1 — Resolve the query to a named extent

The conversion from a geometry to an identifier is what removes the position, and it must happen before the record is constructed rather than in a later sanitisation pass.

```python
import mercantile

def extent_ref(bounds, zoom: int = 12) -> str:
    """Coarsest tile fully containing the query bounds."""
    west, south, east, north = bounds
    tile = mercantile.bounding_tile(west, south, east, north)
    z = min(tile.z, zoom)                     # never finer than the declared zoom
    parent = mercantile.parent(tile, zoom=z) if tile.z > z else tile
    return f"tile:{parent.z}/{parent.x}/{parent.y}"
```

Capping the zoom is the important part. A bounding tile computed without a cap can be arbitrarily fine for a small query, which reintroduces the precision the identifier was supposed to remove.

### Step 2 — Build the record with the geometry excluded by construction

A schema that cannot express a geometry is more reliable than a sanitiser that removes one.

```python
from dataclasses import dataclass, asdict
from datetime import datetime, timezone

@dataclass(frozen=True)
class AccessRecord:
    actor: str
    actor_type: str
    action: str
    dataset: str
    extent_ref: str
    feature_count: int
    purpose: str
    at: str

def record_access(actor, actor_type, action, dataset, bounds, count, purpose) -> dict:
    return asdict(AccessRecord(
        actor=actor, actor_type=actor_type, action=action, dataset=dataset,
        extent_ref=extent_ref(bounds), feature_count=count, purpose=purpose,
        at=datetime.now(timezone.utc).isoformat(),
    ))
```

### Step 3 — Make purpose mandatory

An audit trail without a purpose field answers what happened and never why, which is the question a review actually asks. Making it required at the type level forces the caller to supply one.

```python
def read_features(query, *, actor: str, purpose: str):
    if not purpose:
        raise ValueError("purpose is required for an audited read")
    features = store.query(query)
    emit(record_access(actor, "service", "read", "parcels_v3",
                       query.bounds, len(features), purpose))
    return features
```

### Step 4 — Assert the log carries no geometry

The guard that matters is a test, because the field will be added by somebody eventually.

```python
import re

COORD_LIKE = re.compile(r"-?\d{1,3}\.\d{4,}")     # a decimal degree with real precision

def test_audit_record_has_no_coordinates(sample_record):
    text = json.dumps(sample_record)
    assert not COORD_LIKE.search(text), f"audit record contains a coordinate: {text[:120]}"
    assert "geometry" not in sample_record and "wkt" not in sample_record
```

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four questions an audit review asks and the field that answers each. Who accessed the data is answered by the actor and actor type. What was accessed is answered by the dataset together with a coarse extent identifier and a feature count. When is answered by the timestamp. Why is answered by the purpose field, which is the one most often missing and the one a review actually turns on. A fifth row notes that where precisely is deliberately unanswerable, because answering it would reproduce the data.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Four questions, four fields, one deliberate omission</title>
  <desc>Four audit questions with the field answering each. Who is answered by the actor identifier together with the actor type, which decides whether a human or a service review applies. What is answered by the dataset name together with a coarse extent identifier and a feature count, giving the scope of the access without its content. When is answered by the timestamp. Why is answered by the purpose field, which is the one most often absent and the one a review actually turns on. A fifth row records that the question of where precisely is deliberately left unanswerable, because answering it would reproduce the protected data inside the log.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="150" height="40" rx="6" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="55" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">who</text>
    <text x="180" y="55" font-size="10.5" fill="currentColor">actor &#43; actor_type &#8212; decides which review applies</text>
    <rect x="8" y="80" width="150" height="40" rx="6" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="105" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">what</text>
    <text x="180" y="105" font-size="10.5" fill="currentColor">dataset &#43; extent_ref &#43; feature_count &#8212; scope, not content</text>
    <rect x="8" y="130" width="150" height="40" rx="6" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="155" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">when</text>
    <text x="180" y="155" font-size="10.5" fill="currentColor">at &#8212; an ISO timestamp, in UTC</text>
    <rect x="8" y="180" width="150" height="40" rx="6" stroke-width="1.8" stroke="var(--accent-blue, currentColor)"/>
    <text x="83" y="205" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">why</text>
    <text x="180" y="199" font-size="10.5" fill="currentColor">purpose &#8212; most often missing, and the field a review turns on</text>
    <text x="180" y="215" font-size="9" fill="currentColor">a ticket reference, a job name, a named process</text>
    <line x1="8" y1="234" x2="792" y2="234" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="248" font-size="10.5" font-weight="bold" fill="currentColor">Where precisely is deliberately unanswerable &#8212; answering it would put the protected data inside the log.</text>
  </g>
</svg>

## Verify the fix

Run the schema guard alongside the ordinary suite and confirm it fails when a geometry is added:

```bash
pytest -q tests/audit/ -v
```

Adding a `bbox` field with real coordinates should fail the coordinate test immediately. If it passes, the pattern is too narrow — a bounding box serialised as integers in a projected CRS will not match a decimal-degree pattern, which is a good argument for asserting on the field names as well as on the values.

## What the audit is actually for

Two uses justify the effort, and they want different things from the record.

**Answering a specific question after an incident** — who read this dataset, in this area, in this window. This is served by the extent reference and the timestamp, and it is the use most audit designs anticipate.

**Detecting a pattern nobody asked about** — a service reading far more than its function requires, an actor whose access widened gradually, a CI job touching regulated data it should never see. This is served by aggregation over the records, and it needs the `feature_count` and `actor_type` fields that a question-answering design often omits.

The second use is the more valuable and the more neglected. A weekly summary of feature counts by actor is a small query over records you are already keeping, and it surfaces the class of problem — quiet, gradual, nobody's fault — that a targeted question never finds because nobody knows to ask it.

There is a third consideration that decides retention. An audit record with no positions has no inherited obligation, so it can be kept as long as it is useful, which for pattern detection means at least a year. A record carrying geometry cannot, and the retention conflict — audit wants long, privacy wants short — is precisely the conflict the extent-reference design avoids.

## Choosing the extent unit

The extent reference is the design's load-bearing element, and the unit chosen for it decides both how useful the audit is and how much position it leaks. Three families are available and they suit different datasets.

**A tile identifier** is convenient because it is hierarchical: a coarse tile is a valid answer for any query inside it, and the resolution is a single parameter. It suits any dataset already served as tiles, and its weakness is that tile boundaries are arbitrary with respect to the data, so a query spanning two tiles resolves to a much coarser parent than its actual size warrants.

**An administrative code** aligns with how people describe places and with how most reporting is aggregated, which makes the audit readable without a map. It suits datasets organised administratively, and its weakness is that areas vary enormously in population, so one code can be far more identifying than another of the same nominal level.

**A fixed grid cell** gives uniform resolution everywhere and no hierarchy, which makes aggregation simple and roll-up impossible without a second lookup.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Three extent-reference units compared. A tile identifier is hierarchical with a single resolution parameter, suits tile-served data, and coarsens abruptly when a query spans a tile boundary. An administrative code is readable without a map and aligns with reporting, but its areas vary enormously in population so one code can be far more identifying than another at the same level. A fixed grid cell gives uniform resolution everywhere with no hierarchy, making aggregation simple and roll-up dependent on a second lookup.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Three units for an extent reference</title>
  <desc>Three candidate units for the extent reference field. A tile identifier is hierarchical so a coarse tile is a valid answer for anything inside it and resolution is one parameter; it suits data already served as tiles, and it coarsens abruptly when a query happens to straddle a tile boundary. An administrative code reads naturally without a map and aligns with how reporting is aggregated; its weakness is that areas at the same nominal level vary enormously in population, so one code can be far more identifying than another. A fixed grid cell gives uniform resolution everywhere and has no hierarchy, which makes aggregation straightforward and makes rolling up to a coarser level require a separate lookup.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">UNIT</text>
    <text x="216" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">STRENGTH</text>
    <text x="500" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WEAKNESS</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="38" width="190" height="48" rx="7" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="24" y="58" font-size="11" font-weight="bold" fill="currentColor">tile identifier</text>
    <text x="24" y="76" font-size="9" fill="currentColor">tile:12/2045/1372</text>
    <text x="216" y="58" font-size="10" fill="currentColor">hierarchical; resolution is one</text>
    <text x="216" y="76" font-size="10" fill="currentColor">parameter you can cap</text>
    <text x="500" y="58" font-size="10" fill="currentColor">coarsens abruptly at a</text>
    <text x="500" y="76" font-size="10" fill="currentColor">tile boundary</text>
    <rect x="8" y="98" width="190" height="48" rx="7" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="24" y="118" font-size="11" font-weight="bold" fill="currentColor">administrative code</text>
    <text x="24" y="136" font-size="9" fill="currentColor">lsoa:E01000123</text>
    <text x="216" y="118" font-size="10" fill="currentColor">readable without a map;</text>
    <text x="216" y="136" font-size="10" fill="currentColor">matches how reporting rolls up</text>
    <text x="500" y="118" font-size="10" fill="currentColor">areas vary hugely in population</text>
    <text x="500" y="136" font-size="10" fill="currentColor">at the same nominal level</text>
    <rect x="8" y="158" width="190" height="48" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="178" font-size="11" font-weight="bold" fill="currentColor">fixed grid cell</text>
    <text x="24" y="196" font-size="9" fill="currentColor">grid1km:4821_2013</text>
    <text x="216" y="178" font-size="10" fill="currentColor">uniform resolution everywhere;</text>
    <text x="216" y="196" font-size="10" fill="currentColor">aggregation is trivial</text>
    <text x="500" y="178" font-size="10" fill="currentColor">no hierarchy &#8212; rolling up</text>
    <text x="500" y="196" font-size="10" fill="currentColor">needs a second lookup</text>
    <line x1="8" y1="222" x2="792" y2="222" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="242" font-size="10.5" fill="currentColor">Whichever is chosen, cap the resolution explicitly and apply a minimum count &#8212; a unit containing one feature identifies it however coarse the unit&#8217;s name looks.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **Logging the query envelope.** The commonest mistake and the one that creates the second copy. Resolve to a named extent before the record is built.
2. **An extent unit that is too fine.** A tile at zoom 20 identifies a building. Cap the resolution, and choose the cap from what the audit needs rather than from what is available.
3. **A single-feature access.** An extent covering one feature is that feature's position however coarse the unit, because the count reveals it. Suppress or generalise records below a small count.
4. **Purpose left optional.** It will be omitted, and the review question becomes unanswerable. Make it required at the type level.
5. **Audit logs in a general log stream.** Even a clean schema benefits from a separate destination with its own retention, because a general stream's settings are chosen for something else.
6. **No aggregation.** A record store nobody queries is storage cost. The weekly summary is what turns the trail into a control rather than an archive.

## Conclusion

A spatial audit trail is a design problem rather than a plumbing one, and the whole design turns on what stands in for "where". A coarse named extent plus a feature count answers every question a review asks while leaving no position in the log, which keeps the record ordinary, keeps its retention long enough to detect patterns, and avoids creating exactly the second copy that [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) exists to prevent.

## Related

- [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) — the parent layer and the re-identification boundary this record must not cross.
- [Redacting Spatial PII in Test Fixtures](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/redacting-spatial-pii-in-test-fixtures/) — the same reasoning applied to the data rather than to the log.
- [Scoping Test Database Roles for PostGIS Suites](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/scoping-test-database-roles-for-postgis-suites/) — limiting what a suite can read, so there is less to audit.
- [Spatial Test Observability and Metrics](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/spatial-test-observability-and-metrics/) — why coordinates stay out of the structured log schema too.
