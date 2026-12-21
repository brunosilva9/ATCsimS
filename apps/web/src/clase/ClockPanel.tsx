/**
 * El reloj del modo clase (N-26) y la cabecera de la corrida.
 *
 * El reloj no corre: el instructor lo pone a la hora de la que quiere hablar («son las 11:32») con
 * las flechas, y la tabla de abajo dice dónde debería estar cada vuelo a esa hora, con su nivel y
 * su velocidad. Sale del mismo cálculo que las horas de paso (`positionAt`, en core), no de otro.
 *
 * Con el cálculo oculto, la tabla no se muestra: es la respuesta que el curso está calculando.
 */

import { formatHhmm, normalize } from '@brunosilva9/atcsims-core';
import type { Flight, FlightPosition, UtcMinutes } from '@brunosilva9/atcsims-core';

import { levelLabel } from '../components/stripData.js';
import { HEADER_INPUT, checkQnh, formatClock, sanitizeInput, type BoardHeader } from './board.js';
import { cx } from './cx.js';
import styles from './ClockPanel.module.css';

/** Una fila de la tabla «Dónde debería estar», en palabras. */
export interface PositionText {
  readonly where: string;
  /** El tramo en detalle: cuánto falta y a qué hora llega. Vacío si no aplica. */
  readonly detail: string;
  readonly level: string;
  /** El nivel no es de un punto sino interpolado entre dos: se dice, no se presenta como dato. */
  readonly levelInterpolated: boolean;
  readonly gs: string;
}

const NONE = '—';

export function describePosition(position: FlightPosition | null): PositionText {
  const level = (ft: number | null) => (ft === null ? NONE : levelLabel(ft));
  if (position === null) {
    return { where: 'Sin plan calculado', detail: '', level: NONE, levelInterpolated: false, gs: NONE };
  }
  switch (position.kind) {
    case 'notYet':
      return {
        where: 'Todavía no entra',
        detail: `${position.fix} a las ${formatHhmm(position.at)}`,
        level: NONE,
        levelInterpolated: false,
        gs: NONE,
      };
    case 'over':
      return {
        where: `Sobre ${position.fix}`,
        detail: '',
        level: level(position.levelFt),
        levelInterpolated: false,
        gs: `${position.gsKt} kt`,
      };
    case 'holding':
      return {
        where: `En espera en ${position.fix}`,
        detail: `la deja a las ${formatHhmm(position.until)}`,
        level: level(position.levelFt),
        levelInterpolated: false,
        gs: NONE,
      };
    case 'between':
      return {
        where: `${position.from} → ${position.to}`,
        detail: `faltan ${position.distToGoNm.toFixed(1)} NM · ${position.to} a las ${formatHhmm(position.toEto)}`,
        level: level(position.levelFt),
        levelInterpolated: position.levelInterpolated,
        gs: `${position.gsKt} kt`,
      };
    case 'past':
      return {
        where: 'Ya salió',
        detail: `${position.fix} a las ${formatHhmm(position.at)}`,
        level: NONE,
        levelInterpolated: false,
        gs: NONE,
      };
  }
}

/**
 * El punto que se marca en la strip a la hora del reloj: sobre el que está, el de la espera o
 * aquel al que se dirige. Antes de entrar y después de salir no se marca ninguno.
 */
export function clockMark(
  position: FlightPosition | null,
  clock: UtcMinutes
): { readonly fix: string; readonly note: string } | null {
  if (position === null) return null;
  const at = `A las ${formatClock(clock)}`;
  switch (position.kind) {
    case 'over':
      return { fix: position.fix, note: `${at}, sobre ${position.fix}.` };
    case 'holding':
      return { fix: position.fix, note: `${at}, en espera en ${position.fix}.` };
    case 'between':
      return {
        fix: position.to,
        note: `${at}, rumbo a ${position.to}: faltan ${position.distToGoNm.toFixed(1)} NM.`,
      };
    default:
      return null;
  }
}

export interface ClockPanelProps {
  readonly clock: UtcMinutes;
  /** La hora de inicio del ejercicio: a ella vuelve «Inicio». */
  readonly start: UtcMinutes;
  readonly onClock: (minutes: UtcMinutes) => void;
  readonly header: BoardHeader;
  readonly onHeader: (patch: Partial<BoardHeader>, coalesceKey: string | null) => void;
  /** Los vuelos en el orden del tablero, con su posición a la hora del reloj. */
  readonly rows: readonly { readonly flight: Flight; readonly position: FlightPosition | null }[];
  readonly showComputed: boolean;
  readonly onShowComputed: () => void;
  /** La tabla de posiciones se pliega cuando ya se revisó. */
  readonly positionsOpen: boolean;
  readonly onTogglePositions: () => void;
}

export function ClockPanel({
  clock,
  start,
  onClock,
  header,
  onHeader,
  rows,
  showComputed,
  onShowComputed,
  positionsOpen,
  onTogglePositions,
}: ClockPanelProps) {
  const set = (minutes: number) => onClock(normalize(minutes));
  const text = formatHhmm(clock);
  const label = formatClock(clock);
  const qnhProblem = checkQnh(header.qnh);

  const arrow = (delta: number, name: string, up: boolean) => (
    <button
      type="button"
      className={styles.arrow}
      aria-label={name}
      title={name}
      onClick={() => set(clock + delta)}
    >
      <span aria-hidden="true">{up ? '▲' : '▼'}</span>
    </button>
  );

  return (
    <section className={styles.panel} aria-label="Reloj y cabecera de la corrida">
      <div className={styles.top}>
        <div className={styles.clockCell}>
          <div className={styles.clock}>
            {arrow(60, 'Una hora más', true)}
            <span />
            {arrow(1, 'Un minuto más', true)}
            <div
              className={styles.face}
              role="spinbutton"
              tabIndex={0}
              aria-label="Hora del reloj"
              aria-valuenow={clock}
              aria-valuemin={0}
              aria-valuemax={24 * 60 - 1}
              aria-valuetext={label}
              title="Flechas: un minuto · Re Pág / Av Pág: diez · Inicio: la hora de inicio"
              onKeyDown={(event) => {
                const step: Record<string, number> = {
                  ArrowUp: 1,
                  ArrowDown: -1,
                  PageUp: 10,
                  PageDown: -10,
                };
                const delta = step[event.key];
                // Alt + flechas mueve el reloj por el tablero, como una strip: no la hora.
                if (event.altKey) return;
                if (delta !== undefined) {
                  event.preventDefault();
                  set(clock + delta);
                } else if (event.key === 'Home') {
                  event.preventDefault();
                  set(start);
                }
              }}
            >
              <span>{text.slice(0, 2)}</span>
              <span className={styles.colon}>:</span>
              <span>{text.slice(2)}</span>
            </div>
            {arrow(-60, 'Una hora menos', false)}
            <span />
            {arrow(-1, 'Un minuto menos', false)}
          </div>
          <div className={styles.steps}>
            <button type="button" className={styles.step} onClick={() => set(clock + 5)}>
              +5
            </button>
            <button
              type="button"
              className={styles.step}
              disabled={clock === normalize(start)}
              title={`Volver a la hora de inicio del ejercicio, ${formatClock(start)}`}
              onClick={() => set(start)}
            >
              Inicio
            </button>
            <button type="button" className={styles.step} onClick={() => set(clock - 5)}>
              −5
            </button>
          </div>
        </div>

        <div className={styles.fields}>
          <label className={styles.field}>
            <span className={styles.label}>QNH</span>
            <input
              className={cx(styles.input, styles.short, qnhProblem !== null && styles.invalid)}
              value={header.qnh}
              inputMode="numeric"
              maxLength={HEADER_INPUT.qnh.maxLength}
              aria-invalid={qnhProblem !== null}
              title={qnhProblem ?? undefined}
              onChange={(e) =>
                onHeader({ qnh: sanitizeInput(HEADER_INPUT.qnh, e.target.value) }, 'cabecera:qnh')
              }
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>TL</span>
            <input
              className={cx(styles.input, styles.short)}
              value={header.transitionLevel}
              maxLength={HEADER_INPUT.transitionLevel.maxLength}
              onChange={(e) =>
                onHeader(
                  { transitionLevel: sanitizeInput(HEADER_INPUT.transitionLevel, e.target.value) },
                  'cabecera:tl'
                )
              }
            />
          </label>
          <div className={styles.field}>
            <span className={styles.label}>Met.</span>
            <button
              type="button"
              className={styles.toggle}
              title="Cambiar entre VMC e IMC"
              onClick={() => onHeader({ met: header.met === 'VMC' ? 'IMC' : 'VMC' }, null)}
            >
              {header.met}
            </button>
          </div>
          <label className={cx(styles.field, styles.wide)}>
            <span className={styles.label}>Frecuencias</span>
            <input
              className={styles.input}
              value={header.frequencies}
              placeholder="por escribir"
              maxLength={40}
              onChange={(e) => onHeader({ frequencies: e.target.value }, 'cabecera:frecuencias')}
            />
          </label>
        </div>
      </div>
      {qnhProblem !== null ? (
        <p className={styles.problem} role="alert">
          {qnhProblem}
        </p>
      ) : null}

      <div className={styles.positions}>
        <button
          type="button"
          className={styles.disclosure}
          aria-expanded={positionsOpen}
          onClick={onTogglePositions}
        >
          <span aria-hidden="true" className={styles.chevron}>
            {positionsOpen ? '▾' : '▸'}
          </span>
          Dónde debería estar cada vuelo a las {label}
        </button>
        {!positionsOpen ? null : showComputed ? (
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Vuelo</th>
                <th scope="col">Posición</th>
                <th scope="col" className={styles.num}>
                  Nivel
                </th>
                <th scope="col" className={styles.num}>
                  GS
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ flight, position }) => {
                const p = describePosition(position);
                const active = position !== null && position.kind !== 'notYet' && position.kind !== 'past';
                return (
                  <tr key={flight.id} className={active ? undefined : styles.inactive}>
                    <th scope="row" className={styles.callsign}>
                      {flight.callsign}
                    </th>
                    <td>
                      <span className={styles.where}>{p.where}</span>
                      {p.detail !== '' ? <span className={styles.detail}>{p.detail}</span> : null}
                    </td>
                    <td
                      className={styles.num}
                      title={
                        p.levelInterpolated
                          ? 'Interpolado entre los niveles de los dos puntos: en el tramo no hay nivel publicado.'
                          : undefined
                      }
                    >
                      {p.levelInterpolated ? (
                        <>
                          <span aria-hidden="true">≈ </span>
                          <span className={styles.srOnly}>aproximadamente </span>
                        </>
                      ) : null}
                      {p.level}
                    </td>
                    <td className={styles.num}>{p.gs}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className={styles.hidden}>
            El cálculo está oculto: es lo que el curso está calculando.{' '}
            <button type="button" className={styles.reveal} onClick={onShowComputed}>
              Mostrar el cálculo
            </button>
          </p>
        )}
      </div>
    </section>
  );
}
