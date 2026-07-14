// Presentation metadata for the three top-level content sections.
// Canonical titles + URLs come from _data/nav.js; this adds short nav labels,
// accent colors and icon names used by the header and homepage.
module.exports = [
  {
    url: "/geospatial-qa-fundamentals-architecture/",
    label: "Fundamentals",
    color: "#0b7a70",
    icon: "compass",
    blurb:
      "Architect spatial QA pipelines: the GIS test pyramid, assertion types, CRS scoping, security boundaries and mocking strategies.",
  },
  {
    url: "/spatial-test-pattern-design-implementation/",
    label: "Test Patterns",
    color: "#2563eb",
    icon: "grid",
    blurb:
      "Implement geometry validation, topology enforcement, cross-format parity, attribute checks and async execution for large datasets.",
  },
  {
    url: "/test-data-generation-mocking-strategies/",
    label: "Test Data",
    color: "#9333ea",
    icon: "layers",
    blurb:
      "Generate synthetic vectors, craft edge-case spatial data and apply raster mocking techniques for deterministic, reproducible suites.",
  },
  {
    url: "/ci-cd-spatial-quality-gates/",
    label: "CI/CD Gates",
    color: "#c2410c",
    icon: "pipeline",
    blurb:
      "Wire spatial validation into CI/CD: GitHub Actions and GitLab gates, container-pinned GDAL/PROJ runtimes, tool-choice decisions and observable drift budgets.",
  },
];
