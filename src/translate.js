// Word-by-word translation of lyrics (Google Translate's public web endpoint, no key needed).
// Only the lyric words are sent. Returns null when the lyrics are already in the target language.
const URL_ = 'https://translate.googleapis.com/translate_a/single';
const key = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}'’-]/gu, '').replace(/^[-'’]+|[-'’]+$/g, '');

async function translateChunk(words, target) {
  const body = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: target, dt: 't', q: words.join('\n') });
  const r = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  if (!r.ok) throw new Error('translate ' + r.status);
  const j = await r.json();
  const parts = j[0].map((p) => p[0]).join('').split('\n');
  return { lang: j[2], parts: parts.length === words.length ? parts : null };
}

// Mutates lyrics: adds `tr` to words whose translation differs. Resolves to the detected language (or null).
async function translateLyrics(lyrics, target = 'en') {
  const uniq = new Map();                       // key -> list of word objects
  for (const l of lyrics) for (const w of l.words || []) {
    const k = key(w.text); if (!k || /^\d+$/.test(k)) continue;
    (uniq.get(k) || uniq.set(k, []).get(k)).push(w);
  }
  const keys = [...uniq.keys()];
  if (!keys.length) return null;
  let lang = null;
  for (let i = 0; i < keys.length; i += 70) {
    const chunk = keys.slice(i, i + 70);
    const { lang: lg, parts } = await translateChunk(chunk, target);
    lang = lang || lg;
    if (i === 0 && lg && lg.toLowerCase().startsWith(target)) return lang;     // already the target language
    if (!parts) continue;
    chunk.forEach((k, n) => {
      const t = parts[n].trim().toLowerCase();
      if (t && t !== k) for (const w of uniq.get(k)) w.tr = t;
    });
  }
  return lang;
}
module.exports = { translateLyrics };
