// Packt die komplette Auslieferung in ein ZIP.
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const zip = 'dist/ANDERS_ALS_GEDACHT_Auslieferung.zip';
rmSync(join(root, zip), { force: true });
execFileSync('python3', ['-c', `
import sys, zipfile, pathlib
root = pathlib.Path(sys.argv[1]); out = sys.argv[2]
items = ['dist/ANDERS_ALS_GEDACHT.html', 'dist/AAG_Fragenpaket_Original.json', 'dist/BENUTZERANLEITUNG.md', 'README.md', 'package.json', 'package-lock.json']
for d in ('dist/web', 'demo', 'data', 'docs', 'src', 'scripts', 'tests'):
    items += [str(p.relative_to(root)) for p in sorted((root / d).rglob('*')) if p.is_file() and 'output' not in p.parts]
with zipfile.ZipFile(root / out, 'w', zipfile.ZIP_DEFLATED) as z:
    for i in items: z.write(root / i, 'ANDERS_ALS_GEDACHT/' + i)
print(len(items), 'Dateien')
`, root, zip], { stdio: 'inherit' });
