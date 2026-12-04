# Spatial (3D) sound

A sound cue can sit anywhere around the listener instead of just left/right:

```json
{ "id": "ding", "sound": "synth:bell", "marker": "ding", "space": { "az": 0, "el": 55, "dist": 1 } }
```

- `az`: direction in degrees: 0 front, 90 right, −90 left, ±180 behind.
- `el`: height in degrees: 90 straight up, −90 below (default 0).
- `dist`: metres, 0.25–20 (default 1). Loudness falls as 1/distance past 1 m, and far sounds lose their highs.
- A cue has `space` **or** `pan`/`panFrom`, not both.

It works best on headphones; on speakers it still leans left/right.

## Where it plays

| Where | How |
|---|---|
| Web player, React, web component | The browser's measured HRTF (`PannerNode`, `panningModel: "HRTF"`), same coordinates and distance law |
| Exports (WAV, video, Flutter, React Native) | Our head model renders a stereo track (`packages/audio/src/spatial.ts`): ear time difference, head shadow, a height-dependent pinna notch, softer highs from behind, distance loudness and air absorption (Brown & Duda structural model). Native apps get it automatically because they play the pre-mixed track |
| Lottie | Unchanged (Lottie carries no sound) |

## SonicGlyphs spatial

`buildGlyph({ glyph, palette, spatial: true })` gives each glyph's sound a home that matches its motion
(`GLYPH_SPACE`): the bell overhead, the speaker's waves to the right, the drum low in front, the notification badge
top-right, mute far away. Slugs end in `-spatial`, tags include `spatial` and `3d-sound`.

Tests: `packages/audio` (front is balanced; right is louder and 0.4–0.8 ms earlier in the right ear; behind and far
are duller; height changes the tone), `packages/export` (a placed cue exports a stereo track leaning that way),
`packages/rigs` (every spatial glyph passes QA).
