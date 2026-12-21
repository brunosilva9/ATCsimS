/**
 * La strip del modo clase (N-26): la misma FlightProgressStrip de siempre, con cada casilla
 * convertida en un botón que se elige para tachar, escribir o marcar.
 *
 * Encima de lo impreso se dibujan las marcas del tablero, en el orden en que se hicieron: lo
 * tachado sigue visible y cruzado, y lo escrito va al lado o debajo, en su tinta. Lo que se
 * escribe en azul es lo que dijo el alumno, y si la casilla es una hora o un nivel que calcula el
 * motor, lleva al lado si coincide con el cálculo.
 *
 * Con las horas del sistema ocultas, esas casillas salen en blanco, como la ficha de la prueba:
 * el curso calcula y el instructor escribe lo que le dicen.
 */

import type { ReactNode } from 'react';

import type { Flight } from '@brunosilva9/atcsims-core';

import { FlightProgressStrip } from '../components/FlightProgressStrip.js';
import { Hhmm } from '../components/StripPrimitives.js';
import type { StripCell, StripField } from '../components/stripData.js';
import {
  cellView,
  parseClock,
  referenceFor,
  sameCell,
  sectorRange,
  validate,
  type Mark,
  type Reference,
  type Validation,
  type WrittenValue,
} from './board.js';
import { cx } from './cx.js';
import styles from './ClassStrip.module.css';

const FIELD_LABEL: Readonly<Record<StripField, string>> = {
  callsign: 'indicativo',
  ssr: 'código SSR',
  type: 'tipo de aeronave',
  tas: 'velocidad',
  adep: 'origen',
  ades: 'destino',
  fix: 'fix',
  time: 'hora',
  level: 'nivel',
  route: 'ruta',
};

/** «hora en UGOLA», «fix UGOLA», «nivel»: para la barra de la casilla y los lectores de pantalla. */
export function cellLabel(cell: StripCell): string {
  if (cell.fix === undefined) return FIELD_LABEL[cell.field];
  return cell.field === 'time' ? `hora en ${cell.fix}` : `${FIELD_LABEL[cell.field]} ${cell.fix}`;
}

function signed(delta: number, unit: string): string {
  return `${delta > 0 ? '+' : '−'}${Math.abs(delta)} ${unit}`;
}

export function validationUnit(reference: Reference): 'min' | 'ft' {
  return reference.kind === 'level' ? 'ft' : 'min';
}

/**
 * El veredicto en palabras, para el tooltip y la barra de la casilla elegida. Con las horas
 * ocultas no dice cuál es el valor calculado ni por cuánto se desvía: el curso todavía calcula.
 */
export function describeValidation(
  validation: Validation,
  unit: 'min' | 'ft',
  showComputed: boolean
): string {
  const assumed = validation.assumed
    ? ' El nivel calculado es interpolado, sin restricción publicada en el fix: decide el instructor.'
    : '';
  if (validation.verdict === 'UNREADABLE') {
    return unit === 'min'
      ? 'No se lee como hora: escriba HHMM o solo los minutos.'
      : 'No se lee como nivel: escriba 240, FL240 o 5000.';
  }
  if (!showComputed) {
    return (validation.verdict === 'CORRECT' ? 'Coincide con el cálculo.' : 'No coincide con el cálculo.') + assumed;
  }
  const off = validation.delta === 0 ? '' : ` (${signed(validation.delta, unit)})`;
  return validation.verdict === 'CORRECT'
    ? `Coincide con el cálculo: ${validation.expected}${off}, dentro de la tolerancia.${assumed}`
    : `No coincide: el cálculo da ${validation.expected}${off}.${assumed}`;
}

/** ✓ o ✗ junto a lo que dijo el alumno. El detalle va en el tooltip y en la barra de arriba. */
function Verdict({
  validation,
  unit,
  showComputed,
}: {
  readonly validation: Validation;
  readonly unit: 'min' | 'ft';
  readonly showComputed: boolean;
}) {
  const title = describeValidation(validation, unit, showComputed);
  if (validation.verdict === 'UNREADABLE') {
    return (
      <span className={styles.unreadable} title={title}>
        ?
      </span>
    );
  }
  const correct = validation.verdict === 'CORRECT';
  return (
    <span className={correct ? styles.ok : styles.bad} title={title}>
      <span aria-hidden="true">{correct ? '✓' : '✗'}</span>
      <span className={styles.srOnly}>{correct ? 'correcto' : 'no coincide'}</span>
    </span>
  );
}

function Written({
  written,
  cell,
  reference,
  showComputed,
}: {
  readonly written: WrittenValue;
  readonly cell: StripCell;
  readonly reference: Reference | null;
  readonly showComputed: boolean;
}) {
  const clock = cell.field === 'time' ? parseClock(written.value) : null;
  // Solo se valida lo del alumno (azul). También lo ya tachado: que estaba mal es parte de la clase.
  const validation =
    written.ink === 'pen' && reference !== null ? validate(reference, written.value) : null;
  return (
    <span className={cx(styles.written, written.ink === 'red' ? styles.inkRed : styles.inkPen)}>
      {/* El tachado cruza el valor y no el veredicto, que sigue a la vista. */}
      <span className={written.struck ? styles.struckValue : styles.value}>
        {clock !== null ? (
          <Hhmm time={clock} tone={written.ink === 'red' ? 'red' : 'pen'} />
        ) : (
          <span className={styles.writtenText}>{written.value}</span>
        )}
      </span>
      {validation !== null && reference !== null ? (
        <Verdict validation={validation} unit={validationUnit(reference)} showComputed={showComputed} />
      ) : null}
    </span>
  );
}

export interface ClassStripProps {
  readonly flight: Flight;
  readonly sector: number;
  readonly stripId: string;
  /** Las marcas de esta strip, en el orden en que se hicieron. */
  readonly marks: readonly Mark[];
  readonly showComputed: boolean;
  /** La casilla elegida, si es de esta strip. */
  readonly selectedCell: StripCell | null;
  readonly onSelectCell: (cell: StripCell) => void;
}

export function ClassStrip({
  flight,
  sector,
  stripId,
  marks,
  showComputed,
  selectedCell,
  onSelectCell,
}: ClassStripProps) {
  const renderCell = (cell: StripCell, content: ReactNode) => {
    const view = cellView(marks, stripId, cell);
    const reference = referenceFor(flight, sector, cell);
    const hidden = !showComputed && reference !== null;
    const selected = selectedCell !== null && sameCell(selectedCell, cell);
    return (
      <button
        type="button"
        className={cx(
          styles.cell,
          styles[cell.field],
          selected && styles.selected,
          view.highlighted && styles.marker
        )}
        aria-pressed={selected}
        onClick={(event) => {
          // La strip vive dentro de la fila: sin esto, el clic también elegiría la fila entera.
          event.stopPropagation();
          onSelectCell(cell);
        }}
      >
        <span className={styles.srOnly}>
          {flight.callsign}, {cellLabel(cell)}
          {hidden ? ', por calcular' : ''}:{' '}
        </span>
        {hidden ? null : (
          <span className={view.originalStruck ? styles.struckOriginal : styles.original}>
            {content}
          </span>
        )}
        {view.written.map((written) => (
          <Written
            key={written.markId}
            written={written}
            cell={cell}
            reference={reference}
            showComputed={showComputed}
          />
        ))}
      </button>
    );
  };

  return (
    <FlightProgressStrip
      flight={flight}
      variant={sector === 0 ? 'APP' : 'ACC'}
      {...sectorRange(flight, sector)}
      renderCell={renderCell}
    />
  );
}
