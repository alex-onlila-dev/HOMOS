// Copie le décodeur Draco de three dans public/draco/ : les .glb compressés se
// décodent ainsi sans dépendre d'un CDN. Lancé automatiquement après npm install.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const SRC = join(ROOT, 'node_modules/three/examples/jsm/libs/draco/gltf');
const DEST = join(ROOT, 'public/draco');
const FILES = ['draco_decoder.js', 'draco_decoder.wasm', 'draco_wasm_wrapper.js'];

if (!existsSync(SRC)) {
  console.warn('[l’Homme] three non installé : décodeur Draco non copié.');
  process.exit(0);
}
mkdirSync(DEST, { recursive: true });
FILES.forEach((f) => copyFileSync(join(SRC, f), join(DEST, f)));
console.log(`[l’Homme] Décodeur Draco copié dans public/draco/ (${FILES.length} fichiers).`);
