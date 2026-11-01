// Lance le pipeline Blender (pipeline/blender/export_systems.py) sur un fichier Z-Anatomy.
// Usage : npm run assets:build -- --source chemin/Z-Anatomy.blend [--systems skeleton,viscera] [--list] [--no-draco]
// Blender est cherché dans $BLENDER, puis aux emplacements habituels, puis dans le PATH.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

function parseArgs(argv) {
  const args = { passthrough: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--source') args.source = argv[++i];
    else if (a === '--systems') args.passthrough.push('--systems', argv[++i]);
    else if (a === '--list' || a === '--no-draco') args.passthrough.push(a);
    else throw new Error(`Option inconnue : ${a}`);
  }
  return args;
}

function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const candidates = [];
  if (process.platform === 'darwin') candidates.push('/Applications/Blender.app/Contents/MacOS/Blender');
  if (process.platform === 'win32') {
    const base = 'C:\\Program Files\\Blender Foundation';
    if (existsSync(base)) {
      readdirSync(base).sort().reverse().forEach((d) => candidates.push(join(base, d, 'blender.exe')));
    }
  }
  return candidates.find((c) => existsSync(c)) ?? 'blender';
}

const args = parseArgs(process.argv.slice(2));
const source = args.source ?? process.env.ZANATOMY_BLEND;
if (!source || !existsSync(source)) {
  console.error('Fichier source introuvable. Passe --source chemin/Z-Anatomy.blend (ou définis ZANATOMY_BLEND).');
  process.exit(1);
}

// --source accepte un .blend ou un dossier de .fbx (export GitHub de Z-Anatomy).
const isFbxDir = statSync(source).isDirectory();
const blender = findBlender();
const blenderArgs = [
  '-b', '--factory-startup', ...(isFbxDir ? [] : [resolve(source)]),
  '--python-exit-code', '1',
  '--python', join(ROOT, 'pipeline/blender/export_systems.py'),
  '--',
  '--config', join(ROOT, 'pipeline/config/pipeline.json'),
  '--sources', join(ROOT, 'pipeline/config/sources.json'),
  '--fma', join(ROOT, 'pipeline/config/fma.csv'),
  '--out', join(ROOT, 'public/assets'),
  '--report', join(ROOT, 'pipeline/build/report.json'),
  ...(isFbxDir ? ['--import-fbx', resolve(source)] : []),
  ...args.passthrough,
];

console.log(`[l'Homme] ${blender} ${blenderArgs.join(' ')}`);
const run = spawnSync(blender, blenderArgs, { stdio: 'inherit' });
if (run.error) {
  console.error(`Impossible de lancer Blender (${run.error.message}). Installe Blender 4.2 LTS ou définis BLENDER.`);
  process.exit(1);
}
process.exit(run.status ?? 1);
