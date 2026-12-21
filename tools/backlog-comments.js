#!/usr/bin/env node
/**
 * backlog-comments.js — los comentarios que deja el ATC en /backlog (N-09). Solo lectura.
 *
 *   node tools/backlog-comments.js            # todos, agrupados por item
 *   node tools/backlog-comments.js N-07       # solo los de N-07
 *   node tools/backlog-comments.js N-06 N-07  # varios
 *   node tools/backlog-comments.js general    # «Sugerencias y errores» (N-22)
 *
 * Quien trabaja un item los lee antes de empezar (skill `backlog`): ahi estan las fuentes y los
 * valores que el ATC no puede dejar en el repositorio. Marca como cerrado el item que ya no esta
 * en docs/BACKLOG.md, porque sus comentarios se conservan. «Sugerencias y errores» no es un item:
 * sale primero, con el tipo de cada entrada (recomendacion, sugerencia o error).
 *
 * Usa la service account (tools/serviceAccountKey.json, ver upload-firestore.js), que no pasa
 * por firestore.rules: lee aunque la regla de backlogComments no este publicada. No escribe nada.
 */

const fs = require('fs');
const path = require('path');

const KEY_PATH = path.join(__dirname, 'serviceAccountKey.json');
if (!fs.existsSync(KEY_PATH)) {
  console.error(`Falta ${path.relative(process.cwd(), KEY_PATH)} (ver upload-firestore.js).`);
  process.exit(1);
}

// API modular: firebase-admin 14 ya no trae admin.credential ni admin.firestore() (N-17).
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
initializeApp({ credential: cert(require(KEY_PATH)) });

const BACKLOG = path.resolve(__dirname, '..', 'docs', 'BACKLOG.md');
// Item abierto -> su etiqueta (ATC o Dev), y el identificador anterior de los promovidos: un
// comentario dejado en M-02 es de N-24 (M-02). Mismo criterio que apps/web/src/lib/backlog.ts.
const openItems = new Map();
const formerIds = new Map();
for (const m of fs
  .readFileSync(BACKLOG, 'utf8')
  .matchAll(/^### ([NM]-\d+)(?: \(([NM]-\d+)\))? · .+\r?\n\r?\n(?:\*\*Etiqueta\.\*\* (ATC|Dev))?/gm)) {
  openItems.set(m[1], m[3] ?? null);
  if (m[2]) formerIds.set(m[2], m[1]);
}
const currentId = (itemId) => formerIds.get(itemId) ?? itemId;

// El mismo valor que FEEDBACK_ITEM en apps/web/src/lib/backlog.ts y que firestore.rules.
const FEEDBACK_ITEM = 'general';
const KIND_LABEL = { recomendacion: 'Recomendación', sugerencia: 'Sugerencia', error: 'Error' };

const wanted = new Set(
  process.argv.slice(2).map((a) => (a.toLowerCase() === FEEDBACK_ITEM ? a : currentId(a.toUpperCase())))
);

const stamp = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

async function main() {
  const snap = await getFirestore().collection('backlogComments').get();
  const byItem = new Map();
  for (const d of snap.docs) {
    const c = d.data();
    const id = c.itemId === FEEDBACK_ITEM ? c.itemId : currentId(String(c.itemId));
    if (wanted.size > 0 && !wanted.has(id)) continue;
    if (!byItem.has(id)) byItem.set(id, []);
    byItem.get(id).push(c);
  }

  if (byItem.size === 0) {
    console.log(
      wanted.size > 0 ? `Sin comentarios para ${process.argv.slice(2).join(', ')}.` : 'Sin comentarios.'
    );
    return;
  }

  const ids = [...byItem.keys()].sort((a, b) =>
    a === FEEDBACK_ITEM ? -1 : b === FEEDBACK_ITEM ? 1 : a.localeCompare(b, 'es', { numeric: true })
  );
  for (const id of ids) {
    const list = byItem.get(id).sort((a, b) => a.createdAt - b.createdAt);
    const plural = list.length === 1 ? '' : 's';
    if (id === FEEDBACK_ITEM) {
      console.log(`\nSugerencias y errores · ${list.length} entrada${plural}`);
    } else {
      const state = !openItems.has(id)
        ? ' (cerrado)'
        : openItems.get(id) !== null
          ? ` [${openItems.get(id)}]`
          : '';
      console.log(`\n${id}${state} · ${list.length} comentario${plural}`);
    }
    for (const c of list) {
      const edited = c.updatedAt - c.createdAt > 1000 ? `, editado ${stamp(c.updatedAt)}` : '';
      // Dejado con el identificador anterior del item (antes de pasar a Next).
      const former = c.itemId !== id ? `(en ${c.itemId}) ` : '';
      const kind = c.kind ? `[${KIND_LABEL[c.kind] ?? c.kind}] ` : '';
      console.log(
        `\n  ${kind}${former}${stamp(c.createdAt)} · ${c.authorEmail || 'sin autor'}${edited}`
      );
      for (const line of String(c.text).split('\n')) console.log(`    ${line}`);
    }
  }
  console.log('');
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
