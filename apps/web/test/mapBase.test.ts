import { describe, expect, it } from 'vitest';

import { MAP_REGION, baseUrls, inRegion, readTilePack, reliefTile } from '../src/map/basemap.js';
import { ELEVATION_BANDS_FT, LOWER_AIRWAYS_MIN_ZOOM, airwayFilter, elevationRamp, mapStyle } from '../src/map/style.js';
import type { LayerVisibility, MapPalette } from '../src/map/style.js';

/** Un paquete como el de packTiles (tools/map-pack.mjs): largo del índice, índice y cuerpos. */
function pack(entries: Record<string, number[]>): ArrayBuffer {
  const index: Record<string, [number, number]> = {};
  const bodies: number[] = [];
  for (const [key, bytes] of Object.entries(entries)) {
    index[key] = [bodies.length, bytes.length];
    bodies.push(...bytes);
  }
  const json = new TextEncoder().encode(JSON.stringify(index));
  const buffer = new ArrayBuffer(4 + json.length + bodies.length);
  new DataView(buffer).setUint32(0, json.length);
  new Uint8Array(buffer).set(json, 4);
  new Uint8Array(buffer).set(bodies, 4 + json.length);
  return buffer;
}

describe('paquete de relieve', () => {
  it('sirve cada tesela por su z/x/y y la de mar para las que no guarda', () => {
    const tiles = readTilePack(pack({ '3/2/4': [1, 2, 3], empty: [9] }));
    expect([...reliefTile(tiles, 'relieve://3/2/4')]).toEqual([1, 2, 3]);
    expect([...reliefTile(tiles, 'relieve://6/18/40')]).toEqual([9]);
  });

  it('rechaza un paquete sin tesela de mar o cortado', () => {
    expect(() => readTilePack(pack({ '3/2/4': [1] }))).toThrow(/tesela de mar/);
    const cut = pack({ '3/2/4': [1, 2, 3], empty: [9] }).slice(0, -2);
    expect(() => readTilePack(cut)).toThrow(/cortado/);
  });
});

describe('región y archivos de fondo', () => {
  it('incluye Isla de Pascua y deja fuera Madrid', () => {
    expect(inRegion(-109.4, -27.1)).toBe(true);
    expect(inRegion(-70.78, -33.39)).toBe(true);
    expect(inRegion(-3.7, 40.4)).toBe(false);
    expect(MAP_REGION).toEqual([-112, -63, -50, -10]);
  });

  it('resuelve las URL contra la página, también publicada en una subcarpeta', () => {
    const urls = baseUrls('https://brunosilva9.github.io/ATCsimS/');
    expect(urls.chileLand).toBe('https://brunosilva9.github.io/ATCsimS/map/chile-tierra.geojson');
    expect(urls.worldBorders).toBe('https://brunosilva9.github.io/ATCsimS/map/mundo-limites.geojson');
  });
});

describe('color por elevación', () => {
  it('pone cada límite en pies entre dos múltiplos de 30 m y deja sin color lo bajo', () => {
    const colors = ['c1', 'c2', 'c3', 'c4', 'c5'];
    const ramp = elevationRamp(colors) as unknown[];
    expect(ramp.slice(0, 3)).toEqual(['interpolate', ['linear'], ['elevation']]);
    const stops = ramp.slice(3);
    // 2000 ft = 609,6 m: transparente hasta 600 m, primera banda desde 630 m.
    expect(stops.slice(0, 4)).toEqual([600, 'rgba(0,0,0,0)', 630, 'c1']);
    // 5000 ft = 1524 m.
    expect(stops.slice(4, 8)).toEqual([1500, 'c1', 1530, 'c2']);
    const elevations = stops.filter((_, i) => i % 2 === 0) as number[];
    expect(elevations.every((m) => m % 30 === 0)).toBe(true);
    expect(new Set(elevations).size).toBe(elevations.length);
    expect(elevations).toEqual([...elevations].sort((a, b) => a - b));
    expect(stops.at(-1)).toBe('c5');
    expect(ELEVATION_BANDS_FT).toHaveLength(colors.length);
  });
});

const palette: MapPalette = {
  land: '#eee',
  water: '#ccd',
  boundary: '#999',
  airwayUpper: '#36a',
  airwayLower: '#649',
  airspace: '#277',
  restricted: '#b36',
  mva: '#762',
  text: '#111',
  textMuted: '#666',
  accent: '#08c',
  warn: '#c80',
  reliefShadow: '#567',
  reliefHighlight: '#fff',
  elevation: ['#1', '#2', '#3', '#4', '#5'],
};
const empty = { type: 'FeatureCollection' as const, features: [] };
const data = { aerodromes: empty, fixes: empty, airways: empty, airspaces: empty, minimumAltitudes: empty };
const visibility: LayerVisibility = {
  aerodromes: true,
  airwaysUpper: true,
  airwaysLower: true,
  airwayNetwork: 'all',
  airspaces: true,
  minimumAltitudes: false,
  fixes: true,
  labels: true,
  cities: true,
  peaks: false,
  relief: false,
  elevation: false,
};
const urls = baseUrls('https://example.test/');

describe('estilo del mapa', () => {
  it('en Chile dibuja plano y sin los archivos del mundo', () => {
    const style = mapStyle(palette, data, visibility, null, { urls, scope: 'chile' });
    expect(style.projection).toEqual({ type: 'mercator' });
    expect(Object.keys(style.sources)).not.toContain('world-land');
    expect(style.sources['chile-land']).toMatchObject({ type: 'geojson', data: urls.chileLand });
  });

  it('en Mundo usa el globo y suma la tierra y los límites del resto del mundo', () => {
    const style = mapStyle(palette, data, visibility, null, { urls, scope: 'mundo' });
    expect(style.projection).toEqual({ type: 'globe' });
    expect(style.sources['world-land']).toMatchObject({ data: urls.worldLand });
    expect(style.layers.map((l) => l.id)).toContain('world-borders');
  });

  it('suma la elevación solo con el relieve o la elevación encendidos', () => {
    const off = mapStyle(palette, data, visibility, null, { urls, scope: 'chile' });
    expect(off.sources.relief).toBeUndefined();
    const on = mapStyle(palette, data, { ...visibility, elevation: true }, null, { urls, scope: 'chile' });
    expect(on.sources.relief).toMatchObject({ type: 'raster-dem', encoding: 'custom', redFactor: 30 });
    const ids = on.layers.map((l) => l.id);
    // Por debajo de los lagos y de las aerovías.
    expect(ids.indexOf('elevation')).toBeLessThan(ids.indexOf('lakes'));
    expect(ids.indexOf('relief')).toBeLessThan(ids.indexOf('airways-lower'));
    expect(on.layers.find((l) => l.id === 'relief')?.layout).toMatchObject({ visibility: 'none' });
  });
});

describe('filtro de aerovías (N-05)', () => {
  // Evalúa una expresión de filtro sobre las propiedades de una aerovía y un zoom, con las
  // operaciones que usan los filtros de aerovías.
  function evaluate(expr: unknown, props: Record<string, unknown>, zoom: number): unknown {
    if (!Array.isArray(expr)) return expr;
    const [op, ...args] = expr as [string, ...unknown[]];
    const arg = (i: number) => evaluate(args[i], props, zoom);
    switch (op) {
      case 'get':
        return props[args[0] as string] ?? null;
      case 'literal':
        return args[0];
      case 'zoom':
        return zoom;
      case 'all':
        return args.every((_, i) => arg(i) === true);
      case 'any':
        return args.some((_, i) => arg(i) === true);
      case 'in':
        return (arg(1) as unknown[]).includes(arg(0));
      case '==':
        return arg(0) === arg(1);
      case '!=':
        return arg(0) !== arg(1);
      case '>=':
        return (arg(0) as number) >= (arg(1) as number);
      default:
        throw new Error(`operación no prevista: ${op}`);
    }
  }
  const sample = [
    { ident: 'UL302', levels: 'upper', network: 'regional' },
    { ident: 'UT200', levels: 'both', network: 'national' },
    { ident: 'A307', levels: 'lower', network: 'regional' },
    { ident: 'V103', levels: 'lower', network: 'national' },
    { ident: 'RUTA1', levels: 'lower', network: null },
  ];
  const shown = (v: Partial<LayerVisibility>, zoom = LOWER_AIRWAYS_MIN_ZOOM) =>
    sample.filter((p) => evaluate(airwayFilter({ ...visibility, ...v }), p, zoom) === true).map((p) => p.ident);

  it('muestra todas con las dos casillas y sin filtro de red', () => {
    expect(shown({})).toEqual(['UL302', 'UT200', 'A307', 'V103', 'RUTA1']);
  });

  it('la que es superior e inferior se ve con cualquiera de las dos casillas', () => {
    expect(shown({ airwaysLower: false })).toEqual(['UL302', 'UT200']);
    expect(shown({ airwaysUpper: false })).toEqual(['UT200', 'A307', 'V103', 'RUTA1']);
    expect(shown({ airwaysUpper: false, airwaysLower: false })).toEqual([]);
  });

  it('con las dos casillas, las solo inferiores esperan a que se acerque el mapa', () => {
    const far = LOWER_AIRWAYS_MIN_ZOOM - 1;
    expect(shown({}, far)).toEqual(['UL302', 'UT200']);
    expect(shown({ airwaysUpper: false }, far)).toEqual(['UT200', 'A307', 'V103', 'RUTA1']);
    // El trazo inferior de una `both` aparece con ellas.
    const both = (v: Partial<LayerVisibility>, zoom: number) => {
      const style = mapStyle(palette, data, { ...visibility, ...v }, null, { urls, scope: 'chile' });
      const layer = style.layers.find((l) => l.id === 'airways-both') as { filter: unknown };
      return evaluate(layer.filter, sample[1]!, zoom);
    };
    expect(both({}, far)).toBe(false);
    expect(both({}, LOWER_AIRWAYS_MIN_ZOOM)).toBe(true);
    expect(both({ airwaysUpper: false }, far)).toBe(true);
  });

  it('filtra por red sin ocultar la de sigla sin clasificar', () => {
    expect(shown({ airwayNetwork: 'regional' })).toEqual(['UL302', 'A307', 'RUTA1']);
    expect(shown({ airwayNetwork: 'national' })).toEqual(['UT200', 'V103', 'RUTA1']);
    expect(shown({ airwayNetwork: 'regional', airwaysLower: false })).toEqual(['UL302']);
  });

  it('aplica el filtro a las líneas, al clic y a los nombres, y apaga las capas sin casillas', () => {
    const style = mapStyle(palette, data, { ...visibility, airwayNetwork: 'national' }, null, { urls, scope: 'chile' });
    const filter = airwayFilter({ ...visibility, airwayNetwork: 'national' });
    expect(style.layers.find((l) => l.id === 'airways-hit')).toMatchObject({ filter });
    expect(style.layers.find((l) => l.id === 'airways-label')).toMatchObject({ filter });
    expect((style.layers.find((l) => l.id === 'airways-lower') as { filter: unknown[] }).filter[1]).toEqual(filter);
    const off = mapStyle(palette, data, { ...visibility, airwaysUpper: false, airwaysLower: false }, null, {
      urls,
      scope: 'chile',
    });
    expect(off.layers.filter((l) => l.id.startsWith('airways')).map((l) => l.layout?.visibility)).toEqual(
      Array(6).fill('none')
    );
  });
});

describe('espacios aéreos y altitudes mínimas (N-23)', () => {
  const ids = (v: Partial<LayerVisibility>) =>
    mapStyle(palette, data, { ...visibility, ...v }, null, { urls, scope: 'chile' }).layers;

  it('dibuja los dos bajo las aerovías y sus nombres sobre ellas', () => {
    const layers = ids({}).map((l) => l.id);
    expect(layers.indexOf('mva-fill')).toBeLessThan(layers.indexOf('airspaces-fill'));
    expect(layers.indexOf('airspaces-line')).toBeLessThan(layers.indexOf('airways-lower'));
    expect(layers.indexOf('airspaces-label')).toBeGreaterThan(layers.indexOf('airways-label'));
  });

  it('cada capa sigue su casilla, y los nombres también la de Nombres', () => {
    const layers = ids({ airspaces: false, minimumAltitudes: true });
    const visibilityOf = (id: string) => layers.find((l) => l.id === id)?.layout?.visibility;
    expect(visibilityOf('airspaces-fill')).toBe('none');
    expect(visibilityOf('mva-fill')).toBe('visible');
    expect(visibilityOf('mva-label')).toBe('visible');
    const unlabeled = ids({ minimumAltitudes: true, labels: false });
    expect(unlabeled.find((l) => l.id === 'mva-label')?.layout?.visibility).toBe('none');
  });

  it('el trazo cortado es solo de las áreas peligrosas', () => {
    const layers = ids({});
    expect(layers.find((l) => l.id === 'airspaces-danger')).toMatchObject({ filter: ['==', ['get', 'type'], 'DANGER'] });
    expect(layers.find((l) => l.id === 'airspaces-line')).toMatchObject({ filter: ['!=', ['get', 'type'], 'DANGER'] });
  });
});
