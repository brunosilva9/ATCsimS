/**
 * Build del paquete publicado (N-11): JavaScript ESM y declaraciones en dist/.
 *
 * src/index.ts importa ../../../data/*.json, que queda fuera del paquete. El bundler los incluye
 * dentro de dist/index.js, asi que el paquete publicado no depende de ningun archivo externo y
 * data/*.json sigue siendo la unica copia versionada.
 *
 * El motor (@brunosilva9/atcsims-core) no se incluye: es una dependencia y tsup la deja como
 * import externo, tambien en las declaraciones.
 */

import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  dts: true,
  clean: true,
  target: 'es2022',
  platform: 'neutral',
});
