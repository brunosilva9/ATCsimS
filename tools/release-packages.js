#!/usr/bin/env node
/**
 * release-packages.js — prepara una version nueva de los paquetes publicados (N-11).
 *
 *   npm run release:packages -- 0.2.0
 *   npm run release:packages -- 0.2.0 --dry-run   # solo dice lo que haria
 *
 * Los dos paquetes van siempre con la misma version: navdata se publica contra el core de su
 * misma version, y asi el radar instala un par que se probo junto.
 *
 * 1. Comprueba que la version sea x.y.z (con prerelease opcional), distinta de la actual, que el
 *    tag no exista y que el arbol de git este limpio.
 * 2. Pone la version en packages/core y packages/navdata, y fija a esa misma version exacta cada
 *    dependencia de los workspaces sobre ellos (navdata hacia core, la app hacia los dos).
 * 3. Actualiza package-lock.json.
 * 4. Hace el commit y crea el tag anotado packages-v<version>.
 *
 * No empuja nada. Publicar es `git push origin main packages-v<version>`, que dispara
 * .github/workflows/publish-packages.yml.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PACKAGES = ['packages/core', 'packages/navdata'];
const WORKSPACES = ['packages/core', 'packages/navdata', 'apps/web'];
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const manifestPath = (dir) => path.join(ROOT, dir, 'package.json');
const readManifest = (dir) => JSON.parse(fs.readFileSync(manifestPath(dir), 'utf8'));
const writeManifest = (dir, json) =>
  fs.writeFileSync(manifestPath(dir), `${JSON.stringify(json, null, 2)}\n`);

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const version = args.find((a) => !a.startsWith('--'));

if (version === undefined) {
  fail('Falta la version. Uso: npm run release:packages -- 0.2.0');
}
if (!SEMVER.test(version)) {
  fail(`"${version}" no es una version valida: se espera x.y.z, por ejemplo 0.2.0 o 1.0.0-beta.1.`);
}

const names = PACKAGES.map((dir) => readManifest(dir).name);
const current = readManifest(PACKAGES[0]).version;
if (version === current) {
  fail(`Los paquetes ya estan en ${version}. Elige una version nueva.`);
}

const tag = `packages-v${version}`;
let tagExists = true;
try {
  git('rev-parse', '--quiet', '--verify', `refs/tags/${tag}`);
} catch {
  tagExists = false;
}
if (tagExists) fail(`El tag ${tag} ya existe.`);

if (git('status', '--porcelain') !== '') {
  fail('Hay cambios sin commit. El commit de la version solo debe llevar el cambio de version.');
}

const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
if (branch !== 'main') {
  console.warn(`Aviso: estas en "${branch}", no en main. El tag apuntara a este commit.`);
}

// Que cambia en cada workspace: su propia version, si se publica, y sus dependencias internas.
const changes = [];
for (const dir of WORKSPACES) {
  const json = readManifest(dir);
  const notes = [];
  if (PACKAGES.includes(dir)) {
    notes.push(`version ${json.version} → ${version}`);
    json.version = version;
  }
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const name of names) {
      if (json[field]?.[name] !== undefined) {
        notes.push(`${name} ${json[field][name]} → ${version}`);
        json[field][name] = version;
      }
    }
  }
  if (notes.length > 0) changes.push({ dir, json, notes });
}

console.log(`${names.join(' y ')}: ${current} → ${version}\n`);
for (const c of changes) console.log(`  ${c.dir}/package.json: ${c.notes.join(', ')}`);

if (dryRun) {
  console.log(`\nSin cambios (--dry-run). Se haria el commit y el tag ${tag}.`);
  process.exit(0);
}

for (const c of changes) writeManifest(c.dir, c.json);

// El lockfile guarda la version de cada workspace: sin esto `npm ci` falla en CI.
// Va por la shell porque en Windows npm es un .cmd; no lleva nada que venga del usuario.
execSync('npm install --package-lock-only --ignore-scripts --no-audit --no-fund', {
  cwd: ROOT,
  stdio: 'inherit',
});

git('add', 'package-lock.json', ...changes.map((c) => path.posix.join(c.dir, 'package.json')));
git('commit', '-m', `Sube los paquetes a la versión ${version}`);
git('tag', '-a', tag, '-m', `Paquetes ${version}`);

console.log(`\nListo: commit y tag ${tag}. Para publicar:\n\n  git push origin ${branch} ${tag}\n`);
