/**
 * El estilo de MapLibre del mapa (N-05): fondo de OpenFreeMap y capas de la base de navegación,
 * con los colores de tokens.css. Todo el estilo sale de aquí: cambiar de proveedor de teselas
 * (PLAN_MAPA.md §9) toca solo `BASE_SOURCE` y `GLYPHS`.
 */

import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { FeatureCollection, LineString, Point } from 'geojson';

import type { AerodromeProps, AirwayProps, FixProps } from './features.js';

/** Teselas vectoriales de OpenFreeMap (esquema OpenMapTiles), sin clave ni registro. */
const BASE_SOURCE = 'https://tiles.openfreemap.org/planet';
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const FONT = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];

export interface MapPalette {
  readonly land: string;
  readonly water: string;
  readonly boundary: string;
  readonly airwayUpper: string;
  readonly airwayLower: string;
  readonly text: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly warn: string;
}

/** Los colores salen de los tokens, así el mapa sigue al tema claro u oscuro como el resto. */
export function readPalette(root: HTMLElement = document.documentElement): MapPalette {
  const css = getComputedStyle(root);
  const token = (name: string) => css.getPropertyValue(name).trim();
  return {
    land: token('--map-land'),
    water: token('--map-water'),
    boundary: token('--map-boundary'),
    airwayUpper: token('--map-airway-upper'),
    airwayLower: token('--map-airway-lower'),
    text: token('--text'),
    textMuted: token('--text-muted'),
    accent: token('--accent'),
    warn: token('--warn'),
  };
}

export interface MapData {
  readonly aerodromes: FeatureCollection<Point, AerodromeProps>;
  readonly fixes: FeatureCollection<Point, FixProps>;
  readonly airways: FeatureCollection<LineString, AirwayProps>;
}

export interface LayerVisibility {
  readonly aerodromes: boolean;
  readonly airways: boolean;
  readonly fixes: boolean;
  readonly labels: boolean;
}

export type Selection =
  | { readonly kind: 'aerodrome'; readonly id: string }
  | { readonly kind: 'fix'; readonly id: string }
  | { readonly kind: 'airway'; readonly id: string };

/** Capas que responden al clic, de la más chica a la más grande: gana la que está encima. */
export const INTERACTIVE_LAYERS = ['fixes', 'aerodromes', 'airways-hit'] as const;

const show = (on: boolean) => (on ? 'visible' : 'none') as 'visible' | 'none';

export function mapStyle(
  palette: MapPalette,
  data: MapData,
  visibility: LayerVisibility,
  selection: Selection | null
): StyleSpecification {
  const labels = (on: boolean) => show(on && visibility.labels);
  const selectedId = selection?.id ?? '';

  const layers: LayerSpecification[] = [
    { id: 'land', type: 'background', paint: { 'background-color': palette.land } },
    { id: 'water', type: 'fill', source: 'base', 'source-layer': 'water', paint: { 'fill-color': palette.water } },
    {
      id: 'borders',
      type: 'line',
      source: 'base',
      'source-layer': 'boundary',
      filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
      paint: { 'line-color': palette.boundary, 'line-width': 0.8 },
    },

    // Aerovías: superior e inferior por color; «ambas» alterna los dos con un trazo discontinuo.
    {
      id: 'airways-lower',
      type: 'line',
      source: 'airways',
      filter: ['==', ['get', 'levels'], 'lower'],
      layout: { visibility: show(visibility.airways) },
      paint: { 'line-color': palette.airwayLower, 'line-width': 1.4 },
    },
    {
      id: 'airways-upper',
      type: 'line',
      source: 'airways',
      filter: ['in', ['get', 'levels'], ['literal', ['upper', 'both']]],
      layout: { visibility: show(visibility.airways) },
      paint: { 'line-color': palette.airwayUpper, 'line-width': 1.4 },
    },
    {
      id: 'airways-both',
      type: 'line',
      source: 'airways',
      filter: ['==', ['get', 'levels'], 'both'],
      layout: { visibility: show(visibility.airways) },
      paint: { 'line-color': palette.airwayLower, 'line-width': 1.4, 'line-dasharray': [3, 3] },
    },
    {
      id: 'airways-selected',
      type: 'line',
      source: 'airways',
      filter: ['==', ['get', 'ident'], selection?.kind === 'airway' ? selectedId : ''],
      layout: { visibility: show(visibility.airways), 'line-cap': 'round' },
      paint: { 'line-color': palette.accent, 'line-width': 4, 'line-opacity': 0.55 },
    },
    // Una línea de 1,4 px es difícil de acertar con el mouse: esta, invisible y ancha, recibe el clic.
    {
      id: 'airways-hit',
      type: 'line',
      source: 'airways',
      layout: { visibility: show(visibility.airways) },
      paint: { 'line-color': palette.accent, 'line-width': 12, 'line-opacity': 0 },
    },
    {
      id: 'airways-label',
      type: 'symbol',
      source: 'airways',
      layout: {
        visibility: labels(visibility.airways),
        'symbol-placement': 'line',
        'text-field': ['get', 'ident'],
        'text-font': FONT_BOLD,
        'text-size': 10,
      },
      paint: {
        'text-color': ['match', ['get', 'levels'], 'lower', palette.airwayLower, palette.airwayUpper],
        'text-halo-color': palette.land,
        'text-halo-width': 1.5,
      },
    },

    {
      id: 'fixes-selected',
      type: 'circle',
      source: 'fixes',
      filter: ['==', ['get', 'ident'], selection?.kind === 'fix' ? selectedId : ''],
      layout: { visibility: show(visibility.fixes) },
      paint: { 'circle-radius': 11, 'circle-color': palette.accent, 'circle-opacity': 0.25 },
    },
    {
      id: 'fixes',
      type: 'symbol',
      source: 'fixes',
      layout: {
        visibility: show(visibility.fixes),
        'icon-image': ['get', 'icon'],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    {
      id: 'fixes-label',
      type: 'symbol',
      source: 'fixes',
      // Los de ruta se rotulan al acercar: en la vista de Chile se taparían unos a otros.
      filter: ['any', ['get', 'tma'], ['>=', ['zoom'], 6]],
      layout: {
        visibility: labels(visibility.fixes),
        'text-field': ['get', 'ident'],
        'text-font': FONT,
        'text-size': 10,
        'text-anchor': 'left',
        'text-offset': [0.9, 0],
        'text-optional': true,
      },
      paint: {
        'text-color': ['case', ['get', 'tma'], palette.accent, palette.textMuted],
        'text-halo-color': palette.land,
        'text-halo-width': 1.5,
      },
    },

    // Aeródromos: anillo vacío como en las cartas, más grande cuanto mayor; ámbar si le falta algo.
    {
      id: 'aerodromes-selected',
      type: 'circle',
      source: 'aerodromes',
      filter: ['==', ['get', 'icao'], selection?.kind === 'aerodrome' ? selectedId : ''],
      layout: { visibility: show(visibility.aerodromes) },
      paint: { 'circle-radius': 13, 'circle-color': palette.accent, 'circle-opacity': 0.25 },
    },
    {
      id: 'aerodromes',
      type: 'circle',
      source: 'aerodromes',
      layout: { visibility: show(visibility.aerodromes) },
      paint: {
        'circle-radius': ['match', ['get', 'type'], 'large', 6.5, 'medium', 5, 3.5],
        'circle-color': palette.land,
        'circle-stroke-width': ['match', ['get', 'type'], 'large', 2.5, 'medium', 2, 1.5],
        'circle-stroke-color': ['case', ['get', 'incomplete'], palette.warn, palette.text],
      },
    },
    {
      id: 'aerodromes-label',
      type: 'symbol',
      source: 'aerodromes',
      // Los pequeños se rotulan al acercar; los grandes y medianos, siempre.
      filter: ['any', ['in', ['get', 'type'], ['literal', ['large', 'medium']]], ['>=', ['zoom'], 7]],
      layout: {
        visibility: labels(visibility.aerodromes),
        'text-field': ['get', 'icao'],
        'text-font': FONT_BOLD,
        'text-size': 11,
        'text-anchor': 'top',
        'text-offset': [0, 0.8],
        'text-optional': true,
      },
      paint: { 'text-color': palette.text, 'text-halo-color': palette.land, 'text-halo-width': 1.5 },
    },
  ];

  return {
    version: 8,
    // Globo al alejar y plano al acercar: MapLibre pasa de uno a otro solo, según el zoom.
    projection: { type: 'globe' },
    glyphs: GLYPHS,
    sources: {
      base: { type: 'vector', url: BASE_SOURCE },
      aerodromes: { type: 'geojson', data: data.aerodromes },
      fixes: { type: 'geojson', data: data.fixes },
      airways: { type: 'geojson', data: data.airways },
    },
    layers,
  };
}
