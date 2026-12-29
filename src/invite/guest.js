// Seite hinter dem Gruppenlink: Namen antippen, dann der eigene Fragebogen. Alles steckt im Link, geladen wird nichts.
import { h, mount, focusHeading } from '../ui/dom.js';
import { icon, logoMark } from '../ui/icons.js';
import { button } from '../ui/components.js';
import { loadNewest, retryOnce } from '../ui/refresh.js';
import { builtinCatalog, CATEGORY_NAMES } from '../questions/builtin-catalog.js';
import { createParticipantApp } from '../participant/app.js';
import { digest } from '../core/utils.js';
import { readGroup, sealedUrl } from './group.js';

export async function openGuest(root, link, storage) {
  const page = (title, ...content) => { document.title = `${title} · ANDERS ALS GEDACHT`; mount(root, h('main', { class: 'page narrow link-page' }, logoMark(64), h('h1', null, title), ...content)); focusHeading(root); };
  let group;
  try { group = readGroup(link, builtinCatalog().questions, CATEGORY_NAMES); } catch (e) {
    page('Einen Moment …', h('p', null, 'Die neueste Fassung wird geladen.'));
    if (!(await retryOnce(digest(link.code)))) page('Der Link lässt sich nicht öffnen', h('p', null, e.message), button('Neu laden', loadNewest, { kind: 'primary' }));
    return;
  }
  // Merken, wer auf diesem Gerät antwortet, damit derselbe Link gleich weitermacht
  const memo = `gast:${digest(group.pub)}`;
  const start = (pkg) => {
    storage.write(memo, { packageId: pkg.packageId });
    document.title = `${pkg.eventName} · Fragebogen für ${pkg.participantName}`;
    createParticipantApp(root, pkg, { storage, mode: 'link', seal: (answer) => sealedUrl(group.pub, answer), onSwitch: () => { storage.remove(memo); location.reload(); } });
    focusHeading(root);
  };
  const known = group.people.find((p) => p.packageId === storage.read(memo).value?.packageId);
  if (known) { start(known); return; }
  page('Wer bist du?', h('p', { class: 'lead' }, `Tippe auf deinen Namen, dann beginnen deine Fragen für „${group.name}“. Am Ende schickst du deine Antworten in eure Gruppe.`),
    h('ul', { class: 'who' }, group.people.map((p, i) => h('li', null, h('button', { type: 'button', key: `who-${i}`, onClick: () => start(p) }, h('strong', null, p.participantName), icon('next', 20))))));
}
