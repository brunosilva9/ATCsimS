/**
 * El Excel sale apaisado y ajustado al ancho de la página: lo comprueba sobre el archivo generado
 * por la librería, no solo sobre la función que retoca el XML, porque si la librería cambia su
 * marcado el ajuste podría dejar de aplicarse sin que nada fallara.
 */

import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';

import { fitColumnWidths, fitToPageWidthXml, sheetName, workbookBytes } from '../src/export/xlsx.js';

describe('nombre de hoja', () => {
  it('quita los caracteres que Excel no admite y corta en 31', () => {
    expect(sheetName('fixes')).toBe('fixes');
    expect(sheetName('a/b:c?d*e[f]g\\h')).toBe('a b c d e f g h');
    expect(sheetName('x'.repeat(40))).toHaveLength(31);
    expect(sheetName('  ')).toBe('Hoja');
  });
});

describe('ajuste al ancho de la página', () => {
  const xml =
    '<?xml version="1.0" ?><worksheet xmlns="x"><dimension ref="A1"/><sheetData/>' +
    '<pageMargins left="0.7"/><pageSetup orientation="landscape"/></worksheet>';

  it('agrega sheetPr como primer hijo y el ajuste a una página de ancho en A4', () => {
    const out = fitToPageWidthXml(xml);
    expect(out).toContain('<worksheet xmlns="x"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension');
    expect(out).toContain('<pageSetup orientation="landscape" paperSize="9" fitToWidth="1" fitToHeight="0"/>');
  });

  it('aplicado dos veces deja el mismo XML', () => {
    expect(fitToPageWidthXml(fitToPageWidthXml(xml))).toBe(fitToPageWidthXml(xml));
  });

  it('llega al archivo: cada hoja apaisada, ajustada al ancho y con su nombre', async () => {
    const bytes = await workbookBytes([
      { name: 'fixes', rows: [['ident', 'lat'], ['UMKAL', -33.1]], stickyRows: 1 },
      { name: 'operators', rows: [['icaoPrefix'], ['SKU']] },
    ]);
    const files = unzipSync(new Uint8Array(bytes));
    const workbook = strFromU8(files['xl/workbook.xml']!);
    expect(workbook).toContain('name="fixes"');
    expect(workbook).toContain('name="operators"');
    for (const name of ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml']) {
      const sheet = strFromU8(files[name]!);
      expect(sheet).toMatch(/<worksheet[^>]*><sheetPr><pageSetUpPr fitToPage="1"\/><\/sheetPr>/);
      expect(sheet).toMatch(/<pageSetup[^>]*orientation="landscape"[^>]*fitToWidth="1" fitToHeight="0"\/>/);
    }
  });
});

describe('ancho de columnas', () => {
  it('sigue al texto más largo, con un mínimo y un máximo', () => {
    expect(fitColumnWidths([['UMKAL', 'x'.repeat(80)], [{ value: 'SPEEDBIRD' }, null]])).toEqual([11, 48]);
    expect(fitColumnWidths([['a']])).toEqual([6]);
  });
});
