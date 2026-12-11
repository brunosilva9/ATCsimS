/**
 * map-pack.mjs — funciones puras para armar los datos estáticos del mapa (N-20): recorte y
 * simplificación de geometrías de Natural Earth, y la elevación de Chile en teselas PNG de un
 * canal. La descarga y la escritura de archivos están en build-map-pack.mjs.
 *
 * El mapa no descarga nada al moverse: todo lo que dibuja de fondo viaja en unos pocos archivos de
 * apps/web/public/map/, que se bajan una vez.
 */

import zlib from 'node:zlib';

/**
 * Rectángulo de detalle: Chile con sus islas del Pacífico (Isla de Pascua), los países vecinos y
 * el norte de la península Antártica (Isla Rey Jorge, IRJ). [oeste, sur, este, norte].
 */
export const REGION = [-112, -63, -50, -10];

/** Escalón de la elevación en las teselas de un canal: 255 × 30 m = 7650 m, sobre el Ojos del Salado. */
export const ELEVATION_STEP_M = 30;

const round = (n, decimals) => {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
};

// ---------------------------------------------------------------------------------- geometría

/** Distancia al cuadrado de p al segmento ab, en grados: basta para comparar con la tolerancia. */
function segmentDistance2(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  const x = a[0] + t * dx - p[0];
  const y = a[1] + t * dy - p[1];
  return x * x + y * y;
}

/** Douglas-Peucker sin recursión: una costa de fiordos tiene decenas de miles de puntos. */
export function simplifyLine(points, tolerance) {
  if (points.length <= 2) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  const tol2 = tolerance * tolerance;
  while (stack.length > 0) {
    const [first, last] = stack.pop();
    let max = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = segmentDistance2(points[i], points[first], points[last]);
      if (d > max) {
        max = d;
        index = i;
      }
    }
    if (index !== -1 && max > tol2) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/**
 * Un anillo simplificado y redondeado, o null si queda sin superficie (una isla menor que la
 * tolerancia). El anillo se cierra: el último punto repite el primero, como pide GeoJSON.
 */
export function simplifyRing(ring, tolerance, decimals) {
  const open = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring;
  if (open.length < 3) return null;
  // Se parte en dos mitades para que Douglas-Peucker no colapse el anillo entre extremos iguales.
  const mid = Math.floor(open.length / 2);
  const a = simplifyLine(open.slice(0, mid + 1), tolerance);
  const b = simplifyLine([...open.slice(mid), open[0]], tolerance);
  const points = [];
  for (const p of [...a, ...b.slice(1)]) {
    const q = [round(p[0], decimals), round(p[1], decimals)];
    const last = points.at(-1);
    if (last === undefined || last[0] !== q[0] || last[1] !== q[1]) points.push(q);
  }
  if (points.length < 4) return null;
  if (points[0][0] !== points.at(-1)[0] || points[0][1] !== points.at(-1)[1]) points.push(points[0]);
  return points.length >= 4 ? points : null;
}

/**
 * Sutherland-Hodgman contra un rectángulo [oeste, sur, este, norte]. El resultado es un solo
 * anillo: si el polígono entra y sale del rectángulo, quedan bordes sobre el rectángulo de área
 * nula, que en un relleno no se ven (los límites se dibujan con otras líneas, no con el contorno).
 */
export function clipRing(ring, [w, s, e, n]) {
  const edges = [
    [(p) => p[0] >= w, (a, b) => intersectX(a, b, w)],
    [(p) => p[0] <= e, (a, b) => intersectX(a, b, e)],
    [(p) => p[1] >= s, (a, b) => intersectY(a, b, s)],
    [(p) => p[1] <= n, (a, b) => intersectY(a, b, n)],
  ];
  let output = ring.length > 1 && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1] ? ring.slice(0, -1) : ring;
  for (const [inside, cut] of edges) {
    if (output.length === 0) break;
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i++) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      if (inside(current)) {
        if (!inside(previous)) output.push(cut(previous, current));
        output.push(current);
      } else if (inside(previous)) {
        output.push(cut(previous, current));
      }
    }
  }
  if (output.length < 3) return null;
  return [...output, output[0]];
}

function intersectX(a, b, x) {
  const t = (x - a[0]) / (b[0] - a[0]);
  return [x, a[1] + t * (b[1] - a[1])];
}

function intersectY(a, b, y) {
  const t = (y - a[1]) / (b[1] - a[1]);
  return [a[0] + t * (b[0] - a[0]), y];
}

/** Los cuatro rectángulos que rodean a `rect` y cubren el resto del mundo, sin superponerse. */
export function complementOf([w, s, e, n]) {
  return [
    [-180, -90, w, 90],
    [e, -90, 180, 90],
    [w, -90, e, s],
    [w, n, e, 90],
  ];
}

/** Las partes de una línea dentro de `rect` (Liang-Barsky por segmento). */
export function clipLine(line, [w, s, e, n]) {
  const parts = [];
  let current = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const segment = clipSegment(line[i], line[i + 1], [w, s, e, n]);
    if (segment === null) {
      if (current.length > 1) parts.push(current);
      current = [];
      continue;
    }
    const [a, b] = segment;
    const last = current.at(-1);
    if (last === undefined || last[0] !== a[0] || last[1] !== a[1]) {
      if (current.length > 1) parts.push(current);
      current = [a];
    }
    current.push(b);
  }
  if (current.length > 1) parts.push(current);
  return parts;
}

function clipSegment(a, b, [w, s, e, n]) {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  for (const [p, q] of [
    [-dx, a[0] - w],
    [dx, e - a[0]],
    [-dy, a[1] - s],
    [dy, n - a[1]],
  ]) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  const at = (t) => (t === 0 ? a : t === 1 ? b : [a[0] + t * dx, a[1] + t * dy]);
  return [at(t0), at(t1)];
}

/** Polígonos (o multipolígonos) de GeoJSON como lista de anillos exteriores con sus huecos. */
function polygonsOf(geometry) {
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function linesOf(geometry) {
  if (geometry.type === 'LineString') return [geometry.coordinates];
  if (geometry.type === 'MultiLineString') return geometry.coordinates;
  return [];
}

/**
 * Rellenos de tierra o de lagos recortados a uno o varios rectángulos, simplificados y
 * redondeados. Devuelve un MultiPolygon: el mapa no necesita distinguir los polígonos.
 */
export function clipPolygons(features, rects, { tolerance, decimals }) {
  const polygons = [];
  for (const feature of features) {
    for (const polygon of polygonsOf(feature.geometry)) {
      for (const rect of rects) {
        const rings = [];
        for (const [i, ring] of polygon.entries()) {
          const clipped = clipRing(ring, rect);
          const simple = clipped === null ? null : simplifyRing(clipped, tolerance, decimals);
          if (simple === null) {
            if (i === 0) break;
            continue;
          }
          rings.push(simple);
        }
        if (rings.length > 0) polygons.push(rings);
      }
    }
  }
  return { type: 'MultiPolygon', coordinates: polygons };
}

/** Líneas (límites entre países) recortadas a uno o varios rectángulos y simplificadas. */
export function clipLines(features, rects, { tolerance, decimals }) {
  const lines = [];
  for (const feature of features) {
    for (const line of linesOf(feature.geometry)) {
      for (const rect of rects) {
        for (const part of clipLine(line, rect)) {
          const simple = simplifyLine(part, tolerance).map((p) => [round(p[0], decimals), round(p[1], decimals)]);
          if (simple.length > 1) lines.push(simple);
        }
      }
    }
  }
  return { type: 'MultiLineString', coordinates: lines };
}

// ---------------------------------------------------------------------------------- puntos

/** Natural Earth escribe a mano algunos nombres; estos vienen con errores de tipeo. */
const NAME_FIXES = { 'Volcaán Villarrica': 'Volcán Villarrica' };
/**
 * Puntos de Natural Earth que no son una cumbre: «Serrania de Santiago» rotula una sierra con
 * 1555 m, y junto a SCEL haría creer que ese es el relieve del TMA.
 */
const NOT_A_PEAK = new Set(['Serrania de Santiago']);

/**
 * Ciudades de Natural Earth dentro de `rect`: todas las de `country` y, de los demás países, solo
 * las capitales. Llevan su rango para rotularlas por importancia según el zoom: 1 una capital
 * nacional, 2 una regional y 3 el resto.
 */
export function cityFeatures(features, rect, country) {
  const [w, s, e, n] = rect;
  const rankOf = (featurecla) =>
    featurecla === 'Admin-0 capital' ? 1 : /Admin-1 capital|Admin-0 capital alt/.test(featurecla) ? 2 : 3;
  return features
    .filter((f) => {
      const [x, y] = f.geometry.coordinates;
      const inside = x >= w && x <= e && y >= s && y <= n;
      return inside && (f.properties.adm0_a3 === country || rankOf(f.properties.featurecla) === 1);
    })
    .map((f) => {
      const p = f.properties;
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: f.geometry.coordinates.map((c) => round(c, 3)) },
        properties: { name: p.name, rank: rankOf(p.featurecla), population: p.pop_max ?? 0 },
      };
    })
    .sort((a, b) => a.properties.rank - b.properties.rank || b.properties.population - a.properties.population);
}

/** Cumbres con nombre dentro de `rect`, con su elevación en pies (la unidad del controlador). */
export function peakFeatures(features, rect) {
  const [w, s, e, n] = rect;
  return features
    .filter((f) => {
      const [x, y] = f.geometry.coordinates;
      const { featurecla, name } = f.properties;
      return featurecla === 'mountain' && name && !NOT_A_PEAK.has(name) && x >= w && x <= e && y >= s && y <= n;
    })
    .map((f) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: f.geometry.coordinates.map((c) => round(c, 3)) },
      properties: {
        name: NAME_FIXES[f.properties.name] ?? f.properties.name,
        elevationFt: Math.round(f.properties.elevation * 3.28084),
      },
    }))
    .sort((a, b) => b.properties.elevationFt - a.properties.elevationFt);
}

// ---------------------------------------------------------------------------------- elevación

/** Teselas (z, x, y) del esquema XYZ que cubren `rect` en el zoom z. */
export function tilesCovering([w, s, e, n], z) {
  const count = 2 ** z;
  const tx = (lon) => Math.min(count - 1, Math.floor(((lon + 180) / 360) * count));
  const ty = (lat) => {
    const r = (lat * Math.PI) / 180;
    return Math.min(count - 1, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * count));
  };
  const tiles = [];
  for (let x = tx(w); x <= tx(e); x++) for (let y = ty(n); y <= ty(s); y++) tiles.push({ z, x, y });
  return tiles;
}

/**
 * Elevación terrarium (R·256 + G + B/256 − 32768 m) a un canal: metros ÷ 30, con el mar y lo que
 * está bajo el nivel del mar en 0, para que el mapa los deje sin relieve ni color.
 */
export function terrariumToSteps(rgb, pixels) {
  const out = new Uint8Array(pixels);
  for (let i = 0; i < pixels; i++) {
    const meters = rgb[i * 3] * 256 + rgb[i * 3 + 1] + rgb[i * 3 + 2] / 256 - 32768;
    out[i] = meters <= 0 ? 0 : Math.min(255, Math.round(meters / ELEVATION_STEP_M));
  }
  return out;
}

// PNG mínimo: lo justo para leer las teselas terrarium (RGB de 8 bits, sin entrelazado) y escribir
// las de un canal. Evita sumar una dependencia nativa al repositorio por una tarea de datos.

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Decodifica un PNG gris, RGB o RGBA de 8 bits sin entrelazado. Devuelve los píxeles en RGB. */
export function decodePng(buffer) {
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('No es un PNG');
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const [depth, color, , , interlace] = [data[8], data[9], data[10], data[11], data[12]];
      const byColor = { 0: 1, 2: 3, 6: 4 };
      if (depth !== 8 || interlace !== 0 || !(color in byColor)) {
        throw new Error(`PNG no admitido: profundidad ${depth}, color ${color}, entrelazado ${interlace}`);
      }
      channels = byColor[color];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? pixels[y * stride + i - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + i] : 0;
      const c = y > 0 && i >= channels ? pixels[(y - 1) * stride + i - channels] : 0;
      const value = [line[i], line[i] + a, line[i] + b, line[i] + ((a + b) >> 1), line[i] + paeth(a, b, c)][filter];
      if (value === undefined) throw new Error(`Filtro PNG desconocido: ${filter}`);
      pixels[y * stride + i] = value & 0xff;
    }
  }
  if (channels === 3) return { width, height, rgb: pixels };
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    if (channels === 1) rgb.fill(pixels[i], i * 3, i * 3 + 3);
    else pixels.copy(rgb, i * 3, i * 4, i * 4 + 3);
  }
  return { width, height, rgb };
}

function crc32(buffer) {
  let crc = -1;
  for (const byte of buffer) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** Codifica un PNG en escala de grises de 8 bits, con el filtro que menos ocupa en cada fila. */
export function encodeGrayPng(gray, width, height) {
  const rows = [];
  for (let y = 0; y < height; y++) {
    const line = gray.subarray(y * width, (y + 1) * width);
    const up = y > 0 ? gray.subarray((y - 1) * width, y * width) : new Uint8Array(width);
    const candidates = [0, 1, 2, 4].map((filter) => {
      const out = Buffer.alloc(width + 1);
      out[0] = filter;
      for (let i = 0; i < width; i++) {
        const a = i > 0 ? line[i - 1] : 0;
        const b = up[i];
        const c = i > 0 ? up[i - 1] : 0;
        const predictor = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : paeth(a, b, c);
        out[i + 1] = (line[i] - predictor) & 0xff;
      }
      return out;
    });
    // Heurística habitual: la fila con la menor suma de diferencias con signo se comprime mejor.
    const cost = (row) => row.subarray(1).reduce((sum, v) => sum + (v < 128 ? v : 256 - v), 0);
    rows.push(candidates.reduce((best, row) => (cost(row) < cost(best) ? row : best)));
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 0;
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Empaqueta teselas en un solo archivo: 4 bytes con el largo del índice, el índice en JSON
 * ({ "z/x/y": [inicio, largo] }) y los PNG uno tras otro. El mapa lo baja una vez y sirve cada
 * tesela desde memoria. La entrada `empty` es una tesela de mar, para las que no se guardaron.
 */
export function packTiles(tiles, size = 256) {
  const index = {};
  const bodies = [];
  let offset = 0;
  const all = [...tiles, { key: 'empty', png: encodeGrayPng(new Uint8Array(size * size), size, size) }];
  for (const { key, z, x, y, png } of all) {
    index[key ?? `${z}/${x}/${y}`] = [offset, png.length];
    bodies.push(png);
    offset += png.length;
  }
  const json = Buffer.from(JSON.stringify(index));
  const head = Buffer.alloc(4);
  head.writeUInt32BE(json.length, 0);
  return Buffer.concat([head, json, ...bodies]);
}
