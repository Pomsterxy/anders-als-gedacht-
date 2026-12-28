// Lokaler Speicher mit festem Namensraum und ehrlicher Statusmeldung.
const NAMESPACE = 'aag:v1:';

export function createStorage(backend = () => globalThis.localStorage) {
  let area = null;
  let status = 'unavailable'; // saved | unsaved | unavailable | full
  const listeners = new Set();
  const set = (s) => { if (s !== status) { status = s; listeners.forEach((l) => l(s)); } };
  try {
    area = backend();
    const probe = `${NAMESPACE}probe`;
    area.setItem(probe, '1');
    if (area.getItem(probe) !== '1') throw new Error('probe');
    area.removeItem(probe);
    status = 'saved';
  } catch { area = null; }
  return {
    get available() { return Boolean(area); },
    get status() { return status; },
    onStatus(l) { listeners.add(l); return () => listeners.delete(l); },
    markUnsaved() { if (area) set('unsaved'); },
    /** Rückgabe: { value } oder { corrupt: true } oder {} */
    read(key) {
      if (!area) return {};
      try {
        const raw = area.getItem(NAMESPACE + key);
        if (raw === null) return {};
        try { return { value: JSON.parse(raw) }; } catch { return { corrupt: true }; }
      } catch { return {}; }
    },
    write(key, value) {
      if (!area) { set('unavailable'); return false; }
      try { area.setItem(NAMESPACE + key, JSON.stringify(value)); set('saved'); return true; } catch { set('full'); return false; }
    },
    remove(key) { try { area?.removeItem(NAMESPACE + key); return true; } catch { return false; } },
    keys(prefix = '') {
      const out = [];
      try { for (let i = 0; i < (area?.length || 0); i++) { const k = area.key(i); if (k?.startsWith(NAMESPACE + prefix)) out.push(k.slice(NAMESPACE.length)); } } catch { /* nicht lesbar */ }
      return out;
    },
    fullKey: (key) => NAMESPACE + key,
  };
}
