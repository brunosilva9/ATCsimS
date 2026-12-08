/**
 * Compartir e intercambiar ejercicios sin servidor: la parte que necesita el navegador.
 *
 * El formato del enlace y del archivo (Payload, encodePayload, decodePayload, parsePayload) esta
 * en core desde N-18, para que el simulador radar lea los mismos enlaces. Aqui queda lo que usa
 * `window` o el DOM.
 */

import { encodePayload, type Payload } from '@brunosilva9/atcsims-core';

/** Enlace absoluto a la sesion del alumno con el ejercicio dentro. */
export function exerciseLink(payload: Payload): string {
  const { origin, pathname } = window.location;
  return `${origin}${pathname}#/exercise?e=${encodePayload(payload)}`;
}

/** Descarga el ejercicio como archivo, que es lo que el alumno entrega. */
export function downloadPayload(payload: Payload, filename: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
