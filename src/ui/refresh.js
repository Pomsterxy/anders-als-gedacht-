// Ein Gerät kann noch eine ältere Fassung der App gespeichert haben, während der Link schon von einer neueren stammt.
// Die Seite selbst darf keine Verbindungen aufbauen; das Nachladen übernimmt der Service Worker.
const FLAG = 'aag:frisch';
function askWorker() {
  if (!__WEB__) return Promise.resolve(true);
  return new Promise((done) => {
    const worker = navigator.serviceWorker?.controller; if (!worker) { done(true); return; }
    const { port1, port2 } = new MessageChannel(); port1.onmessage = (e) => done(e.data === true);
    // Ältere Service Worker antworten nicht; dann genügt normales Neuladen
    setTimeout(() => done(true), 6000); worker.postMessage('aag:frisch', [port2]);
  });
}
/** Beim ersten Fehlschlag eines Links von selbst neu laden; false: Meldung zeigen */
export async function retryOnce(mark) {
  if (!__WEB__) return false;
  try { if (sessionStorage.getItem(FLAG) === mark) return false; sessionStorage.setItem(FLAG, mark); } catch { return false; }
  if (!(await askWorker())) return false;
  location.reload(); return true;
}
export async function loadNewest() { if (__WEB__) await askWorker(); location.reload(); }
