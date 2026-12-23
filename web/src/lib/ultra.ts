// Ultracode's bars: a spectrum in violet pixels, where the effort bars were. Pure, so it can be
// tested without a page.
import { BAYER, type Rgb } from "./sky";

/** From the foot of a column to its tip. */
const INKS: Rgb[] = [
  [76, 29, 255],
  [139, 44, 255],
  [198, 91, 255],
  [255, 227, 255],
];
function ink(t: number): Rgb {
  const at = Math.min(1, Math.max(0, t)) * (INKS.length - 1);
  const i = Math.min(INKS.length - 2, Math.floor(at));
  return INKS[i].map((c, k) => c + (INKS[i + 1][k] - c) * (at - i)) as Rgb;
}
function dot(px: Uint8ClampedArray, w: number, x: number, y: number, c: Rgb, a: number) {
  if (x < 0 || x >= w || y < 0) return;
  const i = (y * w + x) * 4;
  if (i + 3 >= px.length) return;
  px[i] = c[0];
  px[i + 1] = c[1];
  px[i + 2] = c[2];
  px[i + 3] = Math.max(px[i + 3], a * 255);
}

/** Cells per column: two lit and a gap. */
const PITCH = 3;
export type Spectrum = { level: number[]; peak: number[] };
export const newSpectrum = (w: number): Spectrum => {
  const n = Math.ceil(w / PITCH);
  return { level: Array(n).fill(0), peak: Array(n).fill(0) };
};

/** One frame at `t` seconds. `calm` is how tall the columns dance (cells), `kick` (0 to 1) throws them
 * up to the whole height. Columns jump up and fall slowly, and each leaves its peak behind. */
export function paintSpectrum(s: Spectrum, w: number, h: number, t: number, calm: number, kick: number) {
  const px = new Uint8ClampedArray(w * h * 4);
  const n = s.level.length;
  for (let c = 0; c < n; c++) {
    const wave = 0.5 + 0.28 * Math.sin(c * 0.72 + t * 8) + 0.22 * Math.sin(c * 1.93 - t * 13);
    const jolt = Math.abs(Math.sin(c * 12.9898 + Math.floor(t * 16) * 78.233) * 43758.5453) % 1;
    // To the right it is taller, as the level's own bars are.
    const slope = 0.45 + 0.55 * (c / Math.max(1, n - 1));
    const want = Math.min(
      h - 1,
      (wave * 0.55 + jolt * 0.45) * (calm * slope + kick * (h - 1 - calm) * (0.55 + 0.45 * slope)),
    );
    s.level[c] += (want - s.level[c]) * (want > s.level[c] ? 0.55 : 0.14);
    s.peak[c] = Math.max(s.level[c], s.peak[c] - 0.35 - kick * 0.5);
    const top = Math.round(s.level[c]);
    for (let y = 0; y < top; y++) {
      const r = y / Math.max(calm, top);
      for (let k = 0; k < PITCH - 1; k++) {
        const x = c * PITCH + k;
        // Behind the label the light thins out upwards, by losing pixels, like the aurora's.
        if (y > calm && 1.05 - (0.75 * (y - calm)) / h < BAYER[y % 8][x % 8]) continue;
        dot(px, w, x, h - 1 - y, ink(r), y > calm ? 0.5 : 0.95);
      }
    }
    const p = Math.round(s.peak[c]);
    if (p > 1) for (let k = 0; k < PITCH - 1; k++) dot(px, w, c * PITCH + k, h - 1 - p, INKS[3], 0.9);
  }
  return px;
}
