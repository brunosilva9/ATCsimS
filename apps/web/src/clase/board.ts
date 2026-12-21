/**
 * El tablero del modo clase (N-26, docs/PLAN_MODO_CLASE.md), sin dibujo.
 *
 * Es una capa sobre el ejercicio: el orden de las strips, sus colores, lo que se escribe y se
 * tacha a mano y las notas del margen. Nada de esto toca el ejercicio ni el cálculo del motor;
 * el tablero solo los lee para dibujar la strip y para validar lo que dice el alumno.
 *
 * Una marca apunta a su casilla por el dato y el fix, no por su posición en la strip: si una
 * instrucción recalcula el vuelo (etapa 2), la marca sigue en su punto. Si el punto desaparece,
 * la marca queda huérfana y se lista aparte (`orphanMarks`), en vez de perderse en silencio.
 *
 * Todo es inmutable: cada acción devuelve un tablero nuevo, y así deshacer es volver al anterior.
 */

import { DEFAULT_TOLERANCE, formatHhmm, isGiven, normalize, withEntryTime } from '@brunosilva9/atcsims-core';
import type { UtcMinutes } from '@brunosilva9/atcsims-core';
import type { Flight, FlightLeg, Scenario } from '@brunosilva9/atcsims-core';

import { levelLabel, sectorLegs, type StripCell } from '../components/stripData.js';

// ------------------------------------------------------------------------------- tipos

/** Fondos de strip y de separador. Por ahora sin significado fijo: lo define el ATC. */
export type FillColor = 'gray' | 'yellow' | 'orange' | 'green' | 'blue';

export const FILL_COLORS: readonly FillColor[] = ['gray', 'yellow', 'orange', 'green', 'blue'];

export const FILL_LABEL: Readonly<Record<FillColor, string>> = {
  gray: 'Gris',
  yellow: 'Amarillo',
  orange: 'Naranjo',
  green: 'Verde',
  blue: 'Celeste',
};

/**
 * Azul es el lápiz del alumno: lo que escribe el instructor dictado por el alumno, y es lo que el
 * sistema valida. Rojo es el instructor: correcciones e indicaciones, que no se validan.
 */
export type Ink = 'pen' | 'red';

export type BoardItem =
  | {
      readonly kind: 'strip';
      readonly id: string;
      readonly flightId: string;
      /** 0 = el sector en que viene el vuelo; 1 = el siguiente. */
      readonly sector: number;
    }
  | {
      readonly kind: 'separator';
      readonly id: string;
      readonly color: FillColor;
      readonly label: string;
    }
  /** El reloj con la cabecera: se mueve como una strip más, pero no se quita. */
  | { readonly kind: 'clock'; readonly id: string };

export const CLOCK_ID = 'reloj';
const CLOCK_ITEM: BoardItem = { kind: 'clock', id: CLOCK_ID };

export interface Bay {
  readonly id: string;
  readonly title: string;
  readonly items: readonly BoardItem[];
}

export type MarkOp = 'strike' | 'write' | 'highlight';

export interface Mark {
  readonly id: string;
  readonly stripId: string;
  readonly cell: StripCell;
  readonly op: MarkOp;
  readonly ink: Ink;
  /** Lo escrito, solo en `write`. */
  readonly value?: string;
  /**
   * Solo en `write`, en las casillas que se reemplazan (`REPLACING_FIELDS`): si el valor impreso
   * estaba a la vista al escribir, queda tachado, como en papel. Si estaba oculto (el curso
   * calcula), no: la casilla estaba en blanco.
   */
  readonly overOriginal?: boolean;
}

export interface Note {
  readonly id: string;
  readonly stripId: string;
  readonly text: string;
}

/** La cabecera de la corrida, como la fila de arriba de la planilla: texto libre del instructor. */
export interface BoardHeader {
  readonly clock: string;
  readonly qnh: string;
  readonly transitionLevel: string;
  readonly met: 'VMC' | 'IMC';
  readonly frequencies: string;
}

export interface Board {
  readonly version: 1;
  readonly scenarioId: string;
  readonly bays: readonly Bay[];
  readonly fills: Readonly<Record<string, FillColor>>;
  readonly marks: readonly Mark[];
  readonly notes: readonly Note[];
  readonly header: BoardHeader;
  /**
   * Horas de entrada cambiadas en la clase, por vuelo, en minutos. El ejercicio del banco no
   * cambia: el tablero corre las horas de paso del vuelo (`effectiveFlight`).
   */
  readonly entryTimes: Readonly<Record<string, number>>;
  /** Strips con las respuestas del alumno plegadas: ya se revisaron y la strip vuelve a verse limpia. */
  readonly folded: readonly string[];
}

/** Las bahías con que arranca un tablero. El modelo admite más, una por sector. */
export const SECTOR_TITLES: readonly string[] = ['Sector actual', 'Sector siguiente'];

/**
 * Frases de la planilla para el margen (`2RUN` y `5RUN`). El ATC dirá cuáles más quiere tener
 * a mano (PLAN_MODO_CLASE.md §7).
 */
export const NOTE_PHRASES: readonly string[] = [
  'PEDIR: PREGUNTAR ESTIMADA, POSICIÓN, NIVEL',
  'NOTIFIQUE: DEJANDO',
  'LÍMITE / RUTA / NIVEL',
  'VELOCI / AJUSTAR',
];

// ------------------------------------------------------------------- strips y sectores

export function stripId(flightId: string, sector: number): string {
  return `${flightId}@${sector}`;
}

/**
 * Qué tramo del plan va en la strip de cada sector. El sector en que viene llega hasta el fix de
 * transferencia y el siguiente parte de él, como las dos strips de LAN715 en `2RUN` (VULBI → UGOLA
 * y UGOLA → TEGEB). Sin fix de transferencia, la strip lleva el plan entero.
 */
export function sectorRange(flight: Flight, sector: number): { fromFix?: string; toFix?: string } {
  if (flight.transferFix === null) return {};
  return sector === 0 ? { toFix: flight.transferFix } : { fromFix: flight.transferFix };
}

export function stripLegs(flight: Flight, sector: number): readonly FlightLeg[] {
  const range = sectorRange(flight, sector);
  return sectorLegs(flight, range.fromFix, range.toFix);
}

function headerFrom(scenario: Scenario): BoardHeader {
  return {
    clock: formatClock(scenario.startTime),
    qnh: String(scenario.weather.qnhHpa),
    transitionLevel: scenario.weather.transitionLevel,
    met: scenario.weather.vmc ? 'VMC' : 'IMC',
    // El ejercicio no trae frecuencias: las escribe el instructor.
    frequencies: '',
  };
}

/** El reloj arranca arriba de la última bahía, a la derecha, como en la planilla. */
const CLOCK_BAY = SECTOR_TITLES.length - 1;

export function initialBoard(scenario: Scenario): Board {
  return {
    version: 1,
    scenarioId: scenario.id,
    bays: SECTOR_TITLES.map((title, sector) => {
      const strips: BoardItem[] = scenario.flights.map((flight) => ({
        kind: 'strip' as const,
        id: stripId(flight.id, sector),
        flightId: flight.id,
        sector,
      }));
      return { id: `bahia-${sector}`, title, items: sector === CLOCK_BAY ? [CLOCK_ITEM, ...strips] : strips };
    }),
    fills: {},
    marks: [],
    notes: [],
    header: headerFrom(scenario),
    entryTimes: {},
    folded: [],
  };
}

/** El vuelo como se ve en el tablero: con la hora de entrada que puso el instructor, si la cambió. */
export function effectiveFlight(flight: Flight, entryTimes: Board['entryTimes']): Flight {
  const entry = entryTimes[flight.id];
  return entry === undefined ? flight : withEntryTime(flight, entry);
}

/**
 * Ajusta un tablero guardado al ejercicio de hoy, que pudo cambiar en el editor: se quitan las
 * strips de vuelos que ya no están, con sus marcas, notas y colores, y los vuelos nuevos entran al
 * final de su bahía. El orden y las marcas de los demás se conservan.
 */
export function reconcile(board: Board, scenario: Scenario): Board {
  const flights = new Set(scenario.flights.map((f) => f.id));
  const kept = board.bays.map((bay) => ({
    ...bay,
    items: bay.items.filter((item) => item.kind !== 'strip' || flights.has(item.flightId)),
  }));
  const present = new Set(kept.flatMap((bay) => bay.items.map((item) => item.id)));
  const bays = kept.map((bay, sector) => {
    if (sector >= SECTOR_TITLES.length) return bay;
    const missing = scenario.flights
      .filter((flight) => !present.has(stripId(flight.id, sector)))
      .map((flight) => ({
        kind: 'strip' as const,
        id: stripId(flight.id, sector),
        flightId: flight.id,
        sector,
      }));
    return missing.length === 0 ? bay : { ...bay, items: [...bay.items, ...missing] };
  });
  // Un tablero guardado antes del reloj no lo tiene: entra arriba de la última bahía.
  const hasClock = bays.some((bay) => bay.items.some((item) => item.kind === 'clock'));
  const last = bays.length - 1;
  const withClock =
    hasClock || last < 0
      ? bays
      : bays.map((bay, i) => (i === last ? { ...bay, items: [CLOCK_ITEM, ...bay.items] } : bay));
  const strips = new Set(
    withClock.flatMap((bay) => bay.items.filter((i) => i.kind === 'strip').map((i) => i.id))
  );
  return {
    ...board,
    scenarioId: scenario.id,
    bays: withClock,
    fills: Object.fromEntries(Object.entries(board.fills).filter(([id]) => strips.has(id))),
    marks: board.marks.filter((m) => strips.has(m.stripId)),
    notes: board.notes.filter((n) => strips.has(n.stripId)),
    entryTimes: Object.fromEntries(Object.entries(board.entryTimes).filter(([id]) => flights.has(id))),
    folded: board.folded.filter((id) => strips.has(id)),
  };
}

// ---------------------------------------------------------------------------- acciones

export type BoardAction =
  | { readonly type: 'move'; readonly itemId: string; readonly bayId: string; readonly index: number }
  | { readonly type: 'nudge'; readonly itemId: string; readonly delta: -1 | 1 }
  | { readonly type: 'shiftBay'; readonly itemId: string; readonly delta: -1 | 1 }
  | { readonly type: 'addSeparator'; readonly id: string; readonly bayId: string }
  | { readonly type: 'separatorColor'; readonly id: string; readonly color: FillColor }
  | { readonly type: 'separatorLabel'; readonly id: string; readonly label: string }
  | { readonly type: 'removeSeparator'; readonly id: string }
  | { readonly type: 'fill'; readonly stripId: string; readonly color: FillColor | null }
  | { readonly type: 'mark'; readonly mark: Mark }
  /** Varias marcas en un solo paso de deshacer: la hora, el nivel y la velocidad de un fix. */
  | { readonly type: 'marks'; readonly marks: readonly Mark[] }
  | { readonly type: 'clearCell'; readonly stripId: string; readonly cell: StripCell }
  | { readonly type: 'removeMarks'; readonly ids: readonly string[] }
  | { readonly type: 'addNote'; readonly note: Note }
  | { readonly type: 'removeNote'; readonly id: string }
  | { readonly type: 'header'; readonly patch: Partial<BoardHeader> }
  /** La hora de entrada de un vuelo para la clase. null vuelve a la del ejercicio. */
  | { readonly type: 'entryTime'; readonly flightId: string; readonly minutes: number | null }
  | { readonly type: 'fold'; readonly stripId: string; readonly folded: boolean }
  | { readonly type: 'reset'; readonly board: Board };

export function locate(board: Board, itemId: string): { bay: number; index: number } | null {
  for (let bay = 0; bay < board.bays.length; bay++) {
    const index = board.bays[bay]!.items.findIndex((item) => item.id === itemId);
    if (index >= 0) return { bay, index };
  }
  return null;
}

/**
 * Lleva un ítem a una bahía y una posición. `index` es la posición en la lista tal como se ve
 * antes de mover, que es lo que marca el puntero al soltar: dentro de la misma bahía, moverlo
 * hacia abajo descuenta su propio lugar.
 */
function moveItem(board: Board, itemId: string, bayIndex: number, index: number): Board {
  const from = locate(board, itemId);
  const target = board.bays[bayIndex];
  if (from === null || target === undefined) return board;
  const item = board.bays[from.bay]!.items[from.index]!;
  const sameBay = from.bay === bayIndex;
  let at = sameBay && from.index < index ? index - 1 : index;
  at = Math.max(0, Math.min(at, sameBay ? target.items.length - 1 : target.items.length));
  if (sameBay && at === from.index) return board;
  const bays = board.bays.map((bay) => ({
    ...bay,
    items: bay.items.filter((i) => i.id !== itemId),
  }));
  const items = [...bays[bayIndex]!.items];
  items.splice(at, 0, item);
  bays[bayIndex] = { ...bays[bayIndex]!, items };
  return { ...board, bays };
}

function mapSeparator(
  board: Board,
  id: string,
  change: (item: Extract<BoardItem, { kind: 'separator' }>) => BoardItem
): Board {
  let changed = false;
  const bays = board.bays.map((bay) => ({
    ...bay,
    items: bay.items.map((item) => {
      if (item.kind !== 'separator' || item.id !== id) return item;
      const next = change(item);
      if (next !== item) changed = true;
      return next;
    }),
  }));
  return changed ? { ...board, bays } : board;
}

export function reduce(board: Board, action: BoardAction): Board {
  switch (action.type) {
    case 'move': {
      const bay = board.bays.findIndex((b) => b.id === action.bayId);
      return bay < 0 ? board : moveItem(board, action.itemId, bay, action.index);
    }
    case 'nudge': {
      const from = locate(board, action.itemId);
      if (from === null) return board;
      // Bajar uno es soltarlo dos lugares más abajo en la lista que se ve (descuenta el suyo).
      const index = action.delta < 0 ? from.index - 1 : from.index + 2;
      if (index < 0 || index > board.bays[from.bay]!.items.length) return board;
      return moveItem(board, action.itemId, from.bay, index);
    }
    case 'shiftBay': {
      const from = locate(board, action.itemId);
      if (from === null) return board;
      const bay = from.bay + action.delta;
      if (bay < 0 || bay >= board.bays.length) return board;
      return moveItem(board, action.itemId, bay, from.index);
    }
    case 'addSeparator': {
      const bay = board.bays.findIndex((b) => b.id === action.bayId);
      if (bay < 0) return board;
      const separator: BoardItem = { kind: 'separator', id: action.id, color: 'blue', label: '' };
      const bays = [...board.bays];
      bays[bay] = { ...bays[bay]!, items: [...bays[bay]!.items, separator] };
      return { ...board, bays };
    }
    case 'separatorColor':
      return mapSeparator(board, action.id, (item) =>
        item.color === action.color ? item : { ...item, color: action.color }
      );
    case 'separatorLabel':
      return mapSeparator(board, action.id, (item) =>
        item.label === action.label ? item : { ...item, label: action.label }
      );
    case 'removeSeparator': {
      // Solo un separador: el reloj y las strips no se quitan del tablero.
      const place = locate(board, action.id);
      if (place === null || board.bays[place.bay]!.items[place.index]!.kind !== 'separator') return board;
      return {
        ...board,
        bays: board.bays.map((bay) => ({
          ...bay,
          items: bay.items.filter((item) => item.kind !== 'separator' || item.id !== action.id),
        })),
      };
    }
    case 'fill': {
      const current = board.fills[action.stripId] ?? null;
      if (current === action.color) return board;
      const { [action.stripId]: _removed, ...rest } = board.fills;
      return { ...board, fills: action.color === null ? rest : { ...rest, [action.stripId]: action.color } };
    }
    case 'mark':
      return { ...board, marks: [...board.marks, action.mark] };
    case 'marks':
      return action.marks.length === 0 ? board : { ...board, marks: [...board.marks, ...action.marks] };
    case 'clearCell': {
      const marks = board.marks.filter(
        (m) => m.stripId !== action.stripId || !sameCell(m.cell, action.cell)
      );
      return marks.length === board.marks.length ? board : { ...board, marks };
    }
    case 'removeMarks': {
      const ids = new Set(action.ids);
      const marks = board.marks.filter((m) => !ids.has(m.id));
      return marks.length === board.marks.length ? board : { ...board, marks };
    }
    case 'addNote':
      return action.note.text.trim() === ''
        ? board
        : { ...board, notes: [...board.notes, { ...action.note, text: action.note.text.trim() }] };
    case 'removeNote': {
      const notes = board.notes.filter((n) => n.id !== action.id);
      return notes.length === board.notes.length ? board : { ...board, notes };
    }
    case 'header': {
      const header = { ...board.header, ...action.patch };
      const same = (Object.keys(header) as (keyof BoardHeader)[]).every(
        (key) => header[key] === board.header[key]
      );
      return same ? board : { ...board, header };
    }
    case 'entryTime': {
      const current = board.entryTimes[action.flightId] ?? null;
      const minutes = action.minutes === null ? null : normalize(action.minutes);
      if (current === minutes) return board;
      const { [action.flightId]: _removed, ...rest } = board.entryTimes;
      return { ...board, entryTimes: minutes === null ? rest : { ...rest, [action.flightId]: minutes } };
    }
    case 'fold': {
      const isFolded = board.folded.includes(action.stripId);
      if (isFolded === action.folded) return board;
      return {
        ...board,
        folded: action.folded
          ? [...board.folded, action.stripId]
          : board.folded.filter((id) => id !== action.stripId),
      };
    }
    case 'reset':
      return action.board;
  }
}

// ------------------------------------------------------------------------ casillas

export function sameCell(a: StripCell, b: StripCell): boolean {
  return a.field === b.field && (a.fix ?? null) === (b.fix ?? null);
}

export interface WrittenValue {
  readonly markId: string;
  readonly value: string;
  readonly ink: Ink;
  readonly struck: boolean;
}

/** Cómo se ve una casilla después de sus marcas, en el orden en que se hicieron. */
export interface CellView {
  readonly originalStruck: boolean;
  readonly highlighted: boolean;
  readonly written: readonly WrittenValue[];
  readonly marked: boolean;
}

/**
 * Casillas cuyo valor se revisa: una hora, un nivel, una velocidad o un código nuevo reemplazan
 * al anterior, que queda tachado. En las demás lo escrito se agrega, como la aproximación IY17L
 * junto a la ruta en `2RUN`; si hay que tachar, se tacha aparte.
 */
export const REPLACING_FIELDS: ReadonlySet<StripCell['field']> = new Set([
  'time',
  'level',
  'gs',
  'tas',
  'ssr',
]);

/**
 * Tachar tacha lo último que se lee en la casilla. En una casilla que se revisa, escribir tacha
 * lo anterior, como en papel: el valor nuevo va al lado y el viejo sigue visible, cruzado. El
 * marcador se pone y se saca.
 */
export function cellView(marks: readonly Mark[], stripIdValue: string, cell: StripCell): CellView {
  const replaces = REPLACING_FIELDS.has(cell.field);
  let originalStruck = false;
  let highlighted = false;
  let marked = false;
  const written: { markId: string; value: string; ink: Ink; struck: boolean }[] = [];
  for (const mark of marks) {
    if (mark.stripId !== stripIdValue || !sameCell(mark.cell, cell)) continue;
    marked = true;
    const top = written[written.length - 1];
    if (mark.op === 'highlight') {
      highlighted = !highlighted;
    } else if (mark.op === 'strike') {
      if (top !== undefined) top.struck = true;
      else originalStruck = true;
    } else {
      if (replaces && top !== undefined) top.struck = true;
      else if (replaces && mark.overOriginal === true) originalStruck = true;
      written.push({ markId: mark.id, value: mark.value ?? '', ink: mark.ink, struck: false });
    }
  }
  return { originalStruck, highlighted, written, marked };
}

/**
 * Lo último que dijo el alumno en una casilla y sigue vigente (azul, sin tachar). Es lo que
 * muestran las casillas H, N y V al abrirse, y contra lo que se compara al guardar: lo que no
 * cambió no se vuelve a escribir.
 */
export function currentAnswer(marks: readonly Mark[], stripIdValue: string, cell: StripCell): string {
  const answers = cellView(marks, stripIdValue, cell).written.filter((w) => w.ink === 'pen' && !w.struck);
  return answers[answers.length - 1]?.value ?? '';
}

export interface AnswerSummary {
  readonly correct: number;
  readonly wrong: number;
  /** Lo que no se valida o no se entiende: dato del enunciado, ruta, texto. */
  readonly other: number;
}

/**
 * Cuántas respuestas vigentes del alumno tiene una strip y cómo salieron: lo que dice el botón que
 * las pliega. Cuenta una por casilla, la última en azul sin tachar.
 */
export function answerSummary(
  marks: readonly Mark[],
  stripIdValue: string,
  flight: Flight,
  sector: number
): AnswerSummary {
  const seen = new Set<string>();
  let correct = 0;
  let wrong = 0;
  let other = 0;
  for (const mark of marks) {
    if (mark.stripId !== stripIdValue || mark.op !== 'write' || mark.ink !== 'pen') continue;
    const key = `${mark.cell.field}|${mark.cell.fix ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const value = currentAnswer(marks, stripIdValue, mark.cell);
    if (value === '') continue;
    const reference = referenceFor(flight, sector, mark.cell);
    const verdict = reference === null ? null : validate(reference, value).verdict;
    if (verdict === 'CORRECT') correct += 1;
    else if (verdict === 'OUT_OF_TOLERANCE') wrong += 1;
    else other += 1;
  }
  return { correct, wrong, other };
}

/**
 * Marcas cuyo fix ya no está en su strip: el ejercicio cambió en el editor o, en la etapa 2, una
 * instrucción (un directo) sacó el punto. No se borran solas: se listan para que el instructor
 * decida.
 */
export function orphanMarks(board: Board, scenario: Scenario): readonly Mark[] {
  const flights = new Map(scenario.flights.map((f) => [f.id, f]));
  const strips = new Map(
    board.bays.flatMap((bay) =>
      bay.items.flatMap((item) => (item.kind === 'strip' ? [[item.id, item] as const] : []))
    )
  );
  return board.marks.filter((mark) => {
    if (mark.cell.fix === undefined) return false;
    const strip = strips.get(mark.stripId);
    const flight = strip === undefined ? undefined : flights.get(strip.flightId);
    if (strip === undefined || flight === undefined) return true;
    return !stripLegs(flight, strip.sector).some((leg) => leg.fix === mark.cell.fix);
  });
}

// ------------------------------------------------------------------------- validar

/** El valor que calcula el motor para una casilla, cuando es algo que el alumno calcula. */
export type Reference =
  | { readonly kind: 'time'; readonly minutes: number }
  | { readonly kind: 'level'; readonly ft: number; readonly assumed: boolean }
  | { readonly kind: 'speed'; readonly kt: number };

/**
 * Lo que es dato del enunciado no se valida: la hora, el nivel y la velocidad del punto de
 * entrada de un vuelo (`isGiven`) son el problema, no la respuesta, y lo mismo la identificación,
 * la TAS del plan y la ruta. La strip del sector siguiente sí se valida entera, porque su primer
 * punto es el de transferencia y se calcula. Son las mismas casillas que corrige el modo prueba
 * (exam.ts): hora, nivel y velocidad de cada punto.
 */
export function referenceFor(flight: Flight, sector: number, cell: StripCell): Reference | null {
  const legs = stripLegs(flight, sector);
  // Sin fix, el nivel es el de la casilla de entrada de la strip.
  const leg =
    cell.field === 'level' && cell.fix === undefined ? legs[0] : legs.find((l) => l.fix === cell.fix);
  if (leg === undefined || isGiven(leg.seq)) return null;
  if (cell.field === 'time') return { kind: 'time', minutes: normalize(leg.revisedEto ?? leg.eto) };
  if (cell.field === 'level') {
    if (leg.levelFt === null) return null;
    // Un nivel sin restricción publicada en su fix es interpolado: decide el instructor (exam.ts).
    return { kind: 'level', ft: leg.levelFt, assumed: leg.restriction === null };
  }
  if (cell.field === 'gs') return { kind: 'speed', kt: leg.gsKt };
  return null;
}

/** Los fixes de una strip que el alumno calcula: los que se editan con doble clic. */
export function editableFixes(flight: Flight, sector: number): readonly string[] {
  return stripLegs(flight, sector)
    .filter((leg) => !isGiven(leg.seq))
    .map((leg) => leg.fix);
}

const MINUTES_PER_DAY = 24 * 60;

/** Diferencia con signo por el camino corto del reloj: 0001 contra 2359 es +2, no −1438. */
function clockDelta(answer: number, expected: number): number {
  const diff = (((answer - expected) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return diff > MINUTES_PER_DAY / 2 ? diff - MINUTES_PER_DAY : diff;
}

/** Una hora completa, en minutos: «1136», «11:36», «11.36» o «136». null si no lo es. */
export function parseClock(text: string): number | null {
  const t = text.trim();
  const full = t.match(/^(\d{1,2})[:.h ](\d{2})$/) ?? t.match(/^(\d{1,2})(\d{2})$/);
  if (full === null) return null;
  const hours = Number(full[1]);
  const minutes = Number(full[2]);
  return hours > 23 || minutes > 59 ? null : hours * 60 + minutes;
}

/**
 * Una hora dicha por el alumno, en minutos. Acepta la hora completa (`parseClock`) y también solo
 * los minutos («36», «6»), porque así se dice en la frecuencia: se toma la hora más cercana a la
 * calculada, para que «01» contra 1159 sea 1201 y no 1101.
 */
export function parseTimeAnswer(text: string, expected: number): number | null {
  const t = text.trim();
  if (/^\d{1,2}[:.h ]?\d{2}$/.test(t)) return parseClock(t);
  const only = t.match(/^(\d{1,2})$/);
  if (only === null) return null;
  const minutes = Number(only[1]);
  if (minutes > 59) return null;
  const hour = Math.floor(normalize(expected) / 60);
  const candidates = [hour - 1, hour, hour + 1].map((h) => normalize(h * 60 + minutes));
  return candidates.reduce((best, c) =>
    Math.abs(clockDelta(c, expected)) < Math.abs(clockDelta(best, expected)) ? c : best
  );
}

/**
 * Un nivel dicho por el alumno, en pies. «FL240», «F240» y «240» son niveles de vuelo; «5000» o
 * «5000FT», pies; «A050», altitud en cientos de pies.
 */
export function parseLevelAnswer(text: string): number | null {
  const t = text.trim().toUpperCase().replace(/[\s.]/g, '');
  const m = t.match(/^(FL|F|A)?(\d{2,5})(FT)?$/);
  if (m === null) return null;
  const n = Number(m[2]);
  if (m[1] === 'FL' || m[1] === 'F') return n * 100;
  if (m[3] === 'FT' || n >= 1000) return n;
  return n * 100;
}

/** Una velocidad dicha por el alumno, en nudos: «250», «250 kt» o «N0250». */
export function parseSpeedAnswer(text: string): number | null {
  const m = text.trim().toUpperCase().replace(/\s/g, '').match(/^N?(\d{2,4})(KT|KTS)?$/);
  return m === null ? null : Number(m[1]);
}

/**
 * Lo que acepta cada casilla al escribir. Se filtra tecla a tecla (y al pegar): una letra en una
 * velocidad o una hora con cinco cifras no llegan nunca a la strip. Todo va en mayúsculas, como se
 * escribe en la ficha.
 */
export interface FieldInput {
  /** Un carácter permitido. Sin la bandera `g`, que haría que `test` recuerde la última posición. */
  readonly allowed: RegExp;
  readonly maxLength: number;
  /** Teclado numérico en tabletas. */
  readonly numeric: boolean;
}

const DIGITS = /[0-9]/;
const LETTERS_DIGITS = /[A-Z0-9]/;

export const FIELD_INPUT: Readonly<Record<StripCell['field'], FieldInput>> = {
  // «1136» o solo los minutos, «36»: los dos puntos se descartan.
  time: { allowed: DIGITS, maxLength: 4, numeric: true },
  // «240» es FL240 y «5000», pies (parseLevelAnswer).
  level: { allowed: DIGITS, maxLength: 5, numeric: true },
  gs: { allowed: DIGITS, maxLength: 3, numeric: true },
  tas: { allowed: DIGITS, maxLength: 4, numeric: true },
  // El código SSR es octal: solo del 0 al 7.
  ssr: { allowed: /[0-7]/, maxLength: 4, numeric: true },
  callsign: { allowed: LETTERS_DIGITS, maxLength: 7, numeric: false },
  type: { allowed: LETTERS_DIGITS, maxLength: 4, numeric: false },
  adep: { allowed: /[A-Z]/, maxLength: 4, numeric: false },
  ades: { allowed: /[A-Z]/, maxLength: 4, numeric: false },
  fix: { allowed: LETTERS_DIGITS, maxLength: 5, numeric: false },
  // Una aproximación o un tramo agregado: «IY17L», «DCT UGOLA».
  route: { allowed: /[A-Z0-9 /]/, maxLength: 24, numeric: false },
};

/** Deja solo lo que la casilla acepta, en mayúsculas y hasta su largo. */
export function sanitizeInput(spec: FieldInput, text: string): string {
  return [...text.toUpperCase()]
    .filter((ch) => spec.allowed.test(ch))
    .join('')
    .slice(0, spec.maxLength);
}

/** La cabecera de la corrida: el QNH son cuatro cifras y el TL, «FL110» o «110». */
export const HEADER_INPUT = {
  qnh: { allowed: DIGITS, maxLength: 4, numeric: true },
  transitionLevel: { allowed: LETTERS_DIGITS, maxLength: 5, numeric: false },
} as const satisfies Record<string, FieldInput>;

/**
 * Límites de lo posible. No son la tolerancia: una hora o un nivel que se aleja del cálculo se
 * escribe igual y sale con ✗, porque el error del alumno es parte de la clase. Estos solo atajan
 * lo que no puede ser (las 3520, 999 kt), que casi siempre es un error de tipeo.
 */
export const PLAUSIBLE = {
  levelFt: { min: 500, max: 60000 },
  speedKt: { min: 40, max: 700 },
  qnhHpa: { min: 900, max: 1099 },
} as const;

const TIME_IMPOSSIBLE = 'las horas van de 00 a 23 y los minutos de 00 a 59.';

/** Una hora completa, para la hora de entrada: «1105» o «105». null si se puede usar. */
export function checkClock(text: string): string | null {
  const t = text.trim();
  if (t === '') return 'Escriba la hora, por ejemplo 1105.';
  if (!/^\d{3,4}$/.test(t)) return 'La hora se escribe con tres o cuatro cifras, por ejemplo 1105.';
  return parseClock(t) === null ? `${t} no es una hora: ${TIME_IMPOSSIBLE}` : null;
}

/**
 * Si lo escrito en una casilla puede ser un valor real. Devuelve el motivo si no; null si se puede
 * escribir. Vacío no es error: no se escribe nada.
 */
export function checkAnswer(field: StripCell['field'], text: string): string | null {
  const t = text.trim();
  if (t === '') return null;
  switch (field) {
    case 'time': {
      if (/^\d{1,2}$/.test(t)) {
        return Number(t) <= 59 ? null : `${t} no son minutos: ${TIME_IMPOSSIBLE}`;
      }
      return checkClock(t);
    }
    case 'level': {
      const ft = parseLevelAnswer(t);
      if (ft === null) return 'Escriba el nivel de vuelo (240) o la altitud en pies (5000).';
      const { min, max } = PLAUSIBLE.levelFt;
      if (ft < min || ft > max) {
        // Como lo interpreta parseLevelAnswer: hasta 999 es nivel de vuelo; desde 1000, pies.
        const read = Number(t) < 1000 ? `FL${t.padStart(3, '0')}` : `${ft} ft`;
        return `${t} se lee como ${read}, que no es un nivel posible: va de ${min} ft a FL${max / 100}.`;
      }
      return null;
    }
    case 'gs':
    case 'tas': {
      // Una sola cifra no es una velocidad, pero se lee: «5» dice 5 kt, no «no se entiende».
      const kt = parseSpeedAnswer(t) ?? (/^\d+$/.test(t) ? Number(t) : null);
      const { min, max } = PLAUSIBLE.speedKt;
      if (kt === null) return 'Escriba la velocidad en nudos, por ejemplo 250.';
      return kt < min || kt > max ? `${kt} kt no es una velocidad posible: va de ${min} a ${max} kt.` : null;
    }
    case 'ssr':
      return /^[0-7]{4}$/.test(t) ? null : 'El código SSR tiene cuatro cifras, del 0 al 7.';
    case 'adep':
    case 'ades':
      return /^[A-Z]{4}$/.test(t) ? null : 'Un aeródromo se escribe con su indicador OACI de cuatro letras.';
    case 'type':
      return /^[A-Z][A-Z0-9]{1,3}$/.test(t) ? null : 'El tipo de aeronave va de 2 a 4 caracteres, por ejemplo A320.';
    case 'callsign':
      return /^[A-Z][A-Z0-9]{1,6}$/.test(t) ? null : 'El indicativo empieza con letra y tiene de 2 a 7 caracteres.';
    case 'fix':
      return /^[A-Z][A-Z0-9]{1,4}$/.test(t) ? null : 'Un fix se escribe con 2 a 5 caracteres, por ejemplo UGOLA.';
    case 'route':
      return null;
  }
}

/** El QNH de la cabecera: un aviso, no un bloqueo, porque se escribe tecla a tecla. */
export function checkQnh(text: string): string | null {
  const t = text.trim();
  if (t === '') return null;
  const { min, max } = PLAUSIBLE.qnhHpa;
  const hpa = Number(t);
  return Number.isInteger(hpa) && hpa >= min && hpa <= max
    ? null
    : `${t} hPa no es un QNH posible: va de ${min} a ${max} hPa.`;
}

export interface Validation {
  readonly verdict: 'CORRECT' | 'OUT_OF_TOLERANCE' | 'UNREADABLE';
  /** Cuánto se desvía, en minutos o en pies. 0 si no se entiende. */
  readonly delta: number;
  /** El valor calculado, como se escribe en la strip. */
  readonly expected: string;
  readonly assumed: boolean;
}

/** Misma tolerancia que el modo prueba (DEFAULT_TOLERANCE): 1 min, 100 ft y 10 kt. */
export function validate(reference: Reference, text: string): Validation {
  if (reference.kind === 'speed') {
    const expected = String(reference.kt);
    const answer = parseSpeedAnswer(text);
    if (answer === null) return { verdict: 'UNREADABLE', delta: 0, expected, assumed: false };
    const delta = answer - reference.kt;
    return {
      verdict: Math.abs(delta) <= DEFAULT_TOLERANCE.gsKt ? 'CORRECT' : 'OUT_OF_TOLERANCE',
      delta,
      expected,
      assumed: false,
    };
  }
  if (reference.kind === 'time') {
    const expected = formatHhmm(reference.minutes);
    const answer = parseTimeAnswer(text, reference.minutes);
    if (answer === null) return { verdict: 'UNREADABLE', delta: 0, expected, assumed: false };
    const delta = clockDelta(answer, reference.minutes);
    return {
      verdict: Math.abs(delta) <= DEFAULT_TOLERANCE.etoMin ? 'CORRECT' : 'OUT_OF_TOLERANCE',
      delta,
      expected,
      assumed: false,
    };
  }
  const expected = levelLabel(reference.ft);
  const answer = parseLevelAnswer(text);
  if (answer === null) {
    return { verdict: 'UNREADABLE', delta: 0, expected, assumed: reference.assumed };
  }
  const delta = answer - reference.ft;
  return {
    verdict: Math.abs(delta) <= DEFAULT_TOLERANCE.levelFt ? 'CORRECT' : 'OUT_OF_TOLERANCE',
    delta,
    expected,
    assumed: reference.assumed,
  };
}

// --------------------------------------------------------------------------- reloj

/**
 * La hora del reloj del tablero, en minutos. Es fija: la cambia el instructor con las flechas, no
 * corre sola. Si la cabecera trae algo que no es una hora, vale la de inicio del ejercicio.
 */
export function clockMinutes(board: Board, scenario: Scenario): UtcMinutes {
  return parseClock(board.header.clock) ?? scenario.startTime;
}

/** 692 → «11:32», como se escribe en la cabecera de la planilla. */
export function formatClock(minutes: UtcMinutes): string {
  const text = formatHhmm(minutes);
  return `${text.slice(0, 2)}:${text.slice(2)}`;
}

// ------------------------------------------------------------------------ historial

export interface History {
  readonly past: readonly Board[];
  readonly present: Board;
  readonly future: readonly Board[];
  /** Clave de la última acción, para juntar en un solo paso lo que se escribe tecla a tecla. */
  readonly lastKey: string | null;
}

export const HISTORY_LIMIT = 200;

export function historyOf(board: Board): History {
  return { past: [], present: board, future: [], lastKey: null };
}

/**
 * Aplica una acción. Una que no cambia nada no ocupa un paso de deshacer. Las que llegan seguidas
 * con la misma `coalesceKey` (escribir la hora en la cabecera) se deshacen juntas.
 */
export function commit(
  history: History,
  action: BoardAction,
  coalesceKey: string | null = null
): History {
  const present = reduce(history.present, action);
  if (present === history.present) return history;
  if (coalesceKey !== null && coalesceKey === history.lastKey) {
    return { ...history, present, future: [] };
  }
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present,
    future: [],
    lastKey: coalesceKey,
  };
}

export function undo(history: History): History {
  const previous = history.past[history.past.length - 1];
  if (previous === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    lastKey: null,
  };
}

export function redo(history: History): History {
  const next = history.future[0];
  if (next === undefined) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: history.future.slice(1),
    lastKey: null,
  };
}

// ------------------------------------------------------------------------- guardado

/** El tablero se guarda en el equipo, por ejercicio: así se prepara antes y se abre en la sala. */
export function storageKey(scenarioId: string): string {
  return `atcsims.clase.${scenarioId}`;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Lee un tablero guardado. Si no tiene la forma esperada (otra versión, un dato roto a mano),
 * devuelve null y se arranca de cero: un tablero a medias es peor que uno limpio.
 */
export function parseStored(text: string | null): Board | null {
  if (text === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(value) || value.version !== 1 || typeof value.scenarioId !== 'string') return null;
  const { bays, marks, notes, fills, header } = value;
  // Los tableros guardados antes del reloj no traen estos dos: valen vacíos.
  const entryTimes = value.entryTimes ?? {};
  const folded = value.folded ?? [];
  if (!isRecord(entryTimes) || !Array.isArray(folded)) return null;
  if (!Array.isArray(bays) || !Array.isArray(marks) || !Array.isArray(notes)) return null;
  if (!isRecord(fills) || !isRecord(header)) return null;
  const baysOk = bays.every(
    (bay) =>
      isRecord(bay) &&
      typeof bay.id === 'string' &&
      typeof bay.title === 'string' &&
      Array.isArray(bay.items) &&
      bay.items.every(
        (item) =>
          isRecord(item) &&
          typeof item.id === 'string' &&
          ((item.kind === 'strip' &&
            typeof item.flightId === 'string' &&
            typeof item.sector === 'number') ||
            (item.kind === 'separator' &&
              typeof item.label === 'string' &&
              FILL_COLORS.includes(item.color as FillColor)) ||
            item.kind === 'clock')
      )
  );
  const marksOk = marks.every(
    (mark) =>
      isRecord(mark) &&
      typeof mark.id === 'string' &&
      typeof mark.stripId === 'string' &&
      isRecord(mark.cell) &&
      typeof mark.cell.field === 'string' &&
      (mark.op === 'strike' || mark.op === 'write' || mark.op === 'highlight') &&
      (mark.ink === 'pen' || mark.ink === 'red')
  );
  const notesOk = notes.every(
    (note) =>
      isRecord(note) &&
      typeof note.id === 'string' &&
      typeof note.stripId === 'string' &&
      typeof note.text === 'string'
  );
  const fillsOk = Object.values(fills).every((c) => FILL_COLORS.includes(c as FillColor));
  const headerOk =
    ['clock', 'qnh', 'transitionLevel', 'frequencies'].every((k) => typeof header[k] === 'string') &&
    (header.met === 'VMC' || header.met === 'IMC');
  const entryTimesOk = Object.values(entryTimes).every(
    (m) => typeof m === 'number' && Number.isInteger(m) && m >= 0 && m < MINUTES_PER_DAY
  );
  const foldedOk = folded.every((id) => typeof id === 'string');
  if (!(baysOk && marksOk && notesOk && fillsOk && headerOk && entryTimesOk && foldedOk)) return null;
  return { ...(value as unknown as Board), entryTimes: entryTimes as Board['entryTimes'], folded: folded as string[] };
}
