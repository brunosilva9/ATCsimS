/**
 * El ejercicio compartido sin servidor: el formato del enlace y del archivo .json (N-18).
 *
 * Dos formatos, el mismo contenido:
 *
 *   - **Enlace**: el escenario comprimido en el hash de la URL. El instructor copia el enlace y
 *     el alumno lo abre. Nada sale del navegador de ninguno de los dos.
 *   - **Archivo .json**: lo que el alumno descarga al entregar y el instructor vuelve a cargar.
 *     Lleva el escenario Y la lista de instrucciones, que es lo que se corrige.
 *
 * Vive en core para que ATCsimS y el simulador radar decodifiquen el mismo enlace con la misma
 * funcion: una copia del formato se desincroniza el dia que cambie PAYLOAD_VERSION. Lo que usa
 * `window` o el DOM (armar el enlace absoluto, descargar el archivo) queda en la app.
 */

import * as lzString from 'lz-string';

import type { ExamAnswers } from './exam.js';
import type { Instruction, Scenario } from './types.js';

/**
 * lz-string es CommonJS. En Node con ESM (las pruebas de quien instala el paquete) sus nombres no
 * se ven y todo llega en `default`; en un bundler llegan los dos. Se toma el que exista.
 */
const lz: typeof lzString = (lzString as typeof lzString & { default?: typeof lzString }).default ?? lzString;

/** Version del formato. Si cambia la forma del escenario, esto sube y se puede migrar. */
export const PAYLOAD_VERSION = 1;

/**
 * Como se trabaja el ejercicio.
 *
 *  - `practice`: el sistema calcula las horas y el alumno trabaja el trafico.
 *  - `exam`: el alumno calcula a mano y el sistema no le dice si acierta. Solo el profesor
 *    ve la correccion, al abrir la entrega.
 */
export type ExerciseMode = 'practice' | 'exam';

export interface Payload {
  readonly version: number;
  readonly scenario: Scenario;
  readonly instructions: readonly Instruction[];
  /** Ausente = practica, por compatibilidad con los enlaces ya repartidos. */
  readonly mode?: ExerciseMode;
  /** En prueba: si ademas de calcular, el alumno tiene que separar el trafico. */
  readonly allowInstructions?: boolean;
  /** En prueba: lo que el alumno escribio. Va en la entrega, nunca en el enlace de partida. */
  readonly answers?: ExamAnswers;
  /**
   * Lo que el motor tuvo que suponer al calcular este ejercicio. Viaja con el porque sin esto
   * el profesor no puede distinguir un error del alumno de un hueco de las planillas.
   */
  readonly assumptions?: readonly { readonly flightId: string; readonly note: string }[];
  /** Quien entrega. Vacio en un enlace del instructor. */
  readonly student?: string;
  readonly submittedAt?: string;
}

export function encodePayload(payload: Payload): string {
  return lz.compressToEncodedURIComponent(JSON.stringify(payload));
}

export type DecodeResult =
  | { readonly ok: true; readonly payload: Payload }
  | { readonly ok: false; readonly message: string };

export function decodePayload(encoded: string): DecodeResult {
  const json = lz.decompressFromEncodedURIComponent(encoded);
  if (json === null || json === '') {
    return { ok: false, message: 'El enlace está incompleto o se cortó al copiarlo.' };
  }
  return parsePayload(json);
}

export function parsePayload(json: string): DecodeResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, message: 'El archivo no es JSON válido.' };
  }

  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, message: 'El archivo no tiene la forma de un ejercicio.' };
  }

  const payload = raw as Partial<Payload>;
  if (payload.scenario === undefined || !Array.isArray(payload.scenario.flights)) {
    return { ok: false, message: 'El archivo no contiene un escenario con vuelos.' };
  }
  if (payload.version !== PAYLOAD_VERSION) {
    return {
      ok: false,
      message:
        `El archivo es de la versión ${String(payload.version)} y esta app lee la ` +
        `${PAYLOAD_VERSION}. Vuelve a exportarlo desde la versión con la que se creó.`,
    };
  }

  return {
    ok: true,
    payload: {
      version: PAYLOAD_VERSION,
      scenario: payload.scenario,
      instructions: payload.instructions ?? [],
      ...(payload.mode !== undefined ? { mode: payload.mode } : {}),
      ...(payload.allowInstructions !== undefined
        ? { allowInstructions: payload.allowInstructions }
        : {}),
      ...(payload.answers !== undefined ? { answers: payload.answers } : {}),
      ...(payload.assumptions !== undefined ? { assumptions: payload.assumptions } : {}),
      ...(payload.student !== undefined ? { student: payload.student } : {}),
      ...(payload.submittedAt !== undefined ? { submittedAt: payload.submittedAt } : {}),
    },
  };
}
