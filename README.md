# ANDERS ALS GEDACHT

*Wie gut kennst du deine Freunde wirklich?* Ein Partyspiel als Web-App für den Home-Bildschirm. Ohne Konto für Mitspielende, nach dem ersten Öffnen auch offline spielbar. Einladungen und Antworten laufen auf Wunsch verschlüsselt über einen [Online-Speicher](docs/online-einrichten.md).

**Spielen:** Adresse der Web-App öffnen und auf den Home-Bildschirm legen. Mehr dazu in der [Benutzeranleitung](docs/manual.md). Ohne Webserver geht es weiter mit der einzelnen Datei `dist/ANDERS_ALS_GEDACHT.html`.

**Veröffentlichen:** In den Repository-Einstellungen unter *Pages* als Quelle *GitHub Actions* wählen. Danach veröffentlicht jeder Stand auf `main` automatisch. Bei privaten Repositorys braucht Pages einen Bezahlplan. Alternativ lässt sich der Ordner `dist/web` bei jedem anderen Webspace mit HTTPS hochladen.

**Schnell ausprobieren** (alle Personen erfunden):

1. Auf der Startseite **Sicherung importieren** wählen und `demo/1_Demo-Abend_Sicherung.json` öffnen.
2. **Rückgaben importieren** wählen und `demo/3_Demo-Antwort_Jonas.json` öffnen.
3. **Spiel vorbereiten**, dann **Spiel starten**.

Den Fragebogen aus Sicht der Teilnehmenden zeigt `demo/2_Demo-Einladung_Jonas.html`.

## Entwickeln

Benötigt Node.js 20 oder neuer.

```bash
npm ci
npm run build      # dist/web (Web-App) und dist/ANDERS_ALS_GEDACHT.html
npm run demo       # Build, Fragenpaket und Demo-Dateien
npm run package    # zusätzlich alles als ZIP (braucht Python 3)
npm run test:unit  # Logik
npm run test:e2e   # Browser, braucht Playwright mit Chromium
```

Playwright ist nicht in `package.json` eingetragen. Falls es fehlt: `npm i --no-save playwright && npx playwright install chromium`.

## Dokumentation

- [Architektur](docs/architecture.md) und [Datenmodell](docs/data-model.md)
- [Entscheidungen, Annahmen und Lizenzen](docs/decisions.md)
- [Anforderungsmatrix](docs/requirements-matrix.md) und [Prüfbericht](docs/test-report.md)
- [Testplan für echte Geräte](docs/device-test-plan.md)
- [Fragen ergänzen](docs/fragenformat.md)
