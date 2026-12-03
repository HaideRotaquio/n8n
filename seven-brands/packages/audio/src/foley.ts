import { applyBiquad, biquad, prng, samples } from "./dsp";
import type { SynthPreset } from "./synth";

/**
 * The Daos Foley Library: "real-world" sounds made by physical modelling instead of recordings.
 *
 * Each sound simulates what happens physically: a contact force (a knuckle, a spoon, a drop) excites the resonant
 * modes of an object (wood, glass, metal, ceramic, plastic), each mode rings and dies away at its own rate, and a
 * small room adds early reflections. Water uses the Minnaert/van den Doel bubble model; paper, zippers and crumples
 * are built from many tiny physical events. Nothing is sampled, so we own every sound outright, and each `seed`
 * gives a slightly different take (like recording the same action again).
 */

const TAU = Math.PI * 2;

export interface Mode {
  /** Frequency in Hz. */
  f: number;
  /** Relative amplitude. */
  a: number;
  /** Decay time constant in seconds. */
  tau: number;
}

interface Material {
  ratios: number[];
  amps: number[];
  taus: number[];
  /** Beating: each mode is split into two slightly detuned modes this many Hz apart (rings like real metal/glass). */
  doublet?: number;
}

/** Mode shapes measured/approximated for common objects (ratios to the lowest mode). */
const MATERIALS = {
  wood: { ratios: [1, 1.92, 2.96, 4.13, 5.61], amps: [1, 0.72, 0.5, 0.33, 0.2], taus: [0.07, 0.045, 0.03, 0.02, 0.012] },
  glass: { ratios: [1, 2.32, 4.25, 6.63], amps: [1, 0.55, 0.3, 0.14], taus: [0.9, 0.45, 0.22, 0.11], doublet: 1.6 },
  metal: { ratios: [1, 2.76, 5.4, 8.93], amps: [1, 0.6, 0.35, 0.18], taus: [1.1, 0.55, 0.28, 0.14], doublet: 2.3 },
  ceramic: { ratios: [1, 1.47, 2.09, 2.95, 3.91], amps: [1, 0.7, 0.55, 0.35, 0.2], taus: [0.22, 0.16, 0.1, 0.07, 0.05], doublet: 0.9 },
  plastic: { ratios: [1, 1.73, 2.61, 3.92], amps: [1, 0.6, 0.4, 0.25], taus: [0.022, 0.016, 0.011, 0.008] },
  coin: { ratios: [1, 1.59, 2.14, 2.65, 3.16], amps: [1, 0.8, 0.6, 0.45, 0.3], taus: [0.55, 0.42, 0.3, 0.22, 0.15], doublet: 3.1 },
  rubber: { ratios: [1, 1.6, 2.4], amps: [1, 0.35, 0.12], taus: [0.035, 0.02, 0.012] },
} satisfies Record<string, Material>;
export type MaterialName = keyof typeof MATERIALS;

/** Mode list for a material at a base frequency; `seed` jitters frequencies/amplitudes slightly like a real object. */
export function materialModes(name: MaterialName, f0: number, decay: number, seed: number): Mode[] {
  const m: Material = MATERIALS[name];
  const r = prng(seed * 7919 + 13);
  const out: Mode[] = [];
  m.ratios.forEach((ratio, i) => {
    const f = f0 * ratio * (1 + (r() - 0.5) * 0.03);
    const a = m.amps[i]! * (0.85 + 0.3 * r());
    const tau = m.taus[i]! * decay;
    if (m.doublet) {
      out.push({ f: f - m.doublet / 2, a: a * 0.55, tau }, { f: f + m.doublet / 2, a: a * 0.45, tau: tau * 0.9 });
    } else out.push({ f, a, tau });
  });
  return out;
}

/**
 * Contact force: a half-sine pulse lasting `ms` (hard contacts are short and bright, soft ones long and dull)
 * plus a little surface roughness noise.
 */
export function contact(sr: number, ms: number, seed: number, roughness = 0.15): Float32Array {
  const n = Math.max(2, Math.round((ms / 1000) * sr));
  const r = prng(seed);
  const out = new Float32Array(n + Math.round(0.004 * sr));
  for (let i = 0; i < n; i++) out[i] = Math.sin((Math.PI * i) / n) + roughness * (r() * 2 - 1);
  for (let i = n; i < out.length; i++) out[i] = roughness * 0.3 * (r() * 2 - 1) * Math.exp(-(i - n) / (0.0008 * sr));
  return out;
}

/** Drives a bank of two-pole resonators (one per mode) with an excitation signal, adding into `out` at `at` seconds. */
export function ring(out: Float32Array, at: number, sr: number, excitation: Float32Array, modes: Mode[], gain = 1): Float32Array {
  const start = Math.round(at * sr);
  for (const m of modes) {
    if (m.f <= 20 || m.f >= sr * 0.45) continue;
    const w = (TAU * m.f) / sr;
    const rr = Math.exp(-1 / (m.tau * sr));
    const a1 = -2 * rr * Math.cos(w);
    const a2 = rr * rr;
    const g = m.a * gain * Math.sin(w);
    let y1 = 0;
    let y2 = 0;
    const end = Math.min(out.length, start + Math.ceil(m.tau * sr * 9));
    for (let i = start; i < end; i++) {
      const k = i - start;
      const x = k < excitation.length ? excitation[k]! : 0;
      const y = g * x - a1 * y1 - a2 * y2;
      y2 = y1;
      y1 = y;
      out[i]! += y;
    }
  }
  return out;
}

/** A struck object: contact + material modes. */
function strike(out: Float32Array, at: number, sr: number, o: { material: MaterialName; f0: number; ms: number; seed: number; decay: number; gain?: number; roughness?: number }) {
  ring(out, at, sr, contact(sr, o.ms, o.seed, o.roughness), materialModes(o.material, o.f0, o.decay, o.seed), o.gain ?? 1);
}

/** Short filtered noise burst (air release, scrape grain, splash). */
function burst(out: Float32Array, at: number, sr: number, o: { ms: number; tau: number; type: "bandpass" | "highpass" | "lowpass"; f: number; q?: number; seed: number; gain: number }) {
  const n = Math.round((o.ms / 1000) * sr);
  if (n < 2) return;
  const r = prng(o.seed);
  const nz = new Float32Array(n);
  for (let i = 0; i < n; i++) nz[i] = (r() * 2 - 1) * Math.exp(-i / (o.tau * sr)) * Math.min(1, i / (0.0003 * sr));
  const f = applyBiquad(nz, biquad(o.type, Math.min(o.f, sr * 0.45), o.q ?? 0.8, sr));
  const start = Math.round(at * sr);
  for (let i = 0; i < n && start + i < out.length; i++) out[start + i]! += f[i]! * o.gain;
}

/** Minnaert bubble (van den Doel model): a decaying sine whose pitch rises as the bubble reaches the surface. */
function bubble(out: Float32Array, at: number, sr: number, f0: number, rise: number, gain: number) {
  const d = 0.043 * f0 + 0.0014 * f0 ** 1.5;
  const sigma = rise * d;
  const start = Math.round(at * sr);
  const n = Math.min(out.length - start, Math.round((6 / d) * sr));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    phase += (TAU * f0 * (1 + sigma * t)) / sr;
    out[start + i]! += gain * Math.sin(phase) * Math.exp(-d * t) * Math.min(1, t / 0.0004);
  }
}

/** Tiny tabletop room: sparse early reflections (lowpassed) so sounds feel recorded in a space, not in a vacuum. */
function room(x: Float32Array, sr: number, seed: number, amount = 0.18): Float32Array {
  const r = prng(seed + 991);
  const taps = Array.from({ length: 28 }, (_, k) => ({ d: Math.round((0.0025 + 0.06 * (k / 28) ** 1.4 + 0.002 * r()) * sr), g: amount * Math.exp(-k / 9) * (r() < 0.5 ? -1 : 1) * (0.6 + 0.4 * r()) }));
  const wet = new Float32Array(x.length);
  for (const t of taps) for (let i = t.d; i < x.length; i++) wet[i]! += x[i - t.d]! * t.g;
  const lp = applyBiquad(wet, biquad("lowpass", 3800, 0.7, sr));
  for (let i = 0; i < x.length; i++) x[i]! += lp[i]!;
  return x;
}

/** Normalizes and gives ringing tails a smooth release over the last 30%, so nothing stops with a click. */
function finish(x: Float32Array): Float32Array {
  const fade = Math.floor(x.length * 0.3);
  for (let i = 0; i < fade; i++) x[x.length - fade + i]! *= Math.cos((Math.PI / 2) * (i / fade)) ** 2;
  let p = 0;
  for (const v of x) p = Math.max(p, Math.abs(v));
  if (p > 0) for (let i = 0; i < x.length; i++) x[i]! *= 0.9 / p;
  return x;
}

export type FoleyCategory = "Taps & knocks" | "Clicks & switches" | "Water & air" | "Paper & cloth" | "Drops & bounces" | "Mouth";

export interface FoleySound extends SynthPreset {
  category: FoleyCategory;
  /** Interface moments this sound suits. */
  goodFor: string;
}

type P = { pitch: number; decay: number; seed: number };
const foley = (id: string, label: string, category: FoleyCategory, description: string, goodFor: string, length: number, render: (p: P, sr: number, out: Float32Array) => void, roomAmount = 0.18): FoleySound => ({
  id: `foley-${id}`,
  label,
  category,
  description,
  goodFor,
  length,
  render: (p, sr) => {
    const out = new Float32Array(samples(length * Math.max(1, p.decay), sr));
    render(p, sr, out);
    return finish(room(out, sr, p.seed, roomAmount));
  },
});

const SOUNDS: FoleySound[] = [
  // Taps & knocks
  foley("knock-wood", "Wood knock", "Taps & knocks", "A knuckle knocking once on a wooden table", "tap, select, drop into place", 0.25, ({ pitch, decay, seed }, sr, o) =>
    {
    strike(o, 0, sr, { material: "wood", f0: 240 * pitch, ms: 0.9, seed, decay, roughness: 0.3 });
    strike(o, 0.0005, sr, { material: "wood", f0: 720 * pitch, ms: 0.5, seed: seed + 5, decay: decay * 0.5, gain: 0.55 });
  }),
  foley("knock-knock", "Knock knock", "Taps & knocks", "Two knocks on a wooden door", "someone's here, new message, join", 0.45, ({ pitch, decay, seed }, sr, o) => {
    for (const [t, k, g] of [[0, 0, 1], [0.17, 1, 0.8]] as const) {
      strike(o, t, sr, { material: "wood", f0: 220 * pitch, ms: 1.0, seed: seed + k, decay, gain: g, roughness: 0.3 });
      strike(o, t + 0.0005, sr, { material: "wood", f0: 640 * pitch, ms: 0.5, seed: seed + 5 + k, decay: decay * 0.5, gain: 0.6 * g });
    }
  }),
  foley("tap-glass", "Glass tap", "Taps & knocks", "A fingernail tapping a drinking glass", "notification, sparkle, success", 1.2, ({ pitch, decay, seed }, sr, o) =>
    strike(o, 0, sr, { material: "glass", f0: 1650 * pitch, ms: 0.25, seed, decay })),
  foley("clink", "Glass clink", "Taps & knocks", "Two glasses clinking: cheers", "celebrate, achievement, purchase done", 1.3, ({ pitch, decay, seed }, sr, o) => {
    strike(o, 0, sr, { material: "glass", f0: 1720 * pitch, ms: 0.2, seed, decay });
    strike(o, 0.002, sr, { material: "glass", f0: 2030 * pitch, ms: 0.2, seed: seed + 3, decay, gain: 0.8 });
  }),
  foley("toast", "Spoon on glass", "Taps & knocks", "A spoon tapping a glass three times for a toast", "announcement, attention please", 1.4, ({ pitch, decay, seed }, sr, o) => {
    [0, 0.16, 0.32].forEach((t, k) => strike(o, t, sr, { material: "glass", f0: 1850 * pitch, ms: 0.12, seed: seed + k, decay, gain: 1 - 0.08 * k }));
  }),
  foley("ping-metal", "Metal ping", "Taps & knocks", "A spoon tapping a small metal bowl", "alert, timer, done", 1.6, ({ pitch, decay, seed }, sr, o) =>
    strike(o, 0, sr, { material: "metal", f0: 1180 * pitch, ms: 0.2, seed, decay })),
  foley("tap-mug", "Mug tap", "Taps & knocks", "A ring tapping a ceramic mug", "soft confirm, coffee break", 0.6, ({ pitch, decay, seed }, sr, o) =>
    strike(o, 0, sr, { material: "ceramic", f0: 1320 * pitch, ms: 0.35, seed, decay })),
  // Clicks & switches
  foley("pen-click", "Pen click", "Clicks & switches", "A ballpoint pen clicked in and out", "toggle, edit mode, ready", 0.22, ({ pitch, decay, seed }, sr, o) => {
    strike(o, 0, sr, { material: "plastic", f0: 2600 * pitch, ms: 0.15, seed, decay, roughness: 0.4 });
    strike(o, 0.001, sr, { material: "metal", f0: 5200 * pitch, ms: 0.1, seed: seed + 1, decay: decay * 0.04, gain: 0.25 });
    strike(o, 0.1, sr, { material: "plastic", f0: 2350 * pitch, ms: 0.15, seed: seed + 2, decay, gain: 0.65, roughness: 0.4 });
  }, 0.1),
  foley("switch", "Light switch", "Clicks & switches", "A wall light switch flicked on", "on/off, dark mode, power", 0.2, ({ pitch, decay, seed }, sr, o) => {
    strike(o, 0, sr, { material: "plastic", f0: 1500 * pitch, ms: 0.2, seed, decay, roughness: 0.35 });
    strike(o, 0.0015, sr, { material: "wood", f0: 330 * pitch, ms: 0.8, seed: seed + 1, decay: decay * 0.5, gain: 0.55 });
  }, 0.12),
  foley("key", "Keyboard key", "Clicks & switches", "A mechanical keyboard key pressed and released", "typing, input, send", 0.18, ({ pitch, decay, seed }, sr, o) => {
    strike(o, 0, sr, { material: "plastic", f0: 3000 * pitch, ms: 0.15, seed, decay, gain: 0.6, roughness: 0.4 });
    strike(o, 0.004, sr, { material: "wood", f0: 420 * pitch, ms: 0.9, seed: seed + 1, decay: decay * 0.45, gain: 0.9 });
    strike(o, 0.075, sr, { material: "plastic", f0: 2700 * pitch, ms: 0.2, seed: seed + 2, decay, gain: 0.35, roughness: 0.4 });
  }, 0.1),
  foley("snap", "Finger snap", "Clicks & switches", "A crisp finger snap", "instant action, magic, apply", 0.2, ({ pitch, decay, seed }, sr, o) => {
    burst(o, 0, sr, { ms: 40, tau: 0.007 * decay, type: "bandpass", f: 2300 * pitch, q: 1.1, seed, gain: 2.2 });
    strike(o, 0, sr, { material: "plastic", f0: 1550 * pitch, ms: 0.1, seed: seed + 1, decay, gain: 0.6, roughness: 0.6 });
    strike(o, 0.002, sr, { material: "rubber", f0: 260 * pitch, ms: 1.5, seed: seed + 2, decay, gain: 0.2 });
  }),
  foley("tick", "Clock tick", "Clicks & switches", "One tick of a small mechanical clock", "loading, countdown, step", 0.12, ({ pitch, decay, seed }, sr, o) => {
    strike(o, 0, sr, { material: "metal", f0: 3400 * pitch, ms: 0.08, seed, decay: decay * 0.03, roughness: 0.5 });
    strike(o, 0.0006, sr, { material: "plastic", f0: 1900 * pitch, ms: 0.12, seed: seed + 1, decay, gain: 0.5 });
  }, 0.12),
  foley("shutter", "Camera shutter", "Clicks & switches", "A real camera shutter: mirror up, shutter, mirror down", "screenshot, capture, save image", 0.2, ({ pitch, decay, seed }, sr, o) => {
    strike(o, 0, sr, { material: "metal", f0: 2100 * pitch, ms: 0.15, seed, decay: decay * 0.05, roughness: 0.6 });
    burst(o, 0.004, sr, { ms: 30, tau: 0.008, type: "bandpass", f: 3500 * pitch, q: 0.9, seed: seed + 1, gain: 0.8 });
    strike(o, 0.085, sr, { material: "metal", f0: 1750 * pitch, ms: 0.2, seed: seed + 2, decay: decay * 0.06, gain: 0.85, roughness: 0.6 });
    strike(o, 0.087, sr, { material: "plastic", f0: 900 * pitch, ms: 0.5, seed: seed + 3, decay, gain: 0.5 });
  }, 0.12),
  // Water & air
  foley("drop", "Water drop", "Water & air", "A single drop falling into water: plip", "new item, refresh, ripple", 0.3, ({ pitch, seed }, sr, o) => {
    burst(o, 0, sr, { ms: 6, tau: 0.0012, type: "highpass", f: 4000, seed, gain: 0.25 });
    bubble(o, 0.004, sr, 950 * pitch * (0.97 + 0.06 * prng(seed)()), 0.55, 1);
  }, 0.25),
  foley("bubbles", "Bubbles", "Water & air", "A few bubbles rising and popping", "thinking, brewing, processing", 0.7, ({ pitch, seed }, sr, o) => {
    const r = prng(seed);
    for (let k = 0; k < 6; k++) bubble(o, 0.02 + k * 0.08 + r() * 0.05, sr, (600 + 900 * r()) * pitch, 0.3 + 0.4 * r(), 0.6 + 0.4 * r());
  }, 0.25),
  foley("cork", "Cork pop", "Water & air", "A cork pulled out of a bottle, with a puff of air", "open, unlock, party", 0.35, ({ pitch, decay, seed }, sr, o) => {
    strike(o, 0, sr, { material: "rubber", f0: 380 * pitch, ms: 0.6, seed, decay: decay * 1.3 });
    ring(o, 0, sr, contact(sr, 0.4, seed + 1, 0.5), [{ f: 760 * pitch, a: 0.5, tau: 0.03 * decay }]);
    burst(o, 0.003, sr, { ms: 120, tau: 0.03 * decay, type: "bandpass", f: 1800 * pitch, q: 0.6, seed: seed + 2, gain: 0.5 });
  }),
  foley("bubble-wrap", "Bubble wrap", "Water & air", "One bubble-wrap bubble popped", "tap to dismiss, satisfying done", 0.15, ({ pitch, decay, seed }, sr, o) => {
    burst(o, 0, sr, { ms: 25, tau: 0.004 * decay, type: "highpass", f: 1200 * pitch, seed, gain: 2 });
    strike(o, 0, sr, { material: "plastic", f0: 950 * pitch, ms: 0.1, seed: seed + 1, decay, gain: 0.6, roughness: 0.8 });
  }, 0.12),
  // Paper & cloth
  foley("page", "Page turn", "Paper & cloth", "A page of a book turned over", "next page, swipe, browse", 0.45, ({ pitch, decay, seed }, sr, o) => {
    const r = prng(seed);
    const len = 0.32 * decay;
    burst(o, 0.02, sr, { ms: len * 1000, tau: len / 2.5, type: "bandpass", f: 2600 * pitch, q: 0.5, seed: seed + 1, gain: 0.25 });
    for (let k = 0; k < 70; k++) {
      const t = len * Math.pow(r(), 0.8);
      const dens = Math.sin((Math.PI * t) / len);
      burst(o, t, sr, { ms: 2 + 4 * r(), tau: 0.0006 + 0.0015 * r(), type: "bandpass", f: (1500 + 5500 * r()) * pitch, q: 1.5 + 2 * r(), seed: seed + 10 + k, gain: 0.9 * dens * (0.3 + r()) });
    }
    burst(o, len * 0.92, sr, { ms: 20, tau: 0.006, type: "lowpass", f: 900 * pitch, seed: seed + 3, gain: 0.7 });
  }),
  foley("crumple", "Paper crumple", "Paper & cloth", "A sheet of paper crumpled into a ball", "delete, discard, trash", 0.65, ({ pitch, decay, seed }, sr, o) => {
    const r = prng(seed);
    const len = 0.55 * decay;
    for (let c = 0; c < 9; c++) {
      const t0 = (c / 9) * len + 0.02 * r();
      const cluster = 6 + Math.floor(12 * r());
      for (let k = 0; k < cluster; k++) burst(o, t0 + 0.035 * r() ** 2, sr, { ms: 2 + 6 * r(), tau: 0.0005 + 0.002 * r(), type: "bandpass", f: (900 + 6000 * r()) * pitch, q: 1 + 3 * r(), seed: seed + c * 50 + k, gain: 0.5 + r() });
    }
  }),
  foley("zipper", "Zipper", "Paper & cloth", "A zipper pulled closed", "close, pack, collapse", 0.45, ({ pitch, decay, seed }, sr, o) => {
    const r = prng(seed);
    let t = 0;
    const len = 0.36 * decay;
    for (let k = 0; t < len; k++) {
      const p = t / len;
      ring(o, t, sr, contact(sr, 0.08, seed + k, 0.8), [{ f: (3000 + 900 * p + 300 * r()) * pitch, a: 0.6, tau: 0.003 }, { f: (1300 + 200 * r()) * pitch, a: 0.35, tau: 0.004 }], Math.sin(Math.PI * Math.min(1, p * 1.2)) * (0.7 + 0.3 * r()));
      t += 0.0095 - 0.004 * p + 0.0015 * r();
    }
  }, 0.12),
  foley("swish", "Swish", "Paper & cloth", "A thin stick swished through the air", "swipe away, fast move, slice", 0.3, ({ pitch, decay, seed }, sr, o) => {
    const n = Math.min(o.length, samples(0.24 * decay, sr));
    const r = prng(seed);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    let c = biquad("bandpass", 800, 3, sr);
    for (let i = 0; i < n; i++) {
      const p = i / n;
      const doppler = 1 + 0.6 * Math.tanh((p - 0.5) * -6);
      if (i % 32 === 0) c = biquad("bandpass", 1400 * pitch * doppler, 3, sr);
      const xi = r() * 2 - 1;
      const y = c.b0 * xi + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
      x2 = x1; x1 = xi; y2 = y1; y1 = y;
      o[i]! += y * Math.exp(-((p - 0.5) ** 2) / 0.02);
    }
  }, 0.1),
  // Drops & bounces
  foley("coin", "Coin drop", "Drops & bounces", "A coin dropped on a table, bouncing to rest", "money, payment, reward", 1.1, ({ pitch, decay, seed }, sr, o) => {
    const times = [0, 0.13, 0.22, 0.28, 0.32, 0.345, 0.36];
    times.forEach((t, k) => strike(o, t, sr, { material: "coin", f0: 2550 * pitch, ms: 0.12, seed: seed + k, decay: decay * (k === times.length - 1 ? 1 : 0.35), gain: 1 - 0.12 * k }));
  }),
  foley("ball", "Ball bounce", "Drops & bounces", "A rubber ball bouncing on a wooden floor", "bounce, playful, game", 0.9, ({ pitch, decay, seed }, sr, o) => {
    let t = 0, gap = 0.3, g = 1;
    for (let k = 0; k < 6; k++) {
      strike(o, t, sr, { material: "rubber", f0: 290 * pitch, ms: 2.2, seed: seed + k, decay, gain: g });
      strike(o, t, sr, { material: "wood", f0: 380 * pitch, ms: 1.2, seed: seed + 20 + k, decay: decay * 0.6, gain: 0.55 * g });
      t += gap; gap *= 0.62; g *= 0.68;
    }
  }),
  foley("thud", "Soft thud", "Drops & bounces", "A book set down on a table", "save, land, place", 0.3, ({ pitch, decay, seed }, sr, o) => {
    strike(o, 0, sr, { material: "wood", f0: 120 * pitch, ms: 3.5, seed, decay: decay * 0.9, roughness: 0.3, gain: 0.3 });
    strike(o, 0.001, sr, { material: "wood", f0: 330 * pitch, ms: 1.5, seed: seed + 2, decay: decay * 0.7, gain: 0.6 });
    burst(o, 0, sr, { ms: 50, tau: 0.008, type: "bandpass", f: 1500 * pitch, q: 0.7, seed: seed + 1, gain: 0.6 });
  }),
  // Mouth
  foley("kiss", "Kiss", "Mouth", "A light kiss: lips parting with a little smack", "love, like, favourite", 0.25, ({ pitch, decay, seed }, sr, o) => {
    ring(o, 0.01, sr, contact(sr, 0.5, seed, 0.7), [{ f: 1100 * pitch, a: 1, tau: 0.008 * decay }, { f: 2300 * pitch, a: 0.4, tau: 0.005 * decay }]);
    burst(o, 0.008, sr, { ms: 60, tau: 0.015, type: "bandpass", f: 3000 * pitch, q: 0.7, seed: seed + 1, gain: 0.35 });
  }, 0.1),
  foley("tongue-click", "Tongue click", "Mouth", "A tongue click: tok!", "nope, wrong, error (friendly)", 0.18, ({ pitch, decay, seed }, sr, o) => {
    ring(o, 0, sr, contact(sr, 0.25, seed, 0.3), [{ f: 1050 * pitch, a: 1, tau: 0.012 * decay }, { f: 1900 * pitch, a: 0.45, tau: 0.006 * decay }, { f: 450 * pitch, a: 0.4, tau: 0.01 * decay }]);
  }, 0.12),
];

export const FOLEY_SOUNDS: readonly FoleySound[] = SOUNDS;
export const FOLEY_CATEGORIES: readonly FoleyCategory[] = ["Taps & knocks", "Clicks & switches", "Water & air", "Paper & cloth", "Drops & bounces", "Mouth"];
export const FOLEY_PRESETS: Record<string, SynthPreset> = Object.fromEntries(SOUNDS.map((s) => [s.id, s]));
