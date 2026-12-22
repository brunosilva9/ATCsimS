/**
 * Que campos tiene cada coleccion de la base y como se arma su ID de documento.
 *
 * Un formulario a mano por coleccion habria sido enorme e inconsistente. En vez de eso, esto
 * describe la FORMA de cada una y AdminRecordForm.tsx la renderiza generica — mismo espiritu que
 * el mapa colección→doc-ID de tools/upload-firestore.js, que es justo lo que este archivo refleja
 * del lado del navegador (las colecciones con ID calculado usan la MISMA fórmula que ese script,
 * a propósito, para que un documento creado desde /admin conviva con uno subido desde ahí).
 */

import { dmeDefinitionOf, dmeFixPosition, hasPartialDme, openPolygon, polygonIssues } from '@brunosilva9/atcsims-core';
import type { Fix, LatLon } from '@brunosilva9/atcsims-core';

export type FieldType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'select'
  | 'stringArray'
  | 'nestedArray'
  | 'segments'
  | 'stringArrayMap';

export interface FieldSchemaBase {
  readonly key: string;
  readonly label: string;
  readonly type: FieldType;
  /** Vacio se guarda como null en vez de string vacio / 0. */
  readonly nullable?: boolean;
  /**
   * El campo es `?:` en el tipo del dominio: vacio se OMITE del documento, no se guarda null.
   * No es lo mismo que `nullable`: `entryFix: string | null` vacio es null a proposito, pero
   * `maxAltFt?: number` en null lo lee eto.ts como techo de 0 ft (pregunta `!== undefined`).
   */
  readonly optional?: boolean;
  /** Solo stringArray: cada línea se guarda como number en vez de string (ej. frequencies). */
  readonly numericArray?: boolean;
  /**
   * No se puede guardar vacio, y si es una lista, solo con una de sus opciones (N-04). Sin esto
   * quedaron en Firestore fixes sin tipo ni alcance: el <select> mostraba la primera opcion
   * aunque el valor fuera null, y se guardaba el null.
   */
  readonly required?: boolean;
  /** Solo number: el rango admitido, inclusive (una latitud fuera de -90..90 no se guarda). */
  readonly min?: number;
  readonly max?: number;
}

export interface SelectFieldSchema extends FieldSchemaBase {
  readonly type: 'select';
  readonly options: readonly string[];
}

export interface NestedArrayFieldSchema extends FieldSchemaBase {
  readonly type: 'nestedArray';
  readonly itemFields: readonly FieldSchema[];
  /**
   * Campo de cada fila que numera su orden (el `seq` de un tramo). No se escribe a mano: es la
   * posicion de la fila, 1, 2, 3… (N-04). Las filas se reordenan con los botones del formulario.
   */
  readonly sequenceKey?: string;
  /**
   * Las filas son los vértices de un polígono, `{ lat, lon }` en orden (N-23): se reordenan con
   * los botones, no se numeran, y no se guarda un polígono que `polygonIssues` rechace.
   */
  readonly polygon?: boolean;
}

export type FieldSchema = FieldSchemaBase | SelectFieldSchema | NestedArrayFieldSchema;

export type DocIdSpec =
  | { readonly kind: 'field'; readonly field: string }
  | { readonly kind: 'fixed'; readonly value: string }
  | { readonly kind: 'computed'; readonly compute: (record: Record<string, unknown>) => string };

/**
 * Que cambia en la app al editar una coleccion. Es lo primero que necesita saber quien edita:
 * si una correccion mueve horas de paso o solo cambia una lista de opciones.
 */
export type CollectionImpact = 'calculo' | 'armado' | 'consulta';

export const IMPACT_LABEL: Readonly<Record<CollectionImpact, string>> = {
  calculo: 'Afecta el cálculo',
  armado: 'Arma el ejercicio',
  consulta: 'Solo consulta',
};

/**
 * La explicacion de una coleccion que se muestra en /admin (N-08). Es obligatoria: una coleccion
 * nueva no compila sin ella, y test/adminSchema.test.ts comprueba que este completa.
 */
export interface CollectionDefinition {
  readonly impact: CollectionImpact;
  /** Que contiene cada documento. */
  readonly contains: string;
  /** Que calculo o que pantalla la lee. */
  readonly usedFor: string;
  /** Que pasa al editarla. */
  readonly onEdit: string;
  /** Colecciones con las que se relaciona, por su nombre en Firestore, y como. */
  readonly relations: readonly { readonly collection: string; readonly how: string }[];
}

export interface CollectionSchema {
  readonly collection: string;
  readonly label: string;
  readonly definition: CollectionDefinition;
  readonly docId: DocIdSpec;
  readonly fields: readonly FieldSchema[];
}

/*
 * Toda coleccion guarda `updatedAt` (epoch ms) en cada guardado desde /admin, y la lista lo
 * muestra y permite ordenar por el. No es opcional por coleccion: es la unica forma de saber
 * que revisó alguien (por ejemplo, el ATC al validar velocidades) sin preguntarle.
 */

/** Igual que tools/upload-firestore.js: para radars, que no trae una clave corta propia. */
export function slugify(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-+|-+$)/g, '');
}

/** Epoch ms (`updatedAt`, sellado en cada guardado) a texto legible, en hora de Chile. */
export function formatUpdatedAt(value: unknown): string {
  if (typeof value !== 'number') return '—';
  return new Date(value).toLocaleString('es-CL', {
    timeZone: 'America/Santiago',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function computeDocId(schema: CollectionSchema, record: Record<string, unknown>): string {
  switch (schema.docId.kind) {
    case 'field':
      return String(record[schema.docId.field] ?? '');
    case 'fixed':
      return schema.docId.value;
    case 'computed':
      return schema.docId.compute(record);
  }
}

const isEmpty = (value: unknown) =>
  value === null || value === undefined || (Array.isArray(value) && value.length === 0);

/**
 * Saca los campos `optional` vacios del registro, tambien dentro de cada fila de un nestedArray
 * (los tramos de un procedimiento). Se usa en los dos sentidos: al guardar desde /admin, para no
 * escribir el null, y al leer de Firestore (state/navdata.ts), para que lo que ya quedo grabado
 * con null antes de este arreglo no rompa nada aunque nadie lo vuelva a guardar.
 */
export function omitEmptyOptionals(
  fields: readonly FieldSchema[],
  record: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...record };
  for (const field of fields) {
    const value = out[field.key];
    if (field.optional === true && isEmpty(value)) {
      delete out[field.key];
    } else if (field.type === 'nestedArray' && Array.isArray(value)) {
      const { itemFields } = field as NestedArrayFieldSchema;
      out[field.key] = value.map((row: unknown) =>
        row !== null && typeof row === 'object'
          ? omitEmptyOptionals(itemFields, row as Record<string, unknown>)
          : row
      );
    }
  }
  return out;
}

// ------------------------------------------------------------------ antes de guardar (N-04)

/** Numera las filas de cada nestedArray con `sequenceKey` segun su posicion. */
export function renumberSequences(
  fields: readonly FieldSchema[],
  record: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...record };
  for (const field of fields) {
    if (field.type !== 'nestedArray') continue;
    const { sequenceKey } = field as NestedArrayFieldSchema;
    const rows = out[field.key];
    if (sequenceKey === undefined || !Array.isArray(rows)) continue;
    out[field.key] = numberRows(rows as Record<string, unknown>[], sequenceKey);
  }
  return out;
}

/** Las filas con su numero de orden, empezando en 1. */
export function numberRows(
  rows: readonly Record<string, unknown>[],
  sequenceKey: string
): Record<string, unknown>[] {
  return rows.map((row, i) => ({ ...row, [sequenceKey]: i + 1 }));
}

const isBlank = (value: unknown) => value === null || value === undefined || value === '';

/**
 * Lo que impide guardar: un campo obligatorio vacio o con un valor fuera de sus opciones,
 * tambien en cada fila de una tabla. Devuelve un texto por problema, con la etiqueta del campo.
 */
export function fieldProblems(
  fields: readonly FieldSchema[],
  record: Record<string, unknown>,
  prefix = ''
): string[] {
  const problems: string[] = [];
  for (const field of fields) {
    const value = record[field.key];
    if (field.required === true) {
      if (isBlank(value)) problems.push(`${prefix}${field.label}: falta el dato`);
      else if (field.type === 'select') {
        const { options } = field as SelectFieldSchema;
        if (!options.includes(String(value))) {
          problems.push(`${prefix}${field.label}: «${String(value)}» no es una opción válida (${options.join(', ')})`);
        }
      }
    }
    if (field.type === 'number' && typeof value === 'number') {
      if ((field.min !== undefined && value < field.min) || (field.max !== undefined && value > field.max)) {
        problems.push(`${prefix}${field.label}: ${value} está fuera del rango ${field.min ?? '…'} a ${field.max ?? '…'}`);
      }
    }
    if (field.type === 'nestedArray' && Array.isArray(value)) {
      const { itemFields } = field as NestedArrayFieldSchema;
      value.forEach((row: unknown, i) => {
        if (row !== null && typeof row === 'object') {
          problems.push(...fieldProblems(itemFields, row as Record<string, unknown>, `${field.label}, fila ${i + 1}, `));
        }
      });
    }
  }
  return problems;
}

/**
 * En una STAR, el tramo sin distancia la toma de la baja de la distancia restante, como al
 * importar. Uno que ya tiene distancia no se toca aunque no coincida: lo rechaza la revision
 * de integridad (`starLegIssues` en core), para no pisar en silencio un dato cargado a mano.
 */
export function fillStarLegDistances(record: Record<string, unknown>): Record<string, unknown> {
  if (record['type'] !== 'STAR' || !Array.isArray(record['legs'])) return record;
  const legs = record['legs'] as Record<string, unknown>[];
  return {
    ...record,
    legs: legs.map((leg, i) => {
      const before = legs[i - 1]?.['distToEndNm'];
      const after = leg['distToEndNm'];
      if (i === 0 || !isBlank(leg['legDistNm']) || typeof before !== 'number' || typeof after !== 'number') return leg;
      return { ...leg, legDistNm: Math.round((before - after) * 10) / 10 };
    }),
  };
}

/**
 * Firestore no admite un arreglo dentro de otro (los `segments` de una aerovia): cada tramo se
 * guarda como `{ values: [...] }`, igual que lo sube tools/upload-firestore.js. Sin esto, guardar
 * desde /admin una aerovia partida fallaba (N-04).
 */
export function wrapNestedArrays(
  fields: readonly FieldSchema[],
  record: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...record };
  for (const field of fields) {
    const value = out[field.key];
    if (field.type === 'segments' && Array.isArray(value)) {
      out[field.key] = value.map((segment: unknown) => (Array.isArray(segment) ? { values: segment } : segment));
    }
  }
  return out;
}

/** Deshace el `{ values: [...] }` de `wrapNestedArrays` y de upload-firestore.js al leer. */
export function unwrapNestedArrays(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(unwrapNestedArrays);
  if (value !== null && typeof value === 'object' && 'values' in (value as Record<string, unknown>)) {
    const values = (value as { values: unknown }).values;
    if (Array.isArray(values)) return values.map(unwrapNestedArrays);
  }
  return value;
}

/**
 * Campos que cambiaron de nombre en Firestore. Se renombran al leer, asi que el formulario de
 * /admin abre con el nombre nuevo y, como el guardado reemplaza el documento entero, el primer
 * guardado deja el documento migrado sin un script que escriba en produccion.
 */
const LEGACY_FIELDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  // N-13: «rpn» era un error de transcripcion de la planilla; son vueltas por minuto.
  radars: { rpn: 'rpm' },
};

export function renameLegacyFields(collection: string, record: Record<string, unknown>): Record<string, unknown> {
  const renames = LEGACY_FIELDS[collection];
  if (renames === undefined) return record;
  const out: Record<string, unknown> = { ...record };
  for (const [legacy, current] of Object.entries(renames)) {
    if (!(legacy in out)) continue;
    if (isBlank(out[current])) out[current] = out[legacy];
    delete out[legacy];
  }
  return out;
}

/**
 * Un punto DME sin coordenadas las toma de su radioayuda, radial y distancia (N-13), como una
 * STAR toma la distancia de sus tramos. Una coordenada ya cargada no se toca aunque no coincida:
 * la revision de integridad avisa la diferencia (`dmeIssues` en core).
 */
export function placeDmeFix(record: Record<string, unknown>, fixes: readonly Fix[]): Record<string, unknown> {
  if (!isBlank(record['lat']) || !isBlank(record['lon'])) return record;
  const definition = dmeDefinitionOf(record as unknown as Fix);
  if (definition === null) return record;
  const placement = dmeFixPosition(fixes.find((f) => f.ident === definition.navaid), definition.radialDeg, definition.distanceNm);
  return placement.kind === 'PLACED' ? { ...record, lat: placement.lat, lon: placement.lon } : record;
}

/**
 * Por que no se pudo calcular la posicion de un punto DME que quedo sin coordenadas. Bloquea el
 * guardado: si no, el punto se guardaria con sus tres datos y sin posicion, y nada lo diria. Una
 * radioayuda que no existe la informa la revision de integridad.
 */
export function dmeProblems(record: Record<string, unknown>, fixes: readonly Fix[]): string[] {
  const fix = record as unknown as Fix;
  if (hasPartialDme(fix)) return ['Punto DME: faltan datos (van radioayuda, radial y distancia, o ninguno)'];
  if (!isBlank(record['lat']) || !isBlank(record['lon'])) return [];
  const definition = dmeDefinitionOf(fix);
  if (definition === null) return [];
  const navaid = fixes.find((f) => f.ident === definition.navaid);
  if (navaid === undefined) return [];
  const placement = dmeFixPosition(navaid, definition.radialDeg, definition.distanceNm);
  return placement.kind === 'MISSING'
    ? [`Posición: no se puede calcular desde ${definition.navaid} porque ${placement.reason}. Cárgala en el fix ${definition.navaid}`]
    : [];
}

const polygonFields = (fields: readonly FieldSchema[]) =>
  fields.filter((f): f is NestedArrayFieldSchema => f.type === 'nestedArray' && (f as NestedArrayFieldSchema).polygon === true);

/** Vértices completos de un polígono; las filas a medias las informa `fieldProblems`. */
const verticesOf = (value: unknown): LatLon[] =>
  Array.isArray(value)
    ? value.filter(
        (v): v is LatLon =>
          v !== null && typeof v === 'object' && typeof (v as LatLon).lat === 'number' && typeof (v as LatLon).lon === 'number'
      )
    : [];

/** Sin el último vértice cuando repite el primero, como se copian del AIP (N-23). */
export function openPolygons(fields: readonly FieldSchema[], record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...record };
  for (const field of polygonFields(fields)) {
    const value = out[field.key];
    if (Array.isArray(value) && value.length === verticesOf(value).length) out[field.key] = openPolygon(value as LatLon[]);
  }
  return out;
}

/** Lo que impide guardar un polígono: pocos vértices, vértices repetidos o lados que se cruzan. */
export function polygonProblems(fields: readonly FieldSchema[], record: Record<string, unknown>): string[] {
  return polygonFields(fields).flatMap((field) =>
    polygonIssues(verticesOf(record[field.key])).map((issue) => `${field.label}: ${issue}`)
  );
}

/**
 * El registro como se valida y se guarda: tramos numerados, sin opcionales vacios y, en una
 * STAR, con la distancia de los tramos que no la tenian; en un punto DME, con su posicion; en un
 * poligono, sin repetir el primer vertice al final.
 * Falta solo envolver los arreglos anidados (`wrapNestedArrays`), que se hace al escribir en
 * Firestore. `fixes` es la base actual, para ubicar la radioayuda de un punto DME.
 */
export function prepareRecord(
  schema: CollectionSchema,
  draft: Record<string, unknown>,
  fixes: readonly Fix[] = []
): Record<string, unknown> {
  const clean = openPolygons(schema.fields, omitEmptyOptionals(schema.fields, renumberSequences(schema.fields, draft)));
  if (schema.collection === 'procedures') return fillStarLegDistances(clean);
  if (schema.collection === 'fixes') return placeDmeFix(clean, fixes);
  return clean;
}

const nm = (key: string, label: string, opts: Partial<FieldSchemaBase> = {}): FieldSchema => ({
  key,
  label,
  type: 'number',
  ...opts,
});
const tx = (key: string, label: string, opts: Partial<FieldSchemaBase> = {}): FieldSchema => ({
  key,
  label,
  type: 'text',
  ...opts,
});
const bo = (key: string, label: string): FieldSchema => ({ key, label, type: 'boolean' });
const sa = (key: string, label: string, opts: Partial<FieldSchemaBase> = {}): FieldSchema => ({
  key,
  label,
  type: 'stringArray',
  ...opts,
});
const sel = (
  key: string,
  label: string,
  options: readonly string[],
  opts: Partial<FieldSchemaBase> = {}
): FieldSchema => ({
  key,
  label,
  type: 'select',
  options,
  ...opts,
});

// Grados decimales WGS84, sur y oeste negativos (PLAN_MAPA.md §6).
const LATITUDE = { min: -90, max: 90 } as const;
const LONGITUDE = { min: -180, max: 180 } as const;
// Variacion y declinacion: positivas al este, como las usa el radar.
const DEGREES_EAST = { min: -180, max: 180 } as const;
// `PositionSource` de core, con la opcion vacia de un dato sin declarar.
const POSITION_SOURCES = ['', 'ourairports', 'aip', 'dependencia'];
// `HoldingPattern.turn` de core, con la opción vacía de una espera sin forma cargada.
const HOLD_TURNS = ['', 'R', 'L'];
// `AirspaceType` de core.
export const AIRSPACE_TYPES = ['FIR', 'TMA', 'CTR', 'RESTRICTED', 'DANGER', 'PROHIBITED'] as const;

/** Los vértices de un polígono, en orden (N-23). */
const polygon = (label: string): NestedArrayFieldSchema => ({
  key: 'polygon',
  label,
  type: 'nestedArray',
  polygon: true,
  itemFields: [
    nm('lat', 'Latitud', { required: true, ...LATITUDE }),
    nm('lon', 'Longitud', { required: true, ...LONGITUDE }),
  ],
});

export const ADMIN_SCHEMAS: readonly CollectionSchema[] = [
  {
    collection: 'fixes',
    label: 'Fixes',
    definition: {
      impact: 'calculo',
      contains:
        'Puntos de notificación: designador, nombre, tipo, coordenadas, alcance (TMA o ruta), elevación, MEA y MCL. Un punto DME trae además su radioayuda, el radial magnético y la distancia; una radioayuda VOR, la declinación de su estación. «Fuente de la posición» y «VOR: fuente de la declinación» dicen de dónde salen esos datos: los de OurAirports no garantizan exactitud y se contrastan con el AIP (ENR 4.1).',
      usedFor:
        'Las coordenadas miden la distancia de un directo: sin ellas, el directo se rechaza. El alcance TMA marca dónde rige la separación radar en la detección de conflictos. El mapa y el simulador radar dibujan los fixes con coordenadas. Elevación, MEA y MCL no entran en ningún cálculo; MEA y MCL se consultan en la ficha del fix en el mapa.',
      onEdit:
        'Un cambio de coordenadas o de alcance se aplica a los ejercicios al abrirlos. Tipo y alcance son obligatorios. No se puede guardar un designador que deje sin fix a un procedimiento, una aerovía o una espera. En un punto DME sin coordenadas, la posición se calcula al guardar con la coordenada y la declinación de su radioayuda; para recalcularla, se vacían latitud y longitud. Al corregir una posición o una declinación con el AIP, cambiar también su fuente.',
      relations: [
        { collection: 'procedures', how: 'Cada tramo nombra un fix por su designador.' },
        { collection: 'airways', how: 'La secuencia de cada aerovía.' },
        { collection: 'holdings', how: 'Cada espera está sobre un fix.' },
        { collection: 'performance', how: 'Los fixes donde cada nivel debe estar alcanzado.' },
        { collection: 'approaches', how: 'El IAF de cada aproximación.' },
      ],
    },
    docId: { kind: 'field', field: 'ident' },
    fields: [
      tx('ident', 'Ident'),
      tx('name', 'Nombre'),
      sel('type', 'Tipo', ['WAYPOINT', 'VOR', 'NDB', 'DME_FIX', 'ALTITUDE_POINT'], { required: true }),
      nm('lat', 'Latitud', { nullable: true, ...LATITUDE }),
      nm('lon', 'Longitud', { nullable: true, ...LONGITUDE }),
      nm('elevationFt', 'Elevación (ft)', { nullable: true }),
      sel('scope', 'Alcance', ['TMA', 'ENR'], { required: true }),
      nm('meaFt', 'MEA (ft)', { nullable: true }),
      nm('mclFt', 'MCL (ft)', { nullable: true }),
      tx('dmeNavaid', 'Punto DME: radioayuda', { nullable: true, optional: true }),
      nm('dmeRadialDeg', 'Punto DME: radial (° magnéticos)', { nullable: true, optional: true, min: 0, max: 360 }),
      nm('dmeDistanceNm', 'Punto DME: distancia (NM)', { nullable: true, optional: true, min: 0 }),
      nm('stationDeclinationDeg', 'VOR: declinación de la estación (°, + este)', { nullable: true, optional: true, ...DEGREES_EAST }),
      // N-13: procedencia, como en aerodromes. La completa tools/import-ourairports.mjs.
      sel('positionSource', 'Fuente de la posición', POSITION_SOURCES, { nullable: true, optional: true }),
      sel('stationDeclinationSource', 'VOR: fuente de la declinación', POSITION_SOURCES, {
        nullable: true,
        optional: true,
      }),
      bo('_inferred', 'Inferido (no estaba en la base)'),
    ],
  },
  {
    collection: 'procedures',
    label: 'Procedimientos',
    definition: {
      impact: 'calculo',
      contains:
        'STAR y SID: pista, configuración, fix de entrada y de salida, y sus tramos con distancia, GS de planilla y restricciones de altitud y velocidad.',
      usedFor:
        'Es la base de las horas de paso: hora de entrada + distancia del tramo ÷ GS. Las restricciones de altitud fijan el perfil de descenso de las STAR. Las aerovías de entrada le indican al generador por qué STAR llega el tráfico de cada origen.',
      onEdit:
        'Cambia las horas y los niveles de todos los vuelos que usan el procedimiento. Un tramo sin distancia deja el procedimiento fuera del cálculo, y no se puede guardar un tramo con un fix que no existe. La secuencia de los tramos es su orden en la tabla. En una STAR, la distancia de cada tramo tiene que coincidir con lo que baja la distancia restante; si se deja vacía, se calcula al guardar.',
      relations: [
        { collection: 'fixes', how: 'Cada tramo nombra un fix.' },
        { collection: 'performance', how: 'La GS cuando el tramo no trae GS de planilla, y los techos de descenso por fix.' },
        { collection: 'holdings', how: 'El MCL del fix: el piso del descenso.' },
        { collection: 'airways', how: 'Las aerovías de entrada de cada STAR, por designador.' },
      ],
    },
    docId: { kind: 'field', field: 'ident' },
    fields: [
      tx('ident', 'Ident'),
      sel('type', 'Tipo', ['STAR', 'SID'], { required: true }),
      tx('runway', 'Pista', { required: true }),
      sel('configuration', 'Configuración', ['NORTE', 'SUR'], { required: true }),
      bo('requiresSivigats', 'Requiere SIVIGATS'),
      tx('entryFix', 'Fix de entrada', { nullable: true }),
      tx('exitFix', 'Fix de salida', { required: true }),
      nm('totalDistNm', 'Distancia total (NM)', { nullable: true }),
      nm('sourceTotalTimeMin', 'Tiempo de la planilla (min)', { nullable: true, optional: true }),
      sa('entryAirways', 'Aerovías de entrada', { nullable: true, optional: true }),
      tx('_review', 'Aviso de revisión', { nullable: true, optional: true }),
      {
        key: 'legs',
        label: 'Tramos',
        type: 'nestedArray',
        sequenceKey: 'seq',
        itemFields: [
          nm('seq', 'Seq'),
          tx('fix', 'Fix', { required: true }),
          nm('distToEndNm', 'Dist. restante (NM)', { nullable: true }),
          nm('legDistNm', 'Dist. del tramo (NM)', { nullable: true }),
          nm('distFromOriginNm', 'Dist. desde origen (NM)', { nullable: true }),
          nm('sourceTimeMin', 'Tiempo planilla (min)', { nullable: true, optional: true }),
          nm('sourceGsKt', 'GS planilla (kt)', { nullable: true, optional: true }),
          nm('minAltFt', 'Alt. mín (ft)', { nullable: true, optional: true }),
          nm('maxAltFt', 'Alt. máx (ft)', { nullable: true, optional: true }),
          nm('maxSpeedKt', 'Vel. máx (kt)', { nullable: true, optional: true }),
          tx('atcRestriction', 'Restricción ATC', { nullable: true, optional: true }),
          tx('navaid', 'Navaid', { nullable: true, optional: true }),
        ],
      },
    ],
  },
  {
    collection: 'airways',
    label: 'Aerovías',
    definition: {
      impact: 'consulta',
      contains:
        'Aerovías con su secuencia de fixes y sus niveles: superior, inferior o ambos.',
      usedFor:
        'Se consultan en el mapa. El motor no las usa: el recorrido de cada vuelo sale de su procedimiento.',
      onEdit:
        'No cambia ningún cálculo. No se puede guardar una aerovía con un fix que no existe.',
      relations: [
        { collection: 'fixes', how: 'La secuencia de fixes.' },
        { collection: 'procedures', how: 'Las STAR nombran sus aerovías de entrada.' },
      ],
    },
    docId: { kind: 'field', field: 'ident' },
    fields: [
      tx('ident', 'Ident'),
      sel('levels', 'Niveles', ['upper', 'lower', 'both']),
      sa('fixes', 'Fixes en orden', { nullable: true }),
      { key: 'segments', label: 'Segmentos (una línea por tramo, fixes separados por coma)', type: 'segments', nullable: true, optional: true },
    ],
  },
  {
    collection: 'runways',
    label: 'Pistas',
    definition: {
      impact: 'consulta',
      contains:
        'Un documento por sentido de pista de SCEL (17L, 35R…): rumbo magnético, largo, ILS, RNAV, configuración y el umbral de ese sentido, con coordenadas, elevación y su fuente. Los umbrales de OurAirports no garantizan exactitud y se contrastan con el AIP (AD 2.12).',
      usedFor:
        'Referencia en ATCsimS: la pista en uso de cada ejercicio se elige en el editor y no se lee de aquí. El simulador radar dibuja la pista entre los umbrales de sus dos sentidos.',
      onEdit:
        'No cambia ningún cálculo de ATCsimS. Los umbrales se ven en el radar al cargar la base. Al corregir un umbral con el AIP, cambiar también su fuente.',
      relations: [
        { collection: 'procedures', how: 'Cada procedimiento indica su pista.' },
        { collection: 'approaches', how: 'Cada aproximación es a una pista.' },
        { collection: 'separation', how: 'Las mínimas se definen por pista.' },
      ],
    },
    docId: { kind: 'field', field: 'ident' },
    fields: [
      tx('aerodrome', 'Aeródromo'),
      tx('ident', 'Ident'),
      nm('magCourse', 'Rumbo magnético', { nullable: true }),
      nm('lengthM', 'Largo (m)', { nullable: true }),
      bo('ils', 'ILS'),
      bo('rnav', 'RNAV'),
      sel('configuration', 'Configuración', ['NORTE', 'SUR']),
      nm('thresholdLat', 'Umbral: latitud', { nullable: true, optional: true, ...LATITUDE }),
      nm('thresholdLon', 'Umbral: longitud', { nullable: true, optional: true, ...LONGITUDE }),
      nm('thresholdElevationFt', 'Umbral: elevación (ft)', { nullable: true, optional: true }),
      sel('positionSource', 'Umbral: fuente', POSITION_SOURCES, { nullable: true, optional: true }),
    ],
  },
  {
    collection: 'approaches',
    label: 'Aproximaciones',
    definition: {
      impact: 'calculo',
      contains:
        'Aproximaciones por pista: código, tipo, IAF, DA/MDA y si requieren SIVIGATS.',
      usedFor:
        'Los IAF marcan dónde rige la mínima de aproximación en la detección de conflictos. El resto de los campos solo se consulta.',
      onEdit:
        'Cambiar un IAF cambia en qué fix se aplica la mínima de aproximación. No cambia horas.',
      relations: [
        { collection: 'fixes', how: 'El IAF.' },
        { collection: 'runways', how: 'La pista.' },
        { collection: 'separation', how: 'La mínima que rige en el IAF.' },
      ],
    },
    docId: { kind: 'field', field: 'code' },
    fields: [
      tx('code', 'Código'),
      tx('type', 'Tipo'),
      tx('runway', 'Pista'),
      bo('requiresSivigats', 'Requiere SIVIGATS'),
      tx('iaf', 'IAF', { nullable: true }),
      nm('daMdaFt', 'DA/MDA (ft)', { nullable: true }),
      tx('note', 'Nota', { nullable: true }),
    ],
  },
  {
    collection: 'holdings',
    label: 'Esperas',
    definition: {
      impact: 'calculo',
      contains:
        'Esperas publicadas: fix, nivel inferior y superior, y MCL. Cuando está cargada, también la forma que dibuja la carta: acercamiento magnético, sentido de los virajes, alejamiento (en minutos o en NM) y velocidad máxima.',
      usedFor:
        'El MCL, o el nivel inferior si no hay MCL, es el piso del descenso de una STAR en ese fix: por eso una STAR termina a 5000 ft sobre TEGEB. La instrucción de espera de ATCsimS no usa esta tabla: los minutos los indica el alumno. El simulador radar vuela la espera con la forma cargada cuando el controlador ordena esperar en el fix; sin forma, vuela la estándar OACI. Con los niveles avisa si el nivel autorizado queda fuera de la espera.',
      onEdit:
        'Los niveles cambian los niveles calculados de las llegadas que pasan por ese fix, y con ellos la GS de los tramos siguientes. La forma no cambia ningún cálculo de ATCsimS: cambia cómo vuela la espera el simulador radar. El acercamiento y los virajes van juntos; sin alejamiento, el radar usa el estándar (1 min hasta 14000 ft y 1,5 min encima).',
      relations: [
        { collection: 'fixes', how: 'El fix de la espera.' },
        { collection: 'procedures', how: 'Las STAR que pasan por ese fix.' },
      ],
    },
    docId: { kind: 'field', field: 'fix' },
    fields: [
      tx('fix', 'Fix'),
      nm('lowerLevelFt', 'Nivel inferior (ft)', { nullable: true }),
      nm('upperLevelFt', 'Nivel superior (ft)', { nullable: true }),
      nm('mclFt', 'MCL (ft)', { nullable: true }),
      tx('note', 'Nota', { nullable: true }),
      // La forma de la espera (N-27): opcional, porque una espera sin forma sigue siendo válida.
      nm('inboundCourseDeg', 'Acercamiento (° magnéticos)', { nullable: true, optional: true, min: 1, max: 360 }),
      sel('turn', 'Virajes (R derecha, L izquierda)', HOLD_TURNS, { nullable: true, optional: true }),
      nm('legMinutes', 'Alejamiento (min)', { nullable: true, optional: true, min: 0.5, max: 5 }),
      nm('legNm', 'Alejamiento (NM), si la carta lo da en distancia', { nullable: true, optional: true, min: 1, max: 30 }),
      nm('maxIasKt', 'Velocidad máxima (kt IAS)', { nullable: true, optional: true, min: 100, max: 320 }),
    ],
  },
  {
    collection: 'performance',
    label: 'Performance',
    definition: {
      impact: 'calculo',
      contains:
        'Tabla de performance de jet por nivel: IAS, GS, NM/min, régimen vertical y los fixes donde ese nivel debe estar alcanzado.',
      usedFor:
        'Da la GS de cada tramo cuando el procedimiento no trae GS de planilla, el régimen de ascenso de las SID y los techos de descenso de las STAR. Una salida arranca en el nivel más bajo de la tabla. La usan los jets, los tipos sin categoría y los turbohélice o pistón cuya tabla está incompleta. La GS se recorta después al tope de cada aeronave.',
      onEdit:
        'Cambia horas y niveles de todos los vuelos. El motor toma el nivel tabulado más cercano por debajo, así que un nivel sin GS se salta.',
      relations: [
        { collection: 'procedures', how: 'Los tramos sin GS de planilla.' },
        { collection: 'fixes', how: 'Los fixes donde se exige cada nivel.' },
        { collection: 'aircraftTypes', how: 'La velocidad máxima de cada tipo limita la GS de esta tabla.' },
        { collection: 'categoryPerformance', how: 'La tabla de turbohélice y pistón. Los techos de descenso por fix siguen aquí.' },
      ],
    },
    docId: { kind: 'field', field: 'level' },
    fields: [
      tx('level', 'Nivel'),
      nm('altFt', 'Altitud (ft)'),
      nm('iasKt', 'IAS (kt)', { nullable: true }),
      nm('gsKt', 'GS (kt)', { nullable: true }),
      nm('nmPerMin', 'NM/min', { nullable: true }),
      nm('ftPerMin', 'ft/min', { nullable: true }),
      tx('note', 'Nota', { nullable: true }),
      sa('fixes', 'Fixes donde se exige'),
    ],
  },
  {
    collection: 'categoryPerformance',
    label: 'Performance por categoría',
    definition: {
      impact: 'calculo',
      contains:
        'GS y régimen de ascenso por nivel de turbohélice (7 niveles) y pistón (4 niveles). Se crearon sin valores para que los complete el ATC.',
      usedFor:
        'Un vuelo cuyo tipo es turbohélice o pistón toma de aquí la GS de cada tramo y el ascenso de las SID, en lugar de la tabla de jet y de la GS de planilla. El motor toma el nivel tabulado más cercano por debajo.',
      onEdit:
        'Una categoría con algún valor vacío no se usa: sus vuelos siguen con la tabla de jet y el motor lo declara. Completa, cambia las horas y los niveles de los vuelos de esa categoría.',
      relations: [
        { collection: 'aircraftTypes', how: 'La categoría de cada tipo decide qué tabla usa.' },
        { collection: 'performance', how: 'La tabla de jet, que conserva los techos de descenso por fix.' },
      ],
    },
    // Un nivel por documento, como `performance`, pero el nivel solo no basta: FL120 existe en
    // las dos categorias.
    docId: { kind: 'computed', compute: (r) => `${r.category}-${r.level}` },
    fields: [
      sel('category', 'Categoría', ['turbohelice', 'piston']),
      tx('level', 'Nivel'),
      nm('altFt', 'Altitud (ft)'),
      nm('gsKt', 'GS (kt)', { nullable: true }),
      nm('climbFtPerMin', 'Ascenso (ft/min)', { nullable: true }),
    ],
  },
  {
    collection: 'separation',
    label: 'Espaciamiento',
    definition: {
      impact: 'calculo',
      contains:
        'Mínimas de espaciamiento en aproximación por pista, con o sin SIVIGATS, con o sin salidas y con o sin LVP, en NM o en minutos.',
      usedFor:
        'Detección de conflictos: la mínima que rige en los IAF según la pista en uso y las condiciones del ejercicio.',
      onEdit:
        'Cambia qué pares de vuelos se marcan como conflicto. No cambia horas. No se puede guardar una combinación repetida.',
      relations: [
        { collection: 'approaches', how: 'Rige en los IAF.' },
        { collection: 'runways', how: 'Se define por pista.' },
      ],
    },
    docId: {
      kind: 'computed',
      compute: (r) => `${r.runway}-dep${r.withDepartures}-sivigats${r.sivigats}-lvp${r.lvp}`,
    },
    fields: [
      tx('runway', 'Pista'),
      bo('sivigats', 'SIVIGATS'),
      sel('withDepartures', 'Con salidas', ['true', 'false', '']),
      bo('lvp', 'LVP'),
      nm('value', 'Mínima'),
      sel('unit', 'Unidad', ['NM', 'MIN']),
    ],
  },
  {
    collection: 'aircraftTypes',
    label: 'Tipos de aeronave',
    definition: {
      impact: 'calculo',
      contains:
        'Tipos de aeronave por designador OACI: nombre, velocidad mínima y máxima, estela, Vapp y categoría (jet, turbohélice o pistón).',
      usedFor:
        'La velocidad máxima, junto con la TAS del vuelo, es el tope de su GS. El rango mínimo–máximo valida las instrucciones de velocidad. Al crear un vuelo nuevo, la TAS se propone con la máxima del tipo. La categoría decide con qué tabla de performance vuela. Estela y Vapp solo se consultan.',
      onEdit:
        'Cambia las horas de los vuelos de ese tipo que el perfil de jet haría ir más rápido que su máxima. Un tipo sin sus dos velocidades no se usa en el cálculo, y uno sin categoría se calcula como jet.',
      relations: [
        { collection: 'sampleFlights', how: 'Cada vuelo de ejemplo nombra su tipo.' },
        { collection: 'fleet', how: 'Cada matrícula tiene su tipo.' },
        { collection: 'performance', how: 'Recorta la GS de la tabla.' },
        { collection: 'categoryPerformance', how: 'La tabla de su categoría, si es turbohélice o pistón.' },
      ],
    },
    docId: { kind: 'field', field: 'icao' },
    fields: [
      tx('icao', 'OACI'),
      tx('name', 'Nombre'),
      nm('minSpeedKt', 'Vel. mín (kt)', { nullable: true }),
      nm('maxSpeedKt', 'Vel. máx (kt)', { nullable: true }),
      tx('wake', 'Estela', { nullable: true }),
      nm('vappKt', 'Vapp (kt)', { nullable: true }),
      sel('category', 'Categoría', ['', 'jet', 'turbohelice', 'piston'], {
        nullable: true,
        optional: true,
      }),
    ],
  },
  {
    collection: 'fleet',
    label: 'Flota',
    definition: {
      impact: 'consulta',
      contains:
        'Matrículas nacionales (CC-XXX) con su tipo, e indicativos especiales.',
      usedFor:
        'Referencia. Ninguna pantalla la lee hoy.',
      onEdit:
        'No cambia nada en la aplicación.',
      relations: [
        { collection: 'aircraftTypes', how: 'El tipo de cada matrícula.' },
      ],
    },
    docId: { kind: 'field', field: 'registration' },
    fields: [tx('registration', 'Matrícula'), tx('icaoType', 'Tipo OACI'), bo('isCallsign', 'Es indicativo especial')],
  },
  {
    collection: 'operators',
    label: 'Operadores',
    definition: {
      impact: 'armado',
      contains:
        'Operadores por prefijo OACI de indicativo, con nombre, país y callsign radiotelefónico: el designador del Doc 8585 de OACI con que se llama al vuelo por radio («SKY» para SKU, «SPEEDBIRD» para BAW).',
      usedFor:
        'La lista de operadores al crear un vuelo nuevo en el editor de ejercicios. El callsign se imprime en las strips junto al código SSR, y con él la voz del simulador radar dice el indicativo; sin él, la strip muestra solo el indicativo escrito y el radar lo deletrea.',
      onEdit:
        'Cambia las opciones del formulario y el callsign de las strips. No cambia horas. El simulador radar toma el callsign al cargar la base.',
      relations: [
        { collection: 'sampleFlights', how: 'El prefijo de cada indicativo.' },
        { collection: 'flightRoutes', how: 'El operador de cada ruta fija.' },
      ],
    },
    docId: { kind: 'field', field: 'icaoPrefix' },
    fields: [
      tx('icaoPrefix', 'Prefijo OACI'),
      tx('name', 'Nombre'),
      tx('country', 'País', { nullable: true }),
      tx('telephony', 'Callsign (designador radiotelefónico)', { nullable: true, optional: true }),
    ],
  },
  {
    collection: 'sampleFlights',
    label: 'Vuelos de ejemplo',
    definition: {
      impact: 'armado',
      contains:
        'Catálogo de vuelos de ejemplo: indicativo, operador, tipo, TAS, origen, destino y matrícula. El campo SSR no se usa: el código se asigna desde Bloques SSR.',
      usedFor:
        '«Añadir del catálogo» en el editor y plantillas del generador de tráfico. Identifica al vuelo en la strip, y su TAS interviene en el tope de velocidad.',
      onEdit:
        'Afecta a los vuelos que se agreguen desde ahora. Un ejercicio guardado conserva los datos con que se armó.',
      relations: [
        { collection: 'aircraftTypes', how: 'El tipo de cada vuelo.' },
        { collection: 'flightRoutes', how: 'Si el indicativo tiene ruta fija, esa ruta manda sobre el origen y el destino de aquí. No se sincronizan solas.' },
        { collection: 'operators', how: 'El operador.' },
        { collection: 'aerodromes', how: 'Origen y destino.' },
      ],
    },
    docId: { kind: 'field', field: 'callsign' },
    fields: [
      tx('callsign', 'Indicativo'),
      tx('operator', 'Operador'),
      tx('icaoType', 'Tipo OACI'),
      nm('tasKt', 'TAS (kt)'),
      tx('adep', 'Origen'),
      tx('ades', 'Destino'),
      tx('ssr', 'SSR'),
      // La planilla ACFT no trae matricula: queda vacia salvo que el instructor la cargue aca.
      tx('registration', 'Matrícula', { nullable: true }),
    ],
  },
  {
    collection: 'ssrBlocks',
    label: 'Bloques SSR',
    definition: {
      impact: 'armado',
      contains:
        'Bloques de códigos transpondedor, de 8 códigos cada uno.',
      usedFor:
        'Son los códigos que se asignan a cada vuelo que se agrega, en el editor y en el generador, sin repetir dentro del ejercicio.',
      onEdit:
        'Cambia los códigos disponibles para los vuelos que se agreguen desde ahora.',
      relations: [
        { collection: 'sampleFlights', how: 'Su campo SSR no se usa: el código sale de aquí.' },
      ],
    },
    docId: { kind: 'field', field: 'base' },
    fields: [tx('base', 'Código base'), tx('series', 'Serie'), sa('codes', 'Códigos del bloque')],
  },
  {
    collection: 'units',
    label: 'Unidades',
    definition: {
      impact: 'consulta',
      contains:
        'Posiciones de control y sus frecuencias.',
      usedFor:
        'Referencia. Ninguna pantalla la lee hoy.',
      onEdit:
        'No cambia nada en la aplicación.',
      relations: [
        { collection: 'radars', how: 'Cada radar indica su unidad.' },
      ],
    },
    docId: { kind: 'field', field: 'id' },
    fields: [
      tx('id', 'ID'),
      tx('name', 'Nombre'),
      sa('frequencies', 'Frecuencias', { numericArray: true }),
      tx('_review', 'Aviso de revisión', { nullable: true, optional: true }),
    ],
  },
  {
    collection: 'radars',
    label: 'Radares',
    definition: {
      impact: 'consulta',
      contains:
        'Radares de vigilancia: equipo, tipo, alcance, vueltas por minuto, unidad y la posición y elevación de la antena.',
      usedFor:
        'En ATCsimS, referencia: la detección de conflictos no usa el alcance radar, la separación radar rige en los fixes con alcance TMA. El simulador radar crea un sensor por cada radar con posición y elevación: sin ellas no genera blancos.',
      onEdit:
        'No cambia nada en ATCsimS. El radar toma los sensores al cargar la base.',
      relations: [
        { collection: 'units', how: 'La unidad del radar.' },
        { collection: 'fixes', how: 'El alcance TMA de cada fix.' },
      ],
    },
    docId: { kind: 'computed', compute: (r) => slugify(String(r.equipment ?? '')) },
    fields: [
      tx('equipment', 'Equipo'),
      tx('type', 'Tipo'),
      nm('rangeNm', 'Alcance (NM)'),
      nm('rpm', 'Vueltas por minuto'),
      tx('unit', 'Unidad'),
      nm('lat', 'Antena: latitud', { nullable: true, optional: true, ...LATITUDE }),
      nm('lon', 'Antena: longitud', { nullable: true, optional: true, ...LONGITUDE }),
      nm('elevationFt', 'Antena: elevación (ft)', { nullable: true, optional: true }),
    ],
  },
  {
    collection: 'tma',
    label: 'TMA',
    definition: {
      impact: 'consulta',
      contains:
        'Datos generales del TMA Santiago en un solo documento: aeródromo, altitud y nivel de transición, configuraciones y pistas por configuración.',
      usedFor:
        'Referencia. El nivel de transición de cada ejercicio se calcula desde su QNH (FL110 con 1013 hPa o más, FL115 por debajo) y no se lee de aquí.',
      onEdit:
        'No cambia ningún cálculo.',
      relations: [
        { collection: 'runways', how: 'Las pistas de cada configuración.' },
      ],
    },
    docId: { kind: 'fixed', value: 'scel' },
    fields: [
      tx('aerodrome', 'Aeródromo'),
      tx('name', 'Nombre'),
      nm('transitionAltitudeFt', 'Altitud de transición (ft)'),
      tx('transitionLevel', 'Nivel de transición (informativo)'),
      sa('configurations', 'Configuraciones'),
      { key: 'runwaysByConfiguration', label: 'Pistas por configuración (una línea "CONFIG: pista, pista")', type: 'stringArrayMap' },
      tx('_review', 'Aviso de revisión', { nullable: true, optional: true }),
      tx('_reviewTransitionLevel', 'Aviso sobre el nivel de transición', { nullable: true, optional: true }),
    ],
  },
  {
    collection: 'aerodromes',
    label: 'Aeródromos',
    definition: {
      impact: 'armado',
      contains:
        'Códigos OACI de los aeródromos de origen y destino y de los aeródromos de Chile, con su nombre cuando está confirmado, su tamaño, y la posición, elevación y variación magnética de los que la tienen cargada. «Fuente de la posición» dice de dónde salen la posición y la elevación: las de OurAirports no garantizan exactitud y se contrastan con el AIP.',
      usedFor:
        'Las listas de origen y destino del editor de ejercicios y del formulario de vuelo nuevo, y los aeródromos del Mapa, con su ficha y lo que les falta. El simulador radar toma de SCEL su posición, su elevación y la variación magnética con que muestra rumbos magnéticos.',
      onEdit:
        'Cambia las opciones de esas listas y el aeródromo en el Mapa. No cambia horas. Al corregir una posición con el AIP, cambiar también su fuente.',
      relations: [
        { collection: 'sampleFlights', how: 'Origen y destino de cada vuelo.' },
        { collection: 'flightRoutes', how: 'Origen y destino de cada ruta fija.' },
      ],
    },
    docId: { kind: 'field', field: 'icao' },
    fields: [
      tx('icao', 'OACI'),
      // No sale de ninguna planilla: son los codigos que aparecen como origen/destino en los
      // vuelos de ejemplo, para elegirlos de una lista en el editor de ejercicios en vez de
      // escribirlos a mano. El nombre queda en null hasta que alguien lo confirme.
      tx('name', 'Nombre', { nullable: true }),
      nm('lat', 'Latitud', { nullable: true, optional: true, ...LATITUDE }),
      nm('lon', 'Longitud', { nullable: true, optional: true, ...LONGITUDE }),
      nm('elevationFt', 'Elevación (ft)', { nullable: true, optional: true }),
      nm('magneticVariationDeg', 'Variación magnética (°, + este)', { nullable: true, optional: true, ...DEGREES_EAST }),
      // N-05: tamaño, país y procedencia, para el Mapa. Los completa tools/import-ourairports.mjs.
      tx('iata', 'IATA', { nullable: true, optional: true }),
      tx('country', 'País (ISO 3166, «CL»)', { nullable: true, optional: true }),
      sel('type', 'Tamaño', ['', 'large', 'medium', 'small', 'heliport', 'seaplane'], {
        nullable: true,
        optional: true,
      }),
      sel('positionSource', 'Fuente de la posición', POSITION_SOURCES, { nullable: true, optional: true }),
    ],
  },
  {
    collection: 'flightRoutes',
    label: 'Rutas de vuelo',
    definition: {
      impact: 'armado',
      contains:
        'La ruta fija de cada indicativo: operador, origen, destino y categoría (comercial o privado).',
      usedFor:
        'En el editor, un indicativo comercial con ruta fija deja su operador, origen y destino de solo lectura: un LAN601 siempre es la misma ruta. El generador la usa para el operador de cada vuelo. Se crea al guardar un vuelo nuevo en el catálogo.',
      onEdit:
        'Cambia la ruta de ese indicativo en los vuelos que se agreguen desde ahora. No se sincroniza con Vuelos de ejemplo.',
      relations: [
        { collection: 'sampleFlights', how: 'El mismo indicativo en el catálogo.' },
        { collection: 'operators', how: 'El operador.' },
        { collection: 'aerodromes', how: 'Origen y destino.' },
      ],
    },
    docId: { kind: 'field', field: 'callsign' },
    // La identidad FIJA de un indicativo comercial (LAN601 siempre es la misma ruta): separado
    // de sampleFlights, que es solo el tipo de aeronave de ejemplo — eso si varia vuelo a vuelo.
    fields: [
      tx('callsign', 'Indicativo'),
      tx('operator', 'Operador'),
      tx('adep', 'Origen'),
      tx('ades', 'Destino'),
      sel('category', 'Categoría', ['comercial', 'privado']),
    ],
  },
  {
    collection: 'airspaces',
    label: 'Espacios aéreos',
    definition: {
      impact: 'consulta',
      contains:
        'Espacios aéreos con su polígono y sus límites verticales: las áreas restringidas (RESTRICTED), peligrosas (DANGER) y prohibidas (PROHIBITED) del AIP ENR 5.1 y, más adelante, FIR, TMA y CTR (ENR 2.1). Los vértices van en grados decimales, en orden y sin repetir el primero. Los límites, en pies sobre el nivel del mar: 0 es la superficie (GND), vacío es sin límite superior (UNL) y un nivel de vuelo se carga en pies (FL245 = 24500).',
      usedFor:
        'El Mapa los dibuja con su designador. El simulador radar los usará para la alerta de área (APW). Ningún cálculo de ATCsimS los lee.',
      onEdit:
        'Cambia el dibujo en el Mapa. No se guarda un polígono con menos de tres vértices, con dos vértices seguidos en el mismo punto o con lados que se cruzan, que suele ser un vértice fuera de orden. Si el último vértice repite el primero, se quita al guardar. En «Fuente», la sección y la enmienda del AIP.',
      relations: [{ collection: 'minimumAltitudes', how: 'Las dos se dibujan en el Mapa y las usa el simulador radar para sus alertas.' }],
    },
    docId: { kind: 'field', field: 'id' },
    fields: [
      tx('id', 'Designador («SC-R27»)', { required: true }),
      sel('type', 'Tipo', AIRSPACE_TYPES, { required: true }),
      tx('name', 'Nombre', { required: true }),
      nm('lowerFt', 'Límite inferior (ft, 0 = GND)', { required: true, min: 0, max: 66000 }),
      nm('upperFt', 'Límite superior (ft, vacío = UNL)', { nullable: true, min: 0, max: 66000 }),
      polygon('Vértices'),
      tx('source', 'Fuente (sección y enmienda del AIP)', { nullable: true, optional: true }),
    ],
  },
  {
    collection: 'minimumAltitudes',
    label: 'Altitudes mínimas',
    definition: {
      impact: 'consulta',
      contains:
        'Los sectores de la carta de altitudes mínimas de vigilancia ATC (MRVAC) de SCEL: nombre del sector, altitud mínima en pies, sus vértices y la carta de la que sale, con su enmienda y fecha. Los vértices van en grados decimales, en orden y sin repetir el primero; un nivel de vuelo se carga en pies (FL110 = 11000).',
      usedFor:
        'El Mapa dibuja cada sector con su altitud. El simulador radar los usará para la alerta de altitud mínima (MSAW). Ningún cálculo de ATCsimS los lee.',
      onEdit:
        'Cambia el sector en el Mapa. No se guarda un polígono con menos de tres vértices, con dos vértices seguidos en el mismo punto o con lados que se cruzan. Si el último vértice repite el primero, se quita al guardar. Cuando se publique otra carta, actualizar «Carta» en cada sector.',
      relations: [{ collection: 'airspaces', how: 'Las dos se dibujan en el Mapa y las usa el simulador radar para sus alertas.' }],
    },
    docId: { kind: 'field', field: 'id' },
    fields: [
      tx('id', 'Sector («CHAPE»)', { required: true }),
      nm('altitudeFt', 'Altitud mínima (ft)', { required: true, min: 0, max: 66000 }),
      tx('chart', 'Carta (enmienda y fecha)', { required: true }),
      polygon('Vértices'),
    ],
  },
];

export function schemaFor(collection: string): CollectionSchema | undefined {
  return ADMIN_SCHEMAS.find((s) => s.collection === collection);
}
