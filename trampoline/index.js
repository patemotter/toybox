(function () {
  "use strict";

  // Sections:
  //   1. State and persistence
  //   2. Canvas sizing and layout
  //   3. Interaction and actions
  //   4. Coach, ghost hand and bottom bar
  //   5. Render loop
  //   6. Toybox init and debug hook

  const $ = (id) => document.getElementById(id);
  const cv = $("cv");
  const ctx = cv.getContext("2d");
  const stageEl = $("stage");

  // =========================================================================
  // 1. State and persistence
  // =========================================================================
  const STORE_KEY = "trampoline-v1";
  const COLORS = ["#FF595E", "#FFCA3A", "#8AC926", "#1982C4", "#9B5DE5", "#FF8C42"];
  const state = {
    step: 0,
    colorIndex: 0,
    pulses: [],
    ending: false,
    resting: false
  };

  function loadState() {
    if (Toybox.fresh()) return;
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
      if (saved && typeof saved === "object") {
        if (typeof saved.step === "number") state.step = saved.step;
        if (typeof saved.colorIndex === "number") state.colorIndex = saved.colorIndex % COLORS.length;
      }
    } catch (e) { /* ignore */ }
  }

  function saveState() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        step: state.step,
        colorIndex: state.colorIndex
      }));
    } catch (e) { /* ignore */ }
  }

  // =========================================================================
  // 2. Canvas sizing and layout
  // =========================================================================
  let W = 0, H = 0, DPR = 1;

  function resize() {
    const rect = stageEl.getBoundingClientRect();
    W = Math.max(1, Math.round(rect.width));
    H = Math.max(1, Math.round(rect.height));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  function targetPoint() {
    return { x: W * 0.5, y: H * 0.5, r: Math.min(W, H) * 0.16 };
  }

  function toViewport(x, y) {
    const r = cv.getBoundingClientRect();
    return [r.left + x, r.top + y];
  }

  // =========================================================================
  // 3. Interaction and actions
  // =========================================================================
  function locked() {
    return state.ending || state.resting;
  }

  function doStep(x, y) {
    if (locked()) return;
    state.step += 1;
    state.colorIndex = (state.colorIndex + 1) % COLORS.length;
    const pt = targetPoint();
    state.pulses.push({
      x: typeof x === "number" ? x : pt.x,
      y: typeof y === "number" ? y : pt.y,
      r: 18,
      maxR: Math.min(W, H) * 0.36,
      alpha: 1,
      color: COLORS[state.colorIndex]
    });
    coach.step("Tap again for the next color.");
    ghost.poke();
    saveState();
  }

  function resetPlay() {
    if (locked()) return;
    state.step = 0;
    state.colorIndex = 0;
    state.pulses.length = 0;
    coach.step("Tap the ring to start.");
    ghost.poke();
    saveState();
  }

  function surprise() {
    if (locked()) return;
    const pt = targetPoint();
    for (let i = 0; i < 3; i++) {
      state.pulses.push({
        x: pt.x + (i - 1) * pt.r * 0.8,
        y: pt.y,
        r: 14,
        maxR: Math.min(W, H) * 0.42,
        alpha: 1,
        color: COLORS[(state.colorIndex + i) % COLORS.length]
      });
    }
    state.step += 1;
    state.colorIndex = (state.colorIndex + 2) % COLORS.length;
    ghost.poke();
    saveState();
  }

  cv.addEventListener("pointerdown", (e) => {
    const r = cv.getBoundingClientRect();
    doStep(e.clientX - r.left, e.clientY - r.top);
  });

  // =========================================================================
  // 4. Coach, ghost hand and bottom bar
  // =========================================================================
  const coach = Toybox.coach($("coach"));
  coach.step("Tap the ring to start.");

  const ghost = Toybox.ghost({
    max: 3,
    plan: () => {
      if (locked()) return null;
      const pt = targetPoint();
      return { tap: true, pts: [toViewport(pt.x, pt.y)] };
    }
  });

  Toybox.bar($("bottom"), { onNew: resetPlay, onSurprise: surprise });

  // =========================================================================
  // 5. Render loop
  // =========================================================================
  let lastTs = 0;

  function draw(ts) {
    const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
    lastTs = ts;

    ctx.clearRect(0, 0, W, H);
    const pt = targetPoint();

    // Soft target disc
    ctx.save();
    ctx.fillStyle = COLORS[state.colorIndex];
    ctx.strokeStyle = "#1D2340";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Gentle inviting ring
    const wave = 1 + Math.sin(ts * 0.004) * 0.06;
    ctx.strokeStyle = "#FFC93C";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pt.r * 1.18 * wave, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Expanding touch ripples
    for (let i = state.pulses.length - 1; i >= 0; i--) {
      const p = state.pulses[i];
      p.r += (p.maxR - p.r) * Math.min(1, dt * 4.5);
      p.alpha -= dt * 1.2;
      if (p.alpha <= 0.02) {
        state.pulses.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    requestAnimationFrame(draw);
  }

  // =========================================================================
  // 6. Toybox init and debug hook
  // =========================================================================
  loadState();
  resize();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveState(); });
  window.addEventListener("pagehide", saveState);

  Toybox.init({
    app: "trampoline",
    badge: $("tbadge"),
    timerIntro: "When time is up, play pauses until next time.",
    restLine: "Trampoline" + " is resting.",
    restLine2: "It will be right here next time.",
    onEnding: (done) => { state.ending = true; done(); },
    onRest: () => { state.resting = true; },
    onWake: () => { state.ending = false; state.resting = false; }
  });

  if (/[?&]debug\b/.test(location.search)) {
    window.__toybox = {
      state: () => ({ step: state.step, color: COLORS[state.colorIndex], coach: coach.text() }),
      next: () => { doStep(); return window.__toybox.state(); },
      reset: () => { resetPlay(); return window.__toybox.state(); }
    };
  }

  requestAnimationFrame(draw);
})();
