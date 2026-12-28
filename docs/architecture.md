# Architektur

Zwei eigenständige HTML-Anwendungen, reines JavaScript ohne Laufzeitbibliotheken. `scripts/build.mjs` bündelt mit esbuild Skripte, Styles, Schrift und Fragen in je eine Datei. Die Teilnehmeranwendung steckt als Textvorlage in der Hauptdatei. Beim Export setzt die App dort das persönliche Fragenpaket ein.

```
src/core          Schemas, Grenzen, Profile und Vorgaben, IDs, Prüfsummen, Namen und Farben
src/questions     Fragenbestand (catalog/), Parser, regelbasierter Generator
src/state         Browserspeicher, Veranstaltung, Bibliothek
src/transfer      Antwortimport, Textfragebogen, Sicherung, ZIP, Dateizugriff
src/game          Kartenableitung (cards.js), Zustandsautomat (engine.js)
src/participant   Fragebogen: Logik (draft.js), Oberfläche (app.js), Vorlage
src/host          Hauptanwendung: Start, Einrichtung, Vorbereitung, Import, Bibliothek, Spiel
src/ui            DOM-Schicht, Bedienelemente, Eingaben, Icons, Geräusche
src/design        CSS: Grundlagen und Farbwerte, Fragebogen, Hauptanwendung, Spiel
```

## Grundsätze

- **Logik ohne DOM.** Alles unter `core`, `questions`, `state`, `game` und fast alles unter `transfer` läuft auch in Node und wird dort getestet.
- **Unveränderliche Zustände.** Funktionen liefern eine neue Veranstaltung zurück. `ctx.commit()` in `src/host/context.js` ist der einzige Schreibweg.
- **Fragen als Schnappschüsse.** Verteilte Fragen liegen mit Version und Prüfsumme in der Veranstaltung. Änderungen an der Bibliothek deuten sie nicht um.
- **Antworten erst beim Aufdecken.** `cardView()` gibt der Oberfläche vorher keine Antwort. Sie kann daher nicht im DOM oder im Vorlesebaum stehen. Bei „Wer war das?“ ist umgekehrt der Name verborgen.
- **Nutzertext bleibt Text.** `h()` erzeugt nur Textknoten. Es gibt kein `innerHTML`, kein `eval`. Eingebettetes JSON maskiert `<`, `>`, `&` und Zeilentrenner.
- **Kein Netz.** Die Inhaltsrichtlinie (CSP) `default-src 'none'; connect-src 'none'` verbietet Verbindungen technisch.

## Spielzustände

`none → hidden → hint → revealed → (nächste Karte)`, dazu `spontaneous`, `history`, `choose`, `limit`, `exhausted`, `paused`, `review`. `TRANSITIONS` in `src/game/engine.js` legt fest, welche Aktion wo erlaubt ist. Jede Karte trägt eine laufende Nummer. Aktionen für eine alte Nummer und Klicks innerhalb von 450 ms nach einem Kartenwechsel werden ignoriert. Zufall kommt aus einem gespeicherten Startwert.

## Routen

`#/start`, `#/neu`, `#/einrichten/1–4`, `#/abend`, `#/erfassen/<Person>`, `#/spielstart`, `#/spiel`, `#/rueckblick`, `#/bibliothek`, `#/hilfe`
