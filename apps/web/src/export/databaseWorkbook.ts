/**
 * La base de navegación completa en un Excel: una hoja por colección, una fila por documento.
 *
 * Exporta los documentos tal como están en Firestore, no lo que la app carga en memoria: el store
 * descarta los fixes y procedimientos excluidos y limpia los opcionales vacíos, y una exportación
 * de la base tiene que mostrar también eso. Las columnas siguen el orden de los campos de /admin;
 * después van los campos que el esquema no declara (`_meta`, `_review`) y al final `updatedAt`.
 * La primera fila es el nombre del campo en Firestore y la segunda su rótulo en /admin.
 */

import type { Cell, Row, SheetSpec } from './xlsx.js';

export interface ExportedDoc {
  readonly id: string;
  readonly data: Readonly<Record<string, unknown>>;
}

export interface ExportedCollection {
  readonly collection: string;
  /** Campos de la colección en /admin, en su orden, con su rótulo. */
  readonly fields: readonly { readonly key: string; readonly label: string }[];
  readonly docs: readonly ExportedDoc[];
}

/** Lo que admite una celda de Excel; lo que sobra se corta y lo dice. */
const EXCEL_CELL_LIMIT = 32_767;

const HEADER = { fontWeight: 'bold' } as const;
const LABEL = { fontStyle: 'italic', textColor: '#555555', bottomBorderStyle: 'thin' } as const;

const DATE_FORMAT = 'yyyy-mm-dd hh:mm';

function text(value: string): string {
  if (value.length <= EXCEL_CELL_LIMIT) return value;
  const note = ` … [recortado: ${value.length} caracteres en Firestore]`;
  return value.slice(0, EXCEL_CELL_LIMIT - note.length) + note;
}

const isPrimitive = (v: unknown): v is string | number | boolean =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/** Un Timestamp de Firestore sin importar el SDK: lo reconoce por `toDate()`. */
const isTimestamp = (v: unknown): v is { toDate(): Date } =>
  typeof v === 'object' && v !== null && typeof (v as { toDate?: unknown }).toDate === 'function';

/**
 * El valor de un campo como celda. `updatedAt` (epoch ms) sale como fecha; una lista de valores
 * simples, separada por comas («UMKAL, LOSAN»); un objeto o una lista de objetos, como JSON, que
 * es la forma exacta en que está guardado.
 */
export function cellOf(key: string, value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (key === 'updatedAt' && typeof value === 'number') return { value: new Date(value), type: Date, format: DATE_FORMAT };
  if (value instanceof Date) return { value, type: Date, format: DATE_FORMAT };
  if (isTimestamp(value)) return { value: value.toDate(), type: Date, format: DATE_FORMAT };
  if (typeof value === 'string') return text(value);
  if (isPrimitive(value)) return value;
  if (Array.isArray(value) && value.every(isPrimitive)) return text(value.join(', '));
  return text(JSON.stringify(value));
}

/** Las columnas de una colección: id, los campos de /admin, los no declarados y `updatedAt`. */
export function columnsOf(collection: ExportedCollection): readonly string[] {
  const declared = collection.fields.map((f) => f.key);
  const known = new Set(['id', 'updatedAt', ...declared]);
  const extra = new Set<string>();
  let stamped = false;
  for (const doc of collection.docs) {
    for (const key of Object.keys(doc.data)) {
      if (key === 'updatedAt') stamped = true;
      else if (!known.has(key)) extra.add(key);
    }
  }
  return ['id', ...declared, ...[...extra].sort(), ...(stamped ? ['updatedAt'] : [])];
}

export function collectionSheet(collection: ExportedCollection): SheetSpec {
  const columns = columnsOf(collection);
  const labels = new Map(collection.fields.map((f) => [f.key, f.label]));
  labels.set('id', 'Documento');
  labels.set('updatedAt', 'Última edición');
  const docs = [...collection.docs].sort((a, b) => a.id.localeCompare(b.id, 'es', { numeric: true }));
  const rows: Row[] = [
    columns.map((key) => ({ ...HEADER, value: key })),
    columns.map((key) => ({ ...LABEL, value: labels.get(key) ?? '' })),
    ...docs.map((doc) => columns.map((key) => (key === 'id' ? doc.id : cellOf(key, doc.data[key])))),
  ];
  return { name: collection.collection, rows, stickyRows: 2 };
}

/** Una hoja por colección, en el orden de las pestañas de /admin. */
export function databaseSheets(collections: readonly ExportedCollection[]): SheetSpec[] {
  return collections.map(collectionSheet);
}
