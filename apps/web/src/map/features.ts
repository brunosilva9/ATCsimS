/**
 * De las colecciones de la base a GeoJSON para el mapa (N-05). Sin MapLibre ni React: lo prueban
 * test/mapFeatures.test.ts, y la etapa 3 (ejercicio en vivo) parte de las mismas funciones.
 *
 * Nada se dibuja en una posición supuesta: un registro sin coordenadas queda fuera del mapa y en
 * la lista de «sin ubicar», y una aerovía se corta donde falta un fix en vez de unir los vecinos.
 */

import {
  aerodromeGaps,
  airwayDesignator,
  airwaySequences,
  airwayUnplacedFixes,
  fixGaps,
  hasPosition,
} from '@brunosilva9/atcsims-core';
import type {
  Aerodrome,
  Airspace,
  AirspaceType,
  Airway,
  AirwayNetwork,
  Coordinates,
  Fix,
  LatLon,
  MinimumAltitudeSector,
  MissingData,
} from '@brunosilva9/atcsims-core';
import { openPolygon, polygonIssues } from '@brunosilva9/atcsims-core';
import type { Feature, FeatureCollection, LineString, Point, Polygon, Position } from 'geojson';

/** El código de plan de vuelo para un aeródromo sin OACI: no es un aeródromo y no se ubica. */
export const NO_ICAO_CODE = 'ZZZZ';

export interface AerodromeProps {
  readonly icao: string;
  readonly name: string;
  readonly type: string;
  readonly incomplete: boolean;
}

export interface FixProps {
  readonly ident: string;
  readonly type: string;
  /** Icono del fix: tipo y si es del TMA, que se resalta. */
  readonly icon: string;
  readonly tma: boolean;
}

export interface AirwayProps {
  readonly ident: string;
  readonly levels: Airway['levels'];
  /** La red que dice la sigla; null si la sigla no sigue el Anexo 11 (el filtro no la oculta). */
  readonly network: AirwayNetwork | null;
  readonly complete: boolean;
}

const lonLat = (c: { readonly lat: number; readonly lon: number }): Position => [c.lon, c.lat];

/** Los tipos de fix que tienen icono propio; los demás se dibujan como waypoint. */
export const FIX_ICON_TYPES = ['WAYPOINT', 'VOR', 'NDB', 'DME_FIX'] as const;

export function fixIconId(type: string, tma: boolean): string {
  const shape = (FIX_ICON_TYPES as readonly string[]).includes(type) ? type : 'WAYPOINT';
  return `fix-${shape}-${tma ? 'tma' : 'enr'}`;
}

export function aerodromeCollection(
  aerodromes: readonly Aerodrome[],
  tmaAerodrome: string | null
): FeatureCollection<Point, AerodromeProps> {
  const features: Feature<Point, AerodromeProps>[] = [];
  for (const a of aerodromes) {
    if (typeof a.lat !== 'number' || typeof a.lon !== 'number') continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: lonLat({ lat: a.lat, lon: a.lon }) },
      properties: {
        icao: a.icao,
        name: a.name ?? '',
        // Sin tamaño cargado se dibuja como pequeño: es el símbolo que menos afirma.
        type: a.type ?? 'small',
        incomplete: aerodromeGaps(a, { isTmaAerodrome: a.icao === tmaAerodrome }).length > 0,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function fixCollection(fixes: readonly Fix[], tmaFixes: ReadonlySet<string>): FeatureCollection<Point, FixProps> {
  const features: Feature<Point, FixProps>[] = [];
  for (const f of fixes) {
    if (f.lat === null || f.lon === null || f.type === 'ALTITUDE_POINT') continue;
    const tma = tmaFixes.has(f.ident);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: lonLat({ lat: f.lat, lon: f.lon }) },
      properties: { ident: f.ident, type: f.type ?? '', icon: fixIconId(f.type ?? '', tma), tma },
    });
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Una línea por cada tramo seguido de fixes con posición. Un fix sin coordenadas corta la línea:
 * unir sus vecinos dibujaría una aerovía que no existe.
 */
export function airwayCollection(
  airways: readonly Airway[],
  coordinates: ReadonlyMap<string, Coordinates>
): FeatureCollection<LineString, AirwayProps> {
  const features: Feature<LineString, AirwayProps>[] = [];
  for (const airway of airways) {
    const complete = airwayUnplacedFixes(airway, coordinates).length === 0;
    const network = airwayDesignator(airway.ident)?.network ?? null;
    const properties: AirwayProps = { ident: airway.ident, levels: airway.levels, network, complete };
    for (const sequence of airwaySequences(airway)) {
      let run: Position[] = [];
      const flush = () => {
        if (run.length >= 2) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: run }, properties });
        run = [];
      };
      for (const ident of sequence) {
        const c = coordinates.get(ident);
        if (c !== undefined && c.lat !== null && c.lon !== null) run.push(lonLat({ lat: c.lat, lon: c.lon }));
        else flush();
      }
      flush();
    }
  }
  return { type: 'FeatureCollection', features };
}

export interface AirspaceProps {
  readonly id: string;
  readonly type: AirspaceType;
  /** Designador y límites, como se rotula en el mapa: «SC-R27 GND–9000 ft». */
  readonly label: string;
}

export interface MinimumAltitudeProps {
  readonly id: string;
  /** La altitud mínima, como se rotula: «7000 ft». */
  readonly label: string;
}

/**
 * 10000 → «10 000» y 9000 → «9000»: en español los miles se separan con un espacio, que no se
 * confunde con un decimal, y solo desde las cinco cifras. Sin `toLocaleString`, que según el
 * navegador separa también las de cuatro.
 */
export function feet(ft: number): string {
  const digits = String(Math.round(Math.abs(ft)));
  const grouped = digits.length > 4 ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0') : digits;
  return ft < 0 ? `−${grouped}` : grouped;
}

/** «GND–9000 ft», «2500 ft–UNL»: los límites de un espacio aéreo como se publican. */
export function airspaceLimits(airspace: Pick<Airspace, 'lowerFt' | 'upperFt'>): string {
  const lower = airspace.lowerFt === 0 ? 'GND' : `${feet(airspace.lowerFt)} ft`;
  const upper = airspace.upperFt === null ? 'UNL' : `${feet(airspace.upperFt)} ft`;
  return `${lower}–${upper}`;
}

/**
 * El anillo cerrado de GeoJSON, o null si el polígono no se puede dibujar: uno que no pasa
 * `polygonIssues` no se guarda desde /admin, pero pudo llegar a Firestore por otra vía.
 */
function ring(polygon: readonly LatLon[] | undefined): Position[] | null {
  if (!Array.isArray(polygon) || polygonIssues(polygon).length > 0) return null;
  const vertices = openPolygon(polygon).map(lonLat);
  return [...vertices, vertices[0] as Position];
}

export function airspaceCollection(airspaces: readonly Airspace[]): FeatureCollection<Polygon, AirspaceProps> {
  const features: Feature<Polygon, AirspaceProps>[] = [];
  for (const a of airspaces) {
    const coordinates = ring(a.polygon);
    if (coordinates === null) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [coordinates] },
      properties: { id: a.id, type: a.type, label: `${a.id}\n${airspaceLimits(a)}` },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function minimumAltitudeCollection(
  sectors: readonly MinimumAltitudeSector[]
): FeatureCollection<Polygon, MinimumAltitudeProps> {
  const features: Feature<Polygon, MinimumAltitudeProps>[] = [];
  for (const s of sectors) {
    const coordinates = ring(s.polygon);
    if (coordinates === null) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [coordinates] },
      properties: { id: s.id, label: `${feet(s.altitudeFt)} ft` },
    });
  }
  return { type: 'FeatureCollection', features };
}

export interface Unplaced {
  readonly id: string;
  readonly gaps: readonly MissingData[];
}

/**
 * Espacios aéreos y sectores que el mapa no puede dibujar por su polígono: no se guardan así desde
 * /admin, pero pudieron llegar a Firestore por otra vía, y no se ocultan sin decirlo.
 */
export function undrawableAreas(areas: readonly { readonly id: string; readonly polygon?: readonly LatLon[] }[]): readonly Unplaced[] {
  return areas
    .map((a) => ({
      id: a.id,
      gaps: (Array.isArray(a.polygon) ? polygonIssues(a.polygon) : ['no tiene vértices']).map((label) => ({
        field: 'polygon',
        label: `polígono: ${label}`,
      })),
    }))
    .filter((a) => a.gaps.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Fixes que no están en el mapa por falta de posición. Un punto de altitud no la necesita. */
export function unplacedFixes(fixes: readonly Fix[]): readonly Unplaced[] {
  return fixes
    .filter((f) => f.type !== 'ALTITUDE_POINT' && !hasPosition(f))
    .map((f) => ({ id: f.ident, gaps: fixGaps(f) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function unplacedAerodromes(aerodromes: readonly Aerodrome[], tmaAerodrome: string | null): readonly Unplaced[] {
  return aerodromes
    .filter((a) => a.icao !== NO_ICAO_CODE && !hasPosition(a))
    .map((a) => ({ id: a.icao, gaps: aerodromeGaps(a, { isTmaAerodrome: a.icao === tmaAerodrome }) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export interface IncompleteAirway {
  readonly id: string;
  readonly unplacedFixes: readonly string[];
}

/** Aerovías que el mapa dibuja cortadas o no dibuja, con los fixes que les faltan. */
export function incompleteAirways(
  airways: readonly Airway[],
  coordinates: ReadonlyMap<string, Coordinates>
): readonly IncompleteAirway[] {
  return airways
    .map((a) => ({ id: a.ident, unplacedFixes: airwayUnplacedFixes(a, coordinates) }))
    .filter((a) => a.unplacedFixes.length > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** La ruta de /admin que abre el registro, para quien tiene el rol. */
export function adminPath(collection: string, id: string): string {
  return `/admin?coleccion=${encodeURIComponent(collection)}&registro=${encodeURIComponent(id)}`;
}

/** [oeste, sur, este, norte] de los puntos, o null si no hay ninguno. */
export function boundsOf(points: readonly { readonly lat: number | null; readonly lon: number | null }[]) {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const p of points) {
    if (p.lat === null || p.lon === null) continue;
    west = Math.min(west, p.lon);
    east = Math.max(east, p.lon);
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
  }
  return west === Infinity ? null : ([west, south, east, north] as const);
}
