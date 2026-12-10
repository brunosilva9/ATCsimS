/**
 * ourairports.mjs — lo que no toca Firestore del importador de OurAirports: leer sus CSV y decidir
 * qué se completa en `aerodromes` (N-05), en los umbrales de `runways` y en las radioayudas de
 * `fixes` (N-13). Lo usa import-ourairports.mjs y lo prueban tools/test/ourairports.test.mjs.
 *
 * Reglas (PLAN_MAPA.md §10, decididas el 9 y el 10 de diciembre de 2026):
 *  - Se crean los aeródromos del país con código OACI, sin helipuertos ni cerrados. Pistas y
 *    radioayudas no se crean: solo se completan las que ya están en la base.
 *  - Un registro que ya existe solo se completa: un campo con valor no se pisa nunca, aunque
 *    OurAirports diga otra cosa. La diferencia se informa para revisarla en /admin.
 *  - La posición y la elevación llevan `positionSource: 'ourairports'`, y la declinación de un
 *    VOR, `stationDeclinationSource: 'ourairports'`: OurAirports no garantiza exactitud, y la
 *    marca dice qué registros contrastar con el AIP.
 */

/** Las descargas de OurAirports (https://ourairports.com/data/), de dominio público. */
export const OURAIRPORTS_BASE_URL = 'https://davidmegginson.github.io/ourairports-data';

/** El archivo de OurAirports de cada conjunto que importa la herramienta. */
export const OURAIRPORTS_FILES = {
  aerodromes: 'airports.csv',
  runways: 'runways.csv',
  navaids: 'navaids.csv',
};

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

/**
 * Más que esto entre el valor guardado y el de OurAirports se informa como diferencia. El de un
 * aeródromo es amplio porque su punto de referencia puede estar en cualquier parte del campo; el
 * de una radioayuda es el mismo con que la revisión de integridad compara un punto DME, y el de
 * un umbral, unos 90 m.
 */
export const POSITION_TOLERANCE_NM = 1;
export const NAVAID_TOLERANCE_NM = 0.5;
export const THRESHOLD_TOLERANCE_NM = 0.05;
export const ELEVATION_TOLERANCE_FT = 50;
export const DECLINATION_TOLERANCE_DEG = 1;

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
  return { ...fields, ...positionFromRow(row, '') };
}

const absent = (v) => v === null || v === undefined || v === '';

/** Distancia ortodrómica en NM, sobre la misma esfera que `distanceNm` de core. */
function distanceNm(a, b) {
  const R = 3440.065;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Dónde guarda cada colección la posición y la elevación que trae OurAirports. */
const POSITION_KEYS = { lat: 'lat', lon: 'lon', elevation: 'elevationFt', what: 'posición' };
const THRESHOLD_KEYS = {
  lat: 'thresholdLat',
  lon: 'thresholdLon',
  elevation: 'thresholdElevationFt',
  what: 'posición del umbral',
};

/**
 * Lo que OurAirports completa de la posición y la elevación de un registro, y lo que hay que
 * revisar. Las mismas reglas para aeródromos, umbrales y radioayudas:
 *  - La posición va entera o no va: completar una latitud suelta con la longitud de otra fuente
 *    daría un punto que no publica nadie.
 *  - La elevación sigue a la posición, porque `positionSource` cubre las dos: una posición de otra
 *    fuente no recibe la elevación de OurAirports.
 *
 * @param source `{ lat, lon, elevationFt }` de OurAirports, sin los que no trae
 */
function fillPosition(record, source, keys, toleranceNm) {
  const fields = {};
  const notes = [];
  const stored = { lat: record[keys.lat], lon: record[keys.lon] };
  const placed = typeof stored.lat === 'number' && typeof stored.lon === 'number';
  if (!placed && (!absent(stored.lat) || !absent(stored.lon))) {
    notes.push(`${keys.what} a medias: se completa en /admin`);
  } else if (!placed && source.lat !== undefined) {
    fields[keys.lat] = source.lat;
    fields[keys.lon] = source.lon;
    if (absent(record.positionSource)) fields.positionSource = 'ourairports';
  } else if (placed && source.lat !== undefined) {
    const gap = distanceNm(stored, source);
    if (gap > toleranceNm) {
      notes.push(`${keys.what} a ${gap.toFixed(gap < 1 ? 2 : 1)} NM de la de OurAirports`);
    }
  }
  const elevationFromHere = fields[keys.lat] !== undefined || record.positionSource === 'ourairports';
  const elevation = record[keys.elevation];
  if (absent(elevation) && elevationFromHere && source.elevationFt !== undefined) {
    fields[keys.elevation] = source.elevationFt;
  } else if (!absent(elevation) && source.elevationFt !== undefined) {
    const gap = Math.abs(elevation - source.elevationFt);
    if (gap > ELEVATION_TOLERANCE_FT) notes.push(`elevación a ${gap} ft de la de OurAirports`);
  }
  return { fields, notes };
}

/** Latitud, longitud y elevación de una fila, con los prefijos de columna de cada CSV. */
function positionFromRow(row, prefix) {
  const out = {};
  const lat = Number.parseFloat(row[`${prefix}latitude_deg`]);
  const lon = Number.parseFloat(row[`${prefix}longitude_deg`]);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    out.lat = round6(lat);
    out.lon = round6(lon);
  }
  const elevation = Number.parseInt(row[`${prefix}elevation_ft`], 10);
  if (Number.isFinite(elevation)) out.elevationFt = elevation;
  return out;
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
    const placed = fillPosition(aerodrome, source, POSITION_KEYS, POSITION_TOLERANCE_NM);
    Object.assign(fields, placed.fields);
    for (const message of placed.notes) differences.push({ icao: aerodrome.icao, message });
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

// ------------------------------------------------------------------ umbrales de pista (N-13)

/**
 * Los dos extremos de cada pista abierta de OurAirports, por aeródromo y designador
 * («SCEL 17L»). `displacedFt` es el umbral desplazado de ese extremo.
 */
export function runwayEnds(rows) {
  const ends = new Map();
  for (const row of rows) {
    if (row.closed === '1') continue;
    for (const side of ['le', 'he']) {
      const ident = row[`${side}_ident`];
      if (ident === '') continue;
      const displacedFt = Number.parseInt(row[`${side}_displaced_threshold_ft`], 10);
      ends.set(`${row.airport_ident} ${ident}`, {
        ...positionFromRow(row, `${side}_`),
        displacedFt: Number.isFinite(displacedFt) ? displacedFt : 0,
      });
    }
  }
  return ends;
}

/**
 * El plan para los umbrales de `runways`: un documento por sentido de pista (17L, 35R), con el
 * umbral de ese sentido.
 *
 * OurAirports da la coordenada del extremo de la pista. Sin umbral desplazado es el umbral; con
 * él no lo es, y el umbral no se calcula a partir del extremo: se informa para cargarlo con el
 * AIP (AD 2.12). Tampoco se compara, porque la diferencia sería el desplazamiento.
 *
 * @param existing registros de `runways` tal como están en Firestore
 * @param rows filas de runways.csv
 */
export function planRunwayImport(existing, rows) {
  const ends = runwayEnds(rows);
  const fills = [];
  const differences = [];
  const unmatched = [];
  for (const runway of existing) {
    const label = `${runway.aerodrome} ${runway.ident}`;
    const end = ends.get(label);
    if (end === undefined) {
      unmatched.push(label);
      continue;
    }
    if (end.displacedFt > 0) {
      const loaded = typeof runway.thresholdLat === 'number' && typeof runway.thresholdLon === 'number';
      if (!loaded) {
        differences.push({
          ident: runway.ident,
          aerodrome: runway.aerodrome,
          message: `umbral desplazado ${end.displacedFt} ft: OurAirports da el extremo de la pista; el umbral se carga en /admin con el AIP (AD 2.12)`,
        });
      }
      continue;
    }
    const { fields, notes } = fillPosition(runway, end, THRESHOLD_KEYS, THRESHOLD_TOLERANCE_NM);
    for (const message of notes) differences.push({ ident: runway.ident, aerodrome: runway.aerodrome, message });
    if (Object.keys(fields).length > 0) fills.push({ ident: runway.ident, aerodrome: runway.aerodrome, fields });
  }
  return { fills, differences, unmatched };
}

// ------------------------------------------------------------------ radioayudas (N-13)

/** Los tipos de radioayuda de OurAirports que corresponden a cada tipo de fix. */
const NAVAID_TYPES = {
  VOR: new Set(['VOR', 'VOR-DME', 'VORTAC']),
  NDB: new Set(['NDB', 'NDB-DME']),
};

/**
 * Posición, elevación y declinación de la estación de una fila de navaids.csv.
 *
 * La declinación sale de `slaved_variation_deg`, la de la estación, y no de
 * `magnetic_variation_deg`, que es la variación del lugar: es la que convierte los radiales en
 * rumbos verdaderos. Positiva al este, como `stationDeclinationDeg` (JFK, −12; LAX, +15). Se
 * redondea a grados enteros: así se publica, y los milésimos de OurAirports (5.007, 4.007,
 * −12.001) no aparecen en ninguna publicación.
 */
export function navaidFromRow(row) {
  const out = positionFromRow(row, '');
  const slaved = Number.parseFloat(row.slaved_variation_deg);
  if (Number.isFinite(slaved)) out.stationDeclinationDeg = Math.round(slaved);
  return out;
}

/**
 * El plan para las radioayudas de `fixes`: los fixes de tipo VOR y NDB se buscan por designador
 * entre las radioayudas del país. Se completan posición, elevación y, en un VOR, la declinación
 * de la estación, con las reglas de `fillPosition`. No se crean fixes nuevos: una radioayuda que
 * no está en la base no tiene alcance (TMA o ruta) y ese dato no lo da OurAirports.
 *
 * @param fixes registros de `fixes` tal como están en Firestore
 * @param rows filas de navaids.csv
 * @param country ISO 3166-1 alfa-2: el mismo designador se repite en otros países
 */
export function planNavaidImport(fixes, rows, country) {
  const local = rows.filter((r) => r.iso_country === country);
  const fills = [];
  const differences = [];
  const unmatched = [];
  for (const fix of fixes) {
    const types = NAVAID_TYPES[fix.type];
    if (types === undefined) continue;
    const note = (message) => differences.push({ ident: fix.ident, message });
    const same = local.filter((r) => r.ident === fix.ident);
    const candidates = same.filter((r) => types.has(r.type));
    if (candidates.length === 0) {
      if (same.length === 0) unmatched.push(fix.ident);
      else note(`OurAirports la tiene como ${same.map((r) => r.type).join(', ')}, no como ${fix.type}`);
      continue;
    }
    if (candidates.length > 1) {
      note(`${candidates.length} radioayudas ${fix.ident} de tipo ${fix.type} en OurAirports: se completa en /admin`);
      continue;
    }
    const source = navaidFromRow(candidates[0]);
    const { fields, notes } = fillPosition(fix, source, POSITION_KEYS, NAVAID_TOLERANCE_NM);
    notes.forEach(note);
    if (fix.type === 'VOR') {
      const stored = fix.stationDeclinationDeg;
      if (source.stationDeclinationDeg === undefined) {
        if (absent(stored)) note('OurAirports no trae la declinación de la estación');
      } else if (absent(stored)) {
        fields.stationDeclinationDeg = source.stationDeclinationDeg;
        if (absent(fix.stationDeclinationSource)) fields.stationDeclinationSource = 'ourairports';
      } else if (Math.abs(stored - source.stationDeclinationDeg) >= DECLINATION_TOLERANCE_DEG) {
        note(`declinación de ${stored}°, y OurAirports da ${source.stationDeclinationDeg}°`);
      }
    }
    if (Object.keys(fields).length > 0) fills.push({ ident: fix.ident, fields });
  }

  // Lo que OurAirports tiene en el país y la base no: se informa, no se crea.
  const known = new Set(fixes.map((f) => f.ident));
  const notInBase = local
    .filter((r) => !known.has(r.ident))
    .map((r) => `${r.ident} (${r.type})`)
    .sort();
  return { fills, differences, unmatched, notInBase };
}
