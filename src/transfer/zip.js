// Minimaler ZIP-Schreiber (Methode „store“, UTF-8-Namen), ohne Fremdbibliothek.
const table = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = table[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** files: [{ name, text }] → Uint8Array */
export function createZip(files, date = new Date()) {
  const enc = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const chunks = [];
  const central = [];
  let offset = 0;
  const push = (list, arr) => { list.push(arr); return arr.length; };
  const header = (sig, fields) => {
    const size = 4 + fields.reduce((s, [n]) => s + n, 0);
    const buf = new Uint8Array(size); const v = new DataView(buf.buffer);
    v.setUint32(0, sig, true); let p = 4;
    for (const [n, val] of fields) { if (n === 2) v.setUint16(p, val, true); else v.setUint32(p, val, true); p += n; }
    return buf;
  };
  for (const f of files) {
    const name = enc.encode(f.name); const data = enc.encode(f.text); const crc = crc32(data);
    const common = [[2, 20], [2, 0x0800], [2, 0], [2, time], [2, day], [4, crc], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    const start = offset;
    offset += push(chunks, header(0x04034b50, common)) + push(chunks, name) + push(chunks, data);
    central.push(header(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, start]]), name);
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = header(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]]);
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0; for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}
