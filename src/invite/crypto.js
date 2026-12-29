// Verschlüsselt Antworten mit der Web Crypto API so, dass nur das Gerät der gastgebenden Person sie öffnen kann.
// Der öffentliche Schlüssel steckt in der Einladung, der private verlässt dieses Gerät nur in einer Sicherung.
const te = new TextEncoder(); const td = new TextDecoder('utf-8', { fatal: true });
const subtle = () => globalThis.crypto.subtle;
const toBase64 = (bytes) => { let s = ''; for (const x of new Uint8Array(bytes)) s += String.fromCharCode(x); return btoa(s); };
const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0)); let at = 0; for (const p of parts) { out.set(new Uint8Array(p), at); at += p.byteLength; } return out; };

const aesFrom = async (material) => subtle().importKey('raw', await subtle().digest('SHA-256', material), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function unseal(key, bytes, context) {
  return JSON.parse(td.decode(await subtle().decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: te.encode(context) }, key, bytes.slice(12))));
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
export async function createKeys() {
  const pair = await subtle().generateKey(CURVE, true, ['deriveBits']);
  const { kty, crv, x, y, d } = await subtle().exportKey('jwk', pair.privateKey);
  return { priv: { kty, crv, x, y, d }, pub: toBase64(await subtle().exportKey('raw', pair.publicKey)) };
}
const PUBLIC_BYTES = 65;
const sharedKey = async (priv, pub, ephemeral) => aesFrom(join(await subtle().deriveBits({ name: 'ECDH', public: pub }, priv, 256), ephemeral));

/* Punkte der Kurve P-256 auf 33 statt 65 Byte kürzen und wieder ergänzen. Es geht nur um öffentliche Werte. */
const P = 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n; const B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;
const toBig = (bytes) => BigInt(`0x${[...bytes].map((x) => x.toString(16).padStart(2, '0')).join('')}`);
export const SHORT_KEY = 33;
export const shortKey = (pub) => { const raw = fromBase64(pub); return join(Uint8Array.of(2 + (raw[64] & 1)), raw.slice(1, 33)); };
export function longKey(short) {
  const x = toBig(short.slice(1)); const square = (((x * x - 3n) * x + B) % P + P) % P;
  let y = 1n; let base = square; for (let e = (P + 1n) / 4n; e; e >>= 1n) { if (e & 1n) y = y * base % P; base = base * base % P; }
  if (short.length !== SHORT_KEY || x >= P || ![2, 3].includes(short[0]) || y * y % P !== square) throw new Error('Ungültiger Schlüssel');
  if (Number(y & 1n) !== short[0] - 2) y = P - y;
  return toBase64(join(Uint8Array.of(4), short.slice(1), Uint8Array.from(y.toString(16).padStart(64, '0').match(/../g), (h) => parseInt(h, 16))));
}

/** Jede Abgabe hat ein eigenes Einmal-Schlüsselpaar und damit einen eigenen Schlüssel, deshalb genügt ein fester Startwert. */
const single = (context) => ({ name: 'AES-GCM', iv: new Uint8Array(12), additionalData: te.encode(context) });
export async function sealAnswer(pub, context, value) {
  const host = await subtle().importKey('raw', fromBase64(pub), CURVE, false, []);
  const once = await subtle().generateKey(CURVE, true, ['deriveBits']); const raw = await subtle().exportKey('raw', once.publicKey);
  return join(shortKey(toBase64(raw)), await subtle().encrypt(single(context), await sharedKey(once.privateKey, host, raw), te.encode(JSON.stringify(value))));
}
const mine = (priv) => subtle().importKey('jwk', priv, CURVE, false, ['deriveBits']);
export async function openAnswer(priv, context, bytes) {
  const raw = fromBase64(longKey(bytes.slice(0, SHORT_KEY)));
  const key = await sharedKey(await mine(priv), await subtle().importKey('raw', raw, CURVE, false, []), raw);
  return JSON.parse(td.decode(await subtle().decrypt(single(context), key, bytes.slice(SHORT_KEY))));
}
/** Antworten, die vor der Kürzung der Links verschickt wurden */
export async function openOldAnswer(priv, context, bytes) {
  const raw = bytes.slice(0, PUBLIC_BYTES);
  return unseal(await sharedKey(await mine(priv), await subtle().importKey('raw', raw, CURVE, false, []), raw), bytes.slice(PUBLIC_BYTES), context);
}
