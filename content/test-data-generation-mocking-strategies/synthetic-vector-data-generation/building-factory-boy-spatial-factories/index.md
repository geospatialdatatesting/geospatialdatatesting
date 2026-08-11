---
title: "Building factory_boy Spatial Factories"
description: "Generate reproducible spatial test fixtures with factory_boy — geometry factories with Faker-backed coordinates, deterministic seeding, CRS-aware traits, GeoDjango and SQLAlchemy integration, and edge-case sub-factories."
slug: building-factory-boy-spatial-factories
type: article
breadcrumb: "factory_boy Spatial Factories"
datePublished: 2026-07-13
dateModified: 2026-07-13
mermaid: false
math: false
---
# Building factory_boy Spatial Factories

factory_boy turns fixture creation from hand-written geometry literals into declarative factories that produce reproducible, parameterized spatial records on demand. This guide sits beneath [synthetic vector data generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/) and shows how to build spatial factories: geometry attributes backed by seeded coordinate generators, CRS-aware traits, integration with GeoDjango or SQLAlchemy models, and sub-factories that emit the edge cases a suite must survive. The reason a spatial factory needs its own treatment is determinism — a factory that generates random coordinates without a fixed seed produces a different fixture every run, which is the opposite of what a regression test needs.

## Why factories beat geometry literals

Hand-written fixtures — a `Polygon([(0,0),(1,0),...])` pasted into each test — do not scale and do not vary: they are tedious to author, impossible to parameterize, and encourage copy-paste that drifts. A factory declares *how* to build a record once, then produces as many variants as a test needs, with only the fields under test overridden. For spatial data the payoff is sharper because geometry is verbose; a factory hides the coordinate generation behind a named trait like "valid parcel" or "self-intersecting" so tests read as intent, not coordinates.

### What a factory replaces, and why it holds up better

A geometry literal pinned in a test file is a small liability that compounds. It encodes a CRS nobody wrote down, it cannot be varied without copy-paste, and when the schema gains a required field every literal in the suite has to be edited by hand. A factory turns each of those from an edit into a parameter.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 274" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Comparison of geometry literals and a factory across four maintenance events. Adding a required attribute means editing every literal by hand but only the factory definition once. Changing the coordinate reference system means finding every hard-coded coordinate versus changing one parameter. Adding an edge-case variant means writing a new literal from scratch versus declaring a trait. Reproducing a failing case means copying coordinates out of a log versus re-running with the recorded seed. In every row the literal cost scales with the number of tests while the factory cost is constant.">
  <rect class="svg-bg" x="0" y="0" width="800" height="274" fill="var(--bg)"/>
  <title>Maintenance cost: literals versus a factory</title>
  <desc>Four maintenance events compared across two columns. Adding a required attribute costs an edit in every test that holds a literal, against a single edit to the factory definition. Changing the coordinate reference system means locating every hard-coded coordinate, against changing one parameter. Adding an edge-case variant means authoring a new literal from scratch, against declaring a trait on the existing factory. Reproducing a reported failure means copying coordinates out of a log, against re-running the factory with the seed that was recorded. A footer observes that the literal column scales with the number of tests while the factory column stays constant, so the two cross very early.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WHEN THIS HAPPENS</text>
    <text x="300" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WITH LITERALS</text>
    <text x="556" y="18" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">WITH A FACTORY</text>
    <line x1="8" y1="26" x2="792" y2="26" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="52" font-size="11" fill="currentColor">A required attribute is added</text>
    <rect x="300" y="36" width="236" height="24" rx="5" stroke-width="1.4" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="314" y="52" font-size="10" fill="currentColor">edit every test that has a literal</text>
    <rect x="556" y="36" width="236" height="24" rx="5" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="570" y="52" font-size="10" fill="currentColor">one line in the factory</text>
    <text x="8" y="96" font-size="11" fill="currentColor">The CRS changes</text>
    <rect x="300" y="80" width="236" height="24" rx="5" stroke-width="1.4" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="314" y="96" font-size="10" fill="currentColor">find every hard-coded coordinate</text>
    <rect x="556" y="80" width="236" height="24" rx="5" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="570" y="96" font-size="10" fill="currentColor">change one parameter</text>
    <text x="8" y="140" font-size="11" fill="currentColor">An edge case is needed</text>
    <rect x="300" y="124" width="236" height="24" rx="5" stroke-width="1.4" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="314" y="140" font-size="10" fill="currentColor">author a new literal by hand</text>
    <rect x="556" y="124" width="236" height="24" rx="5" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="570" y="140" font-size="10" fill="currentColor">declare a trait</text>
    <text x="8" y="184" font-size="11" fill="currentColor">A reported failure is reproduced</text>
    <rect x="300" y="168" width="236" height="24" rx="5" stroke-width="1.4" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="314" y="184" font-size="10" fill="currentColor">copy coordinates out of a log</text>
    <rect x="556" y="168" width="236" height="24" rx="5" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <text x="570" y="184" font-size="10" fill="currentColor">re-run with the recorded seed</text>
    <line x1="8" y1="212" x2="792" y2="212" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="234" font-size="10.5" fill="currentColor">The left column scales with the number of tests; the right column is constant. The two cross at about the fifth test, which is why factories feel</text>
    <text x="8" y="252" font-size="10.5" fill="currentColor">like overkill on day one and like the only sane option by the end of the first month.</text>
    <text x="8" y="270" font-size="10.5" font-weight="bold" fill="currentColor">The seed in the last row is the real prize: it turns &#8220;it failed on CI&#8221; into a command anyone can run.</text>
  </g>
</svg>

## Factory component reference

| Concern | factory_boy primitive | Spatial use |
|---------|-----------------------|-------------|
| Reproducibility | `factory.random.reseed_random` | Fixed seed → identical geometry |
| Derived field | `LazyAttribute` | Build geometry from other fields |
| Variant | `trait` / `Params` | "polar", "anti_meridian", "invalid" |
| Nested record | `SubFactory` | Feature with related attributes |
| Bulk | `create_batch` | A collection for a coverage test |
| Sequence | `Sequence` | Unique ids across a batch |

## Step-by-step implementation

The pattern targets **factory_boy 3.x**, **Shapely 2.x** and a seeded generator so fixtures are byte-reproducible.

### Step 1 — Seed for determinism

```python
import factory

# Call once in conftest.py so every run builds identical geometry.
def pytest_configure(config):
    factory.random.reseed_random("geo-suite-seed")
```

### Step 2 — A geometry factory with a LazyAttribute

Build the geometry from generated coordinates so the shape is derived, reproducible and parameterizable.

```python
import factory
from shapely.geometry import Point, box
from shapely import to_wkt

class ParcelFactory(factory.Factory):
    class Meta:
        model = dict          # or a GeoDjango / SQLAlchemy model

    id = factory.Sequence(lambda n: n + 1)
    srid = 25832
    _x = factory.Faker("pyfloat", min_value=400000, max_value=600000)
    _y = factory.Faker("pyfloat", min_value=5600000, max_value=5700000)
    land_use = factory.Faker("random_element",
                             elements=["residential", "commercial", "agricultural"])
    geom = factory.LazyAttribute(
        lambda o: to_wkt(box(o._x, o._y, o._x + 50, o._y + 50)))   # 50 m square
```

### Step 3 — Traits for edge cases

Name the pathological variants as traits so a test asks for the defect it wants to exercise, echoing the edge-case catalogue in [edge case spatial data creation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/).

```python
class ParcelWithTraits(ParcelFactory):
    class Params:
        invalid = factory.Trait(
            geom=factory.LazyAttribute(
                lambda o: "POLYGON((0 0,1 1,1 0,0 1,0 0))"))   # self-intersecting
        empty = factory.Trait(geom="POLYGON EMPTY")
```

### Step 4 — Build collections for coverage tests

```python
parcels = ParcelFactory.create_batch(1000)     # a reproducible coverage
invalid = ParcelWithTraits(invalid=True)        # one known-bad record
```

## Designing traits so the suite stays readable

Traits are where a spatial factory earns or loses its keep. A well-chosen trait names a *defect class* and can be composed with any other; a badly-chosen one names a specific test's data and multiplies until nobody can tell the variants apart.

The rule that keeps them clean: **a trait changes one property and says which**. `invalid_ring` makes the exterior ring self-intersect and nothing else. `anti_meridian` places the geometry across ±180° and nothing else. `null_attributes` empties the optional fields and nothing else. Because each touches a disjoint property, they compose — an anti-meridian polygon with an invalid ring is one expression, not a new factory — and a reader of the test knows exactly what is unusual about the object without opening the factory.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two ways of organising factory variants. In the unfocused arrangement each test gets its own bespoke factory subclass, so the count grows with the number of scenarios and two variants cannot be combined. In the composable arrangement a single base factory carries orthogonal traits for invalid ring, anti-meridian placement, null attributes and coarse precision, and any combination of traits is expressible, so four traits cover sixteen scenarios without a single new class.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Bespoke subclasses versus orthogonal traits</title>
  <desc>Two panels. The left panel shows four separate factory subclasses, each written for one scenario, with a note that a scenario needing two of the properties requires a fifth class and that the count grows without bound. The right panel shows one base factory with four orthogonal traits — invalid ring, anti-meridian, null attributes and coarse precision — and notes that any subset of the traits can be requested in a single expression, so four traits express sixteen scenarios with no additional classes. A footer gives the design rule: one trait changes exactly one property and its name says which.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11.5" font-weight="bold" fill="currentColor">A subclass per scenario</text>
    <g stroke-width="1.4" stroke-dasharray="4 4" stroke="var(--accent-purple, currentColor)">
      <rect x="8" y="30" width="172" height="30" rx="6"/>
      <rect x="8" y="66" width="172" height="30" rx="6"/>
      <rect x="8" y="102" width="172" height="30" rx="6"/>
      <rect x="8" y="138" width="172" height="30" rx="6"/>
      <rect x="8" y="174" width="172" height="30" rx="6"/>
    </g>
    <g font-size="9.5" font-family="monospace" fill="currentColor">
      <text x="20" y="50">InvalidParcelFactory</text>
      <text x="20" y="86">AntiMeridianFactory</text>
      <text x="20" y="122">NullAttrFactory</text>
      <text x="20" y="158">CoarsePrecisionFactory</text>
      <text x="20" y="194">InvalidAntiMeridianF...</text>
    </g>
    <text x="8" y="226" font-size="10" fill="currentColor">a fifth class exists only to combine two</text>
    <text x="8" y="244" font-size="10" font-weight="bold" fill="currentColor">count grows with scenarios, without bound</text>
    <text x="288" y="18" font-size="11.5" font-weight="bold" fill="currentColor">One factory, orthogonal traits</text>
    <rect x="288" y="30" width="200" height="42" rx="7" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="388" y="56" text-anchor="middle" font-size="11" font-family="monospace" fill="currentColor">ParcelFactory</text>
    <g stroke-width="1.4" stroke="var(--brand, currentColor)">
      <rect x="288" y="88" width="200" height="26" rx="5"/>
      <rect x="288" y="120" width="200" height="26" rx="5"/>
      <rect x="288" y="152" width="200" height="26" rx="5"/>
      <rect x="288" y="184" width="200" height="26" rx="5"/>
    </g>
    <g font-size="9.5" font-family="monospace" fill="currentColor">
      <text x="300" y="106">invalid_ring=True</text>
      <text x="300" y="138">anti_meridian=True</text>
      <text x="300" y="170">null_attributes=True</text>
      <text x="300" y="202">coarse_precision=True</text>
    </g>
    <line x1="388" y1="72" x2="388" y2="84" stroke-width="1.4" stroke="var(--brand, currentColor)"/>
    <rect x="524" y="88" width="268" height="122" rx="8" stroke-width="1.5"/>
    <text x="540" y="112" font-size="10.5" font-weight="bold" fill="currentColor">any subset in one expression</text>
    <text x="540" y="136" font-size="9.5" font-family="monospace" fill="currentColor">ParcelFactory(</text>
    <text x="540" y="154" font-size="9.5" font-family="monospace" fill="currentColor">  invalid_ring=True,</text>
    <text x="540" y="172" font-size="9.5" font-family="monospace" fill="currentColor">  anti_meridian=True)</text>
    <text x="540" y="198" font-size="10.5" font-weight="bold" fill="currentColor">4 traits &#8594; 16 scenarios, 0 new classes</text>
    <line x1="288" y1="228" x2="792" y2="228" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="288" y="248" font-size="10.5" font-weight="bold" fill="currentColor">Design rule: one trait changes exactly one property, and its name says which.</text>
  </g>
</svg>

Two constraints keep traits genuinely orthogonal. First, **a trait must not change the CRS or the schema** — those are properties of the factory, not of a variant, and a trait that alters them will interact with every other trait in ways nobody can predict. Second, **a trait must remain deterministic**: it draws from the same seeded generator as the base factory, so requesting the same combination twice yields the same object. A trait that reaches for the global random module reintroduces exactly the non-reproducibility the factory was adopted to remove.

## Verification pattern

Prove reproducibility: two factory runs under the same seed must produce identical geometry, and a trait must produce the defect it names.

```python
from shapely import from_wkt, is_valid

def test_factory_is_reproducible():
    factory.random.reseed_random("geo-suite-seed")
    a = ParcelFactory()["geom"]
    factory.random.reseed_random("geo-suite-seed")
    b = ParcelFactory()["geom"]
    assert a == b                               # identical under the same seed

def test_invalid_trait_is_invalid():
    assert not is_valid(from_wkt(ParcelWithTraits(invalid=True)["geom"]))
```

### Build, create, and the trap in between

`factory_boy` distinguishes building an object from persisting one, and for spatial work the distinction carries more weight than it does for ordinary models — because persistence is where the database's own coercion rules apply.

An object built in memory has whatever geometry the factory produced. The same object persisted to PostGIS has passed through SRID coercion, may have been snapped by a precision setting on the column, and will come back from a query as a different Python object with its own WKB round-trip behind it. Tests that build are testing your factory and your code; tests that create are additionally testing the column definition, the SRID declaration, and the driver.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 244" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="What a built object and a created object each exercise. Build produces an in-memory object exercising only the factory and the application code, and is the right choice for predicate and tolerance logic. Create additionally passes the object through SRID coercion, any column precision setting, and a WKB round trip on read, which is what makes it the right choice for testing the column definition and the driver. A warning notes that asserting on a created object while assuming build semantics is the source of the classic complaint that the geometry changed on save.">
  <rect class="svg-bg" x="0" y="0" width="800" height="244" fill="var(--bg)"/>
  <title>build() versus create() for spatial fixtures</title>
  <desc>Two paths from the same factory. The build path yields an in-memory object and exercises only the factory itself plus the application code under test, making it appropriate for predicate and tolerance assertions. The create path additionally passes through coercion to the column's declared SRID, any precision setting attached to the column, and a WKB serialisation and deserialisation on write and read, making it appropriate for testing the column definition, the SRID declaration and the driver. A warning states that assuming build semantics while using create is the origin of the familiar complaint that a geometry changed when it was saved.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="86" width="140" height="52" rx="8" stroke-width="1.6" stroke="var(--brand, currentColor)"/>
    <text x="78" y="110" text-anchor="middle" font-size="12" font-weight="bold" fill="currentColor">ParcelFactory</text>
    <text x="78" y="127" text-anchor="middle" font-size="9.5" fill="currentColor">seeded</text>
    <rect x="216" y="26" width="180" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="306" y="50" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">.build()</text>
    <text x="306" y="67" text-anchor="middle" font-size="9.5" fill="currentColor">in memory, nothing else runs</text>
    <rect x="440" y="26" width="352" height="52" rx="8" stroke-width="1.4"/>
    <text x="456" y="48" font-size="10" fill="currentColor">exercises: the factory + your code</text>
    <text x="456" y="66" font-size="10" font-weight="bold" fill="currentColor">use for predicate and tolerance assertions</text>
    <rect x="216" y="146" width="180" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-purple, currentColor)"/>
    <text x="306" y="170" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">.create()</text>
    <text x="306" y="187" text-anchor="middle" font-size="9.5" fill="currentColor">persisted, then read back</text>
    <rect x="440" y="146" width="352" height="52" rx="8" stroke-width="1.4"/>
    <text x="456" y="168" font-size="10" fill="currentColor">adds: SRID coercion &#183; column precision &#183; WKB round trip</text>
    <text x="456" y="186" font-size="10" font-weight="bold" fill="currentColor">use for column definition and driver assertions</text>
    <g stroke="currentColor" stroke-width="1.5">
      <path d="M148 104 C 190 104, 180 52, 210 52" fill="none"/><polygon points="205,47 215,52 205,57" fill="currentColor" stroke="none"/>
      <path d="M148 120 C 190 120, 180 172, 210 172" fill="none"/><polygon points="205,167 215,172 205,177" fill="currentColor" stroke="none"/>
      <line x1="396" y1="52" x2="434" y2="52"/><polygon points="429,47 439,52 429,57" fill="currentColor" stroke="none"/>
      <line x1="396" y1="172" x2="434" y2="172"/><polygon points="429,167 439,172 429,177" fill="currentColor" stroke="none"/>
    </g>
    <line x1="8" y1="216" x2="792" y2="216" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="236" font-size="10.5" fill="currentColor">Assuming build semantics while calling create is where &#8220;the geometry changed when we saved it&#8221; comes from — the change was the column doing its job.</text>
  </g>
</svg>

The practical guidance follows directly: default to `build` and reach for `create` deliberately, when the database's behaviour is part of what you are asserting. Defaulting the other way makes every unit test require a database, which is the single fastest way to turn a two-second suite into a two-minute one for no additional coverage.

## Failure modes and edge cases

1. **Unseeded randomness.** Without `reseed_random`, every run builds different geometry and regression baselines never match; seed in `conftest.py`.
2. **Faker locale drift.** A Faker provider whose output depends on locale can vary across machines; pin the locale or use numeric providers for coordinates.
3. **Geometry as a plain string.** Storing WKT without a CRS field lets a fixture be reused in the wrong SRID; carry `srid` on the factory.
4. **Sequence collisions across batches.** Reusing a factory across test modules without resetting the sequence can duplicate ids; scope the sequence or reset per test.
5. **Traits that overlap.** Requesting `invalid=True, empty=True` together yields an ambiguous geometry; make edge-case traits mutually exclusive or document precedence.

### Recording the seed where a failure can find it

A seeded factory only pays off if the seed survives the failure. The seed has to appear somewhere an engineer reading a CI log will see it, and the most reliable place is the test's own output rather than a fixture's internals.

Emit it from a session-scoped fixture at the start of the run and include it in the failure message of any assertion that consumed generated geometry. A line reading `seed=20260810 factory=ParcelFactory traits=[anti_meridian]` turns an intermittent failure into a command anyone can paste. Without it, the standard recovery is to re-run and hope, which works until the failure is one in fifty and then costs an afternoon.

There is a second habit that pairs with it: when a generated case does find a real defect, promote that exact combination into a named test with the seed pinned as a literal. The random exploration found it; the pinned case is what stops it coming back. Leaving it to chance means the regression is only caught on the runs where the generator happens to produce that shape again, which is not a regression test at all.

## Conclusion

A factory_boy spatial factory replaces brittle geometry literals with seeded, declarative, trait-driven fixtures that are reproducible across runs and expressive about intent. With a fixed seed, derived geometry via `LazyAttribute`, and named edge-case traits, a suite gets exactly the spatial records it needs without pasting coordinates. For the broader generation context, return to [synthetic vector data generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/).

One final note on scope: a factory belongs to the test suite, not to the application. Importing production model classes into it is tempting and creates a dependency that makes the application harder to change; declaring the shape the tests need, and asserting separately that it matches the production schema, keeps the two able to move independently.

Where a factory and a production serializer must agree on a schema, assert that agreement in one test rather than duplicating the field list in both.

## Related

- [Generating Synthetic GeoJSON for Edge-Case Testing](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/generating-synthetic-geojson-for-edge-case-testing/)
- [Generating Anti-Meridian and Polar Test Fixtures](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/edge-case-spatial-data-creation/generating-anti-meridian-and-polar-test-fixtures/)
- Parent: [Synthetic Vector Data Generation](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/synthetic-vector-data-generation/)
