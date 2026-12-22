/**
 * Lo mismo que imprime /print, en un Excel: una hoja por bloque de la hoja impresa.
 *
 *   - práctica: las strips del sector (APP), las del sector siguiente (ACC) y el diagrama tiempo ×
 *     punto.
 *   - prueba: la ficha en blanco y, si se pidió, la clave (strips resueltas y diagrama) en hojas
 *     aparte con su aviso, igual que en papel. Sin la clave, el libro no trae ninguna hora calculada
 *     fuera del dato dado: el diagrama es la respuesta.
 *
 * Cada strip ocupa varias filas con la misma anatomía que la de papel: el nombre del fix arriba y
 * su dato debajo. Las hojas salen apaisadas y ajustadas al ancho de la página (`xlsx.ts`).
 */

import { formatHhmm, isGiven, normalize, telephonyDesignator } from '@brunosilva9/atcsims-core';
import type { ExerciseMode, Flight, Operator, Scenario } from '@brunosilva9/atcsims-core';

import { levelLabel, sectorLegs, sectorRange } from '../components/stripData.js';
import { fitColumnWidths, type Cell, type Row, type SheetSpec } from './xlsx.js';

const BOX = { borderStyle: 'thin', borderColor: '#000000' } as const;
const TITLE = { fontWeight: 'bold', fontSize: 13 } as const;
const HEAD = { fontWeight: 'bold', textColor: '#555555', bottomBorderStyle: 'thin' } as const;
/** Ámbar claro de `--warn-soft`: en el diagrama marca dos vuelos sobre el mismo fix en el mismo minuto. */
const COINCIDENT = '#FDECCD';
/** Lo que el alumno escribe a mano: una casilla vacía, con borde y alto para el lápiz. */
const BLANK: Cell = { value: '', ...BOX, height: 22 };

const text = (value: string, style: object = {}): Cell => ({ value, ...style, ...BOX });

/** El encabezado de la hoja impresa: «EJERCICIO 1 · SUR · RWY 17L · 1100». */
export function sheetTitle(scenario: Scenario): string {
  return `${scenario.name.toUpperCase()} · ${scenario.configuration} · RWY ${scenario.runwayInUse} · ${formatHhmm(scenario.startTime)}`;
}

/** Arma la hoja con un título arriba; el ancho de las columnas sale solo del contenido. */
function sheet(name: string, title: readonly string[], body: readonly Row[], stickyRows = 0): SheetSpec {
  const titleRows: Row[] = title.map((line, i) => [{ value: line, ...(i === 0 ? TITLE : { fontStyle: 'italic' as const }) }]);
  return {
    name,
    rows: [...titleRows, [], ...body],
    columnWidths: fitColumnWidths(body, 7, 30),
    ...(stickyRows > 0 ? { stickyRows: titleRows.length + 1 + stickyRows } : {}),
  };
}

const pad = (row: Cell[], width: number): Row => [...row, ...Array.from({ length: Math.max(0, width - row.length) }, () => null)];

interface StripOptions {
  readonly variant: 'APP' | 'ACC';
  /** El tramo del plan que lleva la strip; sin él, el plan entero. */
  readonly sector?: (flight: Flight) => { fromFix?: string; toFix?: string };
}

/**
 * Strips resueltas: dos filas por vuelo. Arriba indicativo, sector, tipo, ADEP, fix de entrada,
 * nivel y los fixes siguientes; abajo el callsign radiotelefónico, el SSR, la TAS, el ADES, la hora
 * de entrada y la hora de cada fix. La ruta va al final de la fila de arriba.
 */
export function stripRows(flights: readonly Flight[], operators: readonly Operator[], options: StripOptions): Row[] {
  const sectors = flights.map((flight) => {
    const range = options.sector?.(flight) ?? {};
    return { flight, legs: sectorLegs(flight, range.fromFix, range.toFix) };
  });
  const onwardCount = Math.max(0, ...sectors.map((s) => s.legs.length - 1));
  const width = 6 + onwardCount + 1;
  const onwardHead = (label: string) => Array.from({ length: onwardCount }, (_, i): Cell => ({ value: i === 0 ? label : '', ...HEAD }));
  const rows: Row[] = [
    pad([...['Indicativo', 'Sector', 'Tipo', 'ADEP', 'Entrada', 'Nivel'].map((v): Cell => ({ value: v, ...HEAD })), ...onwardHead('Fixes siguientes'), { value: 'Ruta', ...HEAD }], width),
    pad([...['Callsign', 'SSR', 'TAS', 'ADES', 'Hora', ''].map((v): Cell => ({ value: v, ...HEAD })), ...onwardHead('Hora')], width),
  ];
  for (const { flight, legs } of sectors) {
    const entry = legs[0];
    const onward = legs.slice(1);
    const level = entry?.levelFt ?? flight.cruiseLevelFt;
    const route = flight.procedureIdent ?? flight.airway ?? '';
    const fill = (cells: Cell[]) => [...cells, ...Array.from({ length: onwardCount - onward.length }, () => text(''))];
    rows.push([
      text(flight.callsign, { fontWeight: 'bold' }),
      text(options.variant),
      text(flight.icaoType),
      text(flight.adep),
      text(entry?.fix ?? '—'),
      text(levelLabel(level)),
      ...fill(onward.map((leg) => text(leg.fix))),
      text(route),
    ]);
    rows.push([
      text(telephonyDesignator(flight.callsign, operators) ?? ''),
      text(`A: ${flight.ssr}`),
      text(`N${String(flight.tasKt).padStart(4, '0')}`),
      text(flight.ades),
      text(entry ? formatHhmm(entry.revisedEto ?? entry.eto) : ''),
      text(''),
      ...fill(onward.map((leg) => text(formatHhmm(leg.revisedEto ?? leg.eto)))),
      text(''),
    ]);
  }
  return rows;
}

/**
 * Fichas en blanco: cuatro filas por vuelo. La primera nombra los fixes; las otras tres son hora,
 * nivel y velocidad (H, N, V), como en la ficha de pantalla. Solo el fix dado trae sus datos: el
 * resto son casillas vacías para escribir a mano.
 */
export function examRows(flights: readonly Flight[], operators: readonly Operator[]): Row[] {
  const parts = flights.map((flight) => {
    const given = flight.legs.find((l) => isGiven(l.seq));
    return { flight, given, toFill: flight.legs.filter((l) => !isGiven(l.seq)) };
  });
  const fillCount = Math.max(0, ...parts.map((p) => p.toFill.length));
  const width = 6 + fillCount + 1;
  const rows: Row[] = [
    pad([...['Indicativo', 'Sector', 'Tipo', 'ADEP', '', 'Dado'].map((v): Cell => ({ value: v, ...HEAD })), ...Array.from({ length: fillCount }, (_, i): Cell => ({ value: i === 0 ? 'A completar' : '', ...HEAD })), { value: 'Ruta', ...HEAD }], width),
  ];
  for (const { flight, given, toFill } of parts) {
    const blanks = (n: number) => Array.from({ length: n }, () => BLANK);
    const rest = fillCount - toFill.length;
    const route = flight.procedureIdent ?? flight.airway ?? '';
    rows.push([
      text(flight.callsign, { fontWeight: 'bold' }),
      text('APP'),
      text(flight.icaoType),
      text(flight.adep),
      text(''),
      text(given ? `${given.fix} (dado)` : '—'),
      ...toFill.map((leg) => text(leg.fix, { fontWeight: 'bold' })),
      ...Array.from({ length: rest }, () => text('')),
      text(route),
    ]);
    const data = (tag: string, value: string, first: readonly Cell[]) => [
      ...first,
      text(tag, { align: 'center', textColor: '#555555' }),
      text(value),
      ...blanks(toFill.length),
      ...Array.from({ length: rest }, () => text('')),
      text(''),
    ];
    rows.push(data('H', given ? formatHhmm(given.eto) : '', [text(telephonyDesignator(flight.callsign, operators) ?? ''), text(`A: ${flight.ssr}`), text(`N${String(flight.tasKt).padStart(4, '0')}`), text(flight.ades)]));
    rows.push(data('N', given?.levelFt != null ? levelLabel(given.levelFt) : '', [text(''), text(''), text(''), text('')]));
    rows.push(data('V', given ? String(given.gsKt) : '', [text(''), text(''), text(''), text('')]));
  }
  return rows;
}

/**
 * El diagrama tiempo × punto: una fila por minuto y una columna por vuelo; en la celda, el fix que
 * cruza ese minuto y su nivel. Las coincidencias (dos vuelos sobre el mismo fix en el mismo minuto)
 * se marcan en ámbar, igual que en pantalla.
 */
export function diagramRows(flights: readonly Flight[], startTime: number, durationMin: number): Row[] {
  const cells = new Map<string, { fix: string; levelFt: number | null }>();
  const atFix = new Map<string, number>();
  for (const flight of flights) {
    for (const leg of flight.legs) {
      const minute = normalize(leg.revisedEto ?? leg.eto);
      cells.set(`${minute}|${flight.id}`, { fix: leg.fix, levelFt: leg.levelFt });
      atFix.set(`${leg.fix}|${minute}`, (atFix.get(`${leg.fix}|${minute}`) ?? 0) + 1);
    }
  }
  const rows: Row[] = [
    [{ value: 'UTC', ...HEAD }, ...flights.map((f): Cell => ({ value: f.callsign, ...HEAD, align: 'center' }))],
    [{ value: '', ...HEAD }, ...flights.map((f): Cell => ({ value: f.icaoType, textColor: '#555555', bottomBorderStyle: 'thin', align: 'center' }))],
  ];
  for (let i = 0; i <= durationMin; i++) {
    const minute = normalize(startTime + i);
    rows.push([
      text(formatHhmm(minute), minute % 5 === 0 ? { fontWeight: 'bold' } : {}),
      ...flights.map((flight): Cell => {
        const cell = cells.get(`${minute}|${flight.id}`);
        if (cell === undefined) return text('');
        const label = cell.levelFt === null ? cell.fix : `${cell.fix} ${levelLabel(cell.levelFt)}`;
        const coincident = (atFix.get(`${cell.fix}|${minute}`) ?? 0) > 1;
        return text(label, { align: 'center', ...(coincident ? { backgroundColor: COINCIDENT } : {}) });
      }),
    ]);
  }
  return rows;
}

const SOLUTION_WARNING = 'Clave — solo para el instructor. No entregar junto con la ficha en blanco.';

/** Las hojas del libro, en el mismo orden y con el mismo contenido que la hoja impresa. */
export function printSheets(
  scenario: Scenario,
  mode: ExerciseMode,
  includeSolution: boolean,
  operators: readonly Operator[]
): SheetSpec[] {
  const title = sheetTitle(scenario);
  const app: StripOptions = { variant: 'APP' };
  const diagram = (name: string, lines: readonly string[]) =>
    sheet(name, lines, diagramRows(scenario.flights, scenario.startTime, scenario.durationMin), 2);

  if (mode === 'exam') {
    const blank = sheet('Ficha en blanco', [title], examRows(scenario.flights, operators), 1);
    if (!includeSolution) return [blank];
    return [
      blank,
      sheet('Clave strips', [title, SOLUTION_WARNING], stripRows(scenario.flights, operators, app), 2),
      diagram('Clave diagrama', [title, SOLUTION_WARNING]),
    ];
  }
  return [
    // Como en la hoja impresa: cada sector con su tramo, partidos en el fix puente.
    sheet('Strips APP', [title], stripRows(scenario.flights, operators, { variant: 'APP', sector: (flight) => sectorRange(flight, 0) }), 2),
    sheet('Sector siguiente', [title, 'Copia del sector siguiente (ACC): el fix anterior al puente, el puente y lo que sigue.'], stripRows(scenario.flights, operators, {
      variant: 'ACC',
      sector: (flight) => sectorRange(flight, 1),
    }), 2),
    diagram('Diagrama', [title, `Diagrama tiempo × punto — ${formatHhmm(scenario.startTime)} a ${formatHhmm(scenario.startTime + scenario.durationMin)} UTC`]),
  ];
}
