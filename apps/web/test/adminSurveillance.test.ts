/**
 * Los datos de vigilancia que se cargan desde /admin para el simulador radar (N-13): posicion de
 * antenas, aerodromos y umbrales, variacion magnetica, puntos DME y el `rpn` que pasa a `rpm`.
 */

import { describe, expect, it } from 'vitest';

import { distanceNm, type Fix } from '@brunosilva9/atcsims-core';

import {
  dmeProblems,
  fieldProblems,
  prepareRecord,
  renameLegacyFields,
  schemaFor,
} from '../src/routes/AdminSchema.js';

const fixesSchema = schemaFor('fixes')!;
const radars = schemaFor('radars')!;
const aerodromes = schemaFor('aerodromes')!;
const runways = schemaFor('runways')!;

const fix = (ident: string, extra: Partial<Fix> = {}): Fix => ({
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
});

// Coordenadas de Firestore; la declinacion es de ejemplo, no la publicada.
const AMB = fix('AMB', { type: 'VOR', lat: -33.419722, lon: -70.784444, stationDeclinationDeg: 2 });

const keys = (collection: string) => schemaFor(collection)!.fields.map((f) => f.key);

describe('campos de vigilancia en /admin (N-13)', () => {
  it('usa los nombres que ya lee el simulador radar', () => {
    expect(keys('radars')).toEqual(expect.arrayContaining(['rpm', 'lat', 'lon', 'elevationFt']));
    expect(keys('radars')).not.toContain('rpn');
    expect(keys('aerodromes')).toEqual(expect.arrayContaining(['lat', 'lon', 'elevationFt', 'magneticVariationDeg']));
    expect(keys('runways')).toEqual(expect.arrayContaining(['thresholdLat', 'thresholdLon', 'thresholdElevationFt']));
    expect(keys('fixes')).toEqual(
      expect.arrayContaining(['dmeNavaid', 'dmeRadialDeg', 'dmeDistanceNm', 'stationDeclinationDeg'])
    );
  });

  it('un dato sin cargar se omite del documento en vez de guardarse en null', () => {
    const saved = prepareRecord(radars, {
      equipment: 'PSR Santiago - Cerro Colorado',
      type: 'PSR',
      rangeNm: 80,
      rpm: 15,
      unit: 'Santiago APP/ACC',
      lat: null,
      lon: null,
      elevationFt: null,
    });
    expect(saved).not.toHaveProperty('lat');
    expect(saved).not.toHaveProperty('elevationFt');
  });

  it('no deja guardar una coordenada fuera de rango', () => {
    expect(fieldProblems(aerodromes.fields, { icao: 'SCEL', name: null, lat: -333.39, lon: -70.79 })).toEqual([
      'Latitud: -333.39 está fuera del rango -90 a 90',
    ]);
    expect(fieldProblems(runways.fields, { ident: '17L', thresholdLon: 189 })).toEqual([
      'Umbral: longitud: 189 está fuera del rango -180 a 180',
    ]);
    expect(fieldProblems(fixesSchema.fields, { ident: 'D25AMB', type: 'DME_FIX', scope: 'TMA', dmeRadialDeg: 400 })).toEqual([
      'Punto DME: radial (° magnéticos): 400 está fuera del rango 0 a 360',
    ]);
    expect(fieldProblems(aerodromes.fields, { icao: 'SCEL', name: null, lat: -33.39, lon: -70.79 })).toEqual([]);
  });
});

describe('rpn pasa a rpm (N-13)', () => {
  it('se renombra al leer, asi el primer guardado deja el documento migrado', () => {
    expect(renameLegacyFields('radars', { equipment: 'X', rpn: 12 })).toEqual({ equipment: 'X', rpm: 12 });
  });

  it('si el documento ya tiene rpm, manda ese', () => {
    expect(renameLegacyFields('radars', { rpm: 15, rpn: 12 })).toEqual({ rpm: 15 });
  });

  it('las otras colecciones no cambian', () => {
    const fixRecord = { ident: 'AMB', rpn: 1 };
    expect(renameLegacyFields('fixes', fixRecord)).toBe(fixRecord);
  });
});

describe('puntos DME en /admin (N-13)', () => {
  const draft = {
    ident: 'D25AMB',
    name: 'D25AMB',
    type: 'DME_FIX',
    lat: null,
    lon: null,
    scope: 'TMA',
    dmeNavaid: 'AMB',
    dmeRadialDeg: 178,
    dmeDistanceNm: 25,
    stationDeclinationDeg: null,
  };

  it('sin coordenadas, las calcula al guardar desde la radioayuda', () => {
    const saved = prepareRecord(fixesSchema, draft, [AMB]);
    expect(typeof saved['lat']).toBe('number');
    expect(distanceNm(AMB, saved as unknown as Fix)).toBeCloseTo(25, 3);
    expect(saved).not.toHaveProperty('stationDeclinationDeg');
    expect(dmeProblems(saved, [AMB])).toEqual([]);
  });

  it('una coordenada ya cargada no se pisa', () => {
    const saved = prepareRecord(fixesSchema, { ...draft, lat: -33.8, lon: -70.8 }, [AMB]);
    expect(saved['lat']).toBe(-33.8);
    expect(saved['lon']).toBe(-70.8);
  });

  it('si a la radioayuda le falta la declinacion, no la supone y no deja guardar', () => {
    const { stationDeclinationDeg: _, ...ambWithout } = AMB;
    const saved = prepareRecord(fixesSchema, draft, [ambWithout]);
    expect(saved['lat']).toBeNull();
    expect(dmeProblems(saved, [ambWithout])).toEqual([
      'Posición: no se puede calcular desde AMB porque AMB no tiene la declinación de la estación. Cárgala en el fix AMB',
    ]);
  });

  it('pide los tres datos o ninguno', () => {
    const saved = prepareRecord(fixesSchema, { ...draft, dmeRadialDeg: null }, [AMB]);
    expect(dmeProblems(saved, [AMB])).toEqual([
      'Punto DME: faltan datos (van radioayuda, radial y distancia, o ninguno)',
    ]);
  });

  it('un fix comun no cambia', () => {
    const plain = { ident: 'ALFA', name: 'ALFA', type: 'WAYPOINT', lat: null, lon: null, scope: 'TMA' };
    expect(prepareRecord(fixesSchema, plain, [AMB])).toEqual(plain);
    expect(dmeProblems(plain, [AMB])).toEqual([]);
  });
});
