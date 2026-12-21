/**
 * Cambiar la hora de entrada de un vuelo ya calculado (modo clase, N-26).
 *
 * En clase el instructor mueve la hora de entrada de un vuelo para armar otra corrida con los
 * mismos vuelos, sin tocar el ejercicio del banco. No hace falta volver a calcular el plan: la hora
 * de cada punto es la de entrada más la suma de los tramos y las esperas (eto.ts y
 * `recomputeFrom`), y ninguno de esos tiempos depende de la hora. Correr la entrada en un número
 * entero de minutos corre cada hora de paso en lo mismo, también después de redondear
 * (`Math.round(x + d) = Math.round(x) + d`): es el mismo resultado que calcular de nuevo.
 */

import { normalize } from './time.js';
import type { Flight, UtcMinutes } from './types.js';

export function withEntryTime(flight: Flight, entryTime: UtcMinutes): Flight {
  const target = normalize(entryTime);
  // Por el camino corto del reloj: entrar a las 0005 en vez de las 2355 es 10 minutos después.
  let delta = target - normalize(flight.entryTime);
  if (delta > 720) delta -= 1440;
  if (delta < -720) delta += 1440;
  if (delta === 0) return flight;
  const shift = (time: UtcMinutes) => normalize(time + delta);
  return {
    ...flight,
    entryTime: target,
    legs: flight.legs.map((leg) => ({
      ...leg,
      eto: shift(leg.eto),
      revisedEto: leg.revisedEto === null ? null : shift(leg.revisedEto),
      ato: leg.ato === null ? null : shift(leg.ato),
    })),
  };
}
