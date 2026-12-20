/**
 * Mapa del espacio aéreo, etapa 1 de N-05 (PLAN_MAPA.md §7): aeródromos, aerovías y fixes con
 * posición, la ficha de cada uno con lo que le falta y la lista de lo que no se puede ubicar. El
 * fondo (N-20) es propio y estático: ver basemap.ts.
 *
 * Se carga bajo demanda desde App.tsx: MapLibre pesa más que todo el resto de la aplicación.
 */

import 'maplibre-gl/dist/maplibre-gl.css';

import { airwayDesignator } from '@brunosilva9/atcsims-core';
import { AttributionControl, Map as MapLibreMap, ScaleControl, setWorkerUrl } from 'maplibre-gl';
import type { LngLatBoundsLike } from 'maplibre-gl';
// El worker se resuelve en tiempo de ejecución a partir de la URL del módulo, que Vite cambia al
// empaquetar: sin declararlo, el mapa no carga ni en desarrollo ni publicado.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useNavdataStore } from '../state/navdata.js';
import { REGION_BOUNDS, baseUrls, inRegion } from './basemap.js';
import type { MapScope } from './basemap.js';
import { useRoleStore } from '../state/role.js';
import shared from '../routes/shared.module.css';
import {
  aerodromeCollection,
  airspaceCollection,
  airwayCollection,
  boundsOf,
  fixCollection,
  incompleteAirways,
  minimumAltitudeCollection,
  undrawableAreas,
  unplacedAerodromes,
  unplacedFixes,
} from './features.js';
import { ICON_PIXEL_RATIO, drawFixIcon } from './icons.js';
import { MapDetail } from './MapDetail.js';
import { MapSidebar } from './MapSidebar.js';
import { registerReliefProtocol } from './reliefProtocol.js';
import { INTERACTIVE_LAYERS, mapStyle, readPalette } from './style.js';
import type { LayerVisibility, MapPalette, Selection } from './style.js';
import styles from './AirspaceMap.module.css';

setWorkerUrl(workerUrl);

/** Chile continental, de Arica al cabo de Hornos. */
const CHILE_BOUNDS: LngLatBoundsLike = [
  [-76.5, -56.5],
  [-66, -17.2],
];

// Lo de referencia arranca apagado salvo las ciudades: el relieve baja su archivo al activarse.
const INITIAL_LAYERS: LayerVisibility = {
  aerodromes: true,
  airwaysUpper: true,
  airwaysLower: true,
  airwayNetwork: 'all',
  // Los sectores de altitud mínima cubren todo el TMA: se encienden cuando se buscan.
  airspaces: true,
  minimumAltitudes: false,
  fixes: true,
  labels: true,
  cities: true,
  peaks: false,
  relief: false,
  elevation: false,
};

/** Fuentes del fondo: si una falla, el mapa avisa y sigue con los datos de la base. */
const BASE_SOURCES = new Set(['chile-land', 'chile-lakes', 'chile-borders', 'cities', 'peaks', 'world-land', 'world-borders']);

export function AirspaceMap() {
  const fixes = useNavdataStore((s) => s.fixes);
  const airways = useNavdataStore((s) => s.airways);
  const aerodromes = useNavdataStore((s) => s.aerodromes);
  const coordinates = useNavdataStore((s) => s.coordinates);
  const tmaFixList = useNavdataStore((s) => s.tmaFixes);
  const tma = useNavdataStore((s) => s.tma);
  const airspaces = useNavdataStore((s) => s.airspaces);
  const minimumAltitudes = useNavdataStore((s) => s.minimumAltitudes);
  const isAdmin = useRoleStore((s) => s.role === 'admin');

  const [palette, setPalette] = useState<MapPalette>(() => readPalette());
  const [visibility, setVisibility] = useState<LayerVisibility>(INITIAL_LAYERS);
  const [scope, setScope] = useState<MapScope>('chile');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  const [baseError, setBaseError] = useState(false);
  const [reliefError, setReliefError] = useState(false);
  const urls = useMemo(() => baseUrls(document.baseURI), []);

  const tmaAerodrome = tma?.aerodrome ?? null;
  const tmaFixes = useMemo(() => new Set(tmaFixList), [tmaFixList]);
  const data = useMemo(() => {
    // En el ámbito Chile no se dibuja lo que queda fuera de la región (aeródromos de otros
    // continentes): la vista tampoco puede llegar ahí.
    const inScope = (lon: number | null | undefined, lat: number | null | undefined) =>
      scope === 'mundo' || typeof lon !== 'number' || typeof lat !== 'number' || inRegion(lon, lat);
    return {
      aerodromes: aerodromeCollection(
        aerodromes.filter((a) => inScope(a.lon, a.lat)),
        tmaAerodrome
      ),
      fixes: fixCollection(
        fixes.filter((f) => inScope(f.lon, f.lat)),
        tmaFixes
      ),
      airways: airwayCollection(airways, coordinates),
      airspaces: airspaceCollection(airspaces),
      minimumAltitudes: minimumAltitudeCollection(minimumAltitudes),
    };
  }, [aerodromes, tmaAerodrome, fixes, tmaFixes, airways, coordinates, airspaces, minimumAltitudes, scope]);
  const style = useMemo(
    () => mapStyle(palette, data, visibility, selection, { urls, scope }),
    [palette, data, visibility, selection, urls, scope]
  );
  const tmaBounds = useMemo(
    () => boundsOf(fixes.filter((f) => tmaFixes.has(f.ident) && f.type !== 'ALTITUDE_POINT')),
    [fixes, tmaFixes]
  );
  const missing = useMemo(
    () => ({
      fixes: unplacedFixes(fixes),
      aerodromes: unplacedAerodromes(aerodromes, tmaAerodrome),
      airways: incompleteAirways(airways, coordinates),
      airspaces: undrawableAreas(airspaces),
      minimumAltitudes: undrawableAreas(minimumAltitudes),
    }),
    [fixes, aerodromes, tmaAerodrome, airways, coordinates, airspaces, minimumAltitudes]
  );
  const unclassifiedAirways = useMemo(
    () => airways.filter((a) => airwayDesignator(a.ident) === null).map((a) => a.ident),
    [airways]
  );

  const container = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  // Los manejadores de MapLibre se registran una vez: leen el estilo y la paleta vigentes de aquí.
  const styleRef = useRef(style);
  const paletteRef = useRef(palette);
  styleRef.current = style;

  useEffect(() => {
    if (container.current === null) return;
    registerReliefProtocol(document.baseURI);
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: container.current,
        style: styleRef.current,
        bounds: CHILE_BOUNDS,
        maxBounds: REGION_BOUNDS,
        fitBoundsOptions: { padding: 24 },
        attributionControl: false,
        // Sin rotar ni inclinar: el norte arriba, como en una carta.
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
    } catch (err) {
      setMapError(err instanceof Error ? err.message : String(err));
      return;
    }
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new ScaleControl({ unit: 'nautical' }), 'bottom-left');

    map.on('styleimagemissing', (e) => {
      const image = drawFixIcon(e.id, paletteRef.current);
      if (image !== null && !map.hasImage(e.id)) map.addImage(e.id, image, { pixelRatio: ICON_PIXEL_RATIO });
    });
    map.on('error', (e) => {
      // Sin el fondo, los datos de la base se siguen viendo sobre el color del mar.
      const sourceId = (e as { sourceId?: string }).sourceId;
      if (sourceId !== undefined && BASE_SOURCES.has(sourceId)) setBaseError(true);
      if (sourceId === 'relief') setReliefError(true);
    });
    const hits = (point: { x: number; y: number }) =>
      map.queryRenderedFeatures([point.x, point.y], { layers: [...INTERACTIVE_LAYERS] });
    map.on('mousemove', (e) => {
      map.getCanvas().style.cursor = hits(e.point).length > 0 ? 'pointer' : '';
    });
    map.on('click', (e) => {
      const hit = hits(e.point)[0];
      const props = hit?.properties as Record<string, unknown> | undefined;
      if (hit === undefined || props === undefined) return setSelection(null);
      if (hit.layer.id === 'aerodromes') setSelection({ kind: 'aerodrome', id: String(props.icao) });
      else if (hit.layer.id === 'fixes') setSelection({ kind: 'fix', id: String(props.ident) });
      else if (hit.layer.id === 'airspaces-fill') setSelection({ kind: 'airspace', id: String(props.id) });
      else if (hit.layer.id === 'mva-fill') setSelection({ kind: 'minimumAltitude', id: String(props.id) });
      else setSelection({ kind: 'airway', id: String(props.ident) });
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    // Con otro tema se recarga el estilo entero: los iconos se vuelven a dibujar con sus colores.
    const themeChanged = paletteRef.current !== palette;
    paletteRef.current = palette;
    map.setStyle(style, { diff: !themeChanged });
  }, [style, palette]);

  // Chile: la vista no sale de la región. Mundo: sin límite, y se aleja para mostrar el globo.
  const firstScope = useRef(true);
  useEffect(() => {
    const map = mapRef.current;
    if (map === null) return;
    if (firstScope.current) {
      firstScope.current = false;
      return;
    }
    if (scope === 'mundo') {
      map.setMaxBounds(null);
      map.easeTo({ zoom: 1.6, duration: 800 });
    } else {
      map.setMaxBounds(REGION_BOUNDS);
      map.fitBounds(CHILE_BOUNDS, { padding: 48, duration: 800 });
    }
  }, [scope]);

  useEffect(() => {
    if (visibility.relief || visibility.elevation) setReliefError(false);
  }, [visibility.relief, visibility.elevation]);

  useEffect(() => {
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setPalette(readPalette());
    scheme.addEventListener('change', onChange);
    return () => scheme.removeEventListener('change', onChange);
  }, []);

  const fit = (bounds: LngLatBoundsLike) => mapRef.current?.fitBounds(bounds, { padding: 48, duration: 800 });
  const zoom = (delta: number) => mapRef.current?.easeTo({ zoom: (mapRef.current?.getZoom() ?? 0) + delta });

  return (
    <div className={shared.page}>
      <header className={shared.pageHead}>
        <div>
          <p className={shared.eyebrow}>Mapa</p>
          <h2 className={shared.pageTitle}>Espacio aéreo de Chile</h2>
          <p className={shared.lead}>
            Aeródromos, aerovías, fixes y espacios aéreos de la base, sobre su posición. Lo que no tiene coordenadas
            no se dibuja: queda en la lista de sin ubicar, con lo que le falta.
          </p>
        </div>
      </header>

      {mapError !== null ? (
        <p className={shared.notice}>
          Este navegador no pudo abrir el mapa ({mapError}). Hace falta WebGL: probar con otro
          navegador o activar la aceleración por hardware.
        </p>
      ) : null}
      {baseError ? (
        <p className={shared.notice}>
          No se pudo cargar el fondo del mapa (costas, límites o ciudades). Los datos de la base se
          muestran igual; recargar la página para intentarlo de nuevo.
        </p>
      ) : null}
      {reliefError ? (
        <p className={shared.notice}>
          No se pudo cargar la elevación. Apagar y volver a encender «Relieve» o «Elevación» para
          intentarlo de nuevo.
        </p>
      ) : null}

      <div className={styles.layout}>
        <div className={styles.mapWrap}>
          <div ref={container} className={styles.map} />
          <p className={styles.disclaimer}>No apto para navegación</p>
          <div className={styles.zoom}>
            <button type="button" aria-label="Acercar" onClick={() => zoom(1)}>
              +
            </button>
            <button type="button" aria-label="Alejar" onClick={() => zoom(-1)}>
              −
            </button>
          </div>
        </div>

        <MapSidebar
          visibility={visibility}
          onVisibility={setVisibility}
          scope={scope}
          onScope={setScope}
          onChile={() => fit(CHILE_BOUNDS)}
          onTma={
            tmaBounds === null
              ? null
              : () =>
                  fit([
                    [tmaBounds[0], tmaBounds[1]],
                    [tmaBounds[2], tmaBounds[3]],
                  ])
          }
          missing={missing}
          unclassifiedAirways={unclassifiedAirways}
          loaded={{ airspaces: airspaces.length, minimumAltitudes: minimumAltitudes.length }}
          onSelect={setSelection}
          isAdmin={isAdmin}
        >
          <MapDetail selection={selection} onSelect={setSelection} isAdmin={isAdmin} />
        </MapSidebar>
      </div>
    </div>
  );
}
