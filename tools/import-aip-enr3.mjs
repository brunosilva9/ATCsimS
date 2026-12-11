#!/usr/bin/env node
/**
 * import-aip-enr3.mjs — carga en la base las aerovías del AIP Chile (Vol. I, ENR 3) y los fixes
 * que las forman (N-05).
 *
 *   node tools/import-aip-enr3.mjs                # descarga los PDF y simula
 *   node tools/import-aip-enr3.mjs --dir carpeta  # con los PDF ya descargados, con su nombre del AIP
 *   node tools/import-aip-enr3.mjs --write        # aplica el plan en Firestore de PRODUCCIÓN
 *   node tools/import-aip-enr3.mjs --replace-airways --write  # además reemplaza las aerovías que difieren
 *
 * Requiere pdftotext (Poppler o Xpdf; Git para Windows lo trae en mingw64/bin).
 *
 * Sin --write no escribe nada. Con --write escribe en producción, así que requiere la
 * confirmación del usuario (AGENTS.md › Datos y Firestore). Las reglas del plan están en
 * aip-enr3.mjs: completa la posición de los fixes que no la tienen, crea los fixes y las aerovías
 * que faltan y no pisa ningún valor. Con --replace-airways, además, reemplaza entero cada documento
 * de aerovía cuya secuencia o niveles difieren de los del AIP (y crea la inferior que la base
 * guardaba dentro de un documento «ambos»). Antes de escribir guarda en tools/backups/, que no se
 * versiona, los documentos que va a completar o reemplazar y la lista de los que crea, para poder
 * deshacerlo.
 *
 * El AIP se actualiza por ciclos AIRAC: volver a ejecutarlo con cada enmienda de ENR 3.
 *
 * Usa la service account (tools/serviceAccountKey.json, ver upload-firestore.js).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { AIP_ENR3_BASE_URL, AIP_ENR3_FILES, parseEnr3, planEnr3Import } from './aip-enr3.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const write = args.includes('--write');
const replaceAirways = args.includes('--replace-airways');
const dir = option('--dir');

const KEY_PATH = path.join(here, 'serviceAccountKey.json');
if (!fs.existsSync(KEY_PATH)) {
  console.error(`Falta ${path.relative(process.cwd(), KEY_PATH)} (ver upload-firestore.js).`);
  process.exit(1);
}

/** Los PDF en una carpeta propia: son archivos descargados y solo los lee pdftotext. */
async function pdfFolder() {
  if (dir !== undefined) return dir;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'aip-enr3-'));
  for (const name of AIP_ENR3_FILES) {
    const url = encodeURI(`${AIP_ENR3_BASE_URL}/${name}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`El AIP respondió ${response.status} a ${url}`);
    fs.writeFileSync(path.join(folder, name), Buffer.from(await response.arrayBuffer()));
  }
  console.log(`PDF descargados en ${folder}`);
  return folder;
}

function pdfText(file) {
  try {
    return execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', file, '-'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('No encuentro pdftotext en el PATH (Poppler, Xpdf o Git para Windows).');
    throw error;
  }
}

const folder = await pdfFolder();
const texts = AIP_ENR3_FILES.map((name) => pdfText(path.join(folder, name)));
const routes = parseEnr3(texts);

initializeApp({ credential: cert(JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'))) });
const db = getFirestore();

async function readCollection(collection) {
  const snap = await db.collection(collection).get();
  const docIds = new Map();
  const records = snap.docs.map((d) => {
    const data = d.data();
    // Los segmentos llegan envueltos en { values } (ver wrapNestedArrays en AdminSchema.ts).
    const segments = Array.isArray(data.segments) ? data.segments.map((s) => (Array.isArray(s) ? s : s.values)) : data.segments;
    const record = { ...data, ident: data.ident ?? d.id, ...(segments !== undefined ? { segments } : {}) };
    docIds.set(record.ident, d.id);
    return record;
  });
  return { snap, docIds, records };
}

const fixesCol = await readCollection('fixes');
const airwaysCol = await readCollection('airways');
const plan = planEnr3Import({ fixes: fixesCol.records, airways: airwaysCol.records }, routes);

const list = (items) => (items.length > 0 ? items.join(' ') : '—');
const valid = routes.filter((r) => r.problems.length === 0);
console.log(`\n== AIP Chile ENR 3: ${routes.length} rutas, ${valid.length} validadas contra la distancia de cada tramo.`);
for (const r of plan.unreadable) console.log(`  No se pudo leer ${r.designator} (${r.page}): ${r.problems.join('; ')}`);

console.log(`\n== Fixes. Firestore: ${fixesCol.records.length}.`);
console.log(`Se completa la posición de ${plan.fixFills.length}:`);
for (const { ident, fields } of plan.fixFills) console.log(`  ${ident}: ${fields.lat}, ${fields.lon}`);
console.log(`Se crean ${plan.fixCreates.length}, de alcance ENR:`);
console.log(`  ${list(plan.fixCreates.map((c) => c.ident))}`);
const near = plan.fixCreates.filter((c) => c.nearScelNm !== null);
console.log(`De ellos, a menos de 60 NM de SCEL (revisar si son del TMA): ${list(near.map((c) => `${c.ident} (${c.nearScelNm} NM)`))}`);
console.log('A revisar en /admin (no se cambian):');
for (const { ident, message } of plan.fixDifferences) console.log(`  ${ident}: ${message}`);
if (plan.fixDifferences.length === 0) console.log('  —');

console.log(`\n== Aerovías. Firestore: ${airwaysCol.records.length}.`);
console.log(`Se crean ${plan.airwayCreates.length}:`);
console.log(`  ${list(plan.airwayCreates.map((c) => `${c.ident}${c.record.levels === 'both' ? '*' : ''}`))}`);
console.log('  (* superior e inferior con el mismo recorrido, en un solo documento)');
console.log(replaceAirways ? 'Se reemplazan con la del AIP (--replace-airways):' : 'A revisar en /admin (no se cambian sin --replace-airways):');
for (const { ident, message } of plan.airwayDifferences) console.log(`  ${ident}: ${message}`);
if (plan.airwayDifferences.length === 0) console.log('  —');

if (!write) {
  console.log('\nSimulación: no se escribió nada. Con --write se aplica en producción.');
  process.exit(0);
}

// Firestore no admite un arreglo dentro de otro: cada segmento va como { values: [...] }, igual
// que en /admin y upload-firestore.js.
const wrap = (record) =>
  record.segments === undefined ? record : { ...record, segments: record.segments.map((values) => ({ values })) };

const writes = [
  {
    collection: 'fixes',
    snap: fixesCol.snap,
    fills: plan.fixFills.map(({ ident, fields }) => ({ docId: fixesCol.docIds.get(ident), fields })),
    creates: plan.fixCreates.map(({ ident, record }) => ({ docId: ident, record })),
  },
  {
    collection: 'airways',
    snap: airwaysCol.snap,
    fills: [],
    creates: [
      ...plan.airwayCreates.map(({ ident, record }) => ({ docId: ident, record: wrap(record) })),
      ...(replaceAirways ? plan.airwayReplacements.filter((r) => !r.existing) : []).map(({ ident, record }) => ({
        docId: ident,
        record: wrap(record),
      })),
    ],
    // Reemplazo entero, sin merge: un documento con `segments` de la planilla los conservaría, y
    // el mapa los prefiere a `fixes`.
    replaces: (replaceAirways ? plan.airwayReplacements.filter((r) => r.existing) : []).map(({ ident, record }) => ({
      docId: airwaysCol.docIds.get(ident),
      record: wrap(record),
    })),
  },
];

const backupDir = path.join(here, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
// Toda escritura en la base sella updatedAt (AGENTS.md). Un fix existente se completa con merge,
// que no borra ni pisa otros campos; uno nuevo se crea con create(), que falla si ya existe.
// Los fixes van primero: una aerovía nueva no debe citar un fix que todavía no existe.
const updatedAt = Date.now();
for (const { collection, snap, fills, creates, replaces = [] } of writes) {
  if (fills.length === 0 && creates.length === 0 && replaces.length === 0) continue;
  const touched = new Set([...fills, ...replaces].map((f) => f.docId));
  const backup = {
    updated: snap.docs.filter((d) => touched.has(d.id)).map((d) => ({ id: d.id, data: d.data() })),
    created: creates.map((c) => c.docId),
  };
  const backupFile = path.join(backupDir, `aip-enr3-${collection}-${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
  console.log(`\nRespaldo de ${backup.updated.length} documentos y ${backup.created.length} nuevos de ${collection} en ${path.relative(process.cwd(), backupFile)}.`);

  const ops = [
    ...fills.map(({ docId, fields }) => (batch) =>
      batch.set(db.collection(collection).doc(docId), { ...fields, updatedAt }, { merge: true })
    ),
    ...creates.map(({ docId, record }) => (batch) =>
      batch.create(db.collection(collection).doc(docId), { ...record, updatedAt })
    ),
    ...replaces.map(({ docId, record }) => (batch) => batch.set(db.collection(collection).doc(docId), { ...record, updatedAt })),
  ];
  for (let i = 0; i < ops.length; i += 500) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + 500)) op(batch);
    await batch.commit();
  }
  console.log(`${collection}: escritos ${fills.length} completados, ${replaces.length} reemplazados y ${creates.length} nuevos.`);
}
