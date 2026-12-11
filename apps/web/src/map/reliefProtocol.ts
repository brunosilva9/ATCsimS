/**
 * El protocolo `relieve://` (N-20): sirve las teselas de elevación desde relieve.bin, que se baja
 * entero con la primera tesela que pida el mapa y queda en memoria. Ver basemap.ts.
 */

import { addProtocol } from 'maplibre-gl';

import { readTilePack, reliefTile } from './basemap.js';
import type { TilePack } from './basemap.js';

let reliefPack: Promise<TilePack> | null = null;

function loadReliefPack(baseUri: string): Promise<TilePack> {
  reliefPack ??= fetch(new URL('map/relieve.bin', baseUri).href)
    .then((response) => {
      if (!response.ok) throw new Error(`relieve.bin respondió ${response.status}`);
      return response.arrayBuffer();
    })
    .then(readTilePack)
    .catch((error: unknown) => {
      // Sin cachear el fallo: al volver a activar la capa se intenta de nuevo.
      reliefPack = null;
      throw error;
    });
  return reliefPack;
}

let registered = false;

/** Registra `relieve://` una vez. El archivo se baja con la primera tesela que se pida. */
export function registerReliefProtocol(baseUri: string): void {
  if (registered) return;
  registered = true;
  addProtocol('relieve', async (params) => {
    const pack = await loadReliefPack(baseUri);
    // Una copia con su propio ArrayBuffer: MapLibre lo transfiere al worker.
    return { data: reliefTile(pack, params.url).slice().buffer };
  });
}
