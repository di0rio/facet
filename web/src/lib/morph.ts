// Going between the chat and a team's board: what is on screen breaks into pixels, and the same
// pixels build what takes its place. One short canvas over the window, gone when they land.

type Dot = { x0: number; y0: number; x1: number; y1: number; wait: number; bow: number; ink: string };

// Not from format.ts: it brings the translations along, which need a page, and the tests have none.
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const CELL = 6;
const MOST = 1400;
const FLY = 380;
const SPREAD = 170;
const FADE = 140;

// What a key starts is never animated: it is repeated too often to wait for.
let keyed = false;
if (typeof addEventListener === "function") {
  const by = (key: boolean) => () => {
    keyed = key;
  };
  addEventListener("keydown", by(true), true);
  addEventListener("pointerdown", by(false), true);
}

const boxes = (sel: string) =>
  [...document.querySelectorAll<HTMLElement>(sel)]
    .filter((el) => el.checkVisibility())
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);

/** `n` points spread evenly along the edges of all the boxes, on the pixel grid. */
export function outline(rects: Pick<DOMRect, "left" | "top" | "width" | "height">[], n: number): [number, number][] {
  const total = rects.reduce((sum, r) => sum + 2 * (r.width + r.height), 0);
  const snap = (v: number) => Math.round(v / CELL) * CELL;
  const points: [number, number][] = [];
  let box = 0;
  let before = 0;
  for (let i = 0; i < n && rects.length; i++) {
    let at = (i / n) * total - before;
    while (box < rects.length - 1 && at >= 2 * (rects[box].width + rects[box].height)) {
      const len = 2 * (rects[box].width + rects[box].height);
      before += len;
      at -= len;
      box++;
    }
    const { left, top, width: w, height: h } = rects[box];
    const [x, y] =
      at < w ? [at, 0] : at < w + h ? [w, at - w] : at < 2 * w + h ? [2 * w + h - at, h] : [0, 2 * (w + h) - at];
    points.push([snap(left + x), snap(top + y)]);
  }
  return points;
}

/** `n` points spread over the inside of the boxes: what breaks up is a solid thing, not its frame. */
export function filling(rects: Pick<DOMRect, "left" | "top" | "width" | "height">[], n: number): [number, number][] {
  const area = rects.reduce((sum, r) => sum + r.width * r.height, 0);
  const step = Math.sqrt(area / n);
  const points: [number, number][] = [];
  for (const r of rects)
    for (let y = step / 2; y < r.height; y += step)
      for (let x = step / 2; x < r.width; x += step) points.push([r.left + x, r.top + y]);
  return points;
}

let left: { rects: DOMRect[]; inks: string[]; at: number } | null = null;
const inksNow = () =>
  [...document.querySelectorAll<HTMLElement>(".team-crew [data-agent]")].map((el) => getComputedStyle(el).color);

/** Right before the state changes: remembers what is about to go. */
export function leaveArea(sel: string) {
  left = { rects: boxes(sel), inks: inksNow(), at: performance.now() };
}

let stop: (() => void) | null = null;
/** Right after it changed, before the paint: sends the pieces to what is there now. */
export function arriveArea(sel: string, always = false): boolean {
  const from = left && performance.now() - left.at < 300 ? left : null;
  left = null;
  const to = boxes(sel);
  if (!from?.rects.length || !to.length || (keyed && !always) || reduceMotion()) return false;
  const inks = from.inks.length ? from.inks : inksNow();
  const edge = to.reduce((sum, r) => sum + 2 * (r.width + r.height), 0);
  const n = Math.min(MOST, Math.round((edge / CELL) * 1.5));
  const a = filling(from.rects, n);
  const b = outline(to, n);
  const dots = b.map(([x1, y1], i): Dot => {
    const [x0, y0] = a[Math.floor((i / b.length) * a.length)];
    // Left to right, so the board is built in the order it is read.
    const wait = (x1 / innerWidth) * SPREAD * 0.7 + Math.random() * SPREAD * 0.3;
    return { x0, y0, x1, y1, wait, bow: (Math.random() - 0.5) * 120, ink: inks[i % inks.length] ?? "#fff" };
  });
  fly(dots);
  return true;
}

const inOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

function fly(dots: Dot[]) {
  stop?.();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.className = "morph";
  canvas.setAttribute("aria-hidden", "true");
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  document.body.append(canvas);
  // By colour: changing fillStyle on every dot is what makes a canvas slow.
  const byInk = new Map<string, Dot[]>();
  for (const d of dots) {
    const list = byInk.get(d.ink);
    if (list) list.push(d);
    else byInk.set(d.ink, [d]);
  }
  const start = performance.now();
  let raf = 0;
  const end = () => {
    cancelAnimationFrame(raf);
    canvas.remove();
    stop = null;
  };
  stop = end;
  const draw = (now: number) => {
    const t = now - start;
    const over = t - FLY - SPREAD;
    if (over > FADE) return end();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.globalAlpha = over > 0 ? 1 - over / FADE : 1;
    for (const [ink, list] of byInk) {
      ctx.fillStyle = ink;
      for (const d of list) {
        const p = Math.min(1, Math.max(0, (t - d.wait) / FLY));
        const e = inOut(p);
        const arc = Math.sin(Math.PI * e);
        const size = 3 + 3 * arc;
        ctx.fillRect(d.x0 + (d.x1 - d.x0) * e, d.y0 + (d.y1 - d.y0) * e + d.bow * arc, size, size);
      }
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
}
