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
  HISTORY_LIMIT,
  cellView,
  commit,
  historyOf,
  initialBoard,
  locate,
  orphanMarks,
  parseLevelAnswer,
  parseStored,
  parseTimeAnswer,
  reconcile,
  redo,
  reduce,
  referenceFor,
  stripId,
  stripLegs,
  undo,
  validate,
  type Board,
  type Mark,
} from '../src/clase/board.js';
import { ClassStrip, describeValidation } from '../src/clase/ClassStrip.js';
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
    expect(ids(board, 1)).toEqual(scenario.flights.map((f) => stripId(f.id, 1)));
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

  it('la strip del sector siguiente parte del fix de transferencia', () => {
    expect(flight.transferFix).not.toBeNull();
    const next = stripLegs(flight, 1);
    expect(next[0]!.fix).toBe(flight.transferFix);
    const current = stripLegs(flight, 0);
    expect(current[current.length - 1]!.fix).toBe(flight.transferFix);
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
  const render = (marks: readonly Mark[], showComputed: boolean) =>
    renderToString(
      createElement(ClassStrip, {
        flight,
        sector: 0,
        stripId: strip,
        marks,
        showComputed,
        selectedCell: null,
        onSelectCell: () => undefined,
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
});
