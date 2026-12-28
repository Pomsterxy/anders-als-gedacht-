# Prüfbericht

Stand: 28. Dezember 2026, Version 1.0.0. Geprüft wurde die gebaute Datei `dist/ANDERS_ALS_GEDACHT.html` über `file://` und ohne Netz. Alle Personen und Antworten in den Tests sind erfunden.

**Ergebnis: 50 von 51 Abnahmetests bestanden, keiner fehlgeschlagen, einer nicht getestet (T48, echtes iPhone).**

| Umgebung | Stand |
|---|---|
| Chromium 159 unter Linux, Node 22 | geprüft |
| Firefox, Safari, Edge | nicht getestet |
| Echte Smartphones, Tablets, Fernseher | nicht getestet, siehe [Geräteplan](device-test-plan.md) |
| Echte Screenreader | nicht getestet |

Automatisch laufen 60 Logiktests (`tests/unit`) und 51 Browsertests (`tests/e2e`).

## Abnahmetests

| ID | Prüfung | Ergebnis | Nachweis |
|---|---|---|---|
| T01 | Hauptdatei offline öffnen | bestanden | flow, demo |
| T02 | Schnellstartprofil | bestanden | flow, unit |
| T03 | 2, 6, 12 und 20 Personen | bestanden | unit |
| T04 | Gleiche Namen | bestanden | unit, host |
| T05 | Identische Fragen | bestanden | unit |
| T06 | Individuelle Fragen | bestanden | unit, host |
| T07 | Gemischte Verteilung | bestanden | unit |
| T08 | Enger Fragenpool | bestanden | unit |
| T09 | Export für mehrere Personen | bestanden | unit, flow |
| T10 | Fragebogen offline, alle Formate | bestanden | participant, flow |
| T11 | Ersetzen, sperren, Grenze senken | bestanden | unit, participant |
| T12 | Alle Antwortformate exportieren | bestanden | unit, participant |
| T13 | Begründung, Rücknahme, eigene Frage | bestanden | unit, participant |
| T14 | Speicher blockiert | bestanden | unit, host |
| T15 | Neuladen im Fragebogen | bestanden | participant |
| T16 | Sammelimport von sechs Dateien | bestanden | unit, flow |
| T17 | Fremde und beschädigte Dateien | bestanden | unit |
| T18 | Dublette, ältere und neue Fassung | bestanden | unit, host |
| T19 | Rücknahme in neuer Fassung | bestanden | unit, participant |
| T20 | Gleiche Fassung, anderer Inhalt | bestanden | unit, host |
| T21 | Gemischter Import | bestanden | unit |
| T22 | Fehlende Rückgabe | bestanden | unit |
| T23 | Textfragebogen hin und zurück | bestanden | unit, host |
| T24 | Private Erfassung | bestanden | unit, host |
| T25 | Keine Antwort vor Spielbeginn sichtbar | bestanden | unit, flow |
| T26 | Klassisch, Dilemma, Skala, Rangfolge | bestanden | unit, game, render |
| T27 | Anonym, Einschätzung, Vergleich, Spontan, eigene Frage | bestanden | unit, render |
| T28 | Nur individuelle Fragen | bestanden | unit |
| T29 | Reihenfolgen und Personenwechsel | bestanden | unit, game |
| T30 | Gewichte und Module ändern | bestanden | unit, game |
| T31 | Aktionskarten | bestanden | unit, game |
| T32 | Doppelklick | bestanden | unit, game |
| T33 | Zurück, Überspringen, Pause, Neuladen | bestanden | unit, game, flow |
| T34 | Nachimport in der Pause | bestanden | unit, flow |
| T35 | Kartenpool erschöpft | bestanden | unit, game |
| T36 | Zeit- und Kartenlimit | bestanden | unit, game |
| T37 | Neutraler Rückblick | bestanden | unit, flow |
| T38 | Spieleabend löschen | bestanden | flow |
| T39 | Sicherung und Wiederherstellung | bestanden | unit, host, demo |
| T40 | Fragenbestand | bestanden | unit |
| T41 | Bibliothek bedienen | bestanden | unit, host |
| T42 | Fragenpaket | bestanden | unit, host, demo |
| T43 | HTML, Unicode, Skriptende in Nutzertext | bestanden | participant, host |
| T44 | Fenstergrößen von 320 px bis Beamer | bestanden (nur simulierte Größen) | a11y, render |
| T45 | Tastatur, Fokus, Vorlesebaum, 200 % Zoom | bestanden (Vorlesebaum automatisch, kein echter Screenreader) | a11y |
| T46 | Weniger Bewegung, Ton aus, Ton blockiert | bestanden | game |
| T47 | Netz gesperrt | bestanden | alle Browsertests laufen offline |
| T48 | Echte iOS-Vorschau | **nicht getestet**, Ausweichwege T23 und T24 bestanden | [Geräteplan](device-test-plan.md) |
| T49 | 40 Personen, großer Katalog | bestanden | unit, game |
| T50 | Neuer Abend nach Abschluss | bestanden | flow |
| T51 | 48 Entscheidungen zugeordnet | bestanden (manueller Abgleich) | [Matrix](requirements-matrix.md) |

„Nachweis“ nennt die Testdateien: `unit` steht für `tests/unit/`, die übrigen für `tests/e2e/<Name>.test.mjs`.

## Zusätzlich geprüft

- **Barrierefreiheit:** axe-core meldet auf den geprüften Ansichten keine Verstöße gegen WCAG 2.2 AA. Die geprüften Bedienelemente sind mindestens 44 Pixel groß.
- **Lange Texte:** lange Namen, Fragen und Begründungen brechen um und werden nicht abgeschnitten (automatisch und per Sichtprüfung).
- **Build:** zwei Durchläufe ergeben bytegleiche Hauptdateien.
- **Bedienablauf:** vom Schnellstart bis zur Löschung über die Oberfläche durchgespielt. Eine Probe mit echten unerfahrenen Personen gab es nicht.

- **Online-Übergabe:** Einladen, Namen wählen, abschicken, abholen, ändern, erinnern, löschen, Verhalten ohne Netz, fremde Zugriffe. Bestanden gegen den offiziellen Firestore-Emulator (1.19.8) mit `online/firestore.rules` und gegen einen Nachbau für Läufe ohne Emulator. Gegen ein echtes Firebase-Projekt wurde noch nicht getestet.
- **Handy als Hauptgerät:** Weiter-Knopf immer sichtbar, Zahlen per Plus/Minus, Sicherung über das Teilen-Menü, Bildschirm bleibt im Spiel an (beides mit nachgebildeten Browserfunktionen).
- **Ruhe und Bewegung:** Beim Antworten verrutscht in keinem Format etwas. Animationen folgen nur auf eine Handlung und entfallen bei reduzierter Bewegung.
- **Web-App:** Kompletter Weg über Links, Offline-Start nach dem ersten Besuch, iPhone-Hinweise (nachgestellt), beschädigte und manipulierte Links, Barrierefreiheit. Getestet mit einem lokalen Webserver. Der Server sah dabei nie Inhalte eines Links.
- **WhatsApp:** Knöpfe, Dateiübergabe, Links und Import der geteilten Antwortdatei mit nachgebildetem Teilen-Menü geprüft. Mit echtem WhatsApp nicht getestet.

## Beim Prüfen gefundene und behobene Fehler

- Absturz beim Aufdecken von Skalenfragen.
- Seitliches Überlaufen im Spiel und in der Kopfzeile auf schmalen Bildschirmen.
- Aufgedeckte Antwort lag in niedrigen Fenstern außerhalb des sichtbaren Bereichs.
- Rollentausch war wählbar, bevor es eine passende Karte gab.
- „Spontan“ und „Wer würde eher …?“ ließen sich im Menü nicht wählen, wenn sie in der Mischung auf 0 standen.

Einige Browsertests schlugen anfangs nur manchmal fehl. Die Ursachen lagen in den Tests: zu frühe Abfragen, eine zufällige erste Karte und ein Werkzeug, das beim Neuladen gelegentlich die Ausgangsdaten neu einspielte. Alle wurden korrigiert und mehrfach wiederholt.

## Bekannte Einschränkungen

- HTML-Dateien lassen sich in Vorschauen von Messengern und auf iPhones möglicherweise nicht bedienen. Dafür gibt es den Textfragebogen und die Eingabe am Gerät der gastgebenden Person.
- Der Browserspeicher kann an Speicherort und Dateinamen hängen. Vor dem Abend sollte eine Sicherung gespeichert werden.
- Mehr als 40 Personen wurden nicht geprüft.
- Der Textfragebogen kennt keine Ersatzfragen und keine Themensperren.
- Dateien sind nicht verschlüsselt.
