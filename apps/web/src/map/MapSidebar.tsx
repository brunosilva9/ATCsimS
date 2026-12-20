/**
 * Panel del mapa: a dónde ir, qué capas ver, la ficha de lo seleccionado, la leyenda y lo que no
 * se puede ubicar por falta de datos.
 */

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import type { MapScope } from './basemap.js';
import { adminPath, feet } from './features.js';
import type { IncompleteAirway, Unplaced } from './features.js';
import { ELEVATION_BANDS_FT, lowerAirwaysWaitForZoom } from './style.js';
import type { AirwayNetworkFilter, LayerToggle, LayerVisibility, Selection } from './style.js';
import styles from './MapSidebar.module.css';

export interface MapMissing {
  readonly fixes: readonly Unplaced[];
  readonly aerodromes: readonly Unplaced[];
  readonly airways: readonly IncompleteAirway[];
  /** Espacios aéreos y sectores de altitud mínima cuyo polígono no se puede dibujar. */
  readonly airspaces: readonly Unplaced[];
  readonly minimumAltitudes: readonly Unplaced[];
}

export interface MapSidebarProps {
  readonly visibility: LayerVisibility;
  readonly onVisibility: (next: LayerVisibility) => void;
  readonly scope: MapScope;
  readonly onScope: (scope: MapScope) => void;
  readonly onChile: () => void;
  /** null si ningún fix del TMA tiene coordenadas: no hay a dónde ir. */
  readonly onTma: (() => void) | null;
  readonly missing: MapMissing;
  /** Aerovías cuya sigla no sigue el Anexo 11: el filtro de red no las oculta. */
  readonly unclassifiedAirways: readonly string[];
  /** Cuántos registros hay de cada capa que puede estar vacía en la base (N-23). */
  readonly loaded: { readonly airspaces: number; readonly minimumAltitudes: number };
  readonly onSelect: (selection: Selection) => void;
  readonly isAdmin: boolean;
  readonly children: ReactNode;
}

const LAYER_LABELS: readonly [LayerToggle, string][] = [
  ['aerodromes', 'Aeródromos'],
  ['fixes', 'Fixes'],
  ['airspaces', 'Espacios aéreos'],
  ['minimumAltitudes', 'Altitudes mínimas'],
  ['labels', 'Nombres'],
];

/** Lo que dice el panel cuando una capa encendida no tiene nada cargado todavía. */
const EMPTY_LAYERS: readonly ['airspaces' | 'minimumAltitudes', string][] = [
  ['airspaces', 'No hay espacios aéreos cargados: se cargan en Administración › Espacios aéreos.'],
  ['minimumAltitudes', 'No hay sectores de altitud mínima cargados: se cargan en Administración › Altitudes mínimas.'],
];

const AIRWAY_LABELS: readonly [LayerToggle, string][] = [
  ['airwaysUpper', 'Superiores'],
  ['airwaysLower', 'Inferiores'],
];

const NETWORKS: readonly [AirwayNetworkFilter, string][] = [
  ['all', 'Todas'],
  ['regional', 'Internacional'],
  ['national', 'Nacional'],
];

const REFERENCE_LABELS: readonly [LayerToggle, string][] = [
  ['cities', 'Ciudades'],
  ['peaks', 'Cumbres'],
  ['relief', 'Relieve'],
  ['elevation', 'Elevación'],
];

const SCOPES: readonly [MapScope, string][] = [
  ['chile', 'Solo Chile'],
  ['mundo', 'Mundo'],
];

/** «2000 – 5000 ft» … «Sobre 20 000 ft», una por banda; bajo 2000 ft no hay color. */
const ELEVATION_LEGEND = ELEVATION_BANDS_FT.map((ft, i) => {
  const next = ELEVATION_BANDS_FT[i + 1];
  return next === undefined ? `Sobre ${feet(ft)} ft` : `${feet(ft)} – ${feet(next)} ft`;
});

export function MapSidebar(props: MapSidebarProps) {
  const { visibility, onVisibility, scope, onScope, onChile, onTma, missing, unclassifiedAirways, loaded, onSelect, isAdmin, children } =
    props;
  const airwaysOn = visibility.airwaysUpper || visibility.airwaysLower;
  const toggles = (labels: readonly [LayerToggle, string][]) => (
    <div className={styles.layers}>
      {labels.map(([key, label]) => (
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
  );

  return (
    <aside className={styles.sidebar}>
      <section className={styles.block}>
        <h3 className={styles.title}>Ámbito</h3>
        <div className={styles.row} role="radiogroup" aria-label="Ámbito del mapa">
          {SCOPES.map(([value, label]) => (
            <label key={value} className={styles.check}>
              <input type="radio" name="map-scope" checked={scope === value} onChange={() => onScope(value)} />
              {label}
            </label>
          ))}
        </div>
        <p className={styles.hint}>
          {scope === 'chile'
            ? 'Chile, sus islas y los países vecinos, con más detalle.'
            : 'El globo completo; el resto del mundo, con menos detalle.'}
        </p>
      </section>

      <section className={styles.block}>
        <h3 className={styles.title}>Ir a</h3>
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
        {toggles(LAYER_LABELS)}
        {EMPTY_LAYERS.filter(([key]) => visibility[key] && loaded[key] === 0).map(([key, text]) => (
          <p key={key} className={styles.hint}>
            {text}
          </p>
        ))}
      </section>

      <section className={styles.block}>
        <h3 className={styles.title}>Aerovías</h3>
        {toggles(AIRWAY_LABELS)}
        <div className={styles.row} role="radiogroup" aria-label="Red de aerovías">
          {NETWORKS.map(([value, label]) => (
            <label key={value} className={airwaysOn ? styles.check : `${styles.check} ${styles.checkOff}`}>
              <input
                type="radio"
                name="map-airway-network"
                checked={visibility.airwayNetwork === value}
                disabled={!airwaysOn}
                onChange={() => onVisibility({ ...visibility, airwayNetwork: value })}
              />
              {label}
            </label>
          ))}
        </div>
        {lowerAirwaysWaitForZoom(visibility) ? (
          <p className={styles.hint}>
            Con las dos, las solo inferiores aparecen al acercar el mapa; con «Inferiores» sola, siempre.
          </p>
        ) : null}
        {visibility.airwayNetwork !== 'all' && airwaysOn ? (
          <p className={styles.hint}>
            Según la letra de la sigla (OACI, Anexo 11). La red internacional también la usan vuelos
            nacionales.
          </p>
        ) : null}
        {unclassifiedAirways.length > 0 ? (
          <p className={styles.hint}>
            Sin clasificar, se ven con cualquier red: {unclassifiedAirways.join(', ')}. Su sigla no
            sigue el Anexo 11.
          </p>
        ) : null}
      </section>

      <section className={styles.block}>
        <h3 className={styles.title}>Referencia</h3>
        {toggles(REFERENCE_LABELS)}
        {visibility.relief || visibility.elevation ? (
          <p className={styles.hint}>
            Relieve de unos 2 km de resolución, sin obstáculos. No reemplaza las altitudes mínimas
            publicadas.
          </p>
        ) : null}
        {visibility.elevation ? (
          <ul className={styles.legend} aria-label="Bandas de elevación">
            <li>
              <span className={`${styles.swatch} ${styles.band}`} />
              <span className={styles.data}>Bajo {feet(ELEVATION_BANDS_FT[0])} ft, sin color</span>
            </li>
            {ELEVATION_LEGEND.map((label, i) => (
              <li key={label}>
                <span className={`${styles.swatch} ${styles.band}`} style={{ background: `var(--map-elev-${i + 1})` }} />
                <span className={styles.data}>{label}</span>
              </li>
            ))}
          </ul>
        ) : null}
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
        {missing.airspaces.length > 0 ? (
          <UnplacedList
            title="Espacios aéreos sin dibujar"
            items={missing.airspaces}
            collection="airspaces"
            onPick={(id) => onSelect({ kind: 'airspace', id })}
            isAdmin={isAdmin}
          />
        ) : null}
        {missing.minimumAltitudes.length > 0 ? (
          <UnplacedList
            title="Sectores sin dibujar"
            items={missing.minimumAltitudes}
            collection="minimumAltitudes"
            onPick={(id) => onSelect({ kind: 'minimumAltitude', id })}
            isAdmin={isAdmin}
          />
        ) : null}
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
              <rect x="3" y="2.5" width="18" height="9" className={styles.restricted} />
            </svg>
            Área restringida o prohibida
          </li>
          <li>
            <svg viewBox="0 0 24 14" className={styles.swatch} aria-hidden="true">
              <rect x="3" y="2.5" width="18" height="9" className={`${styles.restricted} ${styles.dashed}`} />
            </svg>
            Área peligrosa
          </li>
          <li>
            <svg viewBox="0 0 24 14" className={styles.swatch} aria-hidden="true">
              <rect x="3" y="2.5" width="18" height="9" className={styles.mva} />
            </svg>
            Sector de altitud mínima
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
