import { describe, expect, it } from 'vitest';

import { DME_POSITION_TOLERANCE_NM, dmeFixPosition, dmeIssues } from '../src/dme.js';
import { destinationPoint, distanceNm } from '../src/geo.js';
import { checkIntegrity } from '../src/integrity.js';
import type { Fix } from '../src/types.js';

function fix(ident: string, extra: Partial<Fix> = {}): Fix {
  return {
    id: null,
    ident,
    name: ident,
    type: 'WAYPOINT',
    lat: null,
    lon: null,
    elevationFt: null,
    scope: 'TMA',
    meaFt: null,
    mclFt: null,
    ...extra,
  };
}

// AMB con las coordenadas de Firestore y una declinacion de ejemplo, no la publicada.
const AMB = fix('AMB', { type: 'VOR', lat: -33.419722, lon: -70.784444, stationDeclinationDeg: 2 });

describe('destinationPoint (N-13)', () => {
  it('recorre la distancia pedida sobre la misma esfera que distanceNm', () => {
    for (const bearing of [0, 45, 90, 175, 270, 359]) {
      const point = destinationPoint(AMB, bearing, 25)!;
      expect(distanceNm(AMB, point)).toBeCloseTo(25, 6);
    }
  });

  it('hacia el norte solo cambia la latitud', () => {
    const point = destinationPoint({ lat: -33, lon: -70 }, 0, 60)!;
    expect(point.lat).toBeCloseTo(-32, 2);
    expect(point.lon).toBeCloseTo(-70, 9);
  });

  it('sin coordenada no hay punto', () => {
    expect(destinationPoint({ lat: null, lon: -70 }, 0, 10)).toBeNull();
  });
});

describe('dmeFixPosition (N-13)', () => {
  it('pasa el radial a verdadero con la declinacion de la estacion', () => {
    const placed = dmeFixPosition(AMB, 178, 25);
    expect(placed.kind).toBe('PLACED');
    if (placed.kind !== 'PLACED') return;
    expect(distanceNm(AMB, placed)).toBeCloseTo(25, 3);
    // Radial 178 + 2 de declinacion = rumbo verdadero 180: misma longitud que la estacion.
    expect(placed.lon).toBeCloseTo(AMB.lon!, 4);
    expect(placed.lat).toBeLessThan(AMB.lat!);
  });

  it('no supone la declinacion ni la coordenada que faltan', () => {
    const { stationDeclinationDeg: _, ...withoutDeclination } = AMB;
    expect(dmeFixPosition(withoutDeclination, 178, 25)).toEqual({
      kind: 'MISSING',
      reason: 'AMB no tiene la declinación de la estación',
    });
    expect(dmeFixPosition({ ...AMB, lat: null }, 178, 25)).toEqual({ kind: 'MISSING', reason: 'AMB no tiene coordenadas' });
    expect(dmeFixPosition(undefined, 178, 25).kind).toBe('MISSING');
  });
});

describe('dmeIssues (N-13)', () => {
  const byIdent = new Map([[AMB.ident, AMB]]);

  it('una definicion a medias o una radioayuda desconocida impiden calcular', () => {
    expect(dmeIssues(fix('D25AMB', { dmeNavaid: 'AMB', dmeDistanceNm: 25 }), byIdent)).toEqual([
      { level: 'fail', message: 'fix D25AMB: el punto DME necesita radioayuda, radial y distancia' },
    ]);
    expect(dmeIssues(fix('EL220', { dmeNavaid: 'EL', dmeRadialDeg: 175, dmeDistanceNm: 22 }), byIdent)).toEqual([
      { level: 'fail', message: 'fix EL220: radioayuda desconocida "EL"' },
    ]);
  });

  it('avisa si la posicion guardada se aleja de la calculada mas que la tolerancia', () => {
    const placed = dmeFixPosition(AMB, 178, 25);
    if (placed.kind !== 'PLACED') throw new Error('sin posicion');
    const near = fix('D25AMB', { dmeNavaid: 'AMB', dmeRadialDeg: 178, dmeDistanceNm: 25, lat: placed.lat, lon: placed.lon });
    expect(dmeIssues(near, byIdent)).toEqual([]);

    const far = { ...near, lat: placed.lat - (DME_POSITION_TOLERANCE_NM + 0.5) / 60 };
    expect(dmeIssues(far, byIdent)).toEqual([
      { level: 'warn', message: 'fix D25AMB: la posición guardada está a 1.0 NM de la que dan AMB, radial 178 y 25 NM' },
    ]);
  });

  it('sin posicion guardada, o sin datos DME, no hay nada que comparar', () => {
    expect(dmeIssues(fix('D25AMB', { dmeNavaid: 'AMB', dmeRadialDeg: 178, dmeDistanceNm: 25 }), byIdent)).toEqual([]);
    expect(dmeIssues(fix('ALFA'), byIdent)).toEqual([]);
  });

  it('checkIntegrity incluye el chequeo', () => {
    const issues = checkIntegrity({
      fixes: [AMB, fix('D25AMB', { dmeNavaid: 'XXX', dmeRadialDeg: 178, dmeDistanceNm: 25 })],
      procedures: [],
      airways: [],
      holdings: [],
      performance: [],
      separation: [],
    });
    expect(issues).toContainEqual({ level: 'fail', message: 'fix D25AMB: radioayuda desconocida "XXX"' });
  });
});
