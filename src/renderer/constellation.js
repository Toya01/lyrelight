// Constellation style (modelled on the reference reel): stars appear one by one at scattered
// points across the whole screen, joined by long thin lines. The word being sung is huge and
// sits beside its star, then shrinks to a tiny label as the next word arrives. A cluster keeps
// growing across lyric lines until it holds a phrase, then the whole thing fades away together.
const Constellation = (() => {
  const canvas = document.getElementById('sky');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let dust = [];
  let cluster = null;
  const fading = [];
  let baseSize = 44, appMode = false, lastT = 0;
  // ---- impact shake: a whole-scene damped spring, kicked when a line reaches a new star ----
  const SHAKE_DURATION_MS = 230;        // time to settle back to rest
  const SHAKE_MAX_OFFSET_PX = 4;        // peak travel at intensity 1 on a ~700px display
  const SHAKE_MAX_SCALE = 1.025;        // peak scale at intensity 1
  const SHAKE_MAX_ROTATION_DEG = 0.14;  // peak rotation at intensity 1
  const SHAKE_INTENSITY_DEFAULT = 0.35; // 0..1, overridden by the Aesthetics slider
  const SHAKE_PERIOD_MS = 150;          // oscillation period: shorter = snappier
  const reduceMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let shakeOn = true, shakeIntensity = SHAKE_INTENSITY_DEFAULT, lastKick = -1e9;
  const sp = { x: 0, y: 0, s: 0, r: 0, vx: 0, vy: 0, vs: 0, vr: 0 };   // displacement + velocity per channel
  const OMEGA = (2 * Math.PI) / SHAKE_PERIOD_MS * 1000;                // rad/s
  const SHAKE_ZETA = 3.5 / (OMEGA * SHAKE_DURATION_MS / 1000);          // damping chosen so the motion is ~3% of peak after SHAKE_DURATION_MS
  const IMPULSE = 66;   // velocity per unit of desired peak, for ZETA .35 / 150ms (peak lands ~30ms in)
  function kick(strength, now) {
    if (!shakeOn || reduceMotion.matches || shakeIntensity <= 0) return;
    const merge = now - lastKick < 120 ? .4 : 1;                       // fast words merge instead of stacking
    lastKick = now;
    const k = clamp(strength, .3, 1.5) * shakeIntensity * merge;
    const px = SHAKE_MAX_OFFSET_PX * clamp(Math.min(W, H) / 700, .6, 1.6) * k;
    const a = Math.random() * 6.283, sign = Math.random() < .5 ? -1 : 1;
    sp.vx = clamp(sp.vx + Math.cos(a) * px * IMPULSE, -px * IMPULSE * 1.5, px * IMPULSE * 1.5);
    sp.vy = clamp(sp.vy + Math.sin(a) * px * IMPULSE, -px * IMPULSE * 1.5, px * IMPULSE * 1.5);
    sp.vs += (SHAKE_MAX_SCALE - 1) * k * IMPULSE;
    sp.vr += sign * (SHAKE_MAX_ROTATION_DEG * Math.PI / 180) * k * IMPULSE;
  }
  function stepShake(dtMs) {
    if (!shakeOn || reduceMotion.matches) { zeroShake(); return; }
    let t = Math.min(dtMs, 64) / 1000;
    const c = 2 * SHAKE_ZETA * OMEGA, kk = OMEGA * OMEGA, h = .004;
    while (t > 0) {
      const d = Math.min(h, t); t -= d;
      for (const [p, v] of [['x', 'vx'], ['y', 'vy'], ['s', 'vs'], ['r', 'vr']]) { sp[v] += (-kk * sp[p] - c * sp[v]) * d; sp[p] += sp[v] * d; }
    }
    // snap to exactly rest once it has settled
    if (Math.abs(sp.x) + Math.abs(sp.y) < .02 && Math.abs(sp.s) < 1e-5 && Math.abs(sp.r) < 1e-6 && Math.abs(sp.vx) + Math.abs(sp.vy) < .5) zeroShake();
  }
  function zeroShake() { sp.x = sp.y = sp.s = sp.r = sp.vx = sp.vy = sp.vs = sp.vr = 0; }
  const shaking = () => sp.x !== 0 || sp.y !== 0 || sp.s !== 0 || sp.r !== 0;

  const MIN_NODES = 5, MAX_NODES = 7;  // long lines are split into chunks of at most MAX_NODES;    // a new line starts a fresh constellation once this many stars exist

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = (t) => t * t * (3 - 2 * t);
  const smooth = (cur, target, dt, tau) => cur + (target - cur) * (1 - Math.exp(-dt / tau));
  const labelFont = (px, wt = 600) => `${wt} ${px}px ${window.LF}`;
  function rng(seed) { let s = (Math.abs(seed | 0) * 9301 + 49297) % 233280; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); }

  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(90, (W * H) / 16000));
    dust = Array.from({ length: n }, () => ({
      x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.1 + .3,
      ph: Math.random() * 6.283, sp: .4 + Math.random() * .9,
      vx: (Math.random() - .5) * .05, vy: (Math.random() - .5) * .05,
    }));
  }
  window.addEventListener('resize', resize);

  const sizes = () => { const small = Math.max(8, baseSize * (appMode ? .34 : .28)); return { small, big: small * 3.1 }; };

  const newCluster = () => ({ nodes: [], idx: -1, k: -1, a: 0, lastStart: 0, lastEnd: 0, seed: Math.floor(Math.random() * 1e6) });

  const ccw = (ax, ay, bx, by, cx, cy) => (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
  const cross = (a, b, c, d) => ccw(a.x, a.y, c.x, c.y, d.x, d.y) !== ccw(b.x, b.y, c.x, c.y, d.x, d.y) && ccw(a.x, a.y, b.x, b.y, c.x, c.y) !== ccw(a.x, a.y, b.x, b.y, d.x, d.y);

  // scatter with manners: a moderate hop from the previous star, away from other stars,
  // and never crossing an existing line, so the shape stays clean and readable
  function place(cl, key) {
    const rand = rng(cl.seed + key * 7919 + cl.nodes.length * 131);
    const prev = cl.nodes[cl.nodes.length - 1], minDim = Math.min(W, H);
    let best = null, bestScore = -Infinity;
    for (let t = 0; t < 60; t++) {
      const nx = .1 + rand() * .8, ny = .2 + rand() * (appMode ? .5 : .6);
      const P = { x: nx * W, y: ny * H };
      let d = Infinity;
      for (const n of cl.nodes) d = Math.min(d, Math.hypot(P.x - n.nx * W, P.y - n.ny * H));
      let score = cl.nodes.length ? Math.min(d, minDim * .3) : 1;
      if (prev) {
        const A = { x: prev.nx * W, y: prev.ny * H }, dp = Math.hypot(P.x - A.x, P.y - A.y);
        if (dp < minDim * .16) score -= 400;
        score -= Math.abs(dp - minDim * .3) * .6;                 // prefer a medium hop
        for (let i = 1; i < cl.nodes.length - 1; i++) {           // skip the segment touching prev
          const c = cl.nodes[i - 1], e = cl.nodes[i];
          if (cross(A, P, { x: c.nx * W, y: c.ny * H }, { x: e.nx * W, y: e.ny * H })) { score -= 1000; break; }
        }
      }
      if (score > bestScore) { bestScore = score; best = { nx, ny }; }
    }
    return { ...best, rand };
  }

  function addNode(cl, w, key) {
    const { small } = sizes();
    const p = place(cl, key), r = p.rand;
    cl.nodes.push({ w, nx: p.nx, ny: p.ny, lit: 0, hot: 0, segT: 0, r: small * .55, flare: 0, sx: 1, rot: 0 });
    cl.lastStart = w.start; cl.lastEnd = w.end;
  }

  function sparkle(r, k) {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(k, -k, r, 0); ctx.quadraticCurveTo(k, k, 0, r);
    ctx.quadraticCurveTo(-k, k, -r, 0); ctx.quadraticCurveTo(-k, -k, 0, -r);
    ctx.closePath();
  }

  function drawCluster(C, alpha, dt, now, live) {
    if (alpha <= .003 || !C.nodes.length) return;
    const { small, big } = sizes(), nodes = C.nodes, last = nodes.length - 1;
    for (let i = 0; i < nodes.length; i++) {
      const s = nodes[i];
      s.x = s.nx * W; s.y = s.ny * H;
      s.lit = smooth(s.lit, 1, dt, 180);
      const hotTarget = live && i === last ? 1 : 0;
      s.hot = smooth(s.hot, hotTarget, dt, hotTarget ? 150 : 520);
      s.segT = Math.min(1, s.segT + dt / 340);
      s.flare *= Math.exp(-dt / 190);
      if (!s.arrived && i === 0) s.arrived = true;                       // the first star has no incoming line: no impact
      else if (!s.arrived && s.segT >= 1) {                              // the line has touched this star: impact
        s.arrived = true; s.flare = 1;
        if (live) { const d = s.w.end - s.w.start; kick(d > 650 ? 1.3 : d < 180 ? .6 : 1, now); }
      }
    }

    ctx.save();
    ctx.globalAlpha = alpha; ctx.lineCap = 'round';

    // long thin lines, travelling from the previous star to the new one
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i], t = ease(b.segT);
      const ex = a.x + (b.x - a.x) * t, ey = a.y + (b.y - a.y) * t;
      const fl = b.flare;
      ctx.strokeStyle = `rgba(${205 + 50 * fl},${205 + 50 * fl},${235 + 20 * fl},${.5 + .45 * fl})`; ctx.lineWidth = 1.1 + 1.3 * fl;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(ex, ey); ctx.stroke();
      if (t < .995 && t > .01) {
        ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.beginPath(); ctx.arc(ex, ey, 1.8, 0, 6.283); ctx.fill();
      }
    }

    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < nodes.length; i++) {
      const s = nodes[i], l = ease(s.lit), h = ease(s.hot);
      if (l < .01) continue;
      ctx.globalAlpha = alpha * Math.min(1, l * 1.6);
      const tw = 1 + .06 * Math.sin(now / 700 + i * 1.7);
      const r = s.r * (.25 + .75 * l) * tw;                 // every star is the same size and shape

      if (h > .01) {
        ctx.strokeStyle = `rgba(255,255,255,${.7 * h})`; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(s.x, s.y, r * (1.55 + .08 * Math.sin(now / 420)), 0, 6.283); ctx.stroke();
        ctx.fillStyle = `rgba(255,255,255,${.12 * h})`; ctx.fill();
      }

      const c = Math.round(150 + 105 * Math.max(l * .8, h));
      ctx.fillStyle = `rgba(${c},${c},${Math.min(255, c + 12)},${.4 + .6 * Math.max(l * .7, h)})`;
      ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot); ctx.scale(s.sx, 1); sparkle(r, r * .16); ctx.restore(); ctx.fill();

      // label: tiny under the star; when current it is huge and sits beside it
      const fs = small + (big - small) * h;
      ctx.font = labelFont(fs, h > .5 ? 800 : 600);
      const tww = ctx.measureText(s.w.text).width, side = s.x < W / 2 ? 1 : -1;
      const dx = side * (tww / 2 + r * 2.2 + 10) * h;
      const dy = (r * 1.2 + 6 + fs * .5) * (1 - h) + (-fs * .04) * h;
      const lx = clamp(s.x + dx, tww / 2 + 10, W - tww / 2 - 10), ly = s.y + dy;
      const k = 210 + 40 * h;
      ctx.fillStyle = `rgba(${k},${k - 4},${k - 10},${.26 + .24 * l + .5 * h})`;
      ctx.fillText(s.w.text, lx, ly);
      if (window.TR_ON && s.w.tr) {                                  // translation, under the word, fading in with it
        const tf = Math.max(9, fs * .52);
        ctx.font = labelFont(tf, 500);
        ctx.fillStyle = `rgba(${k},${k - 4},${k - 10},${(.2 + .22 * l + .4 * h) * .9})`;
        ctx.fillText(`(${s.w.tr})`, lx, ly + fs * .5 + tf * .72);
      }
    }
    ctx.restore();
  }

  function drawDust(dt, now) {
    for (const q of dust) {
      q.x += q.vx * dt * .06; q.y += q.vy * dt * .06;
      if (q.x < 0) q.x = W; else if (q.x > W) q.x = 0;
      if (q.y < 0) q.y = H; else if (q.y > H) q.y = 0;
      ctx.fillStyle = `rgba(210,210,255,${.12 + .16 * (.5 + .5 * Math.sin(now / 1000 * q.sp + q.ph))})`;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283); ctx.fill();
    }
  }

  const retire = () => { if (cluster && cluster.nodes.length) fading.push({ C: cluster, a: cluster.a }); cluster = null; };

  return {
    setLook(_accent, size, app) { baseSize = size; appMode = app; },
    setShake(o) { shakeOn = o.on !== false; shakeIntensity = clamp(o.intensity == null ? SHAKE_INTENSITY_DEFAULT : o.intensity, 0, 1); if (!shakeOn) zeroShake(); },
    resize,
    // line may be null (nothing to show); p is current playback ms
    draw(line, idx, p) {
      const now = performance.now();
      const dt = Math.min(64, lastT ? now - lastT : 16); lastT = now;
      ctx.clearRect(0, 0, W, H);
      drawDust(dt, now);

      if (!line) retire();
      else {
        if (!cluster) cluster = newCluster();
        const C = cluster;
        const boundary = C.idx !== idx;
        if (C.nodes.length && ((boundary && (idx < C.idx || C.nodes.length >= MIN_NODES || line.start - C.lastEnd > 5000)) || (!boundary && p < C.lastStart - 800))) {
          retire(); cluster = newCluster();
        }
        let cl = cluster;
        if (cl.idx !== idx) { cl.idx = idx; cl.k = -1; }
        let k = -1;
        for (let i = 0; i < line.words.length; i++) if (p >= line.words[i].start) k = i;
        while (cl.k < k) {
          if (cl.nodes.length >= MAX_NODES) { const kk = cl.k; retire(); cluster = cl = newCluster(); cl.idx = idx; cl.k = kk; }
          cl.k++; addNode(cl, line.words[cl.k], idx * 1000 + cl.k);
        }
      }

      stepShake(dt);
      ctx.save();
      if (shaking()) { const cx = W / 2, cy = H / 2; ctx.translate(cx + sp.x, cy + sp.y); ctx.rotate(sp.r); ctx.scale(1 + sp.s, 1 + sp.s); ctx.translate(-cx, -cy); }
      for (let i = fading.length - 1; i >= 0; i--) {
        const f = fading[i];
        f.a = smooth(f.a, 0, dt, 450) - dt * .0003;
        if (f.a <= .004) { fading.splice(i, 1); continue; }
        drawCluster(f.C, f.a, dt, now, false);
      }
      if (cluster) {
        const gone = line && p > line.end + 4000;
        cluster.a = smooth(cluster.a, !line || gone ? 0 : 1, dt, gone ? 500 : 260);
        drawCluster(cluster, cluster.a, dt, now, !gone);
      }
      ctx.restore();
    },
    clear() { ctx.clearRect(0, 0, W, H); fading.length = 0; cluster = null; zeroShake(); },
  };
})();

// Film grain overlay (static noise tile, drawn once per resize)
(() => {
  const g = document.getElementById('grain'); if (!g) return;
  const t = document.createElement('canvas'); t.width = t.height = 256;
  const tc = t.getContext('2d'), d = tc.createImageData(256, 256);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  tc.putImageData(d, 0, 0);
  const paint = () => { g.width = g.clientWidth; g.height = g.clientHeight; const x = g.getContext('2d'); x.fillStyle = x.createPattern(t, 'repeat'); x.fillRect(0, 0, g.width, g.height); };
  window.addEventListener('resize', paint); paint();
})();
