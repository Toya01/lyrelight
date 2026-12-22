// Branches style: a wavy stem travels across the screen as the line is sung and each
// word grows out of it on its own curved branch, ending in a glowing node and label.
const Branches = (() => {
  const canvas = document.getElementById('sky');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, dpr = 1, baseSize = 44, appMode = false, lastT = 0;
  let live = null, dust = [], accent = '#1ed760';
  const fading = [];

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = (t) => t * t * (3 - 2 * t);
  const smooth = (cur, target, dt, tau) => cur + (target - cur) * (1 - Math.exp(-dt / tau));
  const font = (px, wt = 600) => `${wt} ${px}px ${window.LF}`;
  function rng(seed) { let s = (seed * 9301 + 49297) % 233280; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); }

  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const nd = Math.round(Math.min(120, (W * H) / 12000));
    dust = Array.from({ length: nd }, () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 1.3 + .4, ph: Math.random() * 6.283, sp: .4 + Math.random() * .9, vx: (Math.random() - .5) * .05, vy: (Math.random() - .5) * .05 }));
    if (live) live = layout(live.line, live.idx);
  }
  window.addEventListener('resize', resize);

  // accent colour mixed towards white, so the stem keeps a soft tint of the chosen accent
  const tint = (a, k = .72) => {
    const n = parseInt((accent || '#1ed760').slice(1), 16), c = [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => Math.round(v + (255 - v) * k));
    return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  };
  function drawDust(dt, now) {
    for (const q of dust) {
      q.x += q.vx * dt * .06; q.y += q.vy * dt * .06;
      if (q.x < 0) q.x = W; else if (q.x > W) q.x = 0;
      if (q.y < 0) q.y = H; else if (q.y > H) q.y = 0;
      ctx.fillStyle = `rgba(170,240,200,${.2 + .22 * (.5 + .5 * Math.sin(now / 1000 * q.sp + q.ph))})`;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283); ctx.fill();
    }
  }

  function layout(line, idx) {
    let hs = idx * 131 + 11;
    for (const ch of line.words.map((w) => w.text).join(' ')) hs = (hs * 31 + ch.charCodeAt(0)) % 1000003;
    const rand = rng(hs);
    const n = line.words.length;
    const small = Math.max(10, baseSize * (appMode ? .46 : .36)), big = small * 1.7;
    const x0 = W * .09, x1 = W * .91, midY = H * (.46 + rand() * .08);
    const amp = H * (.05 + rand() * .06), f1 = 1.6 + rand() * 2.2, f2 = 4 + rand() * 3, ph = rand() * 6.283;
    const stemY = (x) => { const u = (x - x0) / (x1 - x0); return midY + Math.sin(u * f1 * 3.1416 + ph) * amp + Math.sin(u * f2 * 3.1416 + ph * 2) * amp * .18; };

    let dir = rand() > .5 ? 1 : -1;
    const words = line.words.map((w, i) => {
      const t = n > 1 ? i / (n - 1) : .5;
      const ax = x0 + (x1 - x0) * t, ay = stemY(ax);
      dir = rand() > .22 ? -dir : dir;
      const len = H * (.14 + rand() * .2), side = (rand() - .5) * 2;
      const ex = ax + side * W * .035, ey = ay + dir * len;
      const cx = ax + side * W * .06 + (rand() - .5) * W * .02, cy = ay + dir * len * (.35 + rand() * .3);
      return { w, ax, ay, ex, ey: clamp(ey, H * .1, H * .88), cx, cy, dir, g: 0, lit: 0, hot: 0 };
    });
    return { line, idx, words, stemY, x0, x1, small, big, hx: x0, a: 0 };
  }

  const qpt = (b, t) => {
    const u = 1 - t;
    return { x: u * u * b.ax + 2 * u * t * b.cx + t * t * b.ex, y: u * u * b.ay + 2 * u * t * b.cy + t * t * b.ey };
  };

  function sun(x, y, r, a) {
    ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.fillStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = Math.max(1, r * .14);
    ctx.beginPath(); ctx.arc(x, y, r * .5, 0, 6.283); ctx.fill();
    for (let i = 0; i < 8; i++) {
      const an = i * .7854;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(an) * r * .75, y + Math.sin(an) * r * .75); ctx.lineTo(x + Math.cos(an) * r * 1.05, y + Math.sin(an) * r * 1.05); ctx.stroke();
    }
  }

  function drawLayout(L, p, alpha, dt, now, frozen) {
    if (alpha <= .003) return;
    const { words, small, big } = L;
    let cur = -1;
    for (let i = 0; i < words.length; i++) if (p >= words[i].w.start) cur = i;

    if (!frozen) {
      for (let i = 0; i < words.length; i++) {
        const b = words[i];
        b.g = clamp((p - b.w.start) / 650);
        b.lit = smooth(b.lit, p >= b.w.start ? 1 : 0, dt, 200);
        b.hot = smooth(b.hot, i === cur ? 1 : 0, dt, 240);
      }
      let target = L.x0;
      if (cur >= 0) {
        const a = words[cur], nx = words[cur + 1];
        target = nx ? a.ax + (nx.ax - a.ax) * clamp((p - a.w.start) / Math.max(150, nx.w.start - a.w.start)) : a.ax;
      }
      L.hx = smooth(L.hx, target, dt, 110);
    }

    ctx.save();
    ctx.globalAlpha = alpha; ctx.lineCap = 'round'; ctx.lineJoin = 'round';

    // branches (behind the stem)
    for (const b of words) {
      const g = ease(b.g); if (g <= .002) continue;
      const h = ease(b.hot), l = ease(b.lit);
      ctx.strokeStyle = tint(.2 + .32 * h); ctx.lineWidth = 1 + .5 * h;
      ctx.beginPath(); ctx.moveTo(b.ax, b.ay);
      const steps = 26;
      for (let k = 1; k <= steps; k++) { const q = qpt(b, g * k / steps); ctx.lineTo(q.x, q.y); }
      ctx.stroke();
    }

    // stem up to the travelling head
    if (L.hx > L.x0 + .5) {
      ctx.strokeStyle = tint(.8); ctx.lineWidth = 2.2;
      ctx.shadowColor = tint(.6, .35); ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(L.x0, L.stemY(L.x0));
      for (let x = L.x0 + 4; x < L.hx; x += 4) ctx.lineTo(x, L.stemY(x));
      ctx.lineTo(L.hx, L.stemY(L.hx)); ctx.stroke(); ctx.shadowBlur = 0;
    }
    // head
    const hy = L.stemY(L.hx);
    if (words.some((b) => b.lit > .02)) {
      const g = ctx.createRadialGradient(L.hx, hy, 0, L.hx, hy, 22);
      g.addColorStop(0, tint(.55, .5)); g.addColorStop(1, tint(0, .5));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(L.hx, hy, 22, 0, 6.283); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(L.hx, hy, 8 + Math.sin(now / 380), 0, 6.283); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(L.hx, hy, 3.6, 0, 6.283); ctx.fill();
    }

    // nodes + labels
    ctx.textBaseline = 'middle';
    for (const b of words) {
      const g = ease(b.g); if (g <= .02) continue;
      const h = ease(b.hot), l = ease(b.lit);
      const q = qpt(b, g);
      const r = 2.6 + 2.4 * h;
      if (h > .01) {
        const hg = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, r + 26); hg.addColorStop(0, tint(.35 * h, .45)); hg.addColorStop(1, tint(0, .45));
        ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(q.x, q.y, r + 26, 0, 6.283); ctx.fill();
        ctx.strokeStyle = `rgba(255,255,255,${.6 * h})`; ctx.lineWidth = 1.3;
        ctx.beginPath(); ctx.arc(q.x, q.y, r + 6 + Math.sin(now / 420) * 1.2, 0, 6.283); ctx.stroke();
      }
      ctx.fillStyle = `rgba(255,255,255,${(.35 + .65 * Math.max(h, l * .5)) * g})`;
      ctx.beginPath(); ctx.arc(q.x, q.y, r, 0, 6.283); ctx.fill();

      const fs = small + (big - small) * h;
      ctx.font = font(fs, h > .5 ? 700 : 600);
      const tw = ctx.measureText(b.w.text).width, iw = h > .05 ? fs * 1.1 * h : 0;
      const total = tw + iw + (iw ? fs * .35 : 0);
      let lx = q.x - total / 2;
      lx = clamp(lx, 12, Math.max(12, W - total - 12));
      const ly = q.y + b.dir * (fs * .95 + r + 4);
      const a = (.62 + .1 * l + .28 * h) * g;
      if (iw > 1) sun(lx + iw / 2, ly, iw * .5, a);
      ctx.textAlign = 'left';
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      if (h > .05) { ctx.shadowColor = tint(.55, .35); ctx.shadowBlur = 14 * h; }
      ctx.fillText(b.w.text, lx + (iw ? iw + fs * .35 : 0), ly);
      if (window.TR_ON && b.w.tr) {
        const tf = Math.max(11, fs * .58);
        ctx.font = font(tf, 500); ctx.fillStyle = `rgba(255,255,255,${a * .8})`;
        ctx.fillText(`(${b.w.tr})`, lx + (iw ? iw + fs * .35 : 0), ly + fs * .5 + tf * .72);
      }
      ctx.shadowBlur = 0;
    }
    ctx.restore();
  }

  return {
    setLook(acc, size, app) { if (acc) accent = acc; baseSize = size; appMode = app; if (live) live = layout(live.line, live.idx); },
    resize,
    draw(line, idx, p) {
      const now = performance.now();
      const dt = Math.min(64, lastT ? now - lastT : 16); lastT = now;
      ctx.clearRect(0, 0, W, H);
      drawDust(dt, now);
      if (line && (!live || live.idx !== idx || live.line.text !== line.text)) {
        if (live) fading.push({ L: live, a: live.a });
        live = layout(line, idx);
      } else if (!line && live) { fading.push({ L: live, a: live.a }); live = null; }
      for (let i = fading.length - 1; i >= 0; i--) {
        const f = fading[i];
        f.a = smooth(f.a, 0, dt, 450) - dt * .0003;
        if (f.a <= .004) { fading.splice(i, 1); continue; }
        drawLayout(f.L, 0, f.a, dt, now, true);
      }
      if (live) {
        const gone = p > live.line.end + 4000;
        live.a = smooth(live.a, gone ? 0 : 1, dt, gone ? 500 : 260);
        drawLayout(live, p, live.a, dt, now, false);
      }
    },
    clear() { ctx.clearRect(0, 0, W, H); fading.length = 0; live = null; },
  };
})();
