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
 * El fix puente: donde el vuelo pasa del sector en que viene al siguiente. Es el penúltimo fix
 * del plan, como UGOLA en la corrida `2RUN` (VULBI → UGOLA en un sector, UGOLA → TEGEB en el
 * otro), según lo que pidió el ATC el 21 de diciembre de 2026 (N-26).
 *
 * Los ejercicios traen como fix de transferencia el último del plan, que es el valor por defecto
 * del generador y del editor: así, la strip del sector siguiente quedaba con un solo punto. Ese
 * valor se lee como «sin elegir» y el puente pasa al penúltimo. Un fix de transferencia anterior,
 * elegido con una instrucción, se respeta. Sin fix de transferencia no hay puente.
 */
export function bridgeFix(flight: Flight): string | null {
  const legs = flight.legs;
  if (flight.transferFix === null) return null;
  const last = legs.length - 1;
  if (last >= 1 && legs[last]?.fix === flight.transferFix) return legs[last - 1]?.fix ?? null;
  return flight.transferFix;
}

/**
 * Qué tramo del plan va en la strip de cada sector. La del sector en que viene llega hasta el
 * puente. La del siguiente muestra el fix anterior al puente, para que se vea de dónde viene, el
 * puente y lo que sigue. Sin puente, las dos llevan el plan entero.
 */
export function sectorRange(flight: Flight, sector: number): { fromFix?: string; toFix?: string } {
  const bridge = bridgeFix(flight);
  if (bridge === null) return {};
  if (sector === 0) return { toFix: bridge };
  const index = flight.legs.findIndex((leg) => leg.fix === bridge);
  const from = flight.legs[Math.max(0, index - 1)]?.fix;
  return from === undefined ? {} : { fromFix: from };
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
