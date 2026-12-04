import { applyBiquad, biquad, mix, type MixCue, panGains } from "./dsp";

/**
 * 3D ("spatial") sound for headphones: places a mono sound around the listener.
 *
 * `az` is the direction in degrees (0 in front, 90 right, −90 left, ±180 behind), `el` the height (90 straight up,
 * −90 below) and `dist` the distance in metres (1 m is the reference loudness).
 *
 * The head model follows Brown & Duda's structural HRTF: each ear hears the sound slightly later and duller the more
 * the head is in the way (interaural time difference + head-shadow filter), a pinna notch that moves with height,
 * a softer top end for sounds behind, and distance as inverse-distance loudness plus air absorption. The web player
 * uses the browser's measured HRTF (PannerNode "HRTF") with the same coordinates and distance law.
 */
export interface Space {
  az: number;
  el?: number;
  dist?: number;
}

const HEAD_RADIUS = 0.0875; // m
const SPEED_OF_SOUND = 343; // m/s
const DEG = Math.PI / 180;

/** Unit vector to the source: x right, y up, z front. */
export function spaceVector(s: Space): [number, number, number] {
  const az = s.az * DEG;
  const el = (s.el ?? 0) * DEG;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}

/** Inverse-distance gain with a 1 m reference (the Web Audio "inverse" model with refDistance 1, rolloff 1). */
export function distanceGain(dist = 1): number {
  return 1 / Math.max(1, dist);
}

/** Air absorption: high frequencies fade with distance. */
export function airCutoff(dist = 1): number {
  return Math.min(20_000, 20_000 / (1 + 0.15 * Math.max(0, dist - 1)));
}

/** Delay in seconds for an ear at angle `theta` (radians) from the source (Brown & Duda), offset to stay ≥ 0. */
function earDelay(theta: number): number {
  const ac = HEAD_RADIUS / SPEED_OF_SOUND;
  const t = theta < Math.PI / 2 ? -ac * Math.cos(theta) : ac * (theta - Math.PI / 2);
  return ac + t;
}

/** One-pole/one-zero head-shadow filter: highs boosted on the near side (up to +6 dB), cut in the shadow. */
function headShadow(x: Float32Array, theta: number, sr: number): Float32Array {
  const thetaMin = (150 * Math.PI) / 180;
  const alphaMin = 0.1;
  const alpha = 1 + alphaMin / 2 + (1 - alphaMin / 2) * Math.cos((theta / thetaMin) * Math.PI);
  const beta = (2 * SPEED_OF_SOUND) / HEAD_RADIUS;
  const K = 2 * sr;
  const b0 = (alpha * K + beta) / (K + beta);
  const b1 = (beta - alpha * K) / (K + beta);
  const a1 = (beta - K) / (K + beta);
  const out = new Float32Array(x.length);
  let x1 = 0, y1 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i]! + b1 * x1 - a1 * y1;
    x1 = x[i]!;
    y1 = y;
    out[i] = y;
  }
  return out;
}

function fractionalDelay(x: Float32Array, delaySamples: number, length: number): Float32Array {
  const out = new Float32Array(length);
  const d = Math.floor(delaySamples);
  const f = delaySamples - d;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    if (i + d < length) out[i + d]! += v * (1 - f);
    if (i + d + 1 < length) out[i + d + 1]! += v * f;
  }
  return out;
}

/** Renders a mono sound at a position as a [left, right] pair (slightly longer than the input, for the ear delay). */
export function spatialize(mono: Float32Array, sr: number, s: Space): [Float32Array, Float32Array] {
  const [vx, , vz] = spaceVector(s);
  const el = Math.max(-90, Math.min(90, s.el ?? 0));
  const dist = Math.max(0.1, s.dist ?? 1);
  // Shared colouring: pinna notch rising with height, softer highs from behind, air absorption, distance loudness.
  let x: Float32Array = applyBiquad(mono, biquad("peaking", 7000 + 3500 * (el / 90), 2, sr, -9));
  if (vz < 0) x = applyBiquad(x, biquad("highshelf", 3000, 0.7, sr, -6 * -vz));
  if (el > 0) x = applyBiquad(x, biquad("highshelf", 5000, 0.7, sr, 3 * (el / 90)));
  if (dist > 1) x = applyBiquad(x, biquad("lowpass", airCutoff(dist), 0.7, sr));
  const g = distanceGain(dist);
  const length = mono.length + Math.ceil(((2 * HEAD_RADIUS) / SPEED_OF_SOUND) * sr * 1.6) + 2;
  const ears = ([-1, 1] as const).map((side) => {
    const theta = Math.acos(Math.max(-1, Math.min(1, side * vx))); // angle between source and this ear's axis
    const shaded = headShadow(x, theta, sr);
    for (let i = 0; i < shaded.length; i++) shaded[i]! *= g * Math.SQRT1_2;
    return fractionalDelay(shaded, earDelay(theta) * sr, length);
  });
  return [ears[0]!, ears[1]!];
}

export type PlacedCue = MixCue & { pan?: number; space?: Space };

/** Mixes cues into stereo: `space` cues through the head model, others with the equal-power `pan`. */
export function mixPlaced(cues: readonly PlacedCue[], durationSec: number, sampleRate: number): [Float32Array, Float32Array] {
  const left: MixCue[] = [];
  const right: MixCue[] = [];
  for (const c of cues) {
    if (c.space) {
      const [l, r] = spatialize(c.buffer, sampleRate, c.space);
      left.push({ buffer: l, at: c.at, gain: c.gain });
      right.push({ buffer: r, at: c.at, gain: c.gain });
    } else {
      const [gl, gr] = panGains(c.pan ?? 0);
      left.push({ ...c, gain: c.gain * gl });
      right.push({ ...c, gain: c.gain * gr });
    }
  }
  return [mix(left, durationSec, sampleRate), mix(right, durationSec, sampleRate)];
}
