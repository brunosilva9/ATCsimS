/**
 * Tipos del dominio. Traduccion de docs/MODELO_DATOS.md.
 *
 * Regla: los campos que la planilla puede no traer son `| null` explicito, nunca un cero
 * silencioso. Si a un procedimiento le falta una distancia, el tipo lo dice y el motor se
 * niega a calcular (fue el caso de ASIMO7D hasta que se corrigio, ver data/README.md).
 */

// ---------------------------------------------------------------- primitivas

/** Minutos desde medianoche UTC. Las strips trabajan en HHMM y los ejercicios no cruzan husos. */
export type UtcMinutes = number;

export type Configuration = 'NORTE' | 'SUR';
export type ProcedureType = 'STAR' | 'SID';

export type FixType =
  | 'WAYPOINT'
  | 'VOR'
  | 'NDB'
  | 'DME_FIX'
  // Punto definido por altitud, no por posicion: el viraje ocurre al alcanzarla (DONTI5B).
  | 'ALTITUDE_POINT';

// ------------------------------------------------------------- base estatica

export interface Fix {
  readonly id: string | null;
  readonly ident: string;
  readonly name: string;
  readonly type: FixType;
  readonly lat: number | null;
  readonly lon: number | null;
  readonly elevationFt: number | null;
  readonly scope: string;
  readonly meaFt: number | null;
  readonly mclFt: number | null;
  /** true = no venia en la base; se creo porque un procedimiento o aerovia lo citaba. */
  readonly _inferred?: boolean;
  /**
   * Punto DME (N-13): radioayuda, radial magnetico desde ella y distancia que lo definen. La
   * publicacion da estos tres datos y no la coordenada; /admin calcula la posicion con ellos
   * (`dmeFixPosition`). Van los tres o ninguno.
   */
  readonly dmeNavaid?: string;
  readonly dmeRadialDeg?: number;
  readonly dmeDistanceNm?: number;
  /**
   * Solo en una radioayuda VOR: declinacion de la estacion, en grados, positiva al este. Es la
   * que convierte sus radiales en rumbos verdaderos, y puede diferir de la variacion de hoy.
   */
  readonly stationDeclinationDeg?: number;
  /**
   * De donde salen la posicion y la elevacion, y la declinacion de la estacion (N-13). Van por
   * separado porque una radioayuda puede tener la posicion de la planilla y la declinacion de
   * OurAirports. Ausente = sin declarar (los fixes de las planillas).
   */
  readonly positionSource?: PositionSource;
  readonly stationDeclinationSource?: PositionSource;
}

export interface ProcedureLeg {
  readonly seq: number;
  readonly fix: string;
  /** Distancia restante al fix final. Es el dato con el que calcula la planilla. */
  readonly distToEndNm: number | null;
  /** Derivada de distToEndNm. En una STAR el primer tramo es null: no hay tramo previo. */
  readonly legDistNm: number | null;
  readonly distFromOriginNm?: number | null;
  /** Minutos que la planilla asigna a este tramo, cuando se pudieron alinear. */
  readonly sourceTimeMin?: number;
  /** GS que implican legDistNm y sourceTimeMin. Es el perfil real del instructor. */
  readonly sourceGsKt?: number;
  /**
   * Ventana de altitud publicada SOBRE ESTE FIX (hoja 05_STAR, columnas Alt Min / Alt Max).
   * No es un piso ni un techo del procedimiento entero: en UMKAL7C vale 24000/24000 sobre
   * UMKAL porque ese es el nivel al que se entra a la llegada.
   */
  readonly minAltFt?: number;
  readonly maxAltFt?: number;
  /** Velocidad maxima publicada en el fix. Se guarda pero el motor todavia no la impone. */
  readonly maxSpeedKt?: number;
  readonly atcRestriction?: string;
  readonly navaid?: string;
}

export interface Procedure {
  readonly ident: string;
  readonly type: ProcedureType;
  readonly runway: string;
  readonly configuration: Configuration;
  readonly requiresSivigats: boolean;
  readonly entryFix: string | null;
  readonly exitFix: string;
  readonly totalDistNm: number | null;
  readonly legs: readonly ProcedureLeg[];
  readonly sourceTotalTimeMin?: number;
  /**
   * Solo STAR. Aerovia(s) que alimentan el fijo de entrada (hoja CIRC-STAR-SID). La usa
   * originRegions.ts para saber de que corredor geografico viene esta STAR.
   */
  readonly entryAirways?: readonly string[];
  /** Presente = la planilla tiene un problema en este procedimiento. */
  readonly _review?: string;
}

export interface PerformanceLevel {
  readonly level: string;
  readonly altFt: number;
  readonly iasKt: number | null;
  readonly gsKt: number | null;
  readonly nmPerMin: number | null;
  readonly ftPerMin: number | null;
  readonly note: string | null;
  /** Fixes donde ese nivel debe estar alcanzado. */
  readonly fixes: readonly string[];
}

/** La tabla completa, ordenada de mayor a menor altitud. El motor la recibe como parametro. */
export type PerformanceTable = readonly PerformanceLevel[];

/**
 * Categoria de performance de un tipo de aeronave (N-07). Decide con que tabla vuela: la de jet
 * es la tabla comun (`performance`); las otras dos tienen tabla propia (`categoryPerformance`).
 */
export type AircraftCategory = 'jet' | 'turbohelice' | 'piston';

/** Las categorias con tabla propia. */
export type ProfileCategory = Exclude<AircraftCategory, 'jet'>;

/**
 * Un nivel de la tabla de una categoria con tabla propia. Pocos niveles: el motor toma el nivel
 * tabulado mas cercano por debajo, igual que con la tabla de jet.
 */
export interface CategoryPerformanceLevel {
  readonly category: ProfileCategory;
  readonly level: string;
  readonly altFt: number;
  /**
   * null = el nivel existe pero el dato aun no se cargo. Una tabla con un solo hueco no se usa
   * (ver `categoryProfile`): los vuelos de esa categoria siguen con la de jet y se declara.
   */
  readonly gsKt: number | null;
  readonly climbFtPerMin: number | null;
}

/** La tabla completa de una categoria, tal como se uso para calcular un vuelo. */
export interface CategoryProfile {
  readonly category: ProfileCategory;
  readonly levels: readonly {
    readonly level: string;
    readonly altFt: number;
    readonly gsKt: number;
    readonly climbFtPerMin: number;
  }[];
}

export interface HoldingPattern {
  readonly fix: string;
  readonly lowerLevelFt: number | null;
  readonly upperLevelFt: number | null;
  readonly mclFt: number | null;
  readonly note: string | null;
  /*
   * La forma de la espera, como la dibuja la carta (N-27). No sale de ninguna planilla: la carga
   * el ATC desde /admin. Ausente, la base no tiene la forma y el simulador radar vuela la estándar
   * OACI. El motor de ATCsimS no la usa: sus horas de paso no dependen de la espera.
   */
  /** Rumbo magnético de acercamiento al fix, de 1 a 360. Va junto con `turn`. */
  readonly inboundCourseDeg?: number;
  /** Sentido de los virajes: `R` a la derecha (el estándar), `L` a la izquierda. */
  readonly turn?: 'L' | 'R';
  /** Tiempo de alejamiento publicado. Sin él ni `legNm`, el estándar: 1 min hasta 14000 ft y 1,5 min encima. */
  readonly legMinutes?: number;
  /** Alejamiento en NM, para la espera que se publica por distancia. No va junto con `legMinutes`. */
  readonly legNm?: number;
  /** Velocidad máxima publicada (IAS). Sin ella, la tabla OACI. */
  readonly maxIasKt?: number;
}

export interface SeparationMinimum {
  readonly runway: string;
  readonly sivigats: boolean;
  readonly withDepartures: boolean | null;
  readonly lvp: boolean;
  readonly value: number;
  readonly unit: 'NM' | 'MIN';
}

export interface AircraftType {
  readonly icao: string;
  readonly name: string;
  /**
   * null = el tipo existe pero sus velocidades aun no se cargaron. Un tipo sin las dos no se usa
   * en el calculo (ver `speedRangeOf`): se comporta como un tipo desconocido.
   */
  readonly minSpeedKt: number | null;
  readonly maxSpeedKt: number | null;
  readonly wake: string | null;
  readonly vappKt: number | null;
  /** Ausente = sin clasificar: se calcula con la performance de jet (ver `profileFor`). */
  readonly category?: AircraftCategory;
}

export interface Airway {
  readonly ident: string;
  readonly levels: 'upper' | 'lower' | 'both';
  readonly fixes: readonly string[] | null;
  readonly segments?: readonly (readonly string[])[];
}

export interface Runway {
  readonly aerodrome: string;
  readonly ident: string;
  readonly magCourse: number | null;
  readonly lengthM: number | null;
  readonly ils: boolean;
  readonly rnav: boolean;
  readonly configuration: Configuration;
  /**
   * Umbral de este sentido de pista (N-13): cada documento es un sentido (17L, 35R), asi que los
   * dos umbrales de una pista fisica estan en sus dos documentos. Los lee el simulador radar.
   */
  readonly thresholdLat?: number;
  readonly thresholdLon?: number;
  readonly thresholdElevationFt?: number;
  /** De donde salen las coordenadas y la elevacion del umbral. */
  readonly positionSource?: PositionSource;
}

// ------------------------------------------------ base que el motor no calcula
// Colecciones que no entran al calculo de horas de paso: las leen el editor, /admin y el
// simulador radar. Estan aqui (N-14) para que ATCsimS y el radar lean la misma forma y un campo
// nuevo llegue a los dos con la version del paquete.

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
   * Callsign radiotelefonico: el designador del Doc 8585 de OACI («LAN», «SKY») con que se dice el
   * indicativo por radio (N-15). Lo imprimen las strips y lo dice la voz del simulador radar. Se
   * llama `telephony` y no `callSign` para no confundirlo con `Flight.callsign`, el indicativo
   * escrito (SKU101). Ausente = sin cargar.
   */
  readonly telephony?: string;
}

/** Un bloque de la coleccion `ssrBlocks`: 8 codigos que se asignan a los vuelos sin repetirse. */
export interface SsrBlock {
  readonly base: string;
  readonly series: string;
  readonly codes: readonly string[];
}

/** Una posicion de control de la coleccion `units`, con sus frecuencias. */
export interface ControlUnit {
  readonly id: string;
  readonly name: string;
  readonly frequencies: readonly number[];
  readonly _review?: string;
}

export interface Radar {
  readonly equipment: string;
  readonly type: string;
  readonly rangeNm: number;
  /** Vueltas por minuto. Los documentos anteriores a N-13 lo traen como `rpn`. */
  readonly rpm: number;
  readonly unit: string;
  /** Posicion y elevacion de la antena (N-13). Sin ellas el simulador radar no genera blancos. */
  readonly lat?: number;
  readonly lon?: number;
  readonly elevationFt?: number;
}

/** El documento unico `tma/scel`. */
export interface Tma {
  readonly aerodrome: string;
  readonly name: string;
  readonly transitionAltitudeFt: number;
  /** Informativo: el nivel de cada ejercicio sale de su QNH (`transitionLevelFor`). */
  readonly transitionLevel: string;
  readonly configurations: readonly string[];
  readonly runwaysByConfiguration: Readonly<Record<string, readonly string[]>>;
  readonly _review?: string;
  readonly _reviewTransitionLevel?: string;
}

/**
 * Tamaño del aeródromo (N-05), con las categorías de OurAirports: fija el símbolo del mapa. No es
 * una clasificación OACI ni dice si el aeródromo es público.
 */
export type AerodromeType = 'large' | 'medium' | 'small' | 'heliport' | 'seaplane';

/**
 * De dónde salen la posición y la elevación de un aeródromo, un fix o un umbral (N-05, N-13), y
 * la declinación de un VOR. OurAirports no garantiza exactitud: la marca dice qué registros hay
 * que contrastar con el AIP antes de usarlos en un cálculo.
 */
export type PositionSource = 'ourairports' | 'aip' | 'dependencia';

/** Los codigos OACI de origen y destino; no sale de ninguna planilla. */
export interface Aerodrome {
  readonly icao: string;
  readonly name: string | null;
  /** Posicion y elevacion (N-13). Ausentes mientras no se carguen. */
  readonly lat?: number;
  readonly lon?: number;
  readonly elevationFt?: number;
  /** Grados, positiva al este (N-13). El simulador radar usa la de SCEL. */
  readonly magneticVariationDeg?: number;
  /** Código IATA («SCL»), cuando lo tiene. */
  readonly iata?: string;
  /** País, ISO 3166-1 alfa-2 («CL»). Permite cargar el mapa por región (N-05). */
  readonly country?: string;
  readonly type?: AerodromeType;
  readonly positionSource?: PositionSource;
}

/** Vértice de un polígono, en grados decimales WGS84: sur y oeste negativos. */
export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

/**
 * Clase de espacio aéreo (N-23). FIR, TMA y CTR son los de AIP ENR 2.1 que planifica N-05; las
 * áreas restringidas, peligrosas y prohibidas, las de ENR 5.1.
 */
export type AirspaceType = 'FIR' | 'TMA' | 'CTR' | 'RESTRICTED' | 'DANGER' | 'PROHIBITED';

/**
 * Un espacio aéreo con su polígono y sus límites verticales (N-23). Los límites van en pies sobre
 * el nivel del mar; un nivel de vuelo, en sus pies (FL245 = 24 500).
 */
export interface Airspace {
  /** Designador publicado: «SC-R27». */
  readonly id: string;
  readonly type: AirspaceType;
  readonly name: string;
  /** Vértices en orden, sin repetir el primero al final. */
  readonly polygon: readonly LatLon[];
  /** 0 es la superficie (GND). */
  readonly lowerFt: number;
  /** null a propósito: sin límite superior (UNL). */
  readonly upperFt: number | null;
  /** Sección y enmienda del AIP de donde sale. */
  readonly source?: string;
}

/**
 * Un sector de la carta de altitudes mínimas de vigilancia ATC (MRVAC) de SCEL (N-23): bajo su
 * altitud, la alerta de altitud mínima (MSAW) del simulador radar avisa.
 */
export interface MinimumAltitudeSector {
  /** Nombre del sector en la carta: «CHAPE». */
  readonly id: string;
  readonly altitudeFt: number;
  /** Vértices en orden, sin repetir el primero al final. */
  readonly polygon: readonly LatLon[];
  /** La carta de la que sale, con su enmienda y fecha: cambia cuando se publica otra. */
  readonly chart: string;
}

/**
 * La identidad fija de un indicativo comercial (operador y ruta), separada de `sampleFlights`,
 * que es solo el tipo de aeronave de ejemplo.
 */
export interface FlightRoute {
  readonly callsign: string;
  readonly operator: string;
  readonly adep: string;
  readonly ades: string;
  readonly category: 'comercial' | 'privado';
}

// ----------------------------------------------------------------- escenario

export type FlightKind = 'ARRIVAL' | 'DEPARTURE' | 'OVERFLIGHT';

export interface Weather {
  readonly qnhHpa: number;
  readonly transitionLevel: string;
  readonly vmc: boolean;
  readonly visibilityM: number | null;
  readonly ceilingFt: number | null;
  readonly lvp: boolean;
}

/** Un paso calculado del vuelo: el fix, el nivel y las horas. */
export interface FlightLeg {
  readonly seq: number;
  readonly fix: string;
  readonly levelFt: number | null;
  /** Estimada original, la de arriba en la strip. Nunca se sobrescribe. */
  readonly eto: UtcMinutes;
  /** Estimada tras una instruccion, la de abajo en la strip. null mientras no cambie nada. */
  readonly revisedEto: UtcMinutes | null;
  /** Hora real de paso, la anota el alumno. */
  readonly ato: UtcMinutes | null;
  readonly gsKt: number;
  /**
   * GS que la planilla asigna a este tramo, cuando la trae (7 de 21 procedimientos).
   * Se conserva para que un recalculo posterior siga reproduciendo los numeros de ATC en vez
   * de caer a la tabla de performance. Un cambio de nivel la anula: el perfil publicado deja
   * de aplicar en cuanto el avion sale de el.
   */
  readonly sourceGsKt: number | null;
  /** Millas de este tramo. 0 en el fix de entrada de una STAR. Un directo la acorta. */
  readonly legDistNm: number;
  /** Minutos exactos de este tramo, sin redondear. 0 en el fix de entrada de una STAR. */
  readonly legTimeMin: number;
  /**
   * Minutos detenido SOBRE este fix: una espera. Normalmente 0.
   *
   * Va aparte de `legTimeMin` para que la hora de cualquier punto se pueda reconstruir desde
   * la hora de entrada sumando valores exactos. Si el recalculo arrancara desde una hora ya
   * redondeada al minuto, cada instruccion meteria hasta un minuto de error.
   */
  readonly delayMin: number;
  readonly assignedSpeedKt: number | null;
  readonly restriction: string | null;
  /**
   * La GS del perfil superaba el tope de la aeronave y se uso el tope (ver `Flight.speedCap`).
   * Ausente en los ejercicios calculados antes de que existiera el tope.
   */
  readonly speedCapped?: boolean;
}

/**
 * Velocidad maxima a la que puede volar un vuelo: la menor entre la TAS de su plan de vuelo y
 * la velocidad maxima de su tipo. `source` dice cual de las dos fue.
 */
export interface SpeedCap {
  readonly kt: number;
  readonly source: 'tas' | 'type';
}

export interface Flight {
  readonly id: string;
  readonly callsign: string;
  readonly ssr: string;
  readonly icaoType: string;
  readonly registration: string | null;
  readonly tasKt: number;
  readonly adep: string;
  readonly ades: string;
  /** Prefijo del operador (ej. "LAN"). null si no tiene uno asignado (aviacion general/privado). */
  readonly operator: string | null;
  readonly kind: FlightKind;
  readonly procedureIdent: string | null;
  readonly airway: string | null;
  readonly cruiseLevelFt: number;
  readonly entryTime: UtcMinutes;
  readonly transferFix: string | null;
  readonly legs: readonly FlightLeg[];
  /**
   * Tope de GS de este vuelo. Ausente = no hay TAS ni velocidad maxima del tipo, o el ejercicio
   * se calculo antes de que existiera el tope: en los dos casos la GS es la del perfil.
   */
  readonly speedCap?: SpeedCap;
  /**
   * Tabla de GS y ascenso de la categoria del vuelo, copiada al calcularlo para que un recalculo
   * posterior use la misma. Ausente = performance de jet.
   */
  readonly profile?: CategoryProfile;
}

export interface Scenario {
  readonly id: string;
  readonly name: string;
  readonly configuration: Configuration;
  readonly runwayInUse: string;
  readonly sivigats: boolean;
  readonly startTime: UtcMinutes;
  readonly durationMin: number;
  readonly weather: Weather;
  readonly objective: string;
  readonly flights: readonly Flight[];
}

// ------------------------------------------------------------- instrucciones

export type InstructionKind =
  | 'LEVEL_CHANGE'
  | 'SPEED_RESTRICTION'
  | 'VECTOR'
  | 'DIRECT'
  | 'HOLD'
  | 'TRANSFER';

export interface Instruction {
  readonly id: string;
  readonly time: UtcMinutes;
  readonly flightId: string;
  readonly kind: InstructionKind;
  /** Desde que fix aplica. null = desde el proximo que el vuelo no haya cruzado. */
  readonly fromFix: string | null;
  readonly levelFt?: number;
  readonly speedKt?: number;
  /** Fix al que se manda directo (DIRECT). */
  readonly targetFix?: string;
  /** Minutos de espera (HOLD). Un circuito estandar son 4. */
  readonly holdMinutes?: number;
  /** Millas de mas que anaden los vectores (VECTOR). */
  readonly extraTrackNm?: number;
  readonly note?: string;
}

// ---------------------------------------------------------------- conflictos

export type ConflictKind = 'SAME_FIX' | 'IN_TRAIL' | 'CROSSING';
export type ConflictSeverity = 'LOSS' | 'MARGINAL';

export interface Conflict {
  readonly id: string;
  readonly kind: ConflictKind;
  readonly severity: ConflictSeverity;
  readonly fix: string;
  readonly time: UtcMinutes;
  readonly flightIds: readonly [string, string];
  readonly verticalFt: number;
  readonly timeGapMin: number;
  /** Que minima se aplico y de donde salio. */
  readonly appliedMinimum: {
    readonly value: number;
    readonly unit: 'NM' | 'MIN';
    readonly source: string;
  };
  readonly description: string;
}

/**
 * Que alcance tuvo la deteccion. `approachOnly` significa que los conflictos en ruta se
 * verificaron con valores provisionales porque faltan las minimas reales (P-03 del informe
 * a ATC): la interfaz tiene que decirlo en vez de dar por limpio el ejercicio.
 */
export interface ConflictReport {
  readonly conflicts: readonly Conflict[];
  readonly coverage: 'approachOnly' | 'full';
  readonly notes: readonly string[];
}

// ------------------------------------------------------------------ corrida

export interface Run {
  readonly id: string;
  readonly scenarioId: string;
  readonly student: string;
  readonly startedAt: string;
  readonly submittedAt: string | null;
  readonly instructions: readonly Instruction[];
}
