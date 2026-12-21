/**
 * Dónde está un vuelo a una hora dada: el reloj del modo clase (N-26).
 *
 * El instructor fija una hora («son las 11:32») y pregunta dónde debería estar cada vuelo. La
 * respuesta sale del mismo cálculo que las horas de paso, sin otro método: la hora de cada punto
 * se reconstruye desde la hora de entrada sumando el tiempo exacto de cada tramo y las esperas
 * (`legTimeMin` y `delayMin`, sin redondear, como en `recomputeFrom`). Dentro de un tramo la GS es
 * constante, así que la distancia recorrida es proporcional al tiempo.
 *
 * El nivel entre dos puntos se interpola por distancia. En una llegada es el mismo reparto del
 * descenso que hace eto.ts entre restricciones; en una salida es una aproximación, porque el
 * ascenso puede terminar a mitad de tramo. Por eso la posición dice cuándo el nivel es
 * interpolado: el motor declara el supuesto en vez de presentarlo como dato.
 */

import { normalize } from './time.js';
import type { Flight, UtcMinutes } from './types.js';

const MINUTES_PER_DAY = 24 * 60;

export type FlightPosition =
  /** Todavía no entra al sector, o todavía no despega. */
  | { readonly kind: 'notYet'; readonly fix: string; readonly at: UtcMinutes }
  /** Sobre un punto: la hora del reloj es la que la strip escribe para ese punto. */
  | {
      readonly kind: 'over';
      readonly fix: string;
      readonly levelFt: number | null;
      readonly gsKt: number;
    }
  /** En espera sobre un punto, hasta la hora en que lo deja. */
  | {
      readonly kind: 'holding';
      readonly fix: string;
      readonly until: UtcMinutes;
      readonly levelFt: number | null;
    }
  /** Entre dos puntos, rumbo al segundo. */
  | {
      readonly kind: 'between';
      readonly from: string;
      readonly to: string;
      readonly toEto: UtcMinutes;
      readonly distToGoNm: number;
      readonly levelFt: number | null;
      readonly levelInterpolated: boolean;
      readonly gsKt: number;
    }
  /** Ya pasó el último punto del plan. */
  | { readonly kind: 'past'; readonly fix: string; readonly at: UtcMinutes };

/** Lleva la hora del reloj al día del vuelo: 0005 es justo después de 2359 si el vuelo entra a las 2350. */
function onFlightDay(time: UtcMinutes, entryTime: UtcMinutes): number {
  let t = time;
  while (t < entryTime - MINUTES_PER_DAY / 2) t += MINUTES_PER_DAY;
  while (t > entryTime + MINUTES_PER_DAY / 2) t -= MINUTES_PER_DAY;
  return t;
}

function interpolate(
  from: number | null,
  to: number | null,
  fraction: number
): { levelFt: number | null; interpolated: boolean } {
  if (from === null || to === null) return { levelFt: null, interpolated: false };
  if (from === to) return { levelFt: from, interpolated: false };
  return { levelFt: Math.round((from + (to - from) * fraction) / 100) * 100, interpolated: true };
}

/**
 * La posición de un vuelo a una hora. Se toma «sobre» un punto cuando la hora del reloj es la que
 * la strip escribe para ese punto (al minuto), para que la respuesta coincida con lo que el curso
 * lee en la ficha.
 */
export function positionAt(flight: Flight, time: UtcMinutes): FlightPosition | null {
  const legs = flight.legs;
  const first = legs[0];
  const last = legs[legs.length - 1];
  if (first === undefined || last === undefined) return null;

  const t = onFlightDay(time, flight.entryTime);
  let clock: number = flight.entryTime;

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i]!;
    const start = clock;
    const arrive = start + leg.legTimeMin;
    const leave = arrive + leg.delayMin;
    clock = leave;
    const eto = leg.revisedEto ?? leg.eto;
    const next = legs[i + 1];

    if (normalize(t) === normalize(eto) && Math.abs(t - leave) < 1) {
      return {
        kind: 'over',
        fix: leg.fix,
        levelFt: leg.levelFt,
        gsKt: next?.gsKt ?? leg.gsKt,
      };
    }
    if (t < start) {
      return { kind: 'notYet', fix: leg.fix, at: eto };
    }
    if (t < arrive) {
      // Solo el primer tramo de una salida empieza fuera de un punto del plan: en el aeródromo.
      const from = i === 0 ? flight.adep : legs[i - 1]!.fix;
      const fraction = leg.legTimeMin > 0 ? (t - start) / leg.legTimeMin : 1;
      const level = interpolate(i === 0 ? null : legs[i - 1]!.levelFt, leg.levelFt, fraction);
      return {
        kind: 'between',
        from,
        to: leg.fix,
        toEto: eto,
        distToGoNm: Math.round(leg.legDistNm * (1 - fraction) * 10) / 10,
        levelFt: level.levelFt,
        levelInterpolated: level.interpolated,
        gsKt: leg.gsKt,
      };
    }
    if (t < leave) {
      return { kind: 'holding', fix: leg.fix, until: eto, levelFt: leg.levelFt };
    }
  }

  return { kind: 'past', fix: last.fix, at: last.revisedEto ?? last.eto };
}
