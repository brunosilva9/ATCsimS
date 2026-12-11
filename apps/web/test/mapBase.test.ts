import { describe, expect, it } from 'vitest';

import { MAP_REGION, baseUrls, inRegion, readTilePack, reliefTile } from '../src/map/basemap.js';
import { ELEVATION_BANDS_FT, elevationRamp, mapStyle } from '../src/map/style.js';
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
  text: '#111',
  textMuted: '#666',
  accent: '#08c',
  warn: '#c80',
  reliefShadow: '#567',
  reliefHighlight: '#fff',
  elevation: ['#1', '#2', '#3', '#4', '#5'],
};
const empty = { type: 'FeatureCollection' as const, features: [] };
const data = { aerodromes: empty, fixes: empty, airways: empty };
const visibility: LayerVisibility = {
  aerodromes: true,
  airways: true,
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
