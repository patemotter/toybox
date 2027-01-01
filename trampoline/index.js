(function () {
  "use strict";

  // One kid on one trampoline. Free bounce: the kid never stops bouncing; a tap or a pull on the mat is stored and
  // used on the next landing, so timing never matters. A trick button makes the kid jump high enough on the next landing
  // and do that trick. Rhythm: a circle closes in on
  // the mat and reaches the ring as the kid lands; a tap near that moment counts one more bounce in a row.
  //
  // Sections:
  //   1. State
  //   2. Canvas sizing and layout
  //   3. The bounce (air, mat going down, mat coming up)
  //   4. Helping: tap or pull (Free bounce)
  //   5. Rhythm: the closing circle and the streak
  //   6. Drawing: garden, trampoline, kid, effects
  //   7. Coach, ghost hand, trick buttons and mode tabs
  //   8. Loop, Toybox init and debug hook

  const $ = (id) => document.getElementById(id);
  const cv = $("cv"), ctx = cv.getContext("2d"), stageEl = $("stage"), streakEl = $("streak"), tricksEl = $("tricks");
  const INK = "#1D2340";
  const reduceMotion = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // =========================================================================
  // 1. State
  // =========================================================================
  const STORE_KEY = "trampoline-v1";   // sessionStorage: the mode and the streak, kept over a reload only
  const state = { mode: "free", streak: 0, over: false, ending: false, resting: false };

  // A random kid for each visit: the same one the whole visit (reloads too), and never the same skin, hair style,
  // shirt color, legs or pattern as last time.
  const KID_KEY = "trampoline-kid-v1";   // localStorage: the last kid, only to bring a different one next time
  const LOOKS = [                         // skin, with hair colors that go with it
    ["#FBD9BD", ["#E8B84A", "#B5532A", "#6B432B", "#2E2430"]],
    ["#EDBE94", ["#5B3A26", "#2E2430", "#B5532A"]],
    ["#D9A074", ["#5B3A26", "#2E2430"]],
    ["#B87A4E", ["#2E2430", "#4A2C1E"]],
    ["#94593A", ["#2E2430", "#4A2C1E"]],
    ["#74452E", ["#241C26", "#3A241C"]]
  ];
  const HAIR = ["short", "buzz", "afro", "long", "ponytail", "buns", "braids"];
  const SHIRTS = ["#FF7A3D", "#FFC93C", "#3CB371", "#E5527A", "#8E63D9", "#38B6C9"];
  const BOTTOMS = ["#2F6FD6", "#3D4673", "#C43D4B", "#2E8B6A", "#7A5BC2", "#B98A4E"];
  const SOCKS = ["#FFFFFF", "#FFC93C", "#FF8FB0", "#7FD4F0", "#9BE08A"];
  const SLEEVES = ["short", "long"], LEGS = ["shorts", "pants", "skirt"], PATTERNS = ["plain", "stripes", "star", "dots"];
  let kid = null;
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  const kidOk = (k) => !!k && typeof k === "object" && HAIR.includes(k.hair) && SLEEVES.includes(k.sleeves) && LEGS.includes(k.legs) && PATTERNS.includes(k.pattern) &&
    ["skin", "hairColor", "shirt", "bottom", "socks"].every((n) => /^#[0-9A-F]{6}$/i.test(k[n]));
  function newKid() {
    let old = null;
    try { old = JSON.parse(localStorage.getItem(KID_KEY) || "null"); } catch (e) { /* ignore */ }
    const look = any(LOOKS.filter((l) => !old || l[0] !== old.skin));
    const other = (list, key) => any(list.filter((v) => !old || v !== old[key]));
    kid = { skin: look[0], hairColor: any(look[1]), hair: other(HAIR, "hair"),
      shirt: other(SHIRTS, "shirt"), sleeves: any(SLEEVES), pattern: other(PATTERNS, "pattern"),
      legs: other(LEGS, "legs"), bottom: other(BOTTOMS, "bottom"), socks: any(SOCKS), glasses: Math.random() < 0.25 };
    try { localStorage.setItem(KID_KEY, JSON.stringify(kid)); } catch (e) { /* ignore */ }
  }

  function load() {
    if (Toybox.fresh()) return;
    try {
      const s = JSON.parse(sessionStorage.getItem(STORE_KEY) || "null");
      if (!s) return;
      if (kidOk(s.kid)) kid = s.kid;
      if (s.mode === "rhythm") state.mode = "rhythm";
      if (s.streak > 0) { state.streak = Math.floor(s.streak); state.over = !!s.over; }
    } catch (e) { /* ignore */ }
  }
  function save() {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify({ mode: state.mode, streak: state.streak, over: state.over, kid })); } catch (e) { /* ignore */ }
  }
  const locked = () => state.ending || state.resting || Toybox.timer.locked();

  // =========================================================================
  // 2. Canvas sizing and layout (the scene is in metres, y up from the resting mat)
  // =========================================================================
  const RX = 1.5, RY = 0.46, FRAME = 1.17;   // mat radii; the frame is this much bigger
  const GROUND = 0.8, KID = 1.45;
  let W = 1, H = 1, DPR = 1, S = 100, X0 = 0, Y0 = 0, hMax = 2, bg = null, stripH = 0;

  function resize() {
    const r = stageEl.getBoundingClientRect(), oldMax = hMax;
    W = Math.max(1, Math.round(stageEl.clientWidth || r.width));
    H = Math.max(1, Math.round(stageEl.clientHeight || r.height));
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    // Upright, the trick buttons lie on the grass under the trampoline: keep that strip free in both modes.
    const strip = matchMedia("(orientation: landscape)").matches ? 0 : tricksEl.offsetHeight || stripH;
    stripH = strip;
    S = Math.min(W / 3.9, (H - strip) / 4.6);
    X0 = W / 2;
    Y0 = H - strip - S * (GROUND + (strip ? 0.4 : 0.62));
    hMax = clamp(Y0 / S - KID - 0.15, 1, 3.1);
    if (jump.phase === "air" && jump.h > hMax && oldMax !== hMax) {
      const p = jump.t / airTime(jump.h);
      jump.h = hMax; jump.t = p * airTime(hMax);
    }
    paintGarden();
  }
  function toViewport(x, y) { const r = cv.getBoundingClientRect(); return [r.left + x, r.top + y]; }

  // =========================================================================
  // 3. The bounce
  // =========================================================================
  const G = 5;            // slower than real gravity: a calm pace
  const REST_H = 0.32;    // the small bounce the kid keeps up alone
  const jump = { phase: "air", t: 0, h: REST_H, d: 0.2, vin: 0, vout: 0, trick: null, flips: 0, dir: 1, n: 0 };
  let stored = 0;         // help waiting for the next landing, 0..1
  const TRICKS = ["star", "flip", "toes", "spin"];   // Rhythm gives them in this order
  const QUEUE = 3;        // tricks that can wait for a landing (Free bounce)
  const queue = [];       // pressed trick buttons, one for each coming landing
  let nextTrick = 0;
  let settled = null;     // called once the kid stands still (the timer's wind-down)
  const speed = (h) => Math.sqrt(2 * G * h);
  const airTime = (h) => 2 * speed(h) / G;

  function land() {
    jump.vin = speed(jump.h);
    const help = Math.max(stored, holdDepth());
    jump.d = 0.1 + 0.055 * jump.vin + 0.09 * help;
    jump.phase = "down"; jump.t = 0;
    if (state.mode === "rhythm") beat.landed = clock;
  }
  function pushOff() {
    const help = Math.max(stored, holdDepth());
    let h;
    if (state.ending || state.resting) h = jump.h * 0.45;
    else if (state.mode === "rhythm") h = beat.hit ? 1.6 : 1.2;
    else h = REST_H + (jump.h - REST_H) * 0.8 + help * 1.3;
    const picked = !state.ending && state.mode === "free" && queue.length ? queue.shift() : null;
    // A trick button always brings enough height for its trick.
    if (picked) { h = Math.max(h, picked === "flip" ? 1.9 : 1.6); showQueue(); }
    if (state.ending && h < 0.04) {
      jump.phase = "still"; jump.t = 0; jump.h = 0; jump.d = 0.1;
      if (settled) { const f = settled; settled = null; f(); }
      return;
    }
    if (help > 0 || picked || (state.mode === "rhythm" && beat.hit)) burst(0.6 + help * 0.6);
    stored = 0;
    jump.h = clamp(h, 0.03, hMax);
    jump.vout = speed(jump.h);
    jump.phase = "up"; jump.t = 0;
    // Free bounce: the trick he picked, else a plain bounce. Rhythm: every fourth in a row earns the next trick.
    const earned = state.mode === "rhythm" && !state.ending && beat.hit && state.streak % 4 === 0;
    jump.trick = earned ? TRICKS[nextTrick++ % TRICKS.length] : picked;
    jump.flips = jump.trick === "flip" ? (jump.h >= 2.4 ? 2 : 1) : 0;
    if (jump.trick) jump.dir = -jump.dir;
  }
  function stepJump(dt) {
    let left = dt, guard = 0;
    while (left > 0 && guard++ < 8) {
      const j = jump;
      if (j.phase === "still") return;
      const dur = j.phase === "air" ? airTime(j.h) : (Math.PI / 2) * j.d / (j.phase === "down" ? j.vin : j.vout);
      const use = Math.min(left, dur - j.t);
      j.t += use; left -= use;
      if (j.t < dur - 1e-6) return;
      if (j.phase === "air") land();
      else if (j.phase === "down") pushOff();
      else { j.phase = "air"; j.t = 0; j.n++; if (state.mode === "rhythm") startBeat(); }
    }
  }
  // Height of the kid's feet over the resting mat (below 0 = the mat is stretched).
  function feetY() {
    const j = jump;
    if (j.phase === "air") return Math.max(0, speed(j.h) * j.t - G * j.t * j.t / 2);
    if (j.phase === "down") return -j.d * Math.sin(j.t * j.vin / j.d);
    if (j.phase === "up") return -j.d * Math.cos(j.t * j.vout / j.d);
    return -0.1;
  }

  // =========================================================================
  // 4. Helping: tap or pull (Free bounce)
  // =========================================================================
  const pulls = {};       // pointerId -> pull 0..1, while a finger is down
  const wob = { y: 0, v: 0 };   // the mat's own little shake after a touch
  const fx = [];          // rings that grow from the mat
  function holdDepth() { let d = 0; for (const k in pulls) d = Math.max(d, pulls[k]); return d; }
  const pullPx = () => clamp(S * 0.9, 60, 150);

  function help(amount, x) {
    if (locked()) return;
    stored = clamp(stored + amount, 0, 1);
    fx.push({ kind: "touch", x: clamp((x - X0) / S, -RX * 0.8, RX * 0.8), t: 0 });
    ghost.learned(amount > 0.5 ? "pull" : "tap");
  }
  function pickTrick(id) {
    if (locked() || state.mode !== "free") return;
    if (queue.length >= QUEUE) queue[QUEUE - 1] = id; else queue.push(id);
    wob.v -= 1.6;
    showQueue(); ghost.poke();
  }
  // A waiting trick's button stays yellow until the kid takes off for it.
  function showQueue() {
    TRICKS.forEach((id) => { const b = tiles.button(id); if (b) b.classList.toggle("is-next", queue.includes(id)); });
  }
  function burst(size) { fx.push({ kind: "ring", t: 0, size }); }

  Toybox.press(cv, {
    any: true,
    down: (part, e) => {
      wob.v -= 1.6;
      if (state.mode === "rhythm") { tapBeat(); return; }
      pulls[e.pointerId] = 0.12;
    },
    move: (part, e, s) => {
      if (e.pointerId in pulls) pulls[e.pointerId] = clamp(0.12 + s.dy / pullPx(), 0.12, 1);
    },
    up: (part, e, s) => {
      if (!(e.pointerId in pulls)) return;
      const d = pulls[e.pointerId];
      delete pulls[e.pointerId];
      wob.y = Math.min(wob.y, -d * 0.2);
      if (state.mode === "free") help(Math.max(0.45, d), s.x - cv.getBoundingClientRect().left);
    }
  });

  // =========================================================================
  // 5. Rhythm: the closing circle and the streak
  // =========================================================================
  const EARLY = 0.42, LATE = 0.34;   // seconds around the landing in which a tap counts
  const beat = { on: false, due: 0, from: 0, landed: 0, hit: false, judged: true, hitAt: -9 };
  let clock = 0, earlyHints = 0;

  function startBeat() {
    beat.on = true; beat.from = clock; beat.due = clock + airTime(jump.h) - jump.t;
    // The last landing can still be hit for a moment after take-off (LATE): keep it until then.
    beat.prev = beat.judged ? null : { due: beat.landed };
    beat.hit = false; beat.judged = false;
  }
  function count() {
    state.streak = state.over ? 1 : state.streak + 1;
    state.over = false; beat.hitAt = clock;
    burst(1); showStreak(); save();
  }
  function tapBeat() {
    if (locked()) return;
    if (beat.prev && clock - beat.prev.due <= LATE) { beat.prev = null; count(); return; }
    if (!beat.on || beat.judged) return;
    if (clock >= beat.due - EARLY) { beat.judged = true; beat.hit = true; count(); return; }
    // Too soon: nothing is lost, the mat still moves; the words come only for the first few.
    if (earlyHints < 2 && clock - beat.hitAt > 0.8) { earlyHints++; coach.say("Tap when the circle turns green."); }
  }
  function missed() {
    beat.prev = null;
    // The number he reached stays up; the next good tap starts a new row.
    if (state.streak && !state.over) { state.over = true; showStreak(); save(); }
  }
  function stepBeat() {
    if (state.mode !== "rhythm" || state.ending) return;
    if (beat.prev && clock - beat.prev.due > LATE) missed();
  }
  function showStreak() {
    const on = state.mode === "rhythm" && state.streak > 0;
    streakEl.hidden = !on;
    streakEl.textContent = on ? state.streak + " in a row" : "";
    streakEl.classList.toggle("is-over", state.over);
  }

  // =========================================================================
  // 6. Drawing
  // =========================================================================
  function ell(c, x, y, rx, ry, fill, stroke, lw) {
    c.beginPath(); c.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 2; c.stroke(); }
  }
  function paintGarden() {
    bg = document.createElement("canvas"); bg.width = cv.width; bg.height = cv.height;
    const c = bg.getContext("2d"); c.setTransform(DPR, 0, 0, DPR, 0, 0);
    const horizon = Y0 + S * 0.12;
    c.fillStyle = "#CDEBFF"; c.fillRect(0, 0, W, H);
    const cloud = (x, y, s) => {
      c.fillStyle = "#FFFFFF"; c.beginPath();
      c.arc(x - s, y, s * 0.6, 0, 7); c.arc(x, y - s * 0.3, s * 0.85, 0, 7); c.arc(x + s, y, s * 0.6, 0, 7);
      c.rect(x - s, y, s * 2, s * 0.6); c.fill();
    };
    cloud(W * 0.2, H * 0.2, S * 0.24); cloud(W * 0.82, H * 0.32, S * 0.2);
    // Tree
    const tx = W * 0.09, tr = S * 0.62;
    c.fillStyle = "#A8683A"; c.strokeStyle = INK; c.lineWidth = 2;
    c.beginPath(); c.rect(tx - S * 0.09, horizon - S * 1.1, S * 0.18, S * 1.15); c.fill(); c.stroke();
    ell(c, tx, horizon - S * 1.5, tr, tr * 0.95, "#6CC070", INK, 2);
    // Fence
    const fh = S * 0.62, fw = S * 0.24;
    for (let x = -fw * 0.4; x < W; x += fw * 1.25) {
      c.beginPath(); c.moveTo(x, horizon + 2); c.lineTo(x, horizon - fh * 0.85); c.lineTo(x + fw / 2, horizon - fh);
      c.lineTo(x + fw, horizon - fh * 0.85); c.lineTo(x + fw, horizon + 2); c.closePath();
      c.fillStyle = "#F3DDB8"; c.fill(); c.strokeStyle = "#B08D5B"; c.lineWidth = 1.5; c.stroke();
    }
    c.fillStyle = "#93D36B"; c.fillRect(0, horizon, W, H - horizon);
    ell(c, X0, Y0 + S * (GROUND + 0.02), S * RX * 1.2, S * RY * 0.95, "#74B850");
  }

  function drawFrameBack(sink, glow) {
    const fx0 = S * RX * FRAME, fy0 = S * RY * FRAME, leg = S * GROUND;
    // Legs: two at the back, two at the front.
    const post = (x, y, len) => {
      ctx.lineCap = "round";
      ctx.strokeStyle = INK; ctx.lineWidth = S * 0.1 + 4; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + len); ctx.stroke();
      ctx.strokeStyle = "#8FA3BF"; ctx.lineWidth = S * 0.1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + len); ctx.stroke();
    };
    post(X0 - fx0 * 0.62, Y0 - fy0 * 0.78, leg * 0.95); post(X0 + fx0 * 0.62, Y0 - fy0 * 0.78, leg * 0.95);
    // Under the mat
    ell(ctx, X0, Y0, fx0, fy0, "#4E7C3A");
    post(X0 - fx0 * 0.8, Y0 + fy0 * 0.6, leg * 0.82); post(X0 + fx0 * 0.8, Y0 + fy0 * 0.6, leg * 0.82);
    // Springs: they stretch as the mat sinks, because its edge is pulled in and down.
    const inX = S * RX * (1 - sink * 0.13), inY = S * RY * (1 - sink * 0.13), drop = S * sink * 0.1;
    const N = 30;
    ctx.lineCap = "butt";
    for (let i = 0; i < N; i++) {
      const a = (i + 0.5) / N * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const x1 = X0 + ca * fx0, y1 = Y0 + sa * fy0, x2 = X0 + ca * inX, y2 = Y0 + drop + sa * inY;
      const L = Math.hypot(x2 - x1, y2 - y1), nx = -(y2 - y1) / (L || 1), ny = (x2 - x1) / (L || 1), w = S * 0.035;
      ctx.beginPath(); ctx.moveTo(x1, y1);
      for (let k = 1; k < 8; k++) { const q = k / 8, o = k % 2 ? w : -w; ctx.lineTo(x1 + (x2 - x1) * q + nx * o, y1 + (y2 - y1) * q + ny * o); }
      ctx.lineTo(x2, y2); ctx.strokeStyle = "#F2F6FB"; ctx.lineWidth = Math.max(1.5, S * 0.018); ctx.stroke();
    }
    // The mat, sunk most in the middle: rings from the edge to the centre.
    const R = 12;
    for (let i = R; i >= 1; i--) {
      const r = i / R, dy = drop + S * sink * 0.9 * (1 - r * r);
      const l = Math.round(lerp(46, 78, r));
      const col = glow > 0.01
        ? `rgb(${Math.round(lerp(l, 250, glow * 0.75))},${Math.round(lerp(l + 10, 190, glow * 0.75))},${Math.round(lerp(l + 48, 60, glow * 0.75))})`
        : `rgb(${l},${l + 10},${l + 48})`;
      ell(ctx, X0, Y0 + dy, inX * r, inY * r, col, i === R ? INK : null, 2.5);
    }
  }
  function drawFrameFront() {
    const fx0 = S * RX * FRAME, fy0 = S * RY * FRAME;
    ell(ctx, X0, Y0, fx0, fy0, null, INK, S * 0.1 + 4);
    ell(ctx, X0, Y0, fx0, fy0, null, "#2F7DE1", S * 0.1);
  }

  // Poses: hip over the feet line, then foot (from the hip) and hand (from the shoulder), right side; mirrored.
  const POSE = {
    easy: { foot: [0.11, -0.54], hand: [0.3, -0.24] },
    up: { foot: [0.1, -0.54], hand: [0.27, 0.3] },
    tuck: { foot: [0.12, -0.24], hand: [0.2, -0.36] },
    star: { foot: [0.4, -0.4], hand: [0.31, 0.24] },
    toes: { foot: [0.52, -0.06], hand: [0.35, -0.2] },
    spin: { foot: [0.07, -0.55], hand: [0.05, -0.3] }
  };
  // sleeve: the color of a short sleeve or trouser leg over the first part of the limb (optional).
  function limb(x1, y1, x2, y2, len, bend, color, w, sleeve) {
    // Two equal pieces of length len: the joint bends outwards.
    const dx = x2 - x1, dy = y2 - y1, d = Math.max(0.001, Math.hypot(dx, dy));
    const o = Math.sqrt(Math.max(0, len * len - d * d / 4)) * bend;
    const jx = (x1 + x2) / 2 - dy / d * o, jy = (y1 + y2) / 2 + dx / d * o;
    ctx.lineCap = ctx.lineJoin = "round";
    [[INK, w + 4 / S], [color, w]].forEach(([c, lw]) => {
      ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(jx, jy); ctx.lineTo(x2, y2); ctx.stroke();
    });
    if (sleeve) [[INK, w + 0.03 + 4 / S], [sleeve, w + 0.03]].forEach(([c, lw]) => {
      ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(lerp(x1, jx, 0.55), lerp(y1, jy, 0.55)); ctx.stroke();
    });
  }
  // Painted inside the shirt's own outline, which is the current path and stays current for the ink line.
  function shirtPattern(back) {
    const light = "rgba(255,255,255,0.85)";
    if (kid.pattern === "plain" || (back && kid.pattern === "star")) return;
    const outline = new Path2D("M-0.15 0.08L-0.17 0.4Q-0.15 0.48 -0.06 0.48L0.06 0.48Q0.15 0.48 0.17 0.4L0.15 0.08Z");
    ctx.save(); ctx.clip(outline); ctx.fillStyle = light;
    if (kid.pattern === "stripes") [0.13, 0.24, 0.35].forEach((y) => ctx.fillRect(-0.2, y, 0.4, 0.045));
    else {
      const shape = new Path2D();
      if (kid.pattern === "dots") [[-0.08, 0.16], [0.08, 0.16], [0, 0.26], [-0.1, 0.35], [0.1, 0.35]].forEach(([x, y]) => { shape.moveTo(x + 0.028, y); shape.arc(x, y, 0.028, 0, Math.PI * 2); });
      else for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 0.042 : 0.1; shape.lineTo(Math.cos(a) * q, 0.27 + Math.sin(a) * q); }
      ctx.fill(shape);
    }
    ctx.restore();
  }
  // Long hair: down to the shoulders on both sides (front), or one sheet over the back. It lifts as the kid falls.
  function hairDown(hy, lift, color, inner) {
    const low = hy - 0.33 + lift * 2.5, out = 0.24 + Math.max(0, lift) * 1.2;
    const lock = (pts) => { ctx.beginPath(); pts(); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); ctx.stroke(); };
    if (inner) lock(() => { ctx.moveTo(-0.205, hy + 0.05); ctx.quadraticCurveTo(-out - 0.02, hy - 0.1, -out, low); ctx.quadraticCurveTo(0, low - 0.05, out, low); ctx.quadraticCurveTo(out + 0.02, hy - 0.1, 0.205, hy + 0.05); });
    else [-1, 1].forEach((s) => lock(() => { ctx.moveTo(s * 0.17, hy + 0.12); ctx.quadraticCurveTo(s * 0.27, hy, s * out, low); ctx.quadraticCurveTo(s * (out - 0.07), low - 0.04, s * (out - 0.12), low + 0.02); ctx.lineTo(s * 0.13, hy - 0.1); }));
  }
  // The part of the hair behind the head.
  function hairBehind(hy, lift, color, lw, back) {
    if (kid.hair === "afro") ell(ctx, 0, hy + 0.07 + lift * 0.5, 0.3, 0.27, color, INK, lw);
    else if (kid.hair === "long" && !back) hairDown(hy, lift, color, 0);
    else if (kid.hair === "buns") [-1, 1].forEach((s) => ell(ctx, s * 0.17, hy + 0.2 + lift, 0.085, 0.085, color, INK, lw));
    else if (kid.hair === "ponytail" && !back) ell(ctx, 0.2, hy + 0.1 + lift * 2, 0.11, 0.075, color, INK, lw);
    else if (kid.hair === "braids") [-1, 1].forEach((s) => {
      for (let i = 0; i < 4; i++) ell(ctx, s * (0.215 + i * (0.01 + Math.max(0, lift) * 0.5)), hy - 0.06 - i * (0.075 - lift * 0.6), 0.045, 0.05, color, INK, lw);
      ell(ctx, s * (0.25 + Math.max(0, lift) * 2), hy - 0.35 + lift * 2.4, 0.03, 0.03, kid.shirt, INK, lw);
    });
  }
  function drawKid(y) {
    const j = jump, air = j.phase === "air", T = airTime(j.h), p = air ? j.t / T : 0;
    const vy = air ? speed(j.h) - G * j.t : 0;
    const wUp = air ? smooth(0.02, 0.2, p) * (1 - smooth(0.65, 0.96, p)) * clamp(j.h / 0.9, 0.25, 1) : 0;
    const wTrick = air && j.trick ? smooth(0.1, 0.3, p) * (1 - smooth(0.7, 0.9, p)) : 0;
    const wTuck = j.flips ? wTrick : 0, pose = POSE[j.trick && j.trick !== "flip" ? j.trick : "tuck"];
    const mix = (k, i) => lerp(lerp(POSE.easy[k][i], POSE.up[k][i], wUp), pose[k][i], wTrick);
    let hip = 0.55;
    const foot = [mix("foot", 0), mix("foot", 1)], hand = [mix("hand", 0), mix("hand", 1)];
    if (!air) { hip = 0.55 - clamp(-y / 0.55, 0, 1) * 0.17; foot[1] = -hip + 0.01; foot[0] = 0.14; hand[0] = 0.33; }
    const rot = air && j.flips ? j.dir * j.flips * Math.PI * 2 * smooth(0.12, 0.88, p) : 0;
    // A spin turns the kid once around, standing up: narrow from the side, and the back of the head halfway.
    const turn = air && j.trick === "spin" ? Math.cos(j.dir * Math.PI * 2 * smooth(0.15, 0.85, p)) : 1, back = turn < 0;
    const lw = 2 / S;
    ctx.save();
    ctx.translate(X0, Y0 - (y + hip) * S); ctx.scale(S, -S);
    ctx.translate(0, 0.2 * wTuck); ctx.rotate(rot); ctx.translate(0, -0.2 * wTuck);
    ctx.scale((back ? -1 : 1) * Math.max(0.35, Math.abs(turn)), 1);
    const SKIN = kid.skin, SHIRT = kid.shirt, BOTTOM = kid.bottom, HAIRC = kid.hairColor;
    [-1, 1].forEach((s) => {
      limb(s * 0.09, 0, s * foot[0], foot[1], 0.285, s, kid.legs === "pants" ? BOTTOM : SKIN, kid.legs === "pants" ? 0.125 : 0.11, kid.legs === "shorts" ? BOTTOM : null);
      ctx.save(); ctx.translate(s * (foot[0] + 0.02), foot[1] + 0.015);
      ell(ctx, 0, 0, 0.09, 0.055, kid.socks, INK, lw); ctx.restore();
    });
    // Shorts, pants or skirt, then the shirt
    ctx.lineWidth = lw; ctx.strokeStyle = INK; ctx.lineJoin = "round";
    ctx.beginPath(); ctx.moveTo(-0.16, 0.12); ctx.lineTo(0.16, 0.12);
    if (kid.legs === "skirt") {
      // The skirt opens a little as the kid comes down.
      const open = 0.25 + clamp(-vy / 5, 0, 1) * 0.07;
      ctx.lineTo(open, -0.17); ctx.quadraticCurveTo(0, -0.24, -open, -0.17);
    } else { ctx.lineTo(0.18, -0.1); ctx.lineTo(0.02, -0.1); ctx.lineTo(0, -0.03); ctx.lineTo(-0.02, -0.1); ctx.lineTo(-0.18, -0.1); }
    ctx.closePath(); ctx.fillStyle = BOTTOM; ctx.fill(); ctx.stroke();
    [-1, 1].forEach((s) => {
      const hx = s * (0.15 + hand[0]), hy = 0.4 + hand[1];
      limb(s * 0.15, 0.4, hx, hy, 0.2, s * (hand[1] > 0 ? -1 : 1), kid.sleeves === "long" ? SHIRT : SKIN, kid.sleeves === "long" ? 0.1 : 0.085, kid.sleeves === "short" ? SHIRT : null);
      ell(ctx, hx, hy, 0.055, 0.055, SKIN, INK, lw);
    });
    ctx.beginPath(); ctx.moveTo(-0.15, 0.08); ctx.lineTo(-0.17, 0.4); ctx.quadraticCurveTo(-0.15, 0.48, -0.06, 0.48);
    ctx.lineTo(0.06, 0.48); ctx.quadraticCurveTo(0.15, 0.48, 0.17, 0.4); ctx.lineTo(0.15, 0.08); ctx.closePath();
    ctx.fillStyle = SHIRT; ctx.fill(); shirtPattern(back);
    ctx.strokeStyle = INK; ctx.lineWidth = lw; ctx.stroke();
    // Head: the hair lifts a little while the kid comes down.
    const hy = 0.66, lift = clamp(-vy / 5, -0.4, 1) * 0.06;
    ctx.lineWidth = lw; ctx.strokeStyle = INK;
    hairBehind(hy, lift, HAIRC, lw, back);
    ell(ctx, -0.205, hy, 0.04, 0.05, SKIN, INK, lw); ell(ctx, 0.205, hy, 0.04, 0.05, SKIN, INK, lw);
    ell(ctx, 0, hy, 0.205, 0.2, SKIN, INK, lw);
    if (back) {
      ell(ctx, 0, hy + 0.01, 0.205, 0.2, HAIRC, INK, lw);
      if (kid.hair === "long") hairDown(hy, lift, HAIRC, 0.2);
      if (kid.hair === "ponytail") ell(ctx, 0, hy - 0.1 + lift * 2, 0.07, 0.2, HAIRC, INK, lw);
      ctx.restore(); return;
    }
    // The hair on the forehead
    const rise = kid.hair === "buzz" ? 0.235 : 0.27 + lift;
    ctx.beginPath(); ctx.moveTo(-0.205, hy + 0.03);
    ctx.bezierCurveTo(-0.24, hy + rise, 0.24, hy + rise, 0.205, hy + 0.03);
    if (kid.hair === "buzz") ctx.bezierCurveTo(0.17, hy + 0.17, -0.17, hy + 0.17, -0.205, hy + 0.03);
    else if (kid.hair === "short" || kid.hair === "ponytail") { ctx.quadraticCurveTo(0.12, hy + 0.12, 0.02, hy + 0.09); ctx.quadraticCurveTo(-0.1, hy + 0.13, -0.205, hy + 0.03); }
    else { ctx.quadraticCurveTo(0.14, hy + 0.1, 0, hy + 0.14); ctx.quadraticCurveTo(-0.14, hy + 0.1, -0.205, hy + 0.03); }
    ctx.closePath(); ctx.fillStyle = HAIRC; ctx.fill(); ctx.stroke();
    ell(ctx, -0.075, hy - 0.005, 0.02, 0.028, INK); ell(ctx, 0.075, hy - 0.005, 0.02, 0.028, INK);
    ell(ctx, -0.069, hy + 0.005, 0.007, 0.008, "#FFFFFF"); ell(ctx, 0.081, hy + 0.005, 0.007, 0.008, "#FFFFFF");
    if (kid.glasses) {
      ell(ctx, -0.08, hy, 0.06, 0.055, "rgba(255,255,255,0.3)", "#C43D4B", lw * 1.5); ell(ctx, 0.08, hy, 0.06, 0.055, "rgba(255,255,255,0.3)", "#C43D4B", lw * 1.5);
      ctx.beginPath(); ctx.moveTo(-0.02, hy); ctx.lineTo(0.02, hy); ctx.moveTo(-0.14, hy); ctx.lineTo(-0.2, hy + 0.01); ctx.moveTo(0.14, hy); ctx.lineTo(0.2, hy + 0.01); ctx.stroke();
      ctx.strokeStyle = INK;
    }
    ctx.beginPath(); ctx.arc(0, hy - 0.045, 0.075, Math.PI * 1.1, Math.PI * 1.9); ctx.closePath();
    ctx.fillStyle = "#FFFFFF"; ctx.fill(); ctx.lineWidth = lw; ctx.stroke();
    ctx.restore();
  }

  function drawRhythm() {
    if (state.mode !== "rhythm" || state.ending || state.resting) return;
    const cx = X0, cy = Y0, target = S * 0.62;
    const good = clock - beat.hitAt < 0.45;
    const near = beat.on && !beat.judged && clock >= beat.due - EARLY;
    ell(ctx, cx, cy, target, target, good ? "rgba(60,190,90,0.45)" : near ? "rgba(60,190,90,0.22)" : "rgba(255,255,255,0.14)", INK, 9);
    ell(ctx, cx, cy, target, target, null, good || near ? "#3CC864" : "#FFFFFF", 5);
    if (beat.on && !beat.judged && jump.phase === "air") {
      const k = clamp((beat.due - clock) / Math.max(0.1, beat.due - beat.from), 0, 1);
      const r = target + S * 0.78 * k;
      ell(ctx, cx, cy, r, r, null, INK, 11); ell(ctx, cx, cy, r, r, null, near ? "#3CC864" : "#FFC93C", 7);
    }
  }
  function drawFx(dt) {
    for (let i = fx.length - 1; i >= 0; i--) {
      const f = fx[i]; f.t += dt / (f.kind === "ring" ? 0.9 : 0.5);
      if (f.t >= 1) { fx.splice(i, 1); continue; }
      ctx.save(); ctx.globalAlpha = 1 - f.t;
      const e = 1 - (1 - f.t) * (1 - f.t);
      if (f.kind === "touch") ell(ctx, X0 + f.x * S, Y0, S * (0.1 + 0.4 * e), S * (0.1 + 0.4 * e) * 0.32, null, "#FFE27A", 6);
      else {
        const k = 1.2 + 0.45 * f.size * e;
        ell(ctx, X0, Y0, S * RX * k, S * RY * k, null, "#FFC93C", 6);
        if (!reduceMotion) for (let q = 0; q < 12; q++) {
          const a = q / 12 * Math.PI * 2;
          ell(ctx, X0 + Math.cos(a) * S * RX * (k + 0.05), Y0 + Math.sin(a) * S * RY * (k + 0.1) - S * 0.5 * f.size * Math.sin(Math.PI * f.t),
            S * 0.045, S * 0.045, ["#FF595E", "#FFC93C", "#3CC864", "#2F7DE1"][q % 4], INK, 1.5);
        }
      }
      ctx.restore();
    }
  }
  let helped = 0;
  function draw(dt) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.drawImage(bg, 0, 0, W, H);
    const y = feetY(), pull = holdDepth();
    const sink = Math.max(-y, pull * 0.42, -wob.y);
    const glow = Math.max(stored, pull, queue.length ? 0.7 : 0);
    drawFrameBack(clamp(sink, -0.08, 0.6), glow);
    if (y > 0) { const k = clamp(1 - y / 4, 0.3, 1); ctx.globalAlpha = 0.3 * k; ell(ctx, X0, Y0 + sink * S * 0.9, S * 0.34 * k, S * 0.1 * k, "#000000"); ctx.globalAlpha = 1; }
    drawFrameFront();
    // The yellow ring: "this is the part", until he has helped a few times.
    if (state.mode === "free" && helped < 3 && !locked() && !stored && !pull) {
      const w = 0.5 + 0.5 * Math.sin(clock * 2.6);
      ctx.globalAlpha = 0.55 + 0.4 * w;
      ell(ctx, X0, Y0, S * RX * (FRAME + 0.09 + 0.04 * w), S * RY * (FRAME + 0.17 + 0.08 * w), null, "#FFC93C", 6);
      ctx.globalAlpha = 1;
    }
    drawKid(y);
    drawRhythm();
    drawFx(dt);
  }

  // =========================================================================
  // 7. Coach, ghost hand and mode tabs
  // =========================================================================
  const coach = Toybox.coach($("coach"));
  const ghost = Toybox.ghost({
    max: 3,
    ok: () => state.mode === "free" && !locked(),
    plan: () => {
      const a = toViewport(X0, Y0);
      if (!ghost.shown("tap")) return { tap: true, pts: [a], key: "tap" };
      return { pts: [a, [a[0], a[1] + pullPx()]], key: "pull" };
    }
  });
  function sayStep() {
    coach.step(state.mode === "rhythm" ? "Tap when the circle closes." : "Push the mat down to help the kid jump higher.");
  }
  const TRICK_PIC = {
    star: '<svg viewBox="0 0 48 48"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20L8 10M28 20L40 10M21 30L10 43M27 30L38 43" stroke="#1D2340" stroke-width="8"/><path d="M20 20L8 10M28 20L40 10M21 30L10 43M27 30L38 43" stroke="#D9A074" stroke-width="4"/></g><path d="M19 18h10l1 13H18z" fill="#FF7A3D" stroke="#1D2340" stroke-width="2"/><circle cx="24" cy="11" r="7" fill="#D9A074" stroke="#1D2340" stroke-width="2"/><path d="M17 11c0-10 14-10 14 0-5-3-9-3-14 0z" fill="#5B3A26" stroke="#1D2340" stroke-width="2"/></svg>',
    flip: '<svg viewBox="0 0 48 48"><g transform="rotate(150 24 24) translate(6 6) scale(.75)"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20L13 30M28 20L35 30M21 30L12 34L20 41M27 30L36 34L28 41" stroke="#1D2340" stroke-width="8"/><path d="M20 20L13 30M28 20L35 30M21 30L12 34L20 41M27 30L36 34L28 41" stroke="#D9A074" stroke-width="4"/></g><path d="M19 18h10l1 13H18z" fill="#FF7A3D" stroke="#1D2340" stroke-width="2"/><circle cx="24" cy="11" r="7" fill="#D9A074" stroke="#1D2340" stroke-width="2"/><path d="M17 11c0-10 14-10 14 0-5-3-9-3-14 0z" fill="#5B3A26" stroke="#1D2340" stroke-width="2"/></g><path d="M5 30A20 20 0 0 1 24 4M19 1l6 3-4 6" fill="none" stroke="#2F7DE1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    toes: '<svg viewBox="0 0 48 48"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20L9 27M28 20L39 27M21 30L5 32M27 30L43 32" stroke="#1D2340" stroke-width="8"/><path d="M20 20L9 27M28 20L39 27M21 30L5 32M27 30L43 32" stroke="#D9A074" stroke-width="4"/></g><path d="M19 18h10l1 13H18z" fill="#FF7A3D" stroke="#1D2340" stroke-width="2"/><circle cx="24" cy="11" r="7" fill="#D9A074" stroke="#1D2340" stroke-width="2"/><path d="M17 11c0-10 14-10 14 0-5-3-9-3-14 0z" fill="#5B3A26" stroke="#1D2340" stroke-width="2"/></svg>',
    spin: '<svg viewBox="0 0 48 48"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20L16 29M28 20L32 29M22 31V43M26 31V43" stroke="#1D2340" stroke-width="8"/><path d="M20 20L16 29M28 20L32 29M22 31V43M26 31V43" stroke="#D9A074" stroke-width="4"/></g><path d="M19 18h10l1 13H18z" fill="#FF7A3D" stroke="#1D2340" stroke-width="2"/><circle cx="24" cy="11" r="7" fill="#D9A074" stroke="#1D2340" stroke-width="2"/><path d="M17 11c0-10 14-10 14 0-5-3-9-3-14 0z" fill="#5B3A26" stroke="#1D2340" stroke-width="2"/><path d="M7 24c0 9 8 12 14 12M41 24c0-5-3-8-7-9" fill="none" stroke="#2F7DE1" stroke-width="3.5" stroke-linecap="round"/><path d="M19 31l6 5-6 5" fill="none" stroke="#2F7DE1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  const TRICK_NAME = { star: "Star jump", flip: "Flip", toes: "Toe touch", spin: "Spin" };
  const tiles = Toybox.tiles(tricksEl, {
    kind: "action", onPick: pickTrick,
    items: TRICKS.map((id) => ({ id, name: TRICK_NAME[id], pic: TRICK_PIC[id] }))
  });
  function setMode(m) {
    if (locked() || m === state.mode) return;
    state.mode = m; state.streak = 0; state.over = false; stored = 0;
    queue.length = 0; showQueue(); tricksEl.hidden = m !== "free";
    for (const k in pulls) delete pulls[k];
    beat.on = false; beat.judged = true; beat.hit = false; beat.prev = null;
    showStreak(); sayStep(); ghost.poke(); save();
  }
  const PIC = {
    free: '<svg viewBox="0 0 40 40"><ellipse cx="20" cy="30" rx="16" ry="5" fill="#4E5A8E" stroke="#1D2340" stroke-width="2"/><path d="M20 22V6M13 12l7-7 7 7" fill="none" stroke="#1D2340" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    rhythm: '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="none" stroke="#1D2340" stroke-width="3"/><circle cx="20" cy="20" r="8" fill="#3CC864" stroke="#1D2340" stroke-width="2"/></svg>'
  };

  // =========================================================================
  // 8. Loop, Toybox init and debug hook
  // =========================================================================
  load();
  if (!kid) newKid();
  save();
  resize();          // with the buttons in place, so their strip is measured in Rhythm too
  tricksEl.hidden = state.mode !== "free";
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stageEl);
  window.addEventListener("resize", resize);
  Toybox.jobs($("jobs"), {
    jobs: [{ id: "free", name: "Free bounce", pic: PIC.free }, { id: "rhythm", name: "Rhythm", pic: PIC.rhythm }],
    value: state.mode, onPick: setMode
  });
  showStreak();
  coach.avoid(...toViewport(X0, Y0 - S * 1.1));   // keep the words off the kid
  sayStep();

  function tick(dt) {
    clock += dt;
    const before = stored;
    stepJump(dt); stepBeat();
    if (before && !stored) helped++;
    wob.v += (-wob.y * 260 - wob.v * 9) * dt; wob.y += wob.v * dt;
  }
  let last = 0;
  function frame(ts) {
    const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016); last = ts;
    if (!state.resting) tick(dt);
    draw(dt);
    requestAnimationFrame(frame);
  }

  Toybox.init({
    app: "trampoline",
    badge: $("tbadge"),
    timerIntro: "When time is up, the kid slows down and stands still.",
    restLine: "The trampoline is resting.",
    restLine2: "It will be right here next time.",
    restArt: () => '<svg class="rest-art" viewBox="0 0 200 200" aria-hidden="true"><rect width="200" height="200" fill="#2B3A67"/>' +
      '<circle cx="148" cy="46" r="20" fill="#FFF3C4"/><rect y="150" width="200" height="50" fill="#3F6B45"/>' +
      '<path d="M46 122v44M154 122v44" stroke="#1D2340" stroke-width="12" stroke-linecap="round"/><path d="M46 122v44M154 122v44" stroke="#8FA3BF" stroke-width="7" stroke-linecap="round"/>' +
      '<ellipse cx="100" cy="118" rx="76" ry="24" fill="#4E5A8E" stroke="#1D2340" stroke-width="13"/><ellipse cx="100" cy="118" rx="76" ry="24" fill="none" stroke="#2F7DE1" stroke-width="8"/></svg>',
    endingMaxMs: 15000,
    onEnding: (done) => {
      state.ending = true; stored = 0; queue.length = 0; showQueue(); for (const k in pulls) delete pulls[k];
      if (jump.phase === "still") done(); else settled = done;
    },
    onRest: () => { state.ending = true; state.resting = true; },
    onWake: () => {
      state.ending = false; state.resting = false; settled = null;
      if (jump.phase === "still") { jump.phase = "up"; jump.t = 0; jump.h = REST_H; jump.vout = speed(REST_H); jump.d = 0.1; }
    }
  });

  if (/[?&]debug\b/.test(location.search)) {
    window.__toybox = {
      state: () => ({ mode: state.mode, streak: state.streak, over: state.over, bounces: jump.n, h: jump.h, hMax, flips: jump.flips, trick: jump.trick, queue: queue.slice(), kid, y0: Y0, scale: S, air: jump.phase === "air" ? jump.t / airTime(jump.h) : null,
        phase: jump.phase, y: feetY(), stored, dueIn: beat.on && !beat.judged ? beat.due - clock : null }),
      next: () => { if (state.mode === "free") help(0.45, X0); else tapBeat(); return window.__toybox.state(); },
      kid: (k) => { kid = Object.assign({}, kid, k); return kid; },
      mode: (m) => { setMode(m); return window.__toybox.state(); }
    };
  }
  requestAnimationFrame(frame);
})();
