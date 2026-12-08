/**
 * De receta a ejercicio.
 *
 * Un `ScenarioDraft` es lo que el instructor escribe: quien vuela, por donde, a que hora y a
 * que nivel. Las horas de paso no estan ahi — las pone el motor. Por eso el banco de ejercicios
 * guarda la receta y no el resultado: el dia que se corrija un dato de las planillas, los
 * ejercicios guardados se recalculan solos en vez de quedarse con los numeros viejos.
 *
 * Vive en core (N-18) para que el simulador radar calcule una receta del banco igual que ATCsimS.
 */

import { computeFlightPlan } from './eto.js';
import type { GeneratorRequest } from './generator.js';
import { aircraftSpeedCap, profileFor, toFeet } from './performance.js';
import type { ExerciseMode } from './share.js';
import type {
  AircraftType,
  CategoryPerformanceLevel,
  Configuration,
  Flight,
  FlightKind,
  HoldingPattern,
  PerformanceTable,
  Procedure,
  Scenario,
  UtcMinutes,
  Weather,
} from './types.js';

/**
 * Lo que la receta necesita de la base de navegacion, pasado por quien llama en vez de importado
 * directo, para no acoplarse a de donde sale la base (en ATCsimS, Firestore via state/navdata.ts).
 */
export interface BuildContext {
  readonly findProcedure: (ident: string) => Procedure | undefined;
  readonly holdings: readonly HoldingPattern[];
  readonly performance: PerformanceTable;
  /**
   * Para el tope de velocidad de cada vuelo (N-06). Sin esto, el tope sale solo de la TAS del
   * vuelo.
   */
  readonly findAircraftType?: (icao: string) => AircraftType | undefined;
  /** Tablas de turbohelice y piston (N-07). Sin ellas, todos los vuelos usan la de jet. */
  readonly categoryPerformance?: readonly CategoryPerformanceLevel[];
}

export interface FlightDraft {
  readonly id: string;
  readonly callsign: string;
  readonly ssr: string;
  readonly icaoType: string;
  readonly registration: string | null;
  readonly tasKt: number;
  readonly adep: string;
  readonly ades: string;
  /** Prefijo del operador. null = sin ruta fija (aviacion general/privado, o vuelo sin catalogar). */
  readonly operator: string | null;
  readonly kind: FlightKind;
  readonly procedureIdent: string;
  readonly entryTime: UtcMinutes;
  readonly levelFl: number;
  /**
   * De donde salio el vuelo. Es solo para el instructor (no viaja al alumno: buildFlight no lo
   * copia). Ausente en las recetas guardadas antes de que existiera: ATCsimS lo deduce en
   * apps/web/src/scenarios/origin.ts.
   */
  readonly source?: FlightSource;
}

/**
 * - `catalogue`: «Añadir del catálogo», un vuelo ya armado de Vuelos de ejemplo (sampleFlights).
 * - `manual`: «Vuelo nuevo», armado pieza por pieza en NewFlightForm.
 * - `generator`: sorteado por el generador de trafico.
 * - `sample`: viene del ejercicio de ejemplo («Partir del ejemplo»).
 */
export type FlightSource = 'catalogue' | 'manual' | 'generator' | 'sample';

export interface ScenarioDraft {
  readonly id: string;
  readonly name: string;
  /** Ausente = practica, para las recetas guardadas antes de que existiera el modo prueba. */
  readonly mode?: ExerciseMode;
  /** Solo en prueba: si ademas de calcular, el alumno tiene que separar el trafico. */
  readonly allowInstructions?: boolean;
  readonly configuration: Configuration;
  readonly runwayInUse: string;
  readonly sivigats: boolean;
  readonly objective: string;
  readonly weather: Weather;
  /**
   * Con que parametros se sorteo el trafico, si vino del generador. Se guarda por la misma
   * razon que el banco guarda la receta y no los numeros: con la semilla, el ejercicio se
   * vuelve a obtener entero, y cambiando solo la semilla se saca otra version para el alumno
   * de al lado. Ausente = lo armo el instructor a mano.
   */
  readonly generator?: GeneratorRequest;
  readonly flights: readonly FlightDraft[];
}

/** Un vuelo que el motor no pudo calcular, con el motivo a la vista. */
export interface RejectedFlight {
  readonly callsign: string;
  readonly procedureIdent: string;
  readonly reason: string;
}

/** Lo que el motor tuvo que suponer, atribuido al vuelo que lo provoco. */
export interface FlightAssumption {
  readonly flightId: string;
  readonly callsign: string;
  readonly note: string;
}

export interface BuiltScenario {
  readonly scenario: Scenario;
  readonly rejected: readonly RejectedFlight[];
  readonly assumptions: readonly FlightAssumption[];
}

export interface BuiltFlight {
  readonly flight: Flight;
  readonly assumptions: readonly string[];
}

export function buildFlight(draft: FlightDraft, ctx: BuildContext): BuiltFlight | RejectedFlight {
  const procedure = ctx.findProcedure(draft.procedureIdent);
  if (!procedure) {
    return {
      callsign: draft.callsign,
      procedureIdent: draft.procedureIdent,
      reason:
        'El procedimiento no está en la base, o quedó excluido porque su planilla está incompleta.',
    };
  }

  const cruiseLevelFt = toFeet(draft.levelFl);
  const type = ctx.findAircraftType?.(draft.icaoType);
  const speedCap = aircraftSpeedCap(draft.tasKt, type);
  const { profile, assumption: profileAssumption } = profileFor(type, ctx.categoryPerformance ?? []);
  const result = computeFlightPlan({
    procedure,
    entryTime: draft.entryTime,
    cruiseLevelFt,
    performance: ctx.performance,
    holdings: ctx.holdings,
    ...(speedCap !== undefined ? { speedCapKt: speedCap.kt } : {}),
    ...(profile !== undefined ? { profile } : {}),
  });

  if (!result.ok) {
    return {
      callsign: draft.callsign,
      procedureIdent: draft.procedureIdent,
      reason: result.message,
    };
  }

  const legs = result.legs;
  return {
    flight: {
      id: draft.id,
      callsign: draft.callsign,
      ssr: draft.ssr,
      icaoType: draft.icaoType,
      registration: draft.registration,
      tasKt: draft.tasKt,
      adep: draft.adep,
      ades: draft.ades,
      operator: draft.operator,
      kind: draft.kind,
      procedureIdent: draft.procedureIdent,
      airway: null,
      cruiseLevelFt,
      entryTime: draft.entryTime,
      transferFix: legs[legs.length - 1]?.fix ?? null,
      legs,
      ...(speedCap !== undefined ? { speedCap } : {}),
      ...(profile !== undefined ? { profile } : {}),
    },
    assumptions: [
      ...result.assumptions,
      // Sin TAS ni tipo conocido el vuelo usa el perfil de jet. No se calla: es justo el caso en
      // que un avion lento quedaria volando mas rapido de lo que puede.
      ...(speedCap === undefined
        ? [
            `${draft.callsign} no tiene TAS ni velocidad máxima de su tipo (${draft.icaoType}): ` +
              `la velocidad no se limita por la aeronave.`,
          ]
        : []),
      ...(profileAssumption !== undefined ? [profileAssumption] : []),
    ],
  };
}

export function buildScenario(draft: ScenarioDraft, ctx: BuildContext): BuiltScenario {
  const flights: Flight[] = [];
  const rejected: RejectedFlight[] = [];
  const assumptions: FlightAssumption[] = [];

  for (const seed of draft.flights) {
    const built = buildFlight(seed, ctx);
    if ('flight' in built) {
      flights.push(built.flight);
      for (const note of built.assumptions) {
        assumptions.push({ flightId: built.flight.id, callsign: built.flight.callsign, note });
      }
    } else {
      rejected.push(built);
    }
  }

  // La ventana del ejercicio la fijan los propios vuelos: desde el primero que entra hasta el
  // ultimo que sale, mas dos minutos de margen para que el diagrama no corte la ultima fila.
  const starts = flights.map((f) => f.entryTime);
  const ends = flights.map((f) => f.legs[f.legs.length - 1]?.eto ?? f.entryTime);
  const startTime = starts.length > 0 ? Math.min(...starts) : 0;
  const endTime = ends.length > 0 ? Math.max(...ends) : startTime;

  return {
    scenario: {
      id: draft.id,
      name: draft.name,
      configuration: draft.configuration,
      runwayInUse: draft.runwayInUse,
      sivigats: draft.sivigats,
      startTime,
      durationMin: Math.max(1, Math.ceil(endTime - startTime) + 2),
      weather: draft.weather,
      objective: draft.objective,
      flights,
    },
    rejected,
    assumptions,
  };
}
