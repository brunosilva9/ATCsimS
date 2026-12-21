/**
 * El reloj del modo clase (N-26): dónde está un vuelo a una hora fija. La posición sale de las
 * mismas horas de paso que la strip, así que a la hora que la strip escribe para un punto, el
 * vuelo está sobre ese punto.
 */

import { describe, expect, it } from 'vitest';

import { formatHhmm, parseHhmm, positionAt } from '../src/index.js';
import type { Flight, FlightLeg } from '../src/index.js';

import { conflictScenario, makeFlight } from './fixtures.js';

const flight = conflictScenario().flights[0]!;

/** Un tramo de prueba con números redondos: 60 kt es una milla por minuto. */
function leg(seq: number, fix: string, eto: string, minutes: number, levelFt: number | null, delayMin = 0): FlightLeg {
  return {
    seq,
    fix,
    levelFt,
    eto: parseHhmm(eto),
    revisedEto: null,
    ato: null,
    gsKt: 60,
    sourceGsKt: null,
    legDistNm: minutes,
    legTimeMin: minutes,
    delayMin,
    assignedSpeedKt: null,
    restriction: null,
  };
}

function synthetic(legs: FlightLeg[], entry: string, adep = 'SCEL'): Flight {
  return { ...flight, adep, entryTime: parseHhmm(entry), legs };
}

describe('positionAt', () => {
  it('a la hora de la strip, el vuelo está sobre el punto', () => {
    for (const l of flight.legs) {
      const position = positionAt(flight, l.eto);
      expect(position).toMatchObject({ kind: 'over', fix: l.fix, levelFt: l.levelFt });
    }
  });

  it('antes de entrar y después del último punto', () => {
    const first = flight.legs[0]!;
    const last = flight.legs[flight.legs.length - 1]!;
    expect(positionAt(flight, first.eto - 1)).toEqual({ kind: 'notYet', fix: first.fix, at: first.eto });
    expect(positionAt(flight, last.eto + 1)).toEqual({ kind: 'past', fix: last.fix, at: last.eto });
  });

  it('entre dos puntos: rumbo al siguiente, con la distancia que falta, el nivel y la GS del tramo', () => {
    const i = flight.legs.findIndex((l, k) => k > 0 && l.eto - flight.legs[k - 1]!.eto >= 2);
    const from = flight.legs[i - 1]!;
    const to = flight.legs[i]!;
    const position = positionAt(flight, from.eto + 1);
    expect(position).toMatchObject({ kind: 'between', from: from.fix, to: to.fix, toEto: to.eto, gsKt: to.gsKt });
    if (position?.kind !== 'between') throw new Error('se esperaba entre dos puntos');
    expect(position.distToGoNm).toBeGreaterThan(0);
    expect(position.distToGoNm).toBeLessThan(to.legDistNm);
    const [low, high] = [from.levelFt!, to.levelFt!].sort((a, b) => a - b);
    expect(position.levelFt).toBeGreaterThanOrEqual(low!);
    expect(position.levelFt).toBeLessThanOrEqual(high!);
  });

  it('el nivel se interpola por distancia y se declara interpolado', () => {
    const f = synthetic([leg(1, 'A', '1000', 0, 10000), leg(2, 'B', '1010', 10, 6000)], '1000');
    expect(positionAt(f, parseHhmm('1004'))).toEqual({
      kind: 'between',
      from: 'A',
      to: 'B',
      toEto: parseHhmm('1010'),
      distToGoNm: 6,
      levelFt: 8400,
      levelInterpolated: true,
      gsKt: 60,
    });
  });

  it('con el mismo nivel en los dos puntos, no hay nada que interpolar', () => {
    const f = synthetic([leg(1, 'A', '1000', 0, 8000), leg(2, 'B', '1010', 10, 8000)], '1000');
    expect(positionAt(f, parseHhmm('1005'))).toMatchObject({ levelFt: 8000, levelInterpolated: false });
  });

  it('en espera sobre un punto hasta la hora en que lo deja', () => {
    // B: llega a las 1010, espera 4 minutos y lo cruza a las 1014, que es la hora de la strip.
    const f = synthetic(
      [leg(1, 'A', '1000', 0, 8000), leg(2, 'B', '1014', 10, 7000, 4), leg(3, 'C', '1019', 5, 6000)],
      '1000'
    );
    expect(positionAt(f, parseHhmm('1012'))).toEqual({
      kind: 'holding',
      fix: 'B',
      until: parseHhmm('1014'),
      levelFt: 7000,
    });
    expect(positionAt(f, parseHhmm('1014'))).toMatchObject({ kind: 'over', fix: 'B' });
    expect(positionAt(f, parseHhmm('1016'))).toMatchObject({ kind: 'between', from: 'B', to: 'C' });
  });

  it('una salida empieza en el aeródromo, sin nivel que inventar en el despegue', () => {
    const f = synthetic([leg(1, 'AMB', '1005', 5, 4000), leg(2, 'DESIT', '1010', 5, 8000)], '1000', 'SCEL');
    expect(positionAt(f, parseHhmm('1002'))).toMatchObject({
      kind: 'between',
      from: 'SCEL',
      to: 'AMB',
      distToGoNm: 3,
      levelFt: null,
      levelInterpolated: false,
    });
    expect(positionAt(f, parseHhmm('0959'))).toMatchObject({ kind: 'notYet', fix: 'AMB' });
  });

  it('cruza la medianoche: 0001 es después de un vuelo que entra a las 2358', () => {
    const late = makeFlight('n', 'LAN800', 'UMKAL7C', '2358', 240);
    const position = positionAt(late, parseHhmm('0001'));
    expect(position?.kind).not.toBe('notYet');
    expect(formatHhmm(late.legs[0]!.eto)).toBe('2358');
  });

  it('un vuelo sin puntos no tiene posición', () => {
    expect(positionAt({ ...flight, legs: [] }, parseHhmm('1100'))).toBeNull();
  });
});
