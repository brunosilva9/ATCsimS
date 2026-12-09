/**
 * La base de navegacion, leida de Firestore una vez por sesion.
 *
 * Antes esto era `@brunosilva9/atcsims-navdata` importando data/*.json en tiempo de build. Ahora Firestore es
 * la fuente viva (espejada originalmente desde esos mismos JSON con tools/upload-firestore.js,
 * pero editable desde /admin sin volver a compilar). La estrategia sigue siendo la misma que
 * antes: se trae TODO una vez (aca, en `loadAll`) y de ahi en mas el resto de la app lee arrays
 * sincronicos en memoria, igual que siempre — la unica diferencia es de donde salió esa foto.
 *
 * `packages/navdata` no se toca: sigue siendo el import estatico de los JSON, y lo siguen usando
 * los tests y las herramientas, que no tienen por que depender de un proyecto de Firebase real.
 */

import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { create } from 'zustand';

import type {
  AircraftType,
  Airway,
  CategoryPerformanceLevel,
  Coordinates,
  Fix,
  HoldingPattern,
  PerformanceTable,
  Procedure,
  Runway,
  SeparationMinimum,
} from '@brunosilva9/atcsims-core';
import { EXCLUDED_AIRWAYS, EXCLUDED_FIXES, EXCLUDED_PROCEDURES } from '@brunosilva9/atcsims-navdata';
import type { SampleFlight } from '@brunosilva9/atcsims-navdata';

import { db } from '../lib/firebase.js';
import { omitEmptyOptionals, renameLegacyFields, schemaFor, unwrapNestedArrays } from '../routes/AdminSchema.js';

// ------------------------------------------------------- formas sin tipo propio en @brunosilva9/atcsims-core
// Estos 7 archivos no los usa el motor de calculo, asi que nunca necesitaron un tipo en el
// dominio — pero el panel de administracion si necesita saber su forma para poder editarlos.

export interface Approach {
  readonly code: string;
  readonly type: string;
  readonly runway: string;
  readonly requiresSivigats: boolean;
  readonly iaf: string | null;
  readonly daMdaFt: number | null;
  readonly note: string | null;
}

export interface FleetEntry {
  readonly registration: string;
  readonly icaoType: string;
  readonly isCallsign: boolean;
}

export interface Operator {
  readonly icaoPrefix: string;
  readonly name: string;
  readonly country: string | null;
  /**
   * Designador radiotelefónico del Doc 8585 de OACI («LAN», «SKY»), con que se dice el indicativo
   * por radio (N-15). Lo usa la voz del simulador radar; ATCsimS solo lo edita. Ausente = sin
   * cargar: no hay planilla que lo traiga.
   */
  readonly telephony?: string;
}

export interface SsrBlock {
  readonly base: string;
  readonly series: string;
  readonly codes: readonly string[];
}

export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly frequencies: readonly number[];
  readonly _review?: string;
}

export interface Radar {
  readonly equipment: string;
  readonly type: string;
  readonly rangeNm: number;
  /** Vueltas por minuto. En Firestore se llamaba `rpn`; se renombra al leer (N-13). */
  readonly rpm: number;
  readonly unit: string;
  /** Posicion y elevacion de la antena (N-13). Las lee el simulador radar: sin ellas no hay blancos. */
  readonly lat?: number;
  readonly lon?: number;
  readonly elevationFt?: number;
}

export interface Tma {
  readonly aerodrome: string;
  readonly name: string;
  readonly transitionAltitudeFt: number;
  readonly transitionLevel: string;
  readonly configurations: readonly string[];
  readonly runwaysByConfiguration: Readonly<Record<string, readonly string[]>>;
  readonly _review?: string;
  readonly _reviewTransitionLevel?: string;
}

/** No sale de ninguna planilla: los codigos OACI de origen/destino de los vuelos de ejemplo. */
export interface Aerodrome {
  readonly icao: string;
  readonly name: string | null;
  /** Posicion y elevacion (N-13, PLAN_MAPA.md §6). Ausentes mientras no se carguen. */
  readonly lat?: number;
  readonly lon?: number;
  readonly elevationFt?: number;
  /** Grados, positiva al este (N-13). El simulador radar usa la de SCEL. */
  readonly magneticVariationDeg?: number;
}

/**
 * La identidad FIJA de un indicativo comercial (operador+ruta) — separada de sampleFlights, que
 * es solo el tipo de aeronave de ejemplo. Ver AdminSchema.ts y data/README.md.
 */
export interface FlightRoute {
  readonly callsign: string;
  readonly operator: string;
  readonly adep: string;
  readonly ades: string;
  readonly category: 'comercial' | 'privado';
}

// ------------------------------------------------------------------------- lectura de Firestore

/**
 * Cada doc trae `_meta` inyectado por upload-firestore.js; no es parte del registro en si. Los
 * campos que cambiaron de nombre (`rpn` de radars) llegan con el nombre nuevo.
 *
 * Ademas se sacan los campos opcionales que vienen en null: /admin los guardaba asi hasta que
 * existio `optional` en AdminSchema, y en Firestore quedaron docs con `sourceTotalTimeMin: null`
 * (hacia caer la pestaña Procedimientos de /navdata) o `maxAltFt: null` en un tramo (eto.ts lo
 * tomaba como techo de 0 ft).
 */
async function fetchCollection<T>(name: string): Promise<T[]> {
  const snap = await getDocs(collection(db, name));
  const schema = schemaFor(name);
  return snap.docs.map((d) => {
    const { _meta, ...raw } = d.data() as Record<string, unknown>;
    const rest = renameLegacyFields(name, raw);
    return (schema ? omitEmptyOptionals(schema.fields, rest) : rest) as T;
  });
}

function unwrapAirway(a: Airway): Airway {
  if (!a.segments) return a;
  return { ...a, segments: unwrapNestedArrays(a.segments) as readonly (readonly string[])[] };
}

// ------------------------------------------------------------------------------------- el store

export type NavdataStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface NavdataState {
  readonly status: NavdataStatus;
  readonly error: string | null;

  readonly fixes: readonly Fix[];
  readonly procedures: readonly Procedure[];
  readonly airways: readonly Airway[];
  readonly runways: readonly Runway[];
  readonly approaches: readonly Approach[];
  readonly holdings: readonly HoldingPattern[];
  readonly performance: PerformanceTable;
  /** Tablas de turbohelice y piston (N-07). La de jet es `performance`. */
  readonly categoryPerformance: readonly CategoryPerformanceLevel[];
  readonly separation: readonly SeparationMinimum[];
  readonly aircraftTypes: readonly AircraftType[];
  readonly fleet: readonly FleetEntry[];
  readonly operators: readonly Operator[];
  readonly sampleFlights: readonly SampleFlight[];
  readonly ssrCodes: readonly string[];
  /** Los bloques crudos, para el panel de administracion — ssrCodes ya viene aplanado. */
  readonly ssrBlocks: readonly SsrBlock[];
  readonly units: readonly Unit[];
  readonly radars: readonly Radar[];
  readonly tma: Tma | null;
  readonly aerodromes: readonly Aerodrome[];
  readonly flightRoutes: readonly FlightRoute[];

  // derivados, mismo criterio que packages/navdata/src/index.ts
  readonly coordinates: ReadonlyMap<string, Coordinates>;
  readonly tmaFixes: readonly string[];
  readonly approachFixes: readonly string[];

  readonly loadAll: () => Promise<void>;
  readonly findFix: (ident: string) => Fix | undefined;
  readonly findProcedure: (ident: string) => Procedure | undefined;
  readonly findRoute: (callsign: string) => FlightRoute | undefined;
  readonly proceduresOfType: (type: 'STAR' | 'SID') => Procedure[];
  readonly usableProcedures: () => Procedure[];
}

const EMPTY: Pick<
  NavdataState,
  | 'fixes'
  | 'procedures'
  | 'airways'
  | 'runways'
  | 'approaches'
  | 'holdings'
  | 'performance'
  | 'categoryPerformance'
  | 'separation'
  | 'aircraftTypes'
  | 'fleet'
  | 'operators'
  | 'sampleFlights'
  | 'ssrCodes'
  | 'ssrBlocks'
  | 'units'
  | 'radars'
  | 'tma'
  | 'aerodromes'
  | 'flightRoutes'
  | 'coordinates'
  | 'tmaFixes'
  | 'approachFixes'
> = {
  fixes: [],
  procedures: [],
  airways: [],
  runways: [],
  approaches: [],
  holdings: [],
  performance: [],
  categoryPerformance: [],
  separation: [],
  aircraftTypes: [],
  fleet: [],
  operators: [],
  sampleFlights: [],
  ssrCodes: [],
  ssrBlocks: [],
  units: [],
  radars: [],
  tma: null,
  aerodromes: [],
  flightRoutes: [],
  coordinates: new Map(),
  tmaFixes: [],
  approachFixes: [],
};

export const useNavdataStore = create<NavdataState>((set, get) => ({
  status: 'idle',
  error: null,
  ...EMPTY,

  loadAll: async () => {
    set({ status: 'loading', error: null });
    try {
      const [
        rawFixes,
        rawProcedures,
        rawAirways,
        runways,
        approaches,
        holdings,
        performance,
        categoryPerformance,
        separation,
        aircraftTypes,
        fleet,
        operators,
        sampleFlights,
        ssrBlocks,
        units,
        radars,
        tmaSnap,
        aerodromes,
        flightRoutes,
      ] = await Promise.all([
        fetchCollection<Fix>('fixes'),
        fetchCollection<Procedure>('procedures'),
        fetchCollection<Airway>('airways'),
        fetchCollection<Runway>('runways'),
        fetchCollection<Approach>('approaches'),
        fetchCollection<HoldingPattern>('holdings'),
        fetchCollection<PerformanceTable[number]>('performance'),
        fetchCollection<CategoryPerformanceLevel>('categoryPerformance'),
        fetchCollection<SeparationMinimum>('separation'),
        fetchCollection<AircraftType>('aircraftTypes'),
        fetchCollection<FleetEntry>('fleet'),
        fetchCollection<Operator>('operators'),
        fetchCollection<SampleFlight>('sampleFlights'),
        fetchCollection<SsrBlock>('ssrBlocks'),
        fetchCollection<Unit>('units'),
        fetchCollection<Radar>('radars'),
        getDoc(doc(db, 'tma', 'scel')),
        fetchCollection<Aerodrome>('aerodromes'),
        fetchCollection<FlightRoute>('flightRoutes'),
      ]);

      const fixes = rawFixes.filter((f) => !EXCLUDED_FIXES.has(f.ident));
      const procedures = rawProcedures.filter((p) => !EXCLUDED_PROCEDURES.has(p.ident));
      const airways = rawAirways.filter((a) => !EXCLUDED_AIRWAYS.has(a.ident)).map(unwrapAirway);

      const tmaData = tmaSnap.exists() ? (tmaSnap.data() as Record<string, unknown>) : null;
      const tmaSchema = schemaFor('tma');
      const tma = tmaData
        ? ((({ _meta, ...rest }) => (tmaSchema ? omitEmptyOptionals(tmaSchema.fields, rest) : rest))(
            tmaData
          ) as unknown as Tma)
        : null;

      const coordinates = new Map(fixes.map((f) => [f.ident, { lat: f.lat, lon: f.lon }]));
      const tmaFixes = fixes.filter((f) => f.scope === 'TMA').map((f) => f.ident);
      const approachFixes = [
        ...new Set(approaches.map((a) => a.iaf).filter((iaf): iaf is string => iaf !== null)),
      ];

      set({
        status: 'ready',
        error: null,
        fixes,
        procedures,
        airways,
        runways,
        approaches,
        holdings,
        performance,
        categoryPerformance,
        separation,
        aircraftTypes,
        fleet,
        operators,
        sampleFlights,
        ssrCodes: ssrBlocks.flatMap((b) => b.codes),
        ssrBlocks,
        units,
        radars,
        tma,
        aerodromes,
        flightRoutes,
        coordinates,
        tmaFixes,
        approachFixes,
      });
    } catch (err) {
      set({
        status: 'error',
        error: err instanceof Error ? err.message : 'No se pudo cargar la base de navegación.',
      });
    }
  },

  findFix: (ident) => get().fixes.find((f) => f.ident === ident),
  findProcedure: (ident) => get().procedures.find((p) => p.ident === ident),
  findRoute: (callsign) => get().flightRoutes.find((r) => r.callsign === callsign),
  proceduresOfType: (type) => get().procedures.filter((p) => p.type === type),
  usableProcedures: () => get().procedures.filter((p) => p.legs.every((l) => l.distToEndNm !== null)),
}));
