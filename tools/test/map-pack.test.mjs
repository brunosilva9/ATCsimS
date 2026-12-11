// Pruebas de los datos de fondo del mapa (N-20). Corren con `node --test tools/test/`, dentro de
// `npm test`.

import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { describe, it } from 'node:test';

import {
  ELEVATION_STEP_M,
  cityFeatures,
  clipLine,
  clipLines,
  clipPolygons,
  clipRing,
  complementOf,
  decodePng,
  encodeGrayPng,
  packTiles,
  peakFeatures,
  simplifyLine,
  simplifyRing,
  terrariumToSteps,
  tilesCovering,
} from '../map-pack.mjs';

const square = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
  [0, 0],
];

describe('simplificación', () => {
  it('quita los puntos que se apartan menos que la tolerancia', () => {
    const line = [
      [0, 0],
      [1, 0.001],
      [2, 0],
      [3, 1],
    ];
    assert.deepEqual(simplifyLine(line, 0.01), [
      [0, 0],
      [2, 0],
      [3, 1],
    ]);
  });

  it('cierra el anillo y descarta una isla menor que la tolerancia', () => {
    const ring = simplifyRing(square, 0.01, 3);
    assert.deepEqual(ring.at(0), ring.at(-1));
    assert.equal(ring.length, 5);
    assert.equal(simplifyRing([[0, 0], [0.001, 0], [0.001, 0.001], [0, 0]], 0.01, 3), null);
  });
});

describe('recorte', () => {
  it('recorta un polígono a un rectángulo', () => {
    const clipped = clipRing(square, [5, 5, 20, 20]);
    const xs = clipped.map((p) => p[0]);
    const ys = clipped.map((p) => p[1]);
    assert.equal(Math.min(...xs), 5);
    assert.equal(Math.max(...xs), 10);
    assert.equal(Math.min(...ys), 5);
    assert.deepEqual(clipped.at(0), clipped.at(-1));
  });

  it('descarta un polígono fuera del rectángulo', () => {
    assert.equal(clipRing(square, [20, 20, 30, 30]), null);
  });

  it('los cuatro rectángulos del complemento no tocan la región', () => {
    const region = [-112, -63, -50, -10];
    const multi = clipPolygons([{ geometry: { type: 'Polygon', coordinates: [[[-120, -20], [-40, -20], [-40, -15], [-120, -15], [-120, -20]]] } }], complementOf(region), {
      tolerance: 0,
      decimals: 3,
    });
    // La franja cruza la región: quedan sus dos extremos, al oeste y al este.
    assert.equal(multi.coordinates.length, 2);
    for (const [ring] of multi.coordinates) {
      for (const [x] of ring) assert.ok(x <= -112 || x >= -50);
    }
  });

  it('corta una línea en las partes dentro del rectángulo', () => {
    const parts = clipLine(
      [
        [-5, 5],
        [15, 5],
        [15, 15],
      ],
      [0, 0, 10, 10]
    );
    assert.deepEqual(parts, [
      [
        [0, 5],
        [10, 5],
      ],
    ]);
  });

  it('recorta y simplifica límites como MultiLineString', () => {
    const lines = clipLines([{ geometry: { type: 'LineString', coordinates: [[-5, 5], [15, 5]] } }], [[0, 0, 10, 10]], {
      tolerance: 0.01,
      decimals: 2,
    });
    assert.deepEqual(lines, { type: 'MultiLineString', coordinates: [[[0, 5], [10, 5]]] });
  });
});

describe('ciudades y cumbres', () => {
  const place = (name, featurecla, country, lon = -70, lat = -33, pop = 1000) => ({
    geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: { name, featurecla, adm0_a3: country, pop_max: pop },
  });

  it('toma las ciudades del país y solo las capitales de los vecinos, por rango', () => {
    const cities = cityFeatures(
      [
        place('Rancagua', 'Admin-1 capital', 'CHL'),
        place('Santiago', 'Admin-0 capital', 'CHL'),
        place('Talagante', 'Populated place', 'CHL'),
        place('Mendoza', 'Admin-1 capital', 'ARG', -68.8, -32.9),
        place('Buenos Aires', 'Admin-0 capital', 'ARG', -58.4, -34.6),
        place('Madrid', 'Admin-0 capital', 'ESP', -3.7, 40.4),
      ],
      [-112, -63, -50, -10],
      'CHL'
    );
    assert.deepEqual(
      cities.map((c) => [c.properties.name, c.properties.rank]),
      [
        ['Santiago', 1],
        ['Buenos Aires', 1],
        ['Rancagua', 2],
        ['Talagante', 3],
      ]
    );
  });

  it('da las cumbres en pies, corrige nombres y deja fuera lo que no es cumbre', () => {
    const point = (name, elevation, featurecla = 'mountain') => ({
      geometry: { type: 'Point', coordinates: [-70, -32.65] },
      properties: { name, elevation, featurecla },
    });
    const peaks = peakFeatures(
      [
        point('Cerro Aconcagua', 6959),
        point('Volcaán Villarrica', 2847),
        point('Serrania de Santiago', 1555),
        point(null, 1520, 'spot elevation'),
      ],
      [-112, -63, -50, -10]
    );
    assert.deepEqual(
      peaks.map((p) => [p.properties.name, p.properties.elevationFt]),
      [
        ['Cerro Aconcagua', 22831],
        ['Volcán Villarrica', 9341],
      ]
    );
  });
});

describe('elevación', () => {
  it('cubre la región con las teselas de cada zoom', () => {
    assert.deepEqual(tilesCovering([-76.5, -56.5, -66, -17.2], 3), [
      { z: 3, x: 2, y: 4 },
      { z: 3, x: 2, y: 5 },
    ]);
  });

  it('pasa terrarium a escalones de 30 m, con el mar en cero', () => {
    const meters = (m) => {
      const v = m + 32768;
      return [Math.floor(v / 256), Math.floor(v % 256), Math.round((v % 1) * 256)];
    };
    const rgb = Uint8Array.from([...meters(-20), ...meters(0), ...meters(45), ...meters(6960), ...meters(9000)]);
    assert.deepEqual([...terrariumToSteps(rgb, 5)], [0, 0, 2, Math.round(6960 / ELEVATION_STEP_M), 255]);
  });

  it('escribe un PNG gris que se vuelve a leer igual', () => {
    const gray = Uint8Array.from({ length: 16 * 16 }, (_, i) => (i * 7) % 256);
    const { width, height, rgb } = decodePng(encodeGrayPng(gray, 16, 16));
    assert.equal(width, 16);
    assert.equal(height, 16);
    for (let i = 0; i < gray.length; i++) assert.equal(rgb[i * 3], gray[i]);
  });

  it('lee un PNG RGB sin filtro', () => {
    const raw = Buffer.from([0, 1, 2, 3, 4, 5, 6]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(2, 0);
    ihdr.writeUInt32BE(1, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const chunk = (type, data) => {
      const head = Buffer.alloc(8);
      head.writeUInt32BE(data.length, 0);
      head.write(type, 4, 'ascii');
      return Buffer.concat([head, data, Buffer.alloc(4)]);
    };
    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', zlib.deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    assert.deepEqual([...decodePng(png).rgb], [1, 2, 3, 4, 5, 6]);
  });

  it('empaqueta las teselas con su índice y una de mar', () => {
    const a = Buffer.from([1, 2, 3]);
    const pack = packTiles([{ z: 3, x: 2, y: 4, png: a }], 4);
    const indexLength = pack.readUInt32BE(0);
    const index = JSON.parse(pack.subarray(4, 4 + indexLength).toString());
    assert.deepEqual(index['3/2/4'], [0, 3]);
    assert.deepEqual([...pack.subarray(4 + indexLength, 4 + indexLength + 3)], [1, 2, 3]);
    const [offset, length] = index.empty;
    const empty = decodePng(pack.subarray(4 + indexLength + offset, 4 + indexLength + offset + length));
    assert.equal(empty.width, 4);
    assert.ok(empty.rgb.every((v) => v === 0));
  });
});
