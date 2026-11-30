/**
 * Builds a "launch kit" for selling packs on a hosted marketplace (Gumroad, Lemon Squeezy, Payhip…) before our own
 * storefront is deployed: per product a ZIP of the icons in every developer format, a cover image, a square thumbnail,
 * a demo video with sound, and a ready-to-paste listing. No database needed; everything comes from the rigs.
 *
 *   npx tsx src/cli/launch-kit.ts <out-dir> [product-slug…]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderFrameSvg, type AssetDefinition } from "@sb/asset";
import { LICENSE_RESTRICTIONS, licenseSummary } from "@sb/commerce";
import { buildPackage, exportMp4, type ExportFormat } from "@sb/export";
import { buildBawal, buildChibi, buildFace, buildGlyph, buildSymbol, BAWAL_SIGNS, CHIBI_CREW_TITLES, CHIBI_NAMES, CHIBI_REACTIONS, chibiCrewMembers, FACE_EXPRESSIONS, GLYPH_PALETTES, GLYPHS, type ChibiCrew, type GlyphPalette } from "@sb/rigs";
import { Resvg } from "@resvg/resvg-js";
import { strToU8, unzipSync, zipSync } from "fflate";

const FORMATS: ExportFormat[] = ["svg", "svg-animated", "png", "lottie", "react", "web-component", "json", "wav"];

interface KitProduct {
  slug: string;
  brand: "Moodicons" | "SonicGlyphs";
  title: string;
  /** Launch-week price in USD (0 = free / pay what you want). */
  price: number;
  pitch: string;
  icons: AssetDefinition[];
  /** Icons shown in the cover, thumbnail and demo video. */
  showcase: AssetDefinition[];
  background: string;
  tags: string[];
  /** A second look of the same product (e.g. SonicGlyphs Tonal on light tiles): extra cover, thumbnail and demo. */
  alt?: { name: string; showcase: AssetDefinition[]; background: string; tile?: string };
}

const both = (f: (style: "flat" | "3d") => AssetDefinition) => [f("flat"), f("3d")];
const crew = (c: ChibiCrew) => chibiCrewMembers(c).flatMap((m) => CHIBI_REACTIONS.flatMap((r) => both((style) => buildChibi({ character: m, reaction: r, style }))));
const crewShow = (c: ChibiCrew, reactions = ["cool", "laughing", "love", "angry", "sleepy", "surprised", "wink", "powerup"]) =>
  chibiCrewMembers(c).slice(0, 8).map((m, i) => buildChibi({ character: m, reaction: reactions[i % reactions.length] as (typeof CHIBI_REACTIONS)[number], style: "3d" }));

const PRODUCTS: KitProduct[] = [
  {
    slug: "moodicons-free-starter",
    brand: "Moodicons",
    title: "Moodicons Free Starter Pack — animated emoji that talk",
    price: 0,
    pitch: "Five animated icons with cute synced sound — try them in your next post, app or site.",
    icons: [...both((style) => buildFace({ expression: "happy", style })), ...both((style) => buildFace({ expression: "love", style })), buildSymbol({ symbol: "heart" })],
    showcase: [buildFace({ expression: "happy", style: "3d" }), buildFace({ expression: "love", style: "3d" }), buildSymbol({ symbol: "heart" })],
    background: "#FFF6E8",
    tags: ["free", "emoji", "animated icons", "lottie", "react"],
  },
  {
    slug: "moodicons-faces",
    brand: "Moodicons",
    title: "Moodicons Faces — 15 animated emoji with cute voices (flat + 3D)",
    price: 7,
    pitch: "Happy “yay!”, a giggling laugh, “mwah!”, “hmph!”, a sleepy “pyuu~”… 15 emoji faces that move and speak, in flat and glossy 3D.",
    icons: FACE_EXPRESSIONS.flatMap((e) => both((style) => buildFace({ expression: e, style }))),
    showcase: (["happy", "laughing", "love", "kiss", "angry", "sleepy", "party", "crying"] as const).map((e) => buildFace({ expression: e, style: "3d" })),
    background: "#FFF6E8",
    tags: ["emoji", "animated emoji", "lottie", "react", "sound", "3d"],
  },
  {
    slug: "chibi-street-crew",
    brand: "Moodicons",
    title: "Chibi Street Crew — 6 original characters × 16 animated reactions with voices",
    price: 12,
    pitch: "Kai, Amara, Mateo, Tala, Priya and Lena: 96 reactions (cool, laughing, in love, shy, sleepy…), each with its own voice, in flat and clay 3D.",
    icons: crew("street"),
    showcase: crewShow("street"),
    background: "#FFF6E8",
    tags: ["chibi", "stickers", "characters", "animated", "lottie", "3d"],
  },
  {
    slug: "chibi-kasanagi",
    brand: "Moodicons",
    title: "Kasanagi: The Seven Paths — 12 chibi heroes & villains with animated reactions",
    price: 15,
    pitch: "Awan, Saliha, Bantug, Aria and the Obsidian Circle: an original Filipino-inspired cast with 16 voiced reactions each, flat and clay 3D.",
    icons: crew("kasanagi"),
    showcase: crewShow("kasanagi"),
    background: "#EEF1F8",
    tags: ["chibi", "anime style", "characters", "philippines", "animated", "3d"],
  },
  {
    slug: "public-signs",
    brand: "Moodicons",
    title: "Public Signs Pack — animated No Smoking, No Littering and more, with sound",
    price: 5,
    pitch: "No Smoking (plus a Designated Smoking Area sign), No Littering, No Spitting, No Urinating in Public and No Firecrackers: animated and wordless, so they work in any language. For posts, barangay and school screens, offices and shops.",
    icons: BAWAL_SIGNS.map((b) => buildBawal({ sign: b })),
    showcase: BAWAL_SIGNS.map((b) => buildBawal({ sign: b })),
    background: "#FFFFFF",
    tags: ["signs", "no smoking", "no littering", "public signs", "animated", "philippines", "bawal"],
  },
  {
    slug: "sonicglyphs-studio",
    brand: "SonicGlyphs",
    title: "SonicGlyphs Studio — 14 icons you can hear (4 colour styles, incl. Tonal)",
    price: 12,
    pitch: "Play, bell, drum, notification, equalizer… UI icons whose motion and sound are designed together, with stereo placement. Three dark studio styles plus Tonal: every icon in its own colour for light interfaces.",
    icons: GLYPHS.flatMap((g) => (Object.keys(GLYPH_PALETTES) as GlyphPalette[]).map((p) => buildGlyph({ glyph: g, palette: p }))),
    showcase: GLYPHS.slice(0, 8).map((g) => buildGlyph({ glyph: g })),
    background: "#0B0B14",
    tags: ["ui icons", "sound design", "animated icons", "lottie", "react", "tonal", "duotone"],
    alt: { name: "tonal", showcase: GLYPHS.slice(0, 8).map((g) => buildGlyph({ glyph: g, palette: "tonal" })), background: "#FFFFFF", tile: "#F3F2EF" },
  },
];

function licenseText(p: KitProduct): string {
  const personal = licenseSummary("personal");
  const commercial = licenseSummary("commercial");
  return `${p.brand} — ${p.title}
License (summary)

Your purchase receipt is your proof of license. The license level is the one you bought:

PERSONAL: ${personal?.summary ?? ""}
${(personal?.allowed ?? []).map((a) => `  • ${a}`).join("\n")}

COMMERCIAL (if you bought the commercial option): ${commercial?.summary ?? ""}
${(commercial?.allowed ?? []).map((a) => `  • ${a}`).join("\n")}

NOT ALLOWED under any license:
${LICENSE_RESTRICTIONS.map((r) => `  • ${r}`).join("\n")}

All characters, artwork, motion and sounds are original works of ${p.brand} (Seven Brands). The sounds are synthesized
by us; no third-party recordings are included.
`;
}

const has3d = (p: KitProduct) => p.icons.some((a) => a.slug.endsWith("-3d"));

function listing(p: KitProduct): string {
  const n = p.icons.length;
  return `# ${p.title}

**Price (launch week):** ${p.price ? `$${p.price} personal · $${p.price * 3} commercial` : "Free (or pay what you want)"}
**Tags:** ${p.tags.join(", ")}

## Description (paste this)

${p.pitch}

**What you get:** ${n} animated icons${has3d(p) ? " (every icon in flat and clay 3D)" : ""}, each with its own synced sound.

**Formats in the download, per icon:**
- Web Component (\`<daos-asset>\`) with sound, hover/tap to play, scroll playback
- React component (.tsx) with sound
- Lottie JSON (works with lottie-web, iOS, Android, Flutter, React Native)
- Animated SVG (no sound) and static SVG
- PNG (64, 256, 512 px)
- Sound loop (WAV) + cue sheet
- Source JSON

Sound respects browser rules (starts after the first tap) and icons honour "reduce motion".

**License:** personal use at this price; commercial use with the commercial option. Full terms in LICENSE.txt.

Made in the Philippines 🇵🇭
`;
}

async function cover(p: Pick<KitProduct, "showcase" | "background"> & { tile?: string }, w: number, h: number, maxCols: number, maxRows: number): Promise<Uint8Array> {
  const icons = p.showcase.slice(0, maxCols * maxRows);
  // Fit the grid to the icons shown, centred: fewer icons get bigger cells instead of an empty half.
  let cols = Math.min(maxCols, icons.length);
  let rows = Math.ceil(icons.length / cols);
  if (rows > maxRows) rows = maxRows;
  if (cols * rows < icons.length) cols = Math.ceil(icons.length / rows);
  const cell = Math.min(w / cols, h / rows) * (rows === 1 ? 0.8 : 1);
  const oy = (h - cell * rows) / 2;
  const tiles = icons
    .map((ad, i) => {
      const inner = renderFrameSvg(ad, ad.a11y.reducedMotionFrame, { title: false, idPrefix: `c${i}` }).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
      const row = Math.floor(i / cols);
      const inRow = Math.min(cols, icons.length - row * cols);
      const x = (w - cell * inRow) / 2 + (i % cols) * cell + cell * 0.08;
      const y = oy + row * cell + cell * 0.08;
      const s = (cell * 0.84) / 64;
      const tile = p.tile ? `<rect x="${x}" y="${y}" width="${cell * 0.84}" height="${cell * 0.84}" rx="${cell * 0.2}" fill="${p.tile}"/>` : "";
      // Icons sit a little smaller inside a tile.
      const pad = p.tile ? cell * 0.84 * 0.18 : 0;
      const si = p.tile ? s * 0.64 : s;
      return `${tile}<g transform="translate(${x + pad} ${y + pad}) scale(${si})">${inner}</g>`;
    })
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${p.background}"/>${tiles}</svg>`;
  return new Resvg(svg).render().asPng();
}

async function reel(p: Pick<KitProduct, "showcase" | "background">, dir: string, name = "demo"): Promise<void> {
  const parts: string[] = [];
  for (const [i, ad] of p.showcase.slice(0, 8).entries()) {
    const loops = Math.max(1, Math.round(1800 / ad.timeline.duration));
    const mp4 = await exportMp4(ad, { size: 720, background: p.background, loops });
    const f = path.join(dir, `part-${i}.mp4`);
    writeFileSync(f, mp4);
    parts.push(f);
  }
  const list = path.join(dir, "parts.txt");
  writeFileSync(list, parts.map((f) => `file '${f}'`).join("\n"));
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", path.join(dir, `${name}.mp4`)]);
  for (const f of [...parts, list]) rmSync(f);
}

async function buildProduct(p: KitProduct, outDir: string) {
  const dir = path.join(outDir, p.slug);
  mkdirSync(dir, { recursive: true });
  const files: Record<string, Uint8Array> = {};
  const lic = licenseText(p);
  for (const ad of p.icons) {
    const pkg = await buildPackage(ad, { brandName: p.brand, formats: FORMATS, licenseText: lic });
    for (const [name, data] of Object.entries(unzipSync(pkg.zip))) if (name !== "LICENSE.txt") files[`${p.slug}/icons/${ad.slug}/${name}`] = data;
  }
  files[`${p.slug}/LICENSE.txt`] = strToU8(lic);
  files[`${p.slug}/README.txt`] = strToU8(`${p.title}\n\n${p.pitch}\n\nEach folder in icons/ is one icon in every format; its README.txt explains the formats.\nQuick start (web): open icons/<icon>/web-component/index.html in a browser and click "Turn sound on".\n`);
  const zip = zipSync(files, { level: 6 });
  writeFileSync(path.join(dir, `${p.slug}.zip`), zip);
  writeFileSync(path.join(dir, "cover-1280x720.png"), await cover(p, 1280, 720, 4, 2));
  writeFileSync(path.join(dir, "thumbnail-600.png"), await cover(p, 600, 600, 2, 2));
  writeFileSync(path.join(dir, "listing.md"), listing(p));
  await reel(p, dir);
  if (p.alt) {
    writeFileSync(path.join(dir, `cover-${p.alt.name}-1280x720.png`), await cover(p.alt, 1280, 720, 4, 2));
    writeFileSync(path.join(dir, `thumbnail-${p.alt.name}-600.png`), await cover(p.alt, 600, 600, 2, 2));
    await reel(p.alt, dir, `demo-${p.alt.name}`);
  }
  console.log(`${p.slug}: ${p.icons.length} icons, zip ${(zip.length / 1e6).toFixed(1)} MB`);
}

const [outDir, ...only] = process.argv.slice(2);
if (!outDir) throw new Error("Usage: launch-kit.ts <out-dir> [product-slug…]");
for (const p of PRODUCTS.filter((x) => !only.length || only.includes(x.slug))) await buildProduct(p, outDir);
console.log("Kit:", readdirSync(outDir).join(", "));
