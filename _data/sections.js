// Presentation metadata for the three top-level content sections.
// Canonical titles + URLs come from _data/nav.js; this adds short nav labels,
// accent colors and icon names used by the header and homepage. Each accent ships
// as a light/dark pair — the light hex is too dark to read on the dark surface.
module.exports = [
  {
    url: "/geospatial-qa-fundamentals-architecture/",
    label: "Fundamentals",
    color: "#0b7a70",
    colorDark: "#34d3c2",
    icon: "compass",
    blurb:
      "Architect spatial QA pipelines: the GIS test pyramid, assertion types, CRS scoping, security boundaries and mocking strategies.",
  },
  {
    url: "/spatial-test-pattern-design-implementation/",
    label: "Test Patterns",
    color: "#2563eb",
    colorDark: "#7cb0ff",
    icon: "grid",
    blurb:
      "Implement geometry validation, topology enforcement, cross-format parity, attribute checks and async execution for large datasets.",
  },
  {
    url: "/test-data-generation-mocking-strategies/",
    label: "Test Data",
    color: "#9333ea",
    colorDark: "#cb9bff",
    icon: "layers",
    blurb:
      "Generate synthetic vectors, craft edge-case spatial data and apply raster mocking techniques for deterministic, reproducible suites.",
  },
  {
    url: "/ci-cd-spatial-quality-gates/",
    label: "CI/CD Gates",
    color: "#c2410c",
    colorDark: "#fb8f57",
    icon: "pipeline",
    blurb:
      "Wire spatial validation into CI/CD: GitHub Actions and GitLab gates, container-pinned GDAL/PROJ runtimes, tool-choice decisions and observable drift budgets.",
  },
];
