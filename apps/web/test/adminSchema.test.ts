/**
 * Los campos opcionales que /admin dejaba en null.
 *
 * El formulario rellena con null todo campo ausente para poder editarlo, y antes lo guardaba
 * asi. En el dominio esos campos son `?:` y se preguntan con `!== undefined`: un
 * `sourceTotalTimeMin: null` hacia caer /navdata y un `maxAltFt: null` era un techo de 0 ft.
 */

import { describe, expect, it } from 'vitest';

import { fieldProblems, omitEmptyOptionals, schemaFor } from '../src/routes/AdminSchema.js';

const procedures = schemaFor('procedures')!;

describe('omitEmptyOptionals', () => {
  it('saca los opcionales en null de un procedimiento y de sus tramos', () => {
    const clean = omitEmptyOptionals(procedures.fields, {
      ident: 'EROLO6E',
      entryFix: null,
      totalDistNm: 40,
      sourceTotalTimeMin: null,
      entryAirways: [],
      _review: null,
      legs: [
        { seq: 1, fix: 'EROLO', distToEndNm: 40, legDistNm: null, maxAltFt: null, minAltFt: 9000 },
      ],
    });

    expect(clean).not.toHaveProperty('sourceTotalTimeMin');
    expect(clean).not.toHaveProperty('entryAirways');
    expect(clean).not.toHaveProperty('_review');
    const [leg] = clean.legs as Record<string, unknown>[];
    expect(leg).not.toHaveProperty('maxAltFt');
    expect(leg).toHaveProperty('minAltFt', 9000);
  });

  it('deja los null que el dominio declara a proposito', () => {
    const clean = omitEmptyOptionals(procedures.fields, {
      ident: 'X',
      entryFix: null,
      totalDistNm: null,
      legs: [{ seq: 1, fix: 'A', distToEndNm: null, legDistNm: null }],
    });

    expect(clean).toHaveProperty('entryFix', null);
    expect(clean).toHaveProperty('totalDistNm', null);
    const [leg] = clean.legs as Record<string, unknown>[];
    expect(leg).toHaveProperty('distToEndNm', null);
    expect(leg).toHaveProperty('legDistNm', null);
  });

  it('no toca un valor cargado', () => {
    const clean = omitEmptyOptionals(procedures.fields, {
      ident: 'X',
      sourceTotalTimeMin: 0,
      _review: 'dato contradictorio',
      legs: [],
    });

    expect(clean).toHaveProperty('sourceTotalTimeMin', 0);
    expect(clean).toHaveProperty('_review', 'dato contradictorio');
  });
});

describe('callsign radiotelefónico de los operadores (N-15)', () => {
  const operators = schemaFor('operators')!;

  it('se edita desde /admin y, vacío, no se guarda', () => {
    expect(operators.fields.find((f) => f.key === 'telephony')).toMatchObject({ optional: true });
    const empty = omitEmptyOptionals(operators.fields, { icaoPrefix: 'SKU', name: 'Sky Airline', country: 'Chile', telephony: null });
    expect(empty).not.toHaveProperty('telephony');
    const loaded = omitEmptyOptionals(operators.fields, { icaoPrefix: 'LAN', name: 'LATAM Airlines Chile', country: 'Chile', telephony: 'LAN' });
    expect(loaded).toHaveProperty('telephony', 'LAN');
  });
});

describe('forma de las esperas (N-27)', () => {
  const holdings = schemaFor('holdings')!;
  const ugola = { fix: 'UGOLA', lowerLevelFt: 9000, upperLevelFt: 12000, mclFt: null, note: null };

  it('una espera sin forma se guarda sin los campos, no con null', () => {
    const empty = omitEmptyOptionals(holdings.fields, { ...ugola, inboundCourseDeg: null, turn: null, legMinutes: null, legNm: null, maxIasKt: null });
    expect(empty).toEqual(ugola);
    const loaded = omitEmptyOptionals(holdings.fields, { ...ugola, inboundCourseDeg: 177, turn: 'R', legMinutes: 1, legNm: null, maxIasKt: null });
    expect(loaded).toEqual({ ...ugola, inboundCourseDeg: 177, turn: 'R', legMinutes: 1 });
  });

  it('rechaza un acercamiento fuera de 1 a 360', () => {
    expect(fieldProblems(holdings.fields, { ...ugola, inboundCourseDeg: 360 })).toEqual([]);
    expect(fieldProblems(holdings.fields, { ...ugola, inboundCourseDeg: 0 })).toEqual(['Acercamiento (° magnéticos): 0 está fuera del rango 1 a 360']);
    expect(fieldProblems(holdings.fields, { ...ugola, inboundCourseDeg: 361 })).toHaveLength(1);
  });

  it('los virajes se eligen de la lista, con la opción vacía de una espera sin forma', () => {
    expect(holdings.fields.find((f) => f.key === 'turn')).toMatchObject({ type: 'select', options: ['', 'R', 'L'], optional: true });
  });
});
