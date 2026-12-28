# Anforderungsmatrix

Alle 48 Entscheidungen mit Umsetzung und Nachweis. Pfade gelten ab `src/`, wenn nichts anderes dasteht. Die Testkennungen (T01 bis T51) erklärt der [Prüfbericht](test-report.md).

| Nr. | Entscheidung | Umsetzung | Nachweis | Hinweis |
|---:|---|---|---|---|
| 1 | Profile und freie Themenmischung | core/config.js, host/setup.js | T02, generator „Alle Profile“ |  |
| 2 | Identisch, individuell, gemischt | questions/generator.js | T05, T06, T07 |  |
| 3 | Einladungslink, ersetzt durch persönliche Dateien | participant/template.js, host/dashboard.js | T09, T47 | **Abweichung wie im Auftrag vorgesehen:** kein Link, sondern HTML-Dateien |
| 4 | Ein gemeinsames Gerät | host/game.js | T25, flow |  |
| 5 | Beteiligungsmodi und Mischung | game/engine.js (Ratende) | T29, „Duell nur ab drei“ |  |
| 6 | Alle Antwortformate | ui/answer-input.js, core/schemas.js | T10, T12 |  |
| 7 | Keine Punkte | game/engine.js (summary) | T37 |  |
| 8 | Modularer Katalog mit Gewichten | questions/catalog/, questions/generator.js | T07, T40 |  |
| 9 | Integrierter Bestand und eigene Fragen, ohne KI | questions/, state/library-store.js | T13, T41, T47 |  |
| 10 | Fragenzahl frei | host/settings-form.js, questions/generator.js | T08 | 1 bis 200 je Person |
| 11 | Volle persönliche Kontrolle | participant/draft.js | T11, T13, T19 |  |
| 12 | Einfache Karten, bewusstes Aufdecken | host/game.js, game/engine.js | T26, T32 |  |
| 13 | Alle Reihenfolgen | game/engine.js (pickCard) | T29 |  |
| 14 | Fragevarianten als Module | game/cards.js | T27, T28, T30 |  |
| 15 | Auflösung je Fragetyp | host/game.js, design/game.css | render.test, T26 |  |
| 16 | Kompakte Organisation | host/dashboard.js | T16, T25, flow |  |
| 17 | Einmaliger Abend | host/context.js (deleteEvent) | T38, T50 |  |
| 18 | Lokal und offline | scripts/build.mjs | T01, T47 |  |
| 19 | Persönliche HTML-Dateien und Rückgabedatei | participant/ | T09, T10 |  |
| 20 | Verborgene Antworten | game/cards.js (cardView) | T25, T45 | Ausdrücklich keine Verschlüsselung |
| 21 | Eigenständiges Design | design/ | Sichtprüfung |  |
| 22 | Situationsabhängige Animation | design/game.css | T46, Sichtprüfung |  |
| 23 | Mehr als 1.000 Fragen | questions/catalog/ | T40 | 1.201 Fragen |
| 24 | Intensität und humorvolle Diskussionsfragen | core/config.js, game/cards.js | T11, „Persönliche Grenzen“ |  |
| 25 | Anschlussfragen und Begründungen | game/cards.js | T13, T26 | Impulse bei 116 Fragen, bewusst nicht überall |
| 26 | Gelegentliche Spontanrunden | game/engine.js | T27, T35 |  |
| 27 | Optionale Aktionskarten | game/engine.js (buildAction) | T31 |  |
| 28 | Schnellstart und Experten | host/setup.js, host/settings-form.js | T02 |  |
| 29 | Karten und Übersicht | participant/app.js | T10 |  |
| 30 | Dynamische Hilfe | game/cards.js (hint) | T26 |  |
| 31 | Alle Mischungen | game/engine.js | T29, T30 |  |
| 32 | Flexibles Ende | game/engine.js | T33, T36 |  |
| 33 | Nicht Vorbereitete und Nachimport | host/game.js (Pause) | T22, T34 |  |
| 34 | Neutraler Rückblick | game/engine.js, host/game.js | T37 |  |
| 35 | Flexible Teilnehmerzahl | state/event-store.js | T03, T49 | Mindestens zwei, geprüft bis 40 |
| 36 | Farbige Initialen | core/participants.js | T03, T04 |  |
| 37 | Zwei getrennte Anwendungen | scripts/build.mjs | T01, T10 |  |
| 38 | Vollständiger Importassistent | transfer/response-import.js, host/import-dialog.js | T16 bis T21 |  |
| 39 | Automatische und manuelle Sicherung | state/storage.js, transfer/backup.js | T14, T15, T39 |  |
| 40 | Professionelle Fragenverwaltung | host/library.js, state/library-store.js | T41, T42 |  |
| 41 | Generator und manuelle Kontrolle | questions/generator.js, state/event-store.js | T05 bis T08, „Manuelle Kontrolle“ |  |
| 42 | Name ANDERS ALS GEDACHT | ui/, host/home.js | flow |  |
| 43 | Dezente Geräusche | ui/audio.js | T46 | Klang nur technisch geprüft, nicht angehört |
| 44 | Kontextbezogene Steuerung | host/game.js | T29 (Spielmenü) |  |
| 45 | Gerätespezifisch optimiert | design/ | T44 | Echte Geräte nicht getestet |
| 46 | Ausweichkonzept | transfer/textform.js, host/main.js | T23, T24 | Textweg ohne Ersatzfragen und Themensperren |
| 47 | Eigene Fragen vorab und spontan | participant/app.js, host/game.js | T13, T27, T29 (Spielmenü) |  |
| 48 | Vollständig und modular | Gesamtes Projekt | Alle Tests |  |
