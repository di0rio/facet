// The sky over a new chat: an aurora in pixels, in the agent's colours. Pure, so it can be tested
// and drawn without a page.

export type Rgb = [number, number, number];

/** Screen pixels per sky pixel: about the pets' own, so both look drawn by the same hand. */
export const CELL = 3;

// Ordered dithering (Bayer, 8x8): the light is made of more or fewer pixels, not of a blur.
const BAYER = (() => {
  let m = [[0]];
  while (m.length < 8) {
    const n = m.length;
    m = Array.from({ length: n * 2 }, (_, y) =>
      Array.from({ length: n * 2 }, (_, x) => m[y % n][x % n] * 4 + [0, 2, 3, 1][(y >= n ? 2 : 0) + (x >= n ? 1 : 0)]),
    );
  }
  return m.map((row) => row.map((v) => (v + 0.5) / 64));
})();

// Each of the two below takes a column and gives its light by height: the waves only change from one
// column to the next, and worked out for every pixel they made resizing a big window stutter.

/** A curtain: bright along its lower hem, thinning out upwards. `u` and `v` go from 0 to 1. */
function curtain(u: number, seed: number, low: number) {
  const hem = low + 0.17 * Math.sin(u * 5.2 + seed) + 0.07 * Math.sin(u * 12.7 - seed * 1.9);
  const folds = 0.72 + 0.28 * Math.sin(u * 46 + 5 * Math.sin(u * 6 + seed));
  return (v: number) => folds * (v < hem ? Math.exp((v - hem) * 3.4) : Math.exp((hem - v) * 17));
}

/** The colour at `t` (0 to 1) along the list. */
function along(inks: Rgb[], t: number): Rgb {
  const at = Math.min(1, Math.max(0, t)) * (inks.length - 1);
  const i = Math.min(inks.length - 2, Math.floor(at));
  if (i < 0) return inks[0];
  return inks[i].map((c, k) => c + (inks[i + 1][k] - c) * (at - i)) as Rgb;
}

/** What is left of it over a conversation: light from the top edge, in the same slow folds. The curtains
 *  squeezed into so few rows read as noise. */
function glow(u: number, seed: number) {
  const reach = 0.62 + 0.24 * Math.sin(u * 5.2 + seed) + 0.14 * Math.sin(u * 12.7 - seed * 1.9);
  return (v: number) => 0.8 * Math.max(0, 1 - v / reach) ** 1.4;
}

/** RGBA pixels, `w` x `h`. The seed moves the curtains, so each agent has its own sky. */
export function paintSky(
  w: number,
  h: number,
  seed: number,
  inks: Rgb[],
  strip = false,
): Uint8ClampedArray<ArrayBuffer> {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let x = 0; x < w; x++) {
    const u = x / w;
    const front = curtain(u, seed, 0.56);
    const back = curtain(u, seed * 2.3 + 2, 0.34);
    const top = glow(u, seed);
    for (let y = 0; y < h; y++) {
      const v = y / h;
      const a = front(v);
      const b = back(v);
      // Nothing reaches the bottom edge: the canvas ends there and the sky must not.
      const light = strip ? top(v) : Math.min(1, a * 0.72 + b * 0.5) * Math.min(1, (1 - v) * 4);
      if (light < 0.06 || light * 0.85 < BAYER[y % 8][x % 8]) continue;
      // Left to right, the curtain behind a little ahead of the one in front.
      const ink = along(inks, u * 0.8 + (b / (a + b)) * 0.2);
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) px[i + c] = ink[c];
      px[i + 3] = 40 + light * 150;
    }
  }
  return px;
}

/** `to` over `from` with `t` (0 to 1) of the way done: pixel by pixel, left to right. */
export function dissolve(from: Uint8ClampedArray, to: Uint8ClampedArray, w: number, t: number) {
  const out = new Uint8ClampedArray(to.length);
  for (let i = 0; i < to.length; i += 4) {
    const x = (i / 4) % w;
    const y = Math.floor(i / 4 / w);
    const src = (x / w) * 0.6 + BAYER[y % 8][x % 8] * 0.4 < t ? to : from;
    for (let c = 0; c < 4; c++) out[i + c] = src[i + c];
  }
  return out;
}
