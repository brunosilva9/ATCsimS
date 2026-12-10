/**
 * Panel del mapa: a dónde ir, qué capas ver, la ficha de lo seleccionado, la leyenda y lo que no
 * se puede ubicar por falta de datos.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { adminPath } from './features.js';
import type { IncompleteAirway, Unplaced } from './features.js';
import type { LayerVisibility, Selection } from './style.js';
import styles from './MapSidebar.module.css';

export interface MapMissing {
  readonly fixes: readonly Unplaced[];
  readonly aerodromes: readonly Unplaced[];
  readonly airways: readonly IncompleteAirway[];
}

export interface MapSidebarProps {
  readonly visibility: LayerVisibility;
  readonly onVisibility: (next: LayerVisibility) => void;
  readonly onChile: () => void;
  /** null si ningún fix del TMA tiene coordenadas: no hay a dónde ir. */
  readonly onTma: (() => void) | null;
  readonly missing: MapMissing;
  readonly onSelect: (selection: Selection) => void;
  readonly isAdmin: boolean;
  readonly children: ReactNode;
}

const LAYER_LABELS: readonly [keyof LayerVisibility, string][] = [
  ['aerodromes', 'Aeródromos'],
  ['airways', 'Aerovías'],
  ['fixes', 'Fixes'],
  ['labels', 'Nombres'],
];

export function MapSidebar(props: MapSidebarProps) {
  const { visibility, onVisibility, onChile, onTma, missing, onSelect, isAdmin, children } = props;

  return (
    <aside className={styles.sidebar}>
      <section className={styles.block}>
        <h3 className={styles.title}>Ver</h3>
        <div className={styles.row}>
          <button type="button" className={styles.button} onClick={onChile}>
            Chile
          </button>
          <button
            type="button"
            className={styles.button}
            onClick={onTma ?? undefined}
            disabled={onTma === null}
            title={onTma === null ? 'Ningún fix del TMA tiene coordenadas' : undefined}
          >
            TMA Santiago
          </button>
        </div>
      </section>

      <section className={styles.block}>
        <h3 className={styles.title}>Capas</h3>
        <div className={styles.layers}>
          {LAYER_LABELS.map(([key, label]) => (
            <label key={key} className={styles.check}>
              <input
                type="checkbox"
                checked={visibility[key]}
                onChange={(e) => onVisibility({ ...visibility, [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
      </section>

      <section className={styles.block}>{children}</section>

      <section className={styles.block}>
        <h3 className={styles.title}>Sin ubicar</h3>
        <UnplacedList
          title="Fixes sin posición"
          items={missing.fixes}
          collection="fixes"
          onPick={(id) => onSelect({ kind: 'fix', id })}
          isAdmin={isAdmin}
        />
        <UnplacedList
          title="Aeródromos sin posición"
          items={missing.aerodromes}
          collection="aerodromes"
          onPick={(id) => onSelect({ kind: 'aerodrome', id })}
          isAdmin={isAdmin}
        />
        <details className={styles.details}>
          <summary>
            Aerovías cortadas <span className={styles.count}>{missing.airways.length}</span>
          </summary>
          <p className={styles.hint}>Se dibujan solo entre fixes con posición.</p>
          <ul className={styles.list}>
            {missing.airways.map((a) => (
              <li key={a.id}>
                <button type="button" className={styles.ident} onClick={() => onSelect({ kind: 'airway', id: a.id })}>
                  {a.id}
                </button>
                <span className={styles.gaps}>falta {a.unplacedFixes.join(', ')}</span>
              </li>
            ))}
          </ul>
        </details>
      </section>

      <section className={styles.block}>
        <h3 className={styles.title}>Leyenda</h3>
        <ul className={styles.legend}>
          <li>
            <svg viewBox="0 0 24 8" className={styles.swatch} aria-hidden="true">
              <line x1="0" y1="4" x2="24" y2="4" className={styles.upper} />
            </svg>
            Aerovía superior
          </li>
          <li>
            <svg viewBox="0 0 24 8" className={styles.swatch} aria-hidden="true">
              <line x1="0" y1="4" x2="24" y2="4" className={styles.lower} />
            </svg>
            Aerovía inferior
          </li>
          <li>
            <svg viewBox="0 0 24 8" className={styles.swatch} aria-hidden="true">
              <line x1="0" y1="4" x2="24" y2="4" className={styles.upper} />
              <line x1="0" y1="4" x2="24" y2="4" className={styles.both} />
            </svg>
            Superior e inferior
          </li>
          <li>
            <svg viewBox="0 0 24 14" className={styles.swatch} aria-hidden="true">
              <polygon points="12,2 18,12 6,12" className={styles.fixTma} />
            </svg>
            Fix del TMA (waypoint)
          </li>
          <li>
            <svg viewBox="0 0 24 14" className={styles.swatch} aria-hidden="true">
              <polygon points="12,2 18,12 6,12" className={styles.fixEnr} />
            </svg>
            Fix en ruta
          </li>
          <li>
            <svg viewBox="0 0 24 14" className={styles.swatch} aria-hidden="true">
              <polygon points="17,7 14.5,11.3 9.5,11.3 7,7 9.5,2.7 14.5,2.7" className={styles.fixEnr} />
            </svg>
            VOR
          </li>
          <li>
            <svg viewBox="0 0 24 14" className={styles.swatch} aria-hidden="true">
              <rect x="7.5" y="2.5" width="9" height="9" className={styles.fixEnr} />
            </svg>
            Punto DME
          </li>
          <li>
            <svg viewBox="0 0 24 14" className={styles.swatch} aria-hidden="true">
              <circle cx="12" cy="7" r="4.5" className={styles.aerodrome} />
            </svg>
            Aeródromo
          </li>
          <li>
            <svg viewBox="0 0 24 14" className={styles.swatch} aria-hidden="true">
              <circle cx="12" cy="7" r="4.5" className={styles.aerodromeIncomplete} />
            </svg>
            Aeródromo con datos faltantes
          </li>
        </ul>
      </section>
    </aside>
  );
}

function UnplacedList(props: {
  readonly title: string;
  readonly items: readonly Unplaced[];
  readonly collection: string;
  readonly onPick: (id: string) => void;
  readonly isAdmin: boolean;
}) {
  const { title, items, collection, onPick, isAdmin } = props;
  return (
    <details className={styles.details}>
      <summary>
        {title} <span className={styles.count}>{items.length}</span>
      </summary>
      {items.length === 0 ? <p className={styles.hint}>Ninguno.</p> : null}
      <ul className={styles.list}>
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className={styles.ident} onClick={() => onPick(item.id)}>
              {item.id}
            </button>
            <span className={styles.gaps}>{item.gaps.map((g) => g.label).join(', ')}</span>
            {isAdmin ? (
              <Link className={styles.edit} to={adminPath(collection, item.id)}>
                Editar
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
