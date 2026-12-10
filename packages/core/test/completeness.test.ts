import { describe, expect, it } from 'vitest';

import { aerodromeGaps, airwaySequences, airwayUnplacedFixes, fixGaps } from '../src/completeness.js';
import type { Coordinates } from '../src/geo.js';
import type { Aerodrome, Airway, Fix } from '../src/types.js';

function fix(ident: string, extra: Partial<Fix> = {}): Fix {
  return {
    id: null,
    ident,
    name: ident,
    type: 'WAYPOINT',
    lat: -33,
    lon: -70,
    elevationFt: null,
    scope: 'TMA',
    meaFt: null,
    mclFt: null,
    ...extra,
  };
}

const fields = (gaps: readonly { field: string }[]) => gaps.map((g) => g.field);

describe('aerodromeGaps (N-05)', () => {
  it('un aeródromo completo no tiene faltantes', () => {
    const scel: Aerodrome = { icao: 'SCEL', name: 'Santiago', lat: -33.39, lon: -70.79, elevationFt: 1555 };
    expect(aerodromeGaps(scel)).toEqual([]);
  });

  it('lista nombre, posición y elevación ausentes', () => {
    expect(fields(aerodromeGaps({ icao: 'SAEZ', name: null }))).toEqual(['name', 'lat', 'elevationFt']);
  });

  it('una posición a medias cuenta como ausente', () => {
    expect(fields(aerodromeGaps({ icao: 'SCEL', name: 'Santiago', lat: -33.39, elevationFt: 1555 }))).toEqual(['lat']);
  });

  it('un null que llega de Firestore cuenta como ausente', () => {
    const fromFirestore = { icao: 'SCEL', name: 'Santiago', lat: -33.39, lon: -70.79, elevationFt: null };
    expect(fields(aerodromeGaps(fromFirestore as unknown as Aerodrome))).toEqual(['elevationFt']);
  });

  it('pide la variación magnética solo al aeródromo del TMA', () => {
    const scel: Aerodrome = { icao: 'SCEL', name: 'Santiago', lat: -33.39, lon: -70.79, elevationFt: 1555 };
    expect(aerodromeGaps(scel)).toEqual([]);
    expect(fields(aerodromeGaps(scel, { isTmaAerodrome: true }))).toEqual(['magneticVariationDeg']);
  });
});

describe('fixGaps (N-05)', () => {
  it('un waypoint con posición, tipo y alcance está completo', () => {
    expect(fixGaps(fix('DONTI'))).toEqual([]);
  });

  it('un waypoint sin coordenadas pide la posición', () => {
    expect(fields(fixGaps(fix('ARSEV', { lat: null, lon: null })))).toEqual(['lat']);
  });

  it('un punto de altitud no necesita posición', () => {
    expect(fixGaps(fix('4000FT', { type: 'ALTITUDE_POINT', lat: null, lon: null }))).toEqual([]);
  });

  it('un punto DME sin definición pide radioayuda, radial y distancia, no coordenadas', () => {
    const gaps = fixGaps(fix('D25AMB', { type: 'DME_FIX', lat: null, lon: null }));
    expect(gaps).toEqual([{ field: 'dmeNavaid', label: 'radioayuda, radial y distancia' }]);
  });

  it('un punto DME definido pero sin posición pide la posición', () => {
    const d25 = fix('D25AMB', { type: 'DME_FIX', lat: null, lon: null, dmeNavaid: 'AMB', dmeRadialDeg: 25, dmeDistanceNm: 25 });
    expect(fields(fixGaps(d25))).toEqual(['lat']);
  });

  it('un VOR sin declinación de la estación la pide', () => {
    expect(fields(fixGaps(fix('AMB', { type: 'VOR' })))).toEqual(['stationDeclinationDeg']);
    expect(fixGaps(fix('AMB', { type: 'VOR', stationDeclinationDeg: 2 }))).toEqual([]);
  });

  it('un fix sin tipo ni alcance los pide', () => {
    const broken = fix('DEP', { type: null as unknown as Fix['type'], scope: '' });
    expect(fields(fixGaps(broken))).toEqual(['type', 'scope']);
  });
});

describe('airwaySequences y airwayUnplacedFixes (N-05)', () => {
  const coordinates = new Map<string, Coordinates>([
    ['TOY', { lat: -30, lon: -71 }],
    ['TITKI', { lat: -31, lon: -71 }],
    ['NIRNU', { lat: null, lon: null }],
  ]);

  it('usa los tramos cuando la aerovía está partida, no la concatenación de fixes', () => {
    const uq802: Airway = {
      ident: 'UQ802',
      levels: 'both',
      fixes: ['A', 'B', 'C', 'X', 'Y'],
      segments: [
        ['X', 'Y'],
        ['A', 'B', 'C', 'X'],
      ],
    };
    expect(airwaySequences(uq802)).toEqual([
      ['X', 'Y'],
      ['A', 'B', 'C', 'X'],
    ]);
  });

  it('sin tramos usa la lista de fixes, y sin fixes no hay geometría', () => {
    expect(airwaySequences({ ident: 'B560', levels: 'lower', fixes: ['TOY', 'TITKI'] })).toEqual([['TOY', 'TITKI']]);
    expect(airwaySequences({ ident: 'L405', levels: 'lower', fixes: null })).toEqual([]);
  });

  it('lista una vez cada fix sin posición o que no está en la base', () => {
    const b560: Airway = { ident: 'B560', levels: 'lower', fixes: ['TOY', 'TITKI', 'NIRNU', 'MIBAS', 'NIRNU'] };
    expect(airwayUnplacedFixes(b560, coordinates)).toEqual(['NIRNU', 'MIBAS']);
  });
});
