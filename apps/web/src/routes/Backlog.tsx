/**
 * El backlog del proyecto, solo para admin (N-09).
 *
 * El texto es docs/BACKLOG.md incorporado al build: se ve lo que quedo en la ultima publicacion y
 * no se edita desde aqui, porque el backlog cambia solo por commit. Lo que si se escribe aqui son
 * los comentarios de cada item, donde el ATC deja sus referencias, y «Sugerencias y errores»
 * (N-22), para lo que no es de ningun item. Esa seccion va primero y es la que se abre al entrar:
 * es lo que el ATC viene a escribir con mas frecuencia.
 *
 * Se carga bajo demanda (App.tsx): el markdown y su conversor no los necesita nadie mas.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import backlogSource from '../../../../docs/BACKLOG.md?raw';
import {
  FEEDBACK_ITEM,
  LEVEL_LABEL,
  OWNER_HINT,
  OWNER_LABEL,
  formerIdMap,
  groupComments,
  parseBacklog,
  renderBacklogMarkdown,
  type BacklogComment,
  type BacklogItem,
  type BacklogOwner,
} from '../lib/backlog.js';
import { listComments } from '../lib/backlogComments.js';
import { useAuthStore } from '../state/auth.js';
import { BacklogThread } from './BacklogThread.js';
import shared from './shared.module.css';
import styles from './Backlog.module.css';

type CommentsState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly list: readonly BacklogComment[] }
  | { readonly status: 'error'; readonly message: string };

const ITEMS: readonly BacklogItem[] = parseBacklog(backlogSource);
const FORMER_IDS = formerIdMap(ITEMS);

/** El filtro del indice: todos los items o solo los de una etiqueta. */
type OwnerFilter = 'all' | BacklogOwner;

const OWNER_FILTERS: readonly { value: OwnerFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'atc', label: 'ATC' },
  { value: 'dev', label: 'Dev' },
];

function OwnerTag({ owner }: { owner: BacklogOwner }) {
  return (
    <span className={owner === 'atc' ? styles.ownerAtc : styles.ownerDev} title={OWNER_HINT[owner]}>
      {OWNER_LABEL[owner]}
    </span>
  );
}

export function Backlog() {
  const user = useAuthStore((s) => s.user);
  const [params, setParams] = useSearchParams();
  const [comments, setComments] = useState<CommentsState>({ status: 'loading' });
  const [ownerFilter, setOwnerFilter] = useState<OwnerFilter>('all');

  const load = useCallback(async () => {
    try {
      setComments({ status: 'ready', list: await listComments() });
    } catch (err) {
      setComments({ status: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(
    () =>
      groupComments(
        comments.status === 'ready' ? comments.list : [],
        ITEMS.map((i) => i.id),
        FORMER_IDS
      ),
    [comments]
  );

  // Un enlace con el identificador anterior (`?item=M-02`) lleva al item ya promovido.
  const requestedId = params.get('item') ?? FEEDBACK_ITEM;
  const selectedId = FORMER_IDS.get(requestedId) ?? requestedId;
  const feedbackSelected = selectedId === FEEDBACK_ITEM;
  const item = ITEMS.find((i) => i.id === selectedId) ?? null;
  const html = useMemo(() => (item === null ? '' : renderBacklogMarkdown(item.body)), [item]);

  const select = (id: string) => setParams({ item: id }, { replace: true });

  const entry = (id: string, title: string | null, owner: BacklogOwner | null = null) => {
    const count = (grouped.byItem.get(id) ?? grouped.closed.get(id) ?? []).length;
    return (
      <li key={id}>
        <button
          type="button"
          className={id === selectedId ? styles.entryOn : styles.entry}
          aria-current={id === selectedId ? 'true' : undefined}
          onClick={() => select(id)}
        >
          <span className={styles.entryId}>{id}</span>
          <span className={styles.entryTitle}>{title ?? 'Ítem cerrado'}</span>
          <span className={styles.entryMeta}>
            {owner !== null ? <OwnerTag owner={owner} /> : null}
            {count > 0 ? (
              <span className={styles.entryCount} aria-label={`${count} comentarios`}>
                {count}
              </span>
            ) : null}
          </span>
        </button>
      </li>
    );
  };

  const visible = (i: BacklogItem) => ownerFilter === 'all' || i.owner === ownerFilter;

  const closedSelected = item === null && grouped.closed.has(selectedId);
  const thread =
    feedbackSelected
      ? grouped.feedback
      : (grouped.byItem.get(selectedId) ?? grouped.closed.get(selectedId) ?? []);

  return (
    <div className={shared.page}>
      <header className={shared.pageHead}>
        <div>
          <p className={shared.eyebrow}>Administración</p>
          <h2 className={shared.pageTitle}>Backlog</h2>
          <p className={shared.lead}>
            Lo planificado para ATCsimS, tal como quedó en la última publicación del sitio. En
            cada ítem se dejan las fuentes, los valores y las observaciones que sirven para
            trabajarlo: quien lo implemente los lee antes de empezar. Lo que no es de ningún
            ítem va en «Sugerencias y errores».
          </p>
        </div>
      </header>

      {comments.status === 'error' ? (
        <div className={shared.notice} role="alert">
          <strong>No se pudieron leer los comentarios.</strong> {comments.message}. Si dice
          «permission», falta publicar <code>firestore.rules</code> en Consola Firebase ›
          Firestore › Reglas: la regla de <code>backlogComments</code> es nueva.
        </div>
      ) : null}

      <div className={styles.layout}>
        <nav className={styles.index} aria-label="Ítems del backlog">
          <div className={styles.group}>
            <h3 className={styles.groupTitle}>
              Sugerencias y errores
              <span className={styles.groupHint}>fuera de un ítem</span>
            </h3>
            <ul className={styles.entries}>
              <li>
                <button
                  type="button"
                  className={feedbackSelected ? styles.entryOn : styles.entry}
                  aria-current={feedbackSelected ? 'true' : undefined}
                  onClick={() => select(FEEDBACK_ITEM)}
                >
                  <span className={styles.entryTitleWide}>
                    Recomendaciones, sugerencias y errores
                  </span>
                  {grouped.feedback.length > 0 ? (
                    <span
                      className={styles.entryCount}
                      aria-label={`${grouped.feedback.length} entradas`}
                    >
                      {grouped.feedback.length}
                    </span>
                  ) : null}
                </button>
              </li>
            </ul>
          </div>
          <div className={styles.filter} role="group" aria-label="Mostrar ítems">
            {OWNER_FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                className={ownerFilter === f.value ? styles.filterOn : styles.filterOption}
                aria-pressed={ownerFilter === f.value}
                onClick={() => setOwnerFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>
          {ownerFilter !== 'all' ? (
            <p className={styles.filterHint}>{OWNER_HINT[ownerFilter]}</p>
          ) : null}
          {(['next', 'maybe'] as const).map((level) => {
            const items = ITEMS.filter((i) => i.level === level && visible(i));
            return (
              <div key={level} className={styles.group}>
                <h3 className={styles.groupTitle}>
                  {LEVEL_LABEL[level]}
                  <span className={styles.groupHint}>
                    {level === 'next' ? 'comprometido' : 'evaluado, no comprometido'}
                  </span>
                </h3>
                {items.length > 0 ? (
                  <ul className={styles.entries}>
                    {items.map((i) => entry(i.id, i.title, i.owner))}
                  </ul>
                ) : (
                  <p className={styles.groupEmpty}>Ninguno con esta etiqueta.</p>
                )}
              </div>
            );
          })}
          {grouped.closed.size > 0 ? (
            <div className={styles.group}>
              <h3 className={styles.groupTitle}>
                Cerrados
                <span className={styles.groupHint}>con comentarios</span>
              </h3>
              <ul className={styles.entries}>
                {[...grouped.closed.keys()].map((id) => entry(id, null))}
              </ul>
            </div>
          ) : null}
        </nav>

        <article className={styles.detail}>
          {feedbackSelected ? (
            <header className={styles.detailHead}>
              <p className={shared.eyebrow}>Sugerencias y errores</p>
              <h3 className={styles.detailTitle}>Recomendaciones, sugerencias y errores</h3>
              <p className={shared.note}>
                Lo que no es de un ítem: una recomendación sobre cómo se trabaja en la
                dependencia, una mejora para la aplicación o un error en una pantalla, un cálculo o
                un dato de la base. Quien revisa el backlog las lee y, según el caso, corrige el
                error o abre un ítem nuevo. Lo que se refiere a un ítem va mejor en ese ítem.
              </p>
            </header>
          ) : item !== null ? (
            <>
              <header className={styles.detailHead}>
                <p className={styles.detailId}>
                  {item.id}
                  {item.formerId !== null ? ` (${item.formerId})` : ''}
                  <span className={item.level === 'next' ? styles.levelNext : styles.levelMaybe}>
                    {LEVEL_LABEL[item.level]}
                  </span>
                  {item.owner !== null ? <OwnerTag owner={item.owner} /> : null}
                </p>
                <h3 className={styles.detailTitle}>{item.title}</h3>
                {item.owner !== null ? (
                  <p className={styles.ownerHint}>{OWNER_HINT[item.owner]}</p>
                ) : null}
              </header>
              <div className={styles.markdown} dangerouslySetInnerHTML={{ __html: html }} />
            </>
          ) : closedSelected ? (
            <header className={styles.detailHead}>
              <p className={styles.detailId}>{selectedId}</p>
              <h3 className={styles.detailTitle}>Ítem cerrado</h3>
              <p className={shared.note}>
                Ya no está en el backlog: se completó o se descartó, y su registro quedó en el
                commit que lo cerró. Sus comentarios se conservan.
              </p>
            </header>
          ) : (
            <p className={shared.note}>
              {`${selectedId} no está en el backlog. Elige un ítem de la lista.`}
            </p>
          )}

          {user !== null && (feedbackSelected || item !== null || closedSelected) ? (
            comments.status === 'loading' ? (
              <p className={shared.note}>Cargando comentarios…</p>
            ) : comments.status === 'ready' ? (
              <BacklogThread
                key={selectedId}
                itemId={selectedId}
                comments={thread}
                user={{ uid: user.uid, email: user.email }}
                onChanged={load}
                canAdd={feedbackSelected || item !== null}
                feedback={feedbackSelected}
              />
            ) : null
          ) : null}
        </article>
      </div>
    </div>
  );
}
