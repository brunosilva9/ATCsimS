/**
 * Cambiar la hora de entrada de un vuelo calculado (modo clase, N-26): tiene que dar lo mismo que
 * calcular el plan otra vez con la hora nueva.
 */

import { describe, expect, it } from 'vitest';

import { parseHhmm, withEntryTime } from '../src/index.js';
import { makeFlight } from './fixtures.js';

describe('withEntryTime', () => {
  it('da lo mismo que calcular el plan con la hora nueva, también con minutos que redondean', () => {
    const base = makeFlight('a', 'LAN705', 'UMKAL7C', '1100', 240);
    for (const entry of ['1107', '1053', '1200']) {
      expect(withEntryTime(base, parseHhmm(entry))).toEqual(makeFlight('a', 'LAN705', 'UMKAL7C', entry, 240));
    }
  });

  it('cruza la medianoche por el camino corto', () => {
    const late = makeFlight('a', 'LAN705', 'UMKAL7C', '2355', 240);
    expect(withEntryTime(late, parseHhmm('0005'))).toEqual(makeFlight('a', 'LAN705', 'UMKAL7C', '0005', 240));
  });

  it('corre también la hora revisada por una instrucción, y sin cambio devuelve el mismo vuelo', () => {
    const base = makeFlight('a', 'LAN705', 'UMKAL7C', '1100', 240);
    const revised = { ...base, legs: base.legs.map((l, i) => (i === 2 ? { ...l, revisedEto: l.eto + 3 } : l)) };
    const moved = withEntryTime(revised, parseHhmm('1110'));
    expect(moved.legs[2]!.revisedEto).toBe(base.legs[2]!.eto + 13);
    expect(withEntryTime(base, base.entryTime)).toBe(base);
  });
});
