"""Überträgt data/AAG_Fragenbibliothek_1200.xlsx nach src/questions/catalog/bibliothek.js.

Aufruf: python3 scripts/import-bibliothek.py   (braucht openpyxl)
Bricht bei unbekannten oder unvollständigen Angaben ab, statt zu raten.
"""
import json, re
from pathlib import Path
import openpyxl

ROOT = Path(__file__).resolve().parent.parent
CATEGORIES = {
    'Alltag & Vorlieben': 'alltag', 'Humor & Marotten': 'humor', 'Würdest du lieber …?': 'dilemmata', 'Hypothetische Szenarien': 'hypothetisch',
    'Persönlichkeit & Selbsteinschätzung': 'persoenlichkeit', 'Freundschaft & Beziehungen': 'freundschaft', 'Kindheit & Erinnerungen': 'kindheit',
    'Reisen & Abenteuer': 'reisen', 'Werte, Entscheidungen & Meinungen': 'werte', 'Zukunft, Träume & Ziele': 'zukunft',
    'Gefühle & tiefgründige Fragen': 'gefuehle', 'Gruppendynamik & spontane Diskussionen': 'gruppe',
}
TYPES = {'Freitext': 'text', 'Dilemma': 'dilemma', 'Skala': 'scale', 'Personenwahl': 'person', 'Einfachauswahl': 'single_choice', 'Rangfolge': 'ranking', 'Zahl': 'number', 'Mehrfachauswahl': 'multi_choice'}
UNITS = {'Minute(n)': 'Minuten', 'Stunde(n)': 'Stunden', 'Foto(s)': 'Fotos', 'Tag(e)': 'Tage', 'Person(en)': 'Personen', 'Hobby(s)': 'Hobbys', 'Ort(e)': 'Orte'}
# Inhaltsgleich mit einer Frage, die schon im Bestand war
SAME_AS_EXISTING = {
    'Wie spontan schätzt du dich ein?',
    'Was würdest du lieber wählen: „Nie wieder warm duschen“ oder „Nie wieder eine Spülmaschine besitzen“?',
    'Was hast du in letzter Zeit über dich selbst gelernt?',
    'Was würdest du lieber wählen: „Immer zehn Minuten zu früh“ oder „Immer zwanzig Minuten zu spät“?',
    'Was würdest du mit einem hypothetischen Lottogewinn als Erstes tun?',
    'Welche Haushaltsaufgabe schiebst du am längsten vor dir her?',
    'Was würdest du lieber wählen: „Gedanken lesen“ oder „Dich unsichtbar machen“?',
    'Wie viele offene Browser-Tabs sind bei dir ungefähr normal?',
}
# Füllwörter, die als Stichwort nichts aussagen
STOP = set('lieber wählen wenn dass ohne macht nach alle über deinem deine deinen deiner sollte machen oder würdet beim findest immer besonders gern gerne völlig bist hast dich dir einen einem eine einer nicht mehr sein haben würde könnte kann werden wird durch unter sehr'.split())
ascii_ = lambda s: s.lower().translate(str.maketrans({'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'ß': 'ss'}))
slug = lambda s: re.sub(r'[^a-z0-9]+', '_', ascii_(s)).strip('_')

out, skipped = [], []
ws = openpyxl.load_workbook(ROOT / 'data/AAG_Fragenbibliothek_1200.xlsx', read_only=True)['Fragen']
for r in ws.iter_rows(min_row=6, min_col=2, max_col=16, values_only=True):
    if not r[0]: continue
    qid, prompt, cat, fmt, level, opts, ctx, sub, game, talk, mods, tags, players, active, rev = [x.strip() if isinstance(x, str) else x for x in r]
    if prompt in SAME_AS_EXISTING: skipped.append(prompt); continue
    category, kind = CATEGORIES[cat], TYPES[fmt]
    q = {'id': f"q_bib_{category}_{qid.rsplit('_', 1)[1]}", 'category': category, 'subId': f'bib_{slug(sub)}', 'sub': sub, 'intensity': level, 'type': kind, 'prompt': prompt}
    if ctx == 'Spontan':
        if kind not in ('text', 'person'): raise SystemExit(f'{qid}: spontanes Format {fmt} unbekannt')
        q['type'] = 'none'; q['spontaneous'] = 'who' if kind == 'person' else 'open'
    elif ctx != 'Vorbereitung': raise SystemExit(f'{qid}: Kontext {ctx} unbekannt')
    elif kind in ('single_choice', 'multi_choice', 'ranking', 'dilemma'): q['options'] = opts.split(' | ')
    elif kind == 'scale':
        m = re.fullmatch(r'1–10: (.+) / (.+)', opts); q['labels'] = [m[1], m[2]]
    elif kind == 'number':
        m = re.fullmatch(r'(\d+)–(\d+) (.+)', opts); q['range'] = [int(m[1]), int(m[2])]; q['unit'] = UNITS.get(m[3], m[3])
    # Mechanische Spieltexte weglassen: Die App zeigt Name und Frage dann in ihrer Standarddarstellung.
    if q['type'] != 'none' and game not in (f'Was hat {{person}} geantwortet? {prompt}', f'Wie hat {{person}} diese Frage auf der Skala beantwortet? {prompt}'): q['game'] = game
    if talk: q['talk'] = talk
    if q['type'] != 'none' and 'Anonyme Antwort' in mods: q['anonymous'] = True
    if active != 'Ja': q['active'] = False
    # Stichwörter: Umlaute zurückholen, technische Angaben entfernen
    words = {ascii_(w): w.lower() for w in re.findall(r'[\w-]+', f'{prompt} {opts or ""}')}
    words.update({ascii_(w.replace('-', '')): w.lower() for w in re.findall(r'[\w-]+', f'{prompt} {opts or ""}')})
    drop = {slug(sub), qid.split('_')[1], 'free_text', 'single_choice', 'multiple_choice', 'multi_choice', 'scale', 'number', 'ranking', 'dilemma', 'person', 'person_choice', 'participant_choice'}
    q['tags'] = [words.get(t, t) for t in dict.fromkeys(t.strip() for t in tags.split(',')) if t and t not in drop]
    q['tags'] = [t for t in q['tags'] if t not in STOP]
    out.append(q)

if len(skipped) != len(SAME_AS_EXISTING): raise SystemExit('Liste der Dubletten passt nicht mehr zur Tabelle')
body = ',\n'.join('  ' + json.dumps(q, ensure_ascii=False) for q in out)
(ROOT / 'src/questions/catalog/bibliothek.js').write_text(f'// Erzeugt aus data/AAG_Fragenbibliothek_1200.xlsx durch scripts/import-bibliothek.py. Nicht von Hand ändern.\nexport default [\n{body},\n];\n', encoding='utf8')
print(len(out), 'Fragen übernommen,', len(skipped), 'schon vorhanden')
