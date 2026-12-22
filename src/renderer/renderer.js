const $ = (id) => document.getElementById(id);
const stage = $('stage'), cur = $('cur'), prev = $('prev'), next = $('next'), next2 = $('next2'), status = $('status'), glowfx = $('glowfx');
const isApp = new URLSearchParams(location.search).has('app');
if (isApp) document.body.classList.add('app');

const STYLES = [
  { k: 'constellation', name: 'Constellation', desc: 'Each line traced as a constellation, star by star.', smp: 'stars come out' },
  { k: 'branches', name: 'Branches', desc: 'A flowing stem with every word growing off it.', smp: 'grow with me' },
  { k: 'glow', name: 'Glow', desc: "Words land while the screen glows in the cover's colours.", smp: 'lights up' },
  { k: 'karaoke', name: 'Karaoke', desc: 'Big words that fill with colour as they are sung.', smp: 'sing along' },
  { k: 'kinetic', name: 'Kinetic', desc: 'Words pop in, one by one, right on the beat.', smp: 'pop in' },
  { k: 'minimal', name: 'Minimal', desc: 'One calm line. Nothing else.', smp: 'just this' },
  { k: 'messages', name: 'Native Design', kicker: 'Phone screens', desc: 'The song as a message thread, a bubble for every line.', smp: 'hey 💬' },
];
const FONTS = {
  Modern: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
  Serif: 'Georgia, "Times New Roman", serif',
  Rounded: '"Trebuchet MS", "Segoe UI", sans-serif',
  Mono: 'Consolas, "Cascadia Mono", monospace',
  Condensed: '"Arial Narrow", "Segoe UI", sans-serif',
  Handwritten: '"Segoe Print", "Comic Sans MS", cursive',
};
const ACCENTS = [['Green', '#1ed760'], ['Pink', '#ff4d8d'], ['Blue', '#4da3ff'], ['Yellow', '#ffd23f'], ['White', '#ffffff']];
const SCENES = { constellation: Constellation, branches: Branches };

const FS_SCALE = 1.7;   // lyrics are drawn this much larger in full screen
let track = null, curIdx = -2, wordEls = [], Scene = null;
let settings = {}, viewStyle = null, locked = false;
// The home page only plays a demo until the person picks a style; then it follows the real song.
// (Later this is where a redeem-code / licence check will gate the live mode.)
let live = !isApp, wasUnlocked = null, autoLiveDone = false;

// ---------- demo lyrics so the gallery is alive when nothing is playing ----------
const DEMO = (() => {
  const texts = ['Call me out when the stars come out', 'Paint the sky with a thousand lights', 'We were drifting where the night begins', 'Hold on tight till the morning comes', 'Sing it loud we are not alone', 'Under the glow we are free'];
  const lines = []; let t = 600;
  for (const tx of texts) {
    const ws = tx.split(' '), per = 340;
    lines.push({ start: t, end: t + ws.length * per, text: tx, words: ws.map((w, i) => ({ text: w, start: t + i * per, end: t + (i + 1) * per })) });
    t += ws.length * per + 800;
  }
  return { lines, loop: t + 1200 };
})();
const demoTrack = { status: 'found', lyrics: DEMO.lines, demo: true };
const T = () => (isApp && !live) ? demoTrack : (track || (isApp ? demoTrack : null));

function position(t) {
  if (!t) return 0;
  if (t.demo) return Date.now() % DEMO.loop;
  if (t.updated == null) return 0;
  return t.posMs + (t.playing ? Date.now() - t.updated : 0) + (t.offset || 0);
}

// ---------- applying settings / styles ----------
function applyStyle(style) {
  stage.className = style === 'glow' ? 'karaoke glow' : style;
  const scene = SCENES[style] || null;
  document.body.classList.toggle('const', !!scene);
  document.body.classList.toggle('glowing', style === 'glow');
  for (const s of STYLES) document.body.classList.toggle('st-' + s.k, s.k === style);
  if (scene !== Scene && Scene) Scene.clear();
  Scene = scene; curIdx = -2;
  // On the home page the lyrics always live in the small box on the right (demo or real); only full screen / locked view uses the whole screen
  const demoSmall = isApp && !locked && !document.body.classList.contains('fs');
  document.body.classList.toggle('demo', demoSmall);
  const sz = settings.fontSize * (document.body.classList.contains('fs') ? FS_SCALE : demoSmall ? .62 : 1);
  requestAnimationFrame(() => { for (const sc of Object.values(SCENES)) { sc.resize(); sc.setLook(settings.accent, sz, isApp); if (sc.setShake) sc.setShake({ on: settings.shake !== false, intensity: (settings.shakeIntensity ?? 35) / 100 }); } });
}

window.verci.onSettings((s) => {
  const styleChanged = !settings || s.style !== settings.style;
  settings = s;
  if (!isApp) viewStyle = s.style; else if (viewStyle == null) viewStyle = s.pinnedStyle || s.style; else if (styleChanged) viewStyle = s.style;
  const root = document.documentElement.style;
  const font = FONTS[s.font] || FONTS.Modern;
  window.LF = font;
  root.setProperty('--size', s.fontSize + 'px'); root.setProperty('--accent', s.accent);
  root.setProperty('--color', s.color); root.setProperty('--lf', font);
  document.body.classList.toggle('nograin', s.grain === false);
  document.body.classList.toggle('edge-pref', s.edge !== false); edgeApply();
  window.TR_ON = s.translate !== false;
  // A pinned style opens already selected: with a licence it goes straight to your music in that style
  if (isApp && !autoLiveDone && s.unlocked && s.pinnedStyle && !live) { autoLiveDone = true; viewStyle = s.pinnedStyle; goLive(); }
  applyStyle(viewStyle);
  if (isApp && wasUnlocked === false && s.unlocked && !live) { goLive(); window.verci.setSetting('style', viewStyle); }
  wasUnlocked = !!s.unlocked;
  $('btn-lock').title = s.unlocked ? 'Hide controls (L)' : 'Unlock — redeem your code';
  renderChrome(); edgeTick();
});
window.verci.onTrack((t) => {
  const changed = !t || !track || t.art !== track.art || t.key !== track.key;
  track = t; curIdx = -2;
  if (changed && live) updateGlowColors(t && t.art);
  const app = (t && t.app) || '';
  $('src-spotify').classList.toggle('on', !!t && /spotify/i.test(app));
  $('src-music').classList.toggle('on', !!t && /apple|itunes|music/i.test(app) && !/spotify/i.test(app));
});
window.verci.onFullscreen && window.verci.onFullscreen((v) => { document.body.classList.toggle('fs', v); applyStyle(viewStyle); edgeApply(); });
window.verci.ready();

// ---------- app chrome: gallery, menus ----------
function renderChrome() {
  if (!isApp) return;
  const idx = STYLES.findIndex((s) => s.k === viewStyle), st = STYLES[idx] || STYLES[0];
  $('info-name').textContent = st.name; $('info-kicker').textContent = st.kicker || 'Lyric styles'; $('info-desc').textContent = st.desc;
  const unlocked = !!settings.unlocked, sel = unlocked && live && viewStyle === settings.style;
  const b = $('btn-select'); b.textContent = !unlocked ? '🔒  Unlock' : sel ? '✓  Selected' : 'Select'; b.classList.toggle('go', !sel);
  $('demo-tag').textContent = unlocked ? 'Demo preview · press Select to use this style with your music' : 'Demo preview · unlock to use Lyrelight with your music';
  $('demo-tag').style.display = live ? 'none' : 'block';
  $('btn-pin').classList.toggle('on', settings.pinnedStyle === viewStyle);
  $('dots').innerHTML = STYLES.map((s, i) => `<i data-i="${i}" class="${i === idx ? 'on' : ''}"></i>`).join('');
  $('grid').innerHTML = STYLES.map((s) => `<button class="card k-${s.k}${((settings.unlocked && live && s.k === settings.style) || s.k === settings.pinnedStyle) ? ' sel' : ''}${s.k === viewStyle ? ' view' : ''}" data-k="${s.k}"><span class="smp">${s.smp}</span><span class="nm">${s.name}</span><span class="badge">✓ Selected</span></button>`).join('');
}
const openRedeem = () => window.verci.openLicense();
function goLive() { if (live || !settings.unlocked) return; live = true; curIdx = -2; applyStyle(viewStyle); updateGlowColors(track && track.art); renderChrome(); }
function view(i) { viewStyle = STYLES[(i + STYLES.length) % STYLES.length].k; applyStyle(viewStyle); renderChrome(); }
if (isApp) {
  $('arrow-l').onclick = () => view(STYLES.findIndex((s) => s.k === viewStyle) - 1);
  $('arrow-r').onclick = () => view(STYLES.findIndex((s) => s.k === viewStyle) + 1);
  $('dots').onclick = (e) => { if (e.target.dataset.i != null) view(+e.target.dataset.i); };
  $('grid').onclick = (e) => { const c = e.target.closest('.card'); if (!c) return; viewStyle = c.dataset.k; window.scrollTo({ top: 0, behavior: 'smooth' }); if (!settings.unlocked) { applyStyle(viewStyle); renderChrome(); return; } goLive(); window.verci.setSetting('style', viewStyle); };
  $('btn-select').onclick = () => { if (!settings.unlocked) return openRedeem(); goLive(); window.verci.setSetting('style', viewStyle); };
  // Pin = make the style you are looking at your default: free for everyone, selected again every time the app opens.
  $('btn-pin').onclick = () => { const unpin = settings.pinnedStyle === viewStyle; window.verci.setSetting('pinnedStyle', unpin ? null : viewStyle); if (!unpin) window.verci.setSetting('style', viewStyle); };
  $('btn-refresh').onclick = () => window.verci.refresh();
  $('btn-edge').onclick = () => window.verci.setSetting('edge', settings.edge === false);
  const setLock = (v) => { locked = v; document.body.classList.toggle('locked', v); closeMenu(); applyStyle(viewStyle); };
  // ---------- screen recording (window + the song's audio) at the screen's full refresh rate ----------
  let recorder = null, recStream = null, recQueue = Promise.resolve(), recLocked = false, recCtx = null, recSink = null;
  window.verci.onAudio((who, b) => { if (who === 'rec' && recSink) recSink(b); else if (who === 'viz') Edge.feed(b); });
  const measureFps = () => new Promise((res) => { const t = []; let n = 0; const f = (now) => { t.push(now); if (++n < 45) requestAnimationFrame(f); else { const d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b); res(Math.min(240, Math.max(30, Math.round(1000 / d[d.length >> 1])))); } }; requestAnimationFrame(f); });
  const toast = (msg) => { const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; document.body.appendChild(d); setTimeout(() => d.remove(), 4500); };
  async function startRec() {
    if (!settings.unlocked) return openRedeem();
    if (recorder) return;
    closeMenu();
    if (!locked && !document.body.classList.contains('fs')) { recLocked = true; setLock(true); } else recLocked = false;   // record the clean lyrics view, not the buttons
    await new Promise((r) => setTimeout(r, 400));
    try {
      const fps = await measureFps();
      // Audio: only the music app's own sound (never other apps), via a small helper; if that is unavailable, fall back to system audio
      const oneApp = await window.verci.audioStart('rec', (track && track.app) || 'Spotify');
      recStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: fps, max: fps }, cursor: 'never' }, audio: oneApp ? false : { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      recCtx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
      await recCtx.resume();
      await recCtx.audioWorklet.addModule('audio-worklet.js');
      let source;
      if (oneApp) { source = new AudioWorkletNode(recCtx, 'pcm-source', { outputChannelCount: [2] }); recSink = (b) => source.port.postMessage(b); }
      else source = recCtx.createMediaStreamSource(new MediaStream(recStream.getAudioTracks()));
      const lev = new AudioWorkletNode(recCtx, 'leveler', { outputChannelCount: [2], processorOptions: { targetDb: -14 } });
      const lim = recCtx.createDynamicsCompressor(); lim.threshold.value = -8; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.12;
      const clip = recCtx.createWaveShaper(); const cv = new Float32Array(4097);
      for (let i = 0; i < cv.length; i++) { const x = (i / 2048) - 1, a = Math.abs(x); cv[i] = a < .7 ? x : Math.sign(x) * (.7 + .1 * Math.tanh((a - .7) * 6)); }
      clip.curve = cv;
      const dest = recCtx.createMediaStreamDestination();
      source.connect(lev); lev.connect(lim); lim.connect(clip); clip.connect(dest);   // never connected to the speakers
      const mixed = new MediaStream([...recStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
      const mime = ['video/mp4;codecs=avc1.640034,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
      const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
      const st = recStream.getVideoTracks()[0].getSettings();
      const bits = Math.min(80e6, Math.max(12e6, (st.width || 1920) * (st.height || 1080) * (st.frameRate || fps) * 0.18));
      if (!(await window.verci.recStart(ext))) throw new Error('not allowed');
      recorder = new MediaRecorder(mixed, { mimeType: mime, videoBitsPerSecond: bits, audioBitsPerSecond: 256000 });
      recorder.ondataavailable = (e) => { if (e.data.size) recQueue = recQueue.then(() => e.data.arrayBuffer()).then((b) => window.verci.recChunk(b)); };
      recorder.onstop = async () => {
        recStream.getTracks().forEach((t) => t.stop()); recSink = null; window.verci.audioStop('rec'); if (recCtx) { recCtx.close(); recCtx = null; }
        await recQueue; const f = await window.verci.recStop();
        recorder = null; recStream = null; document.body.classList.remove('recording');
        if (recLocked) setLock(false);
        toast(f ? 'Recording saved — opened in Explorer' : 'Recording stopped');
      };
      recStream.getVideoTracks()[0].onended = () => stopRec();
      recorder.start(1000);
      document.body.classList.add('recording');
      console.log('recording', oneApp ? 'one-app-audio' : 'system-audio', ext, Math.round(st.frameRate || 0) + 'fps', Math.round(bits / 1e6) + 'Mbps');
    } catch (err) {
      console.log('record error:', err && (err.name + ': ' + err.message));
      if (recStream) recStream.getTracks().forEach((t) => t.stop());
      recSink = null; window.verci.audioStop('rec'); if (recCtx) { recCtx.close(); recCtx = null; }
      recorder = null; recStream = null; if (recLocked) setLock(false);
      toast('Could not start recording');
    }
  }
  function stopRec() { if (recorder && recorder.state !== 'inactive') recorder.stop(); }
  const toggleRec = () => (recorder ? stopRec() : startRec());
  $('btn-rec').onclick = toggleRec;

  $('btn-lock').onclick = () => { if (!settings.unlocked) openRedeem(); else setLock(true); };
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'r' || e.key === 'R') && !e.ctrlKey && !e.altKey && !e.metaKey && !typing(e.target)) toggleRec();
    else if ((e.key === 'l' || e.key === 'L') && !typing(e.target) && (settings.unlocked || locked)) setLock(!locked);
    else if (e.key === 'ArrowLeft') $('arrow-l').click();
    else if (e.key === 'ArrowRight') $('arrow-r').click();
    else if (e.key === 'Escape') { if (recorder) stopRec(); else if (locked) setLock(false); else closeMenu(); }
  });

  const pop = $('popover'); let openMenu = null;
  const item = (label, on, fn) => ({ label, on, fn });
  const menus = {
    size: () => [16, 20, 24, 30, 38, 44, 54, 66, 80].map((n) => item(`${n}px`, settings.fontSize === n, () => window.verci.setSetting('fontSize', n))),
    font: () => Object.keys(FONTS).map((f) => item(f, (settings.font || 'Modern') === f, () => window.verci.setSetting('font', f))),
    screen: () => [
      item('Full screen (F11)', document.body.classList.contains('fs'), () => window.verci.toggleFullscreen()),
      item(recorder ? 'Stop recording (R)' : 'Record screen + song (R)', !!recorder, () => toggleRec()),
    ],
    aesthetics: () => [
      { hd: 'Accent' }, { sw: true },
      { hd: 'Texture' }, item('Film grain', settings.grain !== false, () => window.verci.setSetting('grain', settings.grain === false)),
      { hd: 'Lyrics' }, item('Translate to English', settings.translate !== false, () => window.verci.setSetting('translate', settings.translate === false)),
      { hd: 'Edge light (full screen)' }, { edgeSw: true },
      { hd: 'Motion' }, item('Audio edge lighting', settings.edge !== false, () => window.verci.setSetting('edge', settings.edge === false)),
      item('Impact shake', settings.shake !== false, () => window.verci.setSetting('shake', settings.shake === false)),
      { slider: true },
    ],
  };
  function closeMenu() { pop.classList.remove('show'); document.querySelectorAll('#toolbar button').forEach((b) => b.classList.remove('open')); openMenu = null; }
  function showMenu(name, btn) {
    const rows = menus[name]();
    pop.innerHTML = '';
    rows.forEach((r) => {
      if (r.hd) { const h = document.createElement('div'); h.className = 'hd'; h.textContent = r.hd; pop.appendChild(h); }
      else if (r.slider) {
        const d = document.createElement('div'); d.className = 'rg';
        d.innerHTML = '<span>Intensity</span><input type="range" min="0" max="100" step="1"><b></b>';
        const inp = d.querySelector('input'), val = d.querySelector('b');
        inp.value = settings.shakeIntensity ?? 35; val.textContent = inp.value;
        inp.oninput = () => { val.textContent = inp.value; for (const sc of Object.values(SCENES)) sc.setShake && sc.setShake({ on: settings.shake !== false, intensity: inp.value / 100 }); };
        inp.onchange = () => window.verci.setSetting('shakeIntensity', +inp.value);
        pop.appendChild(d);
      }
      else if (r.edgeSw) {
        const d = document.createElement('div'); d.className = 'sw';
        [['pink', 'Pink', '#ff5fc8,#b0208f'], ['red', 'Red', '#ff6a4d,#a8001f'], ['blue', 'Blue', '#7fe0ff,#1b30c8'], ['purple', 'Purple', '#d9a0ff,#4a22b8']].forEach(([k, n, g]) => {
          const i = document.createElement('i'); i.title = n + ' gradient'; i.style.background = `linear-gradient(135deg, ${g})`;
          if ((settings.edgeColor || 'pink') === k) i.className = 'on';
          i.onclick = () => { window.verci.setSetting('edgeColor', k); closeMenu(); }; d.appendChild(i);
        });
        pop.appendChild(d);
      }
      else if (r.sw) {
        const d = document.createElement('div'); d.className = 'sw';
        ACCENTS.forEach(([n, c]) => { const i = document.createElement('i'); i.title = n; i.style.background = c; if (settings.accent === c) i.className = 'on'; i.onclick = () => { window.verci.setSetting('accent', c); closeMenu(); }; d.appendChild(i); });
        pop.appendChild(d);
      } else { const b = document.createElement('button'); b.className = 'it' + (r.on ? ' on' : ''); b.textContent = r.label; b.onclick = () => { r.fn(); if (r.keep) setTimeout(() => openMenu && showMenu(name, btn), 120); else closeMenu(); }; pop.appendChild(b); }
    });
    const r = btn.getBoundingClientRect();
    pop.style.left = Math.max(8, Math.min(window.innerWidth - 210, r.left + r.width / 2 - 95)) + 'px';
    pop.classList.add('show'); btn.classList.add('open'); openMenu = name;
  }
  $('toolbar').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const was = openMenu === b.dataset.menu; closeMenu(); if (!was) showMenu(b.dataset.menu, b);
  };
  document.addEventListener('click', (e) => { if (openMenu && !e.target.closest('#toolbar') && !e.target.closest('#popover')) closeMenu(); });
}

// ---------- glow: colours from the cover, pulse on every sung word ----------
let lvl = 0, lastWord = -1, lastT = performance.now();
function setGlowColors(cols) {
  const c = cols && cols.length ? cols : ['#ff2fb3', '#8f3dff', '#ff5a7a'];
  glowfx.style.setProperty('--grad', `conic-gradient(from var(--spin), ${[...c, c[0]].join(', ')})`);
}
function updateGlowColors(src) {
  setGlowColors(null);
  if (!src) return;
  const img = new Image(); img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const cv = document.createElement('canvas'); cv.width = cv.height = 28;
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 28, 28);
      if (track && track.art === src) setGlowColors(paletteFrom(g.getImageData(0, 0, 28, 28).data, 4).map(hex));
    } catch {}
  };
  img.src = src;
}
function pulse(wordIdx) {
  const now = performance.now(), dt = now - lastT; lastT = now;
  if (wordIdx !== lastWord) { lastWord = wordIdx; lvl = 1; }
  lvl *= Math.exp(-dt / 380);
  glowfx.style.setProperty('--lvl', (0.25 + lvl * .75).toFixed(3));
}

// ---------- frame loop ----------
function findLine(lines, p) {
  let lo = 0, hi = lines.length - 1, ans = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (lines[m].start <= p) { ans = m; lo = m + 1; } else hi = m - 1; }
  return ans;
}
const text = (l) => (l ? l.text : '');
function buildLine(line) {
  cur.textContent = ''; wordEls = [];
  if (!line) return;
  for (const w of line.words) {
    const el = document.createElement('span');
    el.className = 'w'; el.textContent = w.text;
    if (window.TR_ON && w.tr) { const tr = document.createElement('small'); tr.className = 'tr'; tr.textContent = `(${w.tr})`; el.appendChild(tr); }
    cur.appendChild(el); wordEls.push(el);
  }
}
const clearText = () => { cur.textContent = ''; prev.textContent = next.textContent = next2.textContent = ''; };

// The edge lighting is a full-screen effect only
function edgeApply() { Edge.configure({ enabled: isApp && settings.edge !== false && document.body.classList.contains('fs'), color: settings.edgeColor }); }
// listen to the music app for the border lighting only while a song is really playing in the live view
function edgeTick() { Edge.listen(isApp && settings.edge !== false && live && settings.unlocked && track && track.playing ? (track.app || 'Spotify') : null); }
setInterval(edgeTick, 1000);

function frame() {
  requestAnimationFrame(frame);
  const t = T();
  if (isApp) {
    Edge.draw(performance.now());
    if (t && t.lyrics) { const pp = position(t), li = findLine(t.lyrics, pp); let wk = -1; if (li >= 0) { const ws = t.lyrics[li].words; for (let j = 0; j < ws.length; j++) if (pp >= ws[j].start) wk = j; } Edge.wordKey(li * 1000 + wk); }
  }
  if (Scene) return frameScene(t);
  if (stage.classList.contains('messages')) return frameThread(t);
  if (!t) { clearText(); status.textContent = ''; curIdx = -2; return; }
  if (t.status === 'loading') { status.textContent = `${t.title} — loading lyrics…`; return; }
  if (!t.lyrics) { status.textContent = `${t.title}: no synced lyrics found`; clearText(); return; }
  status.textContent = '';
  const lines = t.lyrics, p = position(t), idx = findLine(lines, p);
  if (idx !== curIdx) {
    curIdx = idx;
    prev.textContent = text(lines[idx - 1]); next.textContent = text(lines[idx + 1]); next2.textContent = text(lines[idx + 2]);
    buildLine(lines[idx]);
  }
  const line = lines[idx];
  if (!line) return;
  cur.style.opacity = p > line.end + 4000 ? 0 : 1;
  for (let i = 0; i < line.words.length; i++) {
    const w = line.words[i], el = wordEls[i];
    const prog = Math.max(0, Math.min(1, (p - w.start) / (w.end - w.start || 1)));
    el.style.setProperty('--p', (prog * 100).toFixed(1) + '%');
    const on = p >= w.start;
    el.classList.toggle('on', on);
    el.classList.toggle('now', on && p < w.end);
  }
  if (stage.classList.contains('glow')) { let k = -1; for (let i = 0; i < line.words.length; i++) if (p >= line.words[i].start) k = i; pulse(idx * 1000 + k); }
}
requestAnimationFrame(frame);

// ---------- iPhone-style message thread ----------
const thread = $('thread'); let thrIdx = -9; const bub = new Map();
// spring easing (underdamped) as a CSS linear() curve, close to iOS's message spring
const SPRING = (() => { const w = 13, z = .74, n = 40, pts = []; for (let i = 0; i <= n; i++) { const t = i / n * 1.0, wd = w * Math.sqrt(1 - z * z); pts.push((1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t))).toFixed(4)); } pts[n] = 1; return `linear(${pts.join(',')})`; })();
function frameThread(t) {
  if (!t || t.status === 'loading' || !t.lyrics) { thread.textContent = ''; bub.clear(); thrIdx = -9; status.textContent = !t ? '' : t.status === 'loading' ? `${t.title} — loading lyrics…` : `${t.title}: no synced lyrics found`; return; }
  status.textContent = '';
  const lines = t.lyrics, idx = findLine(lines, position(t));
  if (idx === thrIdx) return;
  const fresh = idx === thrIdx + 1; thrIdx = idx;
  if (!fresh) { thread.textContent = ''; bub.clear(); }
  if (idx < 0) return;
  if (!thread.firstChild) { const d = document.createElement('div'); d.className = 'stamp'; d.textContent = 'Today ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); thread.appendChild(d); }
  const before = fresh ? [...bub.values()].map(b => [b, b.offsetTop]) : [];
  for (let i = Math.max(0, idx - 14); i <= idx; i++) {
    if (bub.has(i) || !lines[i].text) continue;
    const b = document.createElement('div');
    b.className = 'bub ' + (i % 2 ? 'me' : 'them') + '';
    b.textContent = lines[i].text; thread.appendChild(b); bub.set(i, b);
    if (fresh) b.animate([{ transform: 'translateY(10px) scale(.5)', opacity: 0, offset: 0 }, { opacity: 1, offset: .25 }, { transform: 'none', opacity: 1, offset: 1 }], { duration: 650, easing: SPRING, fill: 'backwards' });
  }
  const top = thread.getBoundingClientRect().top;
  for (const [i, b] of bub) if (b.getBoundingClientRect().bottom < top - 40) { b.remove(); bub.delete(i); }
  [...bub].forEach(([i, b]) => b.style.opacity = i === idx ? 1 : .85);
  for (const [b, y] of before) { if (!b.isConnected) continue; const d = y - b.offsetTop; if (d) b.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 650, easing: SPRING }); }
}

function frameScene(t) {
  if (!t || t.status === 'loading' || !t.lyrics) {
    Scene.draw(null, -1, 0);
    status.textContent = !t ? '' : t.status === 'loading' ? `${t.title} — loading lyrics…` : `${t.title}: no synced lyrics found`;
    return;
  }
  status.textContent = '';
  const lines = t.lyrics, p = position(t), idx = findLine(lines, p);
  Scene.draw(lines[idx] || null, idx, p);
}

const popupOpen = () => false;
const typing = (t) => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
// double-click the scene (not buttons, menus or the popup) toggles full screen
document.addEventListener('dblclick', (e) => {
  if (popupOpen() || e.target.closest('#redeem, #popover, #toolbar, #topright, #info, #brand, .arrow, #dots, #all')) return;
  if (!e.target.closest('#hero')) return;
  window.verci.toggleFullscreen();
});
// "F": full screen for licensed users, the redeem window for everyone else (never while typing)
document.addEventListener('keydown', (e) => {
  if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.altKey && !e.metaKey && !typing(e.target)) { if (isApp && !settings.unlocked) openRedeem(); else window.verci.toggleFullscreen(); }
});
