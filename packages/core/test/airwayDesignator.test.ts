import { describe, expect, it } from 'vitest';

import { airwayDesignator } from '../src/airwayDesignator.js';

describe('airwayDesignator (N-05)', () => {
  it('clasifica por la letra básica: red y navegación', () => {
    expect(airwayDesignator('A307')).toEqual({ network: 'regional', navigation: 'conventional', upper: false });
    expect(airwayDesignator('L525')).toEqual({ network: 'regional', navigation: 'rnav', upper: false });
    expect(airwayDesignator('V103')).toEqual({ network: 'national', navigation: 'conventional', upper: false });
    expect(airwayDesignator('T200')).toEqual({ network: 'national', navigation: 'rnav', upper: false });
  });

  it('el prefijo U marca la superior sin cambiar la red', () => {
    expect(airwayDesignator('UL302')).toEqual({ network: 'regional', navigation: 'rnav', upper: true });
    expect(airwayDesignator('UM799')).toEqual({ network: 'regional', navigation: 'rnav', upper: true });
    expect(airwayDesignator('UT200')).toEqual({ network: 'national', navigation: 'rnav', upper: true });
    expect(airwayDesignator('UW56')).toEqual({ network: 'national', navigation: 'conventional', upper: true });
  });

  it('acepta los prefijos K y S y el sufijo de servicio, que no cambian la red', () => {
    expect(airwayDesignator('KV12')).toEqual({ network: 'national', navigation: 'conventional', upper: false });
    expect(airwayDesignator('UB556F')).toEqual({ network: 'regional', navigation: 'conventional', upper: true });
    expect(airwayDesignator(' ug550 ')).toEqual({ network: 'regional', navigation: 'conventional', upper: true });
  });

  it('no clasifica una sigla que no sigue el Anexo 11', () => {
    expect(airwayDesignator('X1')).toBeNull(); // letra básica que no existe
    expect(airwayDesignator('UL')).toBeNull(); // sin número
    expect(airwayDesignator('L0')).toBeNull();
    expect(airwayDesignator('L1000')).toBeNull();
    expect(airwayDesignator('AWY-1')).toBeNull();
    expect(airwayDesignator('')).toBeNull();
  });
});
