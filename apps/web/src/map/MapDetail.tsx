/**
 * La ficha de lo seleccionado en el mapa: sus datos y lo que le falta, con el acceso a su edición
 * en /admin para quien tiene el rol. Un fix o un aeródromo sin posición también tiene ficha: se
 * elige desde la lista de sin ubicar.
 */

import { aerodromeGaps, airwayDesignator, airwaySequences, fixGaps, hasPosition } from '@brunosilva9/atcsims-core';
import type { AirwayNavigation, AirwayNetwork, MissingData } from '@brunosilva9/atcsims-core';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { useNavdataStore } from '../state/navdata.js';
import { adminPath } from './features.js';
import type { Selection } from './style.js';
import styles from './MapDetail.module.css';

const AERODROME_TYPES: Record<string, string> = {
  large: 'Grande',
  medium: 'Mediano',
  small: 'Pequeño',
  heliport: 'Helipuerto',
  seaplane: 'Hidroaeródromo',
};

const POSITION_SOURCES: Record<string, string> = {
  ourairports: 'OurAirports, sin verificar: contrastar con el AIP',
  aip: 'AIP',
  dependencia: 'Dependencia',
};

const sourceLabel = (source: string | undefined) => (source ? (POSITION_SOURCES[source] ?? source) : null);

const LEVELS: Record<string, string> = { upper: 'Superior', lower: 'Inferior', both: 'Superior e inferior' };

const NETWORKS: Record<AirwayNetwork, string> = { regional: 'Internacional (regional OACI)', national: 'Nacional' };
const NAVIGATION: Record<AirwayNavigation, string> = { rnav: 'RNAV', conventional: 'Convencional' };

const coords = (lat: number | null | undefined, lon: number | null | undefined) =>
  typeof lat === 'number' && typeof lon === 'number' ? `${lat.toFixed(4)}, ${lon.toFixed(4)}` : null;

export interface MapDetailProps {
  readonly selection: Selection | null;
  readonly onSelect: (selection: Selection) => void;
  readonly isAdmin: boolean;
}

export function MapDetail({ selection, onSelect, isAdmin }: MapDetailProps) {
  const fixes = useNavdataStore((s) => s.fixes);
  const airways = useNavdataStore((s) => s.airways);
  const aerodromes = useNavdataStore((s) => s.aerodromes);
  const coordinates = useNavdataStore((s) => s.coordinates);
  const tma = useNavdataStore((s) => s.tma);

  if (selection === null) {
    return <p className={styles.empty}>Al seleccionar un aeródromo, un fix o una aerovía se muestra su ficha.</p>;
  }

  if (selection.kind === 'aerodrome') {
    const a = aerodromes.find((x) => x.icao === selection.id);
    if (a === undefined) return <Gone id={selection.id} />;
    return (
      <Card
        id={a.icao}
        name={a.name}
        rows={[
          ['IATA', a.iata ?? null],
          ['Tamaño', a.type ? (AERODROME_TYPES[a.type] ?? a.type) : null],
          ['Posición', coords(a.lat, a.lon)],
          ['Elevación', typeof a.elevationFt === 'number' ? `${a.elevationFt} ft` : null],
          ['Variación', typeof a.magneticVariationDeg === 'number' ? `${a.magneticVariationDeg}° (+ este)` : null],
          ['Fuente', sourceLabel(a.positionSource)],
        ]}
        gaps={aerodromeGaps(a, { isTmaAerodrome: a.icao === tma?.aerodrome })}
        edit={isAdmin ? adminPath('aerodromes', a.icao) : null}
      />
    );
  }

  if (selection.kind === 'fix') {
    const f = fixes.find((x) => x.ident === selection.id);
    if (f === undefined) return <Gone id={selection.id} />;
    const dme =
      f.dmeNavaid !== undefined && f.dmeRadialDeg !== undefined && f.dmeDistanceNm !== undefined
        ? `${f.dmeNavaid}, radial ${f.dmeRadialDeg}°, ${f.dmeDistanceNm} NM`
        : null;
    return (
      <Card
        id={f.ident}
        name={f.name !== f.ident ? f.name : null}
        rows={[
          ['Tipo', f.type ?? null],
          ['Alcance', f.scope || null],
          ['Posición', f.type === 'ALTITUDE_POINT' ? 'punto de altitud, sin posición' : coords(f.lat, f.lon)],
          ['DME', dme],
          [
            'Declinación',
            typeof f.stationDeclinationDeg === 'number' ? `${f.stationDeclinationDeg}° (+ este)` : null,
          ],
          ['MEA', f.meaFt !== null ? `${f.meaFt} ft` : null],
          ['MCL', f.mclFt !== null ? `${f.mclFt} ft` : null],
          ['Fuente', sourceLabel(f.positionSource)],
          ['Fuente de la declinación', sourceLabel(f.stationDeclinationSource)],
        ]}
        gaps={fixGaps(f)}
        edit={isAdmin ? adminPath('fixes', f.ident) : null}
      />
    );
  }

  const airway = airways.find((x) => x.ident === selection.id);
  if (airway === undefined) return <Gone id={selection.id} />;
  const sequences = airwaySequences(airway);
  const designator = airwayDesignator(airway.ident);
  return (
    <Card
      id={airway.ident}
      name={null}
      rows={[
        ['Niveles', LEVELS[airway.levels] ?? airway.levels],
        ['Red', designator === null ? 'Sin clasificar: la sigla no sigue el Anexo 11' : NETWORKS[designator.network]],
        ['Navegación', designator === null ? null : NAVIGATION[designator.navigation]],
      ]}
      gaps={sequences.length === 0 ? [{ field: 'fixes', label: 'secuencia de fixes' }] : []}
      edit={isAdmin ? adminPath('airways', airway.ident) : null}
    >
      {sequences.map((sequence, k) => (
        <p key={k} className={styles.sequence}>
          {sequence.map((ident, i) => {
            const c = coordinates.get(ident);
            const placed = c !== undefined && hasPosition(c);
            return (
              <span key={`${ident}-${i}`}>
                {i > 0 ? ' – ' : ''}
                <button
                  type="button"
                  className={placed ? styles.fixLink : styles.fixLinkMissing}
                  title={placed ? undefined : 'Sin posición: la aerovía se corta aquí'}
                  onClick={() => onSelect({ kind: 'fix', id: ident })}
                >
                  {ident}
                </button>
              </span>
            );
          })}
        </p>
      ))}
    </Card>
  );
}

function Card(props: {
  readonly id: string;
  readonly name: string | null;
  readonly rows: readonly (readonly [string, string | null])[];
  readonly gaps: readonly MissingData[];
  readonly edit: string | null;
  readonly children?: ReactNode;
}) {
  const { id, name, rows, gaps, edit, children } = props;
  return (
    <div className={styles.card}>
      <h3 className={styles.heading}>
        <span className={styles.id}>{id}</span>
        {name ? <span className={styles.name}>{name}</span> : null}
      </h3>
      <dl className={styles.rows}>
        {rows
          .filter(([, value]) => value !== null)
          .map(([label, value]) => (
            <div key={label} className={styles.row}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      {children}
      {gaps.length > 0 ? (
        <p className={styles.gaps}>Le falta: {gaps.map((g) => g.label).join(', ')}.</p>
      ) : (
        <p className={styles.complete}>Sin datos faltantes.</p>
      )}
      {edit !== null ? (
        <Link className={styles.edit} to={edit}>
          Editar en Administración
        </Link>
      ) : null}
    </div>
  );
}

function Gone({ id }: { readonly id: string }) {
  return <p className={styles.empty}>{id} ya no está en la base.</p>;
}
