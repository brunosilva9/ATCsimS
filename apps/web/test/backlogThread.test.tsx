/**
 * «Sugerencias y errores» en /backlog (N-22): cada entrada muestra su tipo y el formulario pide
 * elegirlo. En un item, el hilo sigue igual que antes.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { FEEDBACK_ITEM, type BacklogComment } from '../src/lib/backlog.js';

// El hilo escribe en Firestore: se evita inicializar el SDK sin configuración.
vi.mock('../src/lib/firebase.js', () => ({ db: {} }));

const { BacklogThread } = await import('../src/routes/BacklogThread.js');

const entry = (id: string, kind: BacklogComment['kind'], itemId = FEEDBACK_ITEM): BacklogComment => ({
  id,
  itemId,
  kind,
  text: `texto ${id}`,
  authorUid: 'u1',
  authorEmail: 'atc@example.com',
  createdAt: 1_765_000_000_000,
  updatedAt: 1_765_000_000_000,
});

const render = (comments: BacklogComment[], feedback: boolean) =>
  renderToStaticMarkup(
    createElement(BacklogThread, {
      itemId: feedback ? FEEDBACK_ITEM : 'N-07',
      comments,
      user: { uid: 'u1', email: 'atc@example.com' },
      onChanged: async () => {},
      canAdd: true,
      feedback,
    })
  );

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('hilo de «Sugerencias y errores»', () => {
  it('muestra el tipo de cada entrada', () => {
    const text = textOf(render([entry('a', 'error'), entry('b', 'recomendacion')], true));
    expect(text).toContain('Error');
    expect(text).toContain('Recomendación');
    expect(text).toContain('texto a');
  });

  it('el formulario ofrece los tres tipos, sin ninguno marcado, y no envía sin texto', () => {
    const html = render([], true);
    for (const kind of ['recomendacion', 'sugerencia', 'error']) {
      expect(html).toContain(`value="${kind}"`);
    }
    expect(html).not.toContain('checked');
    expect(html).toMatch(/<button type="submit"[^>]*disabled/);
    expect(textOf(html)).toContain('Todavía no hay entradas');
  });

  it('en un item no hay selector de tipo', () => {
    const html = render([entry('c', null, 'N-07')], false);
    expect(html).not.toContain('type="radio"');
    expect(textOf(html)).toContain('Nuevo comentario');
  });
});
