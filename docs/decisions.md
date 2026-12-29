# Entscheidungen und Annahmen

| Thema | Entscheidung | Grund |
|---|---|---|
| Einladungslink | Ersetzt durch persönliche HTML-Dateien | Entscheidung 3 wurde durch 18 und 19 abgelöst |
| Technik | JavaScript ohne Framework, esbuild nur für den Build | Eine kleine, dauerhaft lauffähige Datei |
| Speicher | `localStorage` | Unter `file://` einfacher und verlässlicher als IndexedDB |
| Knopf „Nächste Karte“ | Statt „Nächste Frage“ | Aktionskarten sind keine Fragen |
| „Wer war das?“ | Frage und Antwort stehen von Anfang an da, nur der Name fehlt | Viele Antworten sind ohne Frage unverständlich |
| Anonyme Runden | Eigene Zustimmung nötig, keine Angabe zählt als Nein. Ab drei Personen und zwei Zustimmungen | Sonst wäre die Antwort sofort zuzuordnen |
| Persönliche Grenze | Steht in der Antwortdatei und wirkt still auf Spontankarten. Ohne Rückgabe gilt höchstens Stufe 2 | Die Grenze soll auch im Spiel gelten. Der Fragebogen weist darauf hin |
| Nicht Freigegebenes | Verlässt das Gerät nicht | Datensparsamkeit |
| Hauptgerät | Handy: Navigation und Weiter-Knopf unten, Plus/Minus statt Tastatur, Sichern über das Teilen-Menü, Bildschirm bleibt im Spiel an | Vorbereitung, Fragebogen und Spiel laufen vorwiegend am Handy |
| Bewegung | Karten werden ausgeteilt, gedreht und gestapelt; sonst reagiert nur, was angetippt wurde. Ein Kartenregen nur am Ende von Fragebogen und Abend | Bewegung soll zeigen, was passiert ist, und nicht ablenken |
| Web-App | Statische Seite mit Manifest und Service Worker. Fragebogen und Antworten reisen als Link hinter dem `#`. Die einzelne HTML-Datei bleibt als Ausweichweg | Dateien ließen sich auf Handys schlecht bedienen. So braucht es keinen Server mit Datenbank und kein Konto, und der Webserver sieht keine Inhalte. Mitgelieferte Fragen stehen nur als Kennung im Link, damit er kurz bleibt |
| Gruppenlink | Ein Link für alle statt eines Links pro Person. Antworten sind mit dem öffentlichen Schlüssel des Gastgebergeräts verschlüsselt und dürfen in der Gruppe stehen | Weniger Schritte für die gastgebende Person, ohne Online-Speicher und ohne Konto. Eine automatische Übergabe über Firebase wurde gebaut und auf Wunsch wieder entfernt |
| Kurzer Gruppenlink | Der Link enthält nur Namen, Einstellungen und die Startzahl der Auslosung, die Fragen stellt das Gerät des Gastes selbst zusammen. Eine Prüfsumme deckt Abweichungen auf | Die Fragen im Link machten ihn sehr lang. Ändern sich mitgelieferte Fragen oder die Auslosung, muss ein offener Link neu verschickt werden |
| Antworten einfügen | Kopieren und Einfügen statt nur Antippen | Auf dem iPhone öffnet ein Link immer Safari. Dessen Speicher ist von der App auf dem Home-Bildschirm getrennt |
| WhatsApp | Datei über das Teilen-Menü des Geräts, Nachricht über einen `wa.me`-Link, in zwei Schritten. Antworten werden als `.txt` geteilt | Ein Link kann keine Datei mitgeben. Manche Handys verlieren die Datei, wenn Text dabei ist. Chrome lässt `.json` im Teilen-Menü nicht zu |
| Neues Paket | Macht die alte Datei ungültig | Antworten müssen eindeutig zu Fragen passen |
| Ältere oder widersprüchliche Fassung | Nur nach ausdrücklicher Bestätigung | Kein stilles Überschreiben |
| Textfragebogen | Ohne Ersatzfragen und Themensperren | In reinem Text nicht verlässlich umsetzbar, Auslassen geht |
| Doppelklickschutz | 450 ms und laufende Kartennummer | Verhindert versehentliches Aufdecken |
| Zeitlimit | Erst nach der laufenden Karte ein Hinweis | Kein Gespräch wird abgebrochen |
| Dauer beim Ausfüllen | Etwa 0,6 Minuten je Frage | Grobe Schätzung, nicht gemessen |
| Eigene Gesprächsfragen | Ohne Namen der einreichenden Person | Niemand muss sich zu einer Frage bekennen |

Alle Profilwerte und Vorgaben stehen in `src/core/config.js`.

## Verwendete Ressourcen

| Ressource | Lizenz | Verwendung |
|---|---|---|
| Bricolage Grotesque (über `@fontsource-variable/bricolage-grotesque`) | SIL Open Font License 1.1 | Überschriften, in beide HTML-Dateien eingebettet |
| esbuild | MIT | Nur Build |
| axe-core | MPL 2.0 | Nur Tests |
| Playwright | Apache 2.0 | Nur Tests |

Icons, Logo, Geräusche und alle Fragen sind für dieses Projekt entstanden. Der Lizenztext der Schrift liegt in `docs/licenses/`.
