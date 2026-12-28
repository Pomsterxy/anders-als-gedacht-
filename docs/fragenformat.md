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
