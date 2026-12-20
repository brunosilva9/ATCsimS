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
 *
 * Todos los tipos de la base estan en `core`, tambien los de colecciones que el motor no calcula
 * (N-14): el simulador radar lee la misma base con los mismos tipos.
 */

import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { create } from 'zustand';

import type {
  Aerodrome,
  AircraftType,
  Airspace,
  Airway,
  Approach,
  CategoryPerformanceLevel,
  ControlUnit,
  Coordinates,
  FleetEntry,
  Fix,
  FlightRoute,
  HoldingPattern,
  MinimumAltitudeSector,
  Operator,
  PerformanceTable,
  Procedure,
  Radar,
  Runway,
  SeparationMinimum,
  SsrBlock,
  Tma,
} from '@brunosilva9/atcsims-core';
import { EXCLUDED_AIRWAYS, EXCLUDED_FIXES, EXCLUDED_PROCEDURES } from '@brunosilva9/atcsims-navdata';
import type { SampleFlight } from '@brunosilva9/atcsims-navdata';

import { db } from '../lib/firebase.js';
import { omitEmptyOptionals, renameLegacyFields, schemaFor, unwrapNestedArrays } from '../routes/AdminSchema.js';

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
  readonly units: readonly ControlUnit[];
  readonly radars: readonly Radar[];
  readonly tma: Tma | null;
  readonly aerodromes: readonly Aerodrome[];
  readonly flightRoutes: readonly FlightRoute[];
  /** Áreas restringidas y demás espacios aéreos con polígono (N-23). */
  readonly airspaces: readonly Airspace[];
  /** Sectores de la carta MRVAC de SCEL (N-23). */
  readonly minimumAltitudes: readonly MinimumAltitudeSector[];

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
  | 'airspaces'
  | 'minimumAltitudes'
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
  airspaces: [],
  minimumAltitudes: [],
  coordinates: new Map(),
  tmaFixes: [],
  approachFixes: [],
};

export const useNavdataStore = create<NavdataState>((set, get) => ({
  status: 'idle',
  error: null,
  ...EMPTY,

  loadAll: async () => {
    // Con la base ya cargada es una recarga despues de guardar en /admin: los datos se cambian en
    // su lugar. Pasar por 'loading' hacia que App mostrara la pantalla de carga, desmontando
    // /admin, que volvia a la primera pestaña y al principio de la lista.
    const refreshing = get().status === 'ready';
    if (!refreshing) set({ status: 'loading', error: null });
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
        airspaces,
        minimumAltitudes,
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
        fetchCollection<ControlUnit>('units'),
        fetchCollection<Radar>('radars'),
        getDoc(doc(db, 'tma', 'scel')),
        fetchCollection<Aerodrome>('aerodromes'),
        fetchCollection<FlightRoute>('flightRoutes'),
        fetchCollection<Airspace>('airspaces'),
        fetchCollection<MinimumAltitudeSector>('minimumAltitudes'),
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
        airspaces,
        minimumAltitudes,
        coordinates,
        tmaFixes,
        approachFixes,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo cargar la base de navegación.';
      // Una recarga fallida deja la base anterior en pantalla y se lo dice a quien la pidio.
      if (refreshing) throw new Error(`No se pudo recargar la base: ${message}`);
      set({ status: 'error', error: message });
    }
  },

  findFix: (ident) => get().fixes.find((f) => f.ident === ident),
  findProcedure: (ident) => get().procedures.find((p) => p.ident === ident),
  findRoute: (callsign) => get().flightRoutes.find((r) => r.callsign === callsign),
  proceduresOfType: (type) => get().procedures.filter((p) => p.type === type),
  usableProcedures: () => get().procedures.filter((p) => p.legs.every((l) => l.distToEndNm !== null)),
}));
