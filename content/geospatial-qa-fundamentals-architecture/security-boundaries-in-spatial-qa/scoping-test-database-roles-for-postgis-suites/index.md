---
title: "Scoping Test Database Roles for PostGIS Suites"
description: "Give a PostGIS test suite the narrowest role that still lets it run — separating the migration role from the test role, keeping extension creation out of the suite, and asserting the boundary with a permission test."
slug: scoping-test-database-roles-for-postgis-suites
type: article
breadcrumb: "Scoping Test Database Roles"
datePublished: 2026-08-11
dateModified: 2026-08-11
mermaid: false
math: false
---

# Scoping Test Database Roles for PostGIS Suites

Most PostGIS test suites connect as a superuser, and most of them do it for one reason: somewhere in the setup path, something needed `CREATE EXTENSION postgis`. That single requirement propagates outward until the whole suite runs with unlimited authority, and from then on nothing the suite does can be distinguished from anything else it could have done. This guide sits beneath [security boundaries in spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) and covers giving the suite the narrowest role that still lets it run.

The goal is not to make the test database secure in the sense a production database is secure — a throwaway container holding synthetic geometry does not need that. The goal is that the role the suite runs under is a *statement of what the suite is allowed to touch*, so that a test which starts touching something else fails loudly instead of silently succeeding.

## Root cause: extension creation is conflated with test execution

`CREATE EXTENSION postgis` requires elevated privileges because it loads a shared library and registers C functions, types, and operators. It is a one-time act of provisioning. Running the test suite is a repeated act of reading and writing rows. These two things have nothing in common except that the first must happen before the second, and the standard fixture pattern welds them together:

```python
# The pattern that forces superuser on the whole suite
@pytest.fixture(scope="session")
def db():
    conn = psycopg.connect("postgresql://postgres@localhost/test")  # superuser
    conn.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    ...
```

Because the fixture is session-scoped and returns the connection, every test in the suite inherits the superuser connection that only the first line needed. The fix is to move extension creation into image build or container entrypoint — where it happens once, at provisioning time — and let the suite connect as an ordinary role that finds PostGIS already present.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 268" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Two arrangements of PostGIS test database privileges. In the conflated arrangement, one superuser connection performs extension creation, schema migration and test execution, so every test inherits unlimited authority. In the separated arrangement, extension creation happens once at image build time under a provisioning role, schema migration runs under an owner role, and the test suite connects as a narrow role with data access only and no ability to create extensions or drop schemas.">
  <rect class="svg-bg" x="0" y="0" width="800" height="268" fill="var(--bg)"/>
  <title>Conflated versus separated database privilege for a PostGIS suite</title>
  <desc>Two arrangements are compared. In the first, a single superuser connection carries out three distinct jobs — creating the PostGIS extension, applying schema migrations, and executing every test — so the authority required by the first job is inherited by all the others and every test runs unlimited. In the second, the three jobs are separated: extension creation happens once when the container image is built, under a provisioning role that the suite never uses; schema migration runs under an owner role invoked by the migration step alone; and the test suite itself connects as a narrow role holding only select, insert, update and delete on the test schema, with no privilege to create extensions or drop schemas.</desc>
  <g font-family="sans-serif">
    <text x="8" y="18" font-size="11" font-weight="bold" fill="currentColor" letter-spacing=".04em">CONFLATED</text>
    <rect x="8" y="28" width="150" height="82" rx="9" stroke-width="1.7" stroke="var(--accent-purple, currentColor)"/>
    <text x="83" y="56" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">one superuser</text>
    <text x="83" y="74" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">connection</text>
    <text x="83" y="96" text-anchor="middle" font-size="9" fill="currentColor">unlimited authority</text>
    <g stroke="currentColor" stroke-width="1.3">
      <path d="M158 46 C 190 46, 190 44, 216 44" fill="none"/><polygon points="211,39 221,44 211,49" fill="currentColor" stroke="none"/>
      <path d="M158 69 C 190 69, 190 69, 216 69" fill="none"/><polygon points="211,64 221,69 211,74" fill="currentColor" stroke="none"/>
      <path d="M158 92 C 190 92, 190 94, 216 94" fill="none"/><polygon points="211,89 221,94 211,99" fill="currentColor" stroke="none"/>
    </g>
    <text x="228" y="48" font-size="10" fill="currentColor">CREATE EXTENSION postgis</text>
    <text x="228" y="73" font-size="10" fill="currentColor">apply schema migrations</text>
    <text x="228" y="98" font-size="10" fill="currentColor">run every test in the suite</text>
    <rect x="470" y="28" width="322" height="82" rx="8" stroke-width="1.4" stroke-dasharray="5 4" stroke="var(--accent-purple, currentColor)"/>
    <text x="486" y="54" font-size="10" fill="currentColor">a test that drops the wrong schema succeeds</text>
    <text x="486" y="76" font-size="10" fill="currentColor">a test that reads another database succeeds</text>
    <text x="486" y="98" font-size="10" fill="currentColor">nothing distinguishes intent from capability</text>
    <line x1="8" y1="128" x2="792" y2="128" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="152" font-size="11" font-weight="bold" fill="currentColor" letter-spacing=".04em">SEPARATED</text>
    <rect x="8" y="162" width="150" height="44" rx="8" stroke-width="1.5" stroke="var(--accent-blue, currentColor)"/>
    <text x="83" y="182" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">provisioning role</text>
    <text x="83" y="198" text-anchor="middle" font-size="9" fill="currentColor">image build, once</text>
    <rect x="8" y="214" width="150" height="44" rx="8" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="83" y="234" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">owner role</text>
    <text x="83" y="250" text-anchor="middle" font-size="9" fill="currentColor">migration step only</text>
    <rect x="228" y="162" width="180" height="96" rx="9" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="318" y="188" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">test role</text>
    <text x="318" y="210" text-anchor="middle" font-size="9.5" fill="currentColor">SELECT / INSERT</text>
    <text x="318" y="228" text-anchor="middle" font-size="9.5" fill="currentColor">UPDATE / DELETE</text>
    <text x="318" y="248" text-anchor="middle" font-size="9.5" fill="currentColor">on the test schema only</text>
    <g stroke="currentColor" stroke-width="1.3">
      <line x1="158" y1="184" x2="222" y2="192"/><polygon points="216,187 227,193 215,197" fill="currentColor" stroke="none"/>
      <line x1="158" y1="236" x2="222" y2="228"/><polygon points="215,223 227,227 216,233" fill="currentColor" stroke="none"/>
      <line x1="408" y1="210" x2="464" y2="210"/><polygon points="459,205 469,210 459,215" fill="currentColor" stroke="none"/>
    </g>
    <rect x="470" y="162" width="322" height="96" rx="8" stroke-width="1.4"/>
    <text x="486" y="188" font-size="10" fill="currentColor">extension creation is refused &#8212; and never attempted</text>
    <text x="486" y="212" font-size="10" fill="currentColor">a stray DROP SCHEMA raises instead of destroying</text>
    <text x="486" y="236" font-size="10" fill="currentColor">the grant list <tspan font-style="italic">is</tspan> the statement of what tests may touch</text>
  </g>
</svg>

## The three roles

A PostGIS test environment needs exactly three roles, and the discipline is that no step ever uses a broader one than its job requires.

| Role | Used by | Needs | Must not have |
|------|---------|-------|---------------|
| `provisioner` | Container image build / entrypoint | `CREATE EXTENSION`, `CREATE SCHEMA` | Any role the suite can authenticate as |
| `gis_owner` | The migration step in CI | `CREATE`/`ALTER`/`DROP` on the test schema | `SUPERUSER`, access to other databases |
| `gis_test` | The pytest suite itself | `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `USAGE` on the test schema | `CREATE`, `DROP`, extension privileges |

The separation that matters most is the last one. `gis_owner` and `gis_test` differ by exactly the privileges that let a test permanently change the shape of the database, and that difference is what turns an accidental `DROP TABLE` in a fixture teardown from a silent data loss into a raised exception.

## Step-by-step implementation

### Step 1 — Provision the extension outside the suite

Put the extension into the image, not the fixture. For a container-based test database, the official PostGIS images already do this, but any custom image should be explicit:

```sql
-- init/01-extensions.sql, executed by the entrypoint as the provisioning role
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS postgis_topology;
CREATE SCHEMA IF NOT EXISTS gis_test;
```

Because this runs at container start, every test run finds PostGIS present and never needs the privilege to install it. This also makes the [pinning of GEOS, PROJ, and GDAL versions](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/containerized-gis-test-runtimes/pinning-gdal-proj-versions-in-docker-test-images/) a property of the image rather than of whatever the fixture happened to install.

### Step 2 — Create the two application roles with explicit grants

```sql
-- init/02-roles.sql
CREATE ROLE gis_owner LOGIN PASSWORD :'owner_pw';
CREATE ROLE gis_test  LOGIN PASSWORD :'test_pw';

-- The owner may reshape the schema.
GRANT ALL ON SCHEMA gis_test TO gis_owner;

-- The test role may use it and touch rows, nothing more.
GRANT USAGE ON SCHEMA gis_test TO gis_test;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON ALL TABLES IN SCHEMA gis_test TO gis_test;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA gis_test TO gis_test;

-- Grants must also apply to tables the migration creates later.
ALTER DEFAULT PRIVILEGES FOR ROLE gis_owner IN SCHEMA gis_test
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gis_test;
ALTER DEFAULT PRIVILEGES FOR ROLE gis_owner IN SCHEMA gis_test
  GRANT USAGE, SELECT ON SEQUENCES TO gis_test;

-- PostGIS keeps spatial_ref_sys in public; the test role only reads it.
GRANT USAGE ON SCHEMA public TO gis_test;
GRANT SELECT ON public.spatial_ref_sys TO gis_test;
```

The `ALTER DEFAULT PRIVILEGES` pair is the line most setups omit, and its absence produces the most confusing symptom in this whole area: the suite passes on a freshly seeded database and fails with permission denied after the next migration adds a table. Default privileges are scoped to the role that creates the object, which is why the `FOR ROLE gis_owner` clause is not optional.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 236" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Why ALTER DEFAULT PRIVILEGES is required. Without it, the initial grant covers only the tables that existed when it ran, so a migration adding a new table produces a table the test role cannot read and the suite fails with permission denied after passing on a fresh database. With ALTER DEFAULT PRIVILEGES FOR ROLE gis_owner, every table the owner creates afterwards carries the grant automatically and later migrations stay readable.">
  <rect class="svg-bg" x="0" y="0" width="800" height="236" fill="var(--bg)"/>
  <title>Default privileges and tables created after the grant</title>
  <desc>Two timelines are compared. In the first, a GRANT ON ALL TABLES statement is issued at setup time and covers only the tables that exist at that instant; a later migration creates an additional table, which carries no grant, so the test role is denied access to it and the suite fails after having passed on a freshly seeded database. In the second timeline, ALTER DEFAULT PRIVILEGES FOR ROLE gis_owner is issued alongside the initial grant, so every table the owner subsequently creates carries the same grant automatically and later migrations leave the suite working.</desc>
  <g font-family="sans-serif">
    <text x="8" y="20" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">GRANT ON ALL TABLES ONLY</text>
    <line x1="8" y1="66" x2="700" y2="66" stroke-width="1.5"/>
    <g stroke-width="1.5"><line x1="120" y1="60" x2="120" y2="72"/><line x1="360" y1="60" x2="360" y2="72"/><line x1="600" y1="60" x2="600" y2="72"/></g>
    <text x="120" y="52" text-anchor="middle" font-size="9.5" fill="currentColor">grant issued</text>
    <text x="120" y="86" text-anchor="middle" font-size="9" fill="currentColor">2 tables covered</text>
    <text x="360" y="52" text-anchor="middle" font-size="9.5" fill="currentColor">migration adds a table</text>
    <text x="360" y="86" text-anchor="middle" font-size="9" fill="currentColor">3rd table has no grant</text>
    <text x="600" y="52" text-anchor="middle" font-size="9.5" fill="currentColor">suite runs</text>
    <text x="600" y="86" text-anchor="middle" font-size="9" fill="currentColor">permission denied</text>
    <rect x="704" y="42" width="88" height="44" rx="7" stroke-width="1.6" stroke="var(--accent-purple, currentColor)"/>
    <text x="748" y="70" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">breaks</text>
    <line x1="8" y1="112" x2="792" y2="112" stroke-width="1" stroke-dasharray="3 3"/>
    <text x="8" y="140" font-size="10.5" font-weight="bold" fill="currentColor" letter-spacing=".04em">PLUS ALTER DEFAULT PRIVILEGES FOR ROLE gis_owner</text>
    <line x1="8" y1="186" x2="700" y2="186" stroke-width="1.5" stroke="var(--brand, currentColor)"/>
    <g stroke-width="1.5" stroke="var(--brand, currentColor)"><line x1="120" y1="180" x2="120" y2="192"/><line x1="360" y1="180" x2="360" y2="192"/><line x1="600" y1="180" x2="600" y2="192"/></g>
    <text x="120" y="172" text-anchor="middle" font-size="9.5" fill="currentColor">grant &#43; default rule</text>
    <text x="120" y="206" text-anchor="middle" font-size="9" fill="currentColor">2 tables covered</text>
    <text x="360" y="172" text-anchor="middle" font-size="9.5" fill="currentColor">migration adds a table</text>
    <text x="360" y="206" text-anchor="middle" font-size="9" fill="currentColor">grant applied on creation</text>
    <text x="600" y="172" text-anchor="middle" font-size="9.5" fill="currentColor">suite runs</text>
    <text x="600" y="206" text-anchor="middle" font-size="9" fill="currentColor">all tables readable</text>
    <rect x="704" y="162" width="88" height="44" rx="7" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="748" y="190" text-anchor="middle" font-size="11" font-weight="bold" fill="currentColor">holds</text>
  </g>
</svg>

### Step 3 — Point the suite at the narrow role

The fixture now does nothing privileged. It connects, and that is all:

```python
import os
import pytest
import psycopg

@pytest.fixture(scope="session")
def dsn() -> str:
    # Fails loudly if CI forgot to supply the narrow role.
    return os.environ["GIS_TEST_DSN"]      # postgresql://gis_test@db/testdb

@pytest.fixture
def conn(dsn):
    with psycopg.connect(dsn) as c:
        yield c
        c.rollback()                        # tests never commit
```

Reading the DSN with `os.environ[...]` rather than `os.environ.get(...)` matters more than it looks: a default value is how a suite silently falls back to a superuser DSN on a developer machine and then behaves differently in CI. The narrow role should be the only way the suite can run anywhere.

### Step 4 — Assert the boundary with a permission test

A privilege boundary that is never exercised drifts. One test, run in the same suite, proves the role is still narrow:

```python
import pytest
import psycopg

FORBIDDEN = [
    "CREATE EXTENSION IF NOT EXISTS hstore",
    "CREATE TABLE gis_test.should_not_exist (id int)",
    "DROP TABLE IF EXISTS gis_test.parcels",
]

@pytest.mark.parametrize("stmt", FORBIDDEN)
def test_test_role_cannot_reshape_the_database(conn, stmt):
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute(stmt)
    conn.rollback()


def test_test_role_is_not_superuser(conn):
    row = conn.execute(
        "SELECT rolsuper FROM pg_roles WHERE rolname = current_user"
    ).fetchone()
    assert row is not None and row[0] is False
```

The `DROP TABLE IF EXISTS` case is worth including even though it looks like it would be harmless: `IF EXISTS` suppresses the *missing table* error, not the *insufficient privilege* one, so the assertion still holds and the test documents that teardown code cannot destroy the schema by accident.

Run these first in the session. If the role has been widened — someone swapped the DSN while debugging, or a new CI job reused the migration credentials — the suite reports it as a failure with a clear name rather than passing while running with more authority than intended. That is the same principle applied to the [CRS validation gates](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/scoping-rules-for-map-data-validation/automating-crs-validation-in-ci-pipelines/): a property you rely on should be asserted, not assumed.

## Where the migration role fits in CI

The migration step and the test step are separate jobs with separate credentials. In a GitHub Actions workflow the shape is:

```yaml
    steps:
      - uses: actions/checkout@v4

      - name: Apply migrations
        env:
          PGURI: postgresql://gis_owner:${{ secrets.OWNER_PW }}@localhost/testdb
        run: alembic upgrade head

      - name: Run spatial suite
        env:
          GIS_TEST_DSN: postgresql://gis_test:${{ secrets.TEST_PW }}@localhost/testdb
        run: pytest -q
```

Two environment variables, two roles, and no step that has both. The owner password is never present in the process that runs test code, which means a dependency with a compromised release cannot read it out of the environment during a test run — a small boundary, but a real one, and free once the roles exist.

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 216" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" role="img" aria-label="Credential separation across two CI steps. The migration step receives only the owner connection string and applies schema changes. The test step receives only the narrow test connection string and runs pytest. Neither step holds both credentials, so test code never has the owner password in its environment and a compromised dependency cannot read it during a test run.">
  <rect class="svg-bg" x="0" y="0" width="800" height="216" fill="var(--bg)"/>
  <title>One credential per CI step</title>
  <desc>A CI workflow is drawn as two sequential steps drawing from separate secrets. The migration step is given only the owner connection string and uses it to apply schema changes. The test step is given only the narrow test connection string and uses it to run pytest. A dashed boundary between them shows that neither step holds both credentials, so the owner password is never present in the environment of the process that executes test code, and a compromised dependency running inside the suite cannot read it.</desc>
  <g font-family="sans-serif">
    <rect x="8" y="30" width="150" height="52" rx="8" stroke-width="1.5" stroke="var(--accent-amber, currentColor)"/>
    <text x="83" y="52" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">secret: OWNER_PW</text>
    <text x="83" y="70" text-anchor="middle" font-size="9" fill="currentColor">migration credential</text>
    <rect x="8" y="132" width="150" height="52" rx="8" stroke-width="1.7" stroke="var(--brand, currentColor)"/>
    <text x="83" y="154" text-anchor="middle" font-size="10.5" font-weight="bold" fill="currentColor">secret: TEST_PW</text>
    <text x="83" y="172" text-anchor="middle" font-size="9" fill="currentColor">narrow credential</text>
    <rect x="246" y="22" width="216" height="68" rx="9" stroke-width="1.6" stroke="var(--accent-amber, currentColor)"/>
    <text x="354" y="48" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">step: apply migrations</text>
    <text x="354" y="70" text-anchor="middle" font-size="9.5" fill="currentColor">alembic upgrade head</text>
    <rect x="246" y="124" width="216" height="68" rx="9" stroke-width="1.8" stroke="var(--brand, currentColor)"/>
    <text x="354" y="150" text-anchor="middle" font-size="11.5" font-weight="bold" fill="currentColor">step: run spatial suite</text>
    <text x="354" y="172" text-anchor="middle" font-size="9.5" fill="currentColor">pytest -q</text>
    <g stroke="currentColor" stroke-width="1.4">
      <line x1="158" y1="56" x2="240" y2="56"/><polygon points="235,51 245,56 235,61" fill="currentColor" stroke="none"/>
      <line x1="158" y1="158" x2="240" y2="158"/><polygon points="235,153 245,158 235,163" fill="currentColor" stroke="none"/>
      <line x1="354" y1="90" x2="354" y2="118"/><polygon points="349,113 354,123 359,113" fill="currentColor" stroke="none"/>
    </g>
    <line x1="180" y1="107" x2="470" y2="107" stroke-width="1.2" stroke-dasharray="5 4"/>
    <rect x="490" y="22" width="302" height="68" rx="8" stroke-width="1.4" stroke-dasharray="5 4"/>
    <text x="506" y="48" font-size="10" fill="currentColor">holds DDL authority for the length of one step</text>
    <text x="506" y="70" font-size="10" fill="currentColor">runs no project code beyond the migration tool</text>
    <rect x="490" y="124" width="302" height="68" rx="8" stroke-width="1.4"/>
    <text x="506" y="150" font-size="10" fill="currentColor">runs all project and dependency code</text>
    <text x="506" y="172" font-size="10" fill="currentColor">owner password absent from its environment</text>
  </g>
</svg>

## Failure modes and edge cases

**Templates carry privileges, and `CREATE DATABASE ... TEMPLATE` copies them.** Suites that create a fresh database per worker — the usual arrangement when [parallelising with pytest-xdist](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/async-execution-for-large-datasets/parallelizing-spatial-tests-with-pytest-xdist/) — need the template's grants to be correct, because each copy inherits them. Fix the template once; do not re-grant per worker.

**Creating databases is itself a privilege.** If workers create their own databases, `gis_test` needs `CREATEDB`, which widens it. The narrower arrangement is a fixed pool of pre-created databases named `testdb_gw0` through `testdb_gwN`, provisioned at image build, with the worker selecting one by index. The suite then never creates anything.

**`spatial_ref_sys` is writable by default in some setups.** A test that inserts a custom projection into it is mutating shared state that other workers read. Grant only `SELECT` on it and keep custom CRS definitions in fixtures instead — the [CRS round-trip guidance](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/coordinate-reference-system-testing/asserting-crs-round-trip-accuracy-in-pytest/) assumes the table is the same for every worker.

**Row-level security is not tested by a narrow role.** Scoping the role limits what the suite *can* do; it says nothing about whether the policies your application relies on work. Those need their own tests running as the roles the application uses, which is a separate concern from this one and should not be folded into it.

**A superuser fallback in local development defeats the whole arrangement.** If developers run against a permissive local database while CI runs narrow, the permission test in Step 4 will fail locally and get marked `skip`, at which point the boundary exists only in CI and drifts silently. Run the same roles everywhere; the container init scripts make that nearly free.

## Conclusion

The narrow test role costs three SQL files and one test, and what it buys is that the suite's capabilities are written down somewhere a reviewer can read them. Provision the extension at image build, keep migrations under an owner role invoked by a separate CI step, run tests under a role that can only touch rows, and assert that role's limits inside the suite so the boundary cannot quietly widen.

## Related

- [Security Boundaries in Spatial QA](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/) — the parent strategy this fits into
- [Redacting Spatial PII in Test Fixtures](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/redacting-spatial-pii-in-test-fixtures/) — narrowing what the data contains, not just who may read it
- [Audit Trail Schemas for Coordinate-Level Access Logs](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/audit-trail-schemas-for-coordinate-level-access-logs/) — recording access without recording position
- [Preventing WKT/WKB Injection in Spatial Queries](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/security-boundaries-in-spatial-qa/preventing-wkt-wkb-injection-in-spatial-queries/) — the other half of database-facing safety
- [Best Practices for Mocking PostGIS Connections](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/mocking-geospatial-data-for-tests/best-practices-for-mocking-postgis-connections/) — when not to reach the database at all
