/**
 * Qué le falta a cada registro de la base (N-05): la ficha del mapa y la lista de «sin ubicar» la
 * usan, y /admin puede mostrar lo mismo sin repetir la regla.
 *
 * No es la revisión de integridad (`integrity.ts`): un dato ausente no rompe el cálculo de horas
 * de paso, pero deja el registro fuera del mapa o con la ficha incompleta. Un campo opcional que
 * llega en null desde Firestore cuenta como ausente, igual que uno que no está.
 */

import type { Coordinates } from './geo.js';
import type { Aerodrome, Airway, Fix } from './types.js';

export interface MissingData {
  /** El campo del documento, para abrir /admin en él. */
  readonly field: string;
  /** Lo que falta, en el vocabulario del controlador. */
  readonly label: string;
}

const absent = (value: unknown): boolean => value === null || value === undefined || value === '';

/** true si el registro tiene latitud y longitud. */
export function hasPosition(record: { readonly lat?: number | null; readonly lon?: number | null }): boolean {
  return typeof record.lat === 'number' && typeof record.lon === 'number';
}

export interface AerodromeGapOptions {
  /**
   * El aeródromo del TMA (SCEL): el simulador radar muestra los rumbos magnéticos con su
   * variación, así que sin ella el registro está incompleto. En los demás es informativa.
   */
  readonly isTmaAerodrome?: boolean;
}

export function aerodromeGaps(aerodrome: Aerodrome, options: AerodromeGapOptions = {}): readonly MissingData[] {
  const gaps: MissingData[] = [];
  if (absent(aerodrome.name)) gaps.push({ field: 'name', label: 'nombre' });
  if (!hasPosition(aerodrome)) gaps.push({ field: 'lat', label: 'posición' });
  if (absent(aerodrome.elevationFt)) gaps.push({ field: 'elevationFt', label: 'elevación' });
  if (options.isTmaAerodrome === true && absent(aerodrome.magneticVariationDeg)) {
    gaps.push({ field: 'magneticVariationDeg', label: 'variación magnética' });
  }
  return gaps;
}

/**
 * Un punto de altitud no tiene posición por definición: el viraje ocurre al alcanzarla. Un punto
 * DME sin posición dice qué le falta para calcularla, que es lo que se carga en /admin.
 */
export function fixGaps(fix: Fix): readonly MissingData[] {
  const gaps: MissingData[] = [];
  if (absent(fix.type)) gaps.push({ field: 'type', label: 'tipo' });
  if (absent(fix.scope)) gaps.push({ field: 'scope', label: 'alcance' });
  if (fix.type !== 'ALTITUDE_POINT' && !hasPosition(fix)) {
    const dmeMissing =
      fix.type === 'DME_FIX' && (absent(fix.dmeNavaid) || absent(fix.dmeRadialDeg) || absent(fix.dmeDistanceNm));
    gaps.push(
      dmeMissing
        ? { field: 'dmeNavaid', label: 'radioayuda, radial y distancia' }
        : { field: 'lat', label: 'posición' }
    );
  }
  if (fix.type === 'VOR' && absent(fix.stationDeclinationDeg)) {
    gaps.push({ field: 'stationDeclinationDeg', label: 'declinación de la estación' });
  }
  return gaps;
}

/**
 * Las secuencias de fixes que forman la aerovía. Una aerovía partida en tramos (UQ802) trae
 * `segments` y su `fixes` es la concatenación de las filas de origen, que no sigue la geometría:
 * dibujar `fixes` uniría puntos que no están unidos.
 */
export function airwaySequences(airway: Airway): readonly (readonly string[])[] {
  if (airway.segments !== undefined && airway.segments.length > 0) return airway.segments;
  return airway.fixes !== null && airway.fixes.length > 0 ? [airway.fixes] : [];
}

/** Los fixes de la aerovía que no tienen posición, sin repetir y en el orden en que aparecen. */
export function airwayUnplacedFixes(
  airway: Airway,
  coordinates: ReadonlyMap<string, Coordinates>
): readonly string[] {
  const unplaced = new Set<string>();
  for (const sequence of airwaySequences(airway)) {
    for (const ident of sequence) {
      const c = coordinates.get(ident);
      if (c === undefined || !hasPosition(c)) unplaced.add(ident);
    }
  }
  return [...unplaced];
}
