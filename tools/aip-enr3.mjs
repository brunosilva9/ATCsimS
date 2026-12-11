/**
 * aip-enr3.mjs — lectura de las rutas ATS del AIP Chile (Vol. I, ENR 3) y plan de importación de
 * aerovías y fixes (N-05). Funciones puras: la descarga, pdftotext y Firestore están en
 * import-aip-enr3.mjs.
 *
 * La DGAC publica un PDF por familia de designador, exportado desde una planilla. pdftotext
 * (-layout) conserva las columnas, pero en las rutas convencionales el nombre del punto y su
 * coordenada no siempre caen en la misma línea: el nombre se corre hacia arriba de la celda y la
 * coordenada queda centrada. Por eso los nombres y las coordenadas se emparejan por orden, y cada
 * ruta se valida contra la distancia publicada de cada tramo: si un emparejamiento se corre, las
 * distancias dejan de cuadrar y la ruta se rechaza entera.
 */

export const AIP_ENR3_BASE_URL =
  'https://aipchile.dgac.gob.cl/dasa/aip_chile_con_contenido/ais/2 ENR Parte 2/ENR 3 Designadores y Descripcion para Rutas ATS';

/** Un PDF por familia: convencionales (ENR 3.1) y RNAV (ENR 3.2). */
export const AIP_ENR3_FILES = [
  'bENR 3 CONVENCIONAL A.pdf',
  'bENR 3 CONVENCIONAL B.pdf',
  'gENR 3 CONVENCIONAL G.pdf',
  'rENR 3 CONVENCIONAL R.pdf',
  'sENR 3 CONVENCIONAL V.pdf',
  'tENR 3 CONVENCIONAL W.pdf',
  'vENR 3 CONVENCIONAL UV.pdf',
  'wENR 3 CONVENCIONAL UW.pdf',
  'zENR 3 RNAV L.pdf',
  'zENR 3 RNAV M.pdf',
  'zENR 3 RNAV N.pdf',
  'zENR 3 RNAV Q.pdf',
  'zENR 3 RNAV T.pdf',
  'zENR 3 RNAV UL.pdf',
  'zENR 3 RNAV UM.pdf',
  'zENR 3 RNAV UN.pdf',
  'zENR 3 RNAV UP.pdf',
  'zENR 3 RNAV UQ.pdf',
  'zENR 3 RNAV UT.pdf',
];

/**
 * Diferencia admitida entre la distancia publicada de un tramo y la calculada con sus dos
 * coordenadas. El AIP redondea a NM enteras y mide sobre el elipsoide; la esfera de `distanceNm`
 * se aparta menos de un 0,5 %. Un nombre emparejado con la coordenada vecina falla por decenas.
 */
export const LEG_TOLERANCE_NM = 1.5;
export const LEG_TOLERANCE_RATIO = 0.03;
/** Un fix de la base a más de esto de la coordenada del AIP se informa como diferencia. */
export const FIX_TOLERANCE_NM = 0.5;
/** El mismo punto en dos rutas: el AIP lo publica con la misma coordenada, salvo errores. */
const SAME_POINT_NM = 0.1;
/** Fixes nuevos a menos de esto del ARP de SCEL: se listan para decidir si son del TMA. */
export const NEAR_SCEL_NM = 60;
const SCEL = { lat: -33.393, lon: -70.786 };

const round6 = (n) => Math.round(n * 1e6) / 1e6;

/** Distancia ortodrómica en NM, sobre la misma esfera que `distanceNm` de core. */
export function distanceNm(a, b) {
  const R = 3440.065;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Grados, minutos y segundos con '' o ", y el asterisco que marca un dato de otro Estado (ILO).
const COORD =
  /(\d{1,2})°\s*(\d{1,2})'\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:''|"|”)\s*\*?\s*([NS])\*?\s+(\d{1,3})°\s*(\d{1,2})'\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:''|"|”)\s*\*?\s*([EW])\*?/g;
// «V 200», «Q 802 (1)» o «V 200 (CONTINUACIÓN)» cuando la ruta sigue en otra página.
const DESIGNATOR = /^\s+(U?[A-Z])\s?(\d{1,4})\s*(\(CONTINUACI[ÓO]N\))?\s*(?:\(\d+\))*\s*$/;
// Tramo: derrota magnética (una o las dos) y distancia, a la izquierda de las coordenadas. Un
// asterisco reemplaza o acompaña el dato que el AIP Chile remite al AIP de otro Estado.
const TRACK = /^(?:\d{1,3}°\*?|\*)$/;
const NUMBER = /^(\d{1,4}(?:[.,]\d+)?)(\*?)$/;
// Especificación de navegación («CONV», «RNAV 5 /», «RNP 2*», «RNAV5»): su número no es distancia.
const NAV_SPEC = /^(?:CONV|RNAV\d*\*?|RNP\d*\*?|\/)$/;
// Nota al pie de la ruta («(1) MRA BRADA FL 170…»).
const NOTE = /^\s*\(\d+\)/;
const END = /^\s*(?:RMKS?|CHG)\s*:/;
// «TRAMO BTN BAL VOR/DME-EGOSA SE REALIZA EN TERRITORIO ARGENTINO»: la ruta se interrumpe y el
// AIP Chile no publica ese tramo. La aerovía queda partida en segmentos.
const GAP = /\bTRAMO\b.*\bTERRITORIO\b/;
const NAME = /^[A-Z][A-Z0-9]{1,4}$/;
const NOT_A_NAME = new Set(['CONV', 'GNSS', 'NAV', 'FL', 'FT', 'RMK', 'CHG', 'INT', 'NM']);
const NAVAID_SUFFIX = { 'VOR/DME': 'VOR', VOR: 'VOR', VORTAC: 'VOR', 'VOR-DME': 'VOR', NDB: 'NDB', 'NDB/DME': 'NDB' };

function dms(deg, min, sec, hemi) {
  const value = Number(deg) + Number(min) / 60 + Number(String(sec).replace(',', '.')) / 3600;
  return round6(hemi === 'S' || hemi === 'W' ? -value : value);
}

/** Palabras de una línea con su columna. */
function words(line) {
  return [...line.matchAll(/\S+/g)].map((m) => ({ text: m[0], col: m.index }));
}

/**
 * Nombres de punto a la izquierda de la columna de coordenadas, con el tipo de radioayuda. Una
 * línea con más de un nombre es texto («TRAMO BTN ROMIV-USU VOR/DME SE REALIZA…»), no un punto.
 */
function namesIn(line, coordCol) {
  const found = [];
  const ws = words(line).filter((w) => w.col < coordCol);
  for (let i = 0; i < ws.length; i++) {
    const text = ws[i].text.replace(/\*$/, '');
    if (!NAME.test(text) || NOT_A_NAME.has(text) || NAV_SPEC.test(text) || text in NAVAID_SUFFIX) continue;
    const next = ws[i + 1]?.text.replace(/\*$/, '');
    const kind = next !== undefined ? NAVAID_SUFFIX[next] : undefined;
    found.push({ ident: text, kind: kind ?? 'WAYPOINT' });
    if (kind !== undefined) i++;
  }
  return found.length > 1 ? [] : found;
}

/**
 * Derrota y distancia de la parte izquierda de una línea. La distancia puede venir en la misma
 * línea que la derrota o en la siguiente («RNAV 5 / 187°» y debajo «RNP 2* 50»). Se descartan la
 * especificación de navegación con su número y los niveles («FL 245», «5500 FT»).
 */
function legTokens(line, coordCol) {
  const ws = words(line.slice(0, coordCol)).map((w) => w.text);
  const kept = [];
  for (let i = 0; i < ws.length; i++) {
    if (NAV_SPEC.test(ws[i]) || ws[i] === 'FL') {
      if (NUMBER.test(ws[i + 1] ?? '')) i++;
      continue;
    }
    if (ws[i + 1] === 'FT') {
      i++;
      continue;
    }
    kept.push(ws[i]);
  }
  const track = kept.findIndex((t) => TRACK.test(t));
  const numberAfter = (from) => kept.slice(from).map((t) => t.match(NUMBER)).find(Boolean);
  return { track: track !== -1, number: numberAfter(track === -1 ? 0 : track), foreign: kept.some((t) => t.includes('*')) };
}

function newRoute(letters, number, page) {
  return {
    designator: `${letters}${number}`,
    page: page.label,
    edition: page.edition,
    names: [],
    coords: [],
    legs: [],
    // Índices de `names` donde empieza un segmento nuevo por un tramo no publicado.
    gaps: [],
  };
}

/**
 * Las rutas de un PDF de ENR 3 convertido con `pdftotext -layout -enc UTF-8`, sin validar: cada
 * una con sus nombres, sus coordenadas y sus tramos tal como aparecen, en orden.
 */
export function readEnr3Text(text) {
  const routes = [];
  let current = null;
  let coordCol = null;
  for (const pageText of text.split('\f')) {
    const lines = pageText.split(/\r?\n/);
    const label = lines.slice(0, 3).join(' ').match(/ENR\s+3\.\d-\d+(?:\.[A-Z]+)?/)?.[0] ?? null;
    const edition = lines.slice(0, 3).join(' ').match(/\b\d{1,2} [A-Z]{3} \d{4}\b/)?.[0] ?? null;
    const page = { label, edition };
    const header = lines.findIndex((l) => /ODD\s+EVEN/.test(l));
    if (header === -1) continue;
    const coordHeader = lines.slice(0, header).find((l) => l.includes('COORDENADAS'));
    if (coordHeader !== undefined) coordCol = coordHeader.indexOf('COORDENADAS');
    if (coordCol === null) continue;
    // Lo que precede al primer designador de la página continúa la ruta de la página anterior.
    let open = current !== null;
    for (const line of lines.slice(header + 1)) {
      const designator = line.match(DESIGNATOR);
      if (designator) {
        // La ruta que sigue en la página siguiente repite el designador, con o sin «(CONTINUACIÓN)».
        const continued = current?.designator === `${designator[1]}${designator[2]}`;
        if (!continued) {
          current = newRoute(designator[1], designator[2], page);
          routes.push(current);
        }
        open = true;
        continue;
      }
      if (END.test(line)) {
        open = false;
        continue;
      }
      if (!open || current === null || NOTE.test(line)) continue;
      if (GAP.test(line)) {
        if (current.names.length > 0 && current.gaps.at(-1) !== current.names.length) current.gaps.push(current.names.length);
        continue;
      }
      current.names.push(...namesIn(line, coordCol));
      for (const m of line.matchAll(COORD)) {
        current.coords.push({ lat: dms(m[1], m[2], m[3], m[4]), lon: dms(m[5], m[6], m[7], m[8]) });
      }
      const { track, number, foreign } = legTokens(line, coordCol);
      const last = current.legs.at(-1);
      if (track) {
        current.legs.push({ distNm: number ? Number(number[1].replace(',', '.')) : null, foreign });
      } else if (number && last !== undefined && last.distNm === null && current.names.length <= current.legs.length) {
        last.distNm = Number(number[1].replace(',', '.'));
      }
    }
  }
  return routes;
}

/**
 * Empareja nombres y coordenadas y valida la ruta. Una ruta que cruza de página puede repetir el
 * último punto al comenzar la siguiente; se descarta la repetición si trae la misma coordenada.
 *
 * En una ruta interrumpida por territorio de otro Estado, los tramos con asterisco son los que el
 * AIP Chile no describe (tocan un punto sin coordenada): no se cuentan, y cada segmento se valida
 * por separado.
 */
export function buildRoute(raw) {
  const problems = [];
  const segments = [];
  if (raw.names.length !== raw.coords.length) {
    problems.push(`${raw.names.length} nombres y ${raw.coords.length} coordenadas`);
  } else {
    let segment = [];
    raw.names.forEach((n, i) => {
      if (raw.gaps.includes(i) && segment.length > 0) {
        segments.push(segment);
        segment = [];
      }
      const point = { ...n, ...raw.coords[i] };
      const last = segment.at(-1);
      if (last?.ident === point.ident && distanceNm(last, point) < SAME_POINT_NM) return;
      segment.push(point);
    });
    if (segment.length > 0) segments.push(segment);
  }
  const legs = raw.gaps.length > 0 ? raw.legs.filter((l) => !l.foreign) : raw.legs;
  const expected = segments.reduce((n, seg) => n + seg.length - 1, 0);
  if (problems.length === 0 && legs.length !== expected) {
    problems.push(`${expected + segments.length} puntos y ${legs.length} tramos`);
  }
  if (problems.length === 0) {
    const pairs = segments.flatMap((seg) => seg.slice(1).map((b, i) => [seg[i], b]));
    legs.forEach((leg, i) => {
      // Un tramo sin distancia (los de otro Estado, con asterisco) no se puede contrastar.
      if (leg.distNm === null) return;
      const [a, b] = pairs[i];
      const gap = Math.abs(distanceNm(a, b) - leg.distNm);
      if (gap > Math.max(LEG_TOLERANCE_NM, leg.distNm * LEG_TOLERANCE_RATIO)) {
        problems.push(`${a.ident}–${b.ident}: publica ${leg.distNm} NM y las coordenadas dan ${distanceNm(a, b).toFixed(1)}`);
      }
    });
  }
  const ok = problems.length === 0;
  return {
    designator: raw.designator,
    page: raw.page,
    edition: raw.edition,
    points: ok ? segments.flat() : [],
    // Solo los segmentos que forman al menos un tramo.
    segments: ok ? segments.filter((seg) => seg.length > 1) : [],
    problems,
  };
}

/** Rutas validadas de varios PDF. Un designador repetido en dos archivos se rechaza. */
export function parseEnr3(texts) {
  const routes = texts.flatMap((t) => readEnr3Text(t).map(buildRoute));
  const count = new Map();
  for (const r of routes) count.set(r.designator, (count.get(r.designator) ?? 0) + 1);
  for (const r of routes) {
    if (count.get(r.designator) > 1) r.problems.push('el designador aparece dos veces en el AIP');
  }
  return routes;
}

const absent = (v) => v === null || v === undefined || v === '';
const sequenceOf = (airway) =>
  airway.segments?.length ? airway.segments.flatMap((s) => (Array.isArray(s) ? s : (s.values ?? []))) : (airway.fixes ?? []);

/**
 * Qué escribir en Firestore. Nunca pisa un valor: completa la posición de un fix que no la tiene,
 * crea los fixes y las aerovías que faltan, e informa el resto (diferencias y rutas que no se
 * pudieron leer) para resolverlo en /admin.
 *
 * Aerovías: el AIP publica por separado la inferior (Q802) y la superior (UQ802). La base las
 * guarda en un solo documento cuando comparten el recorrido («U/Q802», niveles «ambos»), y se
 * sigue esa convención: si las dos tienen la misma secuencia, se crea una sola. Una aerovía de la
 * base con otra secuencia u otros niveles se informa, y `airwayReplacements` trae el documento
 * del AIP que la reemplazaría: solo se aplica si se pide (`--replace-airways`).
 */
export function planEnr3Import({ fixes, airways }, routes) {
  const valid = routes.filter((r) => r.problems.length === 0);
  const unreadable = routes.filter((r) => r.problems.length > 0).map((r) => ({ designator: r.designator, page: r.page, problems: r.problems }));

  // Cada punto una sola vez. Si dos rutas lo publican en lugares distintos, no se usa.
  const points = new Map();
  const conflicts = new Map();
  for (const route of valid) {
    for (const p of route.points) {
      const seen = points.get(p.ident);
      if (seen === undefined) {
        points.set(p.ident, { ...p, routes: [route.designator], edition: route.edition });
      } else {
        seen.routes.push(route.designator);
        if (distanceNm(seen, p) > SAME_POINT_NM) {
          conflicts.set(p.ident, `${seen.routes[0]} y ${route.designator} lo publican a ${distanceNm(seen, p).toFixed(1)} NM`);
        }
        if (seen.kind === 'WAYPOINT' && p.kind !== 'WAYPOINT') seen.kind = p.kind;
      }
    }
  }
  for (const ident of conflicts.keys()) points.delete(ident);

  const byIdent = new Map(fixes.map((f) => [f.ident, f]));
  const fixFills = [];
  const fixCreates = [];
  const fixDifferences = [...conflicts].map(([ident, message]) => ({ ident, message }));
  for (const p of points.values()) {
    const fix = byIdent.get(p.ident);
    if (fix === undefined) {
      fixCreates.push({
        ident: p.ident,
        nearScelNm: distanceNm(p, SCEL) < NEAR_SCEL_NM ? Math.round(distanceNm(p, SCEL)) : null,
        record: {
          id: null,
          ident: p.ident,
          name: p.ident,
          type: p.kind,
          lat: p.lat,
          lon: p.lon,
          elevationFt: null,
          scope: 'ENR',
          meaFt: null,
          mclFt: null,
          positionSource: 'aip',
          _source: `AIP Chile ENR 3, ${p.routes[0]} (${p.edition})`,
        },
      });
      continue;
    }
    if (fix.type !== p.kind && p.kind !== 'WAYPOINT') {
      fixDifferences.push({ ident: p.ident, message: `el AIP lo publica como ${p.kind} y la base lo tiene como ${fix.type}` });
    }
    if (absent(fix.lat) && absent(fix.lon)) {
      fixFills.push({ ident: p.ident, fields: { lat: p.lat, lon: p.lon, positionSource: 'aip' } });
    } else if (absent(fix.lat) || absent(fix.lon)) {
      fixDifferences.push({ ident: p.ident, message: 'posición a medias: se completa en /admin' });
    } else {
      const gap = distanceNm(fix, p);
      if (gap > FIX_TOLERANCE_NM) {
        fixDifferences.push({ ident: p.ident, message: `posición a ${gap.toFixed(1)} NM de la del AIP (${p.routes[0]})` });
      }
    }
  }

  // Aerovías: inferior y superior de cada número.
  const routesBy = new Map(valid.map((r) => [r.designator, r]));
  const airwaysBy = new Map(airways.map((a) => [a.ident, a]));
  const usable = (r) => r.points.every((p) => points.has(p.ident) || byIdent.has(p.ident));
  const airwayCreates = [];
  const airwayDifferences = [];
  const airwayReplacements = [];
  const done = new Set();
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  // La base puede guardar la aerovía en el sentido contrario al del AIP.
  const sameEitherWay = (a, b) => same(a, b) || same(a, [...b].reverse());
  const LEVELS = { upper: 'superior', lower: 'inferior', both: 'ambos' };
  const recordFor = (t) => {
    const record = {
      ident: t.ident,
      sourceIdent: t.sourceIdent,
      levels: t.levels,
      // Solo los puntos que forman algún tramo: en G550, BAL y PWL quedan aislados por los tramos
      // en territorio argentino, y unirlos a la ruta dibujaría un tramo que el AIP no publica.
      fixes: t.route.segments.flat().map((p) => p.ident),
      _source: `AIP Chile ${t.route.page ?? 'ENR 3'} (${t.route.edition})`,
    };
    // Una ruta interrumpida por otro Estado se dibuja por segmentos, como UQ802 en la base.
    if (t.route.segments.length > 1) record.segments = t.route.segments.map((seg) => seg.map((p) => p.ident));
    return record;
  };
  for (const route of valid) {
    if (done.has(route.designator)) continue;
    const upper = route.designator.startsWith('U');
    const lowerName = upper ? route.designator.slice(1) : route.designator;
    const upperName = `U${lowerName}`;
    const lowerRoute = routesBy.get(lowerName);
    const upperRoute = routesBy.get(upperName);
    done.add(lowerName);
    done.add(upperName);
    const pair = [lowerRoute, upperRoute].filter(Boolean);
    const sharePath =
      lowerRoute !== undefined &&
      upperRoute !== undefined &&
      same(lowerRoute.points.map((p) => p.ident), upperRoute.points.map((p) => p.ident));
    const targets = sharePath
      ? [{ ident: upperName, sourceIdent: `U/${lowerName}`, levels: 'both', route: upperRoute }]
      : pair.map((r) => ({ ident: r.designator, sourceIdent: r.designator, levels: r === upperRoute ? 'upper' : 'lower', route: r }));
    for (const t of targets) {
      if (!usable(t.route)) {
        airwayDifferences.push({ ident: t.ident, message: 'no se crea: un punto de la ruta quedó sin coordenada única' });
        continue;
      }
      const record = recordFor(t);
      const existing = airwaysBy.get(t.ident);
      if (existing === undefined) {
        // Si la base guarda esta inferior dentro de un documento «ambos», crearla aparte la
        // dibujaría dos veces: va junto con el reemplazo de ese documento.
        const holder = t.levels === 'lower' ? airwaysBy.get(upperName) : undefined;
        if (holder?.levels === 'both' && upperRoute === undefined) {
          // El AIP ya no publica la superior: no hay con qué reemplazar el documento «ambos».
          if (!sameEitherWay(sequenceOf(holder), sequenceOf(record))) {
            airwayDifferences.push({
              ident: upperName,
              message: `el AIP solo publica ${t.ident} (inferior): ${record.fixes.join(' ')} · en la base (ambos): ${sequenceOf(holder).join(' ')}`,
            });
          }
        } else if (holder?.levels === 'both') {
          airwayReplacements.push({ ident: t.ident, record, existing: false });
          airwayDifferences.push({
            ident: t.ident,
            message: `el AIP la publica aparte de ${upperName}: ${record.fixes.join(' ')} · en la base va dentro de ${upperName} (ambos)`,
          });
        } else {
          airwayCreates.push({ ident: t.ident, record });
        }
        continue;
      }
      const base = sequenceOf(existing);
      const sameLevels = existing.levels === t.levels;
      // `fixes` también cuenta: es lo que revisa la integridad cuando hay segmentos.
      const sameFixes = sameEitherWay(existing.fixes ?? base, record.fixes);
      if (sameEitherWay(base, sequenceOf(record)) && sameFixes && sameLevels) continue;
      airwayReplacements.push({ ident: t.ident, record, existing: true });
      airwayDifferences.push({
        ident: t.ident,
        message:
          `${t.route.designator} en el AIP (${LEVELS[t.levels]}): ${record.fixes.join(' ')}` +
          ` · en la base (${LEVELS[existing.levels] ?? existing.levels}): ${(existing.fixes ?? base).join(' ') || '—'}`,
      });
    }
  }

  return { fixFills, fixCreates, fixDifferences, airwayCreates, airwayDifferences, airwayReplacements, unreadable };
}
