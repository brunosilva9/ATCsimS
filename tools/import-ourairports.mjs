#!/usr/bin/env node
/**
 * import-ourairports.mjs — completa `aerodromes` con OurAirports para el mapa (N-05).
 *
 *   node tools/import-ourairports.mjs                   # simula: descarga, compara y muestra el plan
 *   node tools/import-ourairports.mjs --file a.csv      # con un airports.csv ya descargado
 *   node tools/import-ourairports.mjs --country AR      # otro país para los registros nuevos (CL por defecto)
 *   node tools/import-ourairports.mjs --write           # aplica el plan en Firestore de PRODUCCIÓN
 *
 * Sin --write no escribe nada. Con --write escribe en producción, así que requiere la
 * confirmación del usuario (AGENTS.md › Datos y Firestore). Las reglas del plan están en
 * ourairports.mjs: completa campos vacíos sin pisar ninguno y crea los aeródromos del país con
 * código OACI. Antes de escribir guarda los documentos que va a tocar en tools/backups/, que no
 * se versiona.
 *
 * Usa la service account (tools/serviceAccountKey.json, ver upload-firestore.js).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cert, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { OURAIRPORTS_URL, parseCsv, planAerodromeImport } from './ourairports.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};
const write = args.includes('--write');
const country = option('--country') ?? 'CL';
const file = option('--file');

const KEY_PATH = path.join(here, 'serviceAccountKey.json');
if (!fs.existsSync(KEY_PATH)) {
  console.error(`Falta ${path.relative(process.cwd(), KEY_PATH)} (ver upload-firestore.js).`);
  process.exit(1);
}

async function readCsv() {
  if (file !== undefined) return fs.readFileSync(file, 'utf8');
  const response = await fetch(OURAIRPORTS_URL);
  if (!response.ok) throw new Error(`OurAirports respondió ${response.status} a ${OURAIRPORTS_URL}`);
  return response.text();
}

initializeApp({ credential: cert(JSON.parse(fs.readFileSync(KEY_PATH, 'utf8'))) });
const db = getFirestore();

const rows = parseCsv(await readCsv());
const snap = await db.collection('aerodromes').get();
const existing = snap.docs.map((d) => ({ ...d.data(), icao: d.data().icao ?? d.id }));
const plan = planAerodromeImport(existing, rows, country);

console.log(`OurAirports: ${rows.length} filas. Firestore: ${existing.length} aeródromos.\n`);
console.log(`Se completan ${plan.fills.length} registros existentes:`);
for (const { icao, fields } of plan.fills) console.log(`  ${icao}: ${Object.keys(fields).join(', ')}`);
console.log(`\nSe crean ${plan.creates.length} aeródromos de ${country} con código OACI:`);
console.log(`  ${plan.creates.map((c) => c.icao).join(' ') || '—'}`);
console.log(`\nA revisar en /admin (no se cambian):`);
for (const { icao, message } of plan.differences) console.log(`  ${icao}: ${message}`);
if (plan.differences.length === 0) console.log('  —');
console.log(`\nSin correspondencia en OurAirports: ${plan.unmatched.join(' ') || '—'}`);

if (!write) {
  console.log('\nSimulación: no se escribió nada. Con --write se aplica en producción.');
  process.exit(0);
}

const backupDir = path.join(here, 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const touched = new Set(plan.fills.map((f) => f.icao));
const backup = snap.docs.filter((d) => touched.has(d.data().icao ?? d.id)).map((d) => ({ id: d.id, data: d.data() }));
const backupFile = path.join(backupDir, `aerodromes-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
console.log(`\nRespaldo de ${backup.length} documentos en ${path.relative(process.cwd(), backupFile)}.`);

// Toda escritura en la base sella updatedAt (AGENTS.md). Un registro existente se completa con
// merge, que no borra ni pisa campos que no estén en `fields`; uno nuevo se crea con create(),
// que falla si el documento ya existe en vez de reemplazarlo.
const updatedAt = Date.now();
const ops = [
  ...plan.fills.map(({ icao, fields }) => (batch) =>
    batch.set(db.collection('aerodromes').doc(icao), { ...fields, updatedAt }, { merge: true })
  ),
  ...plan.creates.map(({ icao, record }) => (batch) =>
    batch.create(db.collection('aerodromes').doc(icao), { ...record, updatedAt })
  ),
];
for (let i = 0; i < ops.length; i += 500) {
  const batch = db.batch();
  for (const op of ops.slice(i, i + 500)) op(batch);
  await batch.commit();
}
console.log(`Escritos ${plan.fills.length} completados y ${plan.creates.length} nuevos.`);
