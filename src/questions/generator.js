// Regelbasierter Fragengenerator: filtert, gewichtet, verteilt. Keine KI, kein Netzwerk.
import { clone, createRng, digest, largestRemainder, uid } from '../core/utils.js';
import { inOrder } from './rotation.js';

export function filterPool(questions, config, playerCount) {
  const blocked = new Set(config.excludedSubs || []);
  return questions.filter((q) => q.active && q.context !== 'spontaneous'
    && q.intensity >= config.minIntensity && q.intensity <= config.maxIntensity
    && (config.categoryWeights[q.category] || 0) > 0
    && !blocked.has(`${q.category}/${q.subcategory}`)
    && config.formats[q.answerType] !== false
    && (q.answerType !== 'person' || playerCount >= 3));
}

/** Kaufmännische Rundung des gemeinsamen Anteils */
export function sharedCount(config) {
  if (config.distribution === 'identical') return config.count;
  if (config.distribution === 'individual') return 0;
  return Math.floor((config.count * config.sharedPct) / 100 + 0.5);
}

/** Prüft ohne Seiteneffekt, ob der Umfang erreichbar ist. */
export function checkFeasibility(questions, config, playerCount) {
  const pool = filterPool(questions, config, playerCount);
  const themes = new Set(pool.map((q) => q.semanticGroup)).size;
  const shared = sharedCount(config);
  const ideal = shared + (config.count - shared) * Math.max(1, playerCount);
  const issues = [];
  if (!Object.values(config.categoryWeights).some((w) => w > 0)) issues.push({ level: 'error', text: 'Alle Themen stehen auf 0. Gib mindestens einem Thema ein Gewicht.' });
  else if (!themes) issues.push({ level: 'error', text: 'Zu diesen Einstellungen passt keine einzige Frage. Erweitere Themen, Antwortformate oder den Intensitätsrahmen.' });
  else if (themes < config.count) issues.push({ level: 'error', text: `Es passen nur ${themes} Fragen, gewünscht sind ${config.count} pro Person. Wähle weniger Fragen oder mehr Themen.` });
  else if (themes < ideal) issues.push({ level: 'warn', text: `Für völlig unterschiedliche Fragen bräuchte es ${ideal}, verfügbar sind ${themes}. Einige individuelle Fragen kommen deshalb bei mehreren Personen vor.` });
  else if (themes < ideal + config.count * 0.6 * playerCount) issues.push({ level: 'info', text: 'Der Umfang reicht. Ersatzfragen können sich zwischen Personen überschneiden.' });
  return { pool: pool.length, themes, shared, ideal, issues, ok: !issues.some((i) => i.level === 'error') };
}

/**
 * Wählt count Fragen nach Kategoriegewichten, ohne Themen-Dubletten, mit Formatvielfalt.
 * usage: wie oft eine Frage schon an andere vergeben wurde (niedrig = bevorzugt).
 */
function pickQuestions(pool, count, config, rng, takenGroups, usage = new Map()) {
  const picked = [];
  const groups = new Set(takenGroups);
  const typeCount = {};
  const byCategory = {};
  for (const q of rng.shuffle(pool)) (byCategory[q.category] ||= []).push(q);
  const takeFrom = (category) => {
    let best = null;
    let bestScore = Infinity;
    for (const q of byCategory[category] || []) {
      if (groups.has(q.semanticGroup)) continue;
      const score = (usage.get(q.id) || 0) * 100 + (typeCount[q.answerType] || 0) * (q.answerType === 'text' ? 0.5 : 1);
      if (score < bestScore) { best = q; bestScore = score; }
    }
    if (!best) return false;
    picked.push(best);
    groups.add(best.semanticGroup);
    typeCount[best.answerType] = (typeCount[best.answerType] || 0) + 1;
    return true;
  };
  const active = Object.fromEntries(Object.entries(config.categoryWeights).filter(([c, w]) => w > 0 && byCategory[c]?.length));
  const quota = largestRemainder(count, active);
  for (const [category, n] of Object.entries(quota)) for (let i = 0; i < n; i++) if (!takeFrom(category)) break;
  // Reicht eine Kategorie nicht, wird innerhalb der erlaubten Kategorien aufgefüllt.
  const open = { ...active };
  while (picked.length < count && Object.keys(open).length) {
    const category = rng.weighted(Object.entries(open));
    if (!takeFrom(category)) delete open[category];
  }
  return rng.shuffle(picked);
}

export const questionKey = (q) => `${q.id}@${q.revision}#${digest(q)}`;

/** Unveränderlicher, versendbarer Auszug einer Frage */
export function snapshot(q) {
  const { active, origin, versions, favorite, ...rest } = clone(q);
  return { ...rest, active: true, origin: origin || 'built_in' };
}

/**
 * Erzeugt Pakete für targets. Bestehende Pakete anderer Personen bleiben unberührt,
 * ihre gemeinsamen Fragen werden bei Nachzüglern wiederverwendet.
 */
export function generateAssignments({ questions, participants, targets, config, seed, existing = [], rotation = null }) {
  const rng = createRng(seed);
  const pool = filterPool(questions, config, participants.length);
  const wanted = sharedCount(config);
  const byKeyId = new Map(questions.map((q) => [q.id, q]));
  const usage = new Map();
  for (const a of existing) for (const q of a.items) usage.set(q.id, (usage.get(q.id) || 0) + 1);

  // Mit Rotation stammen die Hauptfragen aus dem nächsten Stück jedes Themas, Ersatzfragen aus der entfernten Hälfte.
  // Reicht das Stück nicht, wird es schrittweise größer, zuletzt ist es der ganze Pool.
  let front = []; let back = null;
  const pick = (part, all, count, groups, used) => {
    let out = [];
    for (const list of [...(part || []), all]) { if (out.length < count) out = [...out, ...pickQuestions(list, count - out.length, config, rng, new Set([...groups, ...out.map((q) => q.semanticGroup)]), used)]; }
    return out;
  };
  const cutPool = (missing) => {
    if (!rotation) return;
    const byCat = {}; for (const q of pool) (byCat[q.category] ||= []).push(q);
    const weights = Object.fromEntries(Object.entries(config.categoryWeights).filter(([c, w]) => w > 0 && byCat[c]));
    const together = largestRemainder(missing, weights); const own = largestRemainder(config.count - wanted, weights);
    front = [1.15, 1.5, 2, 3].map(() => []); back = [];
    for (const [c, list] of Object.entries(byCat)) {
      const need = (together[c] || 0) + (own[c] || 0) * targets.length; const size = need && Math.ceil(need * 1.15) + 1; const cut = (f) => need && Math.ceil(need * f) + 1;
      const order = inOrder(list, rotation[c] ?? 0); [1.15, 1.5, 2, 3].forEach((f, i) => front[i].push(...order.slice(0, cut(f)))); back.push(...order.slice(Math.max(size, Math.floor(order.length / 2))));
    }
  };

  // Gemeinsame Fragen: aus vorhandenen Paketen übernehmen, sonst neu wählen
  const allowed = new Set(pool.map((q) => q.id));
  let shared = [];
  if (existing.length) shared = existing[0].items.filter((q) => q.shared && allowed.has(q.id)).map((q) => q.snapshot).slice(0, wanted);
  cutPool(wanted - shared.length);
  if (shared.length < wanted) {
    const groups = new Set(shared.map((q) => q.semanticGroup));
    shared = [...shared, ...pick(front, pool, wanted - shared.length, groups)];
  }
  const sharedIds = new Set(shared.map((q) => q.id));
  const sharedGroups = new Set(shared.map((q) => q.semanticGroup));
  const individualPool = pool.filter((q) => !sharedIds.has(q.id));
  if (rotation) { front = front.map((l) => l.filter((q) => !sharedIds.has(q.id))); back = back.filter((q) => !sharedIds.has(q.id)); }

  const report = { shortages: [], overlaps: 0, shared: shared.length, pool: pool.length, reserveShort: [] };
  const packages = [];
  for (const person of targets) {
    const own = pick(front, individualPool, config.count - shared.length, sharedGroups, usage);
    report.overlaps += own.filter((q) => usage.get(q.id)).length;
    for (const q of own) usage.set(q.id, (usage.get(q.id) || 0) + 1);
    const list = rng.shuffle([...shared.map((q) => ({ q, shared: true })), ...own.map((q) => ({ q, shared: false }))]);
    if (list.length < config.count) report.shortages.push({ participantId: person.id, got: list.length, wanted: config.count });
    packages.push({ person, list });
  }
  // Ersatzfragen erst nach allen Hauptfragen, damit sie deren Vielfalt nicht schmälern
  for (const pack of packages) {
    const groups = new Set(pack.list.map((x) => x.q.semanticGroup));
    const size = Math.min(60, Math.max(6, Math.ceil(config.count * 0.8)));
    const low = pick(back && [back.filter((q) => q.intensity === config.minIntensity)], individualPool.filter((q) => q.intensity === config.minIntensity), Math.ceil(size / 2), groups, usage);
    for (const q of low) groups.add(q.semanticGroup);
    const rest = pick(back && [back], individualPool, size - low.length, groups, usage);
    pack.replacements = [...low, ...rest];
    for (const q of pack.replacements) usage.set(q.id, (usage.get(q.id) || 0) + 1);
    if (pack.replacements.length < Math.min(3, config.count)) report.reserveShort.push(pack.person.id);
  }
  const instance = (q, isShared) => ({ instanceId: uid('inst'), shared: Boolean(isShared), q: snapshot(byKeyId.get(q.id) && !isShared ? byKeyId.get(q.id) : q) });
  return {
    report,
    assignments: packages.map((p) => ({
      participantId: p.person.id,
      packageId: uid('pkg'),
      revision: 1,
      questions: p.list.map((x) => instance(x.q, x.shared)),
      replacements: p.replacements.map((q) => instance(q, false)),
    })),
  };
}
