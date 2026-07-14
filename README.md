<p align="center">
  <a href="https://www.geospatialdatatesting.org">
    <img src="https://www.geospatialdatatesting.org/assets/img/og-image.png" alt="Geospatial Data Testing & QA Automation" width="100%">
  </a>
</p>

<h1 align="center">Geospatial Data Testing &amp; QA Automation</h1>

<p align="center">
  <strong>Production-grade patterns for testing spatial data: geometry and topology validation, CRS verification, test-data generation, and CI/CD quality gates in Python.</strong><br>
  From a flaky map-data check to a deterministic, CI-gated pipeline — grounded in real geospatial code, with runnable examples on every page.
</p>

<p align="center">
  <a href="https://www.geospatialdatatesting.org"><b>🌐 Read the site → www.geospatialdatatesting.org</b></a>
</p>

---

## What this is

**[Geospatial Data Testing & QA Automation](https://www.geospatialdatatesting.org)** is an open, in-depth engineering reference for the people who treat spatial data quality as code — GIS QA engineers, data engineers, Python developers, and platform/DevOps teams shipping geospatial data to production.

It is **50 hand-written guides** covering the full discipline: architecting a spatial test pyramid, writing deterministic geometry, topology and CRS assertions, generating synthetic and edge-case fixtures, and wiring it all into CI/CD gates that block regressions on every pull request. Every page carries version-correct Python (Shapely 2.x, GeoPandas, pytest, Great Expectations, PostGIS), a hand-authored inline SVG of the hardest concept, tolerance math typeset with KaTeX, and dense cross-links so you are never more than a click or two from the related material.

This repository is the complete source of that site — a statically generated [Eleventy](https://www.11ty.dev/) project deployed to [Cloudflare Workers](https://developers.cloudflare.com/workers/).

## What's covered

### 🧭 [Geospatial QA Fundamentals & Architecture](https://www.geospatialdatatesting.org/geospatial-qa-fundamentals-architecture/)
The foundation: the GIS test pyramid, the taxonomy of spatial assertion types and tolerance thresholds, scoping rules and CRS validation, mocking PostGIS and tile backends, and the security boundaries that keep hostile geometry and location PII out of your pipeline.

### 🧩 [Spatial Test Pattern Design & Implementation](https://www.geospatialdatatesting.org/spatial-test-pattern-design-implementation/)
The implementation layer: geometry validation and self-intersection repair, topology rule enforcement with PostGIS, cross-format parity and CRS-drift testing, attribute and metadata contracts, and async, parallel execution for continental-scale datasets.

### 🧪 [Test Data Generation & Mocking Strategies](https://www.geospatialdatatesting.org/test-data-generation-mocking-strategies/)
The supply chain for every test: deterministic synthetic vectors, factory_boy spatial factories, anti-meridian and polar edge-case fixtures, in-memory raster and Cloud-Optimized GeoTIFF mocking, and declarative geometry contracts with Great Expectations.

### ⚙️ [CI/CD Spatial Quality Gates](https://www.geospatialdatatesting.org/ci-cd-spatial-quality-gates/)
Everything after the assertion: gating pull requests with pytest-geo on GitHub Actions and GitLab CI, caching the GDAL/PROJ stack, pinning reproducible container and conda runtimes, and choosing the right tool — pytest vs Great Expectations, Shapely vs PostGIS, R-tree vs GiST.

## Why it reads differently

- **Runnable, not hand-wavy.** Every code block is real geospatial Python — Shapely 2.x, GeoPandas, pytest, Great Expectations, PostGIS — with an explicit CRS or tolerance assertion where it matters, checked for syntax on every build.
- **A diagram for the hard part.** Each guide ships an original, theme-aware inline SVG (architecture, data-flow, decision, or comparison) — no stock art, no runtime chart library.
- **Math where it matters.** Tolerance bounds, Hausdorff distance, and area-delta formulas are typeset with KaTeX, not hidden behind prose.
- **Accurate and cross-linked.** Concepts link to the guide that owns them, so the material forms a single connected reference rather than isolated posts.
- **Quality-gated.** The site is validated on every change for accessibility (WCAG 2 A/AA via axe-core), structured-data validity, link integrity, mobile performance budgets, and more.

## Tech stack

| Concern | Tool |
| --- | --- |
| Static site generator | [Eleventy 3](https://www.11ty.dev/) (Nunjucks + Markdown) |
| Hosting | [Cloudflare Workers](https://developers.cloudflare.com/workers/) (via Wrangler) |
| Math typesetting | [KaTeX](https://katex.org/) |
| Diagrams | Hand-authored inline SVG (`currentColor`, theme-aware) |
| Icons / OG image | Generated with [sharp](https://sharp.pixelplumbing.com/) |

## Local development

```bash
# 1. Install dependencies
npm install

# 2. Build the static site into _site/
npm run build

# 3. Serve locally with live reload
npm start
```

## Deployment

The site is a Cloudflare Workers static-assets project. A production build and deploy is a single command:

```bash
npm run deploy   # builds _site/ and publishes with Wrangler
```

## License

Content &copy; the site author. All rights reserved. The source is published for reference and transparency; please do not republish the written guides verbatim.
