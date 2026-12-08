/**
 * Build del paquete publicado (N-11): JavaScript ESM y declaraciones en dist/.
 *
 * Solo lo usa la publicacion. En el monorepo nadie importa dist: la app y sus pruebas resuelven
 * el paquete a src con los alias de Vite y los paths de TypeScript, asi que no hace falta
 * compilar antes de cada cambio.
 */

import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  target: 'es2022',
  // Motor puro: no usa APIs de Node ni del navegador.
  platform: 'neutral',
});
