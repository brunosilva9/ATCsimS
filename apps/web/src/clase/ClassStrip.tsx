/**
 * La strip del modo clase (N-26): la misma FlightProgressStrip de siempre, con cada casilla
 * convertida en un botón que se elige para tachar, escribir o marcar.
 *
 * Encima de lo impreso se dibujan las marcas del tablero, en el orden en que se hicieron: lo
 * tachado sigue visible y cruzado, y lo escrito va al lado o debajo, en su tinta. Lo que se
 * escribe en azul es lo que dijo el alumno, y si la casilla es algo que calcula el motor (hora,
 * nivel o velocidad de un punto), lleva al lado si coincide con el cálculo.
 *
 * Todo se escribe en la strip misma, con doble clic sobre la casilla (o Enter si ya está elegida):
 * sobre un fix se abren las tres casillas de la ficha de prueba (H, N y V), y el instructor
 * escribe lo que dice el alumno, que la strip muestra bajo la hora del fix, validado. Cualquier
 * otra casilla (indicativo, SSR, ruta…) se abre sola, con el filtro de su dato. Con un clic sobre
 * la hora de entrada, que es dato del enunciado, se cambia para la clase. Las respuestas ya
 * revisadas se pliegan y la strip vuelve a verse como la original.
 *
 * Con el cálculo oculto, las casillas calculadas salen en blanco, como la ficha de la prueba: el
 * curso calcula y el instructor escribe lo que le dicen.
 */

import { useRef, useState, type ReactNode } from 'react';

import { formatHhmm, isGiven } from '@brunosilva9/atcsims-core';
import type { Flight } from '@brunosilva9/atcsims-core';

import { FlightProgressStrip } from '../components/FlightProgressStrip.js';
import { Hhmm } from '../components/StripPrimitives.js';
import { levelLabel, type StripCell, type StripField } from '../components/stripData.js';
import {
  FIELD_INPUT,
  cellView,
  checkAnswer,
  checkClock,
  currentAnswer,
  editableFixes,
  parseClock,
  referenceFor,
  sameCell,
  sanitizeInput,
  sectorRange,
  stripLegs,
  validate,
  type Ink,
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

const PLACEHOLDER: Readonly<Partial<Record<StripField, string>>> = {
  time: 'hhmm',
  level: 'FL o ft',
  gs: 'kt',
  tas: 'kt',
  ssr: 'código',
};

/** Tinta del editor: azul lo del alumno, roja lo del instructor. */
const INK_CLASS: Readonly<Record<Ink, string | undefined>> = {
  pen: styles.inkPenInput,
  red: styles.inkRedInput,
};

/**
 * Una casilla cualquiera de la strip, abierta para escribir en ella misma: el indicativo, el SSR,
 * la ruta o un dato del enunciado. Solo acepta lo que la casilla pide (`FIELD_INPUT`) y no guarda lo
 * que no puede ser (`checkAnswer`): queda abierta con el motivo. Enter o salir guardan; Escape
 * cierra sin guardar.
 */
function CellEditor({
  callsign,
  cell,
  ink,
  initial,
  onSave,
  onCancel,
}: {
  readonly callsign: string;
  readonly cell: StripCell;
  readonly ink: Ink;
  readonly initial: string;
  readonly onSave: (value: string) => void;
  readonly onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const closed = useRef(false);
  const spec = FIELD_INPUT[cell.field];
  const finish = (save: boolean, refocus: boolean) => {
    if (closed.current) return;
    const text = value.trim();
    // Abrir y cerrar sin cambiar nada no escribe: no tacha lo que ya estaba.
    const changed = save && text !== '' && text !== initial;
    if (changed) {
      const message = checkAnswer(cell.field, text);
      if (message !== null) {
        setProblem(message);
        if (refocus) input.current?.focus();
        return;
      }
    }
    closed.current = true;
    if (changed) onSave(text);
    else onCancel();
  };
  const who = ink === 'pen' ? 'lo que dice el alumno' : 'corrección del instructor';
  return (
    <form
      className={cx(styles.editor, styles.cellEditor, cell.field === 'route' && styles.cellEditorWide)}
      aria-label={`${cellLabel(cell)} de ${callsign}: ${who}`}
      onSubmit={(event) => {
        event.preventDefault();
        finish(true, true);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        finish(false, false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish(true, false);
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <input
        ref={input}
        className={cx(styles.editInput, styles.cellInput, INK_CLASS[ink], problem !== null && styles.editInvalid)}
        value={value}
        // Aparece por pedido explícito (doble clic o Enter sobre la casilla): se escribe de inmediato.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        inputMode={spec.numeric ? 'numeric' : 'text'}
        maxLength={spec.maxLength}
        size={Math.min(spec.maxLength, 12)}
        autoComplete="off"
        spellCheck={false}
        placeholder={PLACEHOLDER[cell.field] ?? ''}
        aria-label={`${cellLabel(cell)} de ${callsign}`}
        aria-invalid={problem !== null}
        onChange={(event) => {
          setValue(sanitizeInput(spec, event.target.value));
          setProblem(null);
        }}
      />
      {problem !== null ? (
        <p className={styles.editorProblem} role="alert">
          {problem}
        </p>
      ) : null}
      <button type="submit" className={styles.srOnly} tabIndex={-1}>
        Escribir
      </button>
    </form>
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

type Problem = { readonly key: keyof FixValues; readonly message: string };

/**
 * Las casillas H, N y V de la ficha de prueba, sobre un fix. Enter guarda y pasa al fix
 * siguiente, como quien lee la strip de corrido; salir con el mouse o con Tab guarda y cierra;
 * Escape cierra sin guardar.
 *
 * Lo que no puede ser (las 3520, 999 kt) no se guarda: el editor queda abierto con el motivo. Una
 * hora o un nivel lejos del cálculo sí se guarda, y sale con ✗.
 */
function FixEditor({
  callsign,
  fix,
  ink,
  initial,
  onSave,
  onCancel,
}: {
  readonly callsign: string;
  readonly fix: string;
  readonly ink: Ink;
  readonly initial: FixValues;
  readonly onSave: (values: FixValues, advance: boolean) => void;
  readonly onCancel: () => void;
}) {
  const [values, setValues] = useState(initial);
  const [problem, setProblem] = useState<Problem | null>(null);
  const inputs = useRef<Partial<Record<keyof FixValues, HTMLInputElement | null>>>({});
  // Al pasar al fix siguiente este editor desaparece, y el navegador puede avisar que perdió el
  // foco: sin esto se guardaría dos veces y se cerraría el editor nuevo.
  const closed = useRef(false);
  const finish = (save: boolean, advance: boolean, refocus: boolean) => {
    if (closed.current) return;
    if (save) {
      const first = EDIT_ROWS.map((row) => ({ key: row.key, message: checkAnswer(row.key, values[row.key]) })).find(
        (p): p is Problem => p.message !== null
      );
      if (first !== undefined) {
        setProblem(first);
        // Con Enter se vuelve a la casilla que falla; si se salió con el mouse, no se le quita
        // el foco a lo que se eligió: el editor queda abierto y avisa.
        if (refocus) inputs.current[first.key]?.focus();
        return;
      }
    }
    closed.current = true;
    if (save) onSave(values, advance);
    else onCancel();
  };
  const rowLabel = (key: keyof FixValues) => EDIT_ROWS.find((row) => row.key === key)?.label ?? '';
  return (
    <form
      className={styles.editor}
      aria-label={ink === 'pen' ? `Respuesta del alumno en ${fix}` : `Corrección del instructor en ${fix}`}
      onSubmit={(event) => {
        event.preventDefault();
        finish(true, true, true);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        // Escape cierra el editor, no deselecciona la casilla (eso lo hace el tablero).
        event.stopPropagation();
        finish(false, false, false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish(true, false, false);
      }}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {EDIT_ROWS.map((row, index) => (
        <label key={row.key} className={styles.editRow}>
          <span className={styles.rowTag}>{row.tag}</span>
          <input
            ref={(el) => {
              inputs.current[row.key] = el;
            }}
            className={cx(styles.editInput, INK_CLASS[ink], problem?.key === row.key && styles.editInvalid)}
            value={values[row.key]}
            // El editor aparece por pedido explícito (doble clic o Enter en el fix anterior).
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus={index === 0}
            inputMode="numeric"
            maxLength={FIELD_INPUT[row.key].maxLength}
            autoComplete="off"
            placeholder={row.placeholder}
            aria-label={`${row.label} de ${callsign} en ${fix}`}
            aria-invalid={problem?.key === row.key}
            onChange={(event) => {
              // Solo lo que la casilla pide: cifras, y no más de las que caben.
              const value = sanitizeInput(FIELD_INPUT[row.key], event.target.value);
              setValues((v) => ({ ...v, [row.key]: value }));
              if (problem?.key === row.key) setProblem(null);
            }}
          />
        </label>
      ))}
      {problem !== null ? (
        <p className={styles.editorProblem} role="alert">
          {rowLabel(problem.key)}: {problem.message}
        </p>
      ) : null}
      <button type="submit" className={styles.srOnly} tabIndex={-1}>
        Guardar
      </button>
    </form>
  );
}

/**
 * La hora de entrada de un vuelo, que es dato del enunciado, cambiada con un clic para la clase.
 * El ejercicio del banco no cambia: el tablero corre las horas de paso del vuelo.
 */
function EntryEditor({
  callsign,
  fix,
  initial,
  onSave,
  onCancel,
}: {
  readonly callsign: string;
  readonly fix: string;
  readonly initial: string;
  readonly onSave: (minutes: number) => void;
  readonly onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const closed = useRef(false);
  const finish = (save: boolean, refocus: boolean) => {
    if (closed.current) return;
    const minutes = parseClock(value);
    if (save && value !== initial) {
      const message = checkClock(value);
      if (message !== null || minutes === null) {
        setProblem(message);
        if (refocus) input.current?.focus();
        return;
      }
    }
    closed.current = true;
    if (save && value !== initial && minutes !== null) onSave(minutes);
    else onCancel();
  };
  return (
    <form
      className={cx(styles.editor, styles.entryEditor)}
      aria-label={`Hora de entrada de ${callsign} en ${fix}`}
      onSubmit={(event) => {
        event.preventDefault();
        finish(true, true);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        finish(false, false);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) finish(true, false);
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <input
        ref={input}
        className={cx(styles.editInput, styles.entryInput, problem !== null && styles.editInvalid)}
        value={value}
        // Aparece al tocar la hora de entrada: se escribe de inmediato.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        inputMode="numeric"
        maxLength={4}
        autoComplete="off"
        placeholder="hhmm"
        aria-label={`Hora de entrada de ${callsign} en ${fix}, para la clase`}
        aria-invalid={problem !== null}
        onChange={(event) => {
          setValue(sanitizeInput(FIELD_INPUT.time, event.target.value));
          setProblem(null);
        }}
      />
      {problem !== null ? (
        <p className={styles.editorProblem} role="alert">
          {problem}
        </p>
      ) : null}
      <button type="submit" className={styles.srOnly} tabIndex={-1}>
        Cambiar
      </button>
    </form>
  );
}

/** Qué se abre: H, N y V de un fix, la hora de entrada o una casilla sola. */
export type EditMode = 'answers' | 'entry' | 'cell';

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
  /**
   * Lo abierto para escribir, si es de esta strip: las H, N y V de un fix o la hora de entrada (la
   * casilla es la hora de ese fix), o una casilla sola.
   */
  readonly editing: { readonly cell: StripCell; readonly mode: EditMode } | null;
  readonly onStartEdit: (cell: StripCell, mode: EditMode) => void;
  readonly onSaveFix: (fix: string, values: FixValues, advance: boolean) => void;
  readonly onSaveEntry: (minutes: number) => void;
  readonly onSaveCell: (cell: StripCell, value: string) => void;
  readonly onCancelEdit: () => void;
  /** La tinta con que se escribe: azul, el alumno; roja, el instructor. */
  readonly ink: Ink;
  /** Las respuestas del alumno ya revisadas: no se dibujan y la strip se ve como la original. */
  readonly answersFolded: boolean;
  /** La hora de entrada del ejercicio, si el instructor la cambió para la clase. */
  readonly entryOriginal: number | null;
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
  editing,
  onStartEdit,
  onSaveFix,
  onSaveEntry,
  onSaveCell,
  onCancelEdit,
  ink,
  answersFolded,
  entryOriginal,
}: ClassStripProps) {
  const editable = new Set(editableFixes(flight, sector));
  const legs = stripLegs(flight, sector);
  // La hora de entrada es dato solo en la strip del sector en que viene el vuelo; en la del
  // siguiente, el primer punto es el de transferencia y lo calcula el alumno.
  const entryLeg = legs[0] !== undefined && isGiven(legs[0].seq) ? legs[0] : undefined;

  const cellButton = (cell: StripCell, content: ReactNode, tag?: string) => {
    const view = cellView(marks, stripId, cell);
    const reference = referenceFor(flight, sector, cell);
    const hidden = !showComputed && reference !== null;
    const selected = selectedCell !== null && sameCell(selectedCell, cell);
    const fix = cell.fix;
    const canEdit = fix !== undefined && editable.has(fix);
    const isEntryTime = cell.field === 'time' && entryLeg !== undefined && fix === entryLeg.fix;
    const entryChanged = isEntryTime && entryOriginal !== null;
    const atClock = cell.field === 'fix' && fix !== undefined && fix === clock?.fix;
    // Qué abre el doble clic: las H, N y V en un fix que el alumno calcula; si no, la casilla sola.
    // La hora de entrada se abre con un clic.
    const startEdit = () => {
      if (isEntryTime) onStartEdit({ field: 'time', fix }, 'entry');
      else if (canEdit) onStartEdit({ field: 'time', fix }, 'answers');
      else onStartEdit(cell, 'cell');
    };
    // Plegadas, las respuestas del alumno no se dibujan; lo del instructor, en rojo, sí.
    const written = answersFolded ? view.written.filter((w) => w.ink !== 'pen') : view.written;
    return (
      <button
        type="button"
        className={cx(
          styles.cell,
          styles[cell.field],
          tag !== undefined && styles.line,
          selected && styles.selected,
          view.highlighted && styles.marker,
          atClock && styles.atClock,
          entryChanged && styles.changed
        )}
        aria-pressed={selected}
        title={
          atClock && clock !== null
            ? clock.note
            : isEntryTime
              ? entryChanged
                ? `Hora de entrada cambiada para la clase. En el ejercicio es ${formatHhmm(entryOriginal)}. Un clic la cambia.`
                : 'Un clic: cambiar la hora de entrada para la clase. El ejercicio del banco no cambia.'
              : canEdit
                ? 'Doble clic: hora, nivel y velocidad del alumno en este fix.'
                : 'Doble clic: escribir en esta casilla.'
        }
        onClick={(event) => {
          // La strip vive dentro de la fila: sin esto, el clic también elegiría la fila entera.
          event.stopPropagation();
          onSelectCell(cell);
          if (isEntryTime) startEdit();
        }}
        onDoubleClick={isEntryTime ? undefined : startEdit}
        onKeyDown={(event) => {
          // Con el teclado: Enter sobre la casilla ya elegida (el primero la elige) o F2 la abren.
          if (event.key === 'F2' || (event.key === 'Enter' && selected)) {
            event.preventDefault();
            onSelectCell(cell);
            startEdit();
          }
        }}
      >
        <span className={styles.srOnly}>
          {flight.callsign}, {cellLabel(cell)}
          {hidden ? ', por calcular' : ''}
          {entryChanged ? `, cambiada para la clase; en el ejercicio, ${formatHhmm(entryOriginal)}` : ''}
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
        {written.map((w) => (
          <Written key={w.markId} written={w} cell={cell} reference={reference} showComputed={showComputed} />
        ))}
      </button>
    );
  };

  /**
   * Bajo la hora de cada fix, el nivel y la velocidad que dijo el alumno (las filas N y V de la
   * ficha de prueba). Solo aparecen si se escribieron, y no con las respuestas plegadas: la strip
   * no crece sin necesidad.
   */
  const fixLines = (fix: string) => {
    if (answersFolded) return null;
    const leg = flight.legs.find((l) => l.fix === fix);
    const lines: { cell: StripCell; tag: string; computed: ReactNode }[] = [
      { cell: { field: 'level', fix }, tag: 'N', computed: leg?.levelFt == null ? '—' : levelLabel(leg.levelFt) },
      { cell: { field: 'gs', fix }, tag: 'V', computed: leg === undefined ? '—' : leg.gsKt },
    ];
    return lines
      .filter((line) => cellView(marks, stripId, line.cell).marked)
      .map((line) => (
        <span key={line.tag} className={styles.lineSlot}>
          {cellOrEditor(line.cell, <span className={styles.lineValue}>{line.computed}</span>, line.tag)}
        </span>
      ));
  };

  /** La casilla, o su editor si es la que está abierta para escribir. */
  const cellOrEditor = (cell: StripCell, content: ReactNode, tag?: string) => {
    if (editing?.mode !== 'cell' || !sameCell(editing.cell, cell)) return cellButton(cell, content, tag);
    return (
      <CellEditor
        key={`${cell.field}|${cell.fix ?? ''}`}
        callsign={flight.callsign}
        cell={cell}
        ink={ink}
        initial={currentAnswer(marks, stripId, cell, ink)}
        onSave={(value) => onSaveCell(cell, value)}
        onCancel={onCancelEdit}
      />
    );
  };

  const renderCell = (cell: StripCell, content: ReactNode) => {
    if (cell.field !== 'time' || cell.fix === undefined) return cellOrEditor(cell, content);
    const fix = cell.fix;
    const editingFix = editing !== null && editing.mode !== 'cell' && editing.cell.fix === fix ? editing.mode : null;
    if (editingFix === 'entry' && entryLeg !== undefined) {
      return (
        <EntryEditor
          key={`entrada-${fix}`}
          callsign={flight.callsign}
          fix={fix}
          initial={formatHhmm(entryLeg.eto)}
          onSave={onSaveEntry}
          onCancel={onCancelEdit}
        />
      );
    }
    if (editingFix === 'answers') {
      return (
        <FixEditor
          key={fix}
          callsign={flight.callsign}
          fix={fix}
          ink={ink}
          initial={{
            time: currentAnswer(marks, stripId, { field: 'time', fix }, ink),
            level: currentAnswer(marks, stripId, { field: 'level', fix }, ink),
            gs: currentAnswer(marks, stripId, { field: 'gs', fix }, ink),
          }}
          onSave={(values, advance) => onSaveFix(fix, values, advance)}
          onCancel={onCancelEdit}
        />
      );
    }
    return (
      <span className={styles.fixStack}>
        {cellOrEditor(cell, content)}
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
