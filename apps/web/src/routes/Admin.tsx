/**
 * Panel de administracion: editar la base de navegacion completa, directo en Firestore.
 *
 * Solo entra quien tiene rol `admin` (ver App.tsx y state/role.ts) — esta pantalla en si no
 * vuelve a comprobarlo porque App.tsx ya no la monta si el rol no da.
 *
 * Firestore pasa a ser la base VIVA a partir de este panel: data/*.json y el Excel siguen siendo
 * el import original, pero volver a correr `npm run data:firestore` PISA cualquier edicion hecha
 * aca. Ver data/README.md.
 *
 * La pestaña va en la direccion (`#/admin?coleccion=aerodromes`): sobrevive a un F5 y otra
 * pantalla puede abrir un registro con `&registro=SCEL`, como hace el mapa con un fix sin ubicar.
 */

import { useSearchParams } from 'react-router-dom';

import { AdminCollectionList } from './AdminCollectionList.js';
import { AdminDefinition } from './AdminDefinition.js';
import { ADMIN_SCHEMAS } from './AdminSchema.js';
import shared from './shared.module.css';
import styles from './Admin.module.css';

export function Admin() {
  const [params, setParams] = useSearchParams();
  const schema = ADMIN_SCHEMAS.find((s) => s.collection === params.get('coleccion')) ?? ADMIN_SCHEMAS[0]!;
  const tab = schema.collection;
  // replace: cambiar de pestaña no deja una entrada por pestaña en el historial del navegador.
  const setTab = (collection: string) => setParams({ coleccion: collection }, { replace: true });

  return (
    <div className={shared.page}>
      <header className={shared.pageHead}>
        <div>
          <p className={shared.eyebrow}>Administración</p>
          <h2 className={shared.pageTitle}>Editar la base de navegación</h2>
          <p className={shared.lead}>
            Esto escribe directo en Firestore, la base que usa toda la app. Un cambio acá lo ve
            cualquiera que entre después de vos. Antes de guardar en fixes, procedimientos,
            aerovías, esperas, performance o espaciamiento, se comprueba que no rompa el motor de
            cálculo. Cada pestaña explica qué contiene su colección y qué cambia al editarla.
          </p>
        </div>
      </header>

      <div className={styles.tabs} role="tablist">
        {ADMIN_SCHEMAS.map((s) => (
          <button
            key={s.collection}
            type="button"
            role="tab"
            aria-selected={tab === s.collection}
            className={tab === s.collection ? styles.tabOn : styles.tab}
            onClick={() => setTab(s.collection)}
          >
            {s.label}
          </button>
        ))}
      </div>

      <AdminDefinition schema={schema} onOpen={setTab} />

      {/* key fuerza a reiniciar la busqueda y cerrar cualquier edicion abierta al cambiar de tab */}
      <AdminCollectionList
        key={schema.collection}
        schema={schema}
        openId={params.get('registro')}
        onRecordClosed={() => setTab(tab)}
      />
    </div>
  );
}
