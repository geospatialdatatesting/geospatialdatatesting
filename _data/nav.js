const fs = require("fs");
const path = require("path");

const CONTENT_DIR = path.join(__dirname, "..", "content");

function urlFromDir(absDir) {
  let rel = path.relative(CONTENT_DIR, absDir).split(path.sep).join("/");
  return rel === "" ? "/" : "/" + rel + "/";
}

function titleFromFile(absFile) {
  const txt = fs.readFileSync(absFile, "utf8");
  const m = txt.match(/^#\s+(.+?)\s*$/m);
  return m ? m[1].trim() : path.basename(path.dirname(absFile));
}

function parentOf(url) {
  if (url === "/") return null;
  const parts = url.replace(/^\/|\/$/g, "").split("/");
  parts.pop();
  return parts.length ? "/" + parts.join("/") + "/" : "/";
}

function depthOf(url) {
  if (url === "/") return 0;
  return url.replace(/^\/|\/$/g, "").split("/").length;
}

function walk(dir, acc) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, acc);
    } else if (entry.name === "index.md") {
      const url = urlFromDir(path.dirname(full));
      acc.push({
        url,
        title: titleFromFile(full),
        parentUrl: parentOf(url),
        depth: depthOf(url),
      });
    }
  }
  return acc;
}

const pages = walk(CONTENT_DIR, []).sort((a, b) =>
  a.url.localeCompare(b.url)
);

const byUrl = Object.fromEntries(pages.map((p) => [p.url, p]));

const sections = pages
  .filter((p) => p.depth === 1)
  .sort((a, b) => a.title.localeCompare(b.title));

module.exports = { pages, byUrl, sections, parentOf };
