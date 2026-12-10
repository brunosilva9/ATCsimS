import { beforeEach, describe, expect, it, vi } from 'vitest';

// La base se lee de Firestore: se reemplaza por una coleccion de fixes que la prueba controla.
const fixes = vi.hoisted(() => ({ docs: [] as { ident: string }[], fail: false }));

vi.mock('../src/lib/firebase.js', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => name,
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: async () => ({ exists: () => false, data: () => undefined }),
  getDocs: async (name: string) => {
    if (fixes.fail) throw new Error('sin conexión');
    const docs = name === 'fixes' ? fixes.docs : [];
    return { docs: docs.map((d) => ({ data: () => ({ ...d }) })) };
  },
}));

const { useNavdataStore } = await import('../src/state/navdata.js');

describe('recarga de la base después de guardar en /admin', () => {
  beforeEach(() => {
    fixes.docs = [{ ident: 'DONTI' }];
    fixes.fail = false;
    useNavdataStore.setState({ status: 'idle', error: null });
  });

  it('la primera carga pasa por «cargando»', async () => {
    const seen: string[] = [];
    const stop = useNavdataStore.subscribe((s) => seen.push(s.status));
    await useNavdataStore.getState().loadAll();
    stop();
    expect(seen).toEqual(['loading', 'ready']);
  });

  it('una recarga cambia los datos sin pasar por «cargando», que desmontaba /admin', async () => {
    await useNavdataStore.getState().loadAll();
    fixes.docs = [{ ident: 'DONTI' }, { ident: 'ARSEV' }];
    const seen: string[] = [];
    const stop = useNavdataStore.subscribe((s) => seen.push(s.status));
    await useNavdataStore.getState().loadAll();
    stop();
    expect(seen).not.toContain('loading');
    expect(useNavdataStore.getState().fixes.map((f) => f.ident)).toEqual(['DONTI', 'ARSEV']);
  });

  it('una recarga fallida conserva la base y avisa a quien la pidió', async () => {
    await useNavdataStore.getState().loadAll();
    fixes.fail = true;
    await expect(useNavdataStore.getState().loadAll()).rejects.toThrow('No se pudo recargar la base: sin conexión');
    expect(useNavdataStore.getState().status).toBe('ready');
    expect(useNavdataStore.getState().fixes.map((f) => f.ident)).toEqual(['DONTI']);
  });
});
