// A bot's portrait: a flat, cropped profile picture that opens into a 2.5D figure. Each sprite
// cell is a little block with a height, so turning the figure shows its sides; no WebGL, only
// rectangles on a canvas, which WebKitGTK draws the same everywhere.
import type { BotSprite } from "./botPets";

export type Pose = {
  /** 0 is the profile picture, 1 the whole figure out of its frame. */
  open: number;
  /** Turn to the side, in radians; past a quarter turn the back shows. */
  yaw: number;
  /** Tilt, as a shear: negative looks up. */
  pitch: number;
  /** Cells off the ground. */
  hop: number;
  blink: boolean;
};

const SIZE = 16;
const DEPTH = 4;
/** What the figure's back hides: skin, face and lining. Hair or helmet covers it. */
const FACE_ROWS = 11;

type Block = { x: number; y: number; z: number; front: string; back: string; side: string; rim: string };

const shade = (hex: string, by: number) =>
  `rgb(${[1, 3, 5].map((i) => Math.round(Number.parseInt(hex.slice(i, i + 2), 16) * by)).join(" ")})`;

/** How far each cell is from the outline: the middle stands out more, so the head looks round. */
export function heights(rows: string[]): number[][] {
  const full = (x: number, y: number) => (rows[y]?.[x] ?? ".") !== ".";
  return rows.map((row, y) =>
    [...row].map((_, x) => {
      if (!full(x, y)) return 0;
      let r = 1;
      while (r < 4 && full(x - r, y) && full(x + r, y) && full(x, y - r) && full(x, y + r)) r++;
      return r;
    }),
  );
}

export function blocks(s: BotSprite, blink: boolean): Block[] {
  const rows = [...s.body, s.legs[0]];
  const tall = heights(rows);
  const eyes = new Set(s.eyes.flatMap(([x, y]) => (blink ? [`${x},${y + 1}`] : [`${x},${y}`, `${x},${y + 1}`])));
  const out: Block[] = [];
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === ".") return;
      const own = s.pal[ch];
      out.push({
        x,
        y,
        z: DEPTH / 2 + tall[y][x] * 0.45,
        front: eyes.has(`${x},${y}`) ? s.pal[s.eye] : own,
        back: y < FACE_ROWS ? s.pal.h : own,
        side: shade(own, 0.6),
        rim: shade(own, 0.94),
      });
    });
  });
  for (const [x, y] of s.arms.down) {
    const c = s.pal[s.arms.c];
    out.push({ x, y, z: DEPTH / 2, front: c, back: c, side: shade(c, 0.6), rim: c });
  }
  return out;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** `box` is the canvas side and `frame` the profile picture's, in device pixels; the frame sits
 * in the middle of the box's bottom. */
export function drawPortrait(ctx: CanvasRenderingContext2D, s: BotSprite, p: Pose, box: number, frame: number) {
  ctx.clearRect(0, 0, box, box);
  const room = (box - frame) / 2;
  const open = Math.min(1, Math.max(0, p.open));
  ctx.save();
  // The picture is cut by its frame; opening lets the figure out at the sides and the top, while
  // it keeps standing on the frame's bottom edge.
  const r = mix(frame / 6, 0, open);
  ctx.beginPath();
  ctx.roundRect(mix(room, 0, open), mix(box - frame, 0, open), mix(frame, box, open), mix(frame, box, open), r);
  ctx.clip();

  const cell = mix(frame / 13, frame / 14.5, open);
  const cx = box / 2;
  // Closed, the head fills the picture; open, the feet stand on its edge.
  const top = mix(box - frame + frame * 0.06, box - cell * (SIZE + 0.5), open) - p.hop * cell;
  const cos = Math.cos(p.yaw);
  const sin = Math.sin(p.yaw) * open;
  const behind = cos < 0;
  const wide = Math.abs(cos);
  const list = blocks(s, p.blink);

  // Depth in steps of at most one pixel, or the sides would show stripes.
  const reach = (DEPTH + 2) * cell * Math.max(Math.abs(sin), Math.abs(p.pitch * open));
  const steps = Math.max(1, Math.min(24, Math.ceil(reach)));
  const paint = (b: Block, z: number, color: string) => {
    const mid = cx + ((b.x + 0.5 - SIZE / 2) * cos + z * sin) * cell;
    const y = top + (b.y - z * p.pitch * open) * cell;
    // Whole pixels on both edges: neighbours meet with no seam.
    const x0 = Math.round(mid - (wide * cell) / 2);
    const y0 = Math.round(y);
    ctx.fillStyle = color;
    ctx.fillRect(x0, y0, Math.max(1, Math.round(mid + (wide * cell) / 2) - x0), Math.round(y + cell) - y0);
  };
  // From the far side to the near one; seen from behind, the back is the near one.
  for (let i = 0; i <= steps; i++) {
    const at = i / steps;
    for (const b of list) {
      const z = mix(-b.z, b.z, behind ? 1 - at : at);
      // The rounding of the face is a step per cell: as dark as the sides, it drew lines across it.
      const step = Math.abs(z) > DEPTH / 2 && at > 0.5 ? (behind ? b.back : b.rim) : b.side;
      paint(b, z, i < steps ? step : behind ? b.back : b.front);
    }
  }
  ctx.restore();
}
