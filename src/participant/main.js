// Einstieg der eigenständigen Teilnehmerdatei
import { createParticipantApp } from './app.js';
import { createStorage } from '../state/storage.js';
const pkg = JSON.parse(document.getElementById('aag-package').textContent);
document.title = `${pkg.eventName} · Fragebogen für ${pkg.participantName}`;
createParticipantApp(document.getElementById('app'), pkg, { storage: createStorage() });
