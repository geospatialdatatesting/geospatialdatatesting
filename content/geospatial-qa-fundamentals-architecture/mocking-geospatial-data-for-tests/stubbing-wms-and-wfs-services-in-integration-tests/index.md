---
title: "Stubbing WMS and WFS Services in Integration Tests"
description: "Replace live OGC web services in integration tests with a stub that speaks the same protocol — capabilities documents, GetFeature responses, exception XML, and the failure modes only a real server reproduces."
slug: stubbing-wms-and-wfs-services-in-integration-tests
type: article
breadcrumb: "Stubbing WMS and WFS Services"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---

# Stubbing WMS and WFS Services in Integration Tests

A test that calls a live Web Map Service (WMS) or Web Feature Service (WFS) is not testing your code; it is testing your code, the network, somebody else's server, and whatever that server's operators deployed this morning. This guide sits beneath [mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) and covers replacing those services with a stub that speaks enough of the protocol to exercise the code paths that matter.

The distinction that governs the whole design: a stub for an OGC service is not a stub for an HTTP call. Client libraries negotiate — they fetch a capabilities document, parse what the server declares, and then build their real request from it. A stub that only answers the second request fails on the first, and a stub that answers both but declares capabilities inconsistent with its data produces failures that look like bugs in your code.

## Root cause: the client negotiates before it asks

`owslib`, `geopandas.read_file` with a `WFS:` prefix, and QGIS-derived tooling all begin the same way. They request `?service=WFS&request=GetCapabilities`, parse the layer list, the supported output formats, the declared coordinate reference systems, and the version, and only then issue the request the test author was thinking about.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 262" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The two-request shape of an OGC client interaction. The client first issues GetCapabilities and parses the declared layer names, output formats, coordinate reference systems and protocol version from the response. Only then does it build the GetFeature request, whose parameters are drawn entirely from what the capabilities document declared. A stub that answers only the second request fails at the first, and a stub whose capabilities disagree with its data produces failures that look like client bugs.">
  <rect class="svg-bg" x="0" y="0" width="800" height="262" fill="var(--bg)"/>
  <title>An OGC client makes two requests, and the first decides the second</title>
  <desc>An OGC client interaction is drawn as two sequential exchanges. In the first, the client requests the capabilities document and the server returns a declaration of layer names, supported output formats, advertised coordinate reference systems, and protocol version. The client parses that declaration. In the second exchange, the client constructs a GetFeature request whose type name, output format, service reference system and version are all taken from the capabilities document rather than chosen independently. Two failure notes are attached: a stub that answers only the GetFeature request fails at the capabilities step, and a stub whose capabilities disagree with the data it serves produces errors that appear to be client bugs.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="60" width="128" height="120" rx="9" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="72" y="112" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">client</text>
    <text x="72" y="132" text-anchor="middle" font-size="9" fill="currentColor">owslib / geopandas</text>
    <rect x="536" y="60" width="128" height="120" rx="9" stroke-width="1.7" stroke="var(--accent-blue, currentColor)"/>
    <text x="600" y="112" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">stub server</text>
    <text x="600" y="132" text-anchor="middle" font-size="9" fill="currentColor">speaks the protocol</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="136" y1="82" x2="530" y2="82"/><polygon points="525,77 535,82 525,87" fill="currentColor" stroke="none"/>
      <line x1="536" y1="118" x2="142" y2="118"/><polygon points="147,113 137,118 147,123" fill="currentColor" stroke="none"/>
      <line x1="136" y1="156" x2="530" y2="156"/><polygon points="525,151 535,156 525,161" fill="currentColor" stroke="none"/>
    </g>
    <text x="152" y="76" font-size="10" fill="currentColor">1. request=GetCapabilities</text>
    <text x="524" y="112" text-anchor="end" font-size="10" fill="currentColor">layers &#183; formats &#183; CRS list &#183; version</text>
    <text x="152" y="150" font-size="10" fill="currentColor">2. request=GetFeature &#8212; every parameter taken from step 1</text>
    <rect x="8" y="10" width="360" height="38" rx="7" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="34" font-size="10" fill="currentColor">stub answers only step 2 &#8594; fails before your code runs</text>
    <rect x="408" y="10" width="384" height="38" rx="7" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="424" y="34" font-size="10" fill="currentColor">capabilities disagree with data &#8594; looks like a client bug</text>
    <line x1="8" y1="200" x2="792" y2="200" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="222" font-size="10.5" fill="currentColor">The capabilities document is the contract. Generate it from the same fixture the stub serves, so the two cannot drift apart.</text>
    <text x="8" y="244" font-size="10.5" fill="currentColor">Anything the stub declares but cannot deliver becomes a test failure with a misleading message.</text>
  </g>
</svg>

The consequence is that the capabilities document is the real interface. It is also the thing hand-written stubs get wrong, because it is verbose XML that nobody wants to maintain by hand and that drifts out of step with the fixture data the moment either changes.

## What to stub and what not to

| Behaviour | Stub it? | Why |
|-----------|----------|-----|
| `GetCapabilities` | **Yes** | Every client fetches it first; nothing works without it |
| `GetFeature` / `GetMap` | **Yes** | The response your parsing code consumes |
| Service exception XML | **Yes** | The error path is where most client bugs live |
| HTTP timeouts and 503s | **Yes** | Cheap to simulate, and the retry logic needs coverage |
| Full OGC filter semantics | No | Reimplementing a query engine to test a client is the wrong trade |
| Coordinate transformation | No | Serve fixtures already in the CRS the test asks for |
| Authentication flows | Only if your code implements them | Otherwise it is testing the library |

The line falls where it usually falls with test doubles: stub the protocol, not the product. A stub that grows a filter evaluator has become a second implementation with its own bugs, and a test that passes against it proves nothing about the real server.

## Step-by-step implementation

### Step 1 — Generate the capabilities document from the fixture

Derive the declaration from the data so the two cannot disagree:

```python
from pathlib import Path
import geopandas as gpd

WFS_CAPS = """<?xml version="1.0" encoding="UTF-8"?>
<wfs:WFS_Capabilities version="2.0.0"
    xmlns:wfs="http://www.opengis.net/wfs/2.0"
    xmlns:ows="http://www.opengis.net/ows/1.1">
  <ows:ServiceIdentification>
    <ows:ServiceType>WFS</ows:ServiceType>
    <ows:ServiceTypeVersion>2.0.0</ows:ServiceTypeVersion>
  </ows:ServiceIdentification>
  <FeatureTypeList>{feature_types}</FeatureTypeList>
</wfs:WFS_Capabilities>
"""

FEATURE_TYPE = """
    <FeatureType>
      <Name>{name}</Name>
      <Title>{name}</Title>
      <DefaultCRS>urn:ogc:def:crs:EPSG::{epsg}</DefaultCRS>
      <ows:WGS84BoundingBox>
        <ows:LowerCorner>{minx} {miny}</ows:LowerCorner>
        <ows:UpperCorner>{maxx} {maxy}</ows:UpperCorner>
      </ows:WGS84BoundingBox>
    </FeatureType>
"""


def build_capabilities(fixtures: dict[str, Path]) -> str:
    """One FeatureType per fixture file, with its real CRS and real extent."""
    types = []
    for name, path in fixtures.items():
        gdf = gpd.read_file(path)
        minx, miny, maxx, maxy = gdf.to_crs(4326).total_bounds
        types.append(FEATURE_TYPE.format(
            name=name,
            epsg=gdf.crs.to_epsg(),
            minx=minx, miny=miny, maxx=maxx, maxy=maxy,
        ))
    return WFS_CAPS.format(feature_types="".join(types))
```

Every value a client might branch on — the type name, the declared CRS, the bounding box — now comes from the fixture itself. Swap a fixture and the declaration follows.

### Step 2 — Serve it from a real socket

Client libraries build URLs, follow redirects, and set headers. A stub that intercepts at the function level skips all of that; a stub on a real port exercises it. `http.server` in a thread is enough:

```python
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

import pytest


class OGCHandler(BaseHTTPRequestHandler):
    fixtures: dict = {}
    capabilities: str = ""

    def do_GET(self):                                  # noqa: N802
        params = {k.lower(): v[0] for k, v in
                  parse_qs(urlparse(self.path).query).items()}
        request = params.get("request", "").lower()

        if request == "getcapabilities":
            return self._xml(200, self.capabilities)
        if request == "getfeature":
            name = params.get("typenames") or params.get("typename")
            path = self.fixtures.get(name)
            if path is None:
                return self._xml(200, service_exception("InvalidParameterValue",
                                                        "typeNames"))
            return self._xml(200, path.read_text(), "application/gml+xml")
        return self._xml(200, service_exception("OperationNotSupported",
                                                "request"))

    def _xml(self, code, body, content_type="text/xml"):
        payload = body.encode()
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *args):                      # keep pytest output clean
        pass


@pytest.fixture(scope="session")
def wfs_url(tmp_path_factory):
    fixtures = {"test:parcels": Path("tests/fixtures/parcels.gml")}
    OGCHandler.fixtures = fixtures
    OGCHandler.capabilities = build_capabilities(
        {"test:parcels": Path("tests/fixtures/parcels.geojson")}
    )
    server = ThreadingHTTPServer(("127.0.0.1", 0), OGCHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    host, port = server.server_address
    yield f"http://{host}:{port}/wfs"
    server.shutdown()
```

Binding to port `0` lets the operating system pick a free port, which is what makes the fixture safe under [parallel execution with pytest-xdist](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/parallelizing-spatial-tests-with-pytest-xdist/) — every worker gets its own server on its own port with no coordination.

### Step 3 — Make the error path first-class

Service exceptions are the most under-tested part of any OGC client integration, because a live server rarely produces them on demand and a naive stub never produces them at all. They are also XML with a 200 status in WFS 1.x, which is exactly the shape that defeats code checking only `response.raise_for_status()`.

```python
EXCEPTION = """<?xml version="1.0" encoding="UTF-8"?>
<ows:ExceptionReport version="2.0.0"
    xmlns:ows="http://www.opengis.net/ows/1.1">
  <ows:Exception exceptionCode="{code}" locator="{locator}">
    <ows:ExceptionText>{text}</ows:ExceptionText>
  </ows:Exception>
</ows:ExceptionReport>
"""


def service_exception(code: str, locator: str, text: str = "") -> str:
    return EXCEPTION.format(code=code, locator=locator,
                            text=text or f"{code} for {locator}")
```

A test that requests an unknown layer and asserts your code raises a domain error — rather than returning an empty `GeoDataFrame` — catches the single most common defect in service client code.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 244" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Four responses a stub must be able to produce and what each one tests. A valid capabilities document exercises negotiation and layer discovery. A valid feature response exercises parsing, geometry construction and coordinate reference system handling. A service exception carrying an HTTP 200 status exercises the error path that status-code checks miss entirely. A connection timeout exercises retry and back-off logic. Only the second of these appears in a typical stub, which is why the other three are where client defects survive.">
  <rect class="svg-bg" x="0" y="0" width="800" height="244" fill="var(--bg)"/>
  <title>Four stub responses and the code path each one covers</title>
  <desc>Four responses a stub should be able to produce are listed with the code path each exercises. A valid capabilities document covers negotiation and layer discovery. A valid feature response covers parsing, geometry construction and coordinate reference system handling. A service exception returned with an HTTP 200 status covers the error path that any check based only on the HTTP status code will miss. A connection timeout covers retry and back-off logic. A closing note observes that typical stubs implement only the feature response, which is why defects concentrate in the other three paths.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">STUB RESPONSE</text>
    <text x="300" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">CODE PATH COVERED</text>
    <text x="640" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">USUALLY STUBBED?</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="268" height="40" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="62" font-size="10.5" font-weight="bold" fill="currentColor">valid capabilities document</text>
    <text x="300" y="62" font-size="10" fill="currentColor">negotiation, layer discovery</text>
    <text x="640" y="62" font-size="10" fill="currentColor">sometimes</text>
    <rect x="8" y="88" width="268" height="40" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="24" y="114" font-size="10.5" font-weight="bold" fill="currentColor">valid feature response</text>
    <text x="300" y="114" font-size="10" fill="currentColor">parsing, geometry, CRS handling</text>
    <text x="640" y="114" font-size="10" fill="currentColor">yes</text>
    <rect x="8" y="140" width="268" height="40" rx="7" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="24" y="166" font-size="10.5" font-weight="bold" fill="currentColor">service exception, HTTP 200</text>
    <text x="300" y="166" font-size="10" fill="currentColor">the error path status checks miss</text>
    <text x="640" y="166" font-size="10" fill="currentColor">rarely</text>
    <rect x="8" y="192" width="268" height="40" rx="7" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="24" y="218" font-size="10.5" font-weight="bold" fill="currentColor">connection timeout</text>
    <text x="300" y="218" font-size="10" fill="currentColor">retry and back-off logic</text>
    <text x="640" y="218" font-size="10" fill="currentColor">almost never</text>
  </g>
</svg>

### Step 4 — Assert against the request the client actually made

Recording requests turns the stub into an observation point. It is the only way to check that your bounding box, CRS parameter, and paging arguments left the process in the form you intended:

```python
def test_bbox_is_sent_in_the_declared_crs(wfs_url, recorded_requests):
    fetch_parcels(wfs_url, bounds=(-1.2, 51.7, -1.1, 51.8))

    req = recorded_requests[-1]
    assert req["request"] == "GetFeature"
    assert req["srsname"] == "urn:ogc:def:crs:EPSG::4326"
    # bbox must carry its CRS, or axis order is undefined
    assert req["bbox"].endswith("urn:ogc:def:crs:EPSG::4326")
```

That last assertion covers the axis-order problem that a live-server test hides: a `bbox` without a CRS suffix is interpreted according to the server's default, which for EPSG:4326 in WFS 2.0 is latitude-first. Code that assumes longitude-first works against servers that are lenient and silently returns the wrong extent against servers that are not. The same class of latent assumption is covered in [detecting CRS drift across format conversions](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/cross-format-parity-testing/detecting-crs-drift-across-format-conversions/).

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 234" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How a scheduled contract check keeps a stub honest. The offline suite runs against the stub on every commit and never touches the network. A separate scheduled job fetches the real capabilities document, compares only the structure your code depends on — type names, output formats and reference systems — and regenerates the stub's source when it differs. Layer titles and other cosmetic content are deliberately excluded so the check fires only on changes that would break the client.">
  <rect class="svg-bg" x="0" y="0" width="800" height="234" fill="var(--bg)"/>
  <title>A scheduled contract check regenerates the stub from reality</title>
  <desc>Two loops are drawn side by side. The fast loop runs the offline test suite against the stub on every commit and never touches the network, so it is quick and cannot fail because of somebody else's outage. The slow loop runs on a schedule, fetches the real service's capabilities document, and compares only the structural elements the client code depends on — the feature type names it requests, the output formats it asks for, and the reference systems it assumes — regenerating the stub's source document whenever they differ. Layer titles and other cosmetic content are deliberately excluded from the comparison so that the check fires only when something changes that would actually break the client.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="360" height="176" rx="10" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="188" y="56" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">fast loop &#8212; every commit</text>
    <text x="28" y="88" font-size="10.5" fill="currentColor">runs against the stub only</text>
    <text x="28" y="114" font-size="10.5" fill="currentColor">no network at all</text>
    <text x="28" y="140" font-size="10.5" fill="currentColor">cannot fail on somebody else&#8217;s outage</text>
    <text x="28" y="166" font-size="10.5" fill="currentColor">gates the merge</text>
    <text x="28" y="194" font-size="10" font-style="italic" fill="currentColor">seconds, deterministic</text>
    <rect x="432" y="30" width="360" height="176" rx="10" stroke-width="1.6" stroke="var(--accent-blue, currentColor)"/>
    <text x="612" y="56" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">slow loop &#8212; on a schedule</text>
    <text x="452" y="88" font-size="10.5" fill="currentColor">fetches the real capabilities document</text>
    <text x="452" y="114" font-size="10.5" fill="currentColor">compares type names, formats, CRS list</text>
    <text x="452" y="140" font-size="10.5" fill="currentColor">ignores titles and cosmetic content</text>
    <text x="452" y="166" font-size="10.5" fill="currentColor">regenerates the stub&#8217;s source</text>
    <text x="452" y="194" font-size="10" font-style="italic" fill="currentColor">reports; does not gate</text>
    <g stroke="currentColor" stroke-width="1.4">
      <path d="M612 206 L 612 220 L 188 220 L 188 210" fill="none"/><polygon points="183,213 188,203 193,213" fill="currentColor" stroke="none"/>
    </g>
  </g>
</svg>

## Failure modes and edge cases

**Namespace prefixes are not stable.** A real server may return `gml:featureMember` or `wfs:member` depending on version. If your parsing code matches on a prefix rather than a namespace URI, it will pass against your stub and fail against production. Serve fixtures captured from the real server rather than hand-written XML.

**Paging changes the response shape.** WFS 2.0 servers return `numberMatched` and `numberReturned`, and clients that page will issue several requests. A stub that always returns the whole fixture makes paging code look correct while never exercising it. Implement `count` and `startIndex` even if crudely — slicing the fixture is enough.

**Content-encoding matters.** Servers commonly gzip responses. If your code reads `response.content` and parses bytes directly rather than letting the HTTP client decode, a stub sending plain text hides the bug.

**A stub cannot reproduce load-related behaviour.** Slow first responses, connection pool exhaustion, and partial reads on large payloads all require the real thing or a fault-injecting proxy. Keep a small number of tests pointed at a real service, marked and excluded from the default run, and treat the stub suite as the fast gate rather than the whole story.

**Capabilities responses are frequently cached by the client.** `owslib` will reuse a parsed capabilities object across calls. If a test mutates the stub's declaration mid-session expecting the client to notice, it will not — build a fresh client per test, or scope the stub per test rather than per session.

## Keeping the stub honest against the real service

A stub is a claim about how the real server behaves, and claims decay. The cheap way to keep it honest is a contract check: a single test, excluded from the default run and executed on a schedule, that fetches the real capabilities document and compares its structure — not its content — against what the stub declares. If the real service moves from WFS 2.0.0 to 2.0.2, adds a required parameter, or drops an output format the stub still advertises, that one test reports it while every other test keeps running offline.

Capture the comparison at the level you actually depend on. The layer titles will change and should not fail anything; the presence of the type names your code requests, the output formats it asks for, and the CRS list it assumes are the things worth asserting. Recording a fresh capabilities document from the real service each time that check runs, and committing it as the stub's source, closes the loop: the stub is regenerated from reality on a cadence you choose rather than drifting until someone notices in production.

## Conclusion

Stub the two requests the client actually makes, generate the capabilities document from the same fixture you serve so the declaration cannot drift, bind to an ephemeral port so the stub survives parallel workers, and make service exceptions and timeouts as easy to trigger as success. The result is an integration suite that fails when your client is wrong and only then.

## Related

- [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) — the parent strategy this fits into
- [Faking Tile Server Responses in Python Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/faking-tile-server-responses-in-python-tests/) — the raster equivalent of this pattern
- [Best Practices for Mocking PostGIS Connections](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/best-practices-for-mocking-postgis-connections/) — the same question for a database dependency
- [When to Use Unit vs Integration Tests in GIS](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/when-to-use-unit-vs-integration-tests-in-gis/) — deciding which tier this belongs in
- [Mocking Cloud-Optimized GeoTIFF Reads in Tests](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/mocking-cloud-optimized-geotiff-reads-in-tests/) — range requests against a stub server
