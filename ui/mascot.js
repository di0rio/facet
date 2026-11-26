// Pixel mascot that sits on the composer's top edge, after prism's companions.
// Sprites are Facet's own; only the idea (canvas pixel art, discrete clock, states tied to
// the agent, drag and drop) comes from prism. One mascot for now: Claude's.
"use strict";

const mascot = (() => {
  const PX = 3; // one sprite cell = 3 CSS pixels, like prism
  const COLS = 16;
  const ROWS = 14; // 10 for the body plus headroom for the bob and the "z"s
  const BODY_TOP = 4;
  const COLORS = { c: "#D97757", s: "#B5603F", o: "#141413", z: "#F2EFE9" };

  const BODY = [
    "...cccccccccc...",
    "..cccccccccccc..",
    "..ccoccccccocc..",
    "..ccoccccccocc..",
    "..cccccccccccc..",
    "cccccccccccccccc",
    ".cccccccccccccc.",
    "..ssssssssssss..",
  ];
  const EYES_SHUT = ["..cccccccccccc..", "..ccsccccccscc.."];
  const LEGS = [
    ["..s.s......s.s..", "..s.s......s.s.."],
    ["...s.s....s.s...", "...s.s....s.s..."],
  ];
  const Z = ["zzz", ".z.", "zzz"];

  const SLEEP_AFTER = 60_000;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const canvas = document.createElement("canvas");
  canvas.className = "mascot";
  canvas.setAttribute("aria-hidden", "true");
  canvas.title = "Arraste para brincar";
  const ctx = canvas.getContext("2d");

  let state = "idle"; // idle | reading | sleeping
  let tick = 0;
  let blink = false;
  let lastActivity = performance.now();
  let timer = 0;
  // Drag offset from the resting spot; y <= 0 means above the composer's edge.
  let pos = { x: 0, y: 0 };
  let vy = 0;
  let dragging = null;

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
        ctx.fillStyle = COLORS[cell];
        ctx.fillRect(left + x, top + y, 1, 1);
      });
    });
  }

  function draw() {
    ctx.clearRect(0, 0, COLS, ROWS);
    const reading = state === "reading" && !reduced.matches;
    const bob = reading && tick % 2 ? -1 : 0;
    const body = [...BODY];
    if (blink || state === "sleeping") body.splice(2, 2, ...EYES_SHUT);
    paint(body, BODY_TOP + bob);
    paint(LEGS[reading ? tick % 2 : 0], BODY_TOP + BODY.length);
    if (state === "sleeping" && !reduced.matches) {
      // The "z" drifts up and to the side over three ticks, then starts again.
      const step = tick % 3;
      paint(Z, 2 - step, 12 - step);
    }
  }

  function schedule() {
    clearTimeout(timer);
    if (canvas.hidden || document.hidden) return;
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

  // Keep the mascot over the composer horizontally, wherever it was dropped.
  function clampX() {
    const host = canvas.parentElement.getBoundingClientRect();
    const r = canvas.getBoundingClientRect();
    const restLeft = r.left - pos.x;
    pos.x = Math.min(Math.max(pos.x, host.left + 8 - restLeft), host.right - 8 - r.width - restLeft);
  }

  function fall() {
    if (dragging) return;
    if (reduced.matches) {
      pos.y = 0;
      return place();
    }
    vy += 1.4;
    pos.y = Math.min(0, pos.y + vy);
    if (pos.y === 0) {
      vy = Math.abs(vy) > 4 ? -vy * 0.35 : 0; // a small bounce, then rest
      if (vy === 0) return place();
    }
    place();
    requestAnimationFrame(fall);
  }

  canvas.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation(); // the composer would grab focus for the textarea
    canvas.setPointerCapture(e.pointerId);
    dragging = { x: e.clientX - pos.x, y: e.clientY - pos.y };
    canvas.classList.add("held");
    wake();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    pos.x = e.clientX - dragging.x;
    pos.y = Math.min(0, e.clientY - dragging.y);
    place();
  });
  const drop = () => {
    if (!dragging) return;
    dragging = null;
    canvas.classList.remove("held");
    clampX();
    vy = 0;
    fall();
  };
  canvas.addEventListener("pointerup", drop);
  canvas.addEventListener("pointercancel", drop);
  document.addEventListener("visibilitychange", schedule);

  size();
  draw();

  return {
    mount(host) {
      host.append(canvas);
      schedule();
    },
    setAgent(name) {
      canvas.hidden = name !== "claude";
      schedule();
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
