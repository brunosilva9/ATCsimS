/**
 * El Excel de /print trae lo mismo que la hoja impresa. En prueba, sin la clave, no trae ninguna
 * hora calculada fuera del dato dado: el diagrama y las strips resueltas son la respuesta.
 */

import { describe, expect, it } from 'vitest';

import { formatHhmm, isGiven, type Operator } from '@brunosilva9/atcsims-core';
import { findProcedure, holdings, performance } from '@brunosilva9/atcsims-navdata';

import { diagramRows, printSheets, sheetTitle } from '../src/export/printWorkbook.js';
import { buildSampleScenario } from '../src/scenarios/sample.js';

const { scenario } = buildSampleScenario({ findProcedure, holdings, performance });
const operators: readonly Operator[] = [{ icaoPrefix: 'LAN', name: 'LATAM Airlines Chile', country: 'Chile', telephony: 'LAN CHILE' }];

/** Todo el texto de un libro, para buscar en él. */
const textOf = (sheets: ReturnType<typeof printSheets>) =>
  sheets
    .flatMap((s) => s.rows.flat())
    .map((c) => (c !== null && typeof c === 'object' && !(c instanceof Date) ? c.value : c))
    .filter((v) => v !== null && v !== undefined)
    .map(String);

describe('Excel de lo imprimible', () => {
  it('práctica: strips APP, sector siguiente y diagrama, con el título del ejercicio', () => {
    const sheets = printSheets(scenario, 'practice', false, operators);
    expect(sheets.map((s) => s.name)).toEqual(['Strips APP', 'Sector siguiente', 'Diagrama']);
    for (const sheet of sheets) expect(sheet.rows[0]?.[0]).toMatchObject({ value: sheetTitle(scenario) });
  });

  it('las strips llevan el callsign radiotelefónico del operador', () => {
    const texts = textOf(printSheets(scenario, 'practice', false, operators));
    expect(texts).toContain('LAN CHILE');
  });

  it('prueba sin clave: solo la ficha en blanco, sin las horas que hay que calcular', () => {
    const sheets = printSheets(scenario, 'exam', false, operators);
    expect(sheets.map((s) => s.name)).toEqual(['Ficha en blanco']);
    const texts = new Set(textOf(sheets));
    const flight = scenario.flights.find((f) => f.legs.some((l) => !isGiven(l.seq)))!;
    const given = flight.legs.find((l) => isGiven(l.seq))!;
    expect(texts.has(formatHhmm(given.eto))).toBe(true);
    // Ninguna hora a calcular aparece, salvo que coincida con una hora dada de otro vuelo.
    const givenTimes = new Set(scenario.flights.flatMap((f) => f.legs.filter((l) => isGiven(l.seq)).map((l) => formatHhmm(l.eto))));
    const leaked = flight.legs
      .filter((l) => !isGiven(l.seq))
      .map((l) => formatHhmm(l.eto))
      .filter((t) => !givenTimes.has(t) && texts.has(t));
    expect(leaked).toEqual([]);
  });

  it('prueba con clave: la ficha en blanco y la clave en hojas aparte, con su aviso', () => {
    const sheets = printSheets(scenario, 'exam', true, operators);
    expect(sheets.map((s) => s.name)).toEqual(['Ficha en blanco', 'Clave strips', 'Clave diagrama']);
    expect(sheets[1]?.rows[1]?.[0]).toMatchObject({ value: expect.stringContaining('solo para el instructor') });
  });

  it('el diagrama marca en ámbar dos vuelos sobre el mismo fix en el mismo minuto', () => {
    const leg = (fix: string, eto: number) => ({ fix, eto, revisedEto: null, levelFt: 24000 });
    const flights = [
      { id: 'A', callsign: 'LAN1', icaoType: 'A320', legs: [leg('UMKAL', 600)] },
      { id: 'B', callsign: 'SKU2', icaoType: 'A320', legs: [leg('UMKAL', 600)] },
      { id: 'C', callsign: 'JAT3', icaoType: 'A320', legs: [leg('LOSAN', 600)] },
    ] as unknown as Parameters<typeof diagramRows>[0];
    const [, , row] = diagramRows(flights, 600, 0);
    expect(row?.[1]).toMatchObject({ value: 'UMKAL 240', backgroundColor: '#FDECCD' });
    expect(row?.[3]).toMatchObject({ value: 'LOSAN 240' });
    expect(row?.[3]).not.toHaveProperty('backgroundColor');
  });
});
