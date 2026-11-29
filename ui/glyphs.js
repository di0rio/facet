// Background glyph field: a grid of random characters that shimmer under a drifting
// noise "cloud", glow near the bottom in the agent accent, and ripple on click.
// Deterministic hash per (col,row,tick) instead of per-cell state, so a frame costs
// one drawImage per cell from a pre-rendered atlas.
(() => {
  const CW = 7, CH = 15;            // cell size, CSS px
  const IDLE = 0.10;                // base glyph alpha
  const CHANGE_HZ = 2;              // glyph changes per cell per second
  const CLOUD_SCALE = 100, CLOUD_SPEED = 8; // px, px/s
  const BREATH_PERIOD = 10.5, BREATH_DEPTH = 0.24;
  const RIPPLE_SPEED = 600, RIPPLE_LIFE = 1.6, RIPPLE_WIDTH = 30;
  const IDLE_FRAME_MS = 50;         // 20fps is plenty for 2Hz glyph changes and slow drift
  const CLOUD_REFRESH = 0.25;       // s between cloud-mask recomputes (drift is 8px/s)
  const FADE_MS = 400;              // matches the CSS theme crossfade
  const CHARS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const NGLYPH = CHARS.length;

  const canvas = document.getElementById("glyphs");
  const ctx = canvas && canvas.getContext("2d");
  if (!ctx) return;
  const root = document.documentElement;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  let dpr = 1, w = 0, h = 0, cols = 0, rows = 0, cw = CW, ch = CH;
  let atlas = null, atlasDirty = true;
  let cloud = null, cloudT = -1;    // cached per-cell cloud mask
  let resizeRaf = 0, stale = false; // stale: resize/colors skipped while off(), redo on return
  let fade = null, fadeRaf = 0;
  let colors = { base: [255, 255, 255], primary: [217, 119, 87], rim: [[217, 119, 87]] };
  let ripples = [];
  let raf = 0, last = 0, clock = 0, lastNow = 0;

  // ---------- helpers
  function hash(a, b, c) {
    let x = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 2147483647)) | 0;
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  }
  const smooth = (t) => t * t * (3 - 2 * t);
  function vnoise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = smooth(x - xi), fy = smooth(y - yi);
    const a = hash(xi, yi, 7), b = hash(xi + 1, yi, 7), c = hash(xi, yi + 1, 7), d = hash(xi + 1, yi + 1, 7);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  function fbm(x, y) {
    return (vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 5, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3 + 9) * 0.15);
  }

  // Registered @property colors resolve to rgb()/rgba(); only the channels matter here.
  function parse(v, fallback) {
    const m = v && v.match(/[\d.]+/g);
    return m && m.length >= 3 ? [+m[0], +m[1], +m[2]] : fallback;
  }
  // The root's own colors are mid-transition after a data-agent change, so the target
  // is read from a transition-less probe that carries the same data-agent.
  let probe = null;
  function readTarget() {
    if (!probe) {
      probe = document.createElement("div");
      probe.style.cssText = "display:none;transition:none";
      document.body.appendChild(probe);
    }
    const agent = root.getAttribute("data-agent");
    if (agent === null) probe.removeAttribute("data-agent");
    else probe.setAttribute("data-agent", agent);
    const cs = getComputedStyle(probe);
    const get = (n, f) => parse(cs.getPropertyValue(n), f);
    const primary = get("--primary", colors.primary);
    return {
      base: get("--fg", [230, 230, 230]),
      primary,
      rim: [1, 2, 3, 4].map((i) => get("--rim-" + i, primary)),
    };
  }
  const mix3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  function mix(a, b, k) {
    return { base: mix3(a.base, b.base, k), primary: mix3(a.primary, b.primary, k), rim: a.rim.map((c, i) => mix3(c, b.rim[i], k)) };
  }

  function fadeStep(now) {
    fadeRaf = 0;
    const k = Math.min(1, (now - fade.t0) / FADE_MS);
    colors = mix(fade.from, fade.to, 1 - Math.pow(1 - k, 4)); // ~ cubic-bezier(.22,1,.36,1)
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
    if (off()) { // nobody sees it: snap, atlas is rebuilt when returning home
      colors = to; fade = null; atlasDirty = stale = true;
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
    const aw = NGLYPH * cw, ah = tints.length * ch;
    if (atlas.width !== aw || atlas.height !== ah) { atlas.width = aw; atlas.height = ah; }
    const a = atlas.getContext("2d");
    a.clearRect(0, 0, aw, ah);
    atlasDirty = false;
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
    resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; resize(); });
  }
  function resize() {
    if (off()) { stale = true; return; }
    stale = false;
    const ndpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    const W = Math.max(1, Math.round(w * ndpr)), H = Math.max(1, Math.round(h * ndpr));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    const ncw = Math.round(CW * ndpr), nch = Math.round(CH * ndpr);
    if (ndpr !== dpr || ncw !== cw || nch !== ch) atlasDirty = true;
    dpr = ndpr; cw = ncw; ch = nch;
    cols = Math.ceil(W / cw);
    rows = Math.ceil(H / ch);
    cloud = null;
    if (atlasDirty) buildAtlas();
    frame(lastNow, true);
  }

  // ---------- drawing
  function frame(now, force) {
    const t = clock;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const [pr, pg, pb] = colors.primary;

    // Horizon glow: vertical gradient plus slowly drifting lobes.
    const hz = H * 0.35;
    const g = ctx.createLinearGradient(0, H - hz, 0, H);
    g.addColorStop(0, `rgba(${pr},${pg},${pb},0)`);
    g.addColorStop(1, `rgba(${pr},${pg},${pb},0.14)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, H - hz, W, hz);
    const lobes = [0, 1, 2].map((i) => ({
      x: W * (0.2 + 0.3 * i) + Math.sin(t * 0.05 + i * 2.1) * W * 0.08,
      y: H * (1.02 + 0.03 * Math.sin(t * 0.07 + i)),
      r: Math.max(W, H) * (0.28 + 0.05 * i),
    }));
    for (const l of lobes) {
      const rg = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
      rg.addColorStop(0, `rgba(${pr},${pg},${pb},0.13)`);
      rg.addColorStop(1, `rgba(${pr},${pg},${pb},0)`);
      ctx.fillStyle = rg;
      ctx.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
    }

    ripples = ripples.filter((r) => t - r.t0 < RIPPLE_LIFE);
    const breath = 1 - BREATH_DEPTH * 0.5 * (1 + Math.sin((2 * Math.PI * t) / BREATH_PERIOD));
    const drift = t * CLOUD_SPEED;
    const cs = CLOUD_SCALE * dpr;

    // Cloud drift is slow, so the noise (the costliest per-cell part) is cached.
    if (!cloud || cloud.length !== cols * rows || t - cloudT >= CLOUD_REFRESH || t < cloudT) {
      cloud = new Float32Array(cols * rows);
      cloudT = t;
      for (let r = 0; r < rows; r++) {
        const y = r * ch + ch / 2;
        for (let c = 0; c < cols; c++) {
          const x = c * cw + cw / 2;
          // Thresholded noise leaves real gaps between clouds; a plain fbm reads as uniform static.
          const n = fbm((x + drift * dpr) / cs, (y + drift * 0.4 * dpr) / cs);
          cloud[r * cols + c] = smooth(Math.min(1, Math.max(0, (n - 0.42) / 0.26)));
        }
      }
    }

    for (let r = 0; r < rows; r++) {
      const y = r * ch + ch / 2;
      const hzK = Math.max(0, (y - (H - hz)) / hz);       // 0 above horizon band, 1 at bottom
      const hzA = hzK * hzK;
      for (let c = 0; c < cols; c++) {
        const x = c * cw + cw / 2;
        let a = IDLE * (0.12 + 1.15 * cloud[r * cols + c]) * breath;
        let row = 0;

        // Lobes add to the horizon band's accent weight.
        let glow = hzA;
        for (const l of lobes) {
          const d = Math.hypot(x - l.x, y - l.y) / l.r;
          if (d < 1) glow += (1 - d) * (1 - d) * 0.6;
        }
        if (glow > 0.05) {
          a += glow * 0.2;
          if (glow > 0.3) row = 1;
        }

        let ring = 0, tint = 0;
        for (const rp of ripples) {
          const age = t - rp.t0;
          const d = Math.hypot(x - rp.x * dpr, y - rp.y * dpr) / dpr;
          const k = (d - age * RIPPLE_SPEED) / RIPPLE_WIDTH;
          if (k > -3 && k < 3) {
            const v = Math.exp(-k * k) * (1 - age / RIPPLE_LIFE) * rp.amp;
            if (v > ring) { ring = v; tint = d / 140 + age; }
          }
        }
        if (ring > 0.01) {
          a += ring * 0.85;
          row = 2 + (Math.floor(tint * 2) % 4 + 4) % 4;
        }

        if (a < 0.015) continue;
        const tick = Math.floor(t * CHANGE_HZ + hash(c, r, 1));
        const h1 = hash(c, r, tick + 11), h2 = hash(c, r, tick + 97);
        const gi = h1 < 0.3 ? Math.floor(h2 * 10) : 10 + Math.floor(h2 * (NGLYPH - 10));
        ctx.globalAlpha = a > 1 ? 1 : a;
        ctx.drawImage(atlas, gi * cw, row * ch, cw, ch, c * cw, r * ch, cw, ch);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------- loop
  function tick(now) {
    raf = 0;
    const active = ripples.length > 0;
    if (active || now - last >= IDLE_FRAME_MS - 2) { // -2: rAF jitter would otherwise skip to the next vsync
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
  const host = canvas.parentElement;
  // Also off in settings, and when the user switched the field off there (data-glyphs).
  const off = () => host.classList.contains("chatting") || host.classList.contains("settings") || root.dataset.glyphs === "off";

  function addRipple(x, y, amp) {
    if (reduced.matches || off()) return;
    // Canvas sits inside .main, not at the window origin.
    const b = canvas.getBoundingClientRect();
    ripples.push({ x: x - b.left, y: y - b.top, amp, t0: clock });
    start();
  }

  // ---------- wiring
  const SKIP = 'button, input, textarea, select, a, aside, [class*="composer"], [class*="menu"], [role="dialog"], [role="menu"]';
  document.addEventListener("pointerdown", (e) => {
    if (e.target.closest && e.target.closest(SKIP)) return;
    addRipple(e.clientX, e.clientY, 1);
  });

  new ResizeObserver(scheduleResize).observe(canvas);
  // Stop drawing once the CSS fade to chat mode ends; resume on returning home,
  // redoing any resize/color work that was skipped meanwhile.
  new MutationObserver(() => {
    if (off()) { setTimeout(() => off() && stop(), 450); return; }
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
  reduced.addEventListener("change", () => { stop(); clock = 0; frame(0, true); start(); });

  colors = readTarget();
  resize();
  start();
})();
