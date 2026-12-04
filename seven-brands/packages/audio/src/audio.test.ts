import { describe, expect, it } from "vitest";
import {
  spatialize,
  mixPlaced,
  applyBiquad,
  biquad,
  FOLEY_CATEGORIES,
  FOLEY_SOUNDS,
  dbfs,
  decodeWav,
  encodeWav,
  integratedLoudness,
  mix,
  normalize,
  parseSynthRef,
  peak,
  PRESET_IDS,
  renderPreset,
} from "./index";

const SR = 48_000;

function sine(freq: number, seconds: number, amp: number) {
  const x = new Float32Array(seconds * SR);
  for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR);
  return x;
}

describe("loudness (BS.1770)", () => {
  it("matches the BS.1770 reference: 0 dBFS 1 kHz sine = -3.01 LUFS", () => {
    // Reference: a 0 dBFS 1 kHz sine reads −3.01 LUFS; scaling by −20 dB gives −23.01.
    expect(integratedLoudness(sine(1000, 3, 1), SR)).toBeCloseTo(-3.01, 1);
    expect(integratedLoudness(sine(1000, 3, 0.1), SR)).toBeCloseTo(-23.01, 1);
  });
  it("silence is -Infinity", () => {
    expect(integratedLoudness(new Float32Array(SR), SR)).toBe(-Infinity);
  });
});

describe("normalize", () => {
  it("hits the loudness target when the peak allows it", () => {
    const x = sine(1000, 2, 0.05);
    const r = normalize(x, SR, -16, -1);
    expect(r.limitedByPeak).toBe(false);
    expect(r.loudness).toBeCloseTo(-16, 1);
  });
  it("never exceeds the peak ceiling", () => {
    const x = renderPreset("click");
    const r = normalize(x, SR, -6, -1);
    expect(dbfs(peak(x))).toBeLessThanOrEqual(-0.99);
    expect(r.limitedByPeak).toBe(true);
  });
});

describe("synth presets", () => {
  it.each(PRESET_IDS)("%s renders audible, finite, bounded audio", (id) => {
    const x = renderPreset(id);
    expect(x.length).toBeGreaterThan(SR * 0.02);
    expect(x.every(Number.isFinite)).toBe(true);
    const p = peak(x);
    expect(p).toBeGreaterThan(0.01);
    expect(p).toBeLessThan(4);
    // starts and ends at silence (no clicks)
    expect(Math.abs(x[0]!)).toBeLessThan(1e-3);
    expect(Math.abs(x.at(-1)!)).toBeLessThan(1e-3);
  });
  it("is deterministic", () => {
    expect(renderPreset("whoosh", { seed: 7 })).toEqual(renderPreset("whoosh", { seed: 7 }));
    expect(renderPreset("whoosh", { seed: 7 })).not.toEqual(renderPreset("whoosh", { seed: 8 }));
  });
  it("pitch param changes the sound and is clamped", () => {
    expect(renderPreset("pop", { pitch: 2 })).not.toEqual(renderPreset("pop"));
    expect(() => renderPreset("pop", { pitch: 1e9 })).not.toThrow();
    expect(() => renderPreset("nope")).toThrow();
  });
  it("parses synth refs", () => {
    expect(parseSynthRef("synth:chime")).toBe("chime");
    expect(parseSynthRef("synth:unknown")).toBeNull();
    expect(parseSynthRef("snd_x")).toBeNull();
  });
});

describe("mix", () => {
  it("places cues at the right sample", () => {
    const click = new Float32Array([1, 1, 1]);
    const out = mix([{ buffer: click, at: 0.5, gain: 0.5 }], 1, 1000);
    expect(out.length).toBe(1000);
    expect(out[500]).toBeCloseTo(0.5);
    expect(out[499]).toBe(0);
  });
  it("cuts sounds that run past the end", () => {
    const out = mix([{ buffer: new Float32Array(500).fill(1), at: 0.9, gain: 1 }], 1, 1000);
    expect(out.length).toBe(1000);
  });
});

describe("wav", () => {
  it("round-trips mono and stereo within 16-bit precision", () => {
    const a = renderPreset("chime");
    const b = renderPreset("pop");
    const stereo = [a.slice(0, 1000), a.slice(1000, 2000)];
    for (const chans of [[b], stereo]) {
      const dec = decodeWav(encodeWav(chans, SR));
      expect(dec.sampleRate).toBe(SR);
      expect(dec.channels.length).toBe(chans.length);
      for (let c = 0; c < chans.length; c++) {
        for (let i = 0; i < chans[c]!.length; i += 97) {
          expect(dec.channels[c]![i]).toBeCloseTo(Math.max(-1, Math.min(1, chans[c]![i]!)), 3);
        }
      }
    }
  });
  it("rejects non-WAV data", () => {
    expect(() => decodeWav(new Uint8Array(100))).toThrow();
  });
});

describe("stored sounds", async () => {
  const { prepareStoredSound, loadStoredSound, encodeWav, integratedLoudness } = await import("./index");
  const tone = (sec: number, sr: number, amp = 0.1) => Float32Array.from({ length: Math.round(sec * sr) }, (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / sr));
  it("mixes to mono, resamples to 48 kHz and normalizes to −16 LUFS", () => {
    const l = tone(1, 44_100);
    const p = prepareStoredSound(encodeWav([l, l], 44_100));
    expect(p.sampleRate).toBe(48_000);
    expect(p.durationMs).toBe(1000);
    expect(p.loudnessLufs!).toBeGreaterThan(-16.6);
    expect(p.loudnessLufs!).toBeLessThan(-15.4);
    expect(p.peakDbfs).toBeLessThanOrEqual(-1 + 1e-6);
    const back = loadStoredSound(p.wav);
    expect(back.length).toBe(48_000);
    expect(Math.abs(integratedLoudness(back, 48_000) - p.loudnessLufs!)).toBeLessThan(0.2);
  });
  it("rejects silence, overlong files and non-WAV data", () => {
    expect(() => prepareStoredSound(encodeWav([new Float32Array(48_000)], 48_000))).toThrow(/silent/);
    expect(() => prepareStoredSound(encodeWav([tone(11, 8000)], 8000))).toThrow(/at most 10 seconds/);
    expect(() => prepareStoredSound(new TextEncoder().encode("not a wav file at all, sorry; definitely not RIFF data"))).toThrow(/Not a WAV/);
  });
});

describe("stereo panning", async () => {
  const { panGains, mixStereo, integratedLoudness, integratedLoudnessChannels, normalizeChannels } = await import("./index");
  const tone = Float32Array.from({ length: 48_000 }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 440 * i) / 48_000));
  it("uses an equal-power pan law", () => {
    const [l, r] = panGains(-1);
    expect(l).toBeCloseTo(1);
    expect(r).toBeCloseTo(0);
    const [cl, cr] = panGains(0);
    expect(cl * cl + cr * cr).toBeCloseTo(1);
    expect(cl).toBeCloseTo(cr);
    expect(panGains(5)).toEqual(panGains(1));
  });
  it("places sounds left/right and measures a centred mix like mono", () => {
    const [L, R] = mixStereo([{ buffer: tone, at: 0, gain: 1, pan: 1 }], 1, 48_000);
    expect(Math.max(...L.map(Math.abs))).toBeLessThan(1e-6);
    expect(Math.max(...R.map(Math.abs))).toBeGreaterThan(0.19);
    const [cl, cr] = mixStereo([{ buffer: tone, at: 0, gain: 1, pan: 0 }], 1, 48_000);
    expect(integratedLoudnessChannels([cl, cr], 48_000)).toBeCloseTo(integratedLoudness(tone, 48_000), 1);
    const n = normalizeChannels([cl, cr], 48_000);
    expect(n.loudness).toBeCloseTo(-16, 0);
    expect(n.peakDbfs).toBeLessThanOrEqual(-1 + 1e-6);
  });
});

describe("foley library (physically modelled real-world sounds)", () => {
  const sr = 48_000;
  const energyAbove = (x: Float32Array, hz: number) => {
    const hp = applyBiquad(x, biquad("highpass", hz, 0.7, sr));
    let a = 0, b = 0;
    for (let i = 0; i < x.length; i++) { a += hp[i]! ** 2; b += x[i]! ** 2; }
    return a / b;
  };
  it("has sounds in every category, each registered as a synth preset", () => {
    expect(FOLEY_SOUNDS.length).toBeGreaterThanOrEqual(24);
    for (const c of FOLEY_CATEGORIES) expect(FOLEY_SOUNDS.some((s) => s.category === c), c).toBe(true);
    for (const s of FOLEY_SOUNDS) expect(parseSynthRef(`synth:${s.id}`)).toBe(s.id);
  });
  it.each(FOLEY_SOUNDS.map((s) => s.id))("%s is short, phone-audible, ends smoothly and varies per take", (id) => {
    const x = renderPreset(id, { seed: 1 }, sr);
    expect(x.length / sr).toBeLessThanOrEqual(2);
    expect(energyAbove(x, 200)).toBeGreaterThan(0.3); // phone and laptop speakers can't play much below 200 Hz
    const tail = x.subarray(x.length - Math.round(0.002 * sr));
    expect(Math.max(...Array.from(tail, Math.abs))).toBeLessThan(0.01);
    const y = renderPreset(id, { seed: 2 }, sr);
    expect(y).not.toEqual(x);
  });
});

describe("spatial (3D) sound", () => {
  const sr = 48_000;
  const click = renderPreset("foley-tap-mug", { seed: 1 }, sr);
  const energy = (x: Float32Array) => x.reduce((a, v) => a + v * v, 0);
  const onset = (x: Float32Array) => x.findIndex((v) => Math.abs(v) > 1e-4);
  const highs = (x: Float32Array) => energy(applyBiquad(x, biquad("highpass", 4000, 0.7, sr)));

  it("a sound in front is the same in both ears", () => {
    const [l, r] = spatialize(click, sr, { az: 0 });
    expect(energy(l)).toBeCloseTo(energy(r), 6);
    expect(onset(l)).toBe(onset(r));
  });
  it("a sound on the right reaches the right ear first and louder (and the opposite on the left)", () => {
    const [l, r] = spatialize(click, sr, { az: 90 });
    expect(energy(r)).toBeGreaterThan(energy(l) * 2);
    const itd = (onset(l) - onset(r)) / sr;
    expect(itd).toBeGreaterThan(0.0004);
    expect(itd).toBeLessThan(0.0008);
    const [l2, r2] = spatialize(click, sr, { az: -90 });
    expect(energy(l2)).toBeGreaterThan(energy(r2) * 2);
  });
  it("behind sounds duller than in front, farther sounds quieter and duller, height changes the tone", () => {
    const sum = (s: { az: number; el?: number; dist?: number }) => { const [l, r] = spatialize(click, sr, s); return l.map((v, i) => v + r[i]!); };
    const front = sum({ az: 30 });
    const back = sum({ az: 150 });
    expect(highs(back) / energy(back)).toBeLessThan(highs(front) / energy(front));
    const far = sum({ az: 30, dist: 8 });
    expect(energy(far)).toBeLessThan(energy(front) / 20);
    expect(highs(far) / energy(far)).toBeLessThan(highs(front) / energy(front));
    expect(sum({ az: 0, el: 60 })).not.toEqual(sum({ az: 0, el: -40 }));
  });
  it("mixes placed and panned cues into stereo", () => {
    const [l, r] = mixPlaced([{ buffer: click, at: 0, gain: 1, space: { az: 90 } }, { buffer: click, at: 0.7, gain: 1, pan: -1 }], 1.4, sr);
    expect(energy(r.subarray(0, 0.7 * sr))).toBeGreaterThan(energy(l.subarray(0, 0.7 * sr)));
    expect(energy(l.subarray(0.7 * sr))).toBeGreaterThan(energy(r.subarray(0.7 * sr)) * 100);
  });
});
