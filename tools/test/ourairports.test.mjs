// Pruebas del importador de OurAirports (N-05). Corren con `node --test tools/test/`, dentro de
// `npm test`.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { navaidFromRow, parseCsv, planAerodromeImport, planNavaidImport, planRunwayImport } from '../ourairports.mjs';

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

// Filas de runways.csv y navaids.csv con los valores de OurAirports para SCEL, AMB y CHI.
const SCEL_17L_35R = {
  airport_ident: 'SCEL',
  closed: '0',
  le_ident: '17L',
  le_latitude_deg: '-33.376099',
  le_longitude_deg: '-70.786697',
  le_elevation_ft: '1550',
  le_displaced_threshold_ft: '',
  he_ident: '35R',
  he_latitude_deg: '-33.409901',
  he_longitude_deg: '-70.785202',
  he_elevation_ft: '1555',
  he_displaced_threshold_ft: '1800',
};

const runway = (ident, extra = {}) => ({ aerodrome: 'SCEL', ident, magCourse: 175, lengthM: 3750, ...extra });

describe('planRunwayImport', () => {
  it('completa el umbral de un sentido de pista con su fuente', () => {
    const plan = planRunwayImport([runway('17L')], [SCEL_17L_35R]);
    assert.deepEqual(plan.fills, [
      {
        ident: '17L',
        aerodrome: 'SCEL',
        fields: { thresholdLat: -33.376099, thresholdLon: -70.786697, thresholdElevationFt: 1550, positionSource: 'ourairports' },
      },
    ]);
    assert.deepEqual(plan.differences, []);
  });

  it('no toma el extremo de una pista con umbral desplazado como umbral: lo informa', () => {
    const plan = planRunwayImport([runway('35R')], [SCEL_17L_35R]);
    assert.deepEqual(plan.fills, []);
    assert.equal(plan.differences.length, 1);
    assert.match(plan.differences[0].message, /umbral desplazado 1800 ft/);
  });

  it('con el umbral desplazado ya cargado no avisa: la diferencia sería el desplazamiento', () => {
    const plan = planRunwayImport([runway('35R', { thresholdLat: -33.4058, thresholdLon: -70.7853 })], [SCEL_17L_35R]);
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(plan.differences, []);
  });

  it('no pisa un umbral cargado y avisa si se aleja más de 0,05 NM', () => {
    const plan = planRunwayImport([runway('17L', { thresholdLat: -33.378, thresholdLon: -70.786697 })], [SCEL_17L_35R]);
    assert.deepEqual(plan.fills, []);
    assert.deepEqual(plan.differences.map((d) => d.message), ['posición del umbral a 0.11 NM de la de OurAirports']);
  });

  it('busca la pista en su aeródromo e ignora las pistas cerradas', () => {
    const other = { ...SCEL_17L_35R, airport_ident: 'SCTB' };
    const closed = { ...SCEL_17L_35R, closed: '1' };
    assert.deepEqual(planRunwayImport([runway('17L')], [other]).unmatched, ['SCEL 17L']);
    assert.deepEqual(planRunwayImport([runway('17L')], [closed]).unmatched, ['SCEL 17L']);
  });
});

function navaid(fields) {
  return {
    ident: 'AMB',
    type: 'VOR-DME',
    latitude_deg: '-33.419700622558594',
    longitude_deg: '-70.7844009399414',
    elevation_ft: '1572',
    iso_country: 'CL',
    slaved_variation_deg: '5.007',
    magnetic_variation_deg: '3.354',
    ...fields,
  };
}

const vor = (ident, extra = {}) => ({ ident, name: ident, type: 'VOR', lat: null, lon: null, elevationFt: null, scope: 'ENR', ...extra });

describe('navaidFromRow', () => {
  it('toma la declinación de la estación, no la variación del lugar, en grados enteros', () => {
    assert.equal(navaidFromRow(navaid({})).stationDeclinationDeg, 5);
    assert.equal(navaidFromRow(navaid({ slaved_variation_deg: '-12.001' })).stationDeclinationDeg, -12);
    assert.equal(navaidFromRow(navaid({ slaved_variation_deg: '' })).stationDeclinationDeg, undefined);
  });
});

describe('planNavaidImport', () => {
  it('completa posición, elevación y declinación de un VOR sin posición, cada una con su fuente', () => {
    const plan = planNavaidImport([vor('AMB')], [navaid({})], 'CL');
    assert.deepEqual(plan.fills, [
      {
        ident: 'AMB',
        fields: {
          lat: -33.419701,
          lon: -70.784401,
          positionSource: 'ourairports',
          elevationFt: 1572,
          stationDeclinationDeg: 5,
          stationDeclinationSource: 'ourairports',
        },
      },
    ]);
  });

  it('a un VOR con posición de otra fuente le completa la declinación, no la elevación', () => {
    const plan = planNavaidImport([vor('AMB', { lat: -33.4197222, lon: -70.7844444 })], [navaid({})], 'CL');
    assert.deepEqual(plan.fills, [{ ident: 'AMB', fields: { stationDeclinationDeg: 5, stationDeclinationSource: 'ourairports' } }]);
    assert.deepEqual(plan.differences, []);
  });

  it('elige la radioayuda del tipo del fix cuando el designador se repite (VOR y NDB)', () => {
    const ndb = navaid({ type: 'NDB', latitude_deg: '-33.5', slaved_variation_deg: '' });
    const plan = planNavaidImport([vor('AMB')], [ndb, navaid({})], 'CL');
    assert.equal(plan.fills[0].fields.lat, -33.419701);
  });

  it('no busca el designador en otro país', () => {
    const plan = planNavaidImport([vor('AMB')], [navaid({ iso_country: 'AR' })], 'CL');
    assert.deepEqual(plan.unmatched, ['AMB']);
  });

  it('informa sin completar cuando el tipo no coincide, la declinación difiere o no viene', () => {
    const asNdb = planNavaidImport([vor('AMB')], [navaid({ type: 'NDB' })], 'CL');
    assert.deepEqual(asNdb.differences.map((d) => d.message), ['OurAirports la tiene como NDB, no como VOR']);

    const declined = planNavaidImport([vor('AMB', { stationDeclinationDeg: 3 })], [navaid({})], 'CL');
    assert.equal(declined.fills[0].fields.stationDeclinationDeg, undefined);
    assert.deepEqual(declined.differences.map((d) => d.message), ['declinación de 3°, y OurAirports da 5°']);

    const none = planNavaidImport([vor('SER')], [navaid({ ident: 'SER', slaved_variation_deg: '' })], 'CL');
    assert.deepEqual(none.differences.map((d) => d.message), ['OurAirports no trae la declinación de la estación']);
  });

  it('no toca otros tipos de fix e informa las radioayudas que la base no tiene, sin crearlas', () => {
    const waypoint = { ...vor('AMB'), type: 'WAYPOINT' };
    const plan = planNavaidImport([waypoint, vor('VTN')], [navaid({}), navaid({ ident: 'VTN' }), navaid({ ident: 'SNO', type: 'NDB' })], 'CL');
    assert.deepEqual(plan.fills.map((f) => f.ident), ['VTN']);
    assert.deepEqual(plan.notInBase, ['SNO (NDB)']);
  });
});
