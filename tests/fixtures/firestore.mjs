// Online-Speicher für Tests. Mit AAG_FIRESTORE=http://127.0.0.1:8085 läuft alles gegen den echten Firestore-Emulator
// samt online/firestore.rules, sonst gegen diesen Nachbau derselben Regeln.
import { createHash } from 'node:crypto';
const native = globalThis.fetch;
const REAL = process.env.AAG_FIRESTORE;
const sha = (t) => createHash('sha256').update(t).digest('hex');
export function createStore() {
  const rounds = new Map(); const seen = []; let down = false; let clock = 0;
  const read = (f) => Object.fromEntries(Object.entries(f || {}).map(([k, v]) => [k, 'integerValue' in v ? Number(v.integerValue) : Object.values(v)[0]]));
  const ok = (d) => typeof d.box === 'string' && d.box.length < 700000 && d.owner?.length === 64 && typeof d.proof === 'string' && Number.isInteger(d.n) && typeof d.closed === 'boolean' && Object.keys(d).length === 5;
  const deny = [403, { error: { status: 'PERMISSION_DENIED' } }]; const none = [404, { error: { status: 'NOT_FOUND' } }];
  function fake(method, url, body) {
    const u = new URL(url); const [id, sub, aid] = u.pathname.split('/runden')[1].split('/').filter(Boolean); const doc = read(body?.fields); const q = u.searchParams;
    if (!sub) {
      if (method === 'POST') { const n = q.get('documentId'); if (rounds.has(n)) return [409, {}]; if (n?.length !== 24 || !ok(doc) || doc.n !== 1 || doc.closed) return deny; rounds.set(n, { doc: body.fields, answers: new Map() }); return [200, {}]; }
      const r = rounds.get(id); const old = r && read(r.doc);
      if (method === 'GET') return id ? (r ? [200, { name: `x/${id}`, fields: r.doc }] : none) : deny;
      if (method === 'PATCH') { if (!r) return none; if (!ok(doc) || old.closed || doc.n !== old.n + 1 || sha(doc.proof) !== old.owner) return deny; r.doc = body.fields; return [200, {}]; }
      if (method === 'DELETE') { if (!old?.closed) return deny; rounds.delete(id); return [200, {}]; }
    }
    const r = rounds.get(id); const open = r && !read(r.doc).closed;
    if (method === 'POST') { const n = q.get('documentId'); if (!open || n?.length !== 24 || r.answers.has(n) || typeof doc.box !== 'string' || doc.slot?.length !== 16 || Object.keys(doc).length !== 2) return deny; clock += 1; r.answers.set(n, { name: `x/${n}`, fields: body.fields, createTime: new Date(1e12 + clock * 1000).toISOString() }); return [200, {}]; }
    if (method === 'GET') return [200, r?.answers.size ? { documents: [...r.answers.values()] } : {}];
    if (method === 'DELETE') { if (!r || open) return deny; r.answers.delete(aid); return [200, {}]; }
    return deny;
  }
  async function handle(method, url, text) {
    seen.push({ method, url, text: text || '' });
    if (down) return null;
    if (!REAL) return fake(method, url, text ? JSON.parse(text) : null);
    const r = await native(url.replace('https://firestore.googleapis.com', REAL), { method, ...(text ? { body: text, headers: { 'content-type': 'application/json' } } : {}) });
    return [r.status, await r.json()];
  }
  return {
    seen, real: Boolean(REAL), setDown(v) { down = v; },
    /** Leitet die Anfragen eines Browser-Kontexts hierher */
    attach: (context) => context.route('https://firestore.googleapis.com/**', async (route) => {
      const q = route.request(); const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': '*' };
      if (q.method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return; }
      const r = await handle(q.method(), q.url(), q.postData());
      if (!r) { await route.abort('internetdisconnected'); return; }
      await route.fulfill({ status: r[0], headers, contentType: 'application/json', body: JSON.stringify(r[1]) });
    }),
    /** Ersetzt fetch in Node */
    fetch: async (url, o = {}) => { const r = await handle(o.method || 'GET', String(url), o.body); if (!r) throw new TypeError('offline'); return { ok: r[0] < 300, status: r[0], json: async () => r[1] }; },
  };
}
