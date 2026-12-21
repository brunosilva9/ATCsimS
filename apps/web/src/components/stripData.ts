/**
 * Los datos de una strip, sin dibujo: qué tramos entran en la ficha de un sector y cómo se escribe
 * un nivel. Los usan la strip en pantalla y su versión en Excel (`export/printWorkbook.ts`), para
 * que las dos muestren exactamente los mismos fixes y los mismos números.
 */

import type { Flight, FlightLeg } from '@brunosilva9/atcsims-core';

/**
 * Las casillas de la strip. `fix` y `time` son el nombre y la hora de un punto, y van con su fix.
 * `level` sin fix es el nivel de entrada; con fix, el nivel sobre ese punto. `gs` es la velocidad
 * sobre el suelo hasta un punto. Las dos últimas son las filas N y V de la ficha de prueba, que el
 * modo clase escribe sobre la strip. El resto es la identificación y la ruta.
 */
export type StripField =
  | 'callsign'
  | 'ssr'
  | 'type'
  | 'tas'
  | 'adep'
  | 'ades'
  | 'fix'
  | 'time'
  | 'level'
  | 'gs'
  | 'route';

/**
 * Una casilla, por su dato y su fix y no por su posición: así, en el modo clase (N-26), una marca
 * sigue en su punto aunque el vuelo se recalcule y cambie la cantidad de casillas.
 */
export interface StripCell {
  readonly field: StripField;
  readonly fix?: string;
}

/** Nivel de vuelo a como se escribe en la strip: 24000 -> "240". */
export function levelLabel(valueFt: number): string {
  return String(Math.round(valueFt / 100)).padStart(3, '0');
}

/**
 * Los tramos de un sector: del fix de entrada al de transferencia, ambos incluidos. Por defecto,
 * el plan entero. Si un fix pedido no está en el plan, se muestra el plan entero antes que una
 * strip vacía.
 */
export function sectorLegs(flight: Flight, fromFix?: string, toFix?: string): readonly FlightLeg[] {
  const all = flight.legs;
  const start = fromFix ? all.findIndex((l) => l.fix === fromFix) : 0;
  const endExclusive = toFix ? all.findIndex((l) => l.fix === toFix) + 1 : all.length;
  return start >= 0 && endExclusive > start ? all.slice(start, endExclusive) : all;
}
