/**
 * Lo que /admin no deja guardar en un polígono (N-23): pocos vértices, vértices repetidos, lados
 * que se cruzan o filas a medias; y el último vértice que repite el primero, que se quita.
 */

import { describe, expect, it } from 'vitest';

import { fieldProblems, polygonProblems, prepareRecord, schemaFor } from '../src/routes/AdminSchema.js';

const airspaces = schemaFor('airspaces')!;
const minimumAltitudes = schemaFor('minimumAltitudes')!;

const square = [
  { lat: -33.5, lon: -70.72 },
  { lat: -33.5, lon: -70.6 },
  { lat: -33.65, lon: -70.6 },
  { lat: -33.65, lon: -70.72 },
];

const r27 = {
  id: 'SC-R27',
  type: 'RESTRICTED',
  name: 'Escuela de Aviación',
  lowerFt: 0,
  upperFt: 9000,
  polygon: square,
  source: null,
};

const problems = (schema: typeof airspaces, draft: Record<string, unknown>) => {
  const clean = prepareRecord(schema, draft);
  return [...fieldProblems(schema.fields, clean), ...polygonProblems(schema.fields, clean)];
};

describe('polígonos en /admin (N-23)', () => {
  it('guarda un área completa, sin la fuente vacía y sin repetir el primer vértice', () => {
    expect(problems(airspaces, r27)).toEqual([]);
    const clean = prepareRecord(airspaces, { ...r27, polygon: [...square, square[0]] });
    expect(clean['polygon']).toEqual(square);
    expect(clean).not.toHaveProperty('source');
  });

  it('UNL es el límite superior vacío, y se guarda como null', () => {
    expect(problems(airspaces, { ...r27, upperFt: null })).toEqual([]);
    expect(prepareRecord(airspaces, { ...r27, upperFt: null })).toHaveProperty('upperFt', null);
  });

  it('no guarda un polígono con menos de tres vértices ni con lados que se cruzan', () => {
    expect(problems(airspaces, { ...r27, polygon: square.slice(0, 2) })).toEqual([
      'Vértices: tiene 2 vértices; hacen falta al menos 3',
    ]);
    const crossed = [square[0], square[2], square[1], square[3]];
    expect(problems(minimumAltitudes, { id: 'CHAPE', altitudeFt: 7000, chart: 'MRVAC SCEL', polygon: crossed })).toEqual([
      'Vértices: los lados 1 y 3 se cruzan',
    ]);
  });

  it('una fila a medias se informa por su campo', () => {
    const partial = [...square, { lat: -33.6, lon: null }];
    expect(problems(airspaces, { ...r27, polygon: partial })).toEqual(['Vértices, fila 5, Longitud: falta el dato']);
  });

  it('pide tipo, nombre, límite inferior y la carta del sector', () => {
    expect(problems(airspaces, { ...r27, type: 'R', name: null, lowerFt: null })).toEqual([
      'Tipo: «R» no es una opción válida (FIR, TMA, CTR, RESTRICTED, DANGER, PROHIBITED)',
      'Nombre: falta el dato',
      'Límite inferior (ft, 0 = GND): falta el dato',
    ]);
    expect(problems(minimumAltitudes, { id: 'CHAPE', altitudeFt: 7000, chart: null, polygon: square })).toEqual([
      'Carta (enmienda y fecha): falta el dato',
    ]);
  });
});
