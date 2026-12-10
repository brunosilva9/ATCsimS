/**
 * La tabla de una coleccion: fila por documento, con "editar"/"nuevo". El detalle de cada
 * registro lo arma AdminRecordForm.tsx segun el mismo CollectionSchema.
 */

import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import { useNavdataStore } from '../state/navdata.js';
import type { NavdataState } from '../state/navdata.js';
import { AdminRecordForm } from './AdminRecordForm.js';
import type { CollectionSchema } from './AdminSchema.js';
import { computeDocId, formatUpdatedAt } from './AdminSchema.js';
import shared from './shared.module.css';
import styles from './AdminCollectionList.module.css';

type Draft = Record<string, unknown>;

type Editing = { readonly kind: 'list' } | { readonly kind: 'new' } | { readonly kind: 'edit'; readonly record: Draft };

function rowsFor(schema: CollectionSchema, navdata: NavdataState): readonly Draft[] {
  if (schema.collection === 'tma') {
    return navdata.tma ? [navdata.tma as unknown as Draft] : [];
  }
  const value = (navdata as unknown as Record<string, unknown>)[schema.collection];
  return Array.isArray(value) ? (value as readonly Draft[]) : [];
}

/** Un resumen de una linea: los primeros campos de texto/numero/booleano, sin listas ni tramos. */
function summaryOf(schema: CollectionSchema, record: Draft): string {
  const parts = schema.fields
    .filter((f) => f.type === 'text' || f.type === 'number' || f.type === 'boolean' || f.type === 'select')
    .slice(0, 4)
    .map((f) => {
      const v = record[f.key];
      if (v === null || v === undefined) return null;
      return typeof v === 'boolean' ? `${f.label}: ${v ? 'sí' : 'no'}` : `${f.label}: ${v}`;
    })
    .filter((s): s is string => s !== null);
  return parts.join(' · ');
}

/** Aplana cualquier valor (numero, booleano, array, array de arrays) a texto para buscar en el. */
function flatten(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(flatten).join(' ');
  if (typeof value === 'object') return Object.values(value).map(flatten).join(' ');
  return String(value);
}

function matches(record: Draft, needle: string): boolean {
  if (needle === '') return true;
  return Object.values(record).some((v) => flatten(v).toUpperCase().includes(needle));
}

type Sort = 'default' | 'recent' | 'oldest';

export interface AdminCollectionListProps {
  readonly schema: CollectionSchema;
  /** ID de documento que se abre al entrar (`&registro=` en la direccion). */
  readonly openId?: string | null;
  /** Se cerro el formulario: quien abrio el registro por la direccion lo saca de ella. */
  readonly onRecordClosed?: () => void;
}

export function AdminCollectionList({ schema, openId = null, onRecordClosed }: AdminCollectionListProps) {
  const navdata = useNavdataStore();
  const rows = useMemo(() => rowsFor(schema, navdata), [schema, navdata]);
  const [editing, setEditing] = useState<Editing>(() => {
    const record = openId === null ? undefined : rows.find((r) => computeDocId(schema, r) === openId);
    return record === undefined ? { kind: 'list' } : { kind: 'edit', record };
  });
  // El formulario reemplaza a la lista; al cerrarlo se vuelve a donde estaba y se marca la fila
  // editada, en vez de dejar a quien edita al principio de una lista de cien registros.
  const scrollBack = useRef<number | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const focusRow = useRef<HTMLTableRowElement | null>(null);
  const wrap = useRef<HTMLDivElement | null>(null);

  const open = (next: Editing) => {
    scrollBack.current = window.scrollY;
    setEditing(next);
  };
  const close = (savedId?: string) => {
    setFocusId(savedId ?? (editing.kind === 'edit' ? computeDocId(schema, editing.record) : null));
    setEditing({ kind: 'list' });
    onRecordClosed?.();
  };

  useLayoutEffect(() => {
    if (editing.kind !== 'list') {
      // Abajo en la lista, el formulario quedaba fuera de la vista.
      wrap.current?.scrollIntoView({ block: 'start' });
      return;
    }
    if (scrollBack.current !== null) {
      window.scrollTo(0, scrollBack.current);
      scrollBack.current = null;
    }
    // Una fila nueva o renombrada puede estar en otro lugar de la lista.
    focusRow.current?.scrollIntoView({ block: 'nearest' });
  }, [editing, focusId]);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('default');
  const needle = query.trim().toUpperCase();
  const filtered = useMemo(() => rows.filter((r) => matches(r, needle)), [rows, needle]);
  const visible = useMemo(() => {
    if (sort === 'default') return filtered;
    // Sin `updatedAt` (nunca se edito desde /admin) cuenta como lo mas antiguo posible.
    const withTime = filtered.map((r) => ({ r, t: typeof r.updatedAt === 'number' ? r.updatedAt : 0 }));
    withTime.sort((a, b) => (sort === 'recent' ? b.t - a.t : a.t - b.t));
    return withTime.map(({ r }) => r);
  }, [filtered, sort]);

  if (editing.kind !== 'list') {
    return (
      <div ref={wrap}>
        <AdminRecordForm
          schema={schema}
          initial={editing.kind === 'edit' ? editing.record : null}
          onClose={close}
        />
      </div>
    );
  }

  const canCreate = schema.collection !== 'tma' || rows.length === 0;

  return (
    <div className={styles.wrap} ref={wrap}>
      <div className={shared.sectionHead}>
        <label className={styles.search} htmlFor="admin-search">
          <span className={styles.searchLabel}>Buscar</span>
          <input
            type="search"
            id="admin-search"
            value={query}
            placeholder="Filtrar por cualquier valor…"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <label className={styles.search} htmlFor="admin-sort">
          <span className={styles.searchLabel}>Ordenar</span>
          <select id="admin-sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="default">Como están</option>
            <option value="recent">Modificado más reciente</option>
            <option value="oldest">Modificado más antiguo</option>
          </select>
        </label>
        {canCreate ? (
          <button type="button" className={styles.primary} onClick={() => open({ kind: 'new' })}>
            Nuevo
          </button>
        ) : null}
      </div>

      <p className={shared.note}>
        {visible.length} de {rows.length} registros
        {needle === '' ? '' : ` que contienen “${query.trim()}”`}.
      </p>

      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <tbody>
            {visible.map((record) => {
              const id = computeDocId(schema, record);
              const focused = id === focusId;
              return (
                <tr
                  key={id}
                  ref={focused ? focusRow : undefined}
                  className={focused ? styles.rowFocus : undefined}
                >
                  <td className={styles.ident}>{id}</td>
                  <td className={styles.summary}>{summaryOf(schema, record)}</td>
                  <td className={styles.summary}>{formatUpdatedAt(record.updatedAt)}</td>
                  <td className={styles.actionCell}>
                    <button
                      type="button"
                      className={styles.link}
                      onClick={() => open({ kind: 'edit', record })}
                    >
                      Editar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
