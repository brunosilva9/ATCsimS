/**
 * Puntos DME (N-13): un fix que la publicacion define por radioayuda, radial y distancia, sin
 * coordenada propia (D25AMB es el radial que corresponda a 25 NM de AMB).
 *
 * La posicion se calcula; no se estima. Si a la radioayuda le falta la coordenada o la
 * declinacion de la estacion, no hay posicion y se dice que falta: usar la variacion de hoy en
 * lugar de la declinacion movería el punto sin avisar.
 */

import { destinationPoint, distanceNm } from './geo.js';
import type { IntegrityIssue } from './integrity.js';
import type { Fix } from './types.js';

/**
 * Cuanto puede diferir la posicion guardada de un punto DME de la que dan sus tres datos. El
 * radial se publica en grados enteros: medio grado a 45 NM son 0,4 NM.
 */
export const DME_POSITION_TOLERANCE_NM = 0.5;

export interface DmeDefinition {
  readonly navaid: string;
  readonly radialDeg: number;
  readonly distanceNm: number;
}

export type DmePlacement =
  | { readonly kind: 'PLACED'; readonly lat: number; readonly lon: number }
  | { readonly kind: 'MISSING'; readonly reason: string };

/** Los tres datos del punto, o null si el fix no es un punto DME o le falta alguno. */
export function dmeDefinitionOf(fix: Fix): DmeDefinition | null {
  const { dmeNavaid, dmeRadialDeg, dmeDistanceNm } = fix;
  if (dmeNavaid === undefined || dmeRadialDeg === undefined || dmeDistanceNm === undefined) return null;
  return { navaid: dmeNavaid, radialDeg: dmeRadialDeg, distanceNm: dmeDistanceNm };
}

/** true si el fix trae alguno de los tres datos pero no todos. */
export function hasPartialDme(fix: Fix): boolean {
  const present = [fix.dmeNavaid, fix.dmeRadialDeg, fix.dmeDistanceNm].filter((v) => v !== undefined).length;
  return present > 0 && present < 3;
}

/**
 * La posicion del punto: el radial magnetico pasa a verdadero con la declinacion de la estacion
 * y se recorre la distancia sobre la esfera de `distanceNm`. La distancia DME es oblicua; a las
 * distancias y niveles del TMA la diferencia con la horizontal es menor que el redondeo
 * publicado, asi que se toma como horizontal.
 */
export function dmeFixPosition(navaid: Fix | undefined, radialDeg: number, distanceNm: number): DmePlacement {
  if (navaid === undefined) return { kind: 'MISSING', reason: 'la radioayuda no está en la base' };
  if (navaid.lat === null || navaid.lon === null) {
    return { kind: 'MISSING', reason: `${navaid.ident} no tiene coordenadas` };
  }
  if (navaid.stationDeclinationDeg === undefined) {
    return { kind: 'MISSING', reason: `${navaid.ident} no tiene la declinación de la estación` };
  }
  const point = destinationPoint(navaid, radialDeg + navaid.stationDeclinationDeg, distanceNm);
  if (point === null) return { kind: 'MISSING', reason: `${navaid.ident} no tiene coordenadas` };
  // Seis decimales: 0,1 m, mas de lo que el dato publicado sostiene.
  return { kind: 'PLACED', lat: round6(point.lat), lon: round6(point.lon) };
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

/**
 * Lo que no calza en los puntos DME de la base: una definicion a medias o una radioayuda que no
 * existe impiden calcular (`fail`); una posicion guardada lejos de la calculada es un aviso,
 * porque puede venir de otra fuente con otro redondeo.
 */
export function dmeIssues(
  fix: Fix,
  byIdent: ReadonlyMap<string, Fix>
): readonly IntegrityIssue[] {
  if (hasPartialDme(fix)) {
    return [{ level: 'fail', message: `fix ${fix.ident}: el punto DME necesita radioayuda, radial y distancia` }];
  }
  const definition = dmeDefinitionOf(fix);
  if (definition === null) return [];
  const navaid = byIdent.get(definition.navaid);
  if (navaid === undefined) {
    return [{ level: 'fail', message: `fix ${fix.ident}: radioayuda desconocida "${definition.navaid}"` }];
  }
  const placement = dmeFixPosition(navaid, definition.radialDeg, definition.distanceNm);
  if (placement.kind !== 'PLACED' || fix.lat === null || fix.lon === null) return [];
  const gap = distanceNm(fix, placement) ?? 0;
  if (gap <= DME_POSITION_TOLERANCE_NM) return [];
  return [
    {
      level: 'warn',
      message: `fix ${fix.ident}: la posición guardada está a ${gap.toFixed(1)} NM de la que dan ${definition.navaid}, radial ${definition.radialDeg} y ${definition.distanceNm} NM`,
    },
  ];
}
