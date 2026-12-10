/**
 * ourairports.mjs — lo que no toca Firestore del importador de aeródromos (N-05): leer el CSV de
 * OurAirports y decidir qué se agrega a la colección `aerodromes`. Lo usa
 * import-ourairports.mjs y lo prueban tools/test/ourairports.test.mjs.
 *
 * Reglas (PLAN_MAPA.md §10, decididas el 9 de diciembre de 2026):
 *  - Se crean los aeródromos del país con código OACI, sin helipuertos ni cerrados.
 *  - Un registro que ya existe solo se completa: un campo con valor no se pisa nunca, aunque
 *    OurAirports diga otra cosa. La diferencia se informa para revisarla en /admin.
 *  - La posición y la elevación llevan `positionSource: 'ourairports'`: OurAirports no garantiza
 *    exactitud, y la marca dice qué registros contrastar con el AIP.
 */

/** Las descargas de OurAirports (https://ourairports.com/data/), de dominio público. */
export const OURAIRPORTS_URL = 'https://davidmegginson.github.io/ourairports-data/airports.csv';

/** Tipo de OurAirports → `AerodromeType` de core. Los que no están aquí (closed, balloonport) no se usan. */
export const AERODROME_TYPES = {
  large_airport: 'large',
  medium_airport: 'medium',
  small_airport: 'small',
  heliport: 'heliport',
  seaplane_base: 'seaplane',
};

/** Los que se crean como registro nuevo: un helipuerto no es origen ni destino de un ejercicio APP/ACC. */
const CREATED_TYPES = new Set(['large', 'medium', 'small']);

/** Más que esto entre la posición guardada y la de OurAirports se informa como diferencia. */
export const POSITION_TOLERANCE_NM = 1;
export const ELEVATION_TOLERANCE_FT = 50;

/** CSV según RFC 4180: comillas dobles, comillas escapadas y saltos de línea dentro de un campo. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows;
  if (header === undefined) return [];
  return body
    .filter((r) => r.length > 1 || r[0] !== '')
    .map((r) => Object.fromEntries(header.map((name, k) => [name, r[k] ?? ''])));
}

const round6 = (n) => Math.round(n * 1e6) / 1e6;

/** Los campos que OurAirports puede dar a un registro de `aerodromes`, sin los vacíos. */
export function fieldsFromRow(row) {
  const fields = { name: row.name, country: row.iso_country };
  const type = AERODROME_TYPES[row.type];
  if (type !== undefined) fields.type = type;
  if (row.iata_code !== '') fields.iata = row.iata_code;
  const lat = Number.parseFloat(row.latitude_deg);
  const lon = Number.parseFloat(row.longitude_deg);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    fields.lat = round6(lat);
    fields.lon = round6(lon);
  }
  const elevation = Number.parseInt(row.elevation_ft, 10);
  if (Number.isFinite(elevation)) fields.elevationFt = elevation;
  return fields;
}

const absent = (v) => v === null || v === undefined || v === '';
const hasPosition = (r) => typeof r.lat === 'number' && typeof r.lon === 'number';

/** Distancia ortodrómica en NM, sobre la misma esfera que `distanceNm` de core. */
function distanceNm(a, b) {
  const R = 3440.065;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Busca un código OACI en el CSV. El código va en `icao_code`; `ident` es el código local cuando
 * el aeródromo no tiene OACI (CL-0012) y `gps_code` lo repite en filas antiguas.
 */
export function indexRows(rows) {
  const byCode = new Map();
  for (const key of ['gps_code', 'ident', 'icao_code']) {
    for (const row of rows) if (row[key] !== '') byCode.set(row[key], row);
  }
  return byCode;
}

/**
 * El plan de importación: qué completar en los registros existentes, qué crear y qué revisar.
 *
 * @param existing registros de `aerodromes` tal como están en Firestore
 * @param rows filas del CSV de OurAirports
 * @param country ISO 3166-1 alfa-2 de los aeródromos que se crean
 */
export function planAerodromeImport(existing, rows, country) {
  const index = indexRows(rows);
  const known = new Set(existing.map((a) => a.icao));
  const fills = [];
  const differences = [];
  const unmatched = [];

  for (const aerodrome of existing) {
    const row = index.get(aerodrome.icao);
    if (row === undefined) {
      unmatched.push(aerodrome.icao);
      continue;
    }
    const source = fieldsFromRow(row);
    const fields = {};
    // El nombre de un registro existente no se completa: queda en null hasta que alguien lo
    // confirme (AdminSchema.ts), y el de OurAirports viene en inglés.
    for (const key of ['iata', 'country', 'type']) {
      if (absent(aerodrome[key]) && source[key] !== undefined) fields[key] = source[key];
    }
    // La posición va entera o no va: completar una latitud suelta con la longitud de otra fuente
    // daría un punto que no publica nadie.
    const partial = !hasPosition(aerodrome) && (!absent(aerodrome.lat) || !absent(aerodrome.lon));
    if (partial) {
      differences.push({ icao: aerodrome.icao, message: 'posición a medias: se completa en /admin' });
    } else if (!hasPosition(aerodrome) && source.lat !== undefined) {
      fields.lat = source.lat;
      fields.lon = source.lon;
      if (absent(aerodrome.positionSource)) fields.positionSource = 'ourairports';
    } else if (hasPosition(aerodrome) && source.lat !== undefined) {
      const gap = distanceNm(aerodrome, source);
      if (gap > POSITION_TOLERANCE_NM) {
        differences.push({ icao: aerodrome.icao, message: `posición a ${gap.toFixed(1)} NM de la de OurAirports` });
      }
    }
    // La elevación sigue a la posición: `positionSource` cubre las dos.
    const elevationFromHere = fields.lat !== undefined || aerodrome.positionSource === 'ourairports';
    if (absent(aerodrome.elevationFt) && elevationFromHere && source.elevationFt !== undefined) {
      fields.elevationFt = source.elevationFt;
    } else if (!absent(aerodrome.elevationFt) && source.elevationFt !== undefined) {
      const gap = Math.abs(aerodrome.elevationFt - source.elevationFt);
      if (gap > ELEVATION_TOLERANCE_FT) {
        differences.push({ icao: aerodrome.icao, message: `elevación a ${gap} ft de la de OurAirports` });
      }
    }
    if (Object.keys(fields).length > 0) fills.push({ icao: aerodrome.icao, fields });
  }

  const creates = [];
  for (const row of rows) {
    if (row.iso_country !== country || row.icao_code === '' || known.has(row.icao_code)) continue;
    const fields = fieldsFromRow(row);
    if (!CREATED_TYPES.has(fields.type) || fields.lat === undefined) continue;
    known.add(row.icao_code);
    creates.push({ icao: row.icao_code, record: { icao: row.icao_code, ...fields, positionSource: 'ourairports' } });
  }
  creates.sort((a, b) => a.icao.localeCompare(b.icao));

  return { fills, creates, differences, unmatched };
}
