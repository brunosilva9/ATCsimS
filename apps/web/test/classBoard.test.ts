/**
 * El tablero del modo clase (N-26): orden de las strips, marcas a mano, validación de lo que dice
 * el alumno, deshacer y guardado. Todo sin dibujo, sobre el ejercicio de ejemplo.
 */

import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { formatHhmm, normalize } from '@brunosilva9/atcsims-core';
import type { Scenario } from '@brunosilva9/atcsims-core';
import { findProcedure, holdings, performance } from '@brunosilva9/atcsims-navdata';

import {
  CLOCK_ID,
  FIELD_INPUT,
  HISTORY_LIMIT,
  answerSummary,
  bridgeFix,
  checkAnswer,
  checkClock,
  checkQnh,
  effectiveFlight,
  cellView,
  clockMinutes,
  commit,
  currentAnswer,
  editableFixes,
  formatClock,
  historyOf,
  initialBoard,
  locate,
  orphanMarks,
  parseLevelAnswer,
  parseSpeedAnswer,
  parseStored,
  parseTimeAnswer,
  reconcile,
  redo,
  reduce,
  referenceFor,
  sanitizeInput,
  stripId,
  stripLegs,
  undo,
  validate,
  type Board,
  type Mark,
} from '../src/clase/board.js';
import { ClassStrip, cellLabel, describeValidation } from '../src/clase/ClassStrip.js';
import { clockMark, describePosition } from '../src/clase/ClockPanel.js';
import type { ClassStripProps } from '../src/clase/ClassStrip.js';
import { buildSampleScenario } from '../src/scenarios/sample.js';

const { scenario } = buildSampleScenario({ findProcedure, holdings, performance });
const flight = scenario.flights[0]!;
const ids = (board: Board, bay: number) => board.bays[bay]!.items.map((i) => i.id);

let markCounter = 0;
const mark = (partial: Omit<Mark, 'id' | 'ink'> & Partial<Pick<Mark, 'ink'>>): Mark => {
  markCounter += 1;
  return { id: `m${markCounter}`, ink: 'pen', ...partial };
};

describe('tablero inicial', () => {
  it('arranca con dos bahías y una strip por vuelo en cada una, en el orden del ejercicio', () => {
    const board = initialBoard(scenario);
    expect(board.bays.map((b) => b.title)).toEqual(['Sector actual', 'Sector siguiente']);
    expect(ids(board, 0)).toEqual(scenario.flights.map((f) => stripId(f.id, 0)));
    // El reloj arranca arriba de la bahía de la derecha.
    expect(ids(board, 1)).toEqual([CLOCK_ID, ...scenario.flights.map((f) => stripId(f.id, 1))]);
  });

  it('la cabecera sale del ejercicio: hora de inicio, QNH, nivel de transición y VMC', () => {
    const { header } = initialBoard(scenario);
    const start = formatHhmm(scenario.startTime);
    expect(header.clock).toBe(`${start.slice(0, 2)}:${start.slice(2)}`);
    expect(header.qnh).toBe(String(scenario.weather.qnhHpa));
    expect(header.transitionLevel).toBe(scenario.weather.transitionLevel);
    expect(header.met).toBe(scenario.weather.vmc ? 'VMC' : 'IMC');
    expect(header.frequencies).toBe('');
  });

  it('el puente es el penúltimo fix: la strip siguiente lleva el anterior, el puente y el siguiente', () => {
    const legs = flight.legs;
    expect(legs.length).toBeGreaterThanOrEqual(3);
    // Los ejercicios traen como transferencia el último fix, el valor por defecto.
    expect(flight.transferFix).toBe(legs[legs.length - 1]!.fix);
    const bridge = legs[legs.length - 2]!.fix;
    expect(bridgeFix(flight)).toBe(bridge);
    const current = stripLegs(flight, 0);
    expect(current[current.length - 1]!.fix).toBe(bridge);
    expect(stripLegs(flight, 1).map((l) => l.fix)).toEqual(legs.slice(-3).map((l) => l.fix));
  });

  it('un fix de transferencia anterior al último se respeta, y sin él las dos llevan el plan', () => {
    const legs = flight.legs;
    const early = { ...flight, transferFix: legs[1]!.fix };
    expect(bridgeFix(early)).toBe(legs[1]!.fix);
    expect(stripLegs(early, 0).map((l) => l.fix)).toEqual(legs.slice(0, 2).map((l) => l.fix));
    expect(stripLegs(early, 1)[0]!.fix).toBe(legs[0]!.fix);
    const none = { ...flight, transferFix: null };
    expect(stripLegs(none, 0)).toEqual(legs);
    expect(stripLegs(none, 1)).toEqual(legs);
  });
});

describe('mover', () => {
  const board = initialBoard(scenario);
  const [a, b, c] = ids(board, 0);

  it('hacia abajo, la posición de destino descuenta el lugar propio', () => {
    // Soltar a antes de c (posición 2) lo deja entre b y c.
    const moved = reduce(board, { type: 'move', itemId: a!, bayId: 'bahia-0', index: 2 });
    expect(ids(moved, 0).slice(0, 3)).toEqual([b, a, c]);
  });

  it('hacia arriba y a la otra bahía', () => {
    const up = reduce(board, { type: 'move', itemId: c!, bayId: 'bahia-0', index: 0 });
    expect(ids(up, 0).slice(0, 3)).toEqual([c, a, b]);
    const across = reduce(board, { type: 'move', itemId: a!, bayId: 'bahia-1', index: 0 });
    expect(ids(across, 1)[0]).toBe(a);
    expect(ids(across, 0)).not.toContain(a);
  });

  it('soltar en su mismo lugar no cambia el tablero', () => {
    expect(reduce(board, { type: 'move', itemId: a!, bayId: 'bahia-0', index: 0 })).toBe(board);
    expect(reduce(board, { type: 'move', itemId: a!, bayId: 'bahia-0', index: 1 })).toBe(board);
  });

  it('con el teclado: subir, bajar y cambiar de bahía, sin salirse de los bordes', () => {
    const down = reduce(board, { type: 'nudge', itemId: a!, delta: 1 });
    expect(ids(down, 0).slice(0, 2)).toEqual([b, a]);
    expect(reduce(board, { type: 'nudge', itemId: a!, delta: -1 })).toBe(board);
    const last = ids(board, 0)[ids(board, 0).length - 1]!;
    expect(reduce(board, { type: 'nudge', itemId: last, delta: 1 })).toBe(board);
    const right = reduce(board, { type: 'shiftBay', itemId: b!, delta: 1 });
    expect(locate(right, b!)).toEqual({ bay: 1, index: 1 });
    expect(reduce(board, { type: 'shiftBay', itemId: b!, delta: -1 })).toBe(board);
  });

  it('separadores: se agregan al final, cambian de color y texto, y se quitan', () => {
    let next = reduce(board, { type: 'addSeparator', id: 's1', bayId: 'bahia-0' });
    expect(ids(next, 0)[ids(next, 0).length - 1]).toBe('s1');
    next = reduce(next, { type: 'separatorColor', id: 's1', color: 'orange' });
    next = reduce(next, { type: 'separatorLabel', id: 's1', label: 'Secuencia TEGEB' });
    const separator = next.bays[0]!.items.find((i) => i.id === 's1');
    expect(separator).toEqual({ kind: 'separator', id: 's1', color: 'orange', label: 'Secuencia TEGEB' });
    next = reduce(next, { type: 'removeSeparator', id: 's1' });
    expect(ids(next, 0)).toEqual(ids(board, 0));
  });
});

describe('marcas sobre una casilla', () => {
  const strip = stripId(flight.id, 0);
  const fix = stripLegs(flight, 0)[2]!.fix;
  const cell = { field: 'time' as const, fix };

  it('tachar deja el valor impreso visible y cruzado', () => {
    const view = cellView([mark({ stripId: strip, cell, op: 'strike' })], strip, cell);
    expect(view.originalStruck).toBe(true);
    expect(view.written).toEqual([]);
  });

  it('escribir sobre un valor a la vista lo tacha; sobre una casilla oculta, no', () => {
    const over = cellView(
      [mark({ stripId: strip, cell, op: 'write', value: '1136', overOriginal: true })],
      strip,
      cell
    );
    expect(over.originalStruck).toBe(true);
    const blank = cellView(
      [mark({ stripId: strip, cell, op: 'write', value: '1136', overOriginal: false })],
      strip,
      cell
    );
    expect(blank.originalStruck).toBe(false);
  });

  it('lo nuevo tacha lo anterior, y tachar después tacha lo último escrito', () => {
    const marks = [
      mark({ stripId: strip, cell, op: 'write', value: '1136', overOriginal: false }),
      mark({ stripId: strip, cell, op: 'write', value: '1138', ink: 'red' }),
      mark({ stripId: strip, cell, op: 'strike' }),
    ];
    const view = cellView(marks, strip, cell);
    expect(view.written.map((w) => [w.value, w.ink, w.struck])).toEqual([
      ['1136', 'pen', true],
      ['1138', 'red', true],
    ]);
    expect(view.originalStruck).toBe(false);
  });

  it('en la ruta, lo escrito se agrega sin tachar, como la aproximación de 2RUN', () => {
    const route = { field: 'route' as const };
    const marks = [
      mark({ stripId: strip, cell: route, op: 'write', value: 'IY17L', ink: 'red', overOriginal: true }),
      mark({ stripId: strip, cell: route, op: 'write', value: 'EAT1132', ink: 'red', overOriginal: true }),
    ];
    const view = cellView(marks, strip, route);
    expect(view.originalStruck).toBe(false);
    expect(view.written.map((w) => w.struck)).toEqual([false, false]);
    // Tachar sigue disponible aparte, y tacha lo último.
    const struck = cellView([...marks, mark({ stripId: strip, cell: route, op: 'strike' })], strip, route);
    expect(struck.written.map((w) => w.struck)).toEqual([false, true]);
  });

  it('el marcador se pone y se saca; las marcas de otra casilla no cuentan', () => {
    const other = { field: 'time' as const, fix: stripLegs(flight, 0)[1]!.fix };
    const marks = [
      mark({ stripId: strip, cell, op: 'highlight' }),
      mark({ stripId: strip, cell: other, op: 'strike' }),
    ];
    expect(cellView(marks, strip, cell)).toMatchObject({ highlighted: true, originalStruck: false });
    expect(cellView([...marks, mark({ stripId: strip, cell, op: 'highlight' })], strip, cell).highlighted).toBe(false);
  });

  it('quitar las marcas de una casilla deja las de las demás', () => {
    const other = { field: 'level' as const };
    let board = initialBoard(scenario);
    board = reduce(board, { type: 'mark', mark: mark({ stripId: strip, cell, op: 'strike' }) });
    board = reduce(board, { type: 'mark', mark: mark({ stripId: strip, cell: other, op: 'strike' }) });
    board = reduce(board, { type: 'clearCell', stripId: strip, cell });
    expect(board.marks.map((m) => m.cell.field)).toEqual(['level']);
  });

  it('las marcas no cambian el ejercicio', () => {
    const before = JSON.stringify(scenario);
    let board = initialBoard(scenario);
    board = reduce(board, { type: 'mark', mark: mark({ stripId: strip, cell, op: 'write', value: '1200' }) });
    board = reduce(board, { type: 'fill', stripId: strip, color: 'yellow' });
    expect(board.fills[strip]).toBe('yellow');
    expect(JSON.stringify(scenario)).toBe(before);
  });
});

describe('validar lo que dice el alumno', () => {
  const legs = stripLegs(flight, 0);
  const leg = legs[2]!;
  const expected = normalize(leg.eto);
  const reference = referenceFor(flight, 0, { field: 'time', fix: leg.fix })!;

  it('la hora calculada de un fix es la referencia; la del punto de entrada, no', () => {
    expect(reference).toEqual({ kind: 'time', minutes: expected });
    expect(referenceFor(flight, 0, { field: 'time', fix: legs[0]!.fix })).toBeNull();
    expect(referenceFor(flight, 0, { field: 'level' })).toBeNull();
    expect(referenceFor(flight, 0, { field: 'route' })).toBeNull();
  });

  it('en la strip del sector siguiente se valida también su primer punto, que se calcula', () => {
    const next = stripLegs(flight, 1)[0]!;
    expect(referenceFor(flight, 1, { field: 'time', fix: next.fix })).toEqual({
      kind: 'time',
      minutes: normalize(next.eto),
    });
    const level = referenceFor(flight, 1, { field: 'level' });
    expect(level?.kind).toBe(next.levelFt === null ? undefined : 'level');
  });

  it('coincide dentro de 1 minuto, como en el modo prueba', () => {
    expect(validate(reference, formatHhmm(expected))).toMatchObject({ verdict: 'CORRECT', delta: 0 });
    expect(validate(reference, formatHhmm(expected + 1))).toMatchObject({ verdict: 'CORRECT', delta: 1 });
    expect(validate(reference, formatHhmm(expected - 3))).toMatchObject({
      verdict: 'OUT_OF_TOLERANCE',
      delta: -3,
      expected: formatHhmm(expected),
    });
    expect(validate(reference, 'once y algo').verdict).toBe('UNREADABLE');
  });

  it('acepta la hora con o sin separador, o solo los minutos', () => {
    expect(parseTimeAnswer('11:36', 0)).toBe(11 * 60 + 36);
    expect(parseTimeAnswer('11.36', 0)).toBe(11 * 60 + 36);
    expect(parseTimeAnswer('136', 0)).toBe(60 + 36);
    expect(parseTimeAnswer('2460', 0)).toBeNull();
    // Solo minutos: la hora más cercana a la calculada, también al cruzar la hora y la medianoche.
    expect(parseTimeAnswer('36', 11 * 60 + 34)).toBe(11 * 60 + 36);
    expect(parseTimeAnswer('01', 11 * 60 + 59)).toBe(12 * 60 + 1);
    expect(parseTimeAnswer('58', 12 * 60 + 1)).toBe(11 * 60 + 58);
    expect(parseTimeAnswer('01', 23 * 60 + 59)).toBe(1);
    expect(validate({ kind: 'time', minutes: 23 * 60 + 59 }, '0001')).toMatchObject({ delta: 2 });
  });

  it('niveles: FL240, 240 y 24000 son lo mismo; 5000 son pies', () => {
    expect(parseLevelAnswer('FL240')).toBe(24000);
    expect(parseLevelAnswer('240')).toBe(24000);
    expect(parseLevelAnswer('24000')).toBe(24000);
    expect(parseLevelAnswer('5000')).toBe(5000);
    expect(parseLevelAnswer('A050')).toBe(5000);
    expect(parseLevelAnswer('nivel')).toBeNull();
    const level = { kind: 'level' as const, ft: 24000, assumed: false };
    expect(validate(level, 'FL240').verdict).toBe('CORRECT');
    expect(validate(level, '250')).toMatchObject({ verdict: 'OUT_OF_TOLERANCE', delta: 1000 });
  });
});

describe('deshacer', () => {
  const board = initialBoard(scenario);
  const strip = stripId(flight.id, 0);

  it('deshace y rehace en orden, y una acción nueva borra lo que había para rehacer', () => {
    let h = historyOf(board);
    h = commit(h, { type: 'fill', stripId: strip, color: 'gray' });
    h = commit(h, { type: 'fill', stripId: strip, color: 'orange' });
    expect(h.present.fills[strip]).toBe('orange');
    h = undo(h);
    expect(h.present.fills[strip]).toBe('gray');
    h = redo(h);
    expect(h.present.fills[strip]).toBe('orange');
    h = undo(undo(h));
    expect(h.present).toBe(board);
    h = commit(h, { type: 'fill', stripId: strip, color: 'green' });
    expect(h.future).toEqual([]);
  });

  it('una acción que no cambia nada no ocupa un paso', () => {
    const h = commit(historyOf(board), { type: 'fill', stripId: strip, color: null });
    expect(h.past).toEqual([]);
  });

  it('lo que se escribe tecla a tecla en la cabecera se deshace de una vez', () => {
    let h = historyOf(board);
    for (const clock of ['1', '11', '113', '1132']) {
      h = commit(h, { type: 'header', patch: { clock } }, 'cabecera:hora');
    }
    h = commit(h, { type: 'header', patch: { qnh: '1009' } }, 'cabecera:qnh');
    expect(h.past.length).toBe(2);
    expect(undo(undo(h)).present.header.clock).toBe(board.header.clock);
  });

  it('guarda a lo más HISTORY_LIMIT pasos', () => {
    let h = historyOf(board);
    for (let i = 0; i <= HISTORY_LIMIT + 5; i++) {
      h = commit(h, { type: 'header', patch: { frequencies: String(i) } });
    }
    expect(h.past.length).toBe(HISTORY_LIMIT);
  });
});

describe('guardado en el equipo', () => {
  it('lee lo que guardó y rechaza lo que no tiene la forma de un tablero', () => {
    let board = initialBoard(scenario);
    board = reduce(board, { type: 'addNote', note: { id: 'n1', stripId: stripId(flight.id, 0), text: 'NOTIFIQUE: DEJANDO' } });
    expect(parseStored(JSON.stringify(board))).toEqual(board);
    expect(parseStored(null)).toBeNull();
    expect(parseStored('{')).toBeNull();
    expect(parseStored(JSON.stringify({ ...board, version: 2 }))).toBeNull();
    expect(parseStored(JSON.stringify({ ...board, fills: { x: 'fucsia' } }))).toBeNull();
  });

  it('se ajusta al ejercicio si cambió: sin los vuelos que salieron, con los nuevos al final', () => {
    const gone = scenario.flights[1]!;
    let board = initialBoard(scenario);
    board = reduce(board, { type: 'fill', stripId: stripId(gone.id, 0), color: 'gray' });
    board = reduce(board, {
      type: 'mark',
      mark: mark({ stripId: stripId(gone.id, 0), cell: { field: 'callsign' }, op: 'highlight' }),
    });
    const fewer: Scenario = { ...scenario, flights: scenario.flights.filter((f) => f.id !== gone.id) };
    const trimmed = reconcile(board, fewer);
    expect(ids(trimmed, 0)).not.toContain(stripId(gone.id, 0));
    expect(trimmed.fills).toEqual({});
    expect(trimmed.marks).toEqual([]);
    const back = reconcile(trimmed, scenario);
    expect(ids(back, 0)[ids(back, 0).length - 1]).toBe(stripId(gone.id, 0));
  });

  it('una marca sobre un fix que ya no está en su strip queda listada aparte', () => {
    let board = initialBoard(scenario);
    const strip = stripId(flight.id, 0);
    board = reduce(board, { type: 'mark', mark: mark({ stripId: strip, cell: { field: 'time', fix: 'NOEXISTE' }, op: 'strike' }) });
    board = reduce(board, { type: 'mark', mark: mark({ stripId: strip, cell: { field: 'time', fix: flight.legs[1]!.fix }, op: 'strike' }) });
    expect(orphanMarks(board, scenario).map((m) => m.cell.fix)).toEqual(['NOEXISTE']);
  });
});

describe('ClassStrip', () => {
  const strip = stripId(flight.id, 0);
  const leg = stripLegs(flight, 0)[2]!;
  const cell = { field: 'time' as const, fix: leg.fix };
  // React separa con <!-- --> los textos contiguos al renderizar en servidor: no son parte del texto.
  const render = (marks: readonly Mark[], showComputed: boolean, extra: Partial<ClassStripProps> = {}) =>
    renderToString(
      createElement(ClassStrip, {
        flight,
        sector: 0,
        stripId: strip,
        marks,
        showComputed,
        selectedCell: null,
        onSelectCell: () => undefined,
        clock: null,
        editing: null,
        onStartEdit: () => undefined,
        onSaveFix: () => undefined,
        onSaveEntry: () => undefined,
        onSaveCell: () => undefined,
        onCancelEdit: () => undefined,
        ink: 'pen',
        answersFolded: false,
        entryOriginal: null,
        ...extra,
      })
    ).replaceAll('<!-- -->', '');

  it('con las horas ocultas, la casilla calculada sale en blanco; la de entrada, no', () => {
    const hours = formatHhmm(leg.eto).slice(0, 2);
    const minutes = formatHhmm(leg.eto).slice(2);
    const hidden = render([], false);
    expect(hidden).toContain(`${flight.callsign}, hora en ${leg.fix}, por calcular`);
    expect(hidden).toContain(`${flight.callsign}, hora en ${flight.legs[0]!.fix}:`);
    const shown = render([], true);
    expect(shown).not.toContain('por calcular');
    expect(shown).toContain(`${hours}</span><sup`);
    expect(shown).toContain(minutes);
  });

  it('lo escrito en azul lleva si coincide; en rojo, no', () => {
    const right = formatHhmm(normalize(leg.eto));
    const html = render([mark({ stripId: strip, cell, op: 'write', value: right, overOriginal: false })], false);
    expect(html).toContain('correcto');
    const wrong = formatHhmm(normalize(leg.eto) + 5);
    const off = render([mark({ stripId: strip, cell, op: 'write', value: wrong, overOriginal: false })], true);
    expect(off).toContain('no coincide');
    const red = render([mark({ stripId: strip, cell, op: 'write', value: wrong, ink: 'red' })], true);
    expect(red).not.toContain('no coincide');
    expect(red).not.toContain('correcto');
  });

  it('la respuesta equivocada conserva su ✗ aunque el instructor la corrija en rojo', () => {
    const wrong = formatHhmm(normalize(leg.eto) + 5);
    const html = render(
      [
        mark({ stripId: strip, cell, op: 'write', value: wrong, overOriginal: false }),
        mark({ stripId: strip, cell, op: 'write', value: formatHhmm(normalize(leg.eto)), ink: 'red' }),
      ],
      false
    );
    expect(html).toContain('_struckValue_');
    expect(html).toContain('no coincide');
  });

  it('el detalle dice el valor y el desvío solo con las horas a la vista', () => {
    const validation = validate({ kind: 'time', minutes: 11 * 60 + 11 }, '1114');
    expect(describeValidation(validation, 'min', true)).toBe('No coincide: el cálculo da 1111 (+3 min).');
    expect(describeValidation(validation, 'min', false)).toBe('No coincide con el cálculo.');
    const near = validate({ kind: 'time', minutes: 11 * 60 + 11 }, '10');
    expect(describeValidation(near, 'min', true)).toBe(
      'Coincide con el cálculo: 1111 (−1 min), dentro de la tolerancia.'
    );
  });

  it('el nivel y la velocidad del alumno van bajo la hora del fix, solo si se dijeron', () => {
    const plain = render([], false);
    expect(plain).not.toContain(`nivel en ${leg.fix}`);
    const html = render(
      [
        mark({ stripId: strip, cell: { field: 'level', fix: leg.fix }, op: 'write', value: '999' }),
        mark({ stripId: strip, cell: { field: 'gs', fix: leg.fix }, op: 'write', value: String(leg.gsKt) }),
      ],
      false
    );
    expect(html).toContain(`${flight.callsign}, nivel en ${leg.fix}, por calcular`);
    expect(html).toContain(`${flight.callsign}, velocidad en ${leg.fix}, por calcular`);
    expect(html).toContain('no coincide');
    expect(html).toContain('correcto');
  });

  it('con doble clic, el fix abre H, N y V con lo último que dijo el alumno', () => {
    const html = render(
      [mark({ stripId: strip, cell: { field: 'gs', fix: leg.fix }, op: 'write', value: '280' })],
      false,
      { editing: { cell, mode: 'answers' } }
    );
    expect(html).toContain(`Respuesta del alumno en ${leg.fix}`);
    expect(html).toContain(`Hora de ${flight.callsign} en ${leg.fix}`);
    expect(html).toContain(`Nivel de ${flight.callsign} en ${leg.fix}`);
    expect(html).toContain('value="280"');
  });

  it('en tinta roja, H, N y V son la corrección del instructor, con lo último que escribió', () => {
    const html = render(
      [
        mark({ stripId: strip, cell: { field: 'gs', fix: leg.fix }, op: 'write', value: '280' }),
        mark({ stripId: strip, cell: { field: 'gs', fix: leg.fix }, op: 'write', value: '250', ink: 'red' }),
      ],
      true,
      { editing: { cell, mode: 'answers' }, ink: 'red' }
    );
    expect(html).toContain(`Corrección del instructor en ${leg.fix}`);
    expect(html).toContain('value="250"');
    expect(html).not.toContain('value="280"');
  });

  it('cualquier otra casilla se abre sola en la strip, con el filtro de su dato', () => {
    const html = render([], true, { editing: { cell: { field: 'ssr' }, mode: 'cell' } });
    expect(html).toContain(`aria-label="código SSR de ${flight.callsign}"`);
    expect(html).toContain('maxLength="4"');
    expect(html).toContain('inputMode="numeric"');
    // Las demás casillas siguen siendo botones: solo se abre la pedida.
    expect(html).not.toContain(`aria-label="indicativo de ${flight.callsign}"`);
  });

  it('la casilla abierta arranca con lo último escrito en esa tinta', () => {
    const route = { field: 'route' as const };
    const html = render([mark({ stripId: strip, cell: route, op: 'write', value: 'DCT TEGEB' })], true, {
      editing: { cell: route, mode: 'cell' },
    });
    expect(html).toContain('value="DCT TEGEB"');
    expect(html).toContain(`ruta de ${flight.callsign}: lo que dice el alumno`);
  });

  it('marca el fix del reloj con su frase', () => {
    const html = render([], true, { clock: { fix: leg.fix, note: `A las 11:32, sobre ${leg.fix}.` } });
    expect(html).toContain('_atClock_');
    expect(html).toContain(`A las 11:32, sobre ${leg.fix}.`);
  });
});

describe('casillas H, N y V', () => {
  const strip = stripId(flight.id, 0);
  const legs = stripLegs(flight, 0);
  const second = legs[1]!;

  it('nivel y velocidad de un fix calculado se validan; los del punto de entrada, no', () => {
    expect(referenceFor(flight, 0, { field: 'gs', fix: second.fix })).toEqual({ kind: 'speed', kt: second.gsKt });
    const level = referenceFor(flight, 0, { field: 'level', fix: second.fix });
    expect(level === null || level.kind === 'level').toBe(true);
    expect(referenceFor(flight, 0, { field: 'gs', fix: legs[0]!.fix })).toBeNull();
    expect(referenceFor(flight, 0, { field: 'level', fix: legs[0]!.fix })).toBeNull();
    // La TAS del plan es dato del enunciado.
    expect(referenceFor(flight, 0, { field: 'tas' })).toBeNull();
  });

  it('se editan los fixes que el alumno calcula, no el de entrada', () => {
    expect(editableFixes(flight, 0)).toEqual(legs.slice(1).map((l) => l.fix));
    // En la strip siguiente, todo se calcula: también el fix anterior al puente.
    expect(editableFixes(flight, 1)).toEqual(stripLegs(flight, 1).map((l) => l.fix));
  });

  it('velocidades: 250, N0250 y 250 kt son lo mismo; tolerancia de 10 kt', () => {
    expect(parseSpeedAnswer('250')).toBe(250);
    expect(parseSpeedAnswer('N0250')).toBe(250);
    expect(parseSpeedAnswer('250 kt')).toBe(250);
    expect(parseSpeedAnswer('rápido')).toBeNull();
    expect(validate({ kind: 'speed', kt: 250 }, '260').verdict).toBe('CORRECT');
    expect(validate({ kind: 'speed', kt: 250 }, '261').verdict).toBe('OUT_OF_TOLERANCE');
    expect(validate({ kind: 'speed', kt: 250 }, '').verdict).toBe('UNREADABLE');
  });

  it('las tres casillas se guardan en un solo paso de deshacer', () => {
    const board = initialBoard(scenario);
    let h = historyOf(board);
    h = commit(h, {
      type: 'marks',
      marks: [
        mark({ stripId: strip, cell: { field: 'time', fix: second.fix }, op: 'write', value: '1130' }),
        mark({ stripId: strip, cell: { field: 'level', fix: second.fix }, op: 'write', value: '240' }),
        mark({ stripId: strip, cell: { field: 'gs', fix: second.fix }, op: 'write', value: '300' }),
      ],
    });
    expect(h.present.marks).toHaveLength(3);
    expect(undo(h).present.marks).toHaveLength(0);
    expect(commit(h, { type: 'marks', marks: [] })).toBe(h);
  });

  it('lo vigente de una casilla es lo último en azul sin tachar', () => {
    const cell = { field: 'gs' as const, fix: second.fix };
    const marks = [
      mark({ stripId: strip, cell, op: 'write', value: '300' }),
      mark({ stripId: strip, cell, op: 'write', value: '310' }),
      mark({ stripId: strip, cell, op: 'write', value: '320', ink: 'red' }),
    ];
    // El rojo tacha el 310: lo vigente del alumno ya no hay.
    expect(currentAnswer(marks, strip, cell)).toBe('');
    expect(currentAnswer(marks.slice(0, 2), strip, cell)).toBe('310');
    expect(currentAnswer([], strip, cell)).toBe('');
  });

  it('cada casilla acepta solo lo que pide', () => {
    expect(sanitizeInput(FIELD_INPUT.gs, 'a2b50c9')).toBe('250');
    expect(sanitizeInput(FIELD_INPUT.time, '11:36x')).toBe('1136');
    expect(sanitizeInput(FIELD_INPUT.time, '113612')).toBe('1136');
    expect(sanitizeInput(FIELD_INPUT.level, 'FL240')).toBe('240');
    expect(sanitizeInput(FIELD_INPUT.ssr, '1289')).toBe('12');
    expect(sanitizeInput(FIELD_INPUT.callsign, 'lan 715')).toBe('LAN715');
    expect(sanitizeInput(FIELD_INPUT.route, 'dct ugola!')).toBe('DCT UGOLA');
  });

  it('el nombre de cada casilla dice el dato y el fix', () => {
    expect(cellLabel({ field: 'time', fix: 'UGOLA' })).toBe('hora en UGOLA');
    expect(cellLabel({ field: 'gs', fix: 'UGOLA' })).toBe('velocidad en UGOLA');
    expect(cellLabel({ field: 'fix', fix: 'UGOLA' })).toBe('fix UGOLA');
    expect(cellLabel({ field: 'level' })).toBe('nivel');
  });
});

describe('reloj', () => {
  it('la hora de la cabecera manda; si no se lee, vale la de inicio', () => {
    const board = initialBoard(scenario);
    expect(clockMinutes(board, scenario)).toBe(scenario.startTime);
    expect(clockMinutes({ ...board, header: { ...board.header, clock: '11:32' } }, scenario)).toBe(692);
    expect(clockMinutes({ ...board, header: { ...board.header, clock: 'mañana' } }, scenario)).toBe(
      scenario.startTime
    );
    expect(formatClock(692)).toBe('11:32');
    expect(formatClock(5)).toBe('00:05');
  });

  it('dice la posición en palabras, y el nivel interpolado se declara', () => {
    const between = describePosition({
      kind: 'between',
      from: 'VULBI',
      to: 'UGOLA',
      toEto: 700,
      distToGoNm: 12.46,
      levelFt: 18000,
      levelInterpolated: true,
      gsKt: 320,
    });
    expect(between.where).toBe('VULBI → UGOLA');
    expect(between.detail).toBe('faltan 12.5 NM · UGOLA a las 1140');
    // Como en la strip: centenas de pies.
    expect(between.level).toBe('180');
    expect(between.levelInterpolated).toBe(true);
    expect(between.gs).toBe('320 kt');
    expect(describePosition({ kind: 'notYet', fix: 'VULBI', at: 690 }).where).toBe('Todavía no entra');
    expect(describePosition(null).level).toBe('—');
  });

  it('marca en la strip el punto sobre el que está o al que se dirige; antes y después, ninguno', () => {
    expect(clockMark({ kind: 'over', fix: 'UGOLA', levelFt: 24000, gsKt: 300 }, 692)).toEqual({
      fix: 'UGOLA',
      note: 'A las 11:32, sobre UGOLA.',
    });
    expect(
      clockMark(
        { kind: 'between', from: 'A', to: 'B', toEto: 700, distToGoNm: 3, levelFt: null, levelInterpolated: false, gsKt: 200 },
        692
      )?.fix
    ).toBe('B');
    expect(clockMark({ kind: 'past', fix: 'B', at: 600 }, 692)).toBeNull();
    expect(clockMark({ kind: 'notYet', fix: 'A', at: 800 }, 692)).toBeNull();
  });
});

describe('reloj en el tablero', () => {
  it('se mueve como una strip, entre bahías, y no se puede quitar como un separador', () => {
    let board = initialBoard(scenario);
    board = reduce(board, { type: 'shiftBay', itemId: CLOCK_ID, delta: -1 });
    expect(ids(board, 0)[0]).toBe(CLOCK_ID);
    expect(ids(board, 1)).not.toContain(CLOCK_ID);
    expect(reduce(board, { type: 'removeSeparator', id: CLOCK_ID })).toBe(board);
  });

  it('un tablero guardado antes del reloj lo recibe arriba de la última bahía, sin horas ni pliegues', () => {
    const board = initialBoard(scenario);
    const old = {
      ...board,
      bays: board.bays.map((bay) => ({ ...bay, items: bay.items.filter((i) => i.kind !== 'clock') })),
    } as Record<string, unknown>;
    delete old.entryTimes;
    delete old.folded;
    const stored = parseStored(JSON.stringify(old));
    expect(stored).not.toBeNull();
    expect(stored!.entryTimes).toEqual({});
    expect(stored!.folded).toEqual([]);
    const fixed = reconcile(stored!, scenario);
    expect(ids(fixed, 1)[0]).toBe(CLOCK_ID);
    expect(fixed.bays.flatMap((b) => b.items).filter((i) => i.kind === 'clock')).toHaveLength(1);
    expect(parseStored(JSON.stringify(initialBoard(scenario)))).toEqual(initialBoard(scenario));
  });
});

describe('hora de entrada de la clase', () => {
  it('corre el vuelo entero en el tablero y el ejercicio no cambia', () => {
    let board = initialBoard(scenario);
    board = reduce(board, { type: 'entryTime', flightId: flight.id, minutes: flight.entryTime + 7 });
    const moved = effectiveFlight(flight, board.entryTimes);
    expect(moved.entryTime).toBe(normalize(flight.entryTime + 7));
    expect(moved.legs.map((l) => l.eto)).toEqual(flight.legs.map((l) => normalize(l.eto + 7)));
    expect(scenario.flights[0]!.entryTime).toBe(flight.entryTime);
    // La referencia para validar es la hora corrida.
    expect(referenceFor(moved, 0, { field: 'time', fix: moved.legs[2]!.fix })).toEqual({
      kind: 'time',
      minutes: normalize(flight.legs[2]!.eto + 7),
    });
    const back = reduce(board, { type: 'entryTime', flightId: flight.id, minutes: null });
    expect(back.entryTimes).toEqual({});
    expect(effectiveFlight(flight, back.entryTimes)).toBe(flight);
  });

  it('se olvida si el vuelo sale del ejercicio', () => {
    const board = reduce(initialBoard(scenario), { type: 'entryTime', flightId: flight.id, minutes: 600 });
    const fewer: Scenario = { ...scenario, flights: scenario.flights.slice(1) };
    expect(reconcile(board, fewer).entryTimes).toEqual({});
  });
});

describe('respuestas plegadas', () => {
  const strip = stripId(flight.id, 0);
  const second = stripLegs(flight, 0)[1]!;

  it('se pliegan y despliegan por strip', () => {
    let board = initialBoard(scenario);
    board = reduce(board, { type: 'fold', stripId: strip, folded: true });
    expect(board.folded).toEqual([strip]);
    expect(reduce(board, { type: 'fold', stripId: strip, folded: true })).toBe(board);
    expect(reduce(board, { type: 'fold', stripId: strip, folded: false }).folded).toEqual([]);
  });

  it('el resumen cuenta una respuesta vigente por casilla, y cómo salió', () => {
    const marks = [
      mark({ stripId: strip, cell: { field: 'gs', fix: second.fix }, op: 'write', value: '999' }),
      mark({ stripId: strip, cell: { field: 'gs', fix: second.fix }, op: 'write', value: String(second.gsKt) }),
      mark({ stripId: strip, cell: { field: 'time', fix: second.fix }, op: 'write', value: formatHhmm(normalize(second.eto) + 9) }),
      mark({ stripId: strip, cell: { field: 'route' }, op: 'write', value: 'IY17L' }),
      mark({ stripId: strip, cell: { field: 'route' }, op: 'write', value: 'DCT', ink: 'red' }),
    ];
    expect(answerSummary(marks, strip, flight, 0)).toEqual({ correct: 1, wrong: 1, other: 1 });
  });
});

describe('valores que no pueden ser', () => {
  it('horas: las 3520 no existen; solo minutos, hasta 59', () => {
    expect(checkAnswer('time', '3520')).toMatch(/no es una hora/);
    expect(checkAnswer('time', '1160')).toMatch(/no es una hora/);
    expect(checkAnswer('time', '75')).toMatch(/no son minutos/);
    expect(checkAnswer('time', '1136')).toBeNull();
    expect(checkAnswer('time', '36')).toBeNull();
    expect(checkAnswer('time', '')).toBeNull();
    expect(checkClock('2359')).toBeNull();
    expect(checkClock('36')).toMatch(/tres o cuatro cifras/);
  });

  it('niveles y velocidades fuera de lo posible; lejos del cálculo, sí se escriben', () => {
    expect(checkAnswer('level', '999')).toMatch(/FL999/);
    expect(checkAnswer('level', '99999')).toMatch(/99999 ft/);
    expect(checkAnswer('level', '240')).toBeNull();
    expect(checkAnswer('level', '5000')).toBeNull();
    expect(checkAnswer('gs', '999')).toMatch(/999 kt/);
    expect(checkAnswer('gs', '12')).toMatch(/12 kt/);
    expect(checkAnswer('gs', '5')).toMatch(/5 kt no es una velocidad posible/);
    expect(checkAnswer('gs', '250')).toBeNull();
    // Un nivel equivocado pero posible es un error del alumno: se escribe y sale con ✗.
    expect(checkAnswer('level', '100')).toBeNull();
  });

  it('códigos e identificadores con su forma', () => {
    expect(checkAnswer('ssr', '123')).toMatch(/cuatro cifras/);
    expect(checkAnswer('ssr', '2506')).toBeNull();
    expect(checkAnswer('adep', 'SCE')).toMatch(/cuatro letras/);
    expect(checkAnswer('callsign', '7LAN')).toMatch(/empieza con letra/);
    expect(checkAnswer('route', 'DCT UGOLA')).toBeNull();
    expect(checkQnh('1013')).toBeNull();
    expect(checkQnh('3013')).toMatch(/no es un QNH posible/);
  });
});

describe('ClassStrip, hora de entrada y pliegue', () => {
  const strip = stripId(flight.id, 0);
  const entry = stripLegs(flight, 0)[0]!;
  const second = stripLegs(flight, 0)[1]!;
  const render = (props: Partial<ClassStripProps>, marks: readonly Mark[] = []) =>
    renderToString(
      createElement(ClassStrip, {
        flight,
        sector: 0,
        stripId: strip,
        marks,
        showComputed: true,
        selectedCell: null,
        onSelectCell: () => undefined,
        clock: null,
        editing: null,
        onStartEdit: () => undefined,
        onSaveFix: () => undefined,
        onSaveEntry: () => undefined,
        onSaveCell: () => undefined,
        onCancelEdit: () => undefined,
        ink: 'pen',
        answersFolded: false,
        entryOriginal: null,
        ...props,
      })
    ).replaceAll('<!-- -->', '');

  it('un clic en la hora de entrada abre su casilla con la hora actual', () => {
    const html = render({ editing: { cell: { field: 'time', fix: entry.fix }, mode: 'entry' } });
    expect(html).toContain(`Hora de entrada de ${flight.callsign} en ${entry.fix}, para la clase`);
    expect(html).toContain(`value="${formatHhmm(entry.eto)}"`);
  });

  it('la hora de entrada cambiada lo dice, con la del ejercicio', () => {
    const html = render({ entryOriginal: 600 });
    expect(html).toContain('cambiada para la clase; en el ejercicio, 1000');
    expect(html).toContain('_changed_');
  });

  it('plegadas, las respuestas del alumno no se dibujan; lo del instructor en rojo, sí', () => {
    const marks = [
      mark({ stripId: strip, cell: { field: 'gs', fix: second.fix }, op: 'write', value: '280' }),
      mark({ stripId: strip, cell: { field: 'route' }, op: 'write', value: 'IY17L', ink: 'red' }),
    ];
    const open = render({}, marks);
    expect(open).toContain(`velocidad en ${second.fix}`);
    const folded = render({ answersFolded: true }, marks);
    expect(folded).not.toContain(`velocidad en ${second.fix}`);
    expect(folded).toContain('IY17L');
  });
});
