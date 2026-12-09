/**
 * Geometria minima: distancia entre dos fixes.
 *
 * Solo hace falta para una instruccion, el directo: cortar de un punto a otro acorta la ruta y
 * la planilla no tabula esa distancia porque no es parte del procedimiento publicado.
 *
 * 46 de los 107 fixes traen coordenada y 61 no (ver data/README.md). Por eso la funcion
 * devuelve `null` en vez de un numero: quien la llame tiene que decidir que hacer con el hueco,
 * y en este proyecto la decision es negarse a calcular, no estimar.
 */

const EARTH_RADIUS_NM = 3440.065;

export interface Coordinates {
  readonly lat: number | null;
  readonly lon: number | null;
}

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/**
 * Distancia ortodromica en millas nauticas. `null` si a alguno de los dos puntos le falta la
 * coordenada.
 */
export function distanceNm(from: Coordinates, to: Coordinates): number | null {
  if (from.lat === null || from.lon === null || to.lat === null || to.lon === null) return null;

  const dLat = toRadians(to.lat - from.lat);
  const dLon = toRadians(to.lon - from.lon);
  const lat1 = toRadians(from.lat);
  const lat2 = toRadians(to.lat);

  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;

  return 2 * EARTH_RADIUS_NM * Math.asin(Math.min(1, Math.sqrt(a)));
}

const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/**
 * El punto a `distanceNm` de `from` con rumbo verdadero `trueBearingDeg`, sobre la misma esfera
 * que `distanceNm`: medida de vuelta, la distancia da la misma. `null` si falta la coordenada.
 */
export function destinationPoint(
  from: Coordinates,
  trueBearingDeg: number,
  distanceNm: number
): { readonly lat: number; readonly lon: number } | null {
  if (from.lat === null || from.lon === null) return null;

  const angular = distanceNm / EARTH_RADIUS_NM;
  const bearing = toRadians(trueBearingDeg);
  const lat1 = toRadians(from.lat);
  const lon1 = toRadians(from.lon);

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2)
    );

  // Longitud en -180..180 aunque el calculo cruce el antimeridiano.
  return { lat: toDegrees(lat2), lon: ((toDegrees(lon2) + 540) % 360) - 180 };
}
