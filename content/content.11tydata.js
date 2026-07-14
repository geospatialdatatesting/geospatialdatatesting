module.exports = {
  layout: "layouts/content.njk",
  tags: "contentPages",
  eleventyComputed: {
    // Strip the leading "content/" segment and the trailing "index" so that
    // internal links such as /section/sub-page/ resolve correctly.
    permalink: (data) => {
      let stem = data.page.filePathStem
        .replace(/^\/content/, "")
        .replace(/\/index$/, "");
      return stem === "" ? "/" : stem + "/";
    },
    // First H1 in the source markdown is the canonical page title.
    title: (data) => {
      const m = (data.page.rawInput || "").match(/^#\s+(.+?)\s*$/m);
      return m ? m[1].trim() : data.title;
    },
  },
};
