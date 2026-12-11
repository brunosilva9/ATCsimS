#!/usr/bin/env node
/**
 * build-map-pack.mjs — arma los datos de fondo del mapa (N-20) en apps/web/public/map/:
 *
 *   chile-tierra, chile-lagos, chile-limites   Chile y sus vecinos a 1:10M (Natural Earth)
 *   ciudades, cumbres                          las de Chile y las capitales vecinas; cumbres en pies
 *   mundo-tierra, mundo-limites                el resto del mundo a 1:50M, para el ámbito Mundo
 *   relieve.bin                                elevación de la región en teselas PNG de un canal,
 *                                              zoom 3 a 6, en un solo archivo
 *
 * Los GeoJSON van por separado porque el mapa los referencia por URL: MapLibre los baja una vez y
 * los procesa en su worker, y el estilo que se recalcula en cada clic no arrastra sus coordenadas.
 *
 *   node tools/build-map-pack.mjs                 # descarga las fuentes y escribe los tres archivos
 *   node tools/build-map-pack.mjs --dir carpeta   # con los GeoJSON de Natural Earth ya descargados
 *
 * Los archivos se versionan: la aplicación los sirve tal cual y no descarga nada al mover el mapa.
 * Solo hay que volver a ejecutarlo para cambiar la región, el detalle o las fuentes.
 *
 * Fuentes: Natural Earth (dominio público) y Mapzen Terrain Tiles en AWS (SRTM y GMTED2010 del
 * USGS; ETOPO1 de NOAA), que piden atribución: la lleva el mapa.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  REGION,
  cityFeatures,
  clipLines,
  clipPolygons,
  complementOf,
  decodePng,
  encodeGrayPng,
  packTiles,
  peakFeatures,
  terrariumToSteps,
  tilesCovering,
} from './map-pack.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'apps', 'web', 'public', 'map');
const args = process.argv.slice(2);
const dirIndex = args.indexOf('--dir');
const dir = dirIndex === -1 ? undefined : args[dirIndex + 1];

const NATURAL_EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson';
const TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
// La elevación de Chile continental y de la cordillera a los dos lados; las islas del Pacífico
// son demasiado chicas para verse en el relieve a esta resolución.
const DEM_AREA = [-76.5, -56.5, -66, -17.2];
const DEM_ZOOMS = [3, 4, 5, 6];

async function naturalEarth(name) {
  if (dir !== undefined) return JSON.parse(fs.readFileSync(path.join(dir, `${name}.geojson`), 'utf8'));
  const url = `${NATURAL_EARTH}/${name}.geojson`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Natural Earth respondió ${response.status} a ${url}`);
  return response.json();
}

const size = (file) => `${Math.round(fs.statSync(file).size / 1024)} KB`;
const write = (name, data) => {
  const file = path.join(out, name);
  fs.writeFileSync(file, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data));
  console.log(`${name}: ${size(file)}`);
};

fs.mkdirSync(out, { recursive: true });

// Detalle 1:10M dentro de la región: la costa de fiordos con ~400 m de tolerancia.
const DETAIL = { tolerance: 0.004, decimals: 3 };
// El resto del mundo a 1:50M, con ~5 km: solo para ubicarse en el globo.
const WORLD = { tolerance: 0.05, decimals: 2 };

const [land10, lakes10, borders10, places, elevation, land50, borders50] = await Promise.all(
  [
    'ne_10m_land',
    'ne_10m_lakes',
    'ne_10m_admin_0_boundary_lines_land',
    'ne_10m_populated_places_simple',
    'ne_10m_geography_regions_elevation_points',
    'ne_50m_land',
    'ne_50m_admin_0_boundary_lines_land',
  ].map(naturalEarth)
);

const feature = (geometry) => ({ type: 'Feature', geometry, properties: {} });
const collection = (features) => ({ type: 'FeatureCollection', features });
write('chile-tierra.geojson', feature(clipPolygons(land10.features, [REGION], DETAIL)));
write('chile-lagos.geojson', feature(clipPolygons(lakes10.features, [REGION], DETAIL)));
write('chile-limites.geojson', feature(clipLines(borders10.features, [REGION], DETAIL)));
write('ciudades.geojson', collection(cityFeatures(places.features, REGION, 'CHL')));
write('cumbres.geojson', collection(peakFeatures(elevation.features, REGION)));
// El resto del mundo sin la región, que ya dibujan los de Chile con más detalle.
write('mundo-tierra.geojson', feature(clipPolygons(land50.features, complementOf(REGION), WORLD)));
write('mundo-limites.geojson', feature(clipLines(borders50.features, complementOf(REGION), WORLD)));

const tiles = [];
for (const z of DEM_ZOOMS) {
  for (const { x, y } of tilesCovering(DEM_AREA, z)) {
    const url = `${TERRAIN}/${z}/${x}/${y}.png`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Terrain Tiles respondió ${response.status} a ${url}`);
    const { width, height, rgb } = decodePng(Buffer.from(await response.arrayBuffer()));
    const steps = terrariumToSteps(rgb, width * height);
    // Una tesela toda de mar no se guarda: el mapa la sirve plana.
    if (steps.every((v) => v === 0)) continue;
    tiles.push({ z, x, y, png: encodeGrayPng(steps, width, height) });
  }
}
write('relieve.bin', packTiles(tiles));
console.log(`${tiles.length} teselas de elevación, zoom ${DEM_ZOOMS[0]} a ${DEM_ZOOMS.at(-1)}.`);
