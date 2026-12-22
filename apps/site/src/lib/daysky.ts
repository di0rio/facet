// The sky at an hour of the day, in the same dithered pixels as the aurora. Pure: hour in, pixels out.
type Rgb = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => v + (b[i] - v) * t) as Rgb;

// Hour, then the colours from the top of the sky to the horizon.
const HOURS: [number, Rgb, Rgb, Rgb][] = (
  [
    [0, "#05060f", "#0b1030", "#1c2154"],
    [4.5, "#0a0d28", "#262456", "#6b3f6e"],
    [6, "#2c3f86", "#c07a94", "#ffb27a"],
    [8, "#4f93ea", "#a4caf3", "#ffe0ae"],
    [12, "#3186ff", "#74b4fb", "#d3ebfc"],
    [16.5, "#3b86e8", "#9fc3ec", "#ffdca0"],
    [18, "#39407f", "#d9647a", "#ff9a4d"],
    [19.5, "#15173f", "#5a2f6b", "#c4566a"],
    [21.5, "#070817", "#11143a", "#2a2560"],
    [24, "#05060f", "#0b1030", "#1c2154"],
  ] as [number, string, string, string][]
).map(([h, ...c]) => [h, ...c.map(rgb)] as [number, Rgb, Rgb, Rgb]);

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const STEPS = 10;
const noise = (i: number) => {
  const x = Math.sin(i * 127.1) * 43758.5453;
  return x - Math.floor(x);
};

export const isDay = (h: number) => h >= 6.5 && h < 17.5;

export function paintDay(w: number, h: number, hour: number): Uint8ClampedArray<ArrayBuffer> {
  const px = new Uint8ClampedArray(w * h * 4);
  const at = ((hour % 24) + 24) % 24;
  const n = HOURS.findIndex((x) => x[0] > at);
  const [a, b] = [HOURS[n - 1], HOURS[n]];
  const t = (at - a[0]) / (b[0] - a[0]);
  const [top, mid, low] = [1, 2, 3].map((i) => mix(a[i] as Rgb, b[i] as Rgb, t));
  const bands = Array.from({ length: STEPS + 1 }, (_, i) => {
    const v = i / STEPS;
    return v < 0.55 ? mix(top, mid, v / 0.55) : mix(mid, low, (v - 0.55) / 0.45);
  });
  // Up at 6, down at 18; the moon takes the other half.
  const sun = at >= 5.5 && at < 18.5;
  const way = sun ? (at - 5.5) / 13 : ((at + 24 - 18.5) % 24) / 11;
  const cx = w * (0.08 + way * 0.84);
  // On a phone the sentences start higher, and it stays above them.
  const cy = h * ((w < h ? 0.66 : 0.72) - Math.sin(way * Math.PI) * 0.29);
  const r = Math.max(9, Math.min(w, h) * (sun ? 0.075 : 0.055));
  const disc = sun ? mix(rgb("#ff8a4a"), rgb("#fff3cf"), Math.sin(way * Math.PI)) : rgb("#f1f2f4");
  const dark = Math.max(0, 1 - (top[0] + top[1] + top[2]) / 190);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const grain = BAYER[(y % 4) * 4 + (x % 4)];
      const v = (y / h) * STEPS;
      let c = bands[Math.min(STEPS, Math.floor(v) + (v % 1 > grain ? 1 : 0))];
      if (dark && noise(y * w + x) > 0.9975 && y < h * 0.7) c = mix(c, [241, 242, 244], dark * (0.4 + noise(x) * 0.6));
      const d = Math.hypot(x - cx, y - cy) / r;
      // A crescent: the moon is what a second, shifted disc leaves uncovered.
      const cut = !sun && Math.hypot(x - cx - r * 0.45, y - cy + r * 0.25) < r * 0.85;
      if (d < 1 && !cut) c = disc;
      else if (sun && d < 2.6 && (2.6 - d) / 3.2 > grain) c = mix(c, disc, 0.35);
      px[i] = c[0];
      px[i + 1] = c[1];
      px[i + 2] = c[2];
      px[i + 3] = 255;
    }
  }
  return px;
}
