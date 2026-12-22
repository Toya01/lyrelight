// Audio-reactive edge lighting: a spectrum drawn as light along the window border.
// Bass sits at the bottom centre and the highs at the top centre (mirrored left / right), so the whole frame
// moves with the music. The sound comes from the music app only (see loopback.ps1). When no audio is
// available (demo, paused, helper missing) the light pulses with the timing of the lyrics instead.
const Edge = (() => {
  const canvas = document.getElementById('edge');
  const ctx = canvas.getContext('2d');
  const B = 64, M = 480;                       // frequency bands, light segments around the border
  const lv = new Float32Array(B), pk = new Float32Array(B).fill(.2);
  let W = 0, H = 0, dpr = 1, on = false, palette = 'pink', pts = [];
  let ctxA = null, node = null, an = null, bins = null, want = null, running = null, starting = false, failedAt = 0;
  let beats = [], speed = .05, kick = 0, bassAvg = 0, lastKey = null, lastT = 0, lastFeed = 0, startedAt = 0;

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const rgb = (hex) => { const n = parseInt(String(hex).slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };

  function resize() {
    dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // M points along the border, starting at the bottom centre and going round, with the inward direction
    const L = 2 * (W + H); pts = [];
    for (let i = 0; i < M; i++) {
      let d = ((i + .5) / M) * L, x, y, nx, ny;
      if (d < W / 2) { x = W / 2 - d; y = H; nx = 0; ny = -1; }
      else if ((d -= W / 2) < H) { x = 0; y = H - d; nx = 1; ny = 0; }
      else if ((d -= H) < W) { x = d; y = 0; nx = 0; ny = 1; }
      else if ((d -= W) < H) { x = W; y = d; nx = -1; ny = 0; }
      else { d -= H; x = W - d; y = H; nx = 0; ny = -1; }
      pts.push({ x, y, nx, ny });
    }
  }
  window.addEventListener('resize', resize);

  // ---- colour along the border: the gradient chosen in Aesthetics ----
  const PALETTES = {
    pink: ['#ff5fc8', '#ff2fb3', '#b0208f'],
    red: ['#ff6a4d', '#ff1f3d', '#a8001f'],
    blue: ['#7fe0ff', '#2f7bff', '#1b30c8'],
    purple: ['#d9a0ff', '#8f3dff', '#4a22b8'],
  };
  function colorAt(t) {
    const c = PALETTES[palette] || PALETTES.pink;
    if (c.length === 1) return rgb(c[0]);
    const f = clamp(t) * (c.length - 1), i = Math.min(c.length - 2, Math.floor(f)), k = f - i, a = rgb(c[i]), b = rgb(c[i + 1]);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k].map(Math.round);
  }

  // ---- live audio (a worklet plays the music app's PCM into an analyser; nothing is played aloud) ----
  async function startAudio(app) {
    if (starting) return; starting = true;
    try {
      const ok = await window.verci.audioStart('viz', app);
      if (!ok) { failedAt = Date.now(); running = null; return; }
      if (!ctxA) { ctxA = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' }); await ctxA.audioWorklet.addModule('audio-worklet.js'); }
      await ctxA.resume();
      node = new AudioWorkletNode(ctxA, 'pcm-source', { outputChannelCount: [2] });
      an = ctxA.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = .55; an.minDecibels = -85; an.maxDecibels = -18;
      bins = new Uint8Array(an.frequencyBinCount);
      node.connect(an);                          // deliberately not connected to the speakers
      running = app; startedAt = performance.now(); lastFeed = startedAt;
    } catch (_) { failedAt = Date.now(); running = null; }
    finally { starting = false; if (want !== running) sync(); }
  }
  function stopAudio() {
    window.verci.audioStop('viz');
    if (node) { try { node.disconnect(); } catch (_) {} node = null; }
    an = null; bins = null; running = null;
  }
  function sync() {
    if (starting) return;
    if (want === running) return;
    if (running) stopAudio();
    if (want && Date.now() - failedAt > 20000) startAudio(want);
  }

  // beat times -> tempo, so a lap of the light always takes the same number of beats
  function beat(now, gap) {
    if (beats.length && now - beats[beats.length - 1] < gap) return;
    beats.push(now); if (beats.length > 12) beats.shift();
  }
  function lapsPerSecond() {
    if (beats.length < 4) return null;
    const iv = []; for (let i = 1; i < beats.length; i++) iv.push((beats[i] - beats[i - 1]) / 1000);
    iv.sort((a, b) => a - b);
    let b = iv[iv.length >> 1]; if (!(b > .05)) return null;
    while (b < .33) b *= 2; while (b > 1) b /= 2;               // fold into 60-180 BPM
    return 1 / (16 * b);                                        // one lap = 16 beats
  }

  function bands(dt) {
    const hz = 48000 / an.fftSize;
    an.getByteFrequencyData(bins);
    for (let k = 0; k < B; k++) {
      const f0 = 45 * Math.pow(12000 / 45, k / B), f1 = 45 * Math.pow(12000 / 45, (k + 1) / B);
      const i0 = Math.max(1, Math.floor(f0 / hz)), i1 = Math.max(i0, Math.floor(f1 / hz));
      let m = 0; for (let i = i0; i <= i1; i++) m = Math.max(m, bins[i]);
      let v = (m / 255) * (1 + 1.1 * k / B);                    // gentle tilt so the highs show up too
      pk[k] = Math.max(pk[k] * Math.exp(-dt / 6000), v, .12);   // per-band auto level: loud and quiet songs look alike
      v = clamp(v / pk[k]); v = v * v;
      lv[k] += (v - lv[k]) * (1 - Math.exp(-dt / (v > lv[k] ? 45 : 140)));
    }
    let bass = 0; for (let k = 0; k < 6; k++) bass += lv[k]; bass /= 6;
    if (bass > bassAvg * 1.3 + .08) { kick = 1; beat(performance.now(), 280); }
    bassAvg += (bass - bassAvg) * (1 - Math.exp(-dt / 700));
  }
  function synth(dt, now) {                                     // no audio: pulse on every sung word
    for (let k = 0; k < B; k++) {
      const v = kick * (.45 + .55 * Math.sin(k * .55 + now / 260)) * (1 - .55 * k / B) + .1 * (.5 + .5 * Math.sin(now / 900 + k * .3));
      lv[k] += (clamp(v) - lv[k]) * (1 - Math.exp(-dt / (v > lv[k] ? 50 : 160)));
    }
  }

  // One light runs anticlockwise around the screen edge in an endless loop, trailing a fading tail.
  // They run faster when the music is loud and surge on every beat; the tail glows brighter with the sound.
  const sm = new Float32Array(M);
  let head = 0, energy = 0;
  function draw(now) {
    const dt = Math.min(64, lastT ? now - lastT : 16); lastT = now;
    kick *= Math.exp(-dt / 260);
    ctx.clearRect(0, 0, W, H);
    if (!on || W < 50) return;
    if (running && now - lastFeed > 4000 && now - startedAt > 4000) stopAudio();   // the helper went quiet: let listen() restart it
    if (an && running) bands(dt); else synth(dt, now);
    for (let i = 0; i < M; i++) { const u = (i + .5) / M, d = Math.min(u, 1 - u) * 2, f = d * (B - 1), k0 = Math.floor(f); sm[i] = lv[k0] + (lv[Math.min(B - 1, k0 + 1)] - lv[k0]) * (f - k0); }
    let e = 0; for (let k = 0; k < B; k++) e += lv[k]; e /= B;
    energy += (e - energy) * (1 - Math.exp(-dt / 1500));
    if (beats.length && performance.now() - beats[beats.length - 1] > 6000) beats = [];          // the music stopped
    const want = (lapsPerSecond() ?? .045) * (.88 + .3 * clamp(energy * 2));                       // laps per second: the song's tempo, a little faster when loud
    speed += (clamp(want, .035, .14) - speed) * (1 - Math.exp(-dt / 1400));                        // ease changes so the motion never jerks
    head = ((head - speed * dt / 1000) % 1 + 1) % 1;
    const inset = clamp(Math.min(W, H) * .018, 10, 24), amp = clamp(Math.min(W, H) * .02, 8, 22), base = Math.max(1.6, Math.min(W, H) / 480);
    const TAIL = .46, TAU = .17;
    const P = pts.map((p) => ({ x: p.x + p.nx * inset, y: p.y + p.ny * inset }));   // a clean, straight line: no wobble
    // light at each segment: distance behind the head (the head runs anticlockwise, its tail trails behind it)
    const I = new Float32Array(M), D = new Float32Array(M);
    for (let i = 0; i < M; i++) {
      const u = (i + .5) / M; let best = 0, dd = 1;
      { const t = ((u - head + 1.5) % 1) - .5;                                   // < 0 is just ahead of the head: a soft front edge
        if (t < 0) { if (t > -.035) { const f = 1 + t / .035; best = f * f * (3 - 2 * f); dd = 0; } }
        else if (t < TAIL) { const v = Math.exp(-t / TAU) * (1 - t / TAIL); if (v > best) { best = v; dd = t / TAIL; } } }
      I[i] = best; D[i] = dd;
    }
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
    const boost = .7 + .3 * clamp(energy * 2.2);                          // brightness follows the overall loudness slowly, never flashes on a beat
    for (const pass of [[10, .07], [4.5, .16], [1, 1]]) {
      for (let i = 0; i < M; i++) {
        const j = (i + 1) % M, l = I[i], faint = .06;
        const [r, g, b0] = colorAt(D[i]), w = clamp((l - .7) * 3) * 130;            // the very tip of the light turns white
        const a = (faint + l * boost) * pass[1];
        ctx.strokeStyle = `rgba(${Math.min(255, r + w)},${Math.min(255, g + w)},${Math.min(255, b0 + w)},${Math.min(1, a).toFixed(3)})`;
        ctx.lineWidth = pass[0] === 1 ? base * (.7 + 1.6 * l) : base * pass[0] * 1.6;
        ctx.beginPath(); ctx.moveTo(P[i].x, P[i].y); ctx.lineTo(P[j].x, P[j].y); ctx.stroke();
      }
    }
    ctx.restore();
  }

  return {
    resize,
    configure({ enabled, color }) { on = !!enabled; if (color && PALETTES[color]) palette = color; document.body.classList.toggle('edge-on', on); if (on) resize(); else { want = null; sync(); ctx.clearRect(0, 0, W, H); } },
    // name of the music app to listen to, or null for none
    listen(app) { if (!on) app = null; want = app; sync(); },
    feed(buf) { lastFeed = performance.now(); if (node) node.port.postMessage(buf); },
    wordKey(k) { if (k !== lastKey) { lastKey = k; if (k != null) { kick = Math.max(kick, .9); if (!running) beat(performance.now(), 200); } } },
    draw,
  };
})();
