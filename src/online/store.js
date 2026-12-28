// Zugriff auf den Online-Speicher (Firestore über REST). Er bekommt nur verschlüsselte Inhalte zu sehen.
const BASE = `https://firestore.googleapis.com/v1/projects/${__ONLINE__}/databases/(default)/documents/runden`;
export class StoreError extends Error { constructor(kind) { super({ offline: 'Keine Verbindung. Prüfe dein Internet und versuch es noch einmal.', denied: 'Diese Runde nimmt keine Änderungen mehr an.', busy: 'Der Online-Speicher ist gerade überlastet. Versuch es später noch einmal.' }[kind] || 'Der Online-Speicher antwortet nicht richtig. Versuch es später noch einmal.'); this.kind = kind; } }

async function call(path, { method = 'GET', body } = {}) {
  let r;
  const stop = new AbortController(); const timer = setTimeout(() => stop.abort(), 15000);
  try {
    r = await fetch(BASE + path, { method, signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}) });
    if (r.ok) return await r.json();
  } catch { throw new StoreError('offline'); } finally { clearTimeout(timer); }
  if (r.status === 404 && method !== 'POST') return null;
  throw new StoreError({ 400: 'denied', 403: 'denied', 409: 'denied', 429: 'busy' }[r.status] || 'broken');
}
const pack = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }])) });
const unpack = (doc) => doc && Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, 'integerValue' in v ? Number(v.integerValue) : v.stringValue ?? v.booleanValue]));

export const createRound = (id, data) => call(`?documentId=${id}`, { method: 'POST', body: pack(data) });
export const readRound = async (id) => unpack(await call(`/${id}`));
export const updateRound = (id, data) => call(`/${id}?currentDocument.exists=true`, { method: 'PATCH', body: pack(data) });
export const deleteRound = (id) => call(`/${id}`, { method: 'DELETE' });
export const sendAnswer = (id, answerId, data) => call(`/${id}/antworten?documentId=${answerId}`, { method: 'POST', body: pack(data) });
export const deleteAnswer = (id, answerId) => call(`/${id}/antworten/${answerId}`, { method: 'DELETE' });
export async function listAnswers(id, { slotsOnly = false } = {}) {
  const all = []; let token = '';
  for (let page = 0; page < 20; page += 1) {
    const r = await call(`/${id}/antworten?pageSize=100${slotsOnly ? '&mask.fieldPaths=slot' : ''}${token && `&pageToken=${encodeURIComponent(token)}`}`);
    for (const d of r?.documents || []) all.push({ id: d.name.split('/').pop(), at: d.createTime || '', ...unpack(d) });
    token = r?.nextPageToken || '';
    if (!token) break;
  }
  return all.sort((a, b) => a.at.localeCompare(b.at));
}
