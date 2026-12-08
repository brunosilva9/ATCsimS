#!/usr/bin/env node
/**
 * upload-firestore.js — espeja data/*.json en 19 colecciones de Firestore, una por archivo.
 *
 *   node tools/upload-firestore.js                  # las 19
 *   node tools/upload-firestore.js aerodromes        # solo esa
 *   node tools/upload-firestore.js aerodromes fixes  # varias, separadas por espacio
 *
 * Sin argumentos sube las 19. Con uno o mas nombres de coleccion, sube SOLO esas y deja las demas
 * intactas — para cuando ya se edito algo desde /admin en otras colecciones y correr el mirror
 * completo pisaria esas ediciones (el mirror completo sigue borrando y reescribiendo TODO).
 *
 * Es un ESPEJO, no una migracion todavia: la app sigue leyendo unicamente data/*.json (que sigue
 * siendo la unica fuente de verdad, generada desde las planillas por tools/build-db.js). Este
 * script solo sube una copia de consulta a un proyecto de Firebase — pensado para cuando la app
 * empiece a leer de Firestore en vez de los JSON empaquetados, un paso aparte y posterior.
 *
 * Cada colección que se sube BORRA y vuelve a escribir esa coleccion entera (mirror exacto, no
 * merge), mismo espiritu que "data/*.json no se edita a mano, se regenera": si algo se borro de
 * un JSON, se borra tambien de Firestore. Los anidados (legs de un procedimiento, fixes de una
 * aerovia) quedan EMBEBIDOS en el documento, igual forma que hoy en el JSON — no hay subcolecciones.
 *
 * Requiere:
 *  - `firebase-admin` instalado (devDependency del repo).
 *  - Una service account key descargada de Consola Firebase > Configuracion del proyecto >
 *    Cuentas de servicio > Generar nueva clave privada, guardada como tools/serviceAccountKey.json
 *    (gitignored: es una credencial real con permisos de administrador, no una config publica
 *    como las VITE_FIREBASE_* de apps/web/.env.example).
 *
 * No es parte de `data:build`, `data:validate`, `test` ni del build de CI: corre a mano, contra
 * un proyecto de Firebase real, y no hay credenciales para esto en GitHub Actions.
 */

const fs = require('fs');
const path = require('path');

const DATA = path.resolve(__dirname, '..', 'data');
const read = (name) => JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8'));

const KEY_PATH = path.join(__dirname, 'serviceAccountKey.json');
if (!fs.existsSync(KEY_PATH)) {
  console.error(
    `Falta ${path.relative(process.cwd(), KEY_PATH)}.\n\n` +
      `Descargala de Consola Firebase > Configuracion del proyecto > Cuentas de servicio > ` +
      `Generar nueva clave privada, y guardala con ese nombre exacto (esta en .gitignore, no se sube).`
  );
  process.exit(1);
}

// API modular: firebase-admin 14 ya no trae admin.credential ni admin.firestore() (N-17).
let initializeApp, cert, getFirestore;
try {
  ({ initializeApp, cert } = require('firebase-admin/app'));
  ({ getFirestore } = require('firebase-admin/firestore'));
} catch {
  console.error(
    `Falta la dependencia firebase-admin. Instalala con:\n\n  npm install -D firebase-admin\n`
  );
  process.exit(1);
}

initializeApp({ credential: cert(require(KEY_PATH)) });
const db = getFirestore();

/**
 * Firestore no permite arrays de arrays (ej. `segments` en airways.json: UQ802/UQ803/UT200 son
 * aerovias partidas en dos filas en la planilla, y cada tramo es un array de fixes). Se envuelve
 * cada array-dentro-de-array en `{ values: [...] }` para poder subirlo — unica desviacion de la
 * forma del JSON original, documentada en data/README.md.
 */
function sanitizeForFirestore(value) {
  if (Array.isArray(value)) {
    return value.map((item) => {
      const sanitized = sanitizeForFirestore(item);
      return Array.isArray(sanitized) ? { values: sanitized } : sanitized;
    });
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sanitizeForFirestore(v)]));
  }
  return value;
}

/** Convierte texto libre en un id de documento legible (para radars, que no trae clave corta). */
function slugify(text) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-+|-+$)/g, '');
}

/** Aplica hasta 500 operaciones por batch, el limite de Firestore. */
async function commitInChunks(ops) {
  const CHUNK = 500;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + CHUNK)) {
      if (op.type === 'delete') batch.delete(op.ref);
      else batch.set(op.ref, op.data);
    }
    await batch.commit();
  }
}

/**
 * Espeja una coleccion entera: borra todos los docs existentes y escribe `records` con el id que
 * calcula `idFn`. Un id duplicado (puede pasar en sampleFlights) se resuelve con sufijo -2, -3...
 * y queda avisado por consola en vez de pisar un documento en silencio.
 */
async function mirror(collectionName, records, idFn, meta) {
  const docs = new Map();
  const updatedAt = Date.now();
  for (const record of records) {
    let id = String(idFn(record));
    if (docs.has(id)) {
      let n = 2;
      while (docs.has(`${id}-${n}`)) n++;
      console.warn(`  aviso: id duplicado "${id}" en ${collectionName}, se usa "${id}-${n}"`);
      id = `${id}-${n}`;
    }
    // Mismo sello que pone /admin al guardar (ver AGENTS.md): sin el, un documento subido por
    // este script no aparece en el orden por fecha de modificacion.
    docs.set(id, sanitizeForFirestore({ ...record, _meta: meta, updatedAt }));
  }

  const colRef = db.collection(collectionName);
  const existing = await colRef.listDocuments();
  await commitInChunks(existing.map((ref) => ({ type: 'delete', ref })));
  await commitInChunks([...docs.entries()].map(([id, data]) => ({ type: 'set', ref: colRef.doc(id), data })));

  console.log(`  ${collectionName.padEnd(20)} ${docs.size} documentos`);
}

const only = new Set(process.argv.slice(2));
const wants = (collectionName) => only.size === 0 || only.has(collectionName);

async function main() {
  console.log(
    only.size === 0
      ? `Subiendo data/*.json a Firestore (las 19 colecciones)...\n`
      : `Subiendo solo: ${[...only].join(', ')}...\n`
  );

  if (wants('fixes')) {
    const fixes = read('fixes.json');
    await mirror('fixes', fixes.fixes, (r) => r.ident, fixes._meta);
  }

  if (wants('procedures')) {
    const procedures = read('procedures.json');
    await mirror('procedures', procedures.procedures, (r) => r.ident, procedures._meta);
  }

  if (wants('airways')) {
    const airways = read('airways.json');
    await mirror('airways', airways.airways, (r) => r.ident, airways._meta);
  }

  if (wants('runways')) {
    const runways = read('runways.json');
    await mirror('runways', runways.runways, (r) => r.ident, runways._meta);
  }

  if (wants('approaches')) {
    const approaches = read('approaches.json');
    await mirror('approaches', approaches.approaches, (r) => r.code, approaches._meta);
  }

  if (wants('holdings')) {
    const holdings = read('holdings.json');
    await mirror('holdings', holdings.holdings, (r) => r.fix, holdings._meta);
  }

  if (wants('performance')) {
    const performance = read('performance.json');
    await mirror('performance', performance.performance, (r) => r.level, performance._meta);
  }

  if (wants('categoryPerformance')) {
    const categoryPerformance = read('category-performance.json');
    await mirror(
      'categoryPerformance',
      categoryPerformance.categoryPerformance,
      (r) => `${r.category}-${r.level}`,
      categoryPerformance._meta
    );
  }

  if (wants('aircraftTypes')) {
    const aircraftTypes = read('aircraft-types.json');
    await mirror('aircraftTypes', aircraftTypes.aircraftTypes, (r) => r.icao, aircraftTypes._meta);
  }

  if (wants('fleet')) {
    const fleet = read('fleet.json');
    await mirror('fleet', fleet.fleet, (r) => r.registration, fleet._meta);
  }

  if (wants('operators')) {
    const operators = read('operators.json');
    await mirror('operators', operators.operators, (r) => r.icaoPrefix, operators._meta);
  }

  if (wants('sampleFlights')) {
    const sampleFlights = read('sample-flights.json');
    await mirror('sampleFlights', sampleFlights.sampleFlights, (r) => r.callsign, sampleFlights._meta);
  }

  if (wants('ssrBlocks')) {
    const ssr = read('ssr.json');
    await mirror('ssrBlocks', ssr.blocks, (r) => r.base, ssr._meta);
  }

  if (wants('units')) {
    const units = read('units.json');
    await mirror('units', units.units, (r) => r.id, units._meta);
  }

  if (wants('radars')) {
    const radars = read('radars.json');
    await mirror('radars', radars.radars, (r) => slugify(r.equipment), radars._meta);
  }

  if (wants('separation')) {
    const separation = read('separation.json');
    await mirror(
      'separation',
      separation.separation,
      (r) => `${r.runway}-dep${r.withDepartures}-sivigats${r.sivigats}-lvp${r.lvp}`,
      separation._meta
    );
  }

  if (wants('tma')) {
    const tma = read('tma.json');
    await mirror('tma', [tma.tma], () => 'scel', tma._meta);
  }

  if (wants('aerodromes')) {
    const aerodromes = read('aerodromes.json');
    await mirror('aerodromes', aerodromes.aerodromes, (r) => r.icao, aerodromes._meta);
  }

  if (wants('flightRoutes')) {
    const flightRoutes = read('flight-routes.json');
    await mirror('flightRoutes', flightRoutes.flightRoutes, (r) => r.callsign, flightRoutes._meta);
  }

  console.log(`\nListo.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
