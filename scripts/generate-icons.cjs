/**
 * Rasterise the vector logo into favicon + PWA icons.
 * Source of truth: assets/img/logo.svg
 */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const pngToIco = require("png-to-ico");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "assets", "img", "logo.svg");
const OUT = path.join(ROOT, "assets", "img", "icons");

const THEME_BG = "#0f766e";

async function main() {
  if (!fs.existsSync(SRC)) {
    throw new Error(`Logo not found at ${SRC}`);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const svg = fs.readFileSync(SRC);

  // Standard "any" icons (transparent corners from the rounded SVG).
  const sizes = [16, 32, 48, 64, 180, 192, 256, 512];
  for (const size of sizes) {
    await sharp(svg, { density: 384 })
      .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toFile(path.join(OUT, `icon-${size}.png`));
  }

  // Apple touch icon (opaque background — iOS does not honour transparency).
  await sharp(svg, { density: 384 })
    .resize(180, 180, { fit: "contain", background: THEME_BG })
    .flatten({ background: THEME_BG })
    .png()
    .toFile(path.join(OUT, "apple-touch-icon.png"));

  // Maskable icon: logo on a full-bleed themed square with safe-zone padding.
  const inner = Math.round(512 * 0.72);
  const logoLayer = await sharp(svg, { density: 384 })
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 4,
      background: THEME_BG,
    },
  })
    .composite([{ input: logoLayer, gravity: "center" }])
    .png()
    .toFile(path.join(OUT, "maskable-512.png"));

  // favicon.ico (multi-resolution).
  const icoBuf = await pngToIco([
    path.join(OUT, "icon-16.png"),
    path.join(OUT, "icon-32.png"),
    path.join(OUT, "icon-48.png"),
    path.join(OUT, "icon-64.png"),
  ]);
  fs.writeFileSync(path.join(OUT, "favicon.ico"), icoBuf);

  console.log(`Generated icons in ${path.relative(ROOT, OUT)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
