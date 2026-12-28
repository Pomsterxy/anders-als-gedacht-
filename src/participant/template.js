// Baut die eigenständige Teilnehmerdatei. Daten werden so eingebettet, dass sie nie als Code gelten.
export const PLACEHOLDER = '/*__AAG_PACKAGE__*/';

/** JSON für einen <script type="application/json">-Block: kein „<“, keine Zeilentrenner */
export const embedJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

export function participantHtml(template, pkg) {
  const at = template.indexOf(PLACEHOLDER);
  if (at < 0) throw new Error('Die Vorlage für Teilnehmerdateien fehlt.');
  return template.slice(0, at) + embedJson(pkg) + template.slice(at + PLACEHOLDER.length);
}
