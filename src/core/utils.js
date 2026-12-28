// Kleine, seiteneffektfreie Helfer ohne DOM-Bezug.

export const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Kollisionsarme ID; nutzt sichere Zufallswerte, sofern der Browser sie anbietet. */
export function uid(prefix) {
  const bytes = new Uint8Array(12);
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else {
    // Fallback: Zeit + mehrfach gemischter Pseudozufall (nur für Eindeutigkeit, nicht für Sicherheit)
    let seed = Date.now() ^ Math.floor((globalThis.performance?.now?.() ?? 0) * 1000);
    for (let i = 0; i < bytes.length; i++) {
      seed = Math.imul(seed ^ (seed >>> 15), 2246822519) + Math.floor(Math.random() * 2 ** 32);
      bytes[i] = (seed >>> ((i % 4) * 8)) & 255;
    }
  }
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** 53-Bit-Prüfsumme (cyrb53). Erkennt Beschädigungen und Dubletten, ist KEINE Kryptografie. */
export function checksum(text, seed = 0) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** JSON mit sortierten Schlüsseln, damit gleiche Inhalte gleiche Prüfsummen ergeben. */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v === undefined ? null : v)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
export const digest = (value) => checksum(canonical(value));

/** Reproduzierbarer Zufall: Zustand ist eine einzelne speicherbare Zahl. */
export function createRng(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (max) => Math.floor(next() * max),
    pick: (list) => list[Math.floor(next() * list.length)],
    shuffle(list) {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    /** entries: [wert, gewicht][] – liefert undefined, wenn kein positives Gewicht existiert. */
    weighted(entries) {
      const valid = entries.filter(([, w]) => w > 0);
      const total = valid.reduce((s, [, w]) => s + w, 0);
      if (!total) return undefined;
      let r = next() * total;
      for (const [v, w] of valid) { r -= w; if (r < 0) return v; }
      return valid[valid.length - 1][0];
    },
    get state() { return state; },
  };
}
export const randomSeed = () => {
  const a = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) { globalThis.crypto.getRandomValues(a); return a[0]; }
  return Math.floor(Math.random() * 2 ** 32);
};

/** Verteilt total nach Gewichten ganzzahlig (Verfahren der größten Reste). */
export function largestRemainder(total, weights) {
  const sum = Object.values(weights).reduce((s, w) => s + Math.max(0, w), 0);
  const result = {};
  if (!sum) return result;
  const rest = [];
  let used = 0;
  for (const [key, w] of Object.entries(weights)) {
    if (w <= 0) continue;
    const exact = (total * w) / sum;
    result[key] = Math.floor(exact);
    used += result[key];
    rest.push([key, exact - result[key]]);
  }
  rest.sort((a, b) => b[1] - a[1]);
  for (let i = 0; used < total; i++, used++) result[rest[i % rest.length][0]] += 1;
  return result;
}

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

export function normalizeText(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Dateinamenteil ohne problematische Zeichen */
export function fileSlug(text, fallback = 'Datei') {
  const map = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss' };
  const s = String(text).replace(/[äöüÄÖÜß]/g, (c) => map[c]).normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return s || fallback;
}

export function formatDate(iso, withTime = false) {
  if (!iso) return '–';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '–';
  const p = (n) => String(n).padStart(2, '0');
  const day = `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
  return withTime ? `${day}, ${p(d.getHours())}:${p(d.getMinutes())} Uhr` : day;
}

export function formatDuration(ms) {
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'unter 1 Minute';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} Std. ${m} Min.` : `${m} Min.`;
}
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
