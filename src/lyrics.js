// Fetches synced lyrics from LRCLIB (https://lrclib.net) and parses them.
const BASE = 'https://lrclib.net/api';
const UA = { 'User-Agent': 'verci-clone/0.1.0' };

function clean(title) {
  return title
    .replace(/\s*[\(\[]\s*(feat|ft|with)\.?[^\)\]]*[\)\]]/gi, '')
    .replace(/\s*-\s*(remaster(ed)?|single version|radio edit|live|mono|stereo).*$/i, '')
    .trim();
}

async function getJson(url) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) return null;
  return r.json();
}

const norm = (s = '') => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\(.*?\)|\[.*?\]|\s(feat|ft)\..*$/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Word-timed lyrics (LRCLIB "lyricsfile") when the library has them, picking the best matching record.
async function fetchWordSynced({ title, artist, durationSec }) {
  const q = (o) => new URLSearchParams(o).toString();
  const hits = await getJson(`${BASE}/v2/search?${q({ track_name: clean(title), artist_name: artist.split(/,|&/)[0].trim() })}`);
  if (!Array.isArray(hits) || !hits.length) return null;
  const wt = norm(title), wa = norm(artist).split(' ')[0] || '';
  const score = (h) => {
    let s = h.hasWordSync ? 120 : h.hasSyncedLyrics ? 100 : 0;
    if (h.instrumental) s -= 50;
    const ht = norm(h.trackName);
    if (ht === wt) s += 40; else if (ht.includes(wt) || wt.includes(ht)) s += 20;
    if (wa && norm(h.artistName).includes(wa)) s += 25;
    // a different version (e.g. "MAX & Fletcher" when playing plain "MAX") has different vocals and timing
    const mine = norm(artist), others = h.artistName.split(/,|&|\/|\bfeat\.?\b|\bft\.?\b|\bwith\b/i).map(norm).filter(Boolean);
    if (others.some((o) => !mine.includes(o))) s -= 100;
    if (durationSec && h.duration) { const d = Math.abs(h.duration - durationSec); s -= d <= 2 ? d : Math.min(90, d * 4); }
    return s;
  };
  const best = [...hits].sort((a, b) => score(b) - score(a))[0];
  if (!best || !best.hasWordSync || score(best) < 60) return null;
  if (durationSec && best.duration && Math.abs(best.duration - durationSec) > 3) return null;
  const rec = await getJson(`${BASE}/get/${best.id}`);
  if (!rec || !rec.lyricsfile) return null;
  const doc = require('js-yaml').load(rec.lyricsfile);
  if (!doc || !Array.isArray(doc.lines)) return null;
  const lines = [];
  for (const l of doc.lines) {
    const start = Number(l.start_ms);
    if (!Number.isFinite(start) || !Array.isArray(l.words)) continue;
    const ws = l.words.map((w) => ({ text: String(w.text ?? '').trim(), start: Number(w.start_ms) })).filter((w) => w.text && Number.isFinite(w.start));
    if (!ws.length) continue;
    const lineEnd = Number.isFinite(Number(l.end_ms)) ? Number(l.end_ms) : ws[ws.length - 1].start + 600;
    ws.forEach((w, i) => { w.end = i + 1 < ws.length ? ws[i + 1].start : Math.max(lineEnd, w.start + 300); });
    lines.push({ start: ws[0].start, end: ws[ws.length - 1].end, text: ws.map((w) => w.text).join(' '), words: ws });
  }
  lines.sort((a, b) => a.start - b.start);
  // Word-timed files sometimes leave out backing-vocal lines ("(Oh, oh, oh)"): add any line the
  // plain line-timed version has at a moment where no word-timed line starts.
  try {
    if (rec.syncedLyrics) {
      const extra = parseLrc(rec.syncedLyrics, durationSec).filter((x) => x.text && !lines.some((l) => Math.abs(l.start - x.start) < 1200));
      if (extra.length) { lines.push(...extra); lines.sort((a, b) => a.start - b.start); }
    }
  } catch (_) { /* keep the word-timed lines */ }
  return lines.length ? lines : null;
}

// Cover art URL (Apple's public iTunes Search)
async function fetchArt({ title, artist }) {
  try {
    const r = await getJson(`https://itunes.apple.com/search?media=music&entity=song&limit=10&term=${encodeURIComponent(`${clean(title)} ${artist}`)}`);
    const t = norm(title), a = norm(artist).split(' ')[0] || '';
    const hit = (r.results || []).find((x) => norm(x.trackName) === t && (!a || norm(x.artistName).includes(a))) || (r.results || []).find((x) => norm(x.trackName).startsWith(t));
    return hit && hit.artworkUrl100 ? hit.artworkUrl100.replace(/\/\d+x\d+bb\./, '/300x300bb.') : null;
  } catch { return null; }
}

async function fetchLyrics({ title, artist, album, durationSec }) {
  const q = (o) => new URLSearchParams(o).toString();
  try { const w = await fetchWordSynced({ title, artist, durationSec }); if (w) return w; } catch (_) { /* fall back to line timing */ }
  const attempts = [
    // Several versions of a song exist: take the most complete one (most non-empty lines, so backing vocals like "(Oh, oh, oh)" survive) whose length matches
    async () => {
      if (!durationSec) return null;
      const list = await getJson(`${BASE}/search?${q({ track_name: clean(title), artist_name: artist.split(/,|&/)[0].trim() })}`);
      if (!Array.isArray(list)) return null;
      const me = norm(artist).split(' ')[0] || '';
      const count = (x) => x.syncedLyrics.split('\n').filter((l) => /^\[\d/.test(l) && l.replace(/^(\[[^\]]*\]\s*)+/, '').trim()).length;
      const ok = list.filter((x) => x.syncedLyrics && Math.abs((x.duration || 0) - durationSec) <= 2 && norm(x.trackName) === norm(title) && (!me || norm(x.artistName).includes(me)));
      if (!ok.length) return null;
      ok.sort((a, b) => count(b) - count(a) || Math.abs(a.duration - durationSec) - Math.abs(b.duration - durationSec));
      return ok[0];
    },
    () => getJson(`${BASE}/get?${q({ track_name: title, artist_name: artist, album_name: album || '', duration: durationSec || '' })}`),
    () => getJson(`${BASE}/get?${q({ track_name: clean(title), artist_name: artist.split(/,|&/)[0].trim() })}`),
    async () => {
      const list = await getJson(`${BASE}/search?${q({ track_name: clean(title), artist_name: artist.split(/,|&/)[0].trim() })}`);
      if (!Array.isArray(list)) return null;
      const synced = list.filter((x) => x.syncedLyrics);
      if (!synced.length) return null;
      if (durationSec) synced.sort((a, b) => Math.abs(a.duration - durationSec) - Math.abs(b.duration - durationSec));
      return synced[0];
    },
  ];
  for (const attempt of attempts) {
    try {
      const res = await attempt();
      if (res && res.syncedLyrics) return parseLrc(res.syncedLyrics, durationSec);
    } catch (_) { /* try next */ }
  }
  return null;
}

// Parses "[mm:ss.xx] text" lines and spreads each line's time across its words
// (weighted by word length) since free sources only provide line timings.
function parseLrc(lrc, durationSec) {
  const lines = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const m = raw.match(/^((?:\[\d+:\d+(?:\.\d+)?\])+)\s*(.*)$/);
    if (!m) continue;
    const text = m[2].trim();
    for (const t of m[1].matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) {
      lines.push({ start: (parseInt(t[1], 10) * 60 + parseFloat(t[2])) * 1000, text });
    }
  }
  lines.sort((a, b) => a.start - b.start);
  const endOfSong = durationSec ? durationSec * 1000 : Infinity;
  // rough syllable count: vowel groups, silent trailing "e" ignored
  const syl = (w) => {
    const t = w.toLowerCase().replace(/[^a-z\u00c0-\u024f]/g, '');
    if (!t) return 1;
    const m = t.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy\u00c0-\u024f]+/g);
    return Math.max(1, m ? m.length : 1);
  };
  lines.forEach((l, i) => {
    const next = i + 1 < lines.length ? lines[i + 1].start : endOfSong;
    const words = l.text.split(/\s+/).filter(Boolean);
    // weight = syllables, plus a short breath after commas / line-final punctuation
    const wt = words.map((w, k) => syl(w) + (/[,;:\u2014-]$/.test(w) ? .45 : 0) + (/[.!?]$/.test(w) && k < words.length - 1 ? .8 : 0));
    const total = wt.reduce((n, x) => n + x, 0) || 1;
    // sing at a natural pace, but fill the real gap to the next line (don't stretch over long instrumentals)
    const gap = next - l.start;
    const span = Math.max(600, Math.min(gap * .94, Math.max(1800, total * 420)));
    l.end = l.start + span;
    let acc = l.start;
    l.words = words.map((w, k) => {
      const dur = (span * wt[k]) / total;
      const word = { text: w, start: acc, end: acc + dur };
      acc += dur;
      return word;
    });
  });
  return lines;
}

module.exports = { fetchLyrics, fetchArt, parseLrc };
