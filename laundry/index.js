(function () {
  "use strict";
  // Laundry: five real machines, one at a time, seen from where he stands. The machine runs its real cycle on its
  // own and he watches it through the window or opens the Inside view (a big cutaway where every part shows).
  //   Washers: Front washer (front door, soap drawer), Agitator washer (top lid, tall column agitator) and Impeller
  //   washer (top lid, low impeller disc). Dryers: Front dryer and Top dryer (lid on top).
  //   His parts: the laundry basket (tap: the clothes go in, or come back out when it is done), the soap (tap the
  //   bottle to pour, or drag it over the soap drawer or the open lid and hold it there), the door or lid, the
  //   cycle dial (tap: one click; drag: turn), the Temp or Heat button, and Start/Pause. A dryer takes no clothes
  //   until he has cleaned the lint screen (real safety habit; it fills up again while the dryer runs).
  //   The machine's parts: fill, wash, drain, rinse, drain, spin (washers) or dry and cool down (dryers), shown in
  //   words and minutes left on the display. Clothes tumble (front-loaders and dryers lift them on the drum's
  //   lifters and drop them), roll over around the agitator or impeller (top-loaders), stick to the drum wall in
  //   the spin, get clean (the dirt spots fade) and get dry (the colors brighten).
  //   When a wash is done, "Move to the dryer" carries the wet clothes to a dryer. Machines he leaves keep running.
  // Units: each machine is 100 units wide and 130 tall, its top-left corner at (0, 0); y grows downward.
  //
  // Sections:
  //   Setup and helpers
  //   Machines, cycles and clothes
  //   Saved state
  //   Layout and projection
  //   The cycle engine
  //   Clothes motion
  //   Actions
  //   Coach, ghost, tiles, bottom bar
  //   Surprise
  //   Input
  //   Drawing helpers
  //   Drawing the clothes, water and suds
  //   Drawing the machines
  //   Drawing the scene
  //   Loop and start
  //   Test hooks

  // =====================================================================================================
  // Setup and helpers
  // =====================================================================================================
  const $ = (id) => document.getElementById(id);
  const TAU = Math.PI * 2, INK = "#1D2340";
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => { t = clamp(t, 0, 1); return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; };
  const now = () => performance.now() / 1000;
  const reduce = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const locked = () => !!(window.Toybox && Toybox.timer.locked());
  function hash(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  function mix(c1, c2, t) {
    const a = parseInt(c1.slice(1), 16), b = parseInt(c2.slice(1), 16);
    const r = Math.round(lerp(a >> 16, b >> 16, t)), g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t)), bl = Math.round(lerp(a & 255, b & 255, t));
    return "#" + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
  }

  // =====================================================================================================
  // Machines, cycles and clothes
  // =====================================================================================================
  const KINDS = {
    "front-washer": { name: "Front washer", washer: true, top: false, body: "#F6F8FB" },
    "agitator": { name: "Agitator washer", washer: true, top: true, ag: "column", body: "#F6F8FB" },
    "impeller": { name: "Impeller washer", washer: true, top: true, ag: "impeller", body: "#D9E1EA" },
    "front-dryer": { name: "Front dryer", washer: false, top: false, body: "#F6F8FB" },
    "top-dryer": { name: "Top dryer", washer: false, top: true, body: "#F6F8FB" }
  };
  const ORDER = ["front-washer", "agitator", "impeller", "front-dryer", "top-dryer"];
  // Times in seconds: shortened from the real cycles so the whole thing is a short watch.
  // Washer phases: fill, wash, drain, rinse fill, rinse, drain, spin. Dryer phases: dry, cool down.
  const WASH_CYCLES = [
    { name: "Normal", d: [7, 22, 5, 6, 12, 5, 16] },
    { name: "Heavy", d: [7, 32, 5, 6, 14, 5, 18] },
    { name: "Delicates", d: [7, 18, 5, 6, 10, 5, 10], gentle: true },
    { name: "Quick", d: [5, 12, 4, 4, 8, 4, 10] }
  ];
  const DRY_CYCLES = [
    { name: "Normal", d: [45, 10] },
    { name: "Towels", d: [60, 10] },
    { name: "Delicates", d: [40, 10], gentle: true },
    { name: "Quick", d: [25, 6] }
  ];
  const TEMPS = ["Cold", "Warm", "Hot"];
  const HEATS = ["Low", "Medium", "High"];
  const WASH_PH = ["fill", "wash", "drain", "fill2", "rinse", "drain2", "spin"];
  const PH_WORD = { fill: "Filling", wash: "Washing", drain: "Draining", fill2: "Rinsing", rinse: "Rinsing", drain2: "Draining",
    spin: "Spinning", dry: "Drying", cool: "Cooling" };
  // s: half the garment's size, as a share of the drum's radius
  const CLOTHES = [
    { k: "shirt", c: "#E23B4E", s: 0.25 }, { k: "towel", c: "#2F9BE0", s: 0.27 }, { k: "sock", c: "#FFD21F", s: 0.14 },
    { k: "pants", c: "#3F5FA8", s: 0.26 }, { k: "shirt", c: "#2FAE57", s: 0.22 }, { k: "sock", c: "#FF6FB1", s: 0.14 },
    { k: "cloth", c: "#FF8A1F", s: 0.16 }, { k: "shirt", c: "#8A4FD8", s: 0.21 }
  ];
  const G = 4.5;                 // the drum's "gravity" (drum radii a second squared) for the tumble
  const SPIN_W = 6.5, SPIN_W_GENTLE = 4.5, TUMBLE_W = 1.5, DRY_W = 1.7;

  function newItem(c, i, washer) {
    return { k: c.k, c: c.c, s: c.s, i, loc: "basket", wet: washer ? 0 : 1, dirt: washer ? 1 : 0,
      // tumble: angle round the drum, position, speed, falling or carried; z: across the drum
      th: 0, x: 0, y: 0.8, vx: 0, vy: 0, fall: false, rot: hash(i + 3) * TAU, spin: 0, z: (hash(i + 7) - 0.5) * 1.5,
      off: hash(i + 11) * 0.12, lift: 0.12 + hash(i + 13) * 0.45,
      // top-loader roll-over: angle round the agitator, roll phase, distance out, height
      al: hash(i + 17) * TAU, ph: hash(i + 19) * TAU, rho: 0.6, h: 0.1, fly: null };
  }
  function newMachine(kind) {
    const K = KINDS[kind];
    return { kind, open: true, door: 1, drawerOpen: false, drawer: 0, soap: 0, cyc: 0, temp: 1, run: null, done: false,
      water: 0, suds: 0, drumA: 0, om: 0, basA: 0, agA: 0, agV: 0, agT: 0, agK: 0, heat: 0, lint: K.washer ? 0 : 1, lintAnim: null,
      items: CLOTHES.map((c, i) => newItem(c, i, K.washer)), dirSeed: 0, flash: {} };
  }
  function initSim(m, it) {
    const K = KINDS[m.kind];
    if (K.washer && K.top) {
      it.rho = 0.55 + hash(it.i + 23) * 0.3; it.h = 0.05; it.ph = hash(it.i + 19) * TAU;
    } else {
      it.th = (hash(it.i + 29) - 0.5) * 1.2; it.fall = false;
      const r = 1 - it.s * 1.15 - it.off * 0.5;
      it.x = r * Math.sin(it.th); it.y = r * Math.cos(it.th);
    }
  }
  const inDrum = (m) => m.items.filter((it) => it.loc === "drum");
  const inBasket = (m) => m.items.filter((it) => it.loc === "basket");
  const flying = (m) => m.items.some((it) => it.fly);
  const cycles = (m) => (KINDS[m.kind].washer ? WASH_CYCLES : DRY_CYCLES);

  // =====================================================================================================
  // Saved state
  // =====================================================================================================
  // localStorage "laundry-v1": { cur, view, lastDryer, m: { kind: { cyc, temp, open, soap, lint, done, water, suds,
  //   run: { i, t, paused } | null, items: [{ loc, wet, dirt }] } } }
  const KEY = "laundry-v1";
  const startFresh = !!(window.Toybox && Toybox.fresh());
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { saved = {}; }
  if (startFresh || typeof saved !== "object" || Array.isArray(saved)) saved = {};
  const MS = {};
  ORDER.forEach((k) => {
    const m = newMachine(k), s = saved.m && saved.m[k];
    if (s && typeof s === "object") {
      try {
        const n = cycles(m).length;
        if (Number.isInteger(s.cyc) && s.cyc >= 0 && s.cyc < n) m.cyc = s.cyc;
        if (Number.isInteger(s.temp) && s.temp >= 0 && s.temp < 3) m.temp = s.temp;
        m.open = s.open !== false; m.door = m.open ? 1 : 0;
        if (typeof s.soap === "number") m.soap = clamp(s.soap, 0, 1);
        if (typeof s.lint === "number") m.lint = clamp(s.lint, 0, 1);
        if (typeof s.water === "number") m.water = clamp(s.water, 0, 1);
        if (typeof s.suds === "number") m.suds = clamp(s.suds, 0, 1);
        m.done = !!s.done;
        if (Array.isArray(s.items)) s.items.forEach((q, i) => {
          const it = m.items[i];
          if (!it || !q) return;
          it.loc = q.loc === "drum" ? "drum" : "basket";
          if (typeof q.wet === "number") it.wet = clamp(q.wet, 0, 1);
          if (typeof q.dirt === "number") it.dirt = clamp(q.dirt, 0, 1);
          if (it.loc === "drum") initSim(m, it);
        });
        if (s.run && Number.isInteger(s.run.i)) {
          const ph = phasesOf(m);
          if (s.run.i < ph.length) { m.run = { ph, i: s.run.i, t: clamp(+s.run.t || 0, 0, ph[s.run.i].d), paused: !!s.run.paused }; m.open = false; m.door = 0; }
        }
      } catch (e) { MS[k] = newMachine(k); return; }
    }
    MS[k] = m;
  });
  let cur = ORDER.indexOf(saved.cur) >= 0 ? saved.cur : "front-washer";
  let view = saved.view === "inside" ? "inside" : "window";
  let lastDryer = saved.lastDryer === "top-dryer" ? "top-dryer" : "front-dryer";
  const M = () => MS[cur];
  function save() {
    try {
      const out = { cur, view, lastDryer, m: {} };
      ORDER.forEach((k) => {
        const m = MS[k];
        out.m[k] = { cyc: m.cyc, temp: m.temp, open: m.open, soap: +m.soap.toFixed(2), lint: +m.lint.toFixed(2), done: m.done,
          water: +m.water.toFixed(2), suds: +m.suds.toFixed(2),
          run: m.run ? { i: m.run.i, t: +m.run.t.toFixed(1), paused: m.run.paused } : null,
          items: m.items.map((it) => ({ loc: it.fly ? it.fly.to : it.loc, wet: +it.wet.toFixed(2), dirt: +it.dirt.toFixed(2) })) };
      });
      localStorage.setItem(KEY, JSON.stringify(out));
    } catch (e) { /* storage full or blocked */ }
  }
  let saveT = 0;
  const saveSoon = () => { saveT = now() + 0.8; };

  // =====================================================================================================
  // Layout and projection
  // =====================================================================================================
  const stage = $("stage"), cv = $("cv"), ctx = cv.getContext("2d");
  let W = 300, H = 300, DPR = 1, sc = 2, ox = 0, oy = 0, tall = true, LW = 1;
  let L = null;
  // Where the controls sit on each machine's panel (front: a band along the top; top-loaders: the backsplash).
  function panelOf(kind) {
    const K = KINDS[kind];
    if (K.top) return { band: 22, dial: { x: 15, y: 11, r: 7.5 }, lcd: { x: 26, y: 3, w: 30, h: 16 }, temp: { x: 59.5, y: 3.5, w: 16.5, h: 15 }, start: { x: 79, y: 3.5, w: 16.5, h: 15 } };
    if (K.washer) return { band: 28, drawer: { x: 4, y: 6, w: 24, h: 14 }, dial: { x: 39, y: 14, r: 8 }, lcd: { x: 50, y: 5, w: 27, h: 18 }, temp: { x: 80.5, y: 4, w: 16.5, h: 9.5 }, start: { x: 80.5, y: 15, w: 16.5, h: 9.5 } };
    return { band: 28, dial: { x: 15, y: 14, r: 8.5 }, lcd: { x: 30, y: 5, w: 33, h: 18 }, temp: { x: 67, y: 4, w: 30, h: 9.5 }, start: { x: 67, y: 15, w: 30, h: 9.5 } };
  }
  // The drum in each view: center and radius in units.
  function drumOf(kind, v) {
    const K = KINDS[kind];
    if (v === "inside") {
      if (K.washer && K.top) return { x: 50, y: 76, r: 32, top: 38, bot: 116 };
      return { x: 50, y: 76, r: K.washer ? 36 : 38 };
    }
    if (K.top) return { x: 50, y: 47, r: 30 };
    return { x: 50, y: 78, r: 27 };
  }
  function layoutScene() {
    tall = W / H < 1.05;
    const K = KINDS[cur];
    // room above: for the bottle to pour over the soap drawer, or for a top-loader's open lid
    const top = K.top ? -16 : K.washer ? -13 : -5;
    if (tall) L = { basket: { x: 0, y: 136, w: 42, h: 26 }, side: { x: 80, y: 162 }, box: { l: -3, r: 103, t: top, b: 166 } };
    else L = { basket: { x: -52, y: 102, w: 44, h: 28 }, side: { x: 118, y: 130 }, box: { l: -55, r: 133, t: top, b: 134 } };
  }
  function resize() {
    const r = stage.getBoundingClientRect();
    W = Math.max(50, r.width); H = Math.max(50, r.height);
    DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    layoutScene();
    const b = L.box, pad = 6;
    sc = Math.min((W - 2 * pad) / (b.r - b.l), (H - 2 * pad) / (b.b - b.t));
    ox = W / 2 - (b.l + b.r) / 2 * sc;
    oy = H / 2 - (b.t + b.b) / 2 * sc;
    LW = 2 / sc;
    placeGo();
  }
  const sx = (x) => ox + x * sc, sy = (y) => oy + y * sc;
  function vp(x, y) { const b = cv.getBoundingClientRect(); return { x: b.left + sx(x), y: b.top + sy(y) }; }
  function world(cx, cy) { const b = cv.getBoundingClientRect(); return { x: (cx - b.left - ox) / sc, y: (cy - b.top - oy) / sc }; }
  // The point where clothes go in (the door's middle or the open lid's middle).
  function mouth(kind) { const d = drumOf(kind, "window"); return { x: d.x, y: d.y }; }
  function basketPt() { const b = L.basket; return { x: b.x + b.w / 2, y: b.y + b.h * 0.3 }; }
  function bottleHome() { return { x: L.side.x, y: L.side.y }; }
  // Where the bottle pours: over the open soap drawer, or over the open lid.
  function pourSpot(kind) {
    const K = KINDS[kind];
    if (K.top) { const d = drumOf(kind, "window"); return { x: d.x + 16, y: d.y - 8 }; }
    const p = panelOf(kind).drawer; return { x: p.x + p.w / 2 + 6, y: p.y - 9 };
  }

  // =====================================================================================================
  // The cycle engine
  // =====================================================================================================
  function phasesOf(m) {
    const K = KINDS[m.kind], c = cycles(m)[m.cyc];
    if (K.washer) return WASH_PH.map((k, i) => ({ k, d: c.d[i] }));
    return [{ k: "dry", d: c.d[0] }, { k: "cool", d: c.d[1] }];
  }
  function remaining(m) {
    if (!m.run) return phasesOf(m).reduce((a, p) => a + p.d, 0);
    let s = -m.run.t;
    for (let i = m.run.i; i < m.run.ph.length; i++) s += m.run.ph[i].d;
    return Math.max(0, s);
  }
  const phase = (m) => (m.run ? m.run.ph[m.run.i].k : null);
  // Front-loaders turn one way, rest, turn back (a dryer turns longer each way).
  function turnDir(t, dryer) {
    const per = dryer ? 30 : 8, a = t % per, half = per / 2, rest = dryer ? 1 : 0.8;
    if (a < half - rest) return 1;
    if (a < half) return 0;
    if (a < per - rest) return -1;
    return 0;
  }
  function stepMachine(m, dt, T) {
    const K = KINDS[m.kind], r = m.run;
    m.door = clamp(m.door + (m.open ? 1 : -1) * dt / 0.45, 0, 1);
    m.drawer = clamp(m.drawer + (m.drawerOpen ? 1 : -1) * dt / 0.35, 0, 1);
    let tw = 0, ag = 0, heat = 0, spinA = false;
    const c = cycles(m)[m.cyc], gentle = !!c.gentle;
    if (r && !r.paused) {
      r.t += dt;
      const p = r.ph[r.i], k = p.k;
      if (k === "fill" || k === "fill2") {
        m.water = Math.min(1, m.water + dt / (p.d * 0.85));
        if (k === "fill") m.suds = Math.min((m.sudsMax || 0) * 0.5, m.suds + dt * 0.06);
        else m.suds = Math.max(0, m.suds - dt * 0.05);
        if (m.soap > 0 && k === "fill") m.soap = Math.max(0, m.soap - dt / (p.d * 0.8));
        tw = (K.top ? 0 : 0.5) * turnDir(r.t, false);
        ag = K.top && m.water > 0.6 ? 0.4 : 0;
        m.items.forEach((it) => { if (it.loc === "drum") it.wet = Math.min(1, it.wet + dt * 0.4); });
      } else if (k === "wash" || k === "rinse") {
        tw = turnDir(r.t, false) * (gentle ? 0.7 : 1);
        ag = gentle ? 0.6 : 1;
        if (k === "wash") {
          m.suds = Math.min(m.sudsMax || 0, m.suds + dt * 0.08);
          m.items.forEach((it) => { if (it.loc === "drum") { it.dirt = Math.max(0, it.dirt - dt / (p.d * 0.75)); it.wet = 1; } });
        } else m.suds = Math.max(0, m.suds - dt * 0.08);
      } else if (k === "drain" || k === "drain2") {
        m.water = Math.max(0, m.water - dt / (p.d * 0.8));
        m.suds = Math.max(0, m.suds - dt * 0.04);
        tw = K.top ? 0 : 0.35 * turnDir(r.t, false);
      } else if (k === "spin") {
        m.water = Math.max(0, m.water - dt);
        m.suds = Math.max(0, m.suds - dt * 0.2);
        const top = gentle ? SPIN_W_GENTLE : SPIN_W;
        // a slow turn to spread the clothes out, then up to speed, then slowing to a stop
        const up = clamp((r.t - 1.5) / 4, 0, 1), down = clamp((p.d - r.t) / 3, 0, 1);
        tw = r.t < 1.5 ? 0.5 : (Math.min(up, down) * top) / TUMBLE_W + 0.0001;
        spinA = true;
        m.items.forEach((it) => { if (it.loc === "drum" && r.t > 4) it.wet = Math.max(0.55, it.wet - dt * 0.05); });
      } else if (k === "dry") {
        heat = 1;
        tw = turnDir(r.t, true) * DRY_W / TUMBLE_W * (gentle ? 0.8 : 1);
        const dry = dt / (p.d * 0.9);
        m.items.forEach((it) => { if (it.loc === "drum") it.wet = Math.max(0, it.wet - dry * (0.7 + m.temp * 0.15)); });
        m.lint = Math.min(1, m.lint + dt / p.d);
      } else if (k === "cool") {
        tw = turnDir(r.t, true) * DRY_W / TUMBLE_W;
        m.items.forEach((it) => { if (it.loc === "drum") it.wet = Math.max(0, it.wet - dt * 0.05); });
      }
      if (r.t >= p.d) {
        r.i++; r.t = 0;
        if (r.i >= r.ph.length) finish(m);
        saveSoon();
      }
    }
    m.heat = lerp(m.heat, heat, Math.min(1, dt * 1.5));
    // the drum (and, spinning, the top-loader's basket) follows its target speed smoothly
    const target = tw * TUMBLE_W;
    m.om += (target - m.om) * Math.min(1, dt * (spinA ? 1.2 : 2.5));
    m.drumA += m.om * dt;
    m.spinning = spinA && Math.abs(m.om) > 2;
    if (K.top && K.washer) {
      m.agK = lerp(m.agK, ag, Math.min(1, dt * 2));
      const amp = (K.ag === "column" ? 1.1 : 2.2) * (gentle ? 0.6 : 1), f = K.ag === "column" ? 0.55 : 0.3;
      if (spinA) { m.basA += m.om * dt; m.agA += m.om * dt; m.agV = m.om; }
      else {
        m.agT += dt * m.agK;
        const a = amp * m.agK * Math.sin(m.agT * TAU * f);
        m.agV = dt > 0 ? (a - (m.agA0 || 0)) / dt : 0;
        m.agA += a - (m.agA0 || 0); m.agA0 = a;
      }
    }
    moveClothes(m, dt, T);
  }
  function startRun(m) {
    m.run = { ph: phasesOf(m), i: 0, t: 0, paused: false };
    m.sudsMax = m.soap;
    m.done = false; m.open = false; m.drawerOpen = false;
    if (!KINDS[m.kind].washer) m.items.forEach((it) => { if (it.loc === "drum") it.fall = false; });
    saveSoon();
  }
  function finish(m) {
    m.run = null; m.done = true; m.water = 0; m.suds = 0;
    m.items.forEach((it) => { if (it.loc === "drum") { if (KINDS[m.kind].washer) it.dirt = 0; else it.wet = 0; } });
    if (m === M()) { flashPart("lcd"); if (window.Toybox) Toybox.kind(); }
  }

  // =====================================================================================================
  // Clothes motion
  // =====================================================================================================
  function moveClothes(m, dt, T) {
    const K = KINDS[m.kind];
    const list = m.items;
    if (K.top && K.washer) {
      const spin = m.spinning || (m.run && phase(m) === "spin" && m.run.t > 1.5);
      const couple = K.ag === "column" ? 0.5 : 0.3;
      list.forEach((it) => {
        if (it.loc !== "drum") return;
        if (spin) {
          it.rho = lerp(it.rho, 0.93 - it.s * 0.4, Math.min(1, dt * 2));
          it.h = lerp(it.h, 0.15 + (it.i % 4) * 0.18, Math.min(1, dt * 1.5));
          it.al += m.om * dt;
          it.rot += m.om * dt;
        } else {
          const wl = m.water;
          if (wl > 0.2 && m.agK > 0.05) {
            it.ph += dt * (0.55 + it.lift * 0.6) * m.agK;
            const tr = 0.62 + 0.24 * Math.cos(it.ph), th = 0.45 + 0.4 * Math.sin(it.ph);
            it.rho = lerp(it.rho, tr, Math.min(1, dt * 2));
            it.h = lerp(it.h, Math.min(th * wl, wl * 0.95), Math.min(1, dt * 2));
            const near = 1 - clamp((it.rho - 0.25) / 0.75, 0, 1);
            it.al += (m.agV * couple * (0.4 + near) + 0.25 * m.agK) * dt;
            it.rot += m.agV * 0.3 * dt;
          } else {
            // no water: the clothes settle on the bottom; filling, they float up
            const floatH = wl > 0.05 ? Math.min(wl * 0.6, 0.5) * (0.4 + it.lift) : 0.04 + (it.i % 3) * 0.04;
            it.h = lerp(it.h, floatH, Math.min(1, dt * 1.5));
            it.al += m.agV * couple * 0.3 * dt;
          }
        }
      });
      return;
    }
    // A drum on its side: lifted on the wall until gravity wins, then a fall across the drum.
    const om = m.om;
    list.forEach((it) => {
      if (it.loc !== "drum") return;
      const rr0 = 1 - it.s * 1.15 - it.off * 0.5;
      const ys = 1 - m.water * 0.7;     // the water's surface (drum units, y down from the center)
      if (!it.fall) {
        it.th += om * dt;
        it.x = rr0 * Math.sin(it.th); it.y = rr0 * Math.cos(it.th);
        it.rot += om * dt;
        const hold = (om * om * rr0) / G + it.lift;
        if (Math.cos(it.th) < -hold || (Math.abs(om) < 0.2 && Math.cos(it.th) < 0.2 && Math.abs(Math.sin(it.th)) > 0.3)) {
          it.fall = true;
          it.vx = rr0 * Math.cos(it.th) * om; it.vy = -rr0 * Math.sin(it.th) * om;
          it.spin = (hash(it.i + T) - 0.5) * 4;
        }
      } else {
        it.vy += G * dt;
        if (it.y > ys) { const k = Math.pow(0.12, dt); it.vx *= k; it.vy *= k; it.vy += G * 0.1 * dt; }
        it.x += it.vx * dt; it.y += it.vy * dt;
        it.rot += it.spin * dt;
        const d = Math.hypot(it.x, it.y);
        if (d >= rr0) {
          it.th = Math.atan2(it.x, it.y);
          it.x = rr0 * Math.sin(it.th); it.y = rr0 * Math.cos(it.th);
          it.fall = false;
        }
      }
    });
  }

  // =====================================================================================================
  // Actions
  // =====================================================================================================
  let hintT = 0, hintPart = null, startTry = 0;
  function hint(text, part) {
    coach.say(text, 3.5);
    if (part) { hintPart = part; hintT = now() + 3.5; }
    ghost.poke();
  }
  function running(m) { return !!m.run; }
  function lockedHint(m) {
    m.flash.lock = now();
    hint(KINDS[m.kind].washer ? "The door stays locked until the washer is done." : "The door stays locked until the dryer is done.", "lcd");
  }
  const doorWord = (m) => (KINDS[m.kind].top ? "lid" : "door");
  function tapDoor(m) {
    if (running(m)) { lockedHint(m); return; }
    if (flying(m)) return;
    m.open = !m.open; flashPart("door");
    if (m.open) ghost.learned("door"); else ghost.learned("door");
    saveSoon();
  }
  function flyItem(m, it, to, delay) {
    const a = to === "drum" ? basketPt() : mouth(m.kind), b = to === "drum" ? mouth(m.kind) : basketPt();
    it.fly = { x0: a.x + (hash(it.i) - 0.5) * 14, y0: a.y, x1: b.x + (hash(it.i + 1) - 0.5) * 16, y1: b.y + (hash(it.i + 2) - 0.5) * 10,
      t0: now() + delay, dur: 0.6, to };
    it.loc = "fly";
  }
  function landFlights(m) {
    const t = now();
    m.items.forEach((it) => {
      if (!it.fly || t < it.fly.t0 + it.fly.dur) return;
      it.loc = it.fly.to; it.fly = null;
      if (it.loc === "drum") initSim(m, it);
      saveSoon();
    });
  }
  function loadClothes(m) {
    if (running(m) || flying(m)) return 0;
    const K = KINDS[m.kind];
    if (!K.washer && m.lint > 0.05) { hint("Clean the lint screen first.", "lint"); m.flash.basket = now(); return -1; }
    const list = inBasket(m);
    if (!list.length) return 0;
    let wait = 0;
    if (!m.open) { m.open = true; wait = 0.45; }
    list.forEach((it, i) => flyItem(m, it, "drum", wait + i * 0.12));
    m.done = false;
    ghost.learned("basket");
    saveSoon();
    return wait + list.length * 0.12 + 0.6;
  }
  function unloadClothes(m) {
    if (running(m) || flying(m)) return 0;
    const list = inDrum(m);
    if (!list.length) return 0;
    let wait = 0;
    if (!m.open) { m.open = true; wait = 0.45; }
    list.forEach((it, i) => flyItem(m, it, "basket", wait + i * 0.1));
    ghost.learned("basket");
    saveSoon();
    return wait + list.length * 0.1 + 0.6;
  }
  function tapBasket(m) {
    if (running(m)) { tagPart("basket"); return; }
    if (flying(m)) return;
    if (inBasket(m).length && !inDrum(m).length) loadClothes(m);
    else if (inDrum(m).length) unloadClothes(m);
    else if (inBasket(m).length) loadClothes(m);
  }
  // The soap: the bottle pours while it is held over the open drawer (front washer) or the open lid (top washers).
  const BT = { x: 0, y: 0, tilt: 0, drag: false, auto: null, back: null, pour: false, closeAt: 0 };
  function resetBottle() { const h = bottleHome(); BT.x = h.x; BT.y = h.y; BT.tilt = 0; BT.drag = false; BT.auto = null; BT.back = null; BT.pour = false; }
  function soapReady(m) {
    const K = KINDS[m.kind];
    return K.top ? m.open && m.door > 0.9 : m.drawer > 0.9;
  }
  function tapBottle(m) {
    const K = KINDS[m.kind];
    if (!K.washer) return;
    if (running(m)) { hint("The soap goes in before the washer starts.", null); return; }
    if (BT.auto || BT.drag) return;
    if (m.soap > 0.95) { hint("The soap is in. Press Start.", "start"); flashPart("bottle"); return; }
    if (K.top) { if (!m.open) m.open = true; } else m.drawerOpen = true;
    BT.auto = { t0: now() };
    ghost.learned("bottle");
  }
  function stepBottle(m, dt) {
    const K = KINDS[m.kind];
    if (!K.washer) return;
    const home = bottleHome(), spot = pourSpot(m.kind), t = now();
    BT.pour = false;
    if (BT.auto) {
      const a = t - BT.auto.t0;
      if (a < 0.6) { const k = ease(a / 0.6); BT.x = lerp(home.x, spot.x, k); BT.y = lerp(home.y, spot.y, k); BT.tilt = k * 0.3; }
      else if (soapReady(m) && m.soap < 1 && a < 4) { BT.x = spot.x; BT.y = spot.y; BT.tilt = Math.min(1, BT.tilt + dt * 3); if (BT.tilt > 0.8) { BT.pour = true; m.soap = Math.min(1, m.soap + dt * 0.7); } }
      else if (a < 0.6 + 0.5 || !soapReady(m) && a < 2.5) { BT.x = spot.x; BT.y = spot.y; }
      else { BT.auto = null; BT.back = { t0: t, x: BT.x, y: BT.y }; if (!K.top) BT.closeAt = t + 0.6; saveSoon(); }
    } else if (BT.drag) {
      const near = Math.hypot(BT.x - spot.x, BT.y - spot.y) < 16;
      if (near && !K.top && !m.drawerOpen) m.drawerOpen = true;
      if (near && K.top && !m.open && !running(m)) m.open = true;
      if (near && soapReady(m) && m.soap < 1) { BT.tilt = Math.min(1, BT.tilt + dt * 3); if (BT.tilt > 0.8) { BT.pour = true; m.soap = Math.min(1, m.soap + dt * 0.7); } }
      else BT.tilt = Math.max(near ? 0.3 : 0, BT.tilt - dt * 3);
    } else if (BT.back) {
      const k = ease((t - BT.back.t0) / 0.5);
      BT.x = lerp(BT.back.x, home.x, k); BT.y = lerp(BT.back.y, home.y, k); BT.tilt = BT.tilt * (1 - k);
      if (k >= 1) BT.back = null;
    } else { BT.x = home.x; BT.y = home.y; BT.tilt = 0; }
    if (BT.closeAt && t > BT.closeAt) { BT.closeAt = 0; if (m.soap > 0.05) m.drawerOpen = false; }
  }
  function tapDrawer(m) {
    if (running(m)) { tagPart("drawer"); return; }
    m.drawerOpen = !m.drawerOpen; flashPart("drawer");
  }
  // The lint screen: out it comes, the fluff peels off into the bin, back it goes.
  const BIN = { fluff: 0 };
  function tapLint(m) {
    if (KINDS[m.kind].washer) return;
    if (running(m)) { hint("The lint screen stays in while the dryer runs.", null); tagPart("lint"); return; }
    if (m.lintAnim) return;
    if (m.lint < 0.05) { hint("The lint screen is clean.", null); flashPart("lint"); return; }
    let wait = 0;
    if (!KINDS[m.kind].top && !m.open) { m.open = true; wait = 0.45; }
    m.lintAnim = { t0: now() + wait, amt: m.lint };
    ghost.learned("lint");
  }
  function stepLint(m) {
    const a = m.lintAnim;
    if (!a) return;
    const t = now() - a.t0;
    if (t > 1.1 && m.lint > 0) { m.lint = 0; }
    if (t > 2.3) { m.lintAnim = null; BIN.fluff = Math.min(6, BIN.fluff + 1); saveSoon(); }
  }
  function lintOut(m) { const a = m.lintAnim; if (!a) return 0; const t = now() - a.t0; return t < 0 ? 0 : t < 0.5 ? ease(t / 0.5) : t < 1.7 ? 1 : 1 - ease((t - 1.7) / 0.5); }
  function turnDial(m, dir) {
    if (running(m)) { hint(m.run.paused ? "Press Start to keep going." : "The dial stays put while it runs.", "start"); m.flash.dial = now(); return; }
    const n = cycles(m).length;
    m.cyc = (m.cyc + dir + n) % n;
    m.dialA = null;
    flashPart("dial");
    m.done = m.done && false;
    ghost.learned("dial");
    saveSoon();
  }
  function tapTemp(m) {
    if (running(m)) { hint("Pick it before you press Start.", null); m.flash.temp = now(); return; }
    m.temp = (m.temp + 1) % 3;
    flashPart("temp"); flashPart("lcd");
    saveSoon();
  }
  // Start/Pause. What is missing first gets a word; a second press does the missing steps for him and starts.
  function missing(m) {
    const K = KINDS[m.kind];
    if (!inDrum(m).length && !flying(m)) return { say: KINDS[m.kind].washer ? "Put the clothes in the washer." : "Put the clothes in the dryer.", part: "basket", fix: "load" };
    if (!K.washer && m.lint > 0.05 && !inDrum(m).length) return { say: "Clean the lint screen.", part: "lint", fix: "lint" };
    if (K.washer && m.soap < 0.3 && !m.done) return { say: K.top ? "Pour the soap into the washer." : "Put the soap in the soap drawer.", part: "bottle", fix: "soap" };
    if (m.open) return { say: "Close the " + doorWord(m) + ".", part: "door", fix: "door" };
    return null;
  }
  function tapStart(m) {
    flashPart("start");
    if (m.run) { m.run.paused = !m.run.paused; saveSoon(); ghost.learned("start"); return; }
    if (flying(m) || m.lintAnim || BT.auto) return;
    if (!inDrum(m).length && !inBasket(m).length) { hint("Tap New for more laundry.", null); return; }
    const miss = missing(m);
    if (!miss) { startRun(m); ghost.learned("start"); return; }
    const t = now();
    if (t - startTry > 8 || startTry === 0) { startTry = t; hint(miss.say, miss.part); return; }
    startTry = 0;
    autoSteps(m);
  }
  function autoSteps(m) {
    // Second press: the machine helper does the missing steps in order, then starts.
    const go = () => {
      const miss = missing(m);
      if (!miss) { startRun(m); return; }
      let wait = 0.4;
      if (miss.fix === "load") {
        if (!KINDS[m.kind].washer && m.lint > 0.05) { tapLint(m); wait = 2.8; }
        else wait = Math.max(0.4, loadClothes(m));
      } else if (miss.fix === "lint") { tapLint(m); wait = 2.8; }
      else if (miss.fix === "soap") { tapBottle(m); wait = 3.2; }
      else if (miss.fix === "door") { m.open = false; wait = 0.6; }
      setTimeout(() => { if (M() === m && !m.run && !locked()) go(); }, wait * 1000);
    };
    go();
  }
  function startOver() {
    const m = M();
    MS[cur] = newMachine(cur);
    resetBottle();
    hintPart = null; startTry = 0;
    if (m.run) { /* a fresh machine, stopped */ }
    saveSoon(); updGo();
  }
  // Move the wet clothes to a dryer (the last one he used, or the other one if that one is busy).
  let moving = false;
  function moveToDryer() {
    const m = M();
    if (moving || !KINDS[m.kind].washer || m.run) return;
    moving = true;
    const wait = unloadClothes(m);
    setTimeout(() => {
      let d = lastDryer;
      const busy = (k) => MS[k].run || inDrum(MS[k]).length > 0;
      if (busy(d)) d = d === "front-dryer" ? "top-dryer" : "front-dryer";
      if (busy(d)) d = lastDryer;
      const dm = MS[d];
      if (!busy(d)) {
        const wet = m.items.filter((it) => it.loc === "basket");
        dm.items = CLOTHES.map((c, i) => newItem(c, i, false));
        dm.items.forEach((it, i) => { const w = wet.find((q) => q.i === i); it.wet = w ? Math.max(0.6, w.wet) : 1; it.dirt = w ? w.dirt : 0; });
        dm.done = false; dm.open = true;
        MS[m.kind] = newMachine(m.kind);
        MS[m.kind].open = true;
      }
      moving = false;
      setMachine(d);
      if (busy(d) && dm.run) hint("The dryer is still running.", null);
    }, Math.max(0.2, wait) * 1000 + 200);
  }

  // =====================================================================================================
  // Coach, ghost, tiles, bottom bar
  // =====================================================================================================
  const coach = Toybox.coach($("coach"));
  function want() {
    const m = M(), K = KINDS[m.kind];
    if (flying(m) || m.lintAnim || BT.auto || BT.drag || moving) return null;
    if (m.run) return null;                       // he watches
    if (m.done && inDrum(m).length) return K.washer && !goBtn.hidden ? { say: "Move the clothes to the dryer.", part: "go" } : { say: "Take the clothes out.", part: "basket" };
    const inB = inBasket(m).length, inD = inDrum(m).length;
    if (K.washer && !inD && inB && m.items.every((it) => it.loc !== "basket" || it.dirt < 0.05)) return { say: "Move the clothes to the dryer.", part: "go" };
    if (!K.washer && !inD && inB && m.items.every((it) => it.loc !== "basket" || it.wet < 0.05)) return null;   // dry and done
    if (!inD && !inB) return { say: "Tap New for more laundry.", part: null };
    if (!K.washer && m.lint > 0.05 && !inD && !K.top && !m.open && view === "window") return { say: "Open the door.", part: "door" };
    if (!K.washer && m.lint > 0.05 && !inD) return { say: "Clean the lint screen.", part: "lint" };
    if (!inD) return { say: K.washer ? "Put the clothes in the washer." : "Put the clothes in the dryer.", part: "basket" };
    if (K.washer && m.soap < 0.3) return { say: K.top ? "Pour the soap into the washer." : "Put the soap in the soap drawer.", part: "bottle" };
    if (m.open) return { say: "Close the " + doorWord(m) + ".", part: "door" };
    return { say: "Press Start.", part: "start" };
  }
  let lastWant = "";
  function updCoach() {
    const w = want(), k = w ? w.say : "";
    if (k !== lastWant) { lastWant = k; if (k) coach.step(k); else coach.clear(); }
    const p = w && w.part ? partPt(w.part) : null;
    if (p) coach.avoid(p.x, p.y); else coach.avoid();
  }
  const ghost = Toybox.ghost({
    max: 3,
    plan: () => {
      if (locked()) return null;
      const w = want();
      if (!w || !w.part) return null;
      const p = partPt(w.part);
      return p ? { pts: [[p.x, p.y]], tap: true, key: w.part } : null;
    }
  });
  function machinePic(kind) {
    const K = KINDS[kind], body = K.body;
    const o = 'stroke="#1D2340" stroke-width="2"';
    let s = '<svg viewBox="0 0 40 40" aria-hidden="true">';
    if (!K.top) {
      s += '<rect x="7" y="4" width="26" height="33" rx="3" fill="' + body + '" ' + o + '/><line x1="7" y1="11" x2="33" y2="11" ' + o + '/>';
      s += '<circle cx="27" cy="7.5" r="2" fill="#C9D3E0" ' + o.replace("2\"", "1.5\"") + '/>';
      if (K.washer) s += '<rect x="9.5" y="6" width="7" height="3" rx="1" fill="#E3E9F1" stroke="#1D2340" stroke-width="1.5"/>';
      s += '<circle cx="20" cy="23.5" r="9" fill="#DDE3EA" ' + o + '/><circle cx="20" cy="23.5" r="6" fill="' + (K.washer ? "#7FC4F5" : "#B9C3D0") + '" stroke="#1D2340" stroke-width="1.5"/>';
      if (!K.washer) s += '<path d="M16 22c1.5-2 3-2 4.5 0s3 2 4.5 0" fill="none" stroke="#FF8A1F" stroke-width="1.6" stroke-linecap="round"/>';
    } else {
      s += '<rect x="6" y="5" width="28" height="7" rx="2" fill="#E3E9F1" ' + o + '/><circle cx="11" cy="8.5" r="2" fill="#C9D3E0" stroke="#1D2340" stroke-width="1.5"/>';
      s += '<rect x="6" y="12" width="28" height="25" rx="2" fill="' + body + '" ' + o + '/>';
      if (K.washer) {
        s += '<circle cx="20" cy="23" r="9" fill="#7FC4F5" stroke="#1D2340" stroke-width="1.5"/>';
        if (K.ag === "column") s += '<rect x="18" y="16" width="4" height="14" rx="2" fill="#FFFFFF" stroke="#1D2340" stroke-width="1.5"/><path d="M15 21h10M15 25h10" stroke="#1D2340" stroke-width="1.5"/>';
        else s += '<circle cx="20" cy="23" r="5.5" fill="#FFFFFF" stroke="#1D2340" stroke-width="1.5"/><path d="M20 17.5v11M14.5 23h11" stroke="#1D2340" stroke-width="1.3"/>';
      } else {
        s += '<rect x="11" y="16" width="18" height="14" rx="3" fill="#B9C3D0" stroke="#1D2340" stroke-width="1.5"/><path d="M15 22c1.5-2 3-2 4.5 0s3 2 4.5 0" fill="none" stroke="#FF8A1F" stroke-width="1.6" stroke-linecap="round"/>';
        s += '<rect x="14" y="32" width="12" height="2.5" rx="1" fill="#C9D3E0" stroke="#1D2340" stroke-width="1.2"/>';
      }
    }
    return s + "</svg>";
  }
  const VIEW_PICS = {
    window: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="15" fill="#DDE3EA" stroke="#1D2340" stroke-width="2"/><circle cx="20" cy="20" r="10" fill="#7FC4F5" stroke="#1D2340" stroke-width="2"/><path d="M14 17a7 7 0 0 1 5-5" stroke="#FFFFFF" stroke-width="2.4" fill="none" stroke-linecap="round"/></svg>',
    inside: '<svg viewBox="0 0 40 40" aria-hidden="true"><rect x="6" y="5" width="28" height="31" rx="3" fill="#E8EEF5" stroke="#1D2340" stroke-width="2"/><circle cx="20" cy="19" r="10" fill="#C9D2DD" stroke="#1D2340" stroke-width="2"/><path d="M12 25h16" stroke="#3E8EE8" stroke-width="5"/><circle cx="27" cy="32" r="2.6" fill="#7A8699" stroke="#1D2340" stroke-width="1.5"/><path d="M27 32L20 19" stroke="#1D2340" stroke-width="1.4"/></svg>'
  };
  const machTiles = Toybox.tiles($("machines"), {
    items: ORDER.map((k) => ({ id: k, name: KINDS[k].name, pic: machinePic(k) })),
    value: cur, rows: 1,
    onPick: (id) => setMachine(id)
  });
  const viewTiles = Toybox.tiles($("views"), {
    items: [{ id: "window", name: "Window", pic: VIEW_PICS.window }, { id: "inside", name: "Inside", pic: VIEW_PICS.inside }],
    value: view, rows: 1,
    onPick: (id) => { view = id; saveSoon(); }
  });
  Toybox.bar($("bottom"), { onNew: startOver, onSurprise: surprise });
  const goBtn = $("go");
  goBtn.addEventListener("click", () => { if (!locked()) moveToDryer(); });
  function updGo() {
    const m = M(), K = KINDS[m.kind];
    const show = K.washer && !m.run && !moving && m.items.some((it) => (it.loc === "drum" || it.loc === "basket") && it.wet > 0.3 && it.dirt < 0.05) &&
      (m.done || !inDrum(m).length);
    if (goBtn.hidden === show) { goBtn.hidden = !show; if (show) placeGo(); }
  }
  function placeGo() {
    if (!L) return;
    const b = L.basket;
    const half = (goBtn.offsetWidth || 200) / 2 + 8;
    goBtn.style.left = Math.round(clamp(sx(tall ? 50 : b.x + b.w / 2), half, W - half)) + "px";
    goBtn.style.top = Math.round(clamp(sy(tall ? 122 : b.y - 10), 30, H - 40)) + "px";
  }
  function setTitle() { const el = document.querySelector(".tb-station"); if (el) el.textContent = KINDS[cur].name; }
  function setMachine(id) {
    if (!KINDS[id]) return;
    cur = id;
    if (!KINDS[id].washer) lastDryer = id;
    machTiles.set(id);
    resetBottle(); hintPart = null; startTry = 0;
    resize(); setTitle(); updGo(); saveSoon();
  }
  const PART_NAMES = { dial: "Cycle dial", temp: "Temperature", start: "Start / Pause", lcd: "Display", drawer: "Soap drawer",
    door: "Door", lid: "Lid", basket: "Laundry basket", bottle: "Laundry soap", lint: "Lint screen", bin: "Lint bin",
    drum: "Drum", motor: "Motor", belt: "Belt", pump: "Drain pump", valve: "Water valves", spring: "Spring", damper: "Shock absorber",
    heater: "Heater", fan: "Blower fan", duct: "Air vent", agitator: "Agitator", impeller: "Impeller", tub: "Tub", basketw: "Wash basket",
    hose: "Drain hose", lifter: "Lifter", gearbox: "Gearbox" };
  function tagPart(id) {
    const m = M();
    let name = PART_NAMES[id];
    if (id === "door" && KINDS[m.kind].top) name = "Lid";
    if (id === "temp" && !KINDS[m.kind].washer) name = "Heat";
    const p = partPt(id);
    if (p && name) Toybox.nametag(name, p.x, p.y - 16, 2000);
    flashPart(id);
  }
  function flashPart(id) { M().flash[id] = now(); }

  // =====================================================================================================
  // Surprise
  // =====================================================================================================
  // A fun moment on this machine, then play goes on: soap bubbles float up, the clothes in the basket hop like
  // popcorn, a sock does a loop round the machine. They take turns.
  let fx = null, surpriseN = 0;
  function surprise() {
    if (fx) return;
    const kinds = ["bubbles", "hop", "sock"];
    let k = kinds[surpriseN++ % kinds.length];
    if (k === "hop" && !inBasket(M()).length) k = "bubbles";
    fx = { k, t0: now(), items: [] };
    if (k === "bubbles") {
      const m = M(), d = drumOf(m.kind, view);
      for (let i = 0; i < 22; i++) fx.items.push({ x: d.x + (hash(i) - 0.5) * d.r * 1.6, y: d.y + (hash(i + 40) - 0.2) * d.r, r: 2 + hash(i + 80) * 4, d: hash(i + 120) * 1.4, w: (hash(i + 160) - 0.5) * 8 });
    }
  }
  function fxDone(t) { return (fx.k === "bubbles" && t > 6) || (fx.k === "hop" && t > 2.6) || (fx.k === "sock" && t > 4.2); }

  // =====================================================================================================
  // Input
  // =====================================================================================================
  function partList() {
    const m = M(), K = KINDS[m.kind], P = panelOf(m.kind), d = drumOf(m.kind, view);
    const box = (id, r) => ({ id, x: r.x + r.w / 2, y: r.y + r.h / 2, r: Math.min(r.w, r.h) / 2, box: [r.x, r.y, r.w, r.h] });
    const l = [
      { id: "dial", x: P.dial.x, y: P.dial.y, r: P.dial.r + 1 },
      box("lcd", P.lcd), box("temp", P.temp), box("start", P.start)
    ];
    if (P.drawer) l.push(box("drawer", { x: P.drawer.x, y: P.drawer.y, w: P.drawer.w, h: P.drawer.h + m.drawer * 3 }));
    const b = L.basket;
    l.push(box("basket", { x: b.x, y: b.y - 6, w: b.w, h: b.h + 6 }));
    if (K.washer) { const bt = BT; l.push({ id: "bottle", x: bt.x, y: bt.y - 13, r: 9, box: [bt.x - 8, bt.y - 28, 16, 28] }); }
    else l.push({ id: "bin", x: L.side.x, y: L.side.y - 9, r: 8, box: [L.side.x - 9, L.side.y - 18, 18, 18] });
    // the door or lid
    if (!K.top) {
      if (m.door < 0.5) l.push({ id: "door", x: 50, y: 78, r: 37 });
      else { const dx = 14 + 36 * Math.cos(m.door * 2.0); l.push({ id: "door", x: dx, y: 78, r: 13 }); }
    } else {
      if (view === "window") {
        if (m.door < 0.5) l.push(box("door", { x: 4, y: 24, w: 92, h: 42 }));
        else l.push(box("door", { x: 8, y: -15, w: 84, h: 15 }));
      } else l.push(box("door", { x: 6, y: 20, w: 88, h: 9 }));
    }
    if (!K.washer) {
      const lp = lintPos(m);
      if (lp) l.push(box("lint", lp));
    }
    l.push({ id: "drum", x: d.x, y: d.y, r: d.r });
    if (view === "inside") insideParts(m).forEach((p) => l.push(p));
    return l;
  }
  // The lint screen's place (null when the front dryer's door hides it).
  function lintPos(m) {
    const K = KINDS[m.kind];
    if (K.washer) return null;
    if (K.top) return view === "window" ? { x: 34, y: 67, w: 32, h: 6 } : { x: 64, y: 22, w: 22, h: 6 };
    if (view === "window") return m.door > 0.6 ? { x: 39, y: 101, w: 22, h: 6 } : null;
    return { x: 38, y: 112, w: 24, h: 6 };
  }
  function insideParts(m) {
    const K = KINDS[m.kind];
    if (K.washer && K.top) return [
      { id: K.ag === "column" ? "agitator" : "impeller", x: 50, y: K.ag === "column" ? 80 : 110, r: K.ag === "column" ? 7 : 9 },
      { id: "motor", x: 50, y: 124, r: 5 }, { id: "pump", x: 22, y: 124, r: 4.5 }, { id: "valve", x: 88, y: 26, r: 4 }, { id: "tub", x: 14, y: 80, r: 3 }
    ];
    if (K.washer) return [
      { id: "motor", x: 78, y: 115, r: 5.5 }, { id: "pump", x: 20, y: 117, r: 5 }, { id: "valve", x: 90, y: 33, r: 4 },
      { id: "spring", x: 13, y: 36, r: 3.5 }, { id: "spring", x: 87, y: 36, r: 3.5 }, { id: "damper", x: 30, y: 117, r: 3.5 }, { id: "belt", x: 66, y: 112, r: 3 }
    ];
    return [
      { id: "heater", x: 82, y: 38, r: 6 }, { id: "fan", x: 18, y: 116, r: 5 }, { id: "motor", x: 72, y: 117, r: 5 },
      { id: "duct", x: 4, y: 118, r: 4 }, { id: "belt", x: 10.5, y: 76, r: 2.5 }
    ];
  }
  function partPt(id) {
    if (id === "go") {
      if (goBtn.hidden) return null;
      const r = goBtn.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.height / 2 };
    }
    const p = partList().find((q) => q.id === id);
    if (!p) return null;
    const v = vp(p.x, p.y); v.r = p.r * sc; return v;
  }
  function hit(cx, cy) {
    const w = world(cx, cy), reach = 18 / sc;
    let best = null, bd = Infinity;
    partList().forEach((p) => {
      let d;
      if (p.box) {
        const b = p.box, dx = Math.max(b[0] - w.x, 0, w.x - (b[0] + b[2])), dy = Math.max(b[1] - w.y, 0, w.y - (b[1] + b[3]));
        d = Math.hypot(dx, dy) - 0.01;
      } else d = Math.hypot(w.x - p.x, w.y - p.y) - p.r;
      // A finger on a part: the smallest part under it wins (the lint screen and the door sit on the big drum).
      // Near no part: the nearest one within reach.
      if (d <= 0) d = -1000 + (p.box ? Math.min(p.box[2], p.box[3]) : p.r * 2) + (p.id === "drum" ? 500 : 0);
      if (d <= reach && d < bd) { bd = d; best = p.id; }
    });
    return best;
  }
  let drag = null;
  Toybox.press(cv, {
    any: true,
    hit: (x, y) => hit(x, y) || "",
    dragStart: (part, e, s) => {
      if (locked()) return;
      const m = M();
      if (part === "bottle" && KINDS[m.kind].washer && !BT.auto && !m.run) {
        const w = world(s.x, s.y);
        drag = { k: "bottle", dx: BT.x - w.x, dy: BT.y - w.y }; BT.drag = true; BT.back = null;
        ghost.learned("bottle");
      } else if (part === "dial" && !m.run) {
        const P = panelOf(m.kind).dial, w = world(s.x, s.y);
        drag = { k: "dial", a0: Math.atan2(w.y - P.y, w.x - P.x), acc: 0 };
      } else if (part === "lint") {
        // pulling the lint screen out cleans it, the same as a tap
        tapPart("lint");
      } else if (part && part !== "drum") drag = { k: "tap", part };
    },
    move: (part, e, s) => {
      if (!drag || locked()) return;
      const m = M(), w = world(s.x, s.y);
      if (drag.k === "bottle") { BT.x = w.x + drag.dx; BT.y = w.y + drag.dy; }
      else if (drag.k === "dial") {
        const P = panelOf(m.kind).dial, a = Math.atan2(w.y - P.y, w.x - P.x);
        let da = a - drag.a0; if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;
        drag.a0 = a; drag.acc += da;
        m.dialA = (m.dialA || 0) + da;
        if (Math.abs(drag.acc) > 0.9) { const dir = drag.acc > 0 ? 1 : -1; drag.acc = 0; turnDial(m, dir); m.dialA = 0; }
      }
    },
    up: () => {
      const d = drag; drag = null;
      if (!d) return;
      const m = M();
      if (d.k === "bottle") {
        BT.drag = false; BT.back = { t0: now(), x: BT.x, y: BT.y };
        if (!KINDS[m.kind].top && m.soap > 0.05) BT.closeAt = now() + 0.7;
        saveSoon();
      } else if (d.k === "dial") m.dialA = null;
      else if (d.k === "tap" && !locked()) tapPart(d.part);
    },
    tap: (part) => tapPart(part)
  });
  function tapPart(part) {
    if (locked()) return;
    const m = M();
    if (part === "start") tapStart(m);
    else if (part === "dial") turnDial(m, 1);
    else if (part === "temp") tapTemp(m);
    else if (part === "door") tapDoor(m);
    else if (part === "basket") tapBasket(m);
    else if (part === "bottle") tapBottle(m);
    else if (part === "drawer") tapDrawer(m);
    else if (part === "lint") tapLint(m);
    else if (part === "lcd") { tagPart("lcd"); }
    else if (part === "drum") {
      if (!m.run && m.done && inDrum(m).length) unloadClothes(m);
      else if (!m.run && !inDrum(m).length && inBasket(m).length && m.open) loadClothes(m);
      else tagPart(KINDS[m.kind].washer && KINDS[m.kind].top && view === "inside" ? "basketw" : "drum");
    } else if (part) tagPart(part);
    else {
      const w = want();
      if (w && w.say) hint(w.say, w.part);
    }
  }

  // =====================================================================================================
  // Drawing helpers
  // =====================================================================================================
  function rr(x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function fs(fill, lw) {
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (lw !== 0) { ctx.lineWidth = (lw || 1) * LW; ctx.strokeStyle = INK; ctx.lineJoin = "round"; ctx.stroke(); }
  }
  function circ(x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0.01, r), 0, TAU); }
  function line(pts, w, col) {
    ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.lineWidth = w; ctx.strokeStyle = col || INK; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke();
  }
  function text(s, x, y, size, col, weight, maxW) {
    let f = size;
    ctx.font = (weight || 800) + " " + f + 'px "Baloo 2", "Trebuchet MS", sans-serif';
    if (maxW) { const w = ctx.measureText(s).width; if (w > maxW) { f = size * maxW / w; ctx.font = (weight || 800) + " " + f + 'px "Baloo 2", "Trebuchet MS", sans-serif'; } }
    ctx.fillStyle = col || INK; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(s, x, y);
  }
  const glowOn = (id) => {
    const w = want(), t = now();
    return (hintPart === id && t < hintT) || (w && w.part === id && !Toybox.timer.locked());
  };
  function glowRing(x, y, r, t) {
    const a = 0.45 + 0.35 * Math.sin(t * 4);
    circ(x, y, r); ctx.lineWidth = LW * 3; ctx.strokeStyle = "rgba(255,201,60," + a.toFixed(2) + ")"; ctx.stroke();
  }
  function glowBox(x, y, w, h, t) {
    const a = 0.45 + 0.35 * Math.sin(t * 4);
    rr(x - 1.5, y - 1.5, w + 3, h + 3, 3); ctx.lineWidth = LW * 3; ctx.strokeStyle = "rgba(255,201,60," + a.toFixed(2) + ")"; ctx.stroke();
  }
  const flashK = (m, id) => { const f = m.flash[id]; return f ? clamp(1 - (now() - f) / 0.35, 0, 1) : 0; };

  // =====================================================================================================
  // Drawing the clothes, water and suds
  // =====================================================================================================
  function garmentPath(k) {
    ctx.beginPath();
    if (k === "shirt") {
      ctx.moveTo(-0.35, -0.62); ctx.lineTo(-0.92, -0.32); ctx.lineTo(-0.72, 0.06); ctx.lineTo(-0.46, -0.04); ctx.lineTo(-0.46, 0.7);
      ctx.lineTo(0.46, 0.7); ctx.lineTo(0.46, -0.04); ctx.lineTo(0.72, 0.06); ctx.lineTo(0.92, -0.32); ctx.lineTo(0.35, -0.62);
      ctx.quadraticCurveTo(0, -0.36, -0.35, -0.62); ctx.closePath();
    } else if (k === "pants") {
      ctx.moveTo(-0.5, -0.75); ctx.lineTo(0.5, -0.75); ctx.lineTo(0.62, 0.82); ctx.lineTo(0.12, 0.82); ctx.lineTo(0, -0.1);
      ctx.lineTo(-0.12, 0.82); ctx.lineTo(-0.62, 0.82); ctx.closePath();
    } else if (k === "sock") {
      ctx.moveTo(-0.32, -0.9); ctx.lineTo(0.22, -0.9); ctx.lineTo(0.22, 0.22); ctx.quadraticCurveTo(0.95, 0.22, 0.92, 0.58);
      ctx.quadraticCurveTo(0.88, 0.9, 0.3, 0.9); ctx.lineTo(-0.08, 0.9); ctx.quadraticCurveTo(-0.32, 0.9, -0.32, 0.6); ctx.closePath();
    } else if (k === "towel") {
      rr(-0.88, -0.62, 1.76, 1.24, 0.14);
    } else rr(-0.62, -0.62, 1.24, 1.24, 0.16);
  }
  function drawGarment(it, x, y, size, rot, alpha) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(rot); ctx.scale(size, size);
    if (alpha != null) ctx.globalAlpha *= alpha;
    garmentPath(it.k);
    const col = mix(it.c, "#1D2340", 0.3 * it.wet);
    ctx.fillStyle = col; ctx.fill();
    // details: towel stripes, sock heel and toe, shirt collar, pants waistband
    ctx.save(); ctx.clip();
    ctx.fillStyle = mix(col, "#FFFFFF", 0.45);
    if (it.k === "towel") { ctx.fillRect(-0.9, 0.3, 1.8, 0.14); ctx.fillRect(-0.9, -0.44, 1.8, 0.14); }
    else if (it.k === "sock") { ctx.fillRect(-0.4, -0.9, 0.7, 0.22); ctx.beginPath(); ctx.arc(0.75, 0.62, 0.25, 0, TAU); ctx.fill(); }
    else if (it.k === "pants") ctx.fillRect(-0.6, -0.78, 1.2, 0.18);
    else if (it.k === "shirt") { ctx.beginPath(); ctx.arc(0, -0.62, 0.3, 0, Math.PI); ctx.fill(); }
    if (it.dirt > 0.02) {
      ctx.fillStyle = "rgba(120,78,40," + (0.75 * it.dirt).toFixed(2) + ")";
      [[-0.2, 0.25, 0.2], [0.25, -0.15, 0.14], [0.05, 0.55, 0.12]].forEach((d) => { ctx.beginPath(); ctx.ellipse(d[0], d[1], d[2] * 1.3, d[2], 0.5, 0, TAU); ctx.fill(); });
    }
    ctx.restore();
    garmentPath(it.k);
    ctx.lineWidth = LW / size * 0.9; ctx.strokeStyle = INK; ctx.lineJoin = "round"; ctx.stroke();
    // wet clothes drip a little
    if (it.wet > 0.6 && it.loc !== "drum") {
      ctx.fillStyle = "#5FB4FF";
      const k = (now() * 1.2 + it.i * 0.37) % 1;
      ctx.beginPath(); ctx.arc(0.2, 0.8 + k * 0.8, 0.09, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
  const WATER = "rgba(70,150,235,0.42)";
  function sudsBlobs(m, n, fn) {
    const t = now();
    for (let i = 0; i < n; i++) fn(hash(i * 3.1), hash(i * 5.7), 0.5 + hash(i * 7.3) * 0.7, Math.sin(t * 2 + i));
  }

  // =====================================================================================================
  // Drawing the machines
  // =====================================================================================================
  function drawPanel(m, t) {
    const K = KINDS[m.kind], P = panelOf(m.kind);
    // band
    if (K.top) { rr(4, 0, 92, P.band + 2, 4); fs("#E6ECF3"); }
    else { ctx.beginPath(); ctx.moveTo(0, P.band); ctx.lineTo(100, P.band); ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke(); }
    // soap drawer (front washer): slides out toward him; the soap shows in its cup
    if (P.drawer) {
      const d = P.drawer, o = m.drawer;
      if (o > 0.02) {
        rr(d.x + 1, d.y - 5 * o, d.w - 2, 6 * o + 2, 2); fs("#EEF2F7");
        rr(d.x + 3, d.y - 4 * o, d.w * 0.55, 4.5 * o, 1.5); fs("#FFFFFF", 0.7);
        if (m.soap > 0.01) { rr(d.x + 3.6, d.y - 4 * o + 4.5 * o * (1 - m.soap * 0.8), d.w * 0.55 - 1.2, 4.5 * o * m.soap * 0.8, 1); ctx.fillStyle = "#3E8EE8"; ctx.fill(); }
      }
      rr(d.x - o * 0.6, d.y + o * 3, d.w + o * 1.2, d.h, 2.5); fs(mix("#E3E9F1", "#FFFFFF", flashK(m, "drawer")));
      rr(d.x + d.w * 0.25, d.y + o * 3 + d.h * 0.55, d.w * 0.5, 2.2, 1.1); fs("#C2CCD8", 0.7);
      text("Soap", d.x + d.w / 2, d.y + o * 3 + d.h * 0.3, 4.4, INK, 700);
      if (glowOn("drawer")) glowBox(d.x, d.y + o * 3, d.w, d.h, t);
    }
    // dial
    const dl = P.dial, n = cycles(m).length;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * 0.75 + i * (Math.PI * 0.5);
      circ(dl.x + Math.cos(a) * (dl.r + 2.4), dl.y + Math.sin(a) * (dl.r + 2.4), i === m.cyc ? 1.3 : 0.9);
      ctx.fillStyle = i === m.cyc ? "#FFC93C" : "#8A94A6"; ctx.fill();
      if (i === m.cyc) { ctx.lineWidth = LW * 0.6; ctx.strokeStyle = INK; ctx.stroke(); }
    }
    circ(dl.x, dl.y, dl.r); fs(mix("#C9D3E0", "#FFFFFF", flashK(m, "dial")));
    circ(dl.x, dl.y, dl.r * 0.72); fs("#E3E9F1", 0.7);
    const da = -Math.PI * 0.75 + m.cyc * Math.PI * 0.5 + (m.dialA || 0);
    line([dl.x + Math.cos(da) * dl.r * 0.2, dl.y + Math.sin(da) * dl.r * 0.2, dl.x + Math.cos(da) * dl.r * 0.82, dl.y + Math.sin(da) * dl.r * 0.82], LW * 1.6, INK);
    if (glowOn("dial")) glowRing(dl.x, dl.y, dl.r + 2.5, t);
    // display: idle, the cycle and the temperature; running, what it is doing and the minutes left
    const lc = P.lcd;
    rr(lc.x, lc.y, lc.w, lc.h, 2.5); fs(mix("#1E3A40", "#3A6670", flashK(m, "lcd")));
    const green = "#8CF5D2", rem = Math.ceil(remaining(m)), mm = Math.floor(rem / 60), ss = rem % 60;
    const time = mm + ":" + (ss < 10 ? "0" : "") + ss;
    const big = lc.h * 0.36, small = lc.h * 0.3;
    let l1, l2;
    if (m.run) { l1 = m.run.paused ? "Paused" : PH_WORD[phase(m)]; l2 = time; }
    else if (m.done) { l1 = "Done"; l2 = "0:00"; }
    else { l1 = cycles(m)[m.cyc].name; l2 = (K.washer ? TEMPS : HEATS)[m.temp] + "  " + time; }
    text(l1, lc.x + lc.w / 2, lc.y + lc.h * 0.32, big, green, 800, lc.w - 3);
    text(l2, lc.x + lc.w / 2 + (m.run ? 2 : 0), lc.y + lc.h * 0.72, small, green, 700, lc.w - 3);
    // the door lock light, next to the minutes
    if (m.run) {
      const lk = flashK(m, "lock") > 0 ? (Math.sin(t * 20) > 0 ? 1 : 0.4) : 1;
      ctx.globalAlpha = lk;
      const tw = ctx.measureText(l2).width, x = lc.x + lc.w / 2 + 2 - tw / 2 - 3, y = lc.y + lc.h * 0.72 - 0.6;
      rr(x - 1.4, y - 0.4, 2.8, 2.4, 0.5); ctx.fillStyle = "#FFC93C"; ctx.fill();
      ctx.beginPath(); ctx.arc(x, y - 0.4, 0.95, Math.PI, 0); ctx.lineWidth = 0.55; ctx.strokeStyle = "#FFC93C"; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Temp / Heat and Start / Pause
    const tb = P.temp;
    rr(tb.x, tb.y, tb.w, tb.h, 2.5); fs(mix("#FFFFFF", "#FFE59A", flashK(m, "temp")));
    text(K.washer ? "Temp" : "Heat", tb.x + tb.w / 2, tb.y + tb.h / 2 + 0.3, Math.min(4.6, tb.h * 0.5), INK, 800, tb.w - 2);
    const st = P.start, on = m.run && !m.run.paused;
    rr(st.x, st.y, st.w, st.h, 2.5); fs(mix(on ? "#FFC93C" : "#3CC46B", "#FFFFFF", flashK(m, "start") * 0.6));
    text(on ? "Pause" : "Start", st.x + st.w / 2, st.y + st.h / 2 + 0.3, Math.min(4.6, st.h * 0.5), INK, 800, st.w - 2);
    if (glowOn("start")) glowBox(st.x, st.y, st.w, st.h, t);
  }
  // The inside of a drum on its side (front washer, dryers): steel with holes (washer) and lifters.
  function drawSideDrum(m, d, washer, t, R, big) {
    big = big || 1;    // how big the clothes look (bigger through the window)
    ctx.save();
    circ(d.x, d.y, R); ctx.clip();
    ctx.fillStyle = washer ? "#AEB9C7" : "#C3CBD6"; ctx.fillRect(d.x - R, d.y - R, R * 2, R * 2);
    // holes turn with the drum
    if (washer) {
      ctx.fillStyle = "#8995A6";
      for (let ring = 0; ring < 3; ring++) {
        const rr0 = R * (0.42 + ring * 0.22), n = 10 + ring * 6;
        for (let i = 0; i < n; i++) {
          const a = m.drumA + i * TAU / n + ring * 0.2;
          circ(d.x + rr0 * Math.sin(a), d.y + rr0 * Math.cos(a), R * 0.025); ctx.fill();
        }
      }
    } else {
      ctx.strokeStyle = "rgba(29,35,64,0.12)"; ctx.lineWidth = R * 0.02;
      for (let i = 0; i < 12; i++) { const a = m.drumA + i * TAU / 12; line([d.x, d.y, d.x + R * Math.sin(a), d.y + R * Math.cos(a)], R * 0.015, "rgba(29,35,64,0.1)"); }
    }
    // the back of the drum: a darker middle
    circ(d.x, d.y, R * 0.28); ctx.fillStyle = "rgba(29,35,64,0.12)"; ctx.fill();
    // water (washer)
    const ys = d.y + R * (1 - m.water * 0.7);
    if (m.water > 0.01) {
      ctx.beginPath(); ctx.moveTo(d.x - R, d.y + R);
      for (let i = 0; i <= 20; i++) { const x = d.x - R + i * R / 10; ctx.lineTo(x, ys + Math.sin(i * 0.9 + t * 3 + m.drumA * 2) * R * 0.03); }
      ctx.lineTo(d.x + R, d.y + R); ctx.closePath(); ctx.fillStyle = WATER; ctx.fill();
    }
    // lifters
    for (let i = 0; i < 3; i++) {
      const a = m.drumA + i * TAU / 3, s = Math.sin(a), c = Math.cos(a), px = -c, py = s;
      ctx.beginPath();
      ctx.moveTo(d.x + R * 1.02 * s + px * R * 0.1, d.y + R * 1.02 * c + py * R * 0.1);
      ctx.lineTo(d.x + R * 0.8 * s, d.y + R * 0.8 * c);
      ctx.lineTo(d.x + R * 1.02 * s - px * R * 0.1, d.y + R * 1.02 * c - py * R * 0.1);
      ctx.closePath(); fs("#E3E8EF", 0.8);
    }
    // clothes (behind the water's surface tint they look under water)
    const list = inDrum(m).slice().sort((a, b) => a.z - b.z);
    list.forEach((it) => drawGarment(it, d.x + it.x * R, d.y + it.y * R, it.s * R * big, it.rot));
    if (m.water > 0.01) {
      ctx.beginPath(); ctx.moveTo(d.x - R, d.y + R);
      for (let i = 0; i <= 20; i++) { const x = d.x - R + i * R / 10; ctx.lineTo(x, ys + Math.sin(i * 0.9 + t * 3 + m.drumA * 2) * R * 0.03); }
      ctx.lineTo(d.x + R, d.y + R); ctx.closePath(); ctx.fillStyle = "rgba(70,150,235,0.22)"; ctx.fill();
    }
    // suds ride on the water's surface (and cling to the glass)
    if (m.suds > 0.02) {
      const n = Math.round(6 + m.suds * 26);
      ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.strokeStyle = "rgba(29,35,64,0.25)"; ctx.lineWidth = LW * 0.5;
      sudsBlobs(m, n, (a, b, s, w) => {
        const x = d.x - R + a * R * 2, y = (m.water > 0.05 ? ys : d.y + R * 0.85) - b * R * 0.25 * m.suds + w * R * 0.02;
        circ(x, y, R * 0.07 * s * (0.6 + m.suds)); ctx.fill(); ctx.stroke();
      });
    }
    // water coming in from the top during a fill
    if (m.run && (phase(m) === "fill" || phase(m) === "fill2")) {
      ctx.fillStyle = "rgba(95,180,255,0.8)";
      for (let i = 0; i < 8; i++) { const k = (t * 1.6 + i / 8) % 1; circ(d.x - R * 0.15 + hash(i) * R * 0.3, d.y - R + k * (ys - d.y + R), R * 0.03); ctx.fill(); }
    }
    // the heat in a dryer: a warm glow and the steam leaving wet clothes
    if (!washer && m.heat > 0.02) {
      ctx.fillStyle = "rgba(255,140,40," + (0.12 * m.heat).toFixed(3) + ")"; ctx.fillRect(d.x - R, d.y - R, R * 2, R * 2);
      const wet = inDrum(m).reduce((a, it) => a + it.wet, 0) / Math.max(1, inDrum(m).length);
      if (wet > 0.1) for (let i = 0; i < 6; i++) {
        const k = (t * 0.5 + i / 6) % 1;
        circ(d.x + (hash(i + 3) - 0.5) * R * 1.2 + Math.sin(t + i) * R * 0.05, d.y + R * 0.4 - k * R * 1.2, R * (0.05 + k * 0.08));
        ctx.fillStyle = "rgba(255,255,255," + (0.5 * (1 - k) * wet).toFixed(2) + ")"; ctx.fill();
      }
    }
    // lint drifting in the air
    if (!washer && m.run) {
      ctx.fillStyle = "rgba(160,168,182,0.8)";
      for (let i = 0; i < 5; i++) { const a = t * 0.7 + i * 1.3; circ(d.x + Math.sin(a * 1.3) * R * 0.6, d.y + Math.cos(a) * R * 0.5, R * 0.025); ctx.fill(); }
    }
    ctx.restore();
    circ(d.x, d.y, R); ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke();
  }
  function quad(x1, y1, x2, y2, x3, y3, x4, y4) {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4); ctx.closePath();
  }
  // Looking down at an angle into a top-loader's tub: the rim is an oval (TOP), the floor sits TUB_D lower, so he
  // sees the far half of the basket wall, the floor, the agitator standing up or the impeller lying on the floor,
  // and the clothes rolling over in the water.
  const TOP = { x: 50, y: 47, rx: 36, ry: 20 }, TUB_D = 17;
  function tubPt(rho, al, h) {
    return { x: TOP.x + Math.cos(al) * rho * TOP.rx * 0.9, y: TOP.y + Math.sin(al) * rho * TOP.ry * 0.9 + (1 - h) * TUB_D };
  }
  function drawTopTub(m, t) {
    const K = KINDS[m.kind], c = TOP;
    // the white rim around the opening
    ctx.beginPath(); ctx.ellipse(c.x, c.y, c.rx + 3, c.ry + 2.4, 0, 0, TAU); fs("#E9EEF4", 1);
    ctx.save();
    ctx.beginPath(); ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, TAU); ctx.clip();
    ctx.fillStyle = "#8E9AAB"; ctx.fillRect(c.x - c.rx, c.y - c.ry, c.rx * 2, c.ry * 2 + TUB_D);
    // the far wall of the basket with its holes (they slide round in the spin)
    for (let z = 0; z < 5; z++) for (let i = 0; i < 26; i++) {
      const a = Math.PI + (i + 0.5) / 26 * Math.PI + ((m.basA % (TAU / 26)) + TAU / 26) % (TAU / 26) - TAU / 52;
      const p = { x: c.x + Math.cos(a) * c.rx * 0.97, y: c.y + Math.sin(a) * c.ry * 0.97 + (z + 0.6) / 5 * TUB_D };
      circ(p.x, p.y, 0.55); ctx.fillStyle = "#6F7B8D"; ctx.fill();
    }
    // the floor
    ctx.beginPath(); ctx.ellipse(c.x, c.y + TUB_D, c.rx * 0.95, c.ry * 0.95, 0, 0, TAU); ctx.fillStyle = "#B4BFCC"; ctx.fill();
    ctx.lineWidth = LW * 0.6; ctx.strokeStyle = "rgba(29,35,64,0.35)"; ctx.stroke();
    const fy = c.y + TUB_D;
    if (K.ag !== "column") {
      // the impeller: a low disc with vanes on the floor
      ctx.beginPath(); ctx.ellipse(c.x, fy, c.rx * 0.55, c.ry * 0.55, 0, 0, TAU); fs("#EEF2F7", 0.8);
      for (let i = 0; i < 6; i++) {
        const a = m.agA + i * TAU / 6;
        line([c.x + Math.cos(a) * c.rx * 0.1, fy + Math.sin(a) * c.ry * 0.1, c.x + Math.cos(a + 0.35) * c.rx * 0.52, fy + Math.sin(a + 0.35) * c.ry * 0.52 - 0.8], LW * 1.3, "#8A94A6");
      }
      ctx.beginPath(); ctx.ellipse(c.x, fy - 1, c.rx * 0.1, c.ry * 0.1, 0, 0, TAU); fs("#C9D3E0", 0.8);
    }
    const list = inDrum(m).map((it) => ({ it, p: tubPt(it.rho, it.al, it.h), back: Math.sin(it.al) < 0 })).sort((a, b) => a.p.y - b.p.y);
    const drawOne = (q) => drawGarment(q.it, q.p.x, q.p.y, q.it.s * c.rx * (1.35 + 0.3 * q.it.h), q.it.rot + q.it.al * 0.5);
    list.forEach((q) => { if (q.back || K.ag !== "column") drawOne(q); });
    if (K.ag === "column") {
      // the column agitator stands up from the floor; its fins twist with it
      const top = c.y + 0.08 * TUB_D - 3, w = 4.2;
      quad(c.x - w - 1.5, fy, c.x + w + 1.5, fy, c.x + w, top, c.x - w, top); fs("#FFFFFF", 1);
      for (let i = 0; i < 4; i++) {
        const y = top + 5 + i * ((fy - top - 6) / 3.5), a = m.agA * 1.6 + i * 0.9, ex = (w + 3.5) * Math.cos(a);
        line([c.x - ex, y + Math.sin(a) * 1.2, c.x + ex, y - Math.sin(a) * 1.2], LW * 2.2, INK);
        line([c.x - ex, y + Math.sin(a) * 1.2, c.x + ex, y - Math.sin(a) * 1.2], LW * 1.1, "#FFFFFF");
      }
      ctx.beginPath(); ctx.ellipse(c.x, top, w, 1.8, 0, 0, TAU); fs("#E3E9F1", 1);
      ctx.save(); ctx.translate(c.x, top); ctx.rotate(0); line([Math.cos(m.agA) * -2.5, Math.sin(m.agA) * -0.9, Math.cos(m.agA) * 2.5, Math.sin(m.agA) * 0.9], LW * 0.9, "#8A94A6"); ctx.restore();
      list.forEach((q) => { if (!q.back) drawOne(q); });
    }
    // water: its surface is an oval at the water's height; below it everything is tinted
    if (m.water > 0.01) {
      const ys = c.y + (1 - m.water * 0.9) * TUB_D;
      ctx.beginPath(); ctx.ellipse(c.x, ys, c.rx, c.ry, 0, 0, TAU); ctx.rect(c.x - c.rx, ys, c.rx * 2, c.ry + TUB_D);
      ctx.fillStyle = "rgba(70,150,235," + (0.18 + m.water * 0.2).toFixed(2) + ")"; ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = LW * 0.7;
      for (let i = 0; i < 3; i++) {
        const k = (t * (0.3 + m.agK * 0.4) + i / 3) % 1;
        ctx.globalAlpha = 1 - k; ctx.beginPath(); ctx.ellipse(c.x, ys, c.rx * (0.2 + k * 0.75), c.ry * (0.2 + k * 0.75), 0, 0, TAU); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (m.suds > 0.02) {
        ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.strokeStyle = "rgba(29,35,64,0.25)"; ctx.lineWidth = LW * 0.5;
        sudsBlobs(m, Math.round(6 + m.suds * 28), (a, b, s2, w) => {
          const ang = a * TAU + m.agA * 0.3, r = 0.25 + b * 0.7;
          circ(c.x + Math.cos(ang) * r * c.rx, ys + Math.sin(ang) * r * c.ry + w * 0.3, 2.2 * s2 * (0.6 + m.suds)); ctx.fill(); ctx.stroke();
        });
      }
    }
    // soap poured in waits on the clothes until the water comes
    if (m.soap > 0.02 && !m.run) { ctx.beginPath(); ctx.ellipse(c.x + 10, c.y + TUB_D - 2, 4 + 6 * m.soap, 1.6 + 2.2 * m.soap, 0, 0, TAU); ctx.fillStyle = "rgba(62,142,232,0.9)"; ctx.fill(); }
    // the water pours in from the back of the rim
    if (m.run && (phase(m) === "fill" || phase(m) === "fill2")) {
      const ys = c.y + (1 - m.water * 0.9) * TUB_D;
      ctx.fillStyle = "rgba(95,180,255,0.85)"; ctx.fillRect(c.x + 14, c.y - c.ry + 1, 2.4, ys - (c.y - c.ry + 1) + 2);
    }
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(c.x, c.y, c.rx, c.ry, 0, 0, TAU); ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke();
  }
  // The top dryer: a hatch in the top, and under it the drum lying on its side (axle left to right) turning toward
  // him, so the lifters and the clothes come over the top and tumble down.
  function drawTopHatch(m, t) {
    const X0 = 18, X1 = 82, Y0 = 29, Y1 = 63, cy = (Y0 + Y1) / 2, hh = (Y1 - Y0) / 2;
    quad(X0 - 3, Y1 + 2.5, X1 + 3, Y1 + 2.5, X1 + 1, Y0 - 2.5, X0 - 1, Y0 - 2.5); fs("#E9EEF4", 1);
    ctx.save();
    quad(X0, Y1, X1, Y1, X1 - 2, Y0, X0 + 2, Y0); ctx.clip();
    const g = ctx.createLinearGradient(0, Y0, 0, Y1);
    g.addColorStop(0, "#7F8B9C"); g.addColorStop(0.55, "#C9D1DC"); g.addColorStop(1, "#8D98A8");
    ctx.fillStyle = g; ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0);
    for (let i = 0; i < 3; i++) {
      const a = m.drumA + i * TAU / 3;
      if (Math.cos(a) < 0) continue;
      const y = cy + Math.sin(a) * hh;
      rr(X0 + 2, y - 1.4, X1 - X0 - 4, 2.8, 1.4); fs("#E3E8EF", 0.7);
    }
    const list = inDrum(m).slice().sort((a, b) => b.y - a.y);
    list.forEach((it) => drawGarment(it, 50 + it.z * 22, cy + it.x * hh * 1.05, it.s * 30 * (1.35 + 0.4 * -it.y), it.rot));
    if (m.heat > 0.02) { ctx.fillStyle = "rgba(255,140,40," + (0.12 * m.heat).toFixed(3) + ")"; ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0); }
    ctx.restore();
    quad(X0, Y1, X1, Y1, X1 - 2, Y0, X0 + 2, Y0); ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke();
  }
  function drawGlass(x, y, r) {
    circ(x, y, r); ctx.fillStyle = "rgba(170,210,240,0.22)"; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r * 0.8, Math.PI * 1.1, Math.PI * 1.45); ctx.lineWidth = r * 0.08; ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineCap = "round"; ctx.stroke();
    circ(x, y, r); ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke();
  }
  // The front door: closed over the window, or swung open on its hinge on the left.
  function drawFrontDoor(m, t, faint) {
    const a = m.door * 2.0, xh = 14, cx = xh + 36 * Math.cos(a), rx = Math.abs(36 * Math.cos(a));
    if (faint) ctx.globalAlpha = 0.35;
    // the door's ring (its middle is the window, so the drum shows through)
    ctx.beginPath(); ctx.ellipse(cx, 78, Math.max(0.5, rx), 36, 0, 0, TAU); ctx.ellipse(cx, 78, Math.max(0.3, rx * 0.78), 28, 0, 0, TAU);
    ctx.fillStyle = "#DDE3EA"; ctx.fill("evenodd");
    ctx.beginPath(); ctx.ellipse(cx, 78, Math.max(0.5, rx), 36, 0, 0, TAU); ctx.lineWidth = LW * 1.2; ctx.strokeStyle = INK; ctx.stroke();
    ctx.beginPath(); ctx.ellipse(cx, 78, Math.max(0.3, rx * 0.78), 28, 0, 0, TAU);
    ctx.fillStyle = m.door < 0.05 ? "rgba(170,210,240,0.18)" : "rgba(170,210,240,0.45)"; ctx.fill(); ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke();
    if (m.door < 0.05) {
      ctx.beginPath(); ctx.arc(50, 78, 22, Math.PI * 1.1, Math.PI * 1.45); ctx.lineWidth = 2.2; ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineCap = "round"; ctx.stroke();
      // the handle
      rr(cx + rx - 5, 70, 3.2, 16, 1.6); fs("#C2CCD8", 0.8);
    }
    ctx.globalAlpha = 1;
    if (glowOn("door")) { if (m.door < 0.5) glowRing(50, 78, 38, t); else glowRing(cx, 78, 14, t); }
  }
  function drawLint(m, t, x, y, w, h) {
    const out = lintOut(m), yy = y - out * 12;
    rr(x, yy, w, h, 1.5); fs("#B7C1CE", 0.9);
    // the mesh
    ctx.save(); rr(x + 1, yy + 1, w - 2, h - 2, 1); ctx.clip();
    ctx.strokeStyle = "rgba(29,35,64,0.25)"; ctx.lineWidth = 0.3;
    for (let i = 0; i < w; i += 1.2) line([x + i, yy, x + i, yy + h], 0.25, "rgba(29,35,64,0.25)");
    if (m.lint > 0.02) {
      ctx.fillStyle = "rgba(150,156,170," + (0.4 + 0.6 * m.lint).toFixed(2) + ")";
      rr(x + 1, yy + 1, (w - 2), h - 2, 1); ctx.fill();
      ctx.fillStyle = "rgba(200,205,214,0.9)";
      for (let i = 0; i < 6; i++) { circ(x + 2 + hash(i) * (w - 4), yy + 1.5 + hash(i + 5) * (h - 3), 0.8 + m.lint * 0.8); ctx.fill(); }
    }
    ctx.restore();
    // the peeled sheet of fluff flies to the bin
    const a = m.lintAnim;
    if (a) {
      const k = clamp((now() - a.t0 - 0.6) / 0.9, 0, 1);
      if (k > 0 && k < 1) {
        const b = { x: L.side.x, y: L.side.y - 14 };
        const px = lerp(x + w / 2, b.x, k), py = lerp(yy, b.y, k) - Math.sin(k * Math.PI) * 14;
        // a soft gray cloud of fluff
        ctx.save(); ctx.translate(px, py); ctx.rotate(Math.sin(k * 6) * 0.3);
        ctx.beginPath(); ctx.arc(-3, 0.5, 2.6, 0, TAU); ctx.arc(0, -1, 3.2, 0, TAU); ctx.arc(3.2, 0.6, 2.4, 0, TAU);
        ctx.fillStyle = "#B4BAC7"; ctx.fill(); ctx.lineWidth = LW * 0.6; ctx.strokeStyle = "rgba(29,35,64,0.5)"; ctx.stroke();
        ctx.restore();
      }
    }
    if (glowOn("lint")) glowBox(x, yy, w, h, t);
  }
  function drawFrontMachine(m, t) {
    const K = KINDS[m.kind], washer = K.washer, ins = view === "inside";
    rr(0, 0, 100, 130, 5); fs(K.body, 1.5);
    rr(4, 122, 92, 6, 2); fs("#DCE3EC", 0.7);
    drawPanel(m, t);
    if (!ins) {
      circ(50, 78, 33); fs("#C9D2DD");
      circ(50, 78, 30); fs("#5B6475");
      drawSideDrum(m, { x: 50, y: 78 }, washer, t, 27.5, 1.75);
      if (!washer && m.door > 0.6) { const lp = lintPos(m); if (lp) drawLint(m, t, lp.x, lp.y, lp.w, lp.h); }
      if (m.door < 0.05) drawGlass(50, 78, 28);
      drawFrontDoor(m, t, false);
    } else {
      drawFrontInside(m, t);
      drawFrontDoor(m, t, true);
    }
  }
  function flowLine(pts, col, t, on) {
    line(pts, LW * 3.2, INK);
    line(pts, LW * 2, "#9AA6B6");
    if (on) {
      ctx.save(); ctx.setLineDash([2, 2.5]); ctx.lineDashOffset = -t * 12;
      line(pts, LW * 1.6, col); ctx.restore();
    }
  }
  function drawFrontInside(m, t) {
    const K = KINDS[m.kind], washer = K.washer, ph = phase(m), d = drumOf(m.kind, "inside");
    rr(3, 29, 94, 92, 3); fs("#E8EEF5", 0.8);
    if (washer) {
      // springs from the top, shock absorbers below, the tub, the motor and belt, the drain pump and hose
      const sp = (x0, y0, x1, y1) => { const pts = [x0, y0]; for (let i = 1; i < 8; i++) { const k = i / 8; pts.push(lerp(x0, x1, k) + (i % 2 ? 1.6 : -1.6), lerp(y0, y1, k)); } pts.push(x1, y1); line(pts, LW * 1.1, "#5B6475"); };
      const wob = m.spinning ? Math.sin(t * 30) * 0.6 : 0;
      sp(10, 31, 16, 42 + wob); sp(90, 31, 84, 42 + wob);
      line([30, 109 + wob, 27, 120], LW * 2.6, "#5B6475"); line([70, 109 + wob, 73, 120], LW * 2.6, "#5B6475");
      // motor and belt (the belt runs up to the big pulley behind the drum)
      line([78, 115, 50, 76], LW * 1.4, "#2A3148"); line([82, 113, 54, 74], LW * 1.4, "#2A3148");
      rr(72, 110, 14, 10, 2.5); fs("#7A8699");
      circ(80, 115, 2.2); fs("#C9D3E0", 0.7);
      // drain pump and hose, out the side
      const draining = ph === "drain" || ph === "drain2" || ph === "spin";
      flowLine([20, 117, 6, 117, 6, 104, -2, 104], "#5FB4FF", t, draining && m.water > 0.01 || ph === "spin" && m.run && m.run.t < 6);
      circ(20, 117, 4.6); fs("#7A8699");
      ctx.save(); ctx.translate(20, 117); ctx.rotate(draining ? t * 12 : 0);
      for (let i = 0; i < 4; i++) { ctx.rotate(TAU / 4); line([0, 0, 3.2, 0], LW, "#E3E9F1"); }
      ctx.restore();
      // water valves and the pipe to the soap drawer, then down into the tub
      const filling = ph === "fill" || ph === "fill2";
      const col = ["#5FB4FF", "#A88CF0", "#FF7A6B"][m.temp];
      flowLine([90, 33, 90, 31, 16, 31, 16, 26], col, t, filling);
      flowLine([16, 26, 16, 31, 22, 40], col, t, filling);
      circ(87, 33, 2.6); fs("#3E8EE8", 0.8); circ(93, 33, 2.6); fs("#E23B4E", 0.8);
      // tub around the drum
      circ(d.x, d.y + wob, d.r + 4.5); fs("#B9C3D0", 1.2);
      drawSideDrum(m, { x: d.x, y: d.y + wob }, true, t, d.r, 1.25);
    } else {
      // dryer: belt round the drum, motor, blower fan, heater, lint screen and the air vent out the back
      const heatK = m.heat;
      // air path arrows: heater -> drum -> lint screen -> fan -> vent
      // heater housing (top right) with its coil glowing
      rr(72, 32, 22, 12, 2); fs("#9AA6B6");
      const coil = []; for (let i = 0; i <= 12; i++) coil.push(74 + i * 1.5, 38 + (i % 2 ? -2.6 : 2.6));
      line(coil, LW * 1.5, heatK > 0.05 ? mix("#7A8699", "#FF6A1F", heatK) : "#7A8699");
      if (heatK > 0.05) { line(coil, LW * 4, "rgba(255,120,40," + (0.35 * heatK).toFixed(2) + ")"); }
      // drum and belt
      circ(d.x, d.y, d.r + 2); fs("#2A3148", 0);
      ctx.lineWidth = LW * 2.2; ctx.strokeStyle = "#2A3148"; ctx.stroke();
      drawSideDrum(m, d, false, t, d.r, 1.25);
      line([d.x + 4, d.y + d.r + 2, 70, 117], LW * 1.4, "#2A3148"); line([d.x + 12, d.y + d.r, 74, 115], LW * 1.4, "#2A3148");
      rr(66, 112, 13, 9, 2.5); fs("#7A8699"); circ(72, 116.5, 2); fs("#C9D3E0", 0.7);
      // blower fan and vent
      flowLine([18, 116, 4, 116, -3, 116], "rgba(255,255,255,0.9)", t, !!m.run);
      circ(18, 116, 5); fs("#9AA6B6");
      ctx.save(); ctx.translate(18, 116); ctx.rotate(m.run && !m.run.paused ? t * 9 : 0);
      for (let i = 0; i < 6; i++) { ctx.rotate(TAU / 6); line([0, 0, 4, 1], LW * 0.9, "#E3E9F1"); }
      ctx.restore();
      // hot air into the drum, out through the lint screen
      if (m.run && !m.run.paused) {
        ctx.save(); ctx.setLineDash([2.5, 2.5]); ctx.lineDashOffset = -t * 10;
        line([82, 44, 76, 54], LW * 1.6, heatK > 0.2 ? "#FF8A1F" : "#9FD8FF");
        line([40, 112, 26, 115], LW * 1.6, "#9FD8FF");
        ctx.restore();
        // steam out the vent while the clothes are wet
        const wet = inDrum(m).reduce((a, it) => a + it.wet, 0) / Math.max(1, inDrum(m).length);
        for (let i = 0; i < 4; i++) { const k = (t * 0.6 + i / 4) % 1; circ(-3 - k * 10, 114 - k * 6, 1 + k * 3); ctx.fillStyle = "rgba(255,255,255," + (0.8 * (1 - k) * Math.max(wet, 0.15)).toFixed(2) + ")"; ctx.fill(); }
      }
      if (!K.top) { const lp = lintPos(m); drawLint(m, t, lp.x, lp.y, lp.w, lp.h); }
    }
  }
  function drawTopMachine(m, t) {
    const K = KINDS[m.kind], washer = K.washer, ins = view === "inside", P = panelOf(m.kind);
    if (!ins) {
      // Seen from the front and a little above: the front face, the top (shorter, it goes away from him), the panel
      // standing on its back edge, and through the glass lid the tub (round, so an oval from here).
      quad(0, 76, 100, 76, 96, 22, 4, 22); fs(mix(K.body, "#FFFFFF", 0.4), 1.5);
      rr(0, 74, 100, 56, 4); fs(K.body, 1.5);
      rr(4, 122, 92, 5, 2); fs(mix(K.body, "#1D2340", 0.12), 0.7);
      line([10, 84, 90, 84], LW * 0.6, "rgba(29,35,64,0.18)");
      if (m.door > 0.02) {
        // the lid open, leaning back behind the panel (the buttons stay in front)
        const k = m.door, y1 = lerp(25, -14, k), y0 = 25;
        quad(7, y0, 93, y0, lerp(93, 91, k), y1, lerp(7, 9, k), y1); ctx.fillStyle = "rgba(170,210,240," + (0.12 + 0.1 * (1 - k)).toFixed(2) + ")"; ctx.fill();
        ctx.lineWidth = LW * 2.4; ctx.strokeStyle = "rgba(160,172,190,0.9)"; ctx.stroke();
        ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke();
        line([20, y0 - 3, 26, y1 + 4], 1.4, "rgba(255,255,255,0.6)");
      }
      drawPanel(m, t);
      if (washer) drawTopTub(m, t); else drawTopHatch(m, t);
      if (!washer) { const lp = lintPos(m); drawLint(m, t, lp.x, lp.y, lp.w, lp.h); }
      if (m.door < 0.5) {
        // the glass lid lying shut on the top
        ctx.globalAlpha = 1 - m.door * 2;
        quad(3, 73, 97, 73, 93, 25, 7, 25); ctx.fillStyle = "rgba(170,210,240,0.22)"; ctx.fill();
        ctx.lineWidth = LW * 3; ctx.strokeStyle = mix(K.body, "#1D2340", 0.12); ctx.stroke();
        ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke();
        line([16, 62, 30, 32], 2, "rgba(255,255,255,0.7)"); line([24, 64, 36, 38], 1.2, "rgba(255,255,255,0.5)");
        rr(42, 70, 16, 3, 1.5); fs("#C2CCD8", 0.7);
        ctx.globalAlpha = 1;
      }
      if (glowOn("door")) { if (m.door < 0.5) glowBox(4, 24, 92, 50, t); else glowBox(8, -14, 84, 13, t); }
      return;
    }
    // Inside: the machine seen from the front with its front panel off
    rr(0, P.band, 100, 130 - P.band, 4); fs(K.body, 1.5);
    rr(3, P.band + 6, 94, 130 - P.band - 9, 3); fs("#E8EEF5", 0.8);
    drawPanel(m, t);
    // the lid on top: closed it lies flat, open it is gone up behind
    if (m.door < 0.5) { rr(6, P.band - 1, 88, 4, 1.5); fs("rgba(170,210,240,0.8)", 0.8); }
    if (glowOn("door")) glowBox(6, P.band - 1, 88, 5, t);
    if (!washer) {
      drawFrontInside(m, t);
      const lp = lintPos(m); drawLint(m, t, lp.x, lp.y, lp.w, lp.h);
      return;
    }
    const d = drumOf(m.kind, "inside"), ph = phase(m), Rw = 30, cx = 50, bot = d.bot, topY = d.top;
    // outer tub, basket with holes (the holes slide by as the basket spins), water, clothes, agitator
    rr(cx - Rw - 6, topY - 4, (Rw + 6) * 2, bot - topY + 10, 6); fs("#B9C3D0", 1.2);
    ctx.save();
    rr(cx - Rw, topY, Rw * 2, bot - topY, 5); ctx.clip();
    ctx.fillStyle = "#D2D9E2"; ctx.fillRect(cx - Rw, topY, Rw * 2, bot - topY);
    ctx.fillStyle = "#9AA6B6";
    const shift = ((m.basA % TAU) + TAU) % TAU / TAU;
    for (let row = 0; row < 7; row++) for (let i = 0; i < 12; i++) {
      const u = ((i + shift * 12 + (row % 2) * 0.5) % 12) / 12, x = cx + Math.sin((u - 0.5) * Math.PI) * Rw * 0.97;
      circ(x, topY + 6 + row * 11, 0.7); ctx.fill();
    }
    const wl = bot - m.water * (bot - topY) * 0.88;
    if (m.water > 0.01) {
      ctx.beginPath(); ctx.moveTo(cx - Rw, bot);
      for (let i = 0; i <= 16; i++) ctx.lineTo(cx - Rw + i * Rw / 8, wl + Math.sin(i + t * 3 + m.agA) * 0.8);
      ctx.lineTo(cx + Rw, bot); ctx.closePath(); ctx.fillStyle = WATER; ctx.fill();
    }
    const list = inDrum(m).map((it) => ({ it, x: cx + Math.cos(it.al) * it.rho * Rw * 0.95, y: bot - 4 - it.h * (bot - topY - 10), dz: Math.sin(it.al) }));
    list.sort((a, b) => a.dz - b.dz);
    const drawAgSide = () => {
      if (K.ag === "column") {
        ctx.beginPath(); ctx.moveTo(cx - 6, bot); ctx.lineTo(cx - 3.5, topY + 10); ctx.lineTo(cx + 3.5, topY + 10); ctx.lineTo(cx + 6, bot); ctx.closePath(); fs("#FFFFFF");
        rr(cx - 4.5, topY + 6, 9, 5, 2); fs("#E3E9F1");
        // the spiral fins turn with it
        for (let i = 0; i < 5; i++) {
          const y = topY + 18 + i * 12, ph2 = m.agA * 2 + i * 0.6, w = 6 + i * 0.6;
          const s = Math.sin(ph2);
          ctx.beginPath(); ctx.moveTo(cx - w * Math.abs(Math.cos(ph2)) - 3, y + s * 2); ctx.lineTo(cx + w * Math.abs(Math.cos(ph2)) + 3, y - s * 2);
          ctx.lineWidth = LW * 1.8; ctx.strokeStyle = INK; ctx.lineCap = "round"; ctx.stroke();
          ctx.lineWidth = LW * 0.9; ctx.strokeStyle = "#FFFFFF"; ctx.stroke();
        }
      } else {
        ctx.beginPath(); ctx.moveTo(cx - 24, bot); ctx.quadraticCurveTo(cx, bot - 12, cx + 24, bot); ctx.closePath(); fs("#EEF2F7");
        for (let i = 0; i < 6; i++) {
          const a = m.agA + i * TAU / 6, x = cx + Math.cos(a) * 18;
          if (Math.sin(a) < 0) continue;
          line([x, bot - 1, cx + Math.cos(a) * 6, bot - 7], LW * 1.2, "#8A94A6");
        }
        circ(cx, bot - 8, 2.2); fs("#C9D3E0", 0.8);
      }
    };
    list.forEach((q) => { if (q.dz < 0) drawGarment(q.it, q.x, q.y, q.it.s * Rw * (0.85 + 0.15 * q.dz), q.it.rot); });
    drawAgSide();
    list.forEach((q) => { if (q.dz >= 0) drawGarment(q.it, q.x, q.y, q.it.s * Rw * (0.85 + 0.15 * q.dz), q.it.rot); });
    if (m.water > 0.01) { ctx.fillStyle = "rgba(70,150,235,0.18)"; ctx.fillRect(cx - Rw, wl, Rw * 2, bot - wl); }
    if (m.suds > 0.02) {
      ctx.fillStyle = "rgba(255,255,255,0.92)"; ctx.strokeStyle = "rgba(29,35,64,0.25)"; ctx.lineWidth = LW * 0.5;
      sudsBlobs(m, Math.round(6 + m.suds * 20), (a, b, s, w) => { circ(cx - Rw + a * Rw * 2, (m.water > 0.05 ? wl : bot - 3) - b * 6 * m.suds + w * 0.4, 1.6 * s * (0.6 + m.suds)); ctx.fill(); ctx.stroke(); });
    }
    if (m.soap > 0.02 && !m.run) { ctx.beginPath(); ctx.ellipse(cx + 12, bot - 6, 6 * m.soap + 2, 2, 0, 0, TAU); ctx.fillStyle = "rgba(62,142,232,0.85)"; ctx.fill(); }
    // water pouring in from the inlet at the back of the rim
    const filling = ph === "fill" || ph === "fill2";
    if (filling) { ctx.fillStyle = "rgba(95,180,255,0.85)"; ctx.fillRect(cx + 18, topY, 3, wl - topY); }
    ctx.restore();
    rr(cx - Rw, topY, Rw * 2, bot - topY, 5); ctx.lineWidth = LW; ctx.strokeStyle = INK; ctx.stroke();
    // valves and inlet pipe, motor and gearbox, drain pump and hose
    const col = ["#5FB4FF", "#A88CF0", "#FF7A6B"][m.temp];
    flowLine([88, 26, 88, 31, 70, 31, 70, topY], col, t, filling);
    circ(85, 26, 2.4); fs("#3E8EE8", 0.8); circ(91, 26, 2.4); fs("#E23B4E", 0.8);
    rr(43, 120, 14, 8, 2); fs("#7A8699");
    line([50, bot + 4, 50, 120], LW * 2, "#5B6475");
    const draining = ph === "drain" || ph === "drain2" || ph === "spin";
    flowLine([22, 124, 6, 124, 6, 110, -2, 110], "#5FB4FF", t, draining && (m.water > 0.01 || (ph === "spin" && m.run.t < 6)));
    circ(22, 124, 4); fs("#7A8699");
    ctx.save(); ctx.translate(22, 124); ctx.rotate(draining ? t * 12 : 0);
    for (let i = 0; i < 4; i++) { ctx.rotate(TAU / 4); line([0, 0, 2.8, 0], LW, "#E3E9F1"); }
    ctx.restore();
  }
  function drawBasket(m, t) {
    const b = L.basket, list = inBasket(m);
    const hop = fx && fx.k === "hop" ? now() - fx.t0 : -1;
    // the back of the basket, the clothes, the front with its weave
    rr(b.x + 2, b.y - 3, b.w - 4, 6, 3); fs("#E9C98F", 0.8);
    list.forEach((it, i) => {
      const col = i % 4, row = Math.floor(i / 4);
      let y = b.y + 2 - row * 5 + (hash(i + 4) - 0.5) * 2;
      if (hop >= 0) y -= Math.max(0, Math.sin(clamp((hop - i * 0.12) / 0.9, 0, 1) * Math.PI)) * 22;
      drawGarment(it, b.x + 7 + col * (b.w - 14) / 3, y, 6.5, (hash(i + 9) - 0.5) * 1.4);
    });
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x + b.w, b.y); ctx.lineTo(b.x + b.w - 3, b.y + b.h); ctx.lineTo(b.x + 3, b.y + b.h); ctx.closePath(); fs("#F2C66D", 1.2);
    for (let i = 1; i < 4; i++) line([b.x + 2 + i * 0.7, b.y + i * b.h / 4, b.x + b.w - 2 - i * 0.7, b.y + i * b.h / 4], LW * 0.7, "rgba(29,35,64,0.35)");
    rr(b.x + b.w / 2 - 6, b.y + 3, 12, 4, 2); fs("#D9A44A", 0.8);
    if (glowOn("basket")) glowBox(b.x, b.y - 6, b.w, b.h + 6, t);
    // flying clothes
    m.items.forEach((it) => {
      const f = it.fly;
      if (!f) return;
      const k = clamp((now() - f.t0) / f.dur, 0, 1);
      if (k <= 0) return;
      const e = ease(k), x = lerp(f.x0, f.x1, e), y = lerp(f.y0, f.y1, e) - Math.sin(k * Math.PI) * 26;
      drawGarment(it, x, y, 7, k * 5 + it.i);
    });
  }
  function drawBottle(m, t) {
    const x = BT.x, y = BT.y, tilt = BT.tilt * 1.9 * (KINDS[m.kind].top ? -1 : -1);
    ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
    // a plain blue jug of laundry soap with a handle (no brand)
    ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(7, 0); ctx.lineTo(7, -18); ctx.quadraticCurveTo(7, -22, 3, -22); ctx.lineTo(-1, -22); ctx.lineTo(-1, -25); ctx.lineTo(-5, -25); ctx.lineTo(-5, -21); ctx.quadraticCurveTo(-7, -20, -7, -17); ctx.closePath(); fs("#3E8EE8", 1.2);
    rr(-6, -25.5, 6, 3.5, 1); fs("#FFFFFF", 0.9);
    ctx.beginPath(); ctx.moveTo(3, -20); ctx.quadraticCurveTo(10, -18, 6, -10); ctx.lineWidth = LW * 3; ctx.strokeStyle = INK; ctx.stroke(); ctx.lineWidth = LW * 1.5; ctx.strokeStyle = "#3E8EE8"; ctx.stroke();
    rr(-5, -14, 10, 8, 2); fs("#FFFFFF", 0.8);
    ctx.beginPath(); ctx.arc(0, -10, 2.2, 0, TAU); ctx.fillStyle = "#7FC4F5"; ctx.fill();
    ctx.restore();
    if (BT.pour) {
      // the stream from the spout
      const a = tilt, sx0 = x + Math.cos(a) * -3 - Math.sin(a) * -25, sy0 = y + Math.sin(a) * -3 + Math.cos(a) * -25;
      const tgt = KINDS[m.kind].top ? { x: sx0, y: sy0 + 18 } : { x: sx0, y: panelOf(m.kind).drawer.y - 2 };
      line([sx0, sy0, tgt.x + Math.sin(t * 10) * 0.4, tgt.y], 2.2, "#3E8EE8");
    }
    if (glowOn("bottle") && !BT.drag && !BT.auto) glowBox(x - 8, y - 27, 16, 28, t);
  }
  function drawBin(m, t) {
    const x = L.side.x, y = L.side.y;
    ctx.beginPath(); ctx.moveTo(x - 8, y - 16); ctx.lineTo(x + 8, y - 16); ctx.lineTo(x + 6.5, y); ctx.lineTo(x - 6.5, y); ctx.closePath(); fs("#7FC4A5", 1.2);
    for (let i = 0; i < BIN.fluff; i++) { circ(x - 4 + (i % 3) * 4, y - 16 - Math.floor(i / 3) * 2.5, 2.4); fs("#B7BDC9", 0.6); }
    rr(x - 9, y - 17.5, 18, 3, 1.5); fs("#5FB08A", 0.8);
  }

  // =====================================================================================================
  // Drawing the scene
  // =====================================================================================================
  function draw(t) {
    const m = M(), K = KINDS[m.kind];
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // the floor
    ctx.fillStyle = "#DCE8F4"; ctx.fillRect(0, sy(130), W, H - sy(130));
    ctx.fillStyle = "rgba(29,35,64,0.08)"; ctx.fillRect(0, sy(130), W, 2);
    ctx.setTransform(DPR * sc, 0, 0, DPR * sc, DPR * ox, DPR * oy);
    // the shadow, then the machine (it shakes a little in a fast spin)
    ctx.beginPath(); ctx.ellipse(50, 130, 54, 4, 0, 0, TAU); ctx.fillStyle = "rgba(29,35,64,0.12)"; ctx.fill();
    const shake = m.spinning && !reduce ? Math.sin(t * 31) * 0.5 * clamp(Math.abs(m.om) / SPIN_W, 0, 1) : 0;
    ctx.save(); ctx.translate(shake, 0);
    if (K.top) drawTopMachine(m, t); else drawFrontMachine(m, t);
    ctx.restore();
    drawBasket(m, t);
    if (K.washer) drawBottle(m, t); else drawBin(m, t);
    drawFx(t);
  }
  function drawFx(t) {
    if (!fx) return;
    const a = t - fx.t0;
    if (fxDone(a)) { fx = null; return; }
    if (fx.k === "bubbles") {
      fx.items.forEach((b) => {
        const k = a - b.d;
        if (k < 0) return;
        const y = b.y - k * 14, x = b.x + Math.sin(k * 2 + b.w) * 4 + b.w * k * 0.6;
        const fade = clamp((5.5 - k) / 1, 0, 1);
        ctx.globalAlpha = fade;
        circ(x, y, b.r); ctx.fillStyle = "rgba(220,240,255,0.35)"; ctx.fill(); ctx.lineWidth = LW * 0.8; ctx.strokeStyle = "rgba(29,35,64,0.6)"; ctx.stroke();
        ctx.beginPath(); ctx.arc(x - b.r * 0.35, y - b.r * 0.35, b.r * 0.3, 0, TAU); ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.fill();
        ctx.globalAlpha = 1;
      });
    } else if (fx.k === "sock") {
      const k = clamp(a / 4, 0, 1), b = basketPt();
      const ang = k * TAU, r = 48;
      const x = 50 + Math.sin(ang) * r * (1 - Math.pow(k, 6)) + (b.x - 50) * Math.pow(k, 6), y = 70 - Math.cos(ang) * r * 0.9 * (1 - Math.pow(k, 6)) + (b.y - 70) * Math.pow(k, 6) - 20 * (1 - k);
      drawGarment({ k: "sock", c: "#FFD21F", wet: 0, dirt: 0, i: 99, loc: "fx" }, x, y, 8, ang * 2);
    }
  }

  // =====================================================================================================
  // Loop and start
  // =====================================================================================================
  let last = now();
  function loop() {
    const t = now(), dt = Math.min(0.05, t - last);
    last = t;
    if (!locked()) ORDER.forEach((k) => stepMachine(MS[k], dt, t));
    const m = M();
    landFlights(m);
    stepBottle(m, dt);
    stepLint(m);
    updCoach();
    updGo();
    if (saveT && t > saveT) { saveT = 0; save(); }
    draw(t);
    requestAnimationFrame(loop);
  }
  function anyRunning() { return ORDER.some((k) => MS[k].run && !MS[k].run.paused); }
  function onEnding(done) {
    // time is up: every machine pauses where it is (it picks up again next time)
    ORDER.forEach((k) => { if (MS[k].run) MS[k].run.paused = true; });
    save();
    setTimeout(done, 600);
  }
  function restArt() {
    return '<svg class="rest-art" viewBox="0 0 160 160" aria-hidden="true">' +
      '<rect x="40" y="20" width="80" height="112" rx="8" fill="#F6F8FB" stroke="#1D2340" stroke-width="3"/>' +
      '<line x1="40" y1="44" x2="120" y2="44" stroke="#1D2340" stroke-width="3"/>' +
      '<circle cx="100" cy="32" r="6" fill="#C9D3E0" stroke="#1D2340" stroke-width="2.5"/>' +
      '<circle cx="80" cy="88" r="28" fill="#DDE3EA" stroke="#1D2340" stroke-width="3"/>' +
      '<circle cx="80" cy="88" r="20" fill="#2B3A67" stroke="#1D2340" stroke-width="2.5"/>' +
      '<text x="122" y="30" font-family="sans-serif" font-weight="800" font-size="14" fill="#1D2340">z</text><text x="132" y="18" font-family="sans-serif" font-weight="800" font-size="10" fill="#1D2340">z</text>' +
      "</svg>";
  }

  resize();
  resetBottle();
  setTitle();
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => { if (document.hidden) save(); else last = now(); });
  window.addEventListener("pagehide", save);
  Toybox.init({
    app: "laundry",
    badge: $("tbadge"),
    timerIntro: "When time is up, the machines pause where they are and the controls lock.",
    goodbyeOption: "End with a “Goodnight, laundry” button to press",
    farewellText: "Time to finish the laundry",
    goodbyeLabel: "Goodnight, laundry",
    farewellDone: "Night night, washer and dryer!",
    restLine: "The washer and dryer are resting.",
    restLine2: "The laundry will be right here next time.",
    restArt,
    onEnding,
    onWake: () => { last = now(); }
  });
  Toybox.offFirst({ running: anyRunning, off: (done) => { ORDER.forEach((k) => { if (MS[k].run) MS[k].run.paused = true; }); save(); setTimeout(done, 100); } });
  requestAnimationFrame(loop);

  // =====================================================================================================
  // Test hooks
  // =====================================================================================================
  // Only with ?debug in the address.
  if (/[?&]debug\b/.test(location.search)) {
    window.__toybox = {
      state: () => {
        const m = M();
        return { cur, view, open: m.open, soap: +m.soap.toFixed(2), lint: +m.lint.toFixed(2), cyc: cycles(m)[m.cyc].name, done: m.done,
          phase: phase(m), paused: m.run ? m.run.paused : null, left: Math.round(remaining(m)), water: +m.water.toFixed(2), suds: +m.suds.toFixed(2),
          drum: inDrum(m).length, basket: inBasket(m).length, coach: coach.text(), want: (want() || {}).part || null, go: !goBtn.hidden };
      },
      pt: (id) => partPt(id),
      // every part, and what a finger on its middle would hit
      hits: () => partList().map((q) => { const v = vp(q.x, q.y); return [q.id, hit(v.x, v.y)]; }),
      tap: (id) => {
        const m = M();
        const fn = { start: tapStart, door: tapDoor, basket: tapBasket, bottle: tapBottle, drawer: tapDrawer, lint: tapLint, temp: tapTemp, dial: (q) => turnDial(q, 1) }[id];
        if (fn) fn(m); else if (id === "go") moveToDryer();
      },
      machine: (id) => setMachine(id),
      view: (v) => { view = v; viewTiles.set(v); },
      // jump the running cycle forward (seconds), to look at later phases
      skip: (s) => { const m = M(); for (let i = 0; i < s * 20 && m.run; i++) stepMachine(m, 0.05, now()); },
      // one step of a whole wash: the next thing he would do, or a few seconds of watching
      next: () => {
        const m = M();
        if (m.run) { window.__toybox.skip(6); return; }
        const w = want();
        if (w && w.part) window.__toybox.tap(w.part);
      },
      ghost: () => ghost.show()
    };
  }
})();
