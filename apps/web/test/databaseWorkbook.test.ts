import { describe, expect, it } from 'vitest';

import { cellOf, collectionSheet, columnsOf, databaseSheets, type ExportedCollection } from '../src/export/databaseWorkbook.js';

const operators: ExportedCollection = {
  collection: 'operators',
  fields: [
    { key: 'icaoPrefix', label: 'Prefijo OACI' },
    { key: 'name', label: 'Nombre' },
    { key: 'telephony', label: 'Callsign (designador radiotelefónico)' },
  ],
  docs: [
    { id: 'SKU', data: { icaoPrefix: 'SKU', name: 'Sky Airline', telephony: 'SKY', updatedAt: Date.UTC(2026, 11, 9, 15, 30) } },
    { id: 'LAN', data: { icaoPrefix: 'LAN', name: 'LATAM Airlines Chile', _meta: { source: 'planilla' } } },
  ],
};

describe('exportación de la base a Excel', () => {
  it('ordena las columnas: id, los campos de /admin, los no declarados y updatedAt al final', () => {
    expect(columnsOf(operators)).toEqual(['id', 'icaoPrefix', 'name', 'telephony', '_meta', 'updatedAt']);
  });

  it('sin documentos sellados no agrega la columna updatedAt', () => {
    expect(columnsOf({ ...operators, docs: [operators.docs[1]!] })).not.toContain('updatedAt');
  });

  it('pone el nombre del campo y su rótulo de /admin arriba, y los documentos por id', () => {
    const sheet = collectionSheet(operators);
    expect(sheet.name).toBe('operators');
    expect(sheet.stickyRows).toBe(2);
    const [keys, labels, first, second] = sheet.rows;
    expect(keys?.map((c) => (c as { value: string }).value)).toEqual(columnsOf(operators));
    expect((labels?.[3] as { value: string }).value).toBe('Callsign (designador radiotelefónico)');
    expect((labels?.[5] as { value: string }).value).toBe('Última edición');
    expect(first?.slice(0, 4)).toEqual(['LAN', 'LAN', 'LATAM Airlines Chile', null]);
    expect(first?.[4]).toBe('{"source":"planilla"}');
    expect(second?.[0]).toBe('SKU');
    expect(second?.[5]).toMatchObject({ type: Date, value: new Date(Date.UTC(2026, 11, 9, 15, 30)) });
  });

  it('escribe las listas simples separadas por comas y lo estructurado como JSON', () => {
    expect(cellOf('fixes', ['UMKAL', 'LOSAN'])).toBe('UMKAL, LOSAN');
    expect(cellOf('legs', [{ fix: 'UMKAL', alt: 240 }])).toBe('[{"fix":"UMKAL","alt":240}]');
    expect(cellOf('lat', -33.39)).toBe(-33.39);
    expect(cellOf('isCallsign', false)).toBe(false);
    expect(cellOf('country', null)).toBeNull();
    expect(cellOf('when', { toDate: () => new Date(0) })).toMatchObject({ type: Date, value: new Date(0) });
  });

  it('un valor más largo que una celda de Excel se corta y lo dice', () => {
    const value = cellOf('_meta', 'x'.repeat(40_000)) as string;
    expect(value.length).toBeLessThanOrEqual(32_767);
    expect(value).toContain('[recortado: 40000 caracteres en Firestore]');
  });

  it('arma una hoja por colección, en el orden recibido', () => {
    const sheets = databaseSheets([operators, { collection: 'fixes', fields: [{ key: 'ident', label: 'Designador' }], docs: [] }]);
    expect(sheets.map((s) => s.name)).toEqual(['operators', 'fixes']);
    expect(sheets[1]?.rows).toHaveLength(2);
  });
});
