// Kurze, lokal erzeugte Geräusche ohne Melodie. Startet erst nach einer Bedienung.
let ctx = null;
let enabled = true;
export const setSound = (on) => { enabled = on; };
export function play(kind) {
  if (!enabled) return;
  try {
    ctx ||= new (globalThis.AudioContext || globalThis.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    const [length, from, to, vol] = { card: [0.09, 900, 2600, 0.05], reveal: [0.24, 500, 3800, 0.08], special: [0.34, 300, 5200, 0.07] }[kind];
    // Gefiltertes Rauschen: klingt nach Karte, nicht nach Musik
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
    const source = ctx.createBufferSource(); source.buffer = buffer;
    const filter = ctx.createBiquadFilter(); filter.type = 'bandpass'; filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(from, t); filter.frequency.exponentialRampToValueAtTime(to, t + length);
    const gain = ctx.createGain(); gain.gain.value = vol * 3;
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start(t);
  } catch { /* Ohne Ton bleibt alles vollständig nutzbar */ }
}
