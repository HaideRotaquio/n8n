# SonicGlyphs Sound Library (foley)

Our own "real-world" sounds, made by **physical modelling** in `packages/audio/src/foley.ts`: no recordings, no
third-party samples, so we own them outright and they cost nothing to make.

How it works:
- **Struck objects** (knocks, taps, clicks, coins): a contact force (short for hard things like a spoon or nail,
  longer for a knuckle or a ball) excites the resonant modes of a material (wood, glass, metal, ceramic, plastic,
  coin, rubber). Each mode rings and fades at its own rate; metal and glass modes are split in two slightly
  detuned copies so they shimmer like the real thing.
- **Water**: the Minnaert/van den Doel bubble model (a ringing bubble whose pitch rises as it reaches the surface).
- **Paper, crumples, zippers**: many tiny physical events (crackles, teeth) with the right density and timing.
- **Room**: sparse early reflections so a sound feels recorded on a table, not in a vacuum.
- Each `seed` is a new take (small changes in pitch, strength, texture), like recording the action again.

Every sound is a synth preset `synth:foley-<name>`, so icons can use it like any other sound. Tests check that
each one is under 2 s, has at least 30% of its energy above 200 Hz (so phone speakers play it), ends smoothly,
and changes from take to take.

## Free download (lead magnet)

    cd services/worker && npx tsx src/cli/sound-library.ts <outDir>

Writes `sonicglyphs-free-sound-library/` with the ZIP (26 sounds × 3 takes, 48 kHz 16-bit WAV, −16 LUFS),
README, LICENSE (free for personal and commercial use; no reselling the sounds themselves), a `sounds.json`
manifest and a `listing.md` to paste into the shop. Offer it free with email capture.
