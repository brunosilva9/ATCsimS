/**
 * Lee de Firestore las colecciones de /admin y descarga la base en un Excel. Solo lee: no toca
 * ningún documento. Va aparte de `databaseWorkbook.ts` para que el armado de las hojas se pruebe
 * sin Firebase.
 */

import { collection, getDocs } from 'firebase/firestore';

import { db } from '../lib/firebase.js';
import { ADMIN_SCHEMAS } from '../routes/AdminSchema.js';
import { databaseSheets, type ExportedCollection } from './databaseWorkbook.js';
import { downloadWorkbook, fileDate } from './xlsx.js';

export async function exportDatabase(now: Date = new Date()): Promise<void> {
  const collections: ExportedCollection[] = await Promise.all(
    ADMIN_SCHEMAS.map(async (schema) => {
      const snapshot = await getDocs(collection(db, schema.collection));
      return {
        collection: schema.collection,
        fields: schema.fields.map((f) => ({ key: f.key, label: f.label })),
        docs: snapshot.docs.map((d) => ({ id: d.id, data: d.data() })),
      };
    })
  );
  await downloadWorkbook(`atcsims-base-${fileDate(now)}.xlsx`, databaseSheets(collections));
}
