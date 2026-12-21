// A spring in Apple's terms: `response` is about how long it takes (seconds), `damping` 1 settles
// with no overshoot. It keeps its speed when the target moves, so what it drives can be
// redirected at any moment with no jump.
export type Spring = { x: number; v: number };

export function advance(s: Spring, target: number, dt: number, response: number, damping = 1) {
  const w = (2 * Math.PI) / response;
  // Small steps: a late frame must not make it blow up.
  const n = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (-w * w * (s.x - target) - 2 * damping * w * s.v) * h;
    s.x += s.v * h;
  }
}

export const settled = (s: Spring, target: number) => Math.abs(s.x - target) < 0.002 && Math.abs(s.v) < 0.02;

/** Where something was on screen just before its view was replaced, for the one that takes its
 * place to start from there. Good for a moment only. */
let left: { rect: DOMRect; at: number } | null = null;
export const leaveFrom = (el: Element | null) => {
  left = el ? { rect: el.getBoundingClientRect(), at: performance.now() } : null;
};
export function arriveFrom() {
  const from = left && performance.now() - left.at < 600 ? left.rect : null;
  left = null;
  return from;
}
