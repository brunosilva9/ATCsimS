import { describe, expect, it } from 'vitest';

import { airlinePrefix, telephonyDesignator } from '../src/telephony.js';
import type { Operator } from '../src/types.js';

const operators: readonly Operator[] = [
  { icaoPrefix: 'SKU', name: 'Sky Airline', country: 'Chile', telephony: 'SKY' },
  { icaoPrefix: 'BAW', name: 'British Airways', country: 'Reino Unido', telephony: ' SPEEDBIRD ' },
  { icaoPrefix: 'LAN', name: 'LATAM Airlines Chile', country: 'Chile' },
  { icaoPrefix: 'JAT', name: 'JetSMART', country: 'Chile', telephony: '' },
];

describe('airlinePrefix', () => {
  it('toma las tres letras de un indicativo de aerolínea', () => {
    expect(airlinePrefix('SKU101')).toBe('SKU');
    expect(airlinePrefix(' lan345 ')).toBe('LAN');
    expect(airlinePrefix('SKU11A')).toBe('SKU');
  });

  it('no trata como aerolínea una matrícula ni un indicativo sin número', () => {
    expect(airlinePrefix('CCAJK')).toBeNull();
    expect(airlinePrefix('CC-AJK')).toBeNull();
    expect(airlinePrefix('AB123')).toBeNull();
    expect(airlinePrefix('ANGEL')).toBeNull();
  });
});

describe('telephonyDesignator', () => {
  it('devuelve el designador del operador del indicativo, sin espacios sobrantes', () => {
    expect(telephonyDesignator('SKU101', operators)).toBe('SKY');
    expect(telephonyDesignator('BAW251', operators)).toBe('SPEEDBIRD');
  });

  it('no inventa un designador: null si el operador no lo tiene, lo tiene vacío o no existe', () => {
    expect(telephonyDesignator('LAN345', operators)).toBeNull();
    expect(telephonyDesignator('JAT120', operators)).toBeNull();
    expect(telephonyDesignator('QTR773', operators)).toBeNull();
    expect(telephonyDesignator('CCAJK', operators)).toBeNull();
  });
});
