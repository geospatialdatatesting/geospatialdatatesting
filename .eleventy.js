const markdownIt = require("markdown-it");
const markdownItAnchor = require("markdown-it-anchor");
const markdownItAttrs = require("markdown-it-attrs");
const markdownItTaskLists = require("markdown-it-task-lists");
const markdownItTexmath = require("markdown-it-texmath");
const katex = require("katex");
const Prism = require("prismjs");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

// Register Prism languages used in the content.
require("prismjs/components/prism-markup");
require("prismjs/components/prism-clike");
require("prismjs/components/prism-python");
require("prismjs/components/prism-yaml");
require("prismjs/components/prism-toml");
require("prismjs/components/prism-ini");
require("prismjs/components/prism-bash");
require("prismjs/components/prism-json");

const nav = require("./_data/nav.js");

module.exports = function (eleventyConfig) {
  // ---- Markdown ------------------------------------------------------------
  const md = markdownIt({
    html: true,
    linkify: true,
    typographer: true,
  });

  md.use(markdownItAttrs);
  md.use(markdownItAnchor, {
    permalink: markdownItAnchor.permalink.headerLink({
      safariReaderFix: true,
    }),
    level: [2, 3, 4],
    slugify: (s) =>
      s
        .trim()
        .toLowerCase()
        .replace(/[^\w\s-]/g, "")
        .replace(/\s+/g, "-"),
  });
  md.use(markdownItTaskLists, { enabled: true, label: true });

  // KaTeX rendered at build time (server-side) so equations occupy their final
  // size on first paint — no client-side reflow / layout shift (CLS).
  md.use(markdownItTexmath, {
    engine: katex,
    delimiters: "dollars",
    katexOptions: { throwOnError: false, strict: false },
  });

  const escapeHtml = md.utils.escapeHtml;

  // Code fences: mermaid passthrough + Prism highlight + copy-button wrapper.
  md.renderer.rules.fence = function (tokens, idx) {
    const token = tokens[idx];
    const info = token.info ? token.info.trim().split(/\s+/)[0] : "";
    const code = token.content;

    if (info === "mermaid") {
      return `<pre class="mermaid">${escapeHtml(code)}</pre>\n`;
    }

    const lang = info && Prism.languages[info] ? info : "";
    const langClass = lang ? `language-${lang}` : "language-none";
    const highlighted = lang
      ? Prism.highlight(code, Prism.languages[lang], lang)
      : escapeHtml(code);
    const label = info || "text";

    return (
      `<div class="code-block" data-lang="${escapeHtml(label)}">` +
      `<button class="copy-btn" type="button" aria-label="Copy code to clipboard">` +
      `<span class="copy-btn__label">Copy</span></button>` +
      `<pre class="${langClass}" tabindex="0" role="region" aria-label="${escapeHtml(label)} code, scroll to view">` +
      `<code class="${langClass}">${highlighted}</code></pre>` +
      `</div>\n`
    );
  };

  // Responsive table wrapper.
  const defaultTableOpen =
    md.renderer.rules.table_open ||
    ((tokens, idx, options, env, self) =>
      self.renderToken(tokens, idx, options));
  md.renderer.rules.table_open = function (tokens, idx, options, env, self) {
    return '<div class="table-wrap" tabindex="0" role="region" aria-label="Table, scroll horizontally to view">' + defaultTableOpen(tokens, idx, options, env, self);
  };
  const defaultTableClose =
    md.renderer.rules.table_close ||
    ((tokens, idx, options, env, self) =>
      self.renderToken(tokens, idx, options));
  md.renderer.rules.table_close = function (tokens, idx, options, env, self) {
    return defaultTableClose(tokens, idx, options, env, self) + "</div>";
  };

  eleventyConfig.setLibrary("md", md);

  // ---- KaTeX font inlining (CLS elimination) -------------------------------
  // Math is rendered server-side, but KaTeX's web fonts otherwise load async and,
  // on swap-in, reflow the equations — and the surrounding paragraph text that
  // wraps around inline math — producing Cumulative Layout Shift. Merely
  // preloading the fonts is not deterministic: the first paint can still happen
  // with fallback metrics. Instead, for every page that contains rendered math
  // we inline ONLY the font faces that page actually uses as base64 data URIs in
  // a render-blocking <style>. With no network fetch, the real metrics are
  // present at first layout, so the math never reflows (CLS from fonts -> 0).
  const FONT_DIR = path.join(__dirname, "node_modules", "katex", "dist", "fonts");
  // file (without .woff2) -> [css family, weight, style]
  const KATEX_FONT_FACE = {
    "KaTeX_Main-Regular": ["KaTeX_Main", "400", "normal"],
    "KaTeX_Main-Bold": ["KaTeX_Main", "700", "normal"],
    "KaTeX_Main-Italic": ["KaTeX_Main", "400", "italic"],
    "KaTeX_Main-BoldItalic": ["KaTeX_Main", "700", "italic"],
    "KaTeX_Math-Italic": ["KaTeX_Math", "400", "italic"],
    "KaTeX_Math-BoldItalic": ["KaTeX_Math", "700", "italic"],
    "KaTeX_AMS-Regular": ["KaTeX_AMS", "400", "normal"],
    "KaTeX_Caligraphic-Regular": ["KaTeX_Caligraphic", "400", "normal"],
    "KaTeX_Caligraphic-Bold": ["KaTeX_Caligraphic", "700", "normal"],
    "KaTeX_Fraktur-Regular": ["KaTeX_Fraktur", "400", "normal"],
    "KaTeX_Script-Regular": ["KaTeX_Script", "400", "normal"],
    "KaTeX_SansSerif-Regular": ["KaTeX_SansSerif", "400", "normal"],
    "KaTeX_Typewriter-Regular": ["KaTeX_Typewriter", "400", "normal"],
    "KaTeX_Size1-Regular": ["KaTeX_Size1", "400", "normal"],
    "KaTeX_Size2-Regular": ["KaTeX_Size2", "400", "normal"],
    "KaTeX_Size3-Regular": ["KaTeX_Size3", "400", "normal"],
    "KaTeX_Size4-Regular": ["KaTeX_Size4", "400", "normal"],
  };
  // class needle in the rendered KaTeX markup -> font file required
  const KATEX_FONT_RULES = [
    ["mathnormal", "KaTeX_Math-Italic"],
    ["mathdefault", "KaTeX_Math-Italic"],
    ["boldsymbol", "KaTeX_Math-BoldItalic"],
    ["mathbf", "KaTeX_Main-Bold"],
    ["textbf", "KaTeX_Main-Bold"],
    ["mathit", "KaTeX_Main-Italic"],
    ["textit", "KaTeX_Main-Italic"],
    ["amsrm", "KaTeX_AMS-Regular"],
    ["mathbb", "KaTeX_AMS-Regular"],
    ["mathfrak", "KaTeX_Fraktur-Regular"],
    ["mathscr", "KaTeX_Script-Regular"],
    ["mathsf", "KaTeX_SansSerif-Regular"],
    ["mathtt", "KaTeX_Typewriter-Regular"],
  ];
  const katexFontCache = new Map();
  function katexFontFace(file) {
    if (katexFontCache.has(file)) return katexFontCache.get(file);
    const [fam, weight, style] = KATEX_FONT_FACE[file];
    const b64 = fs.readFileSync(path.join(FONT_DIR, `${file}.woff2`)).toString("base64");
    const css =
      `@font-face{font-family:"${fam}";font-style:${style};font-weight:${weight};` +
      `font-display:block;src:url(data:font/woff2;base64,${b64}) format("woff2")}`;
    katexFontCache.set(file, css);
    return css;
  }
  eleventyConfig.addTransform("katexInlineFonts", function (content) {
    const out = this.page && this.page.outputPath;
    if (!out || !out.endsWith(".html")) return content;
    if (!content.includes('class="katex')) return content;

    const fonts = new Set(["KaTeX_Main-Regular"]); // base glyphs are always present
    for (const [needle, font] of KATEX_FONT_RULES) {
      if (content.includes(needle)) fonts.add(font);
    }
    // Multi-part / large delimiters and big operators use the Size fonts.
    if (content.includes("delimsizing") || content.includes("op-symbol")) {
      ["KaTeX_Size1-Regular", "KaTeX_Size2-Regular", "KaTeX_Size3-Regular", "KaTeX_Size4-Regular"].forEach((f) => fonts.add(f));
    }
    if (content.includes("mathcal")) fonts.add("KaTeX_Caligraphic-Regular");

    const style = `<style>${[...fonts].map(katexFontFace).join("")}</style>`;
    return content.replace("</head>", `${style}\n</head>`);
  });

  // ---- Estimated reading time (server-side) --------------------------------
  // Previously injected by client JS after load, which pushed the whole article
  // down once the deferred script ran — a layout shift on every content page.
  // Render it at build time so the byline occupies its space from first paint.
  eleventyConfig.addTransform("readingTime", function (content) {
    const out = this.page && this.page.outputPath;
    if (!out || !out.endsWith(".html")) return content;
    const artMatch = content.match(/<article class="article">([\s\S]*?)<\/article>/);
    if (!artMatch) return content;
    const h1End = content.indexOf("</h1>");
    if (h1End === -1) return content;
    const text = artMatch[1]
      .replace(/<pre[\s\S]*?<\/pre>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&[a-z#0-9]+;/gi, " ");
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    if (words < 30) return content;
    const mins = Math.max(1, Math.round(words / 220));
    const meta = `\n<p class="article__meta">${mins} min read</p>`;
    return content.slice(0, h1End + 5) + meta + content.slice(h1End + 5);
  });

  // ---- Cache-busting -------------------------------------------------------
  // Append a short content hash to local asset URLs so that a deploy
  // invalidates any cached copy the instant the file's bytes change — and only
  // then. The hash is read from the file on disk at build time and memoised, so
  // the same asset hashes once per build. Because the service worker caches
  // assets by full URL (query included), a changed hash is always a cache miss
  // and forces a fresh network fetch, defeating its stale-while-revalidate.
  const assetHashCache = new Map();
  function assetHash(url) {
    if (typeof url !== "string") return "";
    const clean = url.split("?")[0];
    if (assetHashCache.has(clean)) return assetHashCache.get(clean);
    let h = "";
    try {
      const buf = fs.readFileSync(path.join(__dirname, clean.replace(/^\//, "")));
      h = crypto.createHash("sha1").update(buf).digest("hex").slice(0, 8);
    } catch (e) {
      // Asset missing at build time — leave the URL untouched (no hash).
    }
    assetHashCache.set(clean, h);
    return h;
  }
  // "/assets/css/style.css" -> "/assets/css/style.css?v=1a2b3c4d"
  eleventyConfig.addFilter("bust", function (url) {
    const h = assetHash(url);
    if (!h) return url;
    return `${url}${url.includes("?") ? "&" : "?"}v=${h}`;
  });
  // Bare 8-char hash, for composing a service-worker cache version.
  eleventyConfig.addFilter("assetHash", assetHash);

  // ---- Filters -------------------------------------------------------------
  eleventyConfig.addFilter("breadcrumbs", function (url) {
    const chain = [];
    let cur = url;
    while (cur) {
      chain.unshift(cur);
      cur = nav.parentOf(cur);
    }
    return chain.map((u) => ({
      url: u,
      title: u === "/" ? "Home" : nav.byUrl[u] ? nav.byUrl[u].title : u,
    }));
  });

  eleventyConfig.addFilter("childrenOf", (url) =>
    nav.pages.filter((p) => p.parentUrl === url)
  );

  eleventyConfig.addFilter("siblingsOf", function (url) {
    const self = nav.byUrl[url];
    if (!self) return [];
    return nav.pages.filter(
      (p) => p.parentUrl === self.parentUrl && p.url !== url
    );
  });

  eleventyConfig.addFilter("pageTitle", (url) =>
    nav.byUrl[url] ? nav.byUrl[url].title : null
  );

  // Strip markdown/HTML to a clean plain-text excerpt for meta descriptions.
  // Drops the page-title H1 and code blocks, decodes entities so the value
  // is encoded exactly once when rendered into an attribute.
  eleventyConfig.addFilter("metaDescription", function (content) {
    if (!content) return "";
    let text = String(content)
      .replace(/<h1[\s\S]*?<\/h1>/i, " ")
      .replace(/<pre[\s\S]*?<\/pre>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#0?39;|&apos;|&#x27;/gi, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/&hellip;/g, "…")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length > 158) {
      text = text.slice(0, 156);
      const sp = text.lastIndexOf(" ");
      if (sp > 100) text = text.slice(0, sp);
      text = text.replace(/[\s.,;:]+$/, "") + "…";
    }
    return text;
  });

  eleventyConfig.addFilter("toIsoDate", (d) =>
    (d instanceof Date ? d : new Date()).toISOString()
  );

  eleventyConfig.addFilter("sitemapDate", (d) =>
    (d instanceof Date ? d : new Date(d)).toISOString().slice(0, 10)
  );

  // ---- Passthrough copy ----------------------------------------------------
  eleventyConfig.addPassthroughCopy({ assets: "assets" });
  eleventyConfig.addPassthroughCopy("site.webmanifest");
  eleventyConfig.addPassthroughCopy({ "assets/img/icons/favicon.ico": "favicon.ico" });
  eleventyConfig.addPassthroughCopy("63fb84954381094d631e01a5fda50894.txt");

  // Self-hosted vendor libraries (no external CDN links).
  eleventyConfig.addPassthroughCopy({
    "node_modules/katex/dist/katex.min.css": "vendor/katex/katex.min.css",
    "node_modules/katex/dist/katex.min.js": "vendor/katex/katex.min.js",
    "node_modules/katex/dist/contrib/auto-render.min.js":
      "vendor/katex/auto-render.min.js",
    "node_modules/katex/dist/fonts": "vendor/katex/fonts",
    "node_modules/mermaid/dist/mermaid.min.js": "vendor/mermaid/mermaid.min.js",
  });

  eleventyConfig.addWatchTarget("./assets/");

  return {
    dir: {
      input: ".",
      output: "_site",
      includes: "_includes",
      data: "_data",
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
    templateFormats: ["njk", "md", "html"],
  };
};
