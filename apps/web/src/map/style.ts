/**
 * El estilo de MapLibre del mapa (N-05, N-20): fondo propio (basemap.ts) y capas de la base de
 * navegación, con los colores de tokens.css. Todo el estilo sale de aquí.
 */

import type { AirwayNetwork } from '@brunosilva9/atcsims-core';
import type { ExpressionSpecification, LayerSpecification, SourceSpecification, StyleSpecification } from 'maplibre-gl';
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson';

import {
  RELIEF_BOUNDS,
  RELIEF_MAX_ZOOM,
  RELIEF_MIN_ZOOM,
  RELIEF_STEP_M,
  RELIEF_TILES,
} from './basemap.js';
import type { BaseUrls, MapScope } from './basemap.js';
import type { AerodromeProps, AirspaceProps, AirwayProps, FixProps, MinimumAltitudeProps } from './features.js';

/**
 * Las tipografías de los rótulos vienen de OpenFreeMap: se bajan una vez por juego de caracteres
 * (el latino cubre el español), no al mover el mapa.
 */
const GLYPHS = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const NATURAL_EARTH = '<a href="https://www.naturalearthdata.com">Natural Earth</a>';
const TERRAIN =
  '<a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a>: SRTM y GMTED2010 (USGS), ETOPO1 (NOAA)';

/**
 * Comienzo de cada banda de elevación, en pies: la unidad de las altitudes del controlador. Bajo
 * 2000 ft no se colorea: el valle central y las tierras bajas quedan como el resto de la tierra.
 */
export const ELEVATION_BANDS_FT = [2000, 5000, 10000, 15000, 20000] as const;
const FT_TO_M = 0.3048;
const FONT = ['Noto Sans Regular'];
const FONT_BOLD = ['Noto Sans Bold'];

export interface MapPalette {
  readonly land: string;
  readonly water: string;
  readonly boundary: string;
  readonly airwayUpper: string;
  readonly airwayLower: string;
  readonly airspace: string;
  readonly restricted: string;
  readonly mva: string;
  readonly text: string;
  readonly textMuted: string;
  readonly accent: string;
  readonly warn: string;
  readonly reliefShadow: string;
  readonly reliefHighlight: string;
  /** Un color por banda de ELEVATION_BANDS_FT. */
  readonly elevation: readonly string[];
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
    airspace: token('--map-airspace'),
    restricted: token('--map-restricted'),
    mva: token('--map-mva'),
    text: token('--text'),
    textMuted: token('--text-muted'),
    accent: token('--accent'),
    warn: token('--warn'),
    reliefShadow: token('--map-relief-shadow'),
    reliefHighlight: token('--map-relief-highlight'),
    elevation: ELEVATION_BANDS_FT.map((_, i) => token(`--map-elev-${i + 1}`)),
  };
}

export interface MapData {
  readonly aerodromes: FeatureCollection<Point, AerodromeProps>;
  readonly fixes: FeatureCollection<Point, FixProps>;
  readonly airways: FeatureCollection<LineString, AirwayProps>;
  readonly airspaces: FeatureCollection<Polygon, AirspaceProps>;
  readonly minimumAltitudes: FeatureCollection<Polygon, MinimumAltitudeProps>;
}

/** Red de aerovías que se dibuja: todas, o solo la regional (internacional) o la nacional. */
export type AirwayNetworkFilter = 'all' | AirwayNetwork;

export interface LayerVisibility {
  readonly aerodromes: boolean;
  readonly airwaysUpper: boolean;
  readonly airwaysLower: boolean;
  readonly airwayNetwork: AirwayNetworkFilter;
  /** Áreas restringidas, peligrosas y prohibidas, y FIR, TMA y CTR (N-23). */
  readonly airspaces: boolean;
  /** Sectores de altitud mínima de vigilancia, MRVAC (N-23). */
  readonly minimumAltitudes: boolean;
  readonly fixes: boolean;
  readonly labels: boolean;
  readonly cities: boolean;
  readonly peaks: boolean;
  readonly relief: boolean;
  readonly elevation: boolean;
}

/** Las capas que se prenden y apagan con una casilla. */
export type LayerToggle = {
  [K in keyof LayerVisibility]: LayerVisibility[K] extends boolean ? K : never;
}[keyof LayerVisibility];

/**
 * Zoom desde el que se dibujan las aerovías solo inferiores cuando están a la vista las dos
 * clases: en la vista de Chile se superponen con las superiores, que siguen el mismo corredor.
 * Con «Inferiores» sola se dibujan a cualquier zoom: es lo que se pidió ver.
 */
export const LOWER_AIRWAYS_MIN_ZOOM = 6;

/** Si las aerovías solo inferiores esperan a que se acerque el mapa. */
export const lowerAirwaysWaitForZoom = (visibility: LayerVisibility) =>
  visibility.airwaysUpper && visibility.airwaysLower;

const zoomedIn: ExpressionSpecification = ['>=', ['zoom'], LOWER_AIRWAYS_MIN_ZOOM];

/**
 * Qué aerovías se dibujan, por nivel y por red (N-05). Una `both` es superior e inferior a la vez:
 * se ve con cualquiera de las dos casillas. El filtro de red oculta la otra red en vez de exigir
 * la elegida, así una aerovía de sigla sin clasificar sigue a la vista con cualquier filtro.
 */
export function airwayFilter(visibility: LayerVisibility): ExpressionSpecification {
  const levels: string[] = [];
  if (visibility.airwaysUpper) levels.push('upper');
  if (visibility.airwaysLower) levels.push('lower');
  if (levels.length > 0) levels.push('both');
  const conditions: ExpressionSpecification[] = [['in', ['get', 'levels'], ['literal', levels]]];
  if (lowerAirwaysWaitForZoom(visibility)) conditions.push(['any', ['!=', ['get', 'levels'], 'lower'], zoomedIn]);
  if (visibility.airwayNetwork !== 'all') {
    const other: AirwayNetwork = visibility.airwayNetwork === 'regional' ? 'national' : 'regional';
    conditions.push(['!=', ['get', 'network'], other]);
  }
  return conditions.length === 1 ? (conditions[0] as ExpressionSpecification) : ['all', ...conditions];
}

/** El fondo: de dónde salen sus archivos y si se dibuja solo la región o el mundo entero. */
export interface MapBase {
  readonly urls: BaseUrls;
  readonly scope: MapScope;
}

export type Selection =
  | { readonly kind: 'aerodrome'; readonly id: string }
  | { readonly kind: 'fix'; readonly id: string }
  | { readonly kind: 'airway'; readonly id: string }
  | { readonly kind: 'airspace'; readonly id: string }
  | { readonly kind: 'minimumAltitude'; readonly id: string };

/**
 * Capas que responden al clic, de la más chica a la más grande: gana la que está encima. Un área
 * se elige al hacer clic dentro de ella, donde no haya otra cosa.
 */
export const INTERACTIVE_LAYERS = ['fixes', 'aerodromes', 'airways-hit', 'airspaces-fill', 'mva-fill'] as const;

/** Zoom desde el que se rotulan los espacios aéreos y los sectores de altitud mínima. */
export const AREA_LABEL_MIN_ZOOM = 7;

/** Las áreas restringidas, peligrosas y prohibidas, que se dibujan en magenta. */
const RESTRICTED_TYPES = ['RESTRICTED', 'DANGER', 'PROHIBITED'];

const show = (on: boolean) => (on ? 'visible' : 'none') as 'visible' | 'none';

/**
 * Color por elevación: una banda desde cada valor de ELEVATION_BANDS_FT. `color-relief` solo admite
 * una rampa interpolada, y MapLibre redondea sus paradas al escalón de la elevación (30 m): cada
 * límite lleva dos paradas, en los múltiplos de 30 m a cada lado (2000 ft = 609,6 m queda entre 600
 * y 630), así el cambio de color cae entre dos niveles de la elevación.
 */
export function elevationRamp(colors: readonly string[], stepM: number = RELIEF_STEP_M): ExpressionSpecification {
  const stops: (number | string)[] = [];
  ELEVATION_BANDS_FT.forEach((ft, i) => {
    const below = Math.floor((ft * FT_TO_M) / stepM) * stepM;
    stops.push(below, i === 0 ? 'rgba(0,0,0,0)' : (colors[i - 1] ?? 'transparent'), below + stepM, colors[i] ?? 'transparent');
  });
  return ['interpolate', ['linear'], ['elevation'], ...stops] as ExpressionSpecification;
}

/** Capas de fondo: mar, tierra, relieve, lagos, límites, ciudades y cumbres. */
function baseLayers(palette: MapPalette, visibility: LayerVisibility, scope: MapScope): LayerSpecification[] {
  const world = scope === 'mundo';
  const relief = visibility.relief || visibility.elevation;
  const layers: LayerSpecification[] = [
    { id: 'sea', type: 'background', paint: { 'background-color': palette.water } },
  ];
  if (world) layers.push({ id: 'world-land', type: 'fill', source: 'world-land', paint: { 'fill-color': palette.land } });
  layers.push({ id: 'land', type: 'fill', source: 'chile-land', paint: { 'fill-color': palette.land } });
  if (relief) {
    layers.push(
      {
        id: 'elevation',
        type: 'color-relief',
        source: 'relief',
        layout: { visibility: show(visibility.elevation) },
        paint: { 'color-relief-color': elevationRamp(palette.elevation), 'color-relief-opacity': 0.9 },
      },
      {
        id: 'relief',
        type: 'hillshade',
        source: 'relief',
        layout: { visibility: show(visibility.relief) },
        paint: {
          'hillshade-shadow-color': palette.reliefShadow,
          'hillshade-highlight-color': palette.reliefHighlight,
          'hillshade-accent-color': palette.reliefShadow,
          'hillshade-exaggeration': 0.45,
        },
      }
    );
  }
  layers.push({ id: 'lakes', type: 'fill', source: 'chile-lakes', paint: { 'fill-color': palette.water } });
  if (world) {
    layers.push({
      id: 'world-borders',
      type: 'line',
      source: 'world-borders',
      paint: { 'line-color': palette.boundary, 'line-width': 0.8 },
    });
  }
  layers.push(
    { id: 'borders', type: 'line', source: 'chile-borders', paint: { 'line-color': palette.boundary, 'line-width': 0.8 } },
    {
      id: 'cities',
      type: 'circle',
      source: 'cities',
      // Las capitales siempre; el resto de las ciudades, al acercar.
      filter: ['any', ['<=', ['get', 'rank'], 2], ['>=', ['zoom'], 6]],
      layout: { visibility: show(visibility.cities) },
      paint: {
        'circle-radius': ['match', ['get', 'rank'], 1, 3.5, 2, 2.5, 2],
        'circle-color': palette.textMuted,
        'circle-stroke-color': palette.land,
        'circle-stroke-width': 1,
      },
    },
    {
      id: 'cities-label',
      type: 'symbol',
      source: 'cities',
      filter: ['any', ['<=', ['get', 'rank'], 2], ['>=', ['zoom'], 6]],
      layout: {
        visibility: show(visibility.cities),
        'text-field': ['get', 'name'],
        'text-font': FONT,
        'text-size': ['match', ['get', 'rank'], 1, 13, 2, 12, 11],
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 0.6,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': palette.textMuted, 'text-halo-color': palette.land, 'text-halo-width': 1.5 },
    },
    {
      id: 'peaks',
      type: 'circle',
      source: 'peaks',
      minzoom: 5,
      layout: { visibility: show(visibility.peaks) },
      paint: {
        'circle-radius': 2.5,
        'circle-color': palette.land,
        'circle-stroke-color': palette.textMuted,
        'circle-stroke-width': 1.5,
      },
    },
    {
      id: 'peaks-label',
      type: 'symbol',
      source: 'peaks',
      minzoom: 5,
      layout: {
        visibility: show(visibility.peaks),
        'text-field': ['concat', ['get', 'name'], '\n', ['to-string', ['get', 'elevationFt']], ' ft'],
        'text-font': FONT,
        'text-size': 10,
        'text-anchor': 'top',
        'text-offset': [0, 0.6],
        'text-optional': true,
      },
      paint: { 'text-color': palette.textMuted, 'text-halo-color': palette.land, 'text-halo-width': 1.5 },
    }
  );
  return layers;
}

function baseSources(urls: BaseUrls, visibility: LayerVisibility, scope: MapScope): Record<string, SourceSpecification> {
  const geojson = (data: string): SourceSpecification => ({ type: 'geojson', data, attribution: NATURAL_EARTH });
  const sources: Record<string, SourceSpecification> = {
    'chile-land': geojson(urls.chileLand),
    'chile-lakes': geojson(urls.chileLakes),
    'chile-borders': geojson(urls.chileBorders),
    cities: geojson(urls.cities),
    peaks: geojson(urls.peaks),
  };
  if (scope === 'mundo') {
    sources['world-land'] = geojson(urls.worldLand);
    sources['world-borders'] = geojson(urls.worldBorders);
  }
  // La elevación entra al estilo solo con su capa encendida: así no se baja hasta que se usa.
  if (visibility.relief || visibility.elevation) {
    sources.relief = {
      type: 'raster-dem',
      tiles: [RELIEF_TILES],
      tileSize: 256,
      minzoom: RELIEF_MIN_ZOOM,
      maxzoom: RELIEF_MAX_ZOOM,
      bounds: RELIEF_BOUNDS,
      // Un canal de gris: cada nivel son 30 m (tools/map-pack.mjs).
      encoding: 'custom',
      redFactor: RELIEF_STEP_M,
      greenFactor: 0,
      blueFactor: 0,
      baseShift: 0,
      attribution: TERRAIN,
    };
  }
  return sources;
}

export function mapStyle(
  palette: MapPalette,
  data: MapData,
  visibility: LayerVisibility,
  selection: Selection | null,
  base: MapBase
): StyleSpecification {
  const labels = (on: boolean) => show(on && visibility.labels);
  const selectedId = selection?.id ?? '';
  const airways = visibility.airwaysUpper || visibility.airwaysLower;
  const shown = airwayFilter(visibility);

  const layers: LayerSpecification[] = [
    ...baseLayers(palette, visibility, base.scope),

    // Sectores de altitud mínima (N-23), debajo de todo lo aeronáutico: son referencia de fondo.
    {
      id: 'mva-fill',
      type: 'fill',
      source: 'minimumAltitudes',
      layout: { visibility: show(visibility.minimumAltitudes) },
      paint: { 'fill-color': palette.mva, 'fill-opacity': 0.04 },
    },
    {
      id: 'mva-line',
      type: 'line',
      source: 'minimumAltitudes',
      layout: { visibility: show(visibility.minimumAltitudes) },
      paint: { 'line-color': palette.mva, 'line-width': 1, 'line-opacity': 0.8 },
    },
    {
      id: 'mva-selected',
      type: 'line',
      source: 'minimumAltitudes',
      filter: ['==', ['get', 'id'], selection?.kind === 'minimumAltitude' ? selectedId : ''],
      layout: { visibility: show(visibility.minimumAltitudes) },
      paint: { 'line-color': palette.accent, 'line-width': 3, 'line-opacity': 0.7 },
    },
    // Espacios aéreos (N-23): magenta las áreas de ENR 5.1, con trazo cortado la peligrosa.
    {
      id: 'airspaces-fill',
      type: 'fill',
      source: 'airspaces',
      layout: { visibility: show(visibility.airspaces) },
      paint: {
        'fill-color': ['case', ['in', ['get', 'type'], ['literal', RESTRICTED_TYPES]], palette.restricted, palette.airspace],
        'fill-opacity': 0.08,
      },
    },
    {
      id: 'airspaces-line',
      type: 'line',
      source: 'airspaces',
      filter: ['!=', ['get', 'type'], 'DANGER'],
      layout: { visibility: show(visibility.airspaces) },
      paint: {
        'line-color': ['case', ['in', ['get', 'type'], ['literal', RESTRICTED_TYPES]], palette.restricted, palette.airspace],
        'line-width': ['match', ['get', 'type'], 'PROHIBITED', 2.2, 1.4],
      },
    },
    {
      id: 'airspaces-danger',
      type: 'line',
      source: 'airspaces',
      filter: ['==', ['get', 'type'], 'DANGER'],
      layout: { visibility: show(visibility.airspaces) },
      paint: { 'line-color': palette.restricted, 'line-width': 1.4, 'line-dasharray': [4, 2] },
    },
    {
      id: 'airspaces-selected',
      type: 'line',
      source: 'airspaces',
      filter: ['==', ['get', 'id'], selection?.kind === 'airspace' ? selectedId : ''],
      layout: { visibility: show(visibility.airspaces) },
      paint: { 'line-color': palette.accent, 'line-width': 3.5, 'line-opacity': 0.7 },
    },

    // Aerovías: superior e inferior por color; «ambas» alterna los dos con un trazo discontinuo.
    {
      id: 'airways-lower',
      type: 'line',
      source: 'airways',
      filter: ['all', shown, ['==', ['get', 'levels'], 'lower']],
      layout: { visibility: show(airways) },
      paint: { 'line-color': palette.airwayLower, 'line-width': 1.4 },
    },
    {
      id: 'airways-upper',
      type: 'line',
      source: 'airways',
      filter: ['all', shown, ['in', ['get', 'levels'], ['literal', ['upper', 'both']]]],
      layout: { visibility: show(airways) },
      paint: { 'line-color': palette.airwayUpper, 'line-width': 1.4 },
    },
    // El trazo inferior de una `both` aparece con las solo inferiores: lejos, se ve como superior.
    {
      id: 'airways-both',
      type: 'line',
      source: 'airways',
      filter: lowerAirwaysWaitForZoom(visibility)
        ? ['all', shown, ['==', ['get', 'levels'], 'both'], zoomedIn]
        : ['all', shown, ['==', ['get', 'levels'], 'both']],
      layout: { visibility: show(airways) },
      paint: { 'line-color': palette.airwayLower, 'line-width': 1.4, 'line-dasharray': [3, 3] },
    },
    {
      id: 'airways-selected',
      type: 'line',
      source: 'airways',
      filter: ['all', shown, ['==', ['get', 'ident'], selection?.kind === 'airway' ? selectedId : '']],
      layout: { visibility: show(airways), 'line-cap': 'round' },
      paint: { 'line-color': palette.accent, 'line-width': 4, 'line-opacity': 0.55 },
    },
    // Una línea de 1,4 px es difícil de acertar con el mouse: esta, invisible y ancha, recibe el clic.
    {
      id: 'airways-hit',
      type: 'line',
      source: 'airways',
      filter: shown,
      layout: { visibility: show(airways) },
      paint: { 'line-color': palette.accent, 'line-width': 12, 'line-opacity': 0 },
    },
    {
      id: 'airways-label',
      type: 'symbol',
      source: 'airways',
      filter: shown,
      layout: {
        visibility: labels(airways),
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
      id: 'mva-label',
      type: 'symbol',
      // En la vista de Chile los rótulos taparían las áreas, que ahí son pequeñas.
      minzoom: AREA_LABEL_MIN_ZOOM,
      source: 'minimumAltitudes',
      layout: {
        visibility: labels(visibility.minimumAltitudes),
        'text-field': ['get', 'label'],
        'text-font': FONT,
        'text-size': 10,
        'text-optional': true,
      },
      paint: { 'text-color': palette.mva, 'text-halo-color': palette.land, 'text-halo-width': 1.5 },
    },
    {
      id: 'airspaces-label',
      type: 'symbol',
      // En la vista de Chile los rótulos taparían las áreas, que ahí son pequeñas.
      minzoom: AREA_LABEL_MIN_ZOOM,
      source: 'airspaces',
      layout: {
        visibility: labels(visibility.airspaces),
        'text-field': ['get', 'label'],
        'text-font': FONT_BOLD,
        'text-size': 10,
        'text-optional': true,
      },
      paint: {
        'text-color': ['case', ['in', ['get', 'type'], ['literal', RESTRICTED_TYPES]], palette.restricted, palette.airspace],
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
    // Mundo: globo al alejar y plano al acercar, MapLibre pasa de uno a otro según el zoom. Chile:
    // siempre plano, como una carta.
    projection: { type: base.scope === 'mundo' ? 'globe' : 'mercator' },
    glyphs: GLYPHS,
    sources: {
      ...baseSources(base.urls, visibility, base.scope),
      aerodromes: { type: 'geojson', data: data.aerodromes },
      fixes: { type: 'geojson', data: data.fixes },
      airways: { type: 'geojson', data: data.airways },
      airspaces: { type: 'geojson', data: data.airspaces },
      minimumAltitudes: { type: 'geojson', data: data.minimumAltitudes },
    },
    layers,
  };
}
