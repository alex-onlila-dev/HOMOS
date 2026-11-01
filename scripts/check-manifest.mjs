// Vérifie public/assets/manifest.json : chaque asset a une source, une licence autorisée,
// une attribution, et chaque fichier listé existe. Sortie en erreur sinon.
// Usage : npm run assets:check
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PUBLIC = join(ROOT, 'public');
const MANIFEST = join(PUBLIC, 'assets/manifest.json');
const SOURCES = join(ROOT, 'pipeline/config/sources.json');
const SCALES = ['macro', 'meso', 'micro'];
const REQUIRED = ['id', 'scale', 'kind', 'label', 'source', 'author', 'license', 'licenseUrl', 'url', 'attribution', 'lods'];

if (!existsSync(MANIFEST)) {
  console.error('Aucun manifest : lance d’abord npm run assets:build -- --source chemin/Z-Anatomy.blend');
  process.exit(1);
}

const { allowedLicenses, sources } = JSON.parse(readFileSync(SOURCES, 'utf8'));
const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const errors = [];
const ids = new Set();
let bytes = 0;

if (manifest.version !== 1) errors.push(`version de manifest inattendue : ${manifest.version}`);
if (!Array.isArray(manifest.assets) || manifest.assets.length === 0) errors.push('aucun asset listé');

for (const asset of manifest.assets ?? []) {
  const where = asset.id ?? '(sans id)';
  REQUIRED.filter((k) => asset[k] === undefined || asset[k] === '').forEach((k) => errors.push(`${where} : champ « ${k} » manquant`));
  if (ids.has(asset.id)) errors.push(`${where} : identifiant en double`);
  ids.add(asset.id);
  if (!SCALES.includes(asset.scale)) errors.push(`${where} : échelle inconnue « ${asset.scale} »`);
  if (!allowedLicenses.includes(asset.license)) errors.push(`${where} : licence non autorisée « ${asset.license} »`);
  if (!sources[asset.source]) errors.push(`${where} : source « ${asset.source} » absente de pipeline/config/sources.json`);
  for (const c of asset.credits ?? []) {
    if (!allowedLicenses.includes(c.license)) errors.push(`${where} : crédit « ${c.source} » sous licence non autorisée « ${c.license} »`);
    if (!c.attribution) errors.push(`${where} : crédit « ${c.source} » sans attribution`);
  }
  for (const lod of asset.lods ?? []) {
    const file = join(PUBLIC, lod.path);
    if (!existsSync(file)) errors.push(`${where} : fichier introuvable ${lod.path}`);
    else bytes += statSync(file).size;
  }
}

if (errors.length) {
  console.error(`Manifest invalide (${errors.length} erreur${errors.length > 1 ? 's' : ''}) :`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}
console.log(`Manifest valide : ${manifest.assets.length} assets, ${(bytes / 1e6).toFixed(1)} Mo, licences : ${[...new Set(manifest.assets.flatMap((a) => [a.license, ...(a.credits ?? []).map((c) => c.license)]))].join(', ')}.`);
