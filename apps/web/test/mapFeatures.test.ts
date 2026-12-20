import type { Aerodrome, Airspace, Airway, Coordinates, Fix, MinimumAltitudeSector } from '@brunosilva9/atcsims-core';
import { describe, expect, it } from 'vitest';

import {
  adminPath,
  aerodromeCollection,
  airspaceCollection,
  airspaceLimits,
  airwayCollection,
  feet,
  boundsOf,
  fixCollection,
  fixIconId,
  incompleteAirways,
  minimumAltitudeCollection,
  undrawableAreas,
  unplacedAerodromes,
  unplacedFixes,
} from '../src/map/features.js';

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

describe('aerodromeCollection (N-05)', () => {
  it('dibuja solo los aeródromos con posición, en orden lon/lat de GeoJSON', () => {
    const aerodromes: Aerodrome[] = [
      { icao: 'SCEL', name: 'Santiago', lat: -33.39, lon: -70.79, elevationFt: 1555, type: 'large' },
      { icao: 'SAEZ', name: null },
    ];
    const { features } = aerodromeCollection(aerodromes, 'SCEL');
    expect(features).toHaveLength(1);
    expect(features[0]!.geometry.coordinates).toEqual([-70.79, -33.39]);
  });

  it('marca incompleto al que le falta un dato, con la variación pedida solo al del TMA', () => {
    const scel: Aerodrome = { icao: 'SCEL', name: 'Santiago', lat: -33.39, lon: -70.79, elevationFt: 1555 };
    expect(aerodromeCollection([scel], 'SCEL').features[0]!.properties.incomplete).toBe(true);
    expect(aerodromeCollection([scel], null).features[0]!.properties.incomplete).toBe(false);
  });

  it('sin tamaño cargado usa el símbolo pequeño', () => {
    const scel: Aerodrome = { icao: 'SCEL', name: 'Santiago', lat: -33.39, lon: -70.79 };
    expect(aerodromeCollection([scel], null).features[0]!.properties.type).toBe('small');
  });
});

describe('fixCollection (N-05)', () => {
  it('deja fuera los fixes sin posición y los puntos de altitud', () => {
    const fixes = [
      fix('DONTI'),
      fix('ARSEV', { lat: null, lon: null }),
      fix('4000FT', { type: 'ALTITUDE_POINT', lat: null, lon: null }),
    ];
    expect(fixCollection(fixes, new Set()).features.map((f) => f.properties.ident)).toEqual(['DONTI']);
  });

  it('elige el icono por tipo y resalta los del TMA', () => {
    const [vor, wp] = fixCollection([fix('AMB', { type: 'VOR' }), fix('UMKAL', { scope: 'ENR' })], new Set(['AMB']))
      .features;
    expect(vor!.properties.icon).toBe('fix-VOR-tma');
    expect(wp!.properties.icon).toBe('fix-WAYPOINT-enr');
  });

  it('un tipo sin icono propio se dibuja como waypoint', () => {
    expect(fixIconId('OTRO', false)).toBe('fix-WAYPOINT-enr');
  });
});

describe('airwayCollection (N-05)', () => {
  const coordinates = new Map<string, Coordinates>([
    ['A', { lat: -30, lon: -71 }],
    ['B', { lat: -31, lon: -71 }],
    ['C', { lat: null, lon: null }],
    ['D', { lat: -33, lon: -71 }],
    ['E', { lat: -34, lon: -71 }],
  ]);

  it('corta la línea en el fix sin posición en vez de unir a sus vecinos', () => {
    const airway: Airway = { ident: 'UQ805', levels: 'both', fixes: ['A', 'B', 'C', 'D', 'E'] };
    const { features } = airwayCollection([airway], coordinates);
    expect(features.map((f) => f.geometry.coordinates)).toEqual([
      [
        [-71, -30],
        [-71, -31],
      ],
      [
        [-71, -33],
        [-71, -34],
      ],
    ]);
    expect(features.every((f) => f.properties.complete === false)).toBe(true);
  });

  it('un tramo de un solo fix con posición no es una línea', () => {
    const airway: Airway = { ident: 'X', levels: 'lower', fixes: ['A', 'C', 'D'] };
    expect(airwayCollection([airway], coordinates).features).toEqual([]);
  });

  it('dibuja cada tramo de una aerovía partida por separado', () => {
    const airway: Airway = { ident: 'UT200', levels: 'both', fixes: ['A', 'B', 'D', 'E'], segments: [['A', 'B'], ['D', 'E']] };
    const { features } = airwayCollection([airway], coordinates);
    expect(features).toHaveLength(2);
    expect(features[0]!.properties).toEqual({ ident: 'UT200', levels: 'both', network: 'national', complete: true });
  });

  it('lleva la red que dice la sigla, o null si no sigue el Anexo 11', () => {
    const airways: Airway[] = [
      { ident: 'UL302', levels: 'upper', fixes: ['A', 'B'] },
      { ident: 'V103', levels: 'lower', fixes: ['A', 'B'] },
      { ident: 'RUTA1', levels: 'lower', fixes: ['A', 'B'] },
    ];
    const networks = airwayCollection(airways, coordinates).features.map((f) => f.properties.network);
    expect(networks).toEqual(['regional', 'national', null]);
  });

  it('lista las aerovías cortadas con los fixes que les faltan', () => {
    const airways: Airway[] = [
      { ident: 'UQ805', levels: 'both', fixes: ['A', 'C', 'Z'] },
      { ident: 'UT107', levels: 'upper', fixes: ['A', 'B'] },
    ];
    expect(incompleteAirways(airways, coordinates)).toEqual([{ id: 'UQ805', unplacedFixes: ['C', 'Z'] }]);
  });
});

describe('sin ubicar (N-05)', () => {
  it('lista los fixes sin posición con lo que les falta, sin los puntos de altitud', () => {
    const list = unplacedFixes([
      fix('DONTI'),
      fix('D25AMB', { type: 'DME_FIX', lat: null, lon: null }),
      fix('ARSEV', { lat: null, lon: null }),
      fix('4000FT', { type: 'ALTITUDE_POINT', lat: null, lon: null }),
    ]);
    expect(list.map((u) => [u.id, u.gaps.map((g) => g.label)])).toEqual([
      ['ARSEV', ['posición']],
      ['D25AMB', ['radioayuda, radial y distancia']],
    ]);
  });

  it('lista los aeródromos sin posición, sin ZZZZ, que no es un aeródromo', () => {
    const list = unplacedAerodromes(
      [{ icao: 'ZZZZ', name: null }, { icao: 'SCEL', name: 'Santiago' }, { icao: 'SCTB', name: 'Tobalaba', lat: -33.45, lon: -70.55 }],
      'SCEL'
    );
    expect(list.map((u) => u.id)).toEqual(['SCEL']);
    expect(list[0]!.gaps.map((g) => g.field)).toEqual(['lat', 'elevationFt', 'magneticVariationDeg']);
  });
});

describe('utilidades del mapa', () => {
  it('boundsOf ignora los puntos sin posición y devuelve null si no queda ninguno', () => {
    expect(boundsOf([{ lat: -33, lon: -70 }, { lat: null, lon: null }, { lat: -34, lon: -71 }])).toEqual([-71, -34, -70, -33]);
    expect(boundsOf([{ lat: null, lon: null }])).toBeNull();
  });

  it('adminPath abre la pestaña y el registro de /admin', () => {
    expect(adminPath('fixes', 'D25AMB')).toBe('/admin?coleccion=fixes&registro=D25AMB');
  });
});

describe('espacios aéreos y altitudes mínimas (N-23)', () => {
  const square = [
    { lat: -33.5, lon: -70.72 },
    { lat: -33.5, lon: -70.6 },
    { lat: -33.65, lon: -70.6 },
    { lat: -33.65, lon: -70.72 },
  ];
  const r27: Airspace = { id: 'SC-R27', type: 'RESTRICTED', name: 'Escuela de Aviación', polygon: square, lowerFt: 0, upperFt: 9000 };

  it('cierra el anillo de GeoJSON y rotula designador y límites', () => {
    const [feature] = airspaceCollection([r27]).features;
    const ring = feature!.geometry.coordinates[0]!;
    expect(ring).toHaveLength(5);
    expect(ring[0]).toEqual([-70.72, -33.5]);
    expect(ring[4]).toEqual(ring[0]);
    expect(feature!.properties).toEqual({ id: 'SC-R27', type: 'RESTRICTED', label: 'SC-R27\nGND–9000 ft' });
  });

  it('no repite el primer vértice si ya venía cerrado', () => {
    const closed = { ...r27, polygon: [...square, square[0]!] };
    expect(airspaceCollection([closed]).features[0]!.geometry.coordinates[0]).toHaveLength(5);
  });

  it('separa los miles con espacio solo desde las cinco cifras', () => {
    expect(feet(2000)).toBe('2000');
    expect(feet(10000)).toBe('10\u00a0000');
    expect(feet(125000)).toBe('125\u00a0000');
  });

  it('escribe los límites como se publican', () => {
    expect(airspaceLimits({ lowerFt: 0, upperFt: 9000 })).toBe('GND–9000 ft');
    expect(airspaceLimits({ lowerFt: 2500, upperFt: null })).toBe('2500 ft–UNL');
    expect(airspaceLimits({ lowerFt: 0, upperFt: 24500 })).toBe('GND–24\u00a0500 ft');
  });

  it('rotula cada sector con su altitud mínima', () => {
    const chape: MinimumAltitudeSector = { id: 'CHAPE', altitudeFt: 7000, polygon: square, chart: 'MRVAC SCEL, AMDT 86' };
    expect(minimumAltitudeCollection([chape]).features[0]!.properties).toEqual({ id: 'CHAPE', label: '7000 ft' });
  });

  it('no dibuja un polígono inválido y lo lista con su problema', () => {
    const broken = { ...r27, id: 'SC-R99', polygon: square.slice(0, 2) };
    const crossed = { ...r27, id: 'SC-R98', polygon: [square[0]!, square[2]!, square[1]!, square[3]!] };
    expect(airspaceCollection([broken, crossed, r27]).features.map((f) => f.properties.id)).toEqual(['SC-R27']);
    expect(undrawableAreas([broken, crossed, r27])).toEqual([
      { id: 'SC-R98', gaps: [{ field: 'polygon', label: 'polígono: los lados 1 y 3 se cruzan' }] },
      { id: 'SC-R99', gaps: [{ field: 'polygon', label: 'polígono: tiene 2 vértices; hacen falta al menos 3' }] },
    ]);
  });
});
