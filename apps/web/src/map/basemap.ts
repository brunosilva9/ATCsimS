/**
 * Fondo del mapa (N-20): costas, lagos, límites, ciudades, cumbres y relieve, desde archivos
 * estáticos de public/map/ que arma tools/build-map-pack.mjs. Nada se descarga al mover el mapa:
 * los GeoJSON se bajan una vez al abrirlo (los del mundo, al pasar al ámbito Mundo) y la elevación,
 * un solo archivo, la primera vez que se activa el relieve o la elevación.
 *
 * Este módulo no carga MapLibre (solo sus tipos): el protocolo que sirve la elevación está en
 * reliefProtocol.ts.
 */

import type { LngLatBoundsLike } from 'maplibre-gl';

export type MapScope = 'chile' | 'mundo';

/**
 * La región con detalle, igual a `REGION` de tools/map-pack.mjs: Chile con Isla de Pascua, los
 * países vecinos y el norte de la península Antártica. [oeste, sur, este, norte].
 */
export const MAP_REGION = [-112, -63, -50, -10] as const;

/** En el ámbito Chile la vista no sale de la región (con un margen para no pegarse al borde). */
export const REGION_BOUNDS: LngLatBoundsLike = [
  [MAP_REGION[0] - 6, MAP_REGION[1] - 3],
  [MAP_REGION[2] + 6, MAP_REGION[3] + 4],
];

export function inRegion(lon: number, lat: number): boolean {
  const [w, s, e, n] = MAP_REGION;
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

/** Las URL de los archivos de fondo, absolutas: el worker de MapLibre no conoce la página. */
export interface BaseUrls {
  readonly chileLand: string;
  readonly chileLakes: string;
  readonly chileBorders: string;
  readonly cities: string;
  readonly peaks: string;
  readonly worldLand: string;
  readonly worldBorders: string;
}

export function baseUrls(baseUri: string): BaseUrls {
  const url = (name: string) => new URL(`map/${name}`, baseUri).href;
  return {
    chileLand: url('chile-tierra.geojson'),
    chileLakes: url('chile-lagos.geojson'),
    chileBorders: url('chile-limites.geojson'),
    cities: url('ciudades.geojson'),
    peaks: url('cumbres.geojson'),
    worldLand: url('mundo-tierra.geojson'),
    worldBorders: url('mundo-limites.geojson'),
  };
}

// ---------------------------------------------------------------------------------- relieve

/** Las teselas de `relieve://{z}/{x}/{y}` salen del paquete en memoria. */
export const RELIEF_TILES = 'relieve://{z}/{x}/{y}';
/** Zooms del paquete: por debajo no hay relieve y por encima MapLibre amplía el de zoom 6. */
export const RELIEF_MIN_ZOOM = 3;
export const RELIEF_MAX_ZOOM = 6;
/** Cada nivel de gris son 30 m (ELEVATION_STEP_M en tools/map-pack.mjs). */
export const RELIEF_STEP_M = 30;
/** El área que cubre la elevación, para que MapLibre no pida teselas fuera de ella. */
export const RELIEF_BOUNDS: [number, number, number, number] = [-76.5, -56.5, -66, -17.2];

export interface TilePack {
  readonly tiles: ReadonlyMap<string, Uint8Array>;
  /** Una tesela de mar, para las que el paquete no guarda. */
  readonly empty: Uint8Array;
}

/**
 * Lee el paquete de packTiles (tools/map-pack.mjs): 4 bytes con el largo del índice, el índice
 * en JSON ({ "z/x/y": [inicio, largo] }) y los PNG a continuación.
 */
export function readTilePack(buffer: ArrayBuffer): TilePack {
  const indexLength = new DataView(buffer).getUint32(0);
  const index = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, indexLength))) as Record<
    string,
    [number, number]
  >;
  const start = 4 + indexLength;
  const tiles = new Map<string, Uint8Array>();
  for (const [key, [offset, length]] of Object.entries(index)) {
    if (start + offset + length > buffer.byteLength) throw new Error(`El paquete de relieve está cortado en ${key}`);
    tiles.set(key, new Uint8Array(buffer, start + offset, length));
  }
  const empty = tiles.get('empty');
  if (empty === undefined) throw new Error('El paquete de relieve no trae la tesela de mar');
  return { tiles, empty };
}

/** La tesela de `relieve://z/x/y`, o la de mar si el paquete no la guarda. */
export function reliefTile(pack: TilePack, url: string): Uint8Array {
  const key = url.replace(/^relieve:\/\//, '');
  return pack.tiles.get(key) ?? pack.empty;
}
