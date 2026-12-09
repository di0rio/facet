type RGB = number[];
type Colors = { base: RGB; primary: RGB; rim: RGB[] };

let started = false;

// Background glyph field: a grid of random characters that shimmer under a drifting
// noise "cloud", glow near the bottom in the agent accent, and ripple on click.
// Deterministic hash per (col,row,tick) instead of per-cell state, so a frame costs
// one drawImage per cell from a pre-rendered atlas.
export function startGlyphs(canvas: HTMLCanvasElement) {
  if (started) return;
  started = true;
  const CW = 7,
    CH = 15; // cell size, CSS px
  const IDLE = 0.1; // base glyph alpha
  const CHANGE_HZ = 2; // glyph changes per cell per second
  const CLOUD_SCALE = 100,
    CLOUD_SPEED = 8; // px, px/s
  const BREATH_PERIOD = 10.5,
    BREATH_DEPTH = 0.24;
  const RIPPLE_SPEED = 600,
    RIPPLE_LIFE = 1.6,
    RIPPLE_WIDTH = 30;
  const IDLE_FRAME_MS = 100;
  const CLOUD_REFRESH = 0.25; // s between cloud-mask recomputes (drift is 8px/s)
  const FADE_MS = 400; // matches the CSS theme crossfade
  const CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const NGLYPH = CHARS.length;

  const maybe = canvas.getContext("2d");
  if (!maybe) return;
  const ctx = maybe; // a const, so the closures below see it as non-null
  const root = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  let dpr = 1,
    w = 0,
    h = 0,
    cols = 0,
    rows = 0,
    cw = CW,
    ch = CH;
  let atlas: HTMLCanvasElement | null = null,
    atlasDirty = true;
  let cloud: Float32Array | null = null,
    cloudT = -1; // cached per-cell cloud mask
  let resizeRaf = 0,
    stale = false; // stale: resize/colors skipped while off(), redo on return
  let fade: { from: Colors; to: Colors; t0: number; n: number } | null = null,
    fadeRaf = 0;
  let colors: Colors = { base: [255, 255, 255], primary: [217, 119, 87], rim: [[217, 119, 87]] };
  let ripples: { x: number; y: number; amp: number; t0: number }[] = [];
  let raf = 0,
    last = 0,
    clock = 0,
    lastNow = 0;
  // A full redraw of every cell at 20fps cost ~140% CPU in WebKitGTK, where canvas 2D runs on
  // the CPU. Now each frame only touches the cells whose glyph, tint or alpha step changed
  // (~10% of them), and the smooth glow lives on a small layer redrawn with the cloud.
  const GLOW_DOWN = 4; // glow layer resolution divisor: gradients have no detail
  const ALPHA_STEPS = 128; // alpha resolution of the change check, below what the eye sees
  let glowA = new Float32Array(0),
    phase: Float32Array | null = null,
    drawn = new Int32Array(0); // per cell: glow weight, tick phase, key on screen
  let redrawAll = true;
  const glowCv = document.createElement("canvas");
  glowCv.className = "aura";
  glowCv.setAttribute("aria-hidden", "true");
  canvas.before(glowCv);
  const gctx = glowCv.getContext("2d") as CanvasRenderingContext2D; // a fresh canvas always has one

  // ---------- helpers
  function hash(a: number, b: number, c: number) {
    let x = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647)) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }
  const smooth = (t: number) => t * t * (3 - 2 * t);
  function vnoise(x: number, y: number) {
    const xi = Math.floor(x),
      yi = Math.floor(y);
    const fx = smooth(x - xi),
      fy = smooth(y - yi);
    const a = hash(xi, yi, 7),
      b = hash(xi + 1, yi, 7),
      c = hash(xi, yi + 1, 7),
      d = hash(xi + 1, yi + 1, 7);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  function fbm(x: number, y: number) {
    return vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 5, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3 + 9) * 0.15;
  }

  // Registered @property colors resolve to rgb()/rgba(); only the channels matter here.
  function parse(v: string, fallback: RGB): RGB {
    const m = v?.match(/[\d.]+/g);
    return m && m.length >= 3 ? [+m[0], +m[1], +m[2]] : fallback;
  }
  // The root's own colors are mid-transition after a data-agent change, so the target
  // is read from a transition-less probe that carries the same data-agent.
  let probe: HTMLDivElement | null = null;
  function readTarget(): Colors {
    if (!probe) {
      probe = document.createElement("div");
      probe.style.cssText = "display:none;transition:none";
      document.body.appendChild(probe);
    }
    const agent = root.getAttribute("data-agent");
    if (agent === null) probe.removeAttribute("data-agent");
    else probe.setAttribute("data-agent", agent);
    const cs = getComputedStyle(probe);
    const get = (n: string, f: RGB) => parse(cs.getPropertyValue(n), f);
    const primary = get("--primary", colors.primary);
    return {
      base: get("--fg", [230, 230, 230]),
      primary,
      rim: [1, 2, 3, 4].map((i) => get(`--rim-${i}`, primary)),
    };
  }
  const mix3 = (a: RGB, b: RGB, k: number) => a.map((v, i) => v + (b[i] - v) * k);
  function mix(a: Colors, b: Colors, k: number): Colors {
    return {
      base: mix3(a.base, b.base, k),
      primary: mix3(a.primary, b.primary, k),
      rim: a.rim.map((c, i) => mix3(c, b.rim[i], k)),
    };
  }

  function fadeStep(now: number) {
    fadeRaf = 0;
    if (!fade) return;
    const k = Math.min(1, (now - fade.t0) / FADE_MS);
    colors = mix(fade.from, fade.to, 1 - (1 - k) ** 4); // ~ cubic-bezier(.22,1,.36,1)
    // Atlas rebuild is the costly part: every 2nd frame, plus the final one.
    if (k === 1 || ++fade.n % 2 === 0) buildAtlas();
    if (!raf) frame(lastNow);
    if (k < 1) fadeRaf = requestAnimationFrame(fadeStep);
    else fade = null;
  }
  function changeAgent() {
    const to = readTarget();
    if (fadeRaf) cancelAnimationFrame(fadeRaf);
    fadeRaf = 0;
    if (off()) {
      // nobody sees it: snap, atlas is rebuilt when returning home
      colors = to;
      fade = null;
      atlasDirty = stale = true;
      return;
    }
    fade = { from: colors, to, t0: performance.now(), n: 0 };
    fadeRaf = requestAnimationFrame(fadeStep);
  }

  // Atlas: one row per tint (0 base, 1 primary, 2..5 rim-1..4), white-on-alpha is not
  // enough since drawImage cannot recolor, so each tint is pre-rendered.
  // The canvas is reused: resizing only when the size changed (it also clears it).
  function buildAtlas() {
    const tints = [colors.base, colors.primary, ...colors.rim];
    if (!atlas) atlas = document.createElement("canvas");
    const aw = NGLYPH * cw,
      ah = tints.length * ch;
    if (atlas.width !== aw || atlas.height !== ah) {
      atlas.width = aw;
      atlas.height = ah;
    }
    const a = atlas.getContext("2d") as CanvasRenderingContext2D;
    a.clearRect(0, 0, aw, ah);
    atlasDirty = false;
    redrawAll = true;
    cloudT = -Infinity; // the glow layer carries the same tint, so it is redrawn on the next frame
    a.font = `${10 * dpr}px ui-monospace, "Cascadia Mono", Menlo, monospace`;
    a.textAlign = "center";
    a.textBaseline = "middle";
    tints.forEach((c, row) => {
      a.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`;
      for (let i = 0; i < NGLYPH; i++) a.fillText(CHARS[i], i * cw + cw / 2, row * ch + ch / 2 + dpr * 0.5);
    });
  }

  // The sidebar animation fires the observer every frame: coalesce to one rAF, and
  // touch canvas size / atlas only when they really changed (both are expensive).
  function scheduleResize() {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      resize();
    });
  }
  function resize() {
    if (off()) {
      stale = true;
      return;
    }
    stale = false;
    const ndpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    const W = Math.max(1, Math.round(w * ndpr)),
      H = Math.max(1, Math.round(h * ndpr));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const GW = Math.ceil(W / GLOW_DOWN),
      GH = Math.ceil(H / GLOW_DOWN);
    if (glowCv.width !== GW) glowCv.width = GW;
    if (glowCv.height !== GH) glowCv.height = GH;
    redrawAll = true;
    const ncw = Math.round(CW * ndpr),
      nch = Math.round(CH * ndpr);
    if (ndpr !== dpr || ncw !== cw || nch !== ch) atlasDirty = true;
    dpr = ndpr;
    cw = ncw;
    ch = nch;
    cols = Math.ceil(W / cw);
    rows = Math.ceil(H / ch);
    cloud = null;
    if (atlasDirty) buildAtlas();
    frame(lastNow, true);
  }

  // ---------- drawing
  // Horizon glow lobes drift over minutes, so they are sampled with the cloud, not per frame.
  function lobesAt(t: number, W: number, H: number) {
    return [0, 1, 2].map((i) => ({
      x: W * (0.2 + 0.3 * i) + Math.sin(t * 0.05 + i * 2.1) * W * 0.08,
      y: H * (1.02 + 0.03 * Math.sin(t * 0.07 + i)),
      r: Math.max(W, H) * (0.28 + 0.05 * i),
    }));
  }

  function drawGlow(lobes: { x: number; y: number; r: number }[], W: number, H: number, hz: number) {
    const [pr, pg, pb] = colors.primary;
    gctx.setTransform(1 / GLOW_DOWN, 0, 0, 1 / GLOW_DOWN, 0, 0);
    gctx.clearRect(0, 0, W, H);
    const g = gctx.createLinearGradient(0, H - hz, 0, H);
    g.addColorStop(0, `rgba(${pr},${pg},${pb},0)`);
    g.addColorStop(1, `rgba(${pr},${pg},${pb},0.14)`);
    gctx.fillStyle = g;
    gctx.fillRect(0, H - hz, W, hz);
    for (const l of lobes) {
      const rg = gctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      rg.addColorStop(0, `rgba(${pr},${pg},${pb},0.13)`);
      rg.addColorStop(1, `rgba(${pr},${pg},${pb},0)`);
      gctx.fillStyle = rg;
      gctx.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }
  }

  // Cloud mask and glow weight per cell: the costliest per-cell math, refreshed every CLOUD_REFRESH.
  function sampleSlow(t: number, W: number, H: number, hz: number) {
    const n = cols * rows;
    if (!cloud || cloud.length !== n) {
      cloud = new Float32Array(n);
      glowA = new Float32Array(n);
    }
    const cl = cloud;
    cloudT = t;
    const drift = t * CLOUD_SPEED;
    const cs = CLOUD_SCALE * dpr;
    const lobes = lobesAt(t, W, H);
    for (let r = 0; r < rows; r++) {
      const y = r * ch + ch / 2;
      const hzK = Math.max(0, (y - (H - hz)) / hz); // 0 above the horizon band, 1 at the bottom
      for (let c = 0; c < cols; c++) {
        const x = c * cw + cw / 2;
        const i = r * cols + c;
        // Thresholded noise leaves real gaps between clouds; a plain fbm reads as uniform static.
        const v = fbm((x + drift * dpr) / cs, (y + drift * 0.4 * dpr) / cs);
        cl[i] = smooth(Math.min(1, Math.max(0, (v - 0.42) / 0.26)));
        let glow = hzK * hzK;
        for (const l of lobes) {
          const d = Math.hypot(x - l.x, y - l.y) / l.r;
          if (d < 1) glow += (1 - d) * (1 - d) * 0.6;
        }
        glowA[i] = glow;
      }
    }
    drawGlow(lobes, W, H, hz);
  }

  // The clock, not `now`, drives the field: `now` stays in the signature for the rAF callers.
  function frame(_now: number, force = false) {
    const t = clock;
    const W = canvas.width,
      H = canvas.height,
      n = cols * rows;
    const hz = H * 0.35;
    if (!phase || phase.length !== n) {
      phase = new Float32Array(n);
      drawn = new Int32Array(n);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) phase[r * cols + c] = hash(c, r, 1);
      redrawAll = true;
    }
    if (!cloud || cloud.length !== n || t - cloudT >= CLOUD_REFRESH || t < cloudT) sampleSlow(t, W, H, hz);
    const cl = cloud as Float32Array,
      ph = phase;
    if (!atlas) return; // resize() builds it before the first frame
    const at = atlas;
    if (force || redrawAll) {
      ctx.clearRect(0, 0, W, H);
      drawn.fill(-1);
      redrawAll = false;
    }

    ripples = ripples.filter((r) => t - r.t0 < RIPPLE_LIFE);
    const breath = 1 - BREATH_DEPTH * 0.5 * (1 + Math.sin((2 * Math.PI * t) / BREATH_PERIOD));

    for (let r = 0; r < rows; r++) {
      const y = r * ch + ch / 2;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        let a = IDLE * (0.12 + 1.15 * cl[i]) * breath;
        let row = 0;
        const glow = glowA[i];
        if (glow > 0.05) {
          a += glow * 0.2;
          if (glow > 0.3) row = 1;
        }

        if (ripples.length) {
          const x = c * cw + cw / 2;
          let ring = 0,
            tint = 0;
          for (const rp of ripples) {
            const age = t - rp.t0;
            const d = Math.hypot(x - rp.x * dpr, y - rp.y * dpr) / dpr;
            const k = (d - age * RIPPLE_SPEED) / RIPPLE_WIDTH;
            if (k > -3 && k < 3) {
              const v = Math.exp(-k * k) * (1 - age / RIPPLE_LIFE) * rp.amp;
              if (v > ring) {
                ring = v;
                tint = d / 140 + age;
              }
            }
          }
          if (ring > 0.01) {
            a += ring * 0.85;
            row = 2 + (((Math.floor(tint * 2) % 4) + 4) % 4);
          }
        }

        // Key = what the cell shows (glyph, tint row, alpha step); -1 is empty.
        let key = -1,
          gi = 0,
          q = 0;
        if (a >= 0.015) {
          const tick = Math.floor(t * CHANGE_HZ + ph[i]);
          const h1 = hash(c, r, tick + 11),
            h2 = hash(c, r, tick + 97);
          gi = h1 < 0.3 ? Math.floor(h2 * 10) : 10 + Math.floor(h2 * (NGLYPH - 10));
          q = Math.min(ALPHA_STEPS, Math.round(a * ALPHA_STEPS));
          key = gi | (row << 6) | (q << 9);
        }
        if (key === drawn[i]) continue;
        drawn[i] = key;
        const x0 = c * cw,
          y0 = r * ch;
        ctx.clearRect(x0, y0, cw, ch);
        if (key < 0) continue;
        ctx.globalAlpha = q / ALPHA_STEPS;
        ctx.drawImage(at, gi * cw, row * ch, cw, ch, x0, y0, cw, ch);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- loop
  function tick(now: number) {
    raf = 0;
    const active = ripples.length > 0;
    if (active || now - last >= IDLE_FRAME_MS - 2) {
      // -2: rAF jitter would otherwise skip to the next vsync
      clock += Math.min(0.1, (now - lastNow) / 1000);
      lastNow = now;
      last = now;
      frame(now);
    }
    raf = requestAnimationFrame(tick);
  }
  function start() {
    if (raf || reduced.matches || document.hidden || !document.hasFocus() || off()) return;
    lastNow = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  // The field only lives on the home screen; once a conversation starts it fades out.
  const host = canvas.parentElement as HTMLElement; // App mounts the canvas inside its pane
  // Also off in settings, and when the user switched the field off there (data-glyphs).
  const off = () =>
    host.classList.contains("chatting") || host.classList.contains("settings") || root.dataset.glyphs === "off";

  function addRipple(x: number, y: number, amp: number) {
    if (reduced.matches || off()) return;
    // Canvas sits inside .main, not at the window origin.
    const b = canvas.getBoundingClientRect();
    ripples.push({ x: x - b.left, y: y - b.top, amp, t0: clock });
    start();
  }

  // ---------- wiring
  const SKIP =
    'button, input, textarea, select, a, aside, [class*="composer"], [class*="menu"], [role="dialog"], [role="menu"]';
  document.addEventListener("pointerdown", (e) => {
    if (e.target instanceof Element && e.target.closest(SKIP)) return;
    addRipple(e.clientX, e.clientY, 1);
  });

  new ResizeObserver(scheduleResize).observe(canvas);
  // Stop drawing once the CSS fade to chat mode ends; resume on returning home,
  // redoing any resize/color work that was skipped meanwhile.
  new MutationObserver(() => {
    if (off()) {
      setTimeout(() => off() && stop(), 450);
      return;
    }
    if (stale) resize();
    start();
  }).observe(host, { attributes: true, attributeFilter: ["class"] });
  new MutationObserver(changeAgent).observe(root, { attributes: true, attributeFilter: ["data-agent"] });
  // The settings switch: off stops and wipes the canvas at once (no fade, the switch is the feedback).
  new MutationObserver(() => {
    if (off()) {
      stop();
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
      gctx.setTransform(1, 0, 0, 1, 0, 0);
      gctx.clearRect(0, 0, glowCv.width, glowCv.height);
      cloud = null;
      redrawAll = true; // drawn[] still lists the wiped cells
      return;
    }
    if (stale) resize();
    clock = 0;
    frame(0, true);
    start();
  }).observe(root, { attributes: true, attributeFilter: ["data-glyphs"] });
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
  addEventListener("blur", stop);
  addEventListener("focus", start);
  reduced.addEventListener("change", () => {
    stop();
    clock = 0;
    frame(0, true);
    start();
  });

  colors = readTarget();
  resize();
  start();
}
