/**
 * La strip del modo clase (N-26): la misma FlightProgressStrip de siempre, con cada casilla
 * convertida en un botón que se elige para tachar, escribir o marcar.
 *
 * Encima de lo impreso se dibujan las marcas del tablero, en el orden en que se hicieron: lo
 * tachado sigue visible y cruzado, y lo escrito va al lado o debajo, en su tinta. Lo que se
 * escribe en azul es lo que dijo el alumno, y si la casilla es algo que calcula el motor (hora,
 * nivel o velocidad de un punto), lleva al lado si coincide con el cálculo.
 *
 * Con doble clic sobre un fix se abren las tres casillas de la ficha de prueba (H, N y V): el
 * instructor escribe lo que dice el alumno y la strip lo muestra bajo la hora del fix, validado.
 *
 * Con el cálculo oculto, las casillas calculadas salen en blanco, como la ficha de la prueba: el
 * curso calcula y el instructor escribe lo que le dicen.
 */

import { useRef, useState, type ReactNode } from 'react';

import type { Flight } from '@brunosilva9/atcsims-core';

import { FlightProgressStrip } from '../components/FlightProgressStrip.js';
import { Hhmm } from '../components/StripPrimitives.js';
import { levelLabel, type StripCell, type StripField } from '../components/stripData.js';
import {
  FIELD_INPUT,
  cellView,
  currentAnswer,
  editableFixes,
  parseClock,
  referenceFor,
  sameCell,
  sanitizeInput,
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
  tas: 'velocidad del plan (TAS)',
  adep: 'origen',
  ades: 'destino',
  fix: 'fix',
  time: 'hora',
  level: 'nivel',
  gs: 'velocidad',
  route: 'ruta',
};

/** «hora en UGOLA», «fix UGOLA», «nivel»: para la barra de la casilla y los lectores de pantalla. */
export function cellLabel(cell: StripCell): string {
  if (cell.fix === undefined) return FIELD_LABEL[cell.field];
  return cell.field === 'fix' ? `fix ${cell.fix}` : `${FIELD_LABEL[cell.field]} en ${cell.fix}`;
}

function signed(delta: number, unit: string): string {
  return `${delta > 0 ? '+' : '−'}${Math.abs(delta)} ${unit}`;
}

export type ValidationUnit = 'min' | 'ft' | 'kt';

export function validationUnit(reference: Reference): ValidationUnit {
  return reference.kind === 'level' ? 'ft' : reference.kind === 'speed' ? 'kt' : 'min';
}

const UNREADABLE: Readonly<Record<ValidationUnit, string>> = {
  min: 'No se lee como hora: escriba HHMM o solo los minutos.',
  ft: 'No se lee como nivel: escriba 240, FL240 o 5000.',
  kt: 'No se lee como velocidad: escriba los nudos, por ejemplo 250.',
};

/**
 * El veredicto en palabras, para el tooltip y la barra de la casilla elegida. Con el cálculo
 * oculto no dice cuál es el valor calculado ni por cuánto se desvía: el curso todavía calcula.
 */
export function describeValidation(
  validation: Validation,
  unit: ValidationUnit,
  showComputed: boolean
): string {
  const assumed = validation.assumed
    ? ' El nivel calculado es interpolado, sin restricción publicada en el fix: decide el instructor.'
    : '';
  if (validation.verdict === 'UNREADABLE') return UNREADABLE[unit];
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
  readonly unit: ValidationUnit;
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

/** Lo que se escribe en las tres casillas de un fix, como texto: se valida al dibujarlo. */
export interface FixValues {
  readonly time: string;
  readonly level: string;
  readonly gs: string;
}

const EDIT_ROWS: readonly {
  readonly key: keyof FixValues;
  readonly tag: string;
  readonly placeholder: string;
  readonly label: string;
}[] = [
  { key: 'time', tag: 'H', placeholder: 'hhmm', label: 'Hora' },
  { key: 'level', tag: 'N', placeholder: 'FL', label: 'Nivel' },
  { key: 'gs', tag: 'V', placeholder: 'kt', label: 'Velocidad' },
];

/**
 * Las casillas H, N y V de la ficha de prueba, sobre un fix. Enter guarda y pasa al fix
 * siguiente, como quien lee la strip de corrido; salir con el mouse o con Tab guarda y cierra;
 * Escape cierra sin guardar.
 */
function FixEditor({
  callsign,
  fix,
  initial,
  onSave,
  onCancel,
}: {
  readonly callsign: string;
  readonly fix: string;
  readonly initial: FixValues;
  readonly onSave: (values: FixValues, advance: boolean) => void;
  readonly onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  // Al pasar al fix siguiente este editor desaparece, y el navegador puede avisar que perdió el
  // foco: sin esto se guardaría dos veces y se cerraría el editor nuevo.
  const closed = useRef(false);
  const finish = (save: boolean, advance: boolean) => {
    if (closed.current) return;
    closed.current = true;
    if (save) onSave(values, advance);
    else onCancel();
  };
  return (
    <form
      className={styles.editor}
      aria-label={`Respuesta del alumno en ${fix}`}
      onSubmit={(event) => {
        event.preventDefault();
        finish(true, true);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        // Escape cierra el editor, no deselecciona la casilla (eso lo hace el tablero).
        event.stopPropagation();
        finish(false, false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish(true, false);
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {EDIT_ROWS.map((row, index) => (
        <label key={row.key} className={styles.editRow}>
          <span className={styles.rowTag}>{row.tag}</span>
          <input
            className={styles.editInput}
            value={values[row.key]}
            // El editor aparece por pedido explícito (doble clic o Enter en el fix anterior).
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus={index === 0}
            inputMode="numeric"
            maxLength={FIELD_INPUT[row.key].maxLength}
            autoComplete="off"
            placeholder={row.placeholder}
            aria-label={`${row.label} de ${callsign} en ${fix}`}
            onChange={(event) => {
              // Solo lo que la casilla pide: cifras, y no más de las que caben.
              const value = sanitizeInput(FIELD_INPUT[row.key], event.target.value);
              setValues((v) => ({ ...v, [row.key]: value }));
            }}
          />
        </label>
      ))}
      <button type="submit" className={styles.srOnly} tabIndex={-1}>
        Guardar
      </button>
    </form>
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
  /**
   * El fix donde debería estar el vuelo a la hora del reloj (o al que se dirige) y la frase que
   * lo dice. Si el fix no está en esta strip, no se marca nada.
   */
  readonly clock: { readonly fix: string; readonly note: string } | null;
  /** El fix con las casillas H, N y V abiertas, si es de esta strip. */
  readonly editingFix: string | null;
  readonly onStartEdit: (fix: string) => void;
  readonly onSaveFix: (fix: string, values: FixValues, advance: boolean) => void;
  readonly onCancelEdit: () => void;
}

export function ClassStrip({
  flight,
  sector,
  stripId,
  marks,
  showComputed,
  selectedCell,
  onSelectCell,
  clock,
  editingFix,
  onStartEdit,
  onSaveFix,
  onCancelEdit,
}: ClassStripProps) {
  const editable = new Set(editableFixes(flight, sector));

  const cellButton = (cell: StripCell, content: ReactNode, tag?: string) => {
    const view = cellView(marks, stripId, cell);
    const reference = referenceFor(flight, sector, cell);
    const hidden = !showComputed && reference !== null;
    const selected = selectedCell !== null && sameCell(selectedCell, cell);
    const fix = cell.fix;
    const canEdit = fix !== undefined && editable.has(fix);
    const atClock = cell.field === 'fix' && fix !== undefined && fix === clock?.fix;
    return (
      <button
        type="button"
        className={cx(
          styles.cell,
          styles[cell.field],
          tag !== undefined && styles.line,
          selected && styles.selected,
          view.highlighted && styles.marker,
          atClock && styles.atClock
        )}
        aria-pressed={selected}
        title={
          atClock && clock !== null
            ? clock.note
            : canEdit
              ? 'Doble clic: hora, nivel y velocidad del alumno en este fix.'
              : undefined
        }
        onClick={(event) => {
          // La strip vive dentro de la fila: sin esto, el clic también elegiría la fila entera.
          event.stopPropagation();
          onSelectCell(cell);
        }}
        onDoubleClick={canEdit ? () => onStartEdit(fix) : undefined}
      >
        <span className={styles.srOnly}>
          {flight.callsign}, {cellLabel(cell)}
          {hidden ? ', por calcular' : ''}
          {atClock && clock !== null ? `, ${clock.note}` : ''}:{' '}
        </span>
        {tag !== undefined ? (
          <span className={styles.lineTag} aria-hidden="true">
            {tag}
          </span>
        ) : null}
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

  /**
   * Bajo la hora de cada fix, el nivel y la velocidad que dijo el alumno (las filas N y V de la
   * ficha de prueba). Solo aparecen si se escribieron: la strip no crece sin necesidad.
   */
  const fixLines = (fix: string) => {
    const leg = flight.legs.find((l) => l.fix === fix);
    const lines: { cell: StripCell; tag: string; computed: ReactNode }[] = [
      { cell: { field: 'level', fix }, tag: 'N', computed: leg?.levelFt == null ? '—' : levelLabel(leg.levelFt) },
      { cell: { field: 'gs', fix }, tag: 'V', computed: leg === undefined ? '—' : leg.gsKt },
    ];
    return lines
      .filter((line) => cellView(marks, stripId, line.cell).marked)
      .map((line) => (
        <span key={line.tag} className={styles.lineSlot}>
          {cellButton(line.cell, <span className={styles.lineValue}>{line.computed}</span>, line.tag)}
        </span>
      ));
  };

  const renderCell = (cell: StripCell, content: ReactNode) => {
    if (cell.field !== 'time' || cell.fix === undefined) return cellButton(cell, content);
    const fix = cell.fix;
    if (editingFix === fix) {
      return (
        <FixEditor
          key={fix}
          callsign={flight.callsign}
          fix={fix}
          initial={{
            time: currentAnswer(marks, stripId, { field: 'time', fix }),
            level: currentAnswer(marks, stripId, { field: 'level', fix }),
            gs: currentAnswer(marks, stripId, { field: 'gs', fix }),
          }}
          onSave={(values, advance) => onSaveFix(fix, values, advance)}
          onCancel={onCancelEdit}
        />
      );
    }
    return (
      <span className={styles.fixStack}>
        {cellButton(cell, content)}
        {fixLines(fix)}
      </span>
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
