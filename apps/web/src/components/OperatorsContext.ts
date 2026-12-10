/**
 * Operadores de la base para las strips, que muestran el callsign radiotelefónico de cada vuelo
 * (N-15). Llegan por contexto y no leyendo el store: la strip es una pieza de papel que se dibuja
 * igual en pruebas y en impresión, y el store arrastra la inicialización de Firebase. Sin
 * proveedor no hay operadores, y la strip muestra solo el indicativo escrito.
 */

import { createContext, useContext, useMemo } from 'react';

import { telephonyDesignator, type Operator } from '@brunosilva9/atcsims-core';

export const OperatorsContext = createContext<readonly Operator[]>([]);

/** Callsign radiotelefónico del vuelo («SKY»), o null si su operador no lo tiene cargado. */
export function useTelephony(callsign: string): string | null {
  const operators = useContext(OperatorsContext);
  return useMemo(() => telephonyDesignator(callsign, operators), [callsign, operators]);
}
