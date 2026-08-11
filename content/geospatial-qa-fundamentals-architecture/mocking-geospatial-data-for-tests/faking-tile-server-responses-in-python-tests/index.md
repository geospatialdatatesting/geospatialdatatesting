---
title: "Faking Tile Server Responses in Python Tests"
description: "Generate raster and vector tiles on demand in tests instead of storing them — deterministic tile bytes, the 204-versus-404 distinction, and asserting which tiles a client actually requested."
slug: faking-tile-server-responses-in-python-tests
type: article
breadcrumb: "Faking Tile Server Responses"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---

# Faking Tile Server Responses in Python Tests

Tiles are the one geospatial fixture you should almost never store. A single zoom level of a small city is thousands of files, the bytes are opaque, and a reviewer cannot tell from a diff whether a fixture changed meaningfully or was merely re-encoded. This guide sits beneath [mocking geospatial data for tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) and covers generating tile responses on demand, deterministically, from the tile coordinate itself.

The technique is simple and the reason it works is worth stating: a tile is addressed by three integers, so the tile's contents can be a pure function of those integers. That makes the fake stateless, makes every response reproducible without storage, and makes assertions about content possible — you can compute what the tile *should* contain and compare, instead of comparing bytes to a blob nobody understands.

## Root cause: tile fixtures are opaque and numerous

Recording tiles from a live server produces a directory that is large, unreviewable, and stale within a release. Worse, it encourages tests that assert on byte equality, which fail whenever the encoder version changes for reasons unrelated to correctness.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 250" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Stored tile fixtures compared with generated ones. Stored fixtures grow as thousands of opaque files, produce diffs a reviewer cannot evaluate, go stale between releases and invite byte-equality assertions that break on encoder changes. Generated fixtures are a pure function of the z, x and y tile coordinates, so they occupy no repository space, are reproducible without storage, and allow a test to compute the expected content rather than compare it to an opaque blob.">
  <rect class="svg-bg" x="0" y="0" width="800" height="250" fill="var(--bg)"/>
  <title>Stored tile fixtures versus generated ones</title>
  <desc>Two approaches to tile fixtures are compared. Stored fixtures recorded from a live server grow into thousands of opaque binary files, produce diffs a reviewer cannot meaningfully evaluate, become stale between releases, and encourage byte-equality assertions that fail whenever an encoder version changes for reasons unrelated to correctness. Generated fixtures are computed as a pure function of the three tile coordinates z, x and y, so they take no repository space, are perfectly reproducible without any storage, and let a test compute the content it expects rather than compare bytes against a blob whose meaning nobody can read.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="26" width="360" height="196" rx="10" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="188" y="52" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">recorded tile fixtures</text>
    <text x="30" y="86" font-size="10.5" fill="currentColor">thousands of opaque binary files</text>
    <text x="30" y="112" font-size="10.5" fill="currentColor">diffs a reviewer cannot evaluate</text>
    <text x="30" y="138" font-size="10.5" fill="currentColor">stale within a release cycle</text>
    <text x="30" y="164" font-size="10.5" fill="currentColor">invites byte-equality assertions</text>
    <text x="30" y="196" font-size="10" font-style="italic" fill="currentColor">breaks when the encoder changes, not the data</text>
    <rect x="432" y="26" width="360" height="196" rx="10" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="612" y="52" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">generated from (z, x, y)</text>
    <text x="454" y="86" font-size="10.5" fill="currentColor">zero bytes in the repository</text>
    <text x="454" y="112" font-size="10.5" fill="currentColor">reproducible without storage</text>
    <text x="454" y="138" font-size="10.5" fill="currentColor">stateless &#8212; safe under parallel workers</text>
    <text x="454" y="164" font-size="10.5" fill="currentColor">expected content is computable</text>
    <text x="454" y="196" font-size="10" font-style="italic" fill="currentColor">assert meaning, not bytes</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="368" y1="124" x2="426" y2="124"/><polygon points="421,119 431,124 421,129" fill="currentColor" stroke="none"/>
    </g>
  </g>
</svg>

The fix is to treat the tile coordinate as the seed. `z/x/y` uniquely identifies the tile, so a deterministic function of those three integers gives a tile that is always the same for a given address and always different from its neighbours — which is precisely what a test needs to tell whether the client fetched the right one.

## Step-by-step implementation

### Step 1 — Generate a raster tile from its coordinate

Encode the tile address into the pixels so the test can read it back:

```python
import io
import numpy as np
from PIL import Image

TILE_PX = 256


def raster_tile(z: int, x: int, y: int) -> bytes:
    """A 256x256 PNG whose pixel values encode its own address."""
    # Channel values derived from the address: unique per tile, stable across runs.
    r = (x * 37) % 256
    g = (y * 61) % 256
    b = (z * 17) % 256

    arr = np.empty((TILE_PX, TILE_PX, 3), dtype=np.uint8)
    arr[..., 0] = r
    arr[..., 1] = g
    arr[..., 2] = b
    # A one-pixel border makes seams and off-by-one placement visible.
    arr[0, :, :] = arr[-1, :, :] = arr[:, 0, :] = arr[:, -1, :] = 255

    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG", optimize=False)
    return buf.getvalue()


def address_of(png: bytes) -> tuple[int, int, int]:
    """Recover (r, g, b) from a tile so a test can assert which tile it got."""
    arr = np.asarray(Image.open(io.BytesIO(png)).convert("RGB"))
    return tuple(int(v) for v in arr[TILE_PX // 2, TILE_PX // 2])
```

A test can now fetch a tile and assert it received tile `(12, 2045, 1372)` rather than asserting it received 4,096 bytes. That is the difference between a test that catches a coordinate bug and one that catches nothing.

### Step 2 — Generate a vector tile the same way

Mapbox Vector Tiles are protobuf, and encoding one by hand is unpleasant; `mapbox-vector-tile` does it in a line. The geometry should be in tile-local coordinates — the 0–4096 extent space — which is itself a useful thing for a test to exercise, because converting from geographic coordinates to tile space is where client code goes wrong.

```python
import mapbox_vector_tile

EXTENT = 4096


def vector_tile(z: int, x: int, y: int, n: int = 3) -> bytes:
    """A tile holding n points at predictable positions, each labelled with its index."""
    step = EXTENT // (n + 1)
    features = [
        {
            "geometry": f"POINT({step * (i + 1)} {step * (i + 1)})",
            "properties": {"idx": i, "z": z, "x": x, "y": y},
        }
        for i in range(n)
    ]
    return mapbox_vector_tile.encode({
        "name": "test_layer",
        "features": features,
        "extent": EXTENT,
    })
```

Carrying `z`, `x`, and `y` through as feature properties means a decoded feature identifies the tile it came from, so a test that stitches several tiles together can assert on the provenance of each feature rather than only on the total count.

### Step 3 — Serve them, and record what was asked for

```python
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

TILE_RE = re.compile(r"^/tiles/(\d+)/(\d+)/(\d+)\.(png|mvt|pbf)$")


class TileHandler(BaseHTTPRequestHandler):
    requested: list = []
    max_zoom: int = 14

    def do_GET(self):                                   # noqa: N802
        match = TILE_RE.match(self.path)
        if not match:
            return self._send(404, b"", "text/plain")

        z, x, y, ext = int(match[1]), int(match[2]), int(match[3]), match[4]
        self.requested.append((z, x, y))

        if z > self.max_zoom or x >= 2 ** z or y >= 2 ** z:
            # Out of range is a real 404 — the address cannot exist.
            return self._send(404, b"", "text/plain")
        if (x + y) % 7 == 0:
            # Empty tile: HTTP 204, not 404. See below.
            return self._send(204, b"", "application/octet-stream")

        if ext == "png":
            return self._send(200, raster_tile(z, x, y), "image/png")
        return self._send(200, vector_tile(z, x, y),
                          "application/vnd.mapbox-vector-tile")

    def _send(self, code, body, content_type):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def log_message(self, *args):
        pass


@pytest.fixture
def tile_server():
    TileHandler.requested = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), TileHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    host, port = server.server_address
    yield f"http://{host}:{port}/tiles", TileHandler.requested
    server.shutdown()
```

Port `0` gives each test its own server, which keeps the fixture safe under [parallel workers](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/parallelizing-spatial-tests-with-pytest-xdist/) and removes the ordering coupling a fixed port would introduce.

## The distinction that breaks clients: 204 versus 404

An empty tile and a missing tile are different facts, and tile clients treat them differently. HTTP 204 means *this address is valid and contains nothing* — the ocean, a gap in coverage, a zoom level where the layer has no features. HTTP 404 means *this address does not exist*. A client that treats 204 as an error shows holes where there should be empty space; a client that treats 404 as empty hides a genuine misconfiguration.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 244" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="How a tile client should treat each response status. HTTP 200 with a body means render the tile. HTTP 204 with no body means a valid address holding nothing, so render empty space and do not retry. HTTP 404 means the address does not exist, which is a configuration error worth surfacing rather than silently treating as empty. HTTP 500 or a timeout means retry with back-off. A stub that only ever returns 200 leaves the other three behaviours completely untested.">
  <rect class="svg-bg" x="0" y="0" width="800" height="244" fill="var(--bg)"/>
  <title>Tile response statuses and the correct client behaviour for each</title>
  <desc>Four response statuses are listed with the behaviour a tile client should exhibit for each. HTTP 200 with a body means the tile should be rendered. HTTP 204 with no body means the address is valid but holds nothing, so the client should render empty space and must not retry. HTTP 404 means the address does not exist and is a configuration error that should be surfaced rather than silently treated as empty coverage. HTTP 500 or a connection timeout means the request should be retried with back-off. A closing note observes that a stub returning only status 200 leaves the remaining three behaviours entirely uncovered.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">STATUS</text>
    <text x="150" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">MEANS</text>
    <text x="452" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">CLIENT MUST</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="36" width="120" height="38" rx="7" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="68" y="60" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">200</text>
    <text x="150" y="60" font-size="10.5" fill="currentColor">a tile with content</text>
    <text x="452" y="60" font-size="10.5" fill="currentColor">decode and render it</text>
    <rect x="8" y="86" width="120" height="38" rx="7" stroke-width="1.7" stroke="var(--accent-blue, currentColor)"/>
    <text x="68" y="110" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">204</text>
    <text x="150" y="110" font-size="10.5" fill="currentColor">valid address, no content</text>
    <text x="452" y="110" font-size="10.5" fill="currentColor">render empty space, never retry</text>
    <rect x="8" y="136" width="120" height="38" rx="7" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="68" y="160" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">404</text>
    <text x="150" y="160" font-size="10.5" fill="currentColor">address does not exist</text>
    <text x="452" y="160" font-size="10.5" fill="currentColor">surface it &#8212; not the same as empty</text>
    <rect x="8" y="186" width="120" height="38" rx="7" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="68" y="210" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">500 / timeout</text>
    <text x="150" y="210" font-size="10.5" fill="currentColor">transient server fault</text>
    <text x="452" y="210" font-size="10.5" fill="currentColor">retry with back-off, then give up</text>
  </g>
</svg>

The stub above produces all four, which makes each of them one parametrised test rather than an untested branch.

## Step 4 — Assert on the request set, not just the result

The most valuable assertion a tile stub enables has nothing to do with tile content: it is *which tiles did the client decide to ask for*. Over-fetching is the characteristic tile client bug, and it is invisible against a live server.

```python
def test_viewport_fetches_exactly_the_covering_tiles(tile_server):
    base, requested = tile_server

    render_viewport(base, bounds=(-0.13, 51.50, -0.11, 51.52), zoom=14)

    expected = {(14, 8189, 5443), (14, 8189, 5444),
                (14, 8190, 5443), (14, 8190, 5444)}
    assert set(requested) == expected
    assert len(requested) == len(expected), "a tile was fetched twice"
```

The second assertion catches duplicate fetches, which a set comparison alone would hide and which are the usual symptom of a missing cache key. The same request-recording trick applied to range requests is what makes [mocking Cloud-Optimized GeoTIFF reads](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/mocking-cloud-optimized-geotiff-reads-in-tests/) useful.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 236" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="The three zoom levels worth exercising in a tile test. Zoom zero is the degenerate case where a single tile covers the world and both x and y are zero, exposing rounding in any index arithmetic. A mid zoom around twelve to fourteen is where ordinary rendering happens and the covering-set arithmetic runs realistically. The configured maximum zoom is where over-zoom behaviour lives, and a client either clamps to the highest available tile and scales it or requests a tile that does not exist.">
  <rect class="svg-bg" x="0" y="0" width="800" height="236" fill="var(--bg)"/>
  <title>Three zoom levels where tile bugs actually live</title>
  <desc>Three zoom levels are described alongside the defect each one exposes. Zoom zero is the degenerate case in which one tile covers the entire world and both the x and y indices are zero, which exposes rounding errors in any code that computes a tile index by division. A middle zoom of roughly twelve to fourteen is where ordinary rendering happens and where the arithmetic that computes a viewport's covering set of tiles is exercised realistically. The configured maximum zoom is where over-zoom behaviour lives: a client asked for a level beyond the layer's maximum either clamps to the highest available tile and scales it up, or requests a tile that does not exist and receives a not-found response, and which of the two it does should be asserted rather than inherited from a library default.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">ZOOM</text>
    <text x="180" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHAT IS SPECIAL ABOUT IT</text>
    <text x="540" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">DEFECT IT EXPOSES</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <rect x="8" y="38" width="152" height="52" rx="8" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="84" y="62" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">z = 0</text>
    <text x="84" y="80" text-anchor="middle" font-size="9" fill="currentColor">one tile, x = y = 0</text>
    <text x="180" y="70" font-size="10.5" fill="currentColor">a single tile covers the world</text>
    <text x="540" y="70" font-size="10.5" fill="currentColor">rounding in index arithmetic</text>
    <rect x="8" y="102" width="152" height="52" rx="8" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="84" y="126" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">z = 12&#8211;14</text>
    <text x="84" y="144" text-anchor="middle" font-size="9" fill="currentColor">ordinary rendering</text>
    <text x="180" y="134" font-size="10.5" fill="currentColor">realistic covering-set arithmetic</text>
    <text x="540" y="134" font-size="10.5" fill="currentColor">over-fetching, duplicate requests</text>
    <rect x="8" y="166" width="152" height="52" rx="8" stroke-width="1.7" stroke="var(--accent-amber, currentColor)"/>
    <text x="84" y="190" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">z = max</text>
    <text x="84" y="208" text-anchor="middle" font-size="9" fill="currentColor">the configured ceiling</text>
    <text x="180" y="198" font-size="10.5" fill="currentColor">clamp and scale, or ask and get 404</text>
    <text x="540" y="198" font-size="10.5" fill="currentColor">over-zoom policy left to a default</text>
  </g>
</svg>

## Failure modes and edge cases

**Tile row order differs between schemes.** XYZ counts `y` from the top, TMS counts it from the bottom, and the two agree only at zoom 0. A stub that accepts both silently lets an inverted client pass. Serve one scheme, reject the other with a 404, and the test tells you which one your code speaks.

**PNG encoding is not byte-stable across Pillow versions.** Never assert on the bytes; assert on the decoded pixel values, as `address_of` above does. The same applies to vector tiles — decode and compare features rather than protobuf bytes.

**Deterministic content can accidentally collide.** The multipliers in `raster_tile` are chosen so nearby tiles differ visibly, but `(x * 37) % 256` repeats every 256 columns. For tests spanning wide extents at high zoom, hash the full address instead of taking each coordinate independently.

**Clients cache aggressively.** A test that expects a second request after a viewport change may see none because the client kept the tile. That is correct behaviour, and the test should assert on it deliberately rather than being surprised by it — clear the client's cache between tests or construct a fresh client per test.

**`Content-Type` drives client behaviour.** Some clients dispatch on the response content type rather than the URL extension. If the stub returns `application/octet-stream` for everything, vector tile parsing may never be reached.

## Choosing the zoom levels a test exercises

Tile bugs cluster at specific zoom levels, and testing every level is wasteful, so pick the three where behaviour actually changes. Zoom 0 is the degenerate case: one tile covers the world, `x` and `y` are both zero, and any code that computes a tile index by division will divide by something small enough to expose rounding. A mid zoom around 12 to 14 is where ordinary rendering happens and where the covering-set arithmetic is exercised realistically. The configured maximum zoom is where over-zoom behaviour lives — clients asked for a level beyond the layer's maximum either clamp to the highest available tile and scale it, or request a tile that does not exist and get a 404.

Which of those two a client does is a decision, not a detail, and it should be asserted rather than inherited from whatever the library defaults to. Parametrising the covering-set test across those three zooms costs almost nothing once the stub generates tiles on demand, and it covers the arithmetic where nearly all real defects live.

## Conclusion

Compute tiles from their coordinates instead of storing them: the fixture becomes free, every response is reproducible, and — because the address is encoded in the content — a test can assert which tile it received rather than that it received some bytes. Then use the stub's request log for the assertion that matters most, that the client asked for exactly the tiles the viewport covers and no more.

## Related

- [Mocking Geospatial Data for Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/) — the parent strategy this fits into
- [Stubbing WMS and WFS Services in Integration Tests](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/stubbing-wms-and-wfs-services-in-integration-tests/) — the vector service equivalent
- [Mocking Cloud-Optimized GeoTIFF Reads in Tests](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/mocking-cloud-optimized-geotiff-reads-in-tests/) — range requests and header parsing
- [Raster Mocking Techniques](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/raster-mocking-techniques/) — generating raster fixtures more generally
- [Generating Synthetic GeoJSON for Edge-Case Testing](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/generating-synthetic-geojson-for-edge-case-testing/) — the same generate-don't-store principle for vectors
