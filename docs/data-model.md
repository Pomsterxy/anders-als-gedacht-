# Datenmodell und Austauschformate

Alle Formate tragen `schemaVersion: 1`. Unbekannte Versionen werden abgelehnt, nicht erraten. Maßgeblich ist die Prüfung im Code, die Grenzwerte stehen in `LIMITS` in `src/core/schemas.js`.

## Browserspeicher (Namensraum `aag:v1:`)

| Schlüssel | Inhalt |
|---|---|
| `event:<id>` | Ein Spieleabend samt Paketen, Antworten, Importverlauf und Spielstand |
| `library` | Änderungen am Originalbestand, eigene Fragen und Themen, Favoriten |
| `settings` | Ton, Bewegung, Schriftgröße, zuletzt geöffneter Abend |
| `draft:<paket>` | Entwurf in der Teilnehmerdatei |
| `defekt:<schlüssel>` | Beiseitegelegte, nicht lesbare Daten |

## Frage

Felder: `id`, `revision`, `category`, `subcategory`, `intensity` (1–4), `tags`, `promptSelf`, `promptGameTemplate` (mit `{person}`), `answerType`, `eligibleModules`, `context` (`prepared`, `spontaneous`, `both`), `allowReason`, `discussionPrompt`, `semanticGroup`, `active`, `origin` (`built_in`, `custom`).

| `answerType` | Zusatzfelder | Gespeicherter Wert |
|---|---|---|
| `text` | `maxLength`, `multiline` | Zeichenkette |
| `single_choice`, `dilemma` | `options[{id,label}]` | Options-ID |
| `multi_choice` | `options`, `minSelect`, `maxSelect` | Liste von Options-IDs |
| `scale` | `min`, `max`, `step`, `minLabel`, `maxLabel` | Zahl |
| `number` | `min`, `max`, `unit`, `integer` | Zahl |
| `ranking` | `options` | Alle Options-IDs in Reihenfolge |
| `person` | – | Teilnehmer-ID aus dem Kader |
| `none` | `spontaneousKind` (`open`, `who`) | keiner, wird mündlich beantwortet |

## Dateien

| Datei | `type` | Wichtigste Felder |
|---|---|---|
| Einladung (in der HTML eingebettet) | `aag.package` | Kennungen, Name, Frist, `intensity`, `questions[]`, `replacements[]`, `categories`, `roster` nur bei Personenwahl |
| Antwortdatei | `aag.response` | Kennungen, `assignmentRevision`, `responseRevision`, `answers[]`, `comfort`, `anonymousOk`, `customDiscussionQuestions[]`, Prüfsumme |
| Sicherung | `aag.backup` | `scope`, `event`, `library`, `integrity` |
| Fragenpaket | `aag.questions` | `name`, `questions[]`, eigene Themen |
| Zwischenstand | `aag.participant-backup` | `packageId`, `draft` |

Prüfsummen erkennen Übertragungsfehler. Sie sind **kein** Schutz vor absichtlicher Fälschung und keine Verschlüsselung.

## Bedeutung einer Antwortdatei

Jede Rückgabe ist ein vollständiger Stand, keine Ergänzung. `answers[]` enthält für jede ursprüngliche Frage einen Eintrag mit `answered`, `skipped`, `unanswered` oder `withdrawn`. Fehlt ein Eintrag, gilt die Datei als abgeschnitten und wird abgelehnt. Eine Rücknahme in einer neueren Fassung entfernt die Antwort aus dem Spiel. Nicht freigegebene Antworten und Begründungen stehen gar nicht erst in der Datei.
