/**
 * Archivos Excel (.xlsx) de ATCsimS: la base completa desde /admin y las strips desde /print.
 *
 * Todas las hojas salen en A4 apaisada y ajustadas a una página de ancho: lo que se imprime desde
 * Excel cabe de lado a lado, como la vista de impresión, y las filas siguen en las páginas que
 * hagan falta. La librería (`write-excel-file`) se carga bajo demanda: solo la descarga quien
 * exporta, igual que MapLibre con el mapa.
 */

import type { Feature, FileContent, Row } from 'write-excel-file/browser';

export type { Cell, Row } from 'write-excel-file/browser';

export interface SheetSpec {
  readonly name: string;
  readonly rows: readonly Row[];
  /** Ancho de cada columna, en caracteres aproximados. */
  readonly columnWidths?: readonly number[];
  /** Filas fijas arriba al desplazarse (el encabezado). */
  readonly stickyRows?: number;
}

/** Excel limita el nombre de una hoja a 31 caracteres y no admite : \ / ? * [ ]. */
export function sheetName(name: string): string {
  const clean = name.replace(/[:\\/?*[\]]/g, ' ').trim().slice(0, 31).trim();
  return clean === '' ? 'Hoja' : clean;
}

/** Ancho de columna según su contenido, entre un mínimo legible y un máximo que no desborde. */
export function fitColumnWidths(rows: readonly Row[], min = 6, max = 48): number[] {
  const widths: number[] = [];
  for (const row of rows) {
    row.forEach((cell, i) => {
      const value = cell !== null && typeof cell === 'object' && !(cell instanceof Date) ? cell.value : cell;
      const text = value === null || value === undefined ? '' : value instanceof Date ? '0000-00-00 00:00' : String(value);
      const longest = Math.max(0, ...text.split('\n').map((line) => line.length));
      widths[i] = Math.max(widths[i] ?? min, Math.min(max, longest + 2));
    });
  }
  return widths;
}

/**
 * Ajusta la hoja a una página de ancho en A4 (`paperSize` 9). `write-excel-file` escribe la
 * orientación pero no el ajuste: hace falta `<sheetPr><pageSetUpPr fitToPage/>`, que el formato
 * exige como primer hijo de `<worksheet>`, y `fitToWidth`/`fitToHeight` en `<pageSetup>`; un
 * `fitToHeight` 0 deja que las filas usen las páginas que necesiten.
 */
export function fitToPageWidthXml(xml: string): string {
  const withSheetPr = xml.includes('<pageSetUpPr')
    ? xml
    : xml.includes('<sheetPr>')
      ? xml.replace('<sheetPr>', '<sheetPr><pageSetUpPr fitToPage="1"/>')
      : xml.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
  return withSheetPr.replace(/<pageSetup\b([^>]*?)\s*\/>/, (_match, attributes: string) => {
    const kept = attributes.replace(/\s(?:fitToWidth|fitToHeight|paperSize)="[^"]*"/g, '');
    return `<pageSetup${kept} paperSize="9" fitToWidth="1" fitToHeight="0"/>`;
  });
}

const FIT_TO_PAGE_WIDTH: Feature<FileContent | string> = {
  files: {
    transform: {
      'xl/worksheets/sheet{id}.xml': { transform: (content) => fitToPageWidthXml(content) },
    },
  },
};

async function workbook(sheets: readonly SheetSpec[]) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  return writeExcelFile(
    sheets.map((sheet) => ({
      sheet: sheetName(sheet.name),
      data: [...sheet.rows],
      orientation: 'landscape' as const,
      columns: (sheet.columnWidths ?? fitColumnWidths(sheet.rows)).map((width) => ({ width })),
      ...(sheet.stickyRows !== undefined ? { stickyRowsCount: sheet.stickyRows } : {}),
    })),
    { features: [FIT_TO_PAGE_WIDTH], fontFamily: 'Calibri', fontSize: 10 }
  );
}

/** El libro como bytes, sin descargarlo: lo usan las pruebas para leer el archivo generado. */
export async function workbookBytes(sheets: readonly SheetSpec[]): Promise<ArrayBuffer> {
  return (await workbook(sheets)).toArrayBuffer();
}

/** Arma el libro y lo descarga con el nombre dado. */
export async function downloadWorkbook(fileName: string, sheets: readonly SheetSpec[]): Promise<void> {
  await (await workbook(sheets)).toFile(fileName);
}

/** Fecha local para el nombre del archivo: 2026-12-10. */
export function fileDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
