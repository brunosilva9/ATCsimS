/**
 * Callsign radiotelefónico de un vuelo (N-15): el designador del Doc 8585 de OACI con que se
 * llama al vuelo por radio («SKY» para SKU, «SPEEDBIRD» para BAW). Lo muestran las strips y lo
 * dice la voz del simulador radar.
 *
 * Solo un indicativo de aerolínea (tres letras y un número) tiene designador: una matrícula o un
 * indicativo especial se dice tal como se escribe. Si el operador no tiene designador cargado no
 * se inventa uno: se devuelve null y el vuelo se sigue llamando por su indicativo escrito.
 */

import type { Operator } from './types.js';

/** Tres letras del operador y el número de vuelo, que puede terminar en letras (LAN345, SKU11A). */
const AIRLINE_CALLSIGN = /^([A-Z]{3})(\d[A-Z0-9]*)$/;

/** Prefijo OACI del operador de un indicativo de aerolínea, o null si no lo es. */
export function airlinePrefix(callsign: string): string | null {
  const match = AIRLINE_CALLSIGN.exec(callsign.trim().toUpperCase());
  return match === null ? null : (match[1] as string);
}

/** Designador radiotelefónico del operador de un indicativo, o null si no hay uno cargado. */
export function telephonyDesignator(callsign: string, operators: readonly Operator[]): string | null {
  const prefix = airlinePrefix(callsign);
  if (prefix === null) return null;
  const designator = operators.find((o) => o.icaoPrefix.trim().toUpperCase() === prefix)?.telephony?.trim();
  return designator === undefined || designator === '' ? null : designator;
}
