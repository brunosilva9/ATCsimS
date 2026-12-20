/**
 * Polígonos de espacios aéreos y sectores de altitud mínima (N-23).
 *
 * Se guardan como la lista de vértices en orden, sin repetir el primero al final. Un polígono
 * que se cruza consigo mismo suele ser un vértice cargado fuera de orden: el mapa lo dibujaría con
 * otra forma y una alerta de área lo mediría mal, así que no se acepta en vez de corregirlo.
 *
 * Las cuentas son en el plano de latitud y longitud: alcanza para polígonos del tamaño de un TMA
 * o un área restringida, que no cruzan el antimeridiano.
 */

import type { LatLon } from './types.js';

const same = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon;

/** Los vértices sin el último si repite el primero, como se copian a veces del AIP. */
export function openPolygon(polygon: readonly LatLon[]): readonly LatLon[] {
  const first = polygon[0];
  const last = polygon[polygon.length - 1];
  return polygon.length > 1 && first !== undefined && last !== undefined && same(first, last)
    ? polygon.slice(0, -1)
    : polygon;
}

/** Signo del giro de a→b→c: positivo a la izquierda, negativo a la derecha, 0 si son colineales. */
function turn(a: LatLon, b: LatLon, c: LatLon): number {
  return (b.lon - a.lon) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lon - a.lon);
}

/** c está sobre el segmento a–b, sabiendo que los tres son colineales. */
function onSegment(a: LatLon, b: LatLon, c: LatLon): boolean {
  return (
    Math.min(a.lon, b.lon) <= c.lon &&
    c.lon <= Math.max(a.lon, b.lon) &&
    Math.min(a.lat, b.lat) <= c.lat &&
    c.lat <= Math.max(a.lat, b.lat)
  );
}

/** Los segmentos p1–p2 y q1–q2 se tocan o se cruzan. */
function segmentsMeet(p1: LatLon, p2: LatLon, q1: LatLon, q2: LatLon): boolean {
  const d1 = turn(q1, q2, p1);
  const d2 = turn(q1, q2, p2);
  const d3 = turn(p1, p2, q1);
  const d4 = turn(p1, p2, q2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return (
    (d1 === 0 && onSegment(q1, q2, p1)) ||
    (d2 === 0 && onSegment(q1, q2, p2)) ||
    (d3 === 0 && onSegment(p1, p2, q1)) ||
    (d4 === 0 && onSegment(p1, p2, q2))
  );
}

/**
 * Lo que impide usar un polígono, un texto por problema; vacío si está bien. Los lados se
 * numeran desde 1: el lado 1 va del vértice 1 al 2, y el último vuelve al vértice 1.
 */
export function polygonIssues(polygon: readonly LatLon[]): string[] {
  const vertices = openPolygon(polygon);
  if (vertices.length < 3) {
    return [`tiene ${vertices.length} ${vertices.length === 1 ? 'vértice' : 'vértices'}; hacen falta al menos 3`];
  }
  const issues: string[] = [];
  const n = vertices.length;
  const at = (i: number) => vertices[i % n] as LatLon;
  for (let i = 0; i < n; i++) {
    if (same(at(i), at(i + 1))) issues.push(`los vértices ${i + 1} y ${((i + 1) % n) + 1} son el mismo punto`);
  }
  if (issues.length > 0) return issues;
  for (let i = 0; i < n; i++) {
    // Cada lado se compara con los que no comparten un vértice con él.
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsMeet(at(i), at(i + 1), at(j), at(j + 1))) issues.push(`los lados ${i + 1} y ${j + 1} se cruzan`);
    }
  }
  return issues;
}
