// Pixel mascot that sits on the composer's top edge, after prism's companions.
// Sprites are Facet's own; only the idea (canvas pixel art, discrete clock, states tied to
// the agent, drag and drop) comes from prism. One mascot per agent, each its own species.
"use strict";

const mascot = (() => {
  const PX = 3; // one sprite cell = 3 CSS pixels, like prism
  const COLS = 16;
  const ROWS = 14; // 10 for the body plus headroom for the bob and the "z"s
  const BODY_TOP = 4;

  // body: 8 rows; shut: replaces body rows 2-3 (eyes closed); legs: two walk frames of 2 rows.
  const SPRITES = {
    // Claude: wide coral blob on four little legs.
    claude: {
      colors: { c: "#D97757", s: "#B5603F", o: "#141413", z: "#F2EFE9" },
      body: [
        "...cccccccccc...",
        "..cccccccccccc..",
        "..ccoccccccocc..",
        "..ccoccccccocc..",
        "..cccccccccccc..",
        "cccccccccccccccc",
        ".cccccccccccccc.",
        "..ssssssssssss..",
      ],
      shut: ["..cccccccccccc..", "..ccsccccccscc.."],
      legs: [
        ["..s.s......s.s..", "..s.s......s.s.."],
        ["...s.s....s.s...", "...s.s....s.s..."],
      ],
    },
    // Gemini: blue ghost with twin horns and a wavy hem.
    gemini: {
      colors: { b: "#4285F4", s: "#2F63C0", o: "#141413", z: "#E8F0FE" },
      body: [
        "..bb........bb..",
        "..bbbbbbbbbbbb..",
        ".bbbobbbbbbobbb.",
        ".bbbobbbbbbobbb.",
        ".bbbbbbbbbbbbbb.",
        ".bbbbbbbbbbbbbb.",
        ".bbbbbbbbbbbbbb.",
        ".ssssssssssssss.",
      ],
      shut: [".bbbbbbbbbbbbbb.", ".bbbsbbbbbbsbbb."],
      legs: [
        [".s.s.s.ss.s.s.s.", ".s.s.s.ss.s.s.s."],
        ["..s.s.s..s.s.s..", "..s.s.s..s.s.s.."],
      ],
    },
    // Codex: teal square robot with an antenna and two stubby feet.
    codex: {
      colors: { g: "#10A37F", s: "#0B7A5E", o: "#0B1F1A", z: "#E6F6F1" },
      body: [
        ".......gg.......",
        ".gggggggggggggg.",
        ".ggoogggggggoog.",
        ".ggoogggggggoog.",
        ".gggggggggggggg.",
        ".gggggggggggggg.",
        ".gggggggggggggg.",
        ".ssssssssssssss.",
      ],
      shut: [".gggggggggggggg.", ".ggssgggggggssg."],
      legs: [
        ["..ss........ss..", "..ss........ss.."],
        ["...ss......ss...", "...ss......ss..."],
      ],
    },
    // Grok: dark cat with ear tufts; the white rim (CSS, see .mascot[data-pet]) lifts it off black.
    grok: {
      colors: { g: "#2E2E2E", s: "#1C1C1C", o: "#F2F2F2", l: "#8A8A8A", z: "#F2F2F2" },
      body: [
        "..gg........gg..",
        "..gggggggggggg..",
        ".gggoggggggoggg.",
        ".gggoggggggoggg.",
        ".gggggggggggggg.",
        ".gggggggggggggg.",
        "..gggggggggggg..",
        "..ssssssssssss..",
      ],
      shut: [".gggggggggggggg.", ".gggllggggllggg."],
      legs: [
        ["..ss........ss..", "..ss........ss.."],
        ["...ss......ss...", "...ss......ss..."],
      ],
    },
    // Cursor: violet cube-headed bot with an antenna.
    cursor: {
      colors: { g: "#A78BFA", s: "#6D52C9", o: "#1B1530", l: "#6D52C9", z: "#E9E3FF" },
      body: [
        ".......ss.......",
        "..gggggggggggg..",
        "..ggooggggoogg..",
        "..ggooggggoogg..",
        "..gggggggggggg..",
        "..gggssssssggg..",
        "..gggggggggggg..",
        "..ssssssssssss..",
      ],
      shut: ["..gggggggggggg..", "..ggllggggllgg.."],
      legs: [
        ["...ss......ss...", "...ss......ss..."],
        ["....ss....ss....", "....ss....ss...."],
      ],
    },
    // OpenCode: amber terminal block with a prompt cursor for a mouth.
    opencode: {
      colors: { g: "#F5C451", s: "#B98A22", o: "#2A2110", l: "#B98A22", z: "#FFF3D1" },
      body: [
        ".gggggggggggggg.",
        ".gggggggggggggg.",
        ".ggoogggggggoog.",
        ".ggoogggggggoog.",
        ".gggggggggggggg.",
        ".gggggooooggggg.",
        ".gggggggggggggg.",
        ".ssssssssssssss.",
      ],
      shut: [".gggggggggggggg.", ".ggllggggggllgg."],
      legs: [
        ["..ss........ss..", "..ss........ss.."],
        ["...ss......ss...", "...ss......ss..."],
      ],
    },
  };
  const Z = ["zzz", ".z.", "zzz"];

  const SLEEP_AFTER = 60_000;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const canvas = document.createElement("canvas");
  canvas.className = "mascot";
  canvas.setAttribute("aria-hidden", "true");
  canvas.title = "Arraste para brincar";
  const ctx = canvas.getContext("2d");

  let agent = "";
  let sprite = SPRITES.claude;
  let swapAnims = []; // running swap animations, cancelled when the agent changes again
  let swapping = false;
  let squash = null; // landing squash, one at a time
  let state = "idle"; // idle | reading | sleeping
  let tick = 0;
  let blink = false;
  let lastActivity = performance.now();
  let timer = 0;
  // Drag offset from the resting spot; y <= 0 means above the composer's edge.
  let pos = { x: 0, y: 0 };
  let vx = 0; // px/ms
  let vy = 0;
  let dragging = null;
  let samples = []; // last pointermove samples, to estimate the throw velocity
  let raf = 0;
  let bounds = [0, 0];
  const G = 0.005; // px/ms²

  function size() {
    const dpr = devicePixelRatio || 1;
    canvas.width = COLS * PX * dpr;
    canvas.height = ROWS * PX * dpr;
    canvas.style.width = `${COLS * PX}px`;
    canvas.style.height = `${ROWS * PX}px`;
    ctx.setTransform(dpr * PX, 0, 0, dpr * PX, 0, 0);
  }

  function paint(rows, top, left = 0) {
    rows.forEach((row, y) => {
      [...row].forEach((cell, x) => {
        if (cell === ".") return;
        ctx.fillStyle = sprite.colors[cell];
        ctx.fillRect(left + x, top + y, 1, 1);
      });
    });
  }

  function draw() {
    ctx.clearRect(0, 0, COLS, ROWS);
    const reading = state === "reading" && !reduced.matches;
    const bob = reading && tick % 2 ? -1 : 0;
    const body = [...sprite.body];
    if (blink || state === "sleeping") body.splice(2, 2, ...sprite.shut);
    paint(body, BODY_TOP + bob);
    paint(sprite.legs[reading ? tick % 2 : 0], BODY_TOP + sprite.body.length);
    if (state === "sleeping" && !reduced.matches) {
      // The "z" drifts up and to the side over three ticks, then starts again.
      const step = tick % 3;
      paint(Z, 2 - step, 12 - step);
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (swapping || document.hidden) return;
    let wait;
    if (state === "reading") wait = 220;
    else if (state === "sleeping") wait = 600;
    else wait = blink ? 140 : 2200 + Math.random() * 3000;
    timer = setTimeout(step, wait);
  }

  function step() {
    tick++;
    if (state === "idle") {
      blink = !blink;
      if (!blink && performance.now() - lastActivity > SLEEP_AFTER) state = "sleeping";
    }
    draw();
    schedule();
  }

  function wake() {
    lastActivity = performance.now();
    if (state === "sleeping") {
      state = "idle";
      draw();
      schedule();
    }
  }

  function place() {
    canvas.style.translate = `${pos.x}px ${pos.y}px`;
  }

  // Horizontal limits that keep the mascot over the composer, wherever it was dropped.
  function limits() {
    const host = canvas.parentElement.getBoundingClientRect();
    const r = canvas.getBoundingClientRect();
    const restLeft = r.left - pos.x;
    return [host.left + 8 - restLeft, host.right - 8 - r.width - restLeft];
  }

  // Time-based so the fall feels the same at 60 and 144 Hz.
  let last = 0;
  function fall(t) {
    raf = 0;
    if (dragging) return;
    const dt = last ? Math.min(t - last, 32) : 16;
    last = t;
    vy += G * dt;
    pos.y += vy * dt;
    pos.x += vx * dt;
    vx *= 0.9 ** (dt / 16); // friction
    let landed = 0;
    if (pos.y >= 0) {
      pos.y = 0;
      if (Math.abs(vy) > 0.24) {
        landed = Math.abs(vy);
        vy = -vy * 0.35; // a small bounce, then rest
      } else vy = 0;
    }
    const [lo, hi] = bounds;
    const edge = Math.min(Math.max(pos.x, lo), hi);
    if (edge !== pos.x) {
      if ((pos.x < lo && vx < 0) || (pos.x > hi && vx > 0)) vx = -vx * 0.5; // bounce off the edge
      pos.x += (edge - pos.x) * (1 - Math.exp(-dt / 90)); // and ease back in, no snap
    }
    place();
    if (landed > 0.3 && !reduced.matches) {
      squash?.cancel(); // consecutive bounces restart from rest, not from a half-squashed frame
      // Harder landing, deeper squash.
      squash = canvas.animate([{ scale: `1 ${1 - Math.min(0.16, landed * 0.3)}` }, { scale: "1 1" }], {
        duration: 180,
        easing: "cubic-bezier(.34,1.4,.64,1)",
      });
    }
    const settled = pos.y === 0 && vy === 0 && Math.abs(vx) < 0.01 && Math.abs(edge - pos.x) < 0.5;
    if (settled) {
      pos.x = edge;
      return place();
    }
    raf = requestAnimationFrame(fall);
  }

  // Four accent pixels burst from the body when the new pet lands. They follow the drag offset
  // and remove themselves, so they never outlive their animation (cancel() fires oncancel too).
  function sparks() {
    const host = canvas.parentElement;
    if (!host) return [];
    const cx = canvas.offsetLeft + pos.x + canvas.offsetWidth / 2;
    const cy = canvas.offsetTop + pos.y + canvas.offsetHeight * 0.6;
    return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dy]) => {
      const el = document.createElement("span");
      el.className = "mascot-spark";
      el.style.left = `${cx - 1.5}px`;
      el.style.top = `${cy - 1.5}px`;
      host.append(el);
      const a = el.animate(
        [
          { transform: "translate(0, 0)", opacity: 1 },
          { transform: `translate(${dx * 16}px, ${dy * 14}px) scale(.5)`, opacity: 0 },
        ],
        { duration: 260, delay: 60, easing: "cubic-bezier(.22, 1, .36, 1)", fill: "backwards" },
      );
      a.onfinish = a.oncancel = () => el.remove();
      return a;
    });
  }

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation(); // the composer would grab focus for the textarea
    cancelAnimationFrame(raf); // no second loop when grabbed mid-fall
    raf = 0;
    canvas.setPointerCapture(e.pointerId);
    dragging = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    samples = [];
    canvas.classList.add("held");
    wake();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    pos.x = e.clientX - dragging.x;
    pos.y = Math.min(0, e.clientY - dragging.y);
    samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (samples.length > 5) samples.shift();
    place();
  });
  const drop = () => {
    if (!dragging) return;
    dragging = null;
    canvas.classList.remove("held");
    vx = vy = 0;
    const a = samples[0];
    const b = samples[samples.length - 1];
    // Held still before letting go means no throw.
    if (b && b.t > a.t && performance.now() - b.t < 80) {
      const cap = (v) => Math.max(-1.5, Math.min(1.5, v));
      vx = cap((b.x - a.x) / (b.t - a.t));
      vy = Math.max(-1.1, cap((b.y - a.y) / (b.t - a.t))); // upward cap: it must stay on screen
    }
    bounds = limits();
    last = 0;
    if (reduced.matches) {
      pos.y = 0;
      pos.x = Math.min(Math.max(pos.x, bounds[0]), bounds[1]);
      vx = vy = 0;
      return place();
    }
    raf = requestAnimationFrame(fall);
  };
  canvas.addEventListener("pointerup", drop);
  canvas.addEventListener("pointercancel", drop);
  document.addEventListener("visibilitychange", schedule);

  // Draw the saved pet from the first frame; app.js only calls setAgent after fonts load.
  let saved = "";
  try {
    saved = localStorage.getItem("facet.agent") || "";
  } catch {}
  saved ||= document.documentElement.dataset.agent || ""; // theme.js sets it before paint
  if (SPRITES[saved]) {
    sprite = SPRITES[saved];
    canvas.dataset.pet = saved;
  }

  size();
  draw();

  return {
    mount(host) {
      host.append(canvas);
      schedule();
    },
    // First call sets the sprite; later ones squash and shrink out, swap while invisible,
    // then pop in with a spring overshoot and a few sparks (~440ms, in step with the theme fade).
    setAgent(name) {
      if (name === agent) return;
      const first = !agent;
      agent = name;
      if (swapping) return; // still shrinking out: the pending apply() picks up the latest agent
      // Mid pop-in: shrink out from the frame on screen, not from full size (that was a visible flash).
      const now = getComputedStyle(canvas);
      const from = { transform: now.transform, opacity: now.opacity };
      swapAnims.forEach((a) => a.cancel());
      swapAnims = [];
      const apply = () => {
        swapping = false;
        sprite = SPRITES[agent] || SPRITES.claude; // the latest pick, even if it changed meanwhile
        canvas.dataset.pet = agent; // not data-agent: the theme's [data-agent] selectors would match the canvas too
        draw();
        schedule();
      };
      if (first) return apply();
      swapping = true;
      clearTimeout(timer);
      // `transform` only: drag uses the separate `translate` and the landing squash `scale`, so they compose.
      const reduce = reduced.matches;
      const out = canvas.animate(
        reduce
          ? [{ opacity: from.opacity }, { opacity: 0 }]
          : [
              from,
              { transform: "scale(1.06, .86)", opacity: 1, offset: 0.4 }, // anticipation
              { transform: "translateY(4px) scale(.6)", opacity: 0 },
            ],
        { duration: reduce ? 80 : 170, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "forwards" },
      );
      swapAnims = [out];
      out.onfinish = () => {
        apply();
        const pop = canvas.animate(
          reduce
            ? [{ opacity: 0 }, { opacity: 1 }]
            : [
                { transform: "translateY(6px) scale(.6)", opacity: 0 },
                { transform: "translateY(-1px) scale(1.06)", opacity: 1, offset: 0.55 },
                { transform: "none", opacity: 1 },
              ],
          { duration: reduce ? 120 : 270, easing: "cubic-bezier(.22, 1, .36, 1)" },
        );
        swapAnims = [pop];
        out.cancel(); // pop covers the same frames, so no flash of the old state
        if (!reduce) swapAnims.push(...sparks());
      };
    },
    setReading(on) {
      state = on ? "reading" : "idle";
      blink = false;
      wake();
      draw();
      schedule();
    },
    activity: wake,
  };
})();
