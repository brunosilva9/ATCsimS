/**
 * Modo clase (N-26, docs/PLAN_MODO_CLASE.md): el instructor da la clase con las strips
 * proyectadas, en lugar de la planilla Excel.
 *
 * Es la etapa 1 del plan, el tablero a mano:
 *
 *   - las strips de cada vuelo en dos bahías, la del sector en que viene y la del siguiente, que
 *     se ordenan arrastrando con el mouse o con Alt + flechas;
 *   - separadores y color de fondo;
 *   - tachar, escribir y marcar cualquier casilla. Lo escrito en azul es lo que dijo el alumno, y
 *     si es una hora, un nivel o una velocidad que calcula el motor, el sistema dice si coincide;
 *   - con doble clic sobre un fix, las casillas H, N y V de la ficha de prueba;
 *   - un reloj fijo, que el instructor pone a la hora de la que habla, y la posición, el nivel y la
 *     velocidad que debería tener cada vuelo a esa hora;
 *   - notas en el margen, cabecera de la corrida, deshacer, pantalla completa y tamaño de letra.
 *
 * La bahía del sector actual va a la izquierda y el reloj a la derecha, con la del sector
 * siguiente debajo.
 *
 * El tablero se guarda en este equipo, por ejercicio, mientras se trabaja: se puede preparar
 * antes de la clase y abrirlo en la sala. Nada de lo que se hace aquí cambia el ejercicio
 * guardado en el banco ni el cálculo del motor.
 */

import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { decodePayload, formatHhmm, isGiven, normalize, positionAt } from '@brunosilva9/atcsims-core';
import type { Flight, FlightPosition, Scenario, UtcMinutes } from '@brunosilva9/atcsims-core';

import type { StripCell } from '../components/stripData.js';
import { buildSampleScenario } from '../scenarios/sample.js';
import { useBuildContext } from '../state/buildContext.js';
import {
  FIELD_INPUT,
  FILL_COLORS,
  FILL_LABEL,
  NOTE_PHRASES,
  answerSummary,
  cellView,
  checkAnswer,
  clockMinutes,
  commit,
  currentAnswer,
  editableFixes,
  effectiveFlight,
  formatClock,
  historyOf,
  initialBoard,
  locate,
  orphanMarks,
  parseStored,
  reconcile,
  redo,
  referenceFor,
  sanitizeInput,
  storageKey,
  stripLegs,
  undo,
  validate,
  type Bay,
  type Board,
  type BoardAction,
  type BoardItem,
  type FillColor,
  type History,
  type Ink,
  type Mark,
  type Note,
} from './board.js';
import {
  ClassStrip,
  cellLabel,
  describeValidation,
  validationUnit,
  type EditMode,
  type FixValues,
} from './ClassStrip.js';
import { ClockPanel, clockMark } from './ClockPanel.js';
import { cx } from './cx.js';
import styles from './ClassBoard.module.css';

type StripItem = Extract<BoardItem, { kind: 'strip' }>;
type SeparatorItem = Extract<BoardItem, { kind: 'separator' }>;

/** Lo que se ve, no lo que se enseña: no se deshace y vale para todos los ejercicios. */
interface View {
  /**
   * Con el cálculo oculto, el curso calcula y el instructor escribe lo que le dicen: la strip no
   * muestra las horas, niveles ni velocidades calculados, y el reloj no dice dónde está cada vuelo.
   */
  readonly showComputed: boolean;
  readonly scale: number;
  readonly ink: Ink;
  /** Todas las bahías, o solo una por su posición. */
  readonly bays: 'all' | number;
  /** La tabla de posiciones del reloj, abierta o plegada. */
  readonly positionsOpen: boolean;
}

const DEFAULT_VIEW: View = { showComputed: false, scale: 1, ink: 'pen', bays: 'all', positionsOpen: true };
const VIEW_KEY = 'atcsims.clase.vista';
const SCALES: readonly number[] = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2];

const FILL_CLASS: Readonly<Record<FillColor, string | undefined>> = {
  gray: styles.fillGray,
  yellow: styles.fillYellow,
  orange: styles.fillOrange,
  green: styles.fillGreen,
  blue: styles.fillBlue,
};

const EMPTY_MARKS: readonly Mark[] = [];
const EMPTY_NOTES: readonly Note[] = [];

const INK_LABEL: Readonly<Record<Ink, string>> = {
  pen: 'Azul · lo que dice el alumno, se valida',
  red: 'Roja · instructor, no se valida',
};

let idCounter = 0;
function newId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function loadBoard(scenario: Scenario): Board {
  let stored: Board | null = null;
  try {
    stored = parseStored(localStorage.getItem(storageKey(scenario.id)));
  } catch {
    // Sin acceso al almacenamiento (modo privado estricto): se arranca de cero.
  }
  return stored === null ? initialBoard(scenario) : reconcile(stored, scenario);
}

function loadView(): View {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(VIEW_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return DEFAULT_VIEW;
    const v = value as Record<string, unknown>;
    return {
      showComputed: typeof v.showComputed === 'boolean' ? v.showComputed : DEFAULT_VIEW.showComputed,
      scale: typeof v.scale === 'number' && SCALES.includes(v.scale) ? v.scale : DEFAULT_VIEW.scale,
      ink: v.ink === 'red' ? 'red' : 'pen',
      bays: typeof v.bays === 'number' ? v.bays : 'all',
      positionsOpen: typeof v.positionsOpen === 'boolean' ? v.positionsOpen : DEFAULT_VIEW.positionsOpen,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group === undefined) groups.set(k, [item]);
    else group.push(item);
  }
  return groups;
}

function placeholderFor(cell: StripCell): string {
  switch (cell.field) {
    case 'time':
      return 'hhmm o minutos';
    case 'level':
      return 'FL (240) o pies';
    case 'gs':
    case 'tas':
      return 'kt';
    case 'ssr':
      return 'código';
    default:
      return 'texto';
  }
}

/** Las casillas que el alumno calcula en otros puntos: si esta no se valida, conviene decirlo. */
const CALCULATED_FIELDS: ReadonlySet<StripCell['field']> = new Set(['time', 'level', 'gs', 'tas']);

const FIX_FIELDS = ['time', 'level', 'gs'] as const;

/** Si la casilla es del punto de entrada del vuelo, que es dato del enunciado (`isGiven`). */
function isGivenCell(flight: Flight, sector: number, cell: StripCell): boolean {
  const legs = stripLegs(flight, sector);
  const leg = cell.fix === undefined ? legs[0] : legs.find((l) => l.fix === cell.fix);
  return leg !== undefined && isGiven(leg.seq);
}

/** La puerta de entrada: el ejercicio llega en el enlace, igual que en /exercise y /print. */
export function ClassBoard() {
  const [params] = useSearchParams();
  const encoded = params.get('e');
  const buildCtx = useBuildContext();

  const loaded = useMemo(() => {
    if (encoded === null) return { scenario: null, error: null };
    const decoded = decodePayload(encoded);
    return decoded.ok
      ? { scenario: decoded.payload.scenario, error: null }
      : { scenario: null, error: decoded.message };
  }, [encoded]);
  const fallback = useMemo(() => buildSampleScenario(buildCtx).scenario, [buildCtx]);
  const scenario = loaded.scenario ?? fallback;

  // La clave reinicia el tablero si en la misma pestaña se abre otro ejercicio.
  return (
    <ClassBoardView
      key={scenario.id}
      scenario={scenario}
      linkError={loaded.error}
      isSample={loaded.scenario === null}
    />
  );
}

interface DropTarget {
  readonly bayId: string;
  readonly index: number;
}

type Selection = { readonly itemId: string; readonly cell: StripCell | null } | null;

/** El fix con las casillas H, N y V abiertas. */
type Editing = { readonly itemId: string; readonly fix: string; readonly mode: EditMode } | null;

function ClassBoardView({
  scenario,
  linkError,
  isSample,
}: {
  readonly scenario: Scenario;
  readonly linkError: string | null;
  readonly isSample: boolean;
}) {
  const [history, setHistory] = useState<History>(() => historyOf(loadBoard(scenario)));
  const board = history.present;
  const [view, setView] = useState<View>(loadView);
  const [selection, setSelection] = useState<Selection>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fullscreenError, setFullscreenError] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [writeDraft, setWriteDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [writeError, setWriteError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const writeRef = useRef<HTMLInputElement>(null);
  // El efecto que lleva el foco a la barra lo lee sin depender de él: con las casillas H, N y V
  // abiertas, el foco es de ellas.
  const editingRef = useRef<Editing>(null);
  editingRef.current = editing;

  const act = (action: BoardAction, coalesceKey: string | null = null) =>
    setHistory((h) => commit(h, action, coalesceKey));

  /** Los vuelos del ejercicio, tal como se ven en el tablero: con las horas de entrada de la clase. */
  const flights = useMemo(
    () => new Map<string, Flight>(scenario.flights.map((f) => [f.id, effectiveFlight(f, board.entryTimes)])),
    [scenario, board.entryTimes]
  );
  const originals = useMemo(
    () => new Map<string, Flight>(scenario.flights.map((f) => [f.id, f])),
    [scenario]
  );
  const marksByStrip = useMemo(() => groupBy(board.marks, (m) => m.stripId), [board.marks]);
  const notesByStrip = useMemo(() => groupBy(board.notes, (n) => n.stripId), [board.notes]);
  const orphans = useMemo(() => orphanMarks(board, scenario), [board, scenario]);

  const items = useMemo(() => board.bays.flatMap((bay) => bay.items), [board.bays]);

  const clock = clockMinutes(board, scenario);
  const setClock = (minutes: UtcMinutes) =>
    act({ type: 'header', patch: { clock: formatClock(normalize(minutes)) } }, 'cabecera:hora');
  const positions = useMemo(
    () => new Map<string, FlightPosition | null>([...flights.values()].map((f) => [f.id, positionAt(f, clock)])),
    [flights, clock]
  );
  /** Cada vuelo una vez, en el orden en que aparece en el tablero. */
  const positionRows = useMemo(() => {
    const seen = new Set<string>();
    const rows: { flight: Flight; position: FlightPosition | null }[] = [];
    for (const item of items) {
      const flight = item.kind === 'strip' ? flights.get(item.flightId) : undefined;
      if (flight === undefined || seen.has(flight.id)) continue;
      seen.add(flight.id);
      rows.push({ flight, position: positions.get(flight.id) ?? null });
    }
    return rows;
  }, [items, flights, positions]);
  const selectedItem =
    selection === null ? null : (items.find((item) => item.id === selection.itemId) ?? null);
  const selectedPlace = selectedItem === null ? null : locate(board, selectedItem.id);

  useEffect(() => {
    document.title = `Clase — ${scenario.name}`;
  }, [scenario.name]);

  // Se guarda en cada cambio: si se cierra la pestaña a mitad de la clase, no se pierde nada.
  useEffect(() => {
    try {
      localStorage.setItem(storageKey(scenario.id), JSON.stringify(board));
      setSaveError(null);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    }
  }, [board, scenario.id]);

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify(view));
    } catch {
      // La vista es una comodidad: si no se puede guardar, se vuelve a la de siempre.
    }
  }, [view]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // Al elegir una casilla se puede escribir de inmediato lo que dice el alumno.
  const selectedCellKey =
    selection?.cell == null ? null : `${selection.itemId}|${selection.cell.field}|${selection.cell.fix ?? ''}`;
  useEffect(() => {
    setWriteDraft('');
    setWriteError(null);
    if (selectedCellKey !== null && editingRef.current === null) writeRef.current?.focus();
  }, [selectedCellKey]);

  // Tras mover con el teclado, el foco vuelve al asa de la strip, aunque haya cambiado de bahía.
  useEffect(() => {
    if (focusId === null) return;
    document.querySelector<HTMLElement>(`[data-handle="${CSS.escape(focusId)}"]`)?.focus();
    setFocusId(null);
  }, [focusId, board]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = target?.closest('input, textarea, select') != null;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      // Dentro de un campo de texto, Ctrl + Z deshace lo que se está tecleando, no el tablero.
      if (mod && !event.altKey && !typing && (key === 'z' || key === 'y')) {
        event.preventDefault();
        setHistory((h) => (key === 'y' || event.shiftKey ? redo(h) : undo(h)));
        return;
      }
      if (event.key === 'Escape') {
        setSelection(null);
        return;
      }
      if (event.altKey && !mod && selection !== null) {
        const id = selection.itemId;
        const action: BoardAction | null =
          event.key === 'ArrowUp'
            ? { type: 'nudge', itemId: id, delta: -1 }
            : event.key === 'ArrowDown'
              ? { type: 'nudge', itemId: id, delta: 1 }
              : event.key === 'ArrowLeft'
                ? { type: 'shiftBay', itemId: id, delta: -1 }
                : event.key === 'ArrowRight'
                  ? { type: 'shiftBay', itemId: id, delta: 1 }
                  : null;
        if (action === null) return;
        // También evita que Alt + ← lleve el navegador a la página anterior.
        event.preventDefault();
        setHistory((h) => commit(h, action));
        if (target?.dataset.handle === id) setFocusId(id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection]);

  const toggleFullscreen = () => {
    setFullscreenError(false);
    if (document.fullscreenElement !== null) {
      void document.exitFullscreen();
    } else {
      document.documentElement.requestFullscreen().catch(() => setFullscreenError(true));
    }
  };

  const scaleIndex = SCALES.indexOf(view.scale);
  const setScale = (delta: -1 | 1) => {
    const next = SCALES[Math.max(0, Math.min(SCALES.length - 1, scaleIndex + delta))];
    if (next !== undefined) setView((v) => ({ ...v, scale: next }));
  };

  const reset = () => {
    if (!window.confirm('¿Empezar de nuevo? Se quitan el orden, los colores, las marcas y las notas. Se puede deshacer.')) return;
    act({ type: 'reset', board: initialBoard(scenario) });
    setSelection(null);
    setEditing(null);
  };

  // ------------------------------------------------------------- arrastrar y soltar

  /** La posición de la lista en que caería lo arrastrado, según la mitad de la fila bajo el puntero. */
  const indexAt = (bay: Bay, event: DragEvent<HTMLElement>): number => {
    const row =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-board-item]')
        : null;
    if (row === null || !event.currentTarget.contains(row)) return bay.items.length;
    const index = Number(row.dataset.index);
    const rect = row.getBoundingClientRect();
    return event.clientY > rect.top + rect.height / 2 ? index + 1 : index;
  };

  const startDrag = (itemId: string) => (event: DragEvent<HTMLElement>) => {
    event.dataTransfer.effectAllowed = 'move';
    // Firefox no empieza a arrastrar sin un dato.
    event.dataTransfer.setData('text/plain', itemId);
    const row = event.currentTarget.closest('[data-board-item]');
    if (row instanceof HTMLElement) event.dataTransfer.setDragImage(row, 12, 12);
    setDragId(itemId);
    setSelection({ itemId, cell: null });
  };

  const endDrag = () => {
    setDragId(null);
    setDrop(null);
  };

  const overBay = (bay: Bay) => (event: DragEvent<HTMLElement>) => {
    if (dragId === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const index = indexAt(bay, event);
    setDrop((prev) =>
      prev !== null && prev.bayId === bay.id && prev.index === index ? prev : { bayId: bay.id, index }
    );
  };

  const dropOnBay = (bay: Bay) => (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (dragId !== null) act({ type: 'move', itemId: dragId, bayId: bay.id, index: indexAt(bay, event) });
    endDrag();
  };

  /** La línea de destino, salvo donde soltar no movería nada (justo antes o después de sí misma). */
  const showDropAt = (bay: Bay, index: number): boolean => {
    if (dragId === null || drop === null || drop.bayId !== bay.id || drop.index !== index) return false;
    const from = locate(board, dragId);
    const here = board.bays.findIndex((b) => b.id === bay.id);
    return !(from !== null && from.bay === here && (index === from.index || index === from.index + 1));
  };

  // -------------------------------------------------------------- marcas y notas

  const selectedStrip = selectedItem?.kind === 'strip' ? selectedItem : null;
  const selectedFlight = selectedStrip === null ? undefined : flights.get(selectedStrip.flightId);
  const selectedCell = selection?.cell ?? null;
  const selectedView =
    selectedStrip !== null && selectedCell !== null
      ? cellView(marksByStrip.get(selectedStrip.id) ?? EMPTY_MARKS, selectedStrip.id, selectedCell)
      : null;

  /** Lo último que dijo el alumno en la casilla elegida, y si coincide con el cálculo. */
  const selectedAnswer = (() => {
    if (selectedStrip === null || selectedCell === null || selectedView === null) return null;
    if (selectedFlight === undefined) return null;
    const reference = referenceFor(selectedFlight, selectedStrip.sector, selectedCell);
    const answers = selectedView.written.filter((w) => w.ink === 'pen');
    const last = answers[answers.length - 1];
    if (reference === null || last === undefined) return null;
    const validation = validate(reference, last.value);
    return {
      value: last.value,
      correct: validation.verdict === 'CORRECT',
      text: describeValidation(validation, validationUnit(reference), view.showComputed),
    };
  })();

  /** Una hora, nivel o velocidad que no se valida: el punto de entrada o la TAS del plan. */
  const selectedUnvalidated =
    selectedStrip !== null &&
    selectedFlight !== undefined &&
    selectedCell !== null &&
    CALCULATED_FIELDS.has(selectedCell.field) &&
    referenceFor(selectedFlight, selectedStrip.sector, selectedCell) === null &&
    // Un nivel sin restricción ni cálculo no es «dato»: simplemente no hay nivel.
    (selectedCell.field === 'tas' || isGivenCell(selectedFlight, selectedStrip.sector, selectedCell));

  /** La hora de entrada elegida, que es dato del enunciado y se cambia con un clic. */
  const selectedEntry = (() => {
    if (selectedStrip === null || selectedFlight === undefined || selectedCell?.field !== 'time') return null;
    const leg = stripLegs(selectedFlight, selectedStrip.sector)[0];
    if (leg === undefined || !isGiven(leg.seq) || leg.fix !== selectedCell.fix) return null;
    return { flightId: selectedFlight.id, original: entryOriginalOf(selectedFlight.id, selectedStrip.sector) };
  })();

  const markCell = (op: 'strike' | 'highlight') => {
    if (selectedStrip === null || selectedCell === null) return;
    act({
      type: 'mark',
      mark: { id: newId('marca'), stripId: selectedStrip.id, cell: selectedCell, op, ink: view.ink },
    });
  };

  const writeCell = (event: FormEvent) => {
    event.preventDefault();
    const value = writeDraft.trim();
    if (selectedStrip === null || selectedCell === null || value === '') return;
    // Lo que no puede ser (las 3520, 999 kt) no se escribe: casi siempre es un error de tipeo.
    const problem = checkAnswer(selectedCell.field, value);
    if (problem !== null) {
      setWriteError(problem);
      writeRef.current?.focus();
      return;
    }
    // Si la casilla estaba en blanco porque el curso calcula, no hay valor impreso que tachar.
    const hidden =
      !view.showComputed &&
      selectedFlight !== undefined &&
      referenceFor(selectedFlight, selectedStrip.sector, selectedCell) !== null;
    act({
      type: 'mark',
      mark: {
        id: newId('marca'),
        stripId: selectedStrip.id,
        cell: selectedCell,
        op: 'write',
        ink: view.ink,
        value,
        overOriginal: !hidden,
      },
    });
    setWriteDraft('');
  };

  const startEdit = (item: StripItem) => (fix: string, mode: EditMode) => {
    setEditing({ itemId: item.id, fix, mode });
    setSelection({ itemId: item.id, cell: { field: 'time', fix } });
  };

  /**
   * La hora de entrada que puso el instructor, para esta clase. Se escribe la del punto de entrada
   * de la strip (en una salida, el primer fix y no el despegue): el vuelo entero se corre lo mismo.
   * Si vuelve a la del ejercicio, deja de contar como cambiada.
   */
  const saveEntry = (item: StripItem, flight: Flight) => (minutes: number) => {
    const leg = stripLegs(flight, item.sector)[0];
    const original = originals.get(flight.id);
    setEditing(null);
    if (leg === undefined || original === undefined) return;
    let delta = normalize(minutes - leg.eto);
    if (delta > 720) delta -= 1440;
    const entry = normalize(flight.entryTime + delta);
    act({ type: 'entryTime', flightId: flight.id, minutes: entry === normalize(original.entryTime) ? null : entry });
  };

  /**
   * Guarda lo que se escribió en H, N y V de un fix, en un solo paso de deshacer. Solo lo que
   * cambió: abrir y cerrar las casillas sin tocar nada no tacha la respuesta anterior. Con Enter
   * se pasa al fix siguiente de la strip, como quien la lee de corrido.
   */
  const saveFix = (item: StripItem, flight: Flight) => (fix: string, values: FixValues, advance: boolean) => {
    const stripMarks = marksByStrip.get(item.id) ?? EMPTY_MARKS;
    const marks: Mark[] = [];
    for (const field of FIX_FIELDS) {
      const value = values[field].trim();
      const cell: StripCell = { field, fix };
      if (value === '' || value === currentAnswer(stripMarks, item.id, cell)) continue;
      // Es la respuesta del alumno junto al cálculo, no una corrección de lo impreso: no lo tacha.
      marks.push({ id: newId('marca'), stripId: item.id, cell, op: 'write', ink: 'pen', value, overOriginal: false });
    }
    act({ type: 'marks', marks });
    const fixes = editableFixes(flight, item.sector);
    const next = advance ? fixes[fixes.indexOf(fix) + 1] : undefined;
    if (next === undefined) {
      setEditing(null);
      return;
    }
    setEditing({ itemId: item.id, fix: next, mode: 'answers' });
    setSelection({ itemId: item.id, cell: { field: 'time', fix: next } });
  };

  const addNote = (text: string) => {
    if (selectedStrip === null || text.trim() === '') return;
    act({ type: 'addNote', note: { id: newId('nota'), stripId: selectedStrip.id, text } });
  };

  /** La hora del punto de entrada en el ejercicio del banco, si el instructor la cambió. */
  function entryOriginalOf(flightId: string, sector: number): number | null {
    const original = originals.get(flightId);
    if (original === undefined || board.entryTimes[flightId] === undefined) return null;
    return stripLegs(original, sector)[0]?.eto ?? null;
  }

  const bayTitleOf = (itemId: string): string => {
    const place = locate(board, itemId);
    return place === null ? '' : (board.bays[place.bay]?.title ?? '');
  };

  // ------------------------------------------------------------------ partes

  const moveTools =
    selectedItem !== null && selectedPlace !== null ? (
      <div className={styles.toolGroup} role="group" aria-label="Mover">
        <span className={styles.toolLabel}>Mover</span>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Subir"
          title="Subir · Alt + ↑"
          disabled={selectedPlace.index === 0}
          onClick={() => act({ type: 'nudge', itemId: selectedItem.id, delta: -1 })}
        >
          ↑
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Bajar"
          title="Bajar · Alt + ↓"
          disabled={selectedPlace.index === (board.bays[selectedPlace.bay]?.items.length ?? 0) - 1}
          onClick={() => act({ type: 'nudge', itemId: selectedItem.id, delta: 1 })}
        >
          ↓
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="A la bahía de la izquierda"
          title="A la bahía de la izquierda · Alt + ←"
          disabled={selectedPlace.bay === 0}
          onClick={() => act({ type: 'shiftBay', itemId: selectedItem.id, delta: -1 })}
        >
          ←
        </button>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="A la bahía de la derecha"
          title="A la bahía de la derecha · Alt + →"
          disabled={selectedPlace.bay === board.bays.length - 1}
          onClick={() => act({ type: 'shiftBay', itemId: selectedItem.id, delta: 1 })}
        >
          →
        </button>
      </div>
    ) : null;

  const swatches = (current: FillColor | undefined, choose: (color: FillColor | null) => void, allowNone: boolean) => (
    <>
      {FILL_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          className={cx(styles.swatch, FILL_CLASS[color])}
          aria-pressed={current === color}
          aria-label={FILL_LABEL[color]}
          title={FILL_LABEL[color]}
          onClick={() => choose(color)}
        />
      ))}
      {allowNone ? (
        <button
          type="button"
          className={cx(styles.swatch, styles.swatchNone)}
          aria-pressed={current === undefined}
          aria-label="Sin color"
          title="Sin color"
          onClick={() => choose(null)}
        />
      ) : null}
    </>
  );

  const stripTools =
    selectedStrip !== null && selectedFlight !== undefined ? (
      <>
        <p className={styles.target}>
          <strong>{selectedFlight.callsign}</strong>
          <span className={styles.targetMuted}> · {bayTitleOf(selectedStrip.id)}</span>
          {selectedCell !== null ? (
            <>
              {' '}
              · <strong>{cellLabel(selectedCell)}</strong>
            </>
          ) : null}
        </p>

        {selectedCell !== null && selectedView !== null ? (
          <div className={styles.toolGroup} role="group" aria-label="Casilla">
            <div className={styles.inks} role="radiogroup" aria-label="Tinta">
              {(['pen', 'red'] as const).map((ink) => (
                <button
                  key={ink}
                  type="button"
                  role="radio"
                  aria-checked={view.ink === ink}
                  className={cx(styles.ink, ink === 'pen' ? styles.inkPen : styles.inkRed, view.ink === ink && styles.inkOn)}
                  title={INK_LABEL[ink]}
                  onClick={() => setView((v) => ({ ...v, ink }))}
                >
                  {ink === 'pen' ? 'Azul' : 'Roja'}
                </button>
              ))}
            </div>
            <form className={styles.writeForm} onSubmit={writeCell}>
              <input
                ref={writeRef}
                className={cx(styles.writeInput, view.ink === 'red' ? styles.writeRed : styles.writePen)}
                value={writeDraft}
                placeholder={placeholderFor(selectedCell)}
                inputMode={FIELD_INPUT[selectedCell.field].numeric ? 'numeric' : 'text'}
                maxLength={FIELD_INPUT[selectedCell.field].maxLength}
                aria-label={`Escribir en ${cellLabel(selectedCell)}`}
                // Solo lo que la casilla pide: cifras en una hora o una velocidad, y no más de
                // las que caben.
                aria-invalid={writeError !== null}
                aria-describedby={writeError !== null ? 'clase-error-escritura' : undefined}
                onChange={(e) => {
                  setWriteDraft(sanitizeInput(FIELD_INPUT[selectedCell.field], e.target.value));
                  setWriteError(null);
                }}
              />
              <button type="submit" className={styles.button} disabled={writeDraft.trim() === ''}>
                Escribir
              </button>
            </form>
            <button type="button" className={styles.button} onClick={() => markCell('strike')}>
              Tachar
            </button>
            <button
              type="button"
              className={styles.button}
              aria-pressed={selectedView.highlighted}
              onClick={() => markCell('highlight')}
            >
              Marcador
            </button>
            <button
              type="button"
              className={styles.button}
              disabled={!selectedView.marked}
              onClick={() => act({ type: 'clearCell', stripId: selectedStrip.id, cell: selectedCell })}
            >
              Quitar marcas
            </button>
          </div>
        ) : (
          <p className={styles.hint}>Elija una casilla de la strip para escribir, tachar o marcar.</p>
        )}

        {writeError !== null ? (
          <p id="clase-error-escritura" className={styles.writeError} role="alert">
            {writeError}
          </p>
        ) : null}

        {selectedEntry !== null ? (
          <p className={styles.hint}>
            Hora de entrada: un clic la cambia para esta clase, y el vuelo entero se corre. El
            ejercicio del banco no cambia.
            {selectedEntry.original !== null ? (
              <>
                {' '}
                En el ejercicio es <strong>{formatHhmm(selectedEntry.original)}</strong>.{' '}
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => act({ type: 'entryTime', flightId: selectedEntry.flightId, minutes: null })}
                >
                  Volver a la del ejercicio
                </button>
              </>
            ) : null}
          </p>
        ) : selectedUnvalidated ? (
          <p className={styles.hint}>Dato del enunciado: se escribe, pero no se valida.</p>
        ) : null}

        {selectedAnswer !== null ? (
          <p
            className={cx(styles.answer, selectedAnswer.correct ? styles.answerOk : styles.answerBad)}
            role="status"
          >
            Dijo <strong>{selectedAnswer.value}</strong>. {selectedAnswer.text}
          </p>
        ) : null}

        <div className={styles.toolGroup} role="group" aria-label="Fondo de la strip">
          <span className={styles.toolLabel}>Fondo</span>
          {swatches(board.fills[selectedStrip.id], (color) => act({ type: 'fill', stripId: selectedStrip.id, color }), true)}
        </div>

        <div className={styles.toolGroup} role="group" aria-label="Nota en el margen">
          <span className={styles.toolLabel}>Nota</span>
          <select
            className={styles.select}
            value=""
            aria-label="Agregar una frase de la planilla"
            onChange={(e) => addNote(e.target.value)}
          >
            <option value="">Frase de la planilla…</option>
            {NOTE_PHRASES.map((phrase) => (
              <option key={phrase} value={phrase}>
                {phrase}
              </option>
            ))}
          </select>
          <form
            className={styles.writeForm}
            onSubmit={(e) => {
              e.preventDefault();
              addNote(noteDraft);
              setNoteDraft('');
            }}
          >
            <input
              className={styles.noteInput}
              value={noteDraft}
              placeholder="Nota libre"
              aria-label="Nota libre en el margen"
              onChange={(e) => setNoteDraft(e.target.value)}
            />
            <button type="submit" className={styles.button} disabled={noteDraft.trim() === ''}>
              Anotar
            </button>
          </form>
        </div>

        {moveTools}
      </>
    ) : null;

  const separatorTools =
    selectedItem?.kind === 'separator' ? (
      <>
        <p className={styles.target}>
          <strong>Separador</strong>
          <span className={styles.targetMuted}> · {bayTitleOf(selectedItem.id)}</span>
        </p>
        <div className={styles.toolGroup} role="group" aria-label="Color del separador">
          <span className={styles.toolLabel}>Color</span>
          {swatches(
            selectedItem.color,
            (color) => {
              if (color !== null) act({ type: 'separatorColor', id: selectedItem.id, color });
            },
            false
          )}
        </div>
        <button
          type="button"
          className={styles.button}
          onClick={() => {
            act({ type: 'removeSeparator', id: selectedItem.id });
            setSelection(null);
          }}
        >
          Quitar separador
        </button>
        {moveTools}
      </>
    ) : null;

  const clockTools =
    selectedItem?.kind === 'clock' ? (
      <>
        <p className={styles.target}>
          <strong>Reloj</strong>
          <span className={styles.targetMuted}> · {bayTitleOf(selectedItem.id)}</span>
        </p>
        <p className={styles.hint}>Se mueve como una strip: arrástrelo por su asa o use Alt + flechas.</p>
        {moveTools}
      </>
    ) : null;

  const handle = (item: BoardItem, label: string) => (
    <button
      type="button"
      className={styles.handle}
      draggable
      data-handle={item.id}
      aria-pressed={selection?.itemId === item.id}
      aria-label={`${label}: elegir. Arrastre para mover, o Alt + flechas.`}
      title="Arrastre para mover · Alt + flechas"
      onDragStart={startDrag(item.id)}
      onDragEnd={endDrag}
      onClick={() => setSelection({ itemId: item.id, cell: null })}
      // Al recorrer las asas con Tab, lo elegido sigue al foco: Alt + flechas mueve la que se ve.
      onFocus={() =>
        setSelection((prev) => (prev?.itemId === item.id ? prev : { itemId: item.id, cell: null }))
      }
    >
      <span aria-hidden="true">⠿</span>
    </button>
  );

  const stripRow = (item: StripItem) => {
    const flight = flights.get(item.flightId);
    if (flight === undefined) return null;
    const selected = selection?.itemId === item.id;
    const fill = board.fills[item.id];
    const notes = notesByStrip.get(item.id) ?? EMPTY_NOTES;
    const stripMarks = marksByStrip.get(item.id) ?? EMPTY_MARKS;
    const summary = answerSummary(stripMarks, item.id, flight, item.sector);
    const answers = summary.correct + summary.wrong + summary.other;
    const folded = board.folded.includes(item.id);
    return (
      <div className={cx(styles.row, selected && styles.rowSelected)}>
        {handle(item, flight.callsign)}
        <div className={cx(styles.paper, fill !== undefined && FILL_CLASS[fill])}>
          <ClassStrip
            flight={flight}
            sector={item.sector}
            stripId={item.id}
            marks={stripMarks}
            showComputed={view.showComputed}
            selectedCell={selected ? (selection?.cell ?? null) : null}
            onSelectCell={(cell) => setSelection({ itemId: item.id, cell })}
            clock={view.showComputed ? clockMark(positions.get(flight.id) ?? null, clock) : null}
            editing={editing?.itemId === item.id ? editing : null}
            onStartEdit={startEdit(item)}
            onSaveFix={saveFix(item, flight)}
            onSaveEntry={saveEntry(item, flight)}
            onCancelEdit={() => setEditing(null)}
            answersFolded={folded}
            entryOriginal={entryOriginalOf(flight.id, item.sector)}
          />
        </div>
        {answers > 0 ? (
          <button
            type="button"
            className={cx(styles.fold, folded && styles.foldClosed)}
            aria-pressed={folded}
            title={folded ? 'Mostrar otra vez lo que dijo el alumno' : 'Plegar lo que dijo el alumno: la strip vuelve a verse limpia'}
            onClick={() => act({ type: 'fold', stripId: item.id, folded: !folded })}
          >
            {/* El mismo ancho plegado o no: la columna no se corre al plegar. */}
            <span className={styles.foldLabel}>
              <span aria-hidden="true">{folded ? '▸' : '▾'}</span> Respuestas
              {folded ? <span className={styles.srOnly}> plegadas</span> : null}
            </span>
            <span className={styles.foldCounts}>
              {summary.correct > 0 ? <span className={styles.foldOk}>✓{summary.correct}</span> : null}
              {summary.wrong > 0 ? <span className={styles.foldBad}>✗{summary.wrong}</span> : null}
              {summary.other > 0 ? <span>·{summary.other}</span> : null}
            </span>
            <span className={styles.srOnly}>
              {summary.correct} correctas, {summary.wrong} que no coinciden
              {summary.other > 0 ? `, ${summary.other} sin validar` : ''}.
            </span>
          </button>
        ) : null}
        {notes.length > 0 ? (
          <ul className={styles.notes} aria-label={`Notas de ${flight.callsign}`}>
            {notes.map((note) => (
              <li key={note.id} className={styles.note}>
                <span>{note.text}</span>
                <button
                  type="button"
                  className={styles.noteRemove}
                  aria-label={`Quitar la nota «${note.text}»`}
                  title="Quitar la nota"
                  onClick={() => act({ type: 'removeNote', id: note.id })}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    );
  };

  const separatorRow = (item: SeparatorItem) => (
    <div className={cx(styles.row, selection?.itemId === item.id && styles.rowSelected)}>
      {handle(item, item.label === '' ? 'Separador' : `Separador ${item.label}`)}
      <div className={cx(styles.separator, FILL_CLASS[item.color])}>
        <input
          className={styles.separatorLabel}
          value={item.label}
          placeholder="Separador"
          aria-label="Texto del separador"
          onFocus={() => setSelection({ itemId: item.id, cell: null })}
          onChange={(e) =>
            act({ type: 'separatorLabel', id: item.id, label: e.target.value }, `separador:${item.id}`)
          }
        />
      </div>
    </div>
  );

  const visibleBays =
    view.bays === 'all' ? board.bays : board.bays.filter((_, i) => i === view.bays);

  const clockPanel = (
    <ClockPanel
      clock={clock}
      start={scenario.startTime}
      onClock={setClock}
      header={board.header}
      onHeader={(patch, key) => act({ type: 'header', patch }, key)}
      rows={positionRows}
      showComputed={view.showComputed}
      onShowComputed={() => setView((v) => ({ ...v, showComputed: true }))}
      positionsOpen={view.positionsOpen}
      onTogglePositions={() => setView((v) => ({ ...v, positionsOpen: !v.positionsOpen }))}
    />
  );

  const clockRow = (item: BoardItem) => (
    <div className={cx(styles.row, selection?.itemId === item.id && styles.rowSelected)}>
      {handle(item, 'Reloj')}
      <div className={styles.clockPaper}>{clockPanel}</div>
    </div>
  );

  // Si el reloj quedó en una bahía que no se está mostrando, va arriba de la primera que se ve.
  const clockShown = visibleBays.some((bay) => bay.items.some((item) => item.kind === 'clock'));

  const bayView = (bay: Bay) => (
    <section key={bay.id} className={styles.bay} aria-labelledby={`${bay.id}-titulo`}>
      <div className={styles.bayHead}>
        <h2 id={`${bay.id}-titulo`} className={styles.bayTitle}>
          {bay.title}
        </h2>
        <button
          type="button"
          className={styles.bayAction}
          onClick={() => {
            const id = newId('separador');
            act({ type: 'addSeparator', id, bayId: bay.id });
            setSelection({ itemId: id, cell: null });
          }}
        >
          + Separador
        </button>
      </div>
      <ol
        className={cx(styles.items, dragId !== null && styles.itemsDragging)}
        onDragOver={overBay(bay)}
        onDrop={dropOnBay(bay)}
      >
        {bay.items.map((item, index) => (
          <Fragment key={item.id}>
            {showDropAt(bay, index) ? <li className={styles.dropLine} aria-hidden="true" /> : null}
            <li
              data-board-item={item.id}
              data-index={index}
              className={cx(styles.item, dragId === item.id && styles.itemDragging)}
            >
              {item.kind === 'strip'
                ? stripRow(item)
                : item.kind === 'separator'
                  ? separatorRow(item)
                  : clockRow(item)}
            </li>
          </Fragment>
        ))}
        {showDropAt(bay, bay.items.length) ? (
          <li className={styles.dropLine} aria-hidden="true" />
        ) : null}
        {bay.items.length === 0 ? <li className={styles.emptyBay}>Arrastre aquí una strip.</li> : null}
      </ol>
    </section>
  );

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <div className={styles.topRow}>
          <div className={styles.titleBlock}>
            <p className={styles.eyebrow}>
              <Link to="/scenarios" className={styles.back}>
                Banco
              </Link>{' '}
              · Clase
            </p>
            <h1 className={styles.title}>{scenario.name}</h1>
          </div>
          <div className={styles.controls}>
            <div className={styles.toolGroup} role="group" aria-label="Historial">
              <button
                type="button"
                className={styles.button}
                disabled={history.past.length === 0}
                title="Ctrl + Z"
                onClick={() => setHistory(undo)}
              >
                Deshacer
              </button>
              <button
                type="button"
                className={styles.button}
                disabled={history.future.length === 0}
                title="Ctrl + Y"
                onClick={() => setHistory(redo)}
              >
                Rehacer
              </button>
            </div>
            <button
              type="button"
              className={cx(styles.button, view.showComputed && styles.buttonOn)}
              aria-pressed={view.showComputed}
              title="Oculto, el curso calcula y usted escribe lo que dicen. A la vista, se corrige: horas, niveles, velocidades y la posición de cada vuelo a la hora del reloj."
              onClick={() => setView((v) => ({ ...v, showComputed: !v.showComputed }))}
            >
              {view.showComputed ? 'Cálculo del sistema a la vista' : 'Cálculo del sistema oculto'}
            </button>
            <label className={styles.inline}>
              <span className={styles.toolLabel}>Bahías</span>
              <select
                className={styles.select}
                value={view.bays === 'all' ? 'all' : String(view.bays)}
                onChange={(e) =>
                  setView((v) => ({
                    ...v,
                    bays: e.target.value === 'all' ? 'all' : Number(e.target.value),
                  }))
                }
              >
                <option value="all">Todas</option>
                {board.bays.map((bay, i) => (
                  <option key={bay.id} value={String(i)}>
                    Solo {bay.title.toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.toolGroup} role="group" aria-label="Tamaño">
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Achicar"
                disabled={scaleIndex <= 0}
                onClick={() => setScale(-1)}
              >
                A−
              </button>
              <span className={styles.scale}>{Math.round(view.scale * 100)} %</span>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Agrandar"
                disabled={scaleIndex >= SCALES.length - 1}
                onClick={() => setScale(1)}
              >
                A+
              </button>
            </div>
            <button type="button" className={styles.button} onClick={toggleFullscreen}>
              {fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
            </button>
            <button type="button" className={styles.button} onClick={reset}>
              Empezar de nuevo
            </button>
          </div>
        </div>

        <div className={styles.toolbar} role="toolbar" aria-label="Acciones sobre lo elegido">
          {stripTools ?? separatorTools ?? clockTools ?? (
            <p className={styles.hint}>
              Elija una casilla para escribir lo que dice el alumno, tacharla o marcarla. Doble clic
              en un fix abre su hora, nivel y velocidad. Arrastre una strip por su asa (⠿) para
              ordenarla.
            </p>
          )}
        </div>
      </header>

      {linkError !== null ? (
        <p className={styles.notice} role="alert">
          <strong>No se pudo abrir el enlace.</strong> {linkError} Se cargó el ejercicio de ejemplo.
        </p>
      ) : isSample ? (
        <p className={styles.notice}>
          Sin ejercicio en el enlace se abre el de ejemplo. Para dar la clase de otro, use «Dar la
          clase» en el banco o en el editor.
        </p>
      ) : null}
      {saveError !== null ? (
        <p className={styles.notice} role="alert">
          <strong>No se pudo guardar el tablero en este equipo.</strong> {saveError}. Lo que haga
          ahora se pierde al cerrar la pestaña.
        </p>
      ) : null}
      {fullscreenError ? (
        <p className={styles.notice} role="alert">
          El navegador no dejó pasar a pantalla completa. Pruebe con F11.
        </p>
      ) : null}
      {orphans.length > 0 ? (
        <p className={styles.notice}>
          {orphans.length === 1
            ? 'Hay 1 marca sobre un fix que ya no está en su strip.'
            : `Hay ${orphans.length} marcas sobre fixes que ya no están en su strip.`}{' '}
          El ejercicio cambió desde que se hizo.{' '}
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => act({ type: 'removeMarks', ids: orphans.map((m) => m.id) })}
          >
            Quitarlas
          </button>
        </p>
      ) : null}

      <main
        className={styles.sheet}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSelection(null);
        }}
      >
        <div className={styles.zoom} style={{ zoom: view.scale }}>
          <div className={styles.layout}>
            {visibleBays.map((bay, index) => (
              <div key={bay.id} className={styles.column}>
                {index === 0 && !clockShown ? <div className={styles.clockPaper}>{clockPanel}</div> : null}
                {index === 0 && scenario.flights.length === 0 ? (
                  <p className={styles.empty}>
                    El ejercicio no tiene vuelos calculados. Agregue tráfico en el editor y vuelva a
                    abrir la clase.
                  </p>
                ) : null}
                {bayView(bay)}
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
