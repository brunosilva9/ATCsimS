// Pruebas del importador de OurAirports (N-05). Corren con `node --test tools/test/`, dentro de
// `npm test`.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseCsv, planAerodromeImport } from '../ourairports.mjs';

const HEADER =
  '"id","ident","type","name","latitude_deg","longitude_deg","elevation_ft","iso_country","icao_code","iata_code","gps_code"';

function row(fields) {
  return {
    id: '1',
    ident: fields.icao_code ?? '',
    type: 'small_airport',
    name: 'Aeródromo',
    latitude_deg: '-33',
    longitude_deg: '-70',
    elevation_ft: '',
    iso_country: 'CL',
    icao_code: '',
    iata_code: '',
    gps_code: '',
    ...fields,
  };
}

const SCEL = row({
  icao_code: 'SCEL',
  type: 'large_airport',
  name: 'Comodoro Arturo Merino Benítez International Airport',
  latitude_deg: '-33.390252',
  longitude_deg: '-70.794697',
  elevation_ft: '1555',
  iata_code: 'SCL',
});

describe('parseCsv', () => {
  it('lee comillas, comas y comillas escapadas dentro de un campo', () => {
    const text = `${HEADER}\n"1","SCEL","large_airport","Pudahuel, ""SCL""","-33.39","-70.79","1555","CL","SCEL","SCL","SCEL"\n`;
    const [scel] = parseCsv(text);
    assert.equal(scel.name, 'Pudahuel, "SCL"');
    assert.equal(scel.icao_code, 'SCEL');
    assert.equal(scel.elevation_ft, '1555');
  });

  it('acepta finales de línea de Windows y la última línea sin salto', () => {
    const rows = parseCsv(`"a","b"\r\n"1","2"\r\n"3","4"`);
    assert.deepEqual(rows, [
      { a: '1', b: '2' },
      { a: '3', b: '4' },
    ]);
  });
});

describe('planAerodromeImport', () => {
  it('completa la posición, la elevación y la fuente de un aeródromo que no la tiene', () => {
    const plan = planAerodromeImport([{ icao: 'SCEL', name: 'Santiago' }], [SCEL], 'CL');
    assert.deepEqual(plan.fills, [
      {
        icao: 'SCEL',
        fields: {
          iata: 'SCL',
          country: 'CL',
          type: 'large',
          lat: -33.390252,
          lon: -70.794697,
          positionSource: 'ourairports',
          elevationFt: 1555,
        },
      },
    ]);
  });

  it('no pisa un valor existente y avisa si difiere de OurAirports', () => {
    const scel = { icao: 'SCEL', name: 'Santiago', lat: -33.5, lon: -70.79, elevationFt: 1700, positionSource: 'aip', iata: 'SCL', country: 'CL', type: 'large' };
    const plan = planAerodromeImport([scel], [SCEL], 'CL');
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(
      plan.differences.map((d) => d.message),
      ['posición a 6.6 NM de la de OurAirports', 'elevación a 145 ft de la de OurAirports']
    );
  });

  it('no completa el nombre de un registro existente: espera a que alguien lo confirme', () => {
    const plan = planAerodromeImport([{ icao: 'SCEL', name: null }], [SCEL], 'CL');
    assert.equal(plan.fills[0].fields.name, undefined);
  });

  it('una posición a medias no se completa con la otra mitad de OurAirports', () => {
    const plan = planAerodromeImport([{ icao: 'SCEL', name: null, lat: -33.39 }], [SCEL], 'CL');
    assert.equal(plan.fills[0].fields.lat, undefined);
    assert.equal(plan.fills[0].fields.elevationFt, undefined);
    assert.deepEqual(plan.differences, [{ icao: 'SCEL', message: 'posición a medias: se completa en /admin' }]);
  });

  it('una posición de otra fuente no recibe la elevación de OurAirports', () => {
    const plan = planAerodromeImport([{ icao: 'SCEL', name: 'Santiago', lat: -33.39, lon: -70.79 }], [SCEL], 'CL');
    assert.equal(plan.fills[0].fields.elevationFt, undefined);
  });

  it('crea los aeródromos del país con código OACI, sin helipuertos ni cerrados', () => {
    const rows = [
      SCEL,
      row({ icao_code: 'SCTB', type: 'medium_airport', name: 'Eulogio Sánchez' }),
      row({ ident: 'CL-0099', type: 'small_airport', name: 'Sin OACI' }),
      row({ icao_code: 'SHSH', type: 'heliport', name: 'Helipuerto' }),
      row({ icao_code: 'SCXX', type: 'closed', name: 'Cerrado' }),
      row({ icao_code: 'SAEZ', type: 'large_airport', iso_country: 'AR', name: 'Ezeiza' }),
    ];
    const plan = planAerodromeImport([{ icao: 'SCEL', name: 'Santiago' }], rows, 'CL');
    assert.deepEqual(
      plan.creates.map((c) => c.icao),
      ['SCTB']
    );
    assert.deepEqual(plan.creates[0].record, {
      icao: 'SCTB',
      name: 'Eulogio Sánchez',
      country: 'CL',
      type: 'medium',
      lat: -33,
      lon: -70,
      positionSource: 'ourairports',
    });
  });

  it('encuentra por código local o GPS un registro que OurAirports no tiene en icao_code', () => {
    const old = row({ ident: 'SCAV', gps_code: 'SCAV', icao_code: '' });
    const plan = planAerodromeImport([{ icao: 'SCAV', name: null }], [old], 'CL');
    assert.equal(plan.fills[0].icao, 'SCAV');
    assert.deepEqual(plan.unmatched, []);
  });

  it('informa los registros que OurAirports no conoce', () => {
    const plan = planAerodromeImport([{ icao: 'ZZZZ', name: null }], [SCEL], 'CL');
    assert.deepEqual(plan.unmatched, ['ZZZZ']);
  });
});
