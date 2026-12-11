// Pruebas del importador de aerovías del AIP Chile, ENR 3 (N-05). Corren con
// `node --test tools/test/`, dentro de `npm test`. Los textos imitan la salida de
// `pdftotext -layout` con coordenadas reales del AIP.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildRoute, parseEnr3, planEnr3Import, readEnr3Text } from '../aip-enr3.mjs';

/** Una página de ENR 3: encabezado con la columna COORDENADAS en la 30 y el cuerpo. */
function page(body, label = 'ENR 3.2-1.Q', edition = '26 NOV 2026') {
  return [
    `AIP CHILE                                                       ${label}`,
    `VOLUMEN I                                                       ${edition}`,
    '',
    '/          WAYPOINT           COORDENADAS',
    'NAV        TR MAG DIST LÍMITES VER            LL               DCL        CTLU',
    '                                                         //ODD EVEN',
    '',
    ...body,
  ].join('\n');
}

// Q 802 tal como la publica el AIP: cada nombre en la línea de su coordenada.
const Q802 = [
  '                                      Q 802                                                 (1)',
  '           SIRAM              19°26\'19\'\' S 70°36\'5\'\' W',
  'RNAV 5 /   359° 33            FL 245         5                       SCDA ACCI',
  ' RNP 2*                       5500 FT',
  '           KIMUP              19°59\'25\'\' S 70°31\'59\'\' W',
  'RNAV 5 /   006° 38            FL 245         5                       SCDA ACCI',
  ' RNP 2*                       5500 FT',
  '           DADGI              20°37\'17\'\' S 70°32\'12\'\' W',
  'RMK: (1) GNSS o INS/IRS RQRD',
];

// B 560 como sale de una ruta convencional: los nombres se corren hacia arriba de su celda y no
// caen en la línea de su coordenada.
const B560 = [
  '                                    B 560',
  '         TOY VOR/DME          30°16\'35\'\' S 71°28\'25\'\' W',
  'CONV 117° 297° 20',
  '                              FL 245                                       ACCS',
  '                     TITKI                        5                      ACCS',
  'CONV 117° 297° 23                                                        ACCS',
  '                              FL 195                                       ACCS',
  '                    NIRNU',
  'CONV 117° 297° 16             30°25\'30\'\' S 71°7\'47\'\' W',
  '                     VANIL    FL 245',
  'CONV 117° 297° 10                                 5',
  '                    MIBAS     FL 195',
  '                              30°35\'33\'\' S 70°44\'22\'\' W',
  '                              30°42\'37\'\' S 70°27\'41\'\' W',
  '                              30°47\'0\'\' S 70°17\'30\'\' W',
  'RMK:',
];

describe('readEnr3Text y buildRoute', () => {
  it('lee una ruta RNAV y la valida contra la distancia de cada tramo', () => {
    const [raw] = readEnr3Text(page(Q802));
    const route = buildRoute(raw);
    assert.deepEqual(route.problems, []);
    assert.equal(route.designator, 'Q802');
    assert.equal(route.edition, '26 NOV 2026');
    assert.deepEqual(
      route.points.map((p) => p.ident),
      ['SIRAM', 'KIMUP', 'DADGI']
    );
    assert.deepEqual(route.points[0], { ident: 'SIRAM', kind: 'WAYPOINT', lat: -19.438611, lon: -70.601389 });
  });

  it('empareja por orden los nombres corridos de una ruta convencional', () => {
    const route = buildRoute(readEnr3Text(page(B560, 'ENR 3.1-1.B', '14 MAY 2026'))[0]);
    assert.deepEqual(route.problems, []);
    assert.deepEqual(
      route.points.map((p) => [p.ident, p.kind]),
      [
        ['TOY', 'VOR'],
        ['TITKI', 'WAYPOINT'],
        ['NIRNU', 'WAYPOINT'],
        ['VANIL', 'WAYPOINT'],
        ['MIBAS', 'WAYPOINT'],
      ]
    );
    // La coordenada de la línea de NIRNU es la de TITKI: la segunda de la ruta.
    assert.equal(route.points[1].lat, -30.425);
  });

  it('rechaza la ruta si una distancia no cuadra con las coordenadas', () => {
    const wrong = Q802.map((l) => l.replace('359° 33', '359° 60'));
    const route = buildRoute(readEnr3Text(page(wrong))[0]);
    assert.deepEqual(route.points, []);
    assert.match(route.problems[0], /SIRAM–KIMUP: publica 60 NM/);
  });

  it('rechaza la ruta si faltan coordenadas', () => {
    const route = buildRoute(readEnr3Text(page(Q802.filter((l) => !l.includes('DADGI'))))[0]);
    assert.match(route.problems[0], /puntos y 2 tramos/);
  });

  it('ignora las notas con nombres de puntos', () => {
    const body = [...Q802.slice(0, -1), '       (1) MRA BRADA FL 170 FAG VOR/DME', 'RMK: (1) GNSS'];
    assert.deepEqual(buildRoute(readEnr3Text(page(body))[0]).problems, []);
  });

  it('sigue una ruta en la página siguiente cuando repite el designador', () => {
    const first = Q802.slice(0, 6).concat('           DADGI              20°37\'17\'\' S 70°32\'12\'\' W', 'RMK:');
    const second = [
      '                                      Q 802 (CONTINUACIÓN)',
      '           DADGI              20°37\'17\'\' S 70°32\'12\'\' W',
      'RNAV 5 /   006° 43            FL 245         5                       SCDA ACCI',
      '           EDNIX              21°21\'16\'\' S 70°32\'27\'\' W',
      'RMK:',
    ];
    const routes = parseEnr3([`${page(first)}\f${page(second, 'ENR 3.2-2.Q')}`]);
    assert.equal(routes.length, 1);
    assert.deepEqual(routes[0].problems, []);
    assert.deepEqual(
      routes[0].points.map((p) => p.ident),
      ['SIRAM', 'KIMUP', 'DADGI', 'EDNIX']
    );
  });

  it('parte en segmentos una ruta que cruza territorio de otro Estado', () => {
    const body = [
      '                                      UL 670',
      '           UDOVI              45°15\'40\'\' S 71°54\'38\'\' W',
      'RNAV 5 159°         40        FL 450        5                       ACCM',
      '           BAL VOR/DME        45°54\'47\'\' S 71°42\'45\'\' W',
      '           TRAMO BTN BAL VOR/DME-EGOSA SE REALIZA EN TERRITORIO ARGENTINO',
      '           EGOSA              52°0\'0\'\' S 70°59\'42\'\' W',
      'RNAV 5 163° 342° 61           FL 450        5                       ACCN',
      '           NAS VOR/DME        53°0\'15\'\' S 70°51\'19\'\' W',
      '           TRAMO BTN NAS VOR/DME-USU VOR/DME SE REALIZA EN TERRITORIO ARGENTINO',
      '                                   USU VOR/DME*',
      'RNAV 5* * 272° 24*            FL 450*       5*                      ACCN',
      'RMK:',
    ];
    const route = buildRoute(readEnr3Text(page(body, 'ENR 3.2-11.UL'))[0]);
    assert.deepEqual(route.problems, []);
    assert.deepEqual(
      route.segments.map((s) => s.map((p) => p.ident)),
      [
        ['UDOVI', 'BAL'],
        ['EGOSA', 'NAS'],
      ]
    );
  });

  it('rechaza un designador publicado dos veces', () => {
    const routes = parseEnr3([page(Q802), page(Q802)]);
    assert.equal(routes.length, 2);
    assert.match(routes[0].problems[0], /dos veces/);
  });
});

const point = (ident, lat, lon, kind = 'WAYPOINT') => ({ ident, kind, lat, lon });
const route = (designator, points, segments = [points]) => ({
  designator,
  page: 'ENR 3.2-1.Q',
  edition: '26 NOV 2026',
  points,
  segments: segments.filter((s) => s.length > 1),
  problems: [],
});
const fix = (ident, lat, lon, extra = {}) => ({ ident, type: 'WAYPOINT', lat, lon, scope: 'ENR', ...extra });

const SIRAM = point('SIRAM', -19.438611, -70.601389);
const KIMUP = point('KIMUP', -19.990278, -70.533056);
const DADGI = point('DADGI', -20.621389, -70.536667);

describe('planEnr3Import', () => {
  it('completa la posición de un fix que no la tiene y crea los que faltan', () => {
    const plan = planEnr3Import(
      { fixes: [fix('SIRAM', null, null)], airways: [] },
      [route('Q802', [SIRAM, KIMUP])]
    );
    assert.deepEqual(plan.fixFills, [
      { ident: 'SIRAM', fields: { lat: -19.438611, lon: -70.601389, positionSource: 'aip' } },
    ]);
    assert.equal(plan.fixCreates.length, 1);
    assert.deepEqual(plan.fixCreates[0].record, {
      id: null,
      ident: 'KIMUP',
      name: 'KIMUP',
      type: 'WAYPOINT',
      lat: -19.990278,
      lon: -70.533056,
      elevationFt: null,
      scope: 'ENR',
      meaFt: null,
      mclFt: null,
      positionSource: 'aip',
      _source: 'AIP Chile ENR 3, Q802 (26 NOV 2026)',
    });
  });

  it('no pisa una posición: informa la que difiere y calla la que coincide', () => {
    const plan = planEnr3Import(
      { fixes: [fix('SIRAM', -19.45, -70.601389), fix('KIMUP', -19.990278, -70.533056)], airways: [] },
      [route('Q802', [SIRAM, KIMUP])]
    );
    assert.deepEqual(plan.fixFills, []);
    assert.deepEqual(plan.fixCreates, []);
    assert.deepEqual(plan.fixDifferences, [{ ident: 'SIRAM', message: 'posición a 0.7 NM de la del AIP (Q802)' }]);
  });

  it('crea una radioayuda como VOR e informa si la base la tiene con otro tipo', () => {
    const tbn = point('TBN', -32.918333, -70.837222, 'VOR');
    const plan = planEnr3Import(
      { fixes: [fix('TBN', -32.918333, -70.837222)], airways: [] },
      [route('T101', [tbn, point('OLMUE', -32.868889, -71.019722)])]
    );
    assert.match(plan.fixDifferences[0].message, /como VOR y la base lo tiene como WAYPOINT/);
  });

  it('no usa un punto que dos rutas publican en lugares distintos', () => {
    const moved = point('KIMUP', -20.5, -70.533056);
    const plan = planEnr3Import(
      { fixes: [], airways: [] },
      [route('Q802', [SIRAM, KIMUP]), route('Q900', [moved, DADGI])]
    );
    assert.ok(!plan.fixCreates.some((c) => c.ident === 'KIMUP'));
    assert.match(plan.fixDifferences.find((d) => d.ident === 'KIMUP').message, /Q802 y Q900/);
    assert.deepEqual(plan.airwayCreates, []);
  });

  it('junta la inferior y la superior con el mismo recorrido en un documento', () => {
    const plan = planEnr3Import(
      { fixes: [], airways: [] },
      [route('Q802', [SIRAM, KIMUP, DADGI]), route('UQ802', [SIRAM, KIMUP, DADGI])]
    );
    assert.deepEqual(plan.airwayCreates, [
      {
        ident: 'UQ802',
        record: {
          ident: 'UQ802',
          sourceIdent: 'U/Q802',
          levels: 'both',
          fixes: ['SIRAM', 'KIMUP', 'DADGI'],
          _source: 'AIP Chile ENR 3.2-1.Q (26 NOV 2026)',
        },
      },
    ]);
  });

  it('crea por separado la inferior y la superior con recorridos distintos', () => {
    const plan = planEnr3Import(
      { fixes: [], airways: [] },
      [route('Q802', [SIRAM, KIMUP]), route('UQ802', [SIRAM, KIMUP, DADGI])]
    );
    assert.deepEqual(
      plan.airwayCreates.map((c) => [c.ident, c.record.levels]),
      [
        ['Q802', 'lower'],
        ['UQ802', 'upper'],
      ]
    );
  });

  it('no toca una aerovía de la base: informa si su secuencia difiere', () => {
    const plan = planEnr3Import(
      {
        fixes: [],
        airways: [
          { ident: 'UQ802', levels: 'both', fixes: ['DADGI', 'KIMUP', 'SIRAM'] },
          { ident: 'B560', levels: 'lower', fixes: ['SIRAM', 'DADGI'] },
        ],
      },
      [route('Q802', [SIRAM, KIMUP, DADGI]), route('B560', [SIRAM, KIMUP, DADGI])]
    );
    assert.deepEqual(plan.airwayCreates, []);
    // UQ802 está en el sentido contrario, pero es la misma secuencia.
    assert.deepEqual(
      plan.airwayDifferences.map((d) => d.ident),
      ['B560']
    );
    assert.deepEqual(plan.airwayReplacements, [
      {
        ident: 'B560',
        existing: true,
        record: {
          ident: 'B560',
          sourceIdent: 'B560',
          levels: 'lower',
          fixes: ['SIRAM', 'KIMUP', 'DADGI'],
          _source: 'AIP Chile ENR 3.2-1.Q (26 NOV 2026)',
        },
      },
    ]);
  });

  it('separa una aerovía «ambos» de la base si el AIP publica dos recorridos', () => {
    const plan = planEnr3Import(
      { fixes: [], airways: [{ ident: 'UQ802', levels: 'both', fixes: ['SIRAM', 'KIMUP', 'DADGI'] }] },
      [route('Q802', [SIRAM, KIMUP]), route('UQ802', [SIRAM, KIMUP, DADGI])]
    );
    // La inferior no se crea sola: duplicaría el dibujo mientras la base la tenga en UQ802.
    assert.deepEqual(plan.airwayCreates, []);
    assert.deepEqual(
      plan.airwayReplacements.map((r) => [r.ident, r.existing, r.record.levels]),
      [
        ['Q802', false, 'lower'],
        ['UQ802', true, 'upper'],
      ]
    );
  });

  it('no reemplaza una «ambos» si el AIP solo publica la inferior', () => {
    const plan = planEnr3Import(
      { fixes: [], airways: [{ ident: 'UQ802', levels: 'both', fixes: ['SIRAM', 'DADGI'] }] },
      [route('Q802', [SIRAM, KIMUP, DADGI])]
    );
    assert.deepEqual(plan.airwayCreates, []);
    assert.deepEqual(plan.airwayReplacements, []);
    assert.match(plan.airwayDifferences[0].message, /solo publica Q802/);
  });

  it('deja fuera de la aerovía los puntos aislados por tramos de otro Estado', () => {
    const bal = point('BAL', -45.913056, -71.7125, 'VOR');
    const egosa = point('EGOSA', -52, -70.995);
    const nas = point('NAS', -53.004167, -70.855278, 'VOR');
    const plan = planEnr3Import({ fixes: [], airways: [] }, [route('G550', [bal, egosa, nas], [[bal], [egosa, nas]])]);
    assert.deepEqual(plan.airwayCreates[0].record.fixes, ['EGOSA', 'NAS']);
    assert.equal(plan.airwayCreates[0].record.segments, undefined);
    // BAL se crea igual como fix: es un punto publicado.
    assert.ok(plan.fixCreates.some((c) => c.ident === 'BAL'));
  });

  it('guarda los segmentos de una ruta interrumpida', () => {
    const egosa = point('EGOSA', -52, -70.995);
    const nas = point('NAS', -53.004167, -70.855278, 'VOR');
    const plan = planEnr3Import(
      { fixes: [], airways: [] },
      [route('UL670', [SIRAM, KIMUP, egosa, nas], [[SIRAM, KIMUP], [egosa, nas]])]
    );
    assert.deepEqual(plan.airwayCreates[0].record.segments, [
      ['SIRAM', 'KIMUP'],
      ['EGOSA', 'NAS'],
    ]);
    assert.deepEqual(plan.airwayCreates[0].record.fixes, ['SIRAM', 'KIMUP', 'EGOSA', 'NAS']);
  });

  it('informa las rutas que no pudo leer', () => {
    const broken = { ...route('G550', []), problems: ['14 nombres y 6 coordenadas'] };
    const plan = planEnr3Import({ fixes: [], airways: [] }, [broken]);
    assert.deepEqual(plan.unreadable, [{ designator: 'G550', page: 'ENR 3.2-1.Q', problems: ['14 nombres y 6 coordenadas'] }]);
  });
});
