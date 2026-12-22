// A bot's face, from Facet's own mark: a rounded shape cut into facets that meet at one point,
// with a gap between them, plus two eyes. Flat, it is a profile picture; opened, each facet is a
// plate at its own height, so turning it shows depth. Only polygons on a canvas, no WebGL.

export type BotShape = "tile" | "round" | "hex" | "gem" | "leaf" | "shield";
export const BOT_SHAPES: BotShape[] = ["tile", "round", "hex", "gem", "leaf", "shield"];

export type XY = [number, number];
export type Pose = {
  /** 0 is the flat picture, 1 the facets apart. */
  open: number;
  /** 0 is one figure, 1 its facets adrift, before it has something to do. */
  apart: number;
  /** Clock of that drift, in radians. */
  drift: number;
  /** Turn and tilt, in radians. Past a quarter turn the back shows, with no eyes. */
  yaw: number;
  pitch: number;
  /** Up from its place, as a share of its half size. */
  hop: number;
  /** 0 closed, 1 open. */
  eyes: number;
  /** Smiling eyes, when a run ended well. */
  happy: boolean;
  /** Where the wave that lifts the facets one after the other is, or null when it rests. */
  wave: number | null;
};

// The mark's greys and a few brights. Not the agents' accents: a bot is nobody's pet.
const GREY = "#8A8F98";
const LIGHT = "#D9DAE0";
const ORANGE = "#D97757";
const BLUE = "#4285F4";
const VIOLET = "#A78BFA";
const AMBER = "#F5C451";
const INK = "#141413";

type Shape = {
  /** Corners in a box from -1 to 1 (y down), each with how much of it is rounded. */
  corners: [number, number, number][];
  hub: XY;
  /** Cuts from the hub to the outline, in degrees, clockwise and under 180 apart. */
  cuts: number[];
  /** Of the facet that starts at each cut. */
  colors: string[];
  /** Which facet holds the eyes. */
  face: number;
  /** Between the eyes, inside the face: over a cut, which is as dark as they are, they get lost. */
  eyesAt: XY;
};

const circle = Array.from({ length: 40 }, (_, i): [number, number, number] => {
  const a = (i / 40) * Math.PI * 2;
  return [Math.cos(a) * 0.96, Math.sin(a) * 0.96, 0];
});

export const SHAPES: Record<BotShape, Shape> = {
  // The mark itself.
  tile: {
    corners: [
      [-0.92, -0.92, 0.5],
      [0.92, -0.92, 0.5],
      [0.92, 0.92, 0.5],
      [-0.92, 0.92, 0.5],
    ],
    hub: [0.35, -0.2],
    cuts: [-131, -15, 95, 158],
    colors: [ORANGE, BLUE, LIGHT, GREY],
    face: 2,
    eyesAt: [-0.24, 0.5],
  },
  round: {
    corners: circle,
    hub: [-0.25, -0.35],
    cuts: [-40, 125, 205],
    colors: [BLUE, LIGHT, VIOLET],
    face: 0,
    eyesAt: [0.24, 0.18],
  },
  hex: {
    corners: [0, 1, 2, 3, 4, 5].map((i): [number, number, number] => {
      const a = ((i * 60 - 90) * Math.PI) / 180;
      return [Math.cos(a) * 1.04, Math.sin(a) * 1.04, 0.3];
    }),
    hub: [0.16, 0.42],
    cuts: [-175, -15, 88],
    colors: [AMBER, ORANGE, LIGHT],
    face: 0,
    eyesAt: [0, -0.24],
  },
  gem: {
    corners: [
      [-0.56, -0.82, 0.24],
      [0.56, -0.82, 0.24],
      [1, -0.16, 0.24],
      [0, 0.98, 0.24],
      [-1, -0.16, 0.24],
    ],
    hub: [-0.1, 0.22],
    cuts: [-170, -30, 92],
    colors: [VIOLET, LIGHT, BLUE],
    face: 0,
    eyesAt: [-0.14, -0.4],
  },
  leaf: {
    corners: [
      [-0.9, -0.9, 0.95],
      [0.9, -0.9, 0.25],
      [0.9, 0.9, 0.95],
      [-0.9, 0.9, 0.25],
    ],
    hub: [-0.35, -0.3],
    cuts: [-20, 110, 190, 265],
    colors: [ORANGE, AMBER, GREY, LIGHT],
    face: 0,
    eyesAt: [0.22, 0.18],
  },
  shield: {
    corners: [
      [-0.86, -0.86, 0.34],
      [0.86, -0.86, 0.34],
      [0.86, 0.24, 0.34],
      [0, 1.02, 0.34],
      [-0.86, 0.24, 0.34],
    ],
    hub: [0.28, 0.4],
    cuts: [-195, -75, 70],
    colors: [GREY, AMBER, LIGHT],
    face: 0,
    eyesAt: [-0.24, -0.32],
  },
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The outline with its corners rounded, as points. */
export function outline(s: Shape): XY[] {
  const c = s.corners;
  return c.flatMap(([x, y, r], i): XY[] => {
    if (!r) return [[x, y]];
    const [px, py] = c[(i + c.length - 1) % c.length];
    const [nx, ny] = c[(i + 1) % c.length];
    const cut = (tx: number, ty: number): XY => {
      const k = Math.min(0.5, r / Math.hypot(tx - x, ty - y));
      return [mix(x, tx, k), mix(y, ty, k)];
    };
    const a = cut(px, py);
    const b = cut(nx, ny);
    return Array.from({ length: 9 }, (_, j): XY => {
      const t = j / 8;
      return [mix(mix(a[0], x, t), mix(x, b[0], t), t), mix(mix(a[1], y, t), mix(y, b[1], t), t)];
    });
  });
}

/** The part of a polygon on the inner side of the line through `at` along `dir`, `gap` away. */
function clip(poly: XY[], at: XY, dir: XY, gap: number): XY[] {
  const side = (p: XY) => dir[0] * (p[1] - at[1]) - dir[1] * (p[0] - at[0]) - gap;
  return poly.flatMap((p, i): XY[] => {
    const q = poly[(i + 1) % poly.length];
    const a = side(p);
    const b = side(q);
    const out: XY[] = a >= 0 ? [p] : [];
    if (a >= 0 !== b >= 0) out.push([mix(p[0], q[0], a / (a - b)), mix(p[1], q[1], a / (a - b))]);
    return out;
  });
}

export type Facet = { points: XY[]; color: string; out: XY };
const made = new Map<BotShape, Facet[]>();
/** Half the space between two facets, as in the mark. */
const GAP = 0.045;
export function facets(shape: BotShape): Facet[] {
  const known = made.get(shape);
  if (known) return known;
  const s = SHAPES[shape];
  const edge = outline(s);
  const dir = (deg: number): XY => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  const list = s.cuts.map((from, i): Facet => {
    const to = s.cuts[(i + 1) % s.cuts.length];
    const [ex, ey] = dir(to);
    const points = clip(clip(edge, s.hub, dir(from), GAP), s.hub, [-ex, -ey], GAP);
    const cx = points.reduce((n, p) => n + p[0], 0) / points.length - s.hub[0];
    const cy = points.reduce((n, p) => n + p[1], 0) / points.length - s.hub[1];
    const len = Math.hypot(cx, cy) || 1;
    return { points, color: s.colors[i], out: [cx / len, cy / len] };
  });
  made.set(shape, list);
  return list;
}

/** Lighter above 1, darker under it. */
function lit(hex: string, by: number) {
  const c = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16);
    return Math.round(by > 1 ? mix(v, 255, Math.min(1, by - 1)) : v * by);
  });
  return `rgb(${c.join(" ")})`;
}

const THICK = 0.36;
/** How far a facet moves away from the hub when open. */
const PUSH = 0.07;
/** How high each facet stands when open: the face over the others, and neighbours never level. */
const FACE_LIFT = 0.36;
const LIFT = [0.18, 0.04, 0.22, 0];

/** Nearer is bigger: a little, or the picture bends. */
const LENS = 0.16;
/** Where the light comes from: the left, above, in front. */
const LIGHT_AT = [-0.45, -0.65, 0.61];

/** Draws in a square canvas of `box` device pixels, the shape `size` wide in its middle. */
export function drawPortrait(ctx: CanvasRenderingContext2D, shape: BotShape, p: Pose, box: number, size: number) {
  ctx.clearRect(0, 0, box, box);
  const half = size / 2;
  const [cosY, sinY, cosP, sinP] = [Math.cos(p.yaw), Math.sin(p.yaw), Math.cos(p.pitch), Math.sin(p.pitch)];
  /** Turned: right, down, and towards the eye. */
  const turn = (x: number, y: number, z: number) => {
    const depth = z * cosY - x * sinY;
    return [x * cosY + z * sinY, y * cosP - depth * sinP, depth * cosP + y * sinP];
  };
  const at = ([x, y]: XY, z: number): XY => {
    const [tx, ty, depth] = turn(x, y, z);
    const k = half / (1 - Math.min(0.8, depth * LENS));
    return [box / 2 + tx * k, box / 2 + ty * k - p.hop * half];
  };
  const path = (points: XY[]) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => {
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    ctx.closePath();
  };

  const behind = cosY < 0;
  const plates = facets(shape).map((f, i) => {
    const face = i === SHAPES[shape].face;
    // One lands after the other, the face last.
    const loose = Math.max(0, p.apart * 1.3 - (face ? 0 : 0.15 * (i % 3)));
    const wave = p.wave === null ? 0 : Math.max(0, Math.sin(p.wave - i * 1.3)) * 0.4;
    const bob = Math.sin(p.drift + i * 1.9) * 0.07 * loose;
    const z =
      ((face ? FACE_LIFT : LIFT[i % LIFT.length]) + wave) * p.open + (face ? 0.25 : (i % 3) * 0.3 - 0.3) * loose;
    // Apart, but never out of the picture's place: the shape must stay readable.
    const push = PUSH * p.open + 0.27 * loose;
    const n = f.points.length;
    const cx = f.points.reduce((a, q) => a + q[0], 0) / n;
    const cy = f.points.reduce((a, q) => a + q[1], 0) / n;
    const spin = (i % 2 ? 0.34 : -0.26) * (face ? 0.4 : 1) * loose + bob * 0.8;
    const [c, d] = [Math.cos(spin), Math.sin(spin)];
    const move = ([x, y]: XY): XY => [
      cx + (x - cx) * c - (y - cy) * d + f.out[0] * push,
      cy + (x - cx) * d + (y - cy) * c + f.out[1] * push + bob,
    ];
    // Each one leans away from the hub, so the light passes over them one by one.
    const light = 1 + (f.out[0] * sinY - f.out[1] * sinP) * 0.25 * p.open;
    return { color: f.color, points: f.points.map(move), move, z, light, face };
  });
  plates.sort((a, b) => (behind ? b.z - a.z : a.z - b.z));
  const thick = THICK * p.open;
  for (const f of plates) {
    const front = f.points.map((q) => at(q, f.z));
    const back = f.points.map((q) => at(q, f.z - thick));
    const near = behind ? back : front;
    if (thick > 0.01) {
      // The sides seen from here, each as light as it faces the light: that is what makes it solid.
      f.points.forEach(([ax, ay], i) => {
        const k = (i + 1) % f.points.length;
        const [bx, by] = f.points[k];
        const len = Math.hypot(bx - ax, by - ay);
        if (!len) return;
        const [nx, ny, nz] = turn((by - ay) / len, (ax - bx) / len, 0);
        if (nz <= 0) return;
        const facing = nx * LIGHT_AT[0] + ny * LIGHT_AT[1] + nz * LIGHT_AT[2];
        ctx.fillStyle = ctx.strokeStyle = lit(f.color, 0.42 + 0.4 * Math.max(0, facing));
        ctx.lineWidth = 1; // closes the hairline between two sides
        path([front[i], front[k], back[k], back[i]]);
        ctx.fill();
        ctx.stroke();
      });
    }
    path(near);
    ctx.fillStyle = lit(f.color, behind ? 0.75 : f.light);
    ctx.fill();
    if (thick > 0.01 && !behind) {
      // The edge catches the light.
      ctx.save();
      ctx.clip();
      ctx.lineWidth = Math.max(1, half * 0.035);
      ctx.strokeStyle = `rgb(255 255 255 / ${0.28 * p.open})`;
      ctx.stroke();
      ctx.restore();
    }
  }
  if (behind) return;

  // The eyes ride a little over the face and lead its turn: that is what makes it look at something.
  const face = plates.find((f) => f.face) ?? plates[0];
  const eyes = SHAPES[shape].eyesAt;
  const z = face.z + 0.12 * p.open;
  ctx.fillStyle = ctx.strokeStyle = INK;
  ctx.lineCap = "round";
  for (const side of [-1, 1]) {
    const [x, y] = at(face.move([eyes[0] + side * 0.2, eyes[1]]), z);
    const w = 0.15 * half * Math.max(0.35, cosY);
    const h = 0.38 * half * Math.max(0.13, p.eyes);
    ctx.beginPath();
    if (p.happy) {
      ctx.lineWidth = 0.1 * half;
      ctx.arc(x, y + 0.06 * half, 0.12 * half, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    } else {
      ctx.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2);
      ctx.fill();
    }
  }
}

export const STILL: Pose = { open: 0, apart: 0, drift: 0, yaw: 0, pitch: 0, hop: 0, eyes: 1, happy: false, wave: null };
