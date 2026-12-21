const $ = (id) => document.getElementById(id);
const key = $('key'), msg = $('msg'), unlock = $('unlock');

// film grain, like the main window
(() => {
  const g = $('grain'), t = document.createElement('canvas'); t.width = t.height = 256;
  const tc = t.getContext('2d'), d = tc.createImageData(256, 256);
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; }
  tc.putImageData(d, 0, 0);
  const paint = () => { g.width = g.clientWidth; g.height = g.clientHeight; const x = g.getContext('2d'); x.fillStyle = x.createPattern(t, 'repeat'); x.fillRect(0, 0, g.width, g.height); };
  window.addEventListener('resize', paint); paint();
})();

const say = (text, cls = '') => { msg.textContent = text; msg.className = cls; };
key.addEventListener('input', () => { unlock.disabled = !key.value.trim(); say(''); });
key.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.verci.closeLicense(); });

$('paste').onclick = async () => {
  const text = (await window.verci.readClipboard()).trim();
  if (text) { key.value = text; key.dispatchEvent(new Event('input')); key.focus(); }
};
$('get').onclick = async (e) => { e.preventDefault(); const ok = await window.verci.getKey(); if (!ok) say('Purchase link coming soon.'); };
unlock.onclick = submit;

async function submit() {
  const code = key.value.trim();
  if (!code || unlock.disabled) return;
  unlock.disabled = true; say('Checking…');
  const res = await window.verci.redeem(code).catch(() => ({ ok: false, error: 'Something went wrong. Try again.' }));
  if (res.ok) { say('Unlocked!', 'ok'); setTimeout(() => window.verci.closeLicense(), 700); }
  else { unlock.disabled = false; say(res.error || 'That key didn’t work.', 'err'); }
}
