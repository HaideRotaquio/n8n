/**
 * Builds the free SonicGlyphs Sound Library: every foley sound in three takes, as 48 kHz WAV files normalized for
 * interface use (−16 LUFS, −1 dBFS ceiling), plus a license, a manifest, a shop listing and a listening page.
 *
 *   npx tsx src/cli/sound-library.ts <outDir>
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { encodeWav, FOLEY_CATEGORIES, FOLEY_SOUNDS, normalize, renderPreset } from "@sb/audio";
import { strToU8, zipSync } from "fflate";

const SR = 48_000;
const TAKES = 3;
const NAME = "SonicGlyphs Free Sound Library";
const slugify = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const LICENSE = `${NAME} — License

These sounds were made from scratch by SonicGlyphs with physical modelling (no recordings or third-party samples).

You MAY, free of charge:
- use them in apps, websites, games, videos, streams, podcasts and presentations, personal or commercial;
- edit, trim, pitch, layer and mix them;
- ship them inside your product, including products you sell.

You may NOT:
- sell, share or upload the sounds on their own or as a sound pack/library (on marketplaces, asset stores or
  free sound sites), whether edited or not;
- claim you made them, or register them with a content-ID system.

Credit is appreciated but not required: "Sounds by SonicGlyphs".
The sounds are provided as is, without warranty.
`;

function main() {
  const out = process.argv[2];
  if (!out) throw new Error("usage: sound-library.ts <outDir>");
  const dir = path.join(out, "sonicglyphs-free-sound-library");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });

  const files: Record<string, Uint8Array> = {};
  const manifest: { id: string; name: string; category: string; description: string; goodFor: string; files: string[]; seconds: number }[] = [];
  const preview: { name: string; category: string; description: string; goodFor: string; wav: string }[] = [];
  for (const s of FOLEY_SOUNDS) {
    const base = s.id.replace(/^foley-/, "");
    const names: string[] = [];
    let seconds = 0;
    for (let take = 1; take <= TAKES; take++) {
      const x = renderPreset(s.id, { seed: take }, SR);
      normalize(x, SR, -16, -1);
      const wav = encodeWav([x], SR);
      const file = `${slugify(s.category)}/${base}-${take}.wav`;
      files[file] = wav;
      names.push(file);
      seconds = x.length / SR;
      if (take === 1) preview.push({ name: s.label, category: s.category, description: s.description, goodFor: s.goodFor, wav: Buffer.from(wav).toString("base64") });
    }
    manifest.push({ id: s.id, name: s.label, category: s.category, description: s.description, goodFor: s.goodFor, files: names, seconds: Math.round(seconds * 100) / 100 });
  }

  const readme = [
    `# ${NAME}`,
    "",
    `${FOLEY_SOUNDS.length} short, crisp interface sounds × ${TAKES} takes each (${FOLEY_SOUNDS.length * TAKES} WAV files, 48 kHz, 16-bit, mono, normalized to −16 LUFS).`,
    "Every sound simulates a real object (wood, glass, metal, paper, water) instead of a synth beep. Takes differ",
    "slightly, like recording the same action again, so repeated clicks don't sound robotic: pick one at random.",
    "",
    ...FOLEY_CATEGORIES.flatMap((c) => [`## ${c}`, "", "| Sound | What it is | Good for |", "|---|---|---|", ...FOLEY_SOUNDS.filter((s) => s.category === c).map((s) => `| ${s.label} (\`${s.id.replace(/^foley-/, "")}-1..${TAKES}.wav\`) | ${s.description} | ${s.goodFor} |`), ""]),
    "## Want them animated?",
    "",
    "SonicGlyphs and Moodicons are animated icons with these kinds of sounds timed to the motion, for websites, React,",
    "Lottie, Flutter and React Native.",
    "",
    "License: see LICENSE.txt (free for personal and commercial use; don't resell the sounds themselves).",
    "",
  ].join("\n");
  files["README.md"] = strToU8(readme);
  files["LICENSE.txt"] = strToU8(LICENSE);
  files["sounds.json"] = strToU8(JSON.stringify(manifest, null, 2));

  const zip = zipSync(files, { level: 9 });
  writeFileSync(path.join(dir, "sonicglyphs-free-sound-library.zip"), zip);
  writeFileSync(path.join(dir, "README.md"), readme);
  writeFileSync(path.join(dir, "preview.json"), JSON.stringify(preview));
  writeFileSync(
    path.join(dir, "listing.md"),
    [
      `# ${NAME}`,
      "",
      "**Price:** Free (or pay what you want). Ask for the buyer's email.",
      "",
      "**Description to paste:**",
      "",
      `${FOLEY_SOUNDS.length} free UI sounds that sound like real things, not beeps: a knock on wood, a glass clink, a pen click,`,
      "a water drop, a page turn, a zipper, a coin drop, a cork pop and more.",
      "",
      `- ${FOLEY_SOUNDS.length * TAKES} WAV files: every sound in ${TAKES} slightly different takes, so repeated taps feel natural`,
      "- Short and crisp, normalized and ready for apps, websites, games and videos",
      "- Free for personal and commercial projects (just don't resell the sounds themselves)",
      "- Made from scratch by SonicGlyphs: no stock recordings",
      "",
      "Want icons that move with these kinds of sounds? See the SonicGlyphs and Moodicons packs.",
      "",
      "**Tags:** ui sounds, sound effects, free sfx, app sounds, foley, notification sound, click sound",
      "",
    ].join("\n"),
  );
  console.log(`${FOLEY_SOUNDS.length} sounds × ${TAKES} takes, zip ${(zip.length / 1e6).toFixed(2)} MB → ${dir}`);
}

main();
