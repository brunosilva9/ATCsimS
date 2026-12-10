#!/usr/bin/env node
/**
 * import-ourairports.mjs — completa la base con OurAirports: aeródromos para el mapa (N-05), y
 * umbrales de pista y radioayudas para el simulador radar (N-13).
 *
 *   node tools/import-ourairports.mjs                    # simula los tres conjuntos
 *   node tools/import-ourairports.mjs runways navaids    # solo los conjuntos nombrados
 *   node tools/import-ourairports.mjs --dir carpeta      # con airports.csv, runways.csv y navaids.csv ya descargados
 *   node tools/import-ourairports.mjs --country AR       # otro país (CL por defecto)
 *   node tools/import-ourairports.mjs navaids --write    # aplica el plan en Firestore de PRODUCCIÓN
 *
 * Conjuntos: `aerodromes` (colección aerodromes), `runways` (umbrales de runways) y `navaids`
 * (fixes de tipo VOR y NDB).
 *
 * Sin --write no escribe nada. Con --write escribe en producción, así que requiere la
 * confirmación del usuario (AGENTS.md › Datos y Firestore). Las reglas del plan están en
 * ourairports.mjs: completa campos vacíos sin pisar ninguno, y solo crea aeródromos. Antes de
 * escribir guarda los documentos que va a tocar en tools/backups/, que no se versiona.
 *
 * Usa la service account (tools/serviceAccountKey.json, ver upload-firestore.js).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import {
  OURAIRPORTS_BASE_URL,
  OURAIRPORTS_FILES,
  parseCsv,
  planAerodromeImport,
  planNavaidImport,
  planRunwayImport,
} from './ourairports.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const write = args.includes('--write');
const country = option('--country') ?? 'CL';
const dir = option('--dir');

const DATASETS = Object.keys(OURAIRPORTS_FILES);
const named = args.filter((a) => DATASETS.includes(a));
const unknown = args.filter(
  (a, i) => !a.startsWith('--') && !DATASETS.includes(a) && !['--dir', '--country'].includes(args[i - 1])
);
if (unknown.length > 0) {
  console.error(`No conozco ${unknown.join(', ')}. Conjuntos: ${DATASETS.join(', ')}.`);
  process.exit(1);
}
const selected = named.length > 0 ? named : DATASETS;

const KEY_PATH = path.join(here, 'serviceAccountKey.json');
if (!fs.existsSync(KEY_PATH)) {
  console.error(`Falta ${path.relative(process.cwd(), KEY_PATH)} (ver upload-firestore.js).`);
  process.exit(1);
}

async function readCsv(dataset) {
  const name = OURAIRPORTS_FILES[dataset];
  if (dir !== undefined) return parseCsv(fs.readFileSync(path.join(dir, name), 'utf8'));
  const url = `${OURAIRPORTS_BASE_URL}/${name}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`OurAirports respondió ${response.status} a ${url}`);
  return parseCsv(await response.text());
}

initializeApp({ credential: cert(JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'))) });
const db = getFirestore();

/** Los documentos de una colección, con el campo que los identifica y su id de documento. */
async function readCollection(collection, key) {
  const snap = await db.collection(collection).get();
  const docIds = new Map();
  const records = snap.docs.map((d) => {
    const record = { ...d.data(), [key]: d.data()[key] ?? d.id };
    docIds.set(record[key], d.id);
    return record;
  });
  return { snap, docIds, records };
}

const show = (fields) =>
  Object.entries(fields)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
const list = (items) => (items.length > 0 ? items.join(' ') : '—');

/** Lo que se escribe: completados (merge) y nuevos (create), por colección. */
const writes = [];

if (selected.includes('aerodromes')) {
  const rows = await readCsv('aerodromes');
  const { snap, docIds, records } = await readCollection('aerodromes', 'icao');
  const plan = planAerodromeImport(records, rows, country);
  console.log(`\n== Aeródromos. OurAirports: ${rows.length} filas. Firestore: ${records.length}.`);
  console.log(`Se completan ${plan.fills.length} registros existentes:`);
  for (const { icao, fields } of plan.fills) console.log(`  ${icao}: ${Object.keys(fields).join(', ')}`);
  console.log(`Se crean ${plan.creates.length} aeródromos de ${country} con código OACI:`);
  console.log(`  ${list(plan.creates.map((c) => c.icao))}`);
  console.log('A revisar en /admin (no se cambian):');
  for (const { icao, message } of plan.differences) console.log(`  ${icao}: ${message}`);
  if (plan.differences.length === 0) console.log('  —');
  console.log(`Sin correspondencia en OurAirports: ${list(plan.unmatched)}`);
  writes.push({
    collection: 'aerodromes',
    snap,
    fills: plan.fills.map(({ icao, fields }) => ({ docId: docIds.get(icao), fields })),
    creates: plan.creates.map(({ icao, record }) => ({ docId: icao, record })),
  });
}

if (selected.includes('runways')) {
  const rows = await readCsv('runways');
  const { snap, docIds, records } = await readCollection('runways', 'ident');
  const plan = planRunwayImport(records, rows);
  console.log(`\n== Umbrales de pista. OurAirports: ${rows.length} filas. Firestore: ${records.length} sentidos de pista.`);
  console.log(`Se completan ${plan.fills.length}:`);
  for (const { aerodrome, ident, fields } of plan.fills) console.log(`  ${aerodrome} ${ident}: ${show(fields)}`);
  console.log('A revisar en /admin (no se cambian):');
  for (const { aerodrome, ident, message } of plan.differences) console.log(`  ${aerodrome} ${ident}: ${message}`);
  if (plan.differences.length === 0) console.log('  —');
  console.log(`Sin correspondencia en OurAirports: ${list(plan.unmatched)}`);
  writes.push({
    collection: 'runways',
    snap,
    fills: plan.fills.map(({ ident, fields }) => ({ docId: docIds.get(ident), fields })),
    creates: [],
  });
}

if (selected.includes('navaids')) {
  const rows = await readCsv('navaids');
  const { snap, docIds, records } = await readCollection('fixes', 'ident');
  const plan = planNavaidImport(records, rows, country);
  const navaids = records.filter((f) => f.type === 'VOR' || f.type === 'NDB').length;
  console.log(`\n== Radioayudas. OurAirports: ${rows.length} filas. Firestore: ${navaids} fixes VOR o NDB.`);
  console.log(`Se completan ${plan.fills.length}:`);
  for (const { ident, fields } of plan.fills) console.log(`  ${ident}: ${show(fields)}`);
  console.log('A revisar en /admin (no se cambian):');
  for (const { ident, message } of plan.differences) console.log(`  ${ident}: ${message}`);
  if (plan.differences.length === 0) console.log('  —');
  console.log(`Sin correspondencia en OurAirports: ${list(plan.unmatched)}`);
  console.log(`En OurAirports (${country}) y no en la base, no se crean: ${plan.notInBase.length}`);
  console.log(`  ${list(plan.notInBase)}`);
  writes.push({
    collection: 'fixes',
    snap,
    fills: plan.fills.map(({ ident, fields }) => ({ docId: docIds.get(ident), fields })),
    creates: [],
  });
}

if (!write) {
  console.log('\nSimulación: no se escribió nada. Con --write se aplica en producción.');
  process.exit(0);
}

const backupDir = path.join(here, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
// Toda escritura en la base sella updatedAt (AGENTS.md). Un registro existente se completa con
// merge, que no borra ni pisa campos que no estén en `fields`; uno nuevo se crea con create(),
// que falla si el documento ya existe en vez de reemplazarlo.
const updatedAt = Date.now();
for (const { collection, snap, fills, creates } of writes) {
  if (fills.length === 0 && creates.length === 0) continue;
  const touched = new Set(fills.map((f) => f.docId));
  const backup = snap.docs.filter((d) => touched.has(d.id)).map((d) => ({ id: d.id, data: d.data() }));
  const backupFile = path.join(backupDir, `${collection}-${stamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
  console.log(`\nRespaldo de ${backup.length} documentos de ${collection} en ${path.relative(process.cwd(), backupFile)}.`);

  const ops = [
    ...fills.map(({ docId, fields }) => (batch) =>
      batch.set(db.collection(collection).doc(docId), { ...fields, updatedAt }, { merge: true })
    ),
    ...creates.map(({ docId, record }) => (batch) =>
      batch.create(db.collection(collection).doc(docId), { ...record, updatedAt })
    ),
  ];
  for (let i = 0; i < ops.length; i += 500) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + 500)) op(batch);
    await batch.commit();
  }
  console.log(`${collection}: escritos ${fills.length} completados y ${creates.length} nuevos.`);
}
