/**
 * Lo que /admin no deja guardar inconsistente (N-04): la distancia de los tramos de una STAR, los
 * campos obligatorios, la secuencia de los tramos y los segmentos de una aerovia.
 */

import { describe, expect, it } from 'vitest';

import { checkIntegrity, newIssues, type IntegrityDataset, type Procedure } from '@brunosilva9/atcsims-core';

import {
  fieldProblems,
  prepareRecord,
  schemaFor,
  unwrapNestedArrays,
  wrapNestedArrays,
} from '../src/routes/AdminSchema.js';
import { datasetWithEdit } from '../src/routes/AdminValidation.js';

const fixes = schemaFor('fixes')!;
const procedures = schemaFor('procedures')!;
const airways = schemaFor('airways')!;

const fix = (ident: string) => ({
  id: null,
  ident,
  name: ident,
  type: 'WAYPOINT' as const,
  lat: null,
  lon: null,
  elevationFt: null,
  scope: 'TMA',
  meaFt: null,
  mclFt: null,
});

const star: Procedure = {
  ident: 'TEST1',
  type: 'STAR',
  runway: '17L',
  configuration: 'SUR',
  requiresSivigats: false,
  entryFix: 'AAA',
  exitFix: 'CCC',
  totalDistNm: 20,
  legs: [
    { seq: 1, fix: 'AAA', distToEndNm: 20, legDistNm: null },
    { seq: 2, fix: 'BBB', distToEndNm: 10, legDistNm: 10 },
    { seq: 3, fix: 'CCC', distToEndNm: 0, legDistNm: 10 },
  ],
};

const dataset: IntegrityDataset = {
  fixes: [fix('AAA'), fix('BBB'), fix('CCC')],
  procedures: [star],
  airways: [],
  holdings: [],
  performance: [],
  separation: [],
};

/** Lo que haria el formulario al guardar `draft`: los fallos nuevos que bloquean. */
function blockingOnSave(base: IntegrityDataset, draft: Record<string, unknown>) {
  const clean = prepareRecord(procedures, draft);
  const after = checkIntegrity(datasetWithEdit(base, 'procedures', String(clean['ident']), clean));
  return newIssues(checkIntegrity(base), after, 'fail').map((i) => i.message);
}

const legsOf = (record: Record<string, unknown>) => record['legs'] as Record<string, unknown>[];

describe('distancia de los tramos de una STAR', () => {
  it('no deja guardar un tramo que no coincide con la baja de la distancia restante', () => {
    const edited = { ...star, legs: star.legs.map((l) => (l.fix === 'BBB' ? { ...l, distToEndNm: 12 } : l)) };
    expect(blockingOnSave(dataset, edited)).toEqual([
      'STAR TEST1: el tramo a BBB mide 10 NM y la distancia restante baja 8 NM',
      'STAR TEST1: el tramo a CCC mide 10 NM y la distancia restante baja 12 NM',
    ]);
  });

  it('un tramo sin distancia la toma de la distancia restante; uno cargado no se pisa', () => {
    const draft = { ...star, legs: star.legs.map((l) => (l.fix === 'CCC' ? { ...l, legDistNm: null } : l)) };
    expect(legsOf(prepareRecord(procedures, draft)).map((l) => l['legDistNm'])).toEqual([null, 10, 10]);
    expect(blockingOnSave(dataset, draft)).toEqual([]);

    const typed = { ...star, legs: star.legs.map((l) => (l.fix === 'CCC' ? { ...l, legDistNm: 10.04 } : l)) };
    expect(legsOf(prepareRecord(procedures, typed))[2]).toHaveProperty('legDistNm', 10.04);
  });

  it('una inconsistencia que ya estaba no bloquea otra edicion del mismo procedimiento', () => {
    const broken: Procedure = { ...star, legs: star.legs.map((l) => (l.fix === 'BBB' ? { ...l, legDistNm: 12 } : l)) };
    const base = { ...dataset, procedures: [broken] };
    expect(blockingOnSave(base, { ...broken, requiresSivigats: true })).toEqual([]);
  });
});

describe('campos obligatorios', () => {
  it('un fix sin tipo ni alcance no se guarda, ni con un alcance que no existe', () => {
    const complete = { ...fix('VANIL') };
    expect(fieldProblems(fixes.fields, complete)).toEqual([]);
    expect(fieldProblems(fixes.fields, { ...complete, type: null, scope: null })).toEqual([
      'Tipo: falta el dato',
      'Alcance: falta el dato',
    ]);
    expect(fieldProblems(fixes.fields, { ...complete, scope: 'STAR' })).toEqual([
      'Alcance: «STAR» no es una opción válida (TMA, ENR)',
    ]);
  });

  it('un procedimiento sin configuración o con un tramo sin fix no se guarda', () => {
    expect(fieldProblems(procedures.fields, prepareRecord(procedures, { ...star }))).toEqual([]);
    const draft = {
      ...star,
      configuration: null,
      legs: [...star.legs.slice(0, 2), { seq: null, fix: '', distToEndNm: 0, legDistNm: 10 }],
    };
    expect(fieldProblems(procedures.fields, prepareRecord(procedures, draft))).toEqual([
      'Configuración: falta el dato',
      'Tramos, fila 3, Fix: falta el dato',
    ]);
  });
});

describe('secuencia de los tramos', () => {
  it('se numera según el orden de las filas, también los tramos que no tenían número', () => {
    // Como DONTI5B y LINER5A en Firestore: el último sin número, o la cuenta desde 2.
    const draft = {
      ...star,
      legs: [
        { seq: 2, fix: 'AAA', distToEndNm: 20, legDistNm: null },
        { seq: 3, fix: 'BBB', distToEndNm: 10, legDistNm: 10 },
        { seq: null, fix: 'CCC', distToEndNm: 0, legDistNm: 10 },
      ],
    };
    const legs = legsOf(prepareRecord(procedures, draft));
    expect(legs.map((l) => [l['seq'], l['fix']])).toEqual([
      [1, 'AAA'],
      [2, 'BBB'],
      [3, 'CCC'],
    ]);
  });
});

describe('segmentos de una aerovía', () => {
  it('se guardan sin arreglos anidados, que Firestore no admite, y se leen igual', () => {
    const record = { ident: 'UQ802', levels: 'upper', fixes: null, segments: [['VAMAN', 'DONTI'], ['EDRON', 'VUGUS']] };
    const stored = wrapNestedArrays(airways.fields, record);
    const segments = stored['segments'] as unknown[];
    expect(segments.some((s) => Array.isArray(s))).toBe(false);
    expect(segments).toEqual([{ values: ['VAMAN', 'DONTI'] }, { values: ['EDRON', 'VUGUS'] }]);
    expect(unwrapNestedArrays(stored['segments'])).toEqual(record.segments);
  });

  it('una aerovía sin segmentos queda igual', () => {
    const record = { ident: 'UL302', levels: 'both', fixes: ['NUXUP', 'DALUS'] };
    expect(wrapNestedArrays(airways.fields, record)).toEqual(record);
  });
});
