---
title: "Preventing WKT/WKB Injection in Spatial Queries"
description: "Stop spatial injection at the QA boundary — why concatenating WKT/WKB into SQL is exploitable, parameterized geometry binding with psycopg2, server-side ST_GeomFromText validation, size and vertex limits, and a fuzzing gate."
slug: preventing-wkt-wkb-injection-in-spatial-queries
type: article
breadcrumb: "Preventing WKT/WKB Injection"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Preventing WKT/WKB Injection in Spatial Queries

A geometry payload is untrusted input, and treating a WKT or WKB string as safe because it "looks like coordinates" is how spatial injection happens. This guide sits beneath [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) and shows how to stop it at the boundary: why concatenating geometry into SQL is exploitable, how to bind geometry as a parameter instead, how to validate untrusted WKT server-side before it reaches a query, and how to gate against resource-exhaustion payloads with size and vertex limits. The QA angle is that these defenses are testable — a suite can prove the injection surface is closed with the same rigor it proves a topology rule.

## Why concatenated geometry is exploitable

The vulnerability is identical in shape to classic SQL injection: when a WKT string arrives from a user or an upstream feed and is concatenated into a query, a crafted payload can break out of the geometry literal and append arbitrary SQL. A value like `POLYGON((0 0,...))'); DROP TABLE parcels;--` closes the string and injects a statement. Even without a breakout, a hostile geometry can be a resource-exhaustion vector: a WKT with millions of vertices or deeply nested `GEOMETRYCOLLECTION`s can exhaust memory in the parser. Both are prevented by never building SQL from geometry text and by bounding what the parser will accept.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 820 292" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two paths an untrusted geometry string can take into the database. On the concatenated path the payload is spliced into SQL text, the parser sees attacker-controlled syntax, and the statement structure itself is under the caller's control. On the parameterised path the payload travels in the bind-parameter channel, the statement structure is fixed before the value is ever seen, and the value can only ever be data. A second axis notes that parameterisation stops structural injection but not resource exhaustion, which still needs a size and vertex bound.">
  <rect class="svg-bg" x="0" y="0" width="820" height="292" fill="var(--bg)"/>
  <title>Concatenated versus parameterised geometry input</title>
  <desc>Two horizontal paths from an untrusted WKT string to the database. The upper path concatenates the string into SQL text, so the parser receives attacker-controlled syntax and the statement structure is under the caller's control; it is marked as exploitable. The lower path binds the string as a parameter, so the statement is parsed and its structure fixed before the value arrives, and the value can only ever be data; it is marked as safe from structural injection. A note beneath both paths records that parameterisation does not bound size or vertex count, so a separate resource guard is still required.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="88" width="150" height="60" rx="8" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="83" y="112" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">Untrusted WKT</text>
    <text x="83" y="129" text-anchor="middle" font-size="9.5" fill="currentColor">request body · upload</text>
    <text x="8" y="30" font-size="11" font-weight="bold" fill="currentColor">Concatenated — exploitable</text>
    <rect x="212" y="40" width="196" height="56" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="310" y="62" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">f&#34;... ST_GeomFromText(&#39;{wkt}&#39;)&#34;</text>
    <text x="310" y="80" text-anchor="middle" font-size="9.5" fill="currentColor">payload becomes SQL text</text>
    <rect x="446" y="40" width="196" height="56" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="544" y="62" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">parser reads attacker syntax</text>
    <text x="544" y="80" text-anchor="middle" font-size="9.5" fill="currentColor">statement structure is theirs</text>
    <text x="8" y="182" font-size="11" font-weight="bold" fill="currentColor">Parameterised — structurally safe</text>
    <rect x="212" y="192" width="196" height="56" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="310" y="214" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">ST_GeomFromText(%s, %s)</text>
    <text x="310" y="232" text-anchor="middle" font-size="9.5" fill="currentColor">value rides the bind channel</text>
    <rect x="446" y="192" width="196" height="56" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="544" y="214" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">structure fixed at parse time</text>
    <text x="544" y="232" text-anchor="middle" font-size="9.5" fill="currentColor">value can only be data</text>
    <rect x="680" y="88" width="132" height="60" rx="8" stroke-width="1.5"/>
    <text x="746" y="112" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">PostGIS</text>
    <text x="746" y="129" text-anchor="middle" font-size="9.5" fill="currentColor">executes</text>
    <g stroke="var(--accent-amber, currentColor)" stroke-width="1.6">
      <path d="M158 104 C 186 104, 186 68, 206 68" fill="none"/><polygon points="201,63 211,68 201,73" fill="var(--accent-amber, currentColor)" stroke="none"/>
      <line x1="408" y1="68" x2="440" y2="68"/><polygon points="435,63 445,68 435,73" fill="var(--accent-amber, currentColor)" stroke="none"/>
      <path d="M642 68 C 668 68, 664 104, 674 108" fill="none"/><polygon points="669,102 677,110 667,112" fill="var(--accent-amber, currentColor)" stroke="none"/>
    </g>
    <g stroke="var(--brand, currentColor)" stroke-width="1.6">
      <path d="M158 132 C 186 132, 186 220, 206 220" fill="none"/><polygon points="201,215 211,220 201,225" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="408" y1="220" x2="440" y2="220"/><polygon points="435,215 445,220 435,225" fill="var(--brand, currentColor)" stroke="none"/>
      <path d="M642 220 C 668 220, 664 136, 674 130" fill="none"/><polygon points="669,136 677,128 667,126" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <line x1="8" y1="262" x2="812" y2="262" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="282" font-size="10.5" fill="currentColor">Binding fixes the structural hole and nothing else — a 40 MB single-ring polygon is still a valid parameter, so a size and vertex bound is a separate, mandatory guard.</text>
  </g>
</svg>

## Defense reference

| Threat | Defense | Layer |
|--------|---------|-------|
| SQL breakout via WKT | Parameterized binding, never concatenation | Application |
| Malformed WKT crashing parser | `ST_GeomFromText` in a guarded transaction | Database |
| Vertex-count exhaustion | `ST_NPoints` limit before insert | Database |
| Payload-size exhaustion | Byte-length cap on the input | Application |
| Nested collection bomb | Reject `GEOMETRYCOLLECTION` depth | Application |

## Step-by-step implementation

The pattern targets **psycopg2**, **PostGIS 3.x** and **Shapely 2.x**, binding geometry safely and bounding untrusted input.

### Step 1 — Bind geometry as a parameter, never concatenate

Pass the WKT as a bound parameter so the driver escapes it; the database parses it with `ST_GeomFromText`, and a breakout attempt becomes an invalid-geometry error, not executed SQL.

```python
import psycopg2

def insert_parcel(conn, wkt: str, srid: int = 3857):
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO parcels (geom) VALUES (ST_GeomFromText(%s, %s))",
            (wkt, srid),          # bound parameters — the driver escapes them
        )
```

### Step 2 — Validate and bound untrusted WKT before it reaches SQL

Parse with Shapely first so unparseable or oversized payloads are rejected at the application boundary, never reaching the database.

```python
from shapely import from_wkt, get_num_points

MAX_BYTES = 1_000_000
MAX_VERTICES = 100_000

def sanitize_wkt(wkt: str) -> str:
    if len(wkt.encode()) > MAX_BYTES:
        raise ValueError("geometry payload too large")
    geom = from_wkt(wkt)                       # raises on malformed WKT
    if get_num_points(geom) > MAX_VERTICES:
        raise ValueError("geometry has too many vertices")
    if geom.geom_type == "GeometryCollection":
        raise ValueError("nested collections not accepted")
    return wkt
```

### Step 3 — Guard the database side too

Enforce the vertex bound in SQL as defense in depth, so a payload that bypasses the application layer is still rejected.

```sql
ALTER TABLE parcels ADD CONSTRAINT geom_vertex_cap
  CHECK (ST_NPoints(geom) <= 100000);
```

### Step 4 — Never echo the payload into logs

A rejected payload must be logged by id and reason, never by raw coordinates — both to avoid leaking location PII and to avoid log-injection, the same rule the [security boundaries](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) work sets for all untrusted geometry.

## The four properties a geometry gate must check

Binding is necessary and nowhere near sufficient. A geometry that arrives as a bound parameter is still parsed, still allocated, and still handed to GEOS — so the gate in front of it has four separate jobs, each catching a class the others cannot see. Running them in this order matters, because each is cheaper than the one after it and rejects inputs the next would have to allocate memory to evaluate.

**Size, before parsing.** Check the raw byte length of the payload against a hard cap chosen from what your application legitimately accepts. This is the only check that can be made before any allocation, and it is the one that stops the simplest denial-of-service: a multi-megabyte WKT string that costs nothing to send and a great deal to parse. A cap expressed in bytes is not a substitute for a vertex cap, but it runs first because it is free.

**Structure, at parse time.** Parse with a library, never with a regular expression, and reject anything that fails to parse rather than attempting to repair it. Repair belongs to trusted internal data; on an untrusted boundary a malformed payload is a rejection, because a repair routine given adversarial input is a much larger attack surface than a parser. Assert the parsed geometry's type against what the endpoint accepts — an endpoint expecting a `Polygon` should reject a `GeometryCollection` outright rather than discovering the mismatch three joins later.

**Complexity, after parsing.** Vertex count is the quantity that actually predicts cost, because GEOS predicates are superlinear in it. A single valid polygon with two million vertices passes every size heuristic that counts features and then makes an intersection query run for minutes. Count coordinates on the parsed object and reject above a threshold derived from your slowest predicate, not from what looks large.

**Extent, before it reaches the query.** Assert the geometry's bounds lie inside the area your service serves. This is a correctness check as much as a security one — it catches degree-versus-metre confusion and axis swaps as a side effect — but its security value is real: a query envelope spanning the entire planet forces a full scan regardless of how good the index is.

| Guard | Rejects | Cost to evaluate | Runs before |
|-------|---------|------------------|-------------|
| Byte-length cap | Oversized payloads | Free — length of a string | Any parsing |
| Parse + type assertion | Malformed input, wrong geometry type | One parse | Any predicate |
| Vertex-count cap | Superlinear predicate cost | One coordinate count | Any spatial query |
| Bounds containment | Planet-scale envelopes, unit confusion | One bounds call | Index lookup |

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="A four-stage rejection funnel for untrusted geometry, ordered by cost. Stage one caps the byte length and runs before any parsing. Stage two parses the payload and asserts the geometry type, rejecting malformed input rather than repairing it. Stage three caps the vertex count, which is the quantity that drives superlinear predicate cost. Stage four asserts that the bounds fall inside the served extent. Only geometry that survives all four reaches the parameterised query. Each stage is annotated with what it rejects and the fact that it is cheaper than the stage after it.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>Cost-ordered rejection funnel for untrusted geometry</title>
  <desc>A funnel narrowing left to right. The first and widest stage caps byte length and runs before parsing, rejecting oversized payloads at zero cost. The second stage parses and asserts geometry type, rejecting malformed input and wrong types. The third stage caps vertex count, rejecting geometries whose complexity would make predicates superlinear. The fourth and narrowest stage asserts bounds containment within the served extent, rejecting planet-scale envelopes and unit confusion. Surviving geometry passes to the parameterised query. A caption notes that the ordering is by evaluation cost, so the cheapest guard always rejects first.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="52" width="150" height="130" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="83" y="98" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">1 · Byte cap</text>
    <text x="83" y="118" text-anchor="middle" font-size="9.5" fill="currentColor">before any parse</text>
    <text x="83" y="134" text-anchor="middle" font-size="9.5" fill="currentColor">cost: free</text>
    <rect x="178" y="66" width="150" height="102" rx="8" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="253" y="104" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">2 · Parse + type</text>
    <text x="253" y="124" text-anchor="middle" font-size="9.5" fill="currentColor">reject, never repair</text>
    <text x="253" y="140" text-anchor="middle" font-size="9.5" fill="currentColor">cost: one parse</text>
    <rect x="348" y="80" width="150" height="74" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="423" y="110" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">3 · Vertex cap</text>
    <text x="423" y="130" text-anchor="middle" font-size="9.5" fill="currentColor">predicate cost driver</text>
    <rect x="518" y="94" width="150" height="46" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="593" y="114" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">4 · Bounds</text>
    <text x="593" y="130" text-anchor="middle" font-size="9.5" fill="currentColor">inside served extent</text>
    <rect x="688" y="94" width="104" height="46" rx="8" stroke-width="1.6"/>
    <text x="740" y="114" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">Bound param</text>
    <text x="740" y="130" text-anchor="middle" font-size="9.5" fill="currentColor">query runs</text>
    <g stroke="var(--brand, currentColor)" stroke-width="1.5">
      <line x1="158" y1="117" x2="172" y2="117"/><polygon points="167,112 177,117 167,122" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="328" y1="117" x2="342" y2="117"/><polygon points="337,112 347,117 337,122" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="498" y1="117" x2="512" y2="117"/><polygon points="507,112 517,117 507,122" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="668" y1="117" x2="682" y2="117"/><polygon points="677,112 687,117 677,122" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <g stroke="var(--accent-amber, currentColor)" stroke-width="1.4">
      <line x1="83" y1="182" x2="83" y2="204"/><polygon points="78,198 88,198 83,208" fill="var(--accent-amber, currentColor)" stroke="none"/>
      <line x1="253" y1="168" x2="253" y2="204"/><polygon points="248,198 258,198 253,208" fill="var(--accent-amber, currentColor)" stroke="none"/>
      <line x1="423" y1="154" x2="423" y2="204"/><polygon points="418,198 428,198 423,208" fill="var(--accent-amber, currentColor)" stroke="none"/>
      <line x1="593" y1="140" x2="593" y2="204"/><polygon points="588,198 598,198 593,208" fill="var(--accent-amber, currentColor)" stroke="none"/>
    </g>
    <text x="83" y="224" text-anchor="middle" font-size="9.5" fill="currentColor">oversized</text>
    <text x="253" y="224" text-anchor="middle" font-size="9.5" fill="currentColor">malformed · wrong type</text>
    <text x="423" y="224" text-anchor="middle" font-size="9.5" fill="currentColor">too complex</text>
    <text x="593" y="224" text-anchor="middle" font-size="9.5" fill="currentColor">out of extent</text>
    <text x="8" y="252" font-size="10.5" fill="currentColor">Ordered by evaluation cost, so the cheapest guard always rejects first — and nothing expensive is ever spent on input that was never going to be accepted.</text>
  </g>
</svg>

There is a fifth guard that is not a check at all: a **statement timeout**. Every one of the four gates above is a prediction about cost, and predictions are wrong occasionally. A per-statement timeout on the database session turns the residual case from an outage into a failed request, and it is the only defence that works against a payload whose cost you did not anticipate. Set it on the connection used for untrusted queries, not globally, so that a legitimate long-running maintenance job is unaffected.

## Verification pattern

Prove the boundary rejects a breakout payload and an oversized one, as a gate that runs on every push.

```python
import pytest

def test_rejects_sql_breakout():
    with pytest.raises(ValueError):
        sanitize_wkt("POLYGON((0 0,1 0,1 1,0 1,0 0))'); DROP TABLE parcels;--")

def test_rejects_vertex_bomb():
    huge = "LINESTRING(" + ",".join(f"{i} 0" for i in range(200_000)) + ")"
    with pytest.raises(ValueError):
        sanitize_wkt(huge)
```

A parameterized insert makes the first test's payload a harmless invalid-geometry string even if it reached the query — but proving the application layer rejects it first is defense in depth.

### Where the guards belong in the request path

Placing the four guards is as consequential as writing them. They belong at the **trust boundary** — the first point where an external value enters your process — and not in the data-access layer where the query is finally assembled. A guard in the repository class runs after the payload has already been logged by request middleware, cached by a framework, and possibly serialised into a background job. By then the untrusted string has been copied into three places the guard will never see.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Comparison of two placements for the geometry guard in a request path. In the late placement the payload passes through request logging, a serialisation cache and a background job queue before reaching the guard at the data-access layer, so three copies of the untrusted value exist outside the guard's reach. In the early placement the guard sits immediately at the request handler, so only validated geometry flows onward to logging, cache, queue and the query.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Guard placement: at the trust boundary, not at the query</title>
  <desc>Two request paths. The upper path places the guard late: the payload flows from the request handler through request logging, a serialisation cache, and a job queue, and only then reaches the guard before the query — three components have already handled the raw untrusted value. The lower path places the guard immediately after the request handler, so everything downstream, including logging, cache and queue, only ever sees geometry that has already been validated and bounded.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11" font-weight="bold" fill="currentColor">Late guard — raw payload already copied three times</text>
    <rect x="8" y="30" width="116" height="40" rx="7" stroke-width="1.4"/>
    <text x="66" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">request handler</text>
    <rect x="146" y="30" width="116" height="40" rx="7" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="204" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">request log</text>
    <rect x="284" y="30" width="116" height="40" rx="7" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="342" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">cache</text>
    <rect x="422" y="30" width="116" height="40" rx="7" stroke-width="1.3" stroke-dasharray="4 4" stroke="var(--accent-amber, currentColor)"/>
    <text x="480" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">job queue</text>
    <rect x="560" y="30" width="110" height="40" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="615" y="55" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">guard</text>
    <rect x="692" y="30" width="100" height="40" rx="7" stroke-width="1.4"/>
    <text x="742" y="55" text-anchor="middle" font-size="10.5" fill="currentColor">query</text>
    <text x="8" y="130" font-size="11" font-weight="bold" fill="currentColor">Early guard — only validated geometry travels onward</text>
    <rect x="8" y="142" width="116" height="40" rx="7" stroke-width="1.4"/>
    <text x="66" y="167" text-anchor="middle" font-size="10.5" fill="currentColor">request handler</text>
    <rect x="146" y="142" width="116" height="40" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="204" y="167" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">guard</text>
    <rect x="284" y="142" width="116" height="40" rx="7" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="342" y="167" text-anchor="middle" font-size="10.5" fill="currentColor">request log</text>
    <rect x="422" y="142" width="116" height="40" rx="7" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="480" y="167" text-anchor="middle" font-size="10.5" fill="currentColor">cache · queue</text>
    <rect x="560" y="142" width="232" height="40" rx="7" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <text x="676" y="167" text-anchor="middle" font-size="10.5" fill="currentColor">bound parameter &#8594; query</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="124" y1="50" x2="140" y2="50"/><polygon points="135,45 145,50 135,55" fill="currentColor" stroke="none"/>
      <line x1="262" y1="50" x2="278" y2="50"/><polygon points="273,45 283,50 273,55" fill="currentColor" stroke="none"/>
      <line x1="400" y1="50" x2="416" y2="50"/><polygon points="411,45 421,50 411,55" fill="currentColor" stroke="none"/>
      <line x1="538" y1="50" x2="554" y2="50"/><polygon points="549,45 559,50 549,55" fill="currentColor" stroke="none"/>
      <line x1="670" y1="50" x2="686" y2="50"/><polygon points="681,45 691,50 681,55" fill="currentColor" stroke="none"/>
    </g>
    <g stroke="var(--brand, currentColor)" stroke-width="1.4">
      <line x1="124" y1="162" x2="140" y2="162"/><polygon points="135,157 145,162 135,167" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="262" y1="162" x2="278" y2="162"/><polygon points="273,157 283,162 273,167" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="400" y1="162" x2="416" y2="162"/><polygon points="411,157 421,162 411,167" fill="var(--brand, currentColor)" stroke="none"/>
      <line x1="538" y1="162" x2="554" y2="162"/><polygon points="549,157 559,162 549,167" fill="var(--brand, currentColor)" stroke="none"/>
    </g>
    <text x="8" y="212" font-size="10.5" fill="currentColor">Dashed boxes handled the raw untrusted value. Moving the guard left does not add a check — it shrinks the blast radius of the one you already had.</text>
    <text x="8" y="232" font-size="10.5" fill="currentColor">The rejected-payload log line records the size, type and vertex count that failed — never the payload itself.</text>
  </g>
</svg>

## Failure modes and edge cases

1. **f-string SQL.** Building the query with an f-string or `%` formatting reintroduces the breakout; always pass geometry as a bound parameter.
2. **Trusting WKB because it is binary.** WKB is not inherently safe — a malformed or oversized WKB blob still exhausts the parser; apply the same size and vertex bounds.
3. **Validation after the query.** Parsing the WKT only after it is inserted is too late; sanitize at the boundary before any SQL runs.
4. **Empty and null bypass.** A `None` or empty payload can slip past a length check and null-poison a predicate; reject non-geometry explicitly.
5. **Coordinates in error messages.** Echoing the offending WKT into an exception message leaks location data into logs; report id and reason only.

## Conclusion

Preventing WKT/WKB injection is the same discipline as any injection defense applied to geometry: bind it as a parameter, validate and bound it at the application boundary before any SQL runs, enforce a vertex cap in the database as defense in depth, and never echo the payload. Because each defense is testable, a suite can prove the spatial injection surface is closed. For the wider security context, return to [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/).

## Related

- [When to Use Unit vs Integration Tests in GIS](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/when-to-use-unit-vs-integration-tests-in-gis/)
- [Scoping Rules for Map Data Validation](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/)
- Parent: [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/)
