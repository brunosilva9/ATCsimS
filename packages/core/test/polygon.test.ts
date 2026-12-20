import { describe, expect, it } from 'vitest';

import { openPolygon, polygonIssues } from '../src/polygon.js';
import type { LatLon } from '../src/types.js';

const p = (lat: number, lon: number): LatLon => ({ lat, lon });

// SC-R27, Escuela de Aviación: un cuadrilátero al sur de SCEL.
const square = [p(-33.5, -70.72), p(-33.5, -70.6), p(-33.65, -70.6), p(-33.65, -70.72)];

describe('openPolygon (N-23)', () => {
  it('quita el último vértice si repite el primero', () => {
    expect(openPolygon([...square, square[0]!])).toEqual(square);
  });

  it('no toca un polígono abierto', () => {
    expect(openPolygon(square)).toBe(square);
    expect(openPolygon([])).toEqual([]);
  });
});

describe('polygonIssues (N-23)', () => {
  it('acepta un polígono simple, también cerrado como en el AIP', () => {
    expect(polygonIssues(square)).toEqual([]);
    expect(polygonIssues([...square, square[0]!])).toEqual([]);
    expect(polygonIssues(square.slice(0, 3))).toEqual([]);
  });

  it('pide al menos tres vértices', () => {
    expect(polygonIssues([])).toEqual(['tiene 0 vértices; hacen falta al menos 3']);
    expect(polygonIssues([square[0]!])).toEqual(['tiene 1 vértice; hacen falta al menos 3']);
    expect(polygonIssues([square[0]!, square[1]!, square[0]!])).toEqual(['tiene 2 vértices; hacen falta al menos 3']);
  });

  it('rechaza dos vértices seguidos en el mismo punto', () => {
    expect(polygonIssues([square[0]!, square[1]!, square[1]!, square[2]!])).toEqual([
      'los vértices 2 y 3 son el mismo punto',
    ]);
  });

  it('rechaza los lados que se cruzan: un vértice fuera de orden', () => {
    const [a, b, c, d] = square as [LatLon, LatLon, LatLon, LatLon];
    expect(polygonIssues([a, c, b, d])).toEqual(['los lados 1 y 3 se cruzan']);
  });

  it('rechaza un vértice que cae sobre otro lado', () => {
    // El quinto vértice está sobre el lado 1, entre el primero y el segundo.
    const touching = [...square, p(-33.5, -70.66)];
    expect(polygonIssues(touching)).toContain('los lados 1 y 4 se cruzan');
  });
});
