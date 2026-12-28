// Bildschirm während des Spiels anlassen. Fehlt die Funktion, bleibt alles beim Alten.
let wanted = false; let lock = null; let asking = false;
async function sync() {
  if (asking) return;
  if (!wanted) { const old = lock; lock = null; old?.release().catch(() => {}); return; }
  if (lock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  asking = true;
  try { const mine = await navigator.wakeLock.request('screen'); lock = mine; mine.addEventListener('release', () => { if (lock === mine) lock = null; }); } catch { /* zum Beispiel im Stromsparmodus */ }
  asking = false;
  if (!wanted) sync();
}
export function keepAwake(on) { wanted = on; sync(); }
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', sync);
