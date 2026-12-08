/**
 * El formato del ejercicio compartido en core (N-18): lo leen ATCsimS y el simulador radar, así
 * que un enlace ya repartido tiene que abrir igual en los dos. Estas pruebas corren en Node con
 * ESM, donde lz-string (CommonJS) solo entrega su `default`: es el mismo camino que recorre quien
 * instala el paquete.
 */

import { describe, expect, it } from 'vitest';

import {
  buildScenario,
  decodePayload,
  encodePayload,
  parsePayload,
  PAYLOAD_VERSION,
  type BuildContext,
  type Payload,
  type ScenarioDraft,
} from '../src/index.js';
import { conflictScenario, holdings, performance, procedures } from './fixtures.js';

/** Generado con apps/web/src/lib/share.ts antes de mover el formato a core. */
const LEGACY_LINK =
  'N4IgbgpgTgzglgewHYgFwEYA0IYGMJICGUiaocAJmiADYQDmhFCI2RAthNQKJI2H4ABFAgAHYgBdKCQYSQSIMQRQiCAcgFp0ADlYhcyAGZx6AVyiEpyagGUAqgCU9UU0gDuhAJ4BJJHZhcqCDoAOwAMnrwYCaWMGiGhDQB2DASkgAqcJxoAGwADHnYFOaWiEgAsnAoqABMhSBuEJYAFtBkIACOSM0AEuJo6HnoAMwAvtgIAEYAVhC4UpDUAApQU8SCHaaq8GaqhJMkBMx6hjQmzRJxqADaALrjIFWpLvNlV3fY7Agq1BAAHoR2HpEjQEG5fM9TK9kFcJC4IKMgA';

const LEGACY_PAYLOAD = {
  version: 1,
  scenario: {
    id: 'legado',
    name: 'Enlace repartido antes de N-18',
    configuration: 'SUR',
    runwayInUse: '17L',
    sivigats: false,
    startTime: 600,
    durationMin: 20,
    weather: { qnhHpa: 1013 },
    objective: 'Probar que sigue abriendo',
    flights: [],
  },
  instructions: [],
  mode: 'exam',
  allowInstructions: true,
};

describe('el ejercicio compartido', () => {
  it('un enlace repartido antes del cambio se abre igual', () => {
    const decoded = decodePayload(LEGACY_LINK);
    expect(decoded).toEqual({ ok: true, payload: LEGACY_PAYLOAD });
  });

  it('el mismo ejercicio da el mismo enlace que antes', () => {
    expect(encodePayload(LEGACY_PAYLOAD as unknown as Payload)).toBe(LEGACY_LINK);
  });

  it('vuelve entero por enlace y por archivo', () => {
    const payload: Payload = { version: PAYLOAD_VERSION, scenario: conflictScenario(), instructions: [] };
    expect(decodePayload(encodePayload(payload))).toEqual({ ok: true, payload });
    expect(parsePayload(JSON.stringify(payload))).toEqual({ ok: true, payload });
  });

  it('un enlace cortado o de otra versión se rechaza con el motivo', () => {
    expect(decodePayload(LEGACY_LINK.slice(0, 40)).ok).toBe(false);
    const other = parsePayload(JSON.stringify({ ...LEGACY_PAYLOAD, version: 99 }));
    expect(other.ok).toBe(false);
  });
});

describe('la receta del banco', () => {
  const ctx: BuildContext = {
    findProcedure: (ident) => procedures.find((p) => p.ident === ident),
    holdings,
    performance,
  };
  const scenario = conflictScenario();
  const draft: ScenarioDraft = {
    id: 'receta',
    name: 'Receta',
    configuration: scenario.configuration,
    runwayInUse: scenario.runwayInUse,
    sivigats: scenario.sivigats,
    objective: scenario.objective,
    weather: scenario.weather,
    flights: [
      {
        id: 'a', callsign: 'LAN705', ssr: '4301', icaoType: 'A320', registration: null, tasKt: 450,
        adep: 'SPJC', ades: 'SCEL', operator: 'LAN', kind: 'ARRIVAL', procedureIdent: 'UMKAL7C',
        entryTime: scenario.startTime, levelFl: 240,
      },
      {
        id: 'x', callsign: 'XXX001', ssr: '4302', icaoType: 'A320', registration: null, tasKt: 450,
        adep: 'SPJC', ades: 'SCEL', operator: null, kind: 'ARRIVAL', procedureIdent: 'NOEXISTE1A',
        entryTime: scenario.startTime, levelFl: 240,
      },
    ],
  };

  it('calcula los vuelos con el motor y rechaza el que no tiene procedimiento, con el motivo', () => {
    const built = buildScenario(draft, ctx);
    expect(built.scenario.flights.map((f) => f.callsign)).toEqual(['LAN705']);
    expect(built.scenario.flights[0]?.legs.length).toBeGreaterThan(0);
    expect(built.scenario.startTime).toBe(scenario.startTime);
    expect(built.rejected).toEqual([
      expect.objectContaining({ callsign: 'XXX001', procedureIdent: 'NOEXISTE1A' }),
    ]);
  });
});
