# Fragen im Quellcode ergänzen

Der Originalbestand liegt in `src/questions/catalog/*.js`, eine Frage pro Zeile.

```
## kennung | Unterthema | schlagwort, schlagwort
T1 Frage an die Person? >> Frage im Spiel über {person}? // Gesprächsimpuls ~sinngruppe
C2 Frage? = Möglichkeit | Möglichkeit | Möglichkeit
```

Der Zeilenanfang besteht aus Format, Intensität (1–4), optional `!` und optional `:Höchstzahl`.

| Kürzel | Format | Hinter `=` |
|---|---|---|
| `T` | Freitext | – |
| `C` | Eine Auswahl | Möglichkeiten |
| `M` | Mehrere (`M1:3` = höchstens drei) | Möglichkeiten |
| `D` | Dilemma | zwei Möglichkeiten |
| `S` | Skala 1–10 | Bedeutung links, rechts |
| `N` | Zahl | Einheit, Minimum, Maximum |
| `R` | Rangfolge | Möglichkeiten |
| `P` | Person aus der Runde | – |
| `W` | „Wer würde eher …?“, spontan | – |
| `X` | Offene Gesprächsfrage, spontan | – |
| `E` | Spontanes Dilemma | zwei Möglichkeiten |

`>>`, `//` und `~` sind freiwillig. Gleiche Sinngruppen landen nie zusammen in einem Fragebogen.

**Neue Fragen immer ans Ende einer Datei anhängen.** Die Kennungen werden durchgezählt. Danach `npm run build` und `npm run test:unit` ausführen: Der Test findet doppelte, ähnliche und ungültige Fragen.

Ohne Programmieren geht es in der App unter **Fragen → Neue Frage**.

## Fragenbibliothek aus der Tabelle

1.192 weitere Fragen stammen aus `data/AAG_Fragenbibliothek_1200.xlsx`. Änderungen gehören in die Tabelle, danach `python3 scripts/import-bibliothek.py` (braucht `openpyxl`) und `npm run build` ausführen. `src/questions/catalog/bibliothek.js` wird dabei neu erzeugt.

- Die IDs beginnen mit `q_bib_`, weil die IDs der Tabelle im Bestand schon vergeben waren.
- Acht Fragen fehlen, weil es sie inhaltsgleich schon gab. Sie stehen im Skript unter `SAME_AS_EXISTING`.
- Spieltexte wie „Was hat {person} geantwortet? …“ entfallen. Die App zeigt solche Fragen in ihrer Standarddarstellung.
- Ein Gruppenvergleich ist nur bei Auswahl, Skala, Zahl, Rangfolge und Personenwahl möglich, nicht bei Freitext.
