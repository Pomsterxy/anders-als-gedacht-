// Verschlüsselung der Online-Übergabe mit der Web Crypto API des Browsers.
// Fragebögen: Schlüssel steckt im Gruppenlink hinter „#“. Antworten: nur das Gastgebergerät kann sie öffnen.
const te = new TextEncoder(); const td = new TextDecoder('utf-8', { fatal: true });
const subtle = () => globalThis.crypto.subtle;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz234567ABC';
export const randomCode = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => ALPHABET[x % 32]).join('');
const toBase64 = (bytes) => { let s = ''; for (const x of new Uint8Array(bytes)) s += String.fromCharCode(x); return btoa(s); };
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0)); let at = 0; for (const p of parts) { out.set(new Uint8Array(p), at); at += p.byteLength; } return out; };
export async function sha256(text) { return [...new Uint8Array(await subtle().digest('SHA-256', te.encode(text)))].map((x) => x.toString(16).padStart(2, '0')).join(''); }

const aesFrom = async (material) => subtle().importKey('raw', await subtle().digest('SHA-256', material), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function seal(key, value, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return join(iv, await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(context) }, key, te.encode(JSON.stringify(value))));
}
async function unseal(key, bytes, context) {
  return JSON.parse(td.decode(await subtle().decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: te.encode(context) }, key, bytes.slice(12))));
}

export const sealRound = async (secret, id, value) => toBase64(await seal(await aesFrom(te.encode(secret)), value, `runde:${id}`));
export const openRound = async (secret, id, box) => unseal(await aesFrom(te.encode(secret)), fromBase64(box), `runde:${id}`);

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
export async function createKeys() {
  const pair = await subtle().generateKey(CURVE, true, ['deriveBits']);
  const { kty, crv, x, y, d } = await subtle().exportKey('jwk', pair.privateKey);
  return { priv: { kty, crv, x, y, d }, pub: toBase64(await subtle().exportKey('raw', pair.publicKey)) };
}
const PUBLIC_BYTES = 65;
const sharedKey = async (priv, pub, ephemeral) => aesFrom(join(await subtle().deriveBits({ name: 'ECDH', public: pub }, priv, 256), ephemeral));

/** Jede Abgabe bekommt ein eigenes Einmal-Schlüsselpaar */
export async function sealAnswer(pub, context, value) {
  const host = await subtle().importKey('raw', fromBase64(pub), CURVE, false, []);
  const once = await subtle().generateKey(CURVE, true, ['deriveBits']);
  const raw = await subtle().exportKey('raw', once.publicKey);
  return toBase64(join(raw, await seal(await sharedKey(once.privateKey, host, raw), value, context)));
}
export async function openAnswer(priv, context, box) {
  const bytes = fromBase64(box); const raw = bytes.slice(0, PUBLIC_BYTES);
  const key = await subtle().importKey('jwk', priv, CURVE, false, ['deriveBits']);
  return unseal(await sharedKey(key, await subtle().importKey('raw', raw, CURVE, false, []), raw), bytes.slice(PUBLIC_BYTES), context);
}
