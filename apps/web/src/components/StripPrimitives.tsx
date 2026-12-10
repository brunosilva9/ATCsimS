/**
 * Piezas compartidas entre las dos fichas: la calculada (FlightProgressStrip) y la en blanco
 * (ExamStrip). Antes cada una tenia su propio `Hhmm` y su propio numero de nivel, con el mismo
 * CSS copiado a mano en dos archivos — bastaba con tocar uno para que se desalinearan. Aqui hay
 * un solo lugar que decide como se escribe una hora o un nivel en cualquier strip.
 */

import { formatHhmm, splitHhmm } from '@brunosilva9/atcsims-core';

import { useTelephony } from './OperatorsContext.js';
import styles from './StripPrimitives.module.css';

export type TimeTone = 'printed' | 'pen' | 'struck';

/** Nivel de vuelo a como se escribe en la strip: 24000 -> "240". */
export function levelLabel(valueFt: number): string {
  return String(Math.round(valueFt / 100)).padStart(3, '0');
}

/**
 * La hora como la escribe el controlador: hora grande, minutos en exponente. El tooltip explica
 * como se calculo — la distancia, la GS y de donde salio, no solo repetir la hora que ya se lee.
 */
export function Hhmm({
  time,
  tone,
  detail,
}: {
  readonly time: number;
  readonly tone: TimeTone;
  readonly detail?: string | undefined;
}) {
  const { hours, minutes } = splitHhmm(time);
  return (
    <span className={`${styles.time} ${styles[tone]}`} title={detail ?? formatHhmm(time)}>
      <span className={styles.timeHours}>{hours}</span>
      <sup className={styles.timeMinutes}>{minutes}</sup>
    </span>
  );
}

/** El nivel escrito en la strip, en la misma tipografia en cualquiera de las dos fichas. */
export function LevelBadge({
  valueFt,
  superseded = false,
}: {
  readonly valueFt: number;
  readonly superseded?: boolean;
}) {
  return (
    <span className={superseded ? styles.levelStruck : styles.level}>{levelLabel(valueFt)}</span>
  );
}

/**
 * Callsign radiotelefónico del vuelo («SKY» para SKU101), impreso junto al código SSR: es como se
 * llama al vuelo por radio, y el controlador lo lee en la strip sin tener que recordarlo (N-15).
 * Si el operador no lo tiene cargado no se escribe nada: la strip no inventa un nombre.
 */
export function TelephonyTag({ callsign }: { readonly callsign: string }) {
  const designator = useTelephony(callsign);
  if (designator === null) return null;
  return (
    <span className={styles.telephony} title={`Callsign radiotelefónico: ${designator}`}>
      {designator}
    </span>
  );
}
