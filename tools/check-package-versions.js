#!/usr/bin/env node
/**
 * check-package-versions.js — la ultima comprobacion antes de publicar los paquetes (N-11).
 *
 *   node tools/check-package-versions.js [packages-v<version>]
 *
 * Falla con un mensaje claro si:
 *  - core y navdata no tienen la misma version, o navdata no depende de esa misma version de core;
 *  - se paso un tag y no corresponde a esa version;
 *  - esa version ya esta publicada en GitHub Packages. npm tambien lo rechazaria, pero con un 409
 *    que no dice que hacer.
 *
 * Lo corre .github/workflows/publish-packages.yml. Consulta el registry con `npm view`, que toma
 * el token de NODE_AUTH_TOKEN a traves del .npmrc que escribe actions/setup-node.
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const REGISTRY = 'https://npm.pkg.github.com';
const read = (dir) => JSON.parse(fs.readFileSync(path.join(ROOT, dir, 'package.json'), 'utf8'));

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

const core = read('packages/core');
const navdata = read('packages/navdata');
const version = core.version;

if (navdata.version !== version) {
  fail(
    `${core.name} esta en ${version} y ${navdata.name} en ${navdata.version}: deben ir juntos. ` +
      `Usa npm run release:packages -- <version>.`
  );
}
const dependency = navdata.dependencies?.[core.name];
if (dependency !== version) {
  fail(`${navdata.name} depende de ${core.name}@${dependency ?? '(ninguna)'}; debe ser ${version}.`);
}

const tag = process.argv[2] ?? '';
if (tag !== '' && tag !== `packages-v${version}`) {
  fail(`El tag ${tag} no corresponde a la version de los paquetes (${version}): se esperaba packages-v${version}.`);
}

// GitHub Packages contesta 404 tanto a un paquete que no existe como a una consulta sin
// permiso. Sin token, un 404 no prueba nada; setup-node deja XXXXX-XXXXX-... si no se le pasa.
const token = process.env.NODE_AUTH_TOKEN ?? '';
if (token === '' || /^X+(-X+)+$/.test(token)) {
  fail(
    'Falta NODE_AUTH_TOKEN: sin credenciales, GitHub Packages responde 404 aunque la version ' +
      'exista, y no se puede saber si ya esta publicada.'
  );
}

for (const name of [core.name, navdata.name]) {
  // En Windows npm es un .cmd y necesita shell; aqui los argumentos salen del package.json.
  const result = spawnSync('npm', ['view', `${name}@${version}`, 'version', '--json', '--registry', REGISTRY], {
    cwd: ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;

  if (result.status === 0) {
    // Sin salida: el paquete existe pero no esa version.
    if (result.stdout.trim() !== '') {
      fail(
        `${name}@${version} ya esta publicado en GitHub Packages. Una version publicada no se ` +
          `reemplaza: sube la version con npm run release:packages -- <nueva> y empuja su tag. ` +
          `Si una publicacion anterior quedo a medias (core sin navdata), tambien hay que subirla.`
      );
    }
  } else if (!/E404|404 Not Found/.test(output)) {
    // No es un "no existe": no se sabe si la version esta publicada, asi que no se publica.
    fail(`No se pudo consultar ${name} en GitHub Packages:\n${output.trim()}`);
  }
  console.log(`${name}@${version}: no publicado todavia.`);
}

console.log(`\nSe puede publicar ${version}.`);
