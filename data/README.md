# `data/` — base de navegación en JSON

Generada desde [`basedatos/`](../basedatos/INVENTARIO.md). **No editar a mano:** se regenera con

```bash
node tools/build-db.js     # importa las planillas -> data/*.json
node tools/validate.js     # comprueba integridad; sale con codigo 1 si hay errores
```

Si un dato está mal, se corrige **en el Excel** y se vuelve a importar. Así la planilla sigue
siendo la fuente de verdad y el instructor no tiene que aprender JSON.

## Consultarla con SQL

Cruzar dos o tres de estos archivos a mano significa escribir un script de Node cada vez —así se
armó `entryAirways` en `procedures.json`. Para no repetir eso, hay un exportador a SQLite:

```bash
npm run data:sqlite       # genera data/atcsims.sqlite (Node 22+; ver tools/build-sqlite.js)
```

Es solo para explorar: la app y el importador siguen leyendo y escribiendo nada más que
`data/*.json`, y el `.sqlite` no se versiona (es 100% derivado, se regenera al toque). Los
arrays anidados —los tramos de un procedimiento, los fixes de una aerovía— salen en tablas
propias con una columna que apunta a la fila padre, para poder hacer `JOIN` de verdad:

```sql
-- Que STAR entra por una aerovia dada
SELECT DISTINCT p.ident FROM procedures p
JOIN procedure_entry_airways a ON a.procedure_ident = p.ident
WHERE a.airway = 'UQ808';
```

(Se descartó llevar esto a una base en la nube tipo Firebase Data Connect: además de un costo
mensual fijo por la instancia de Cloud SQL —no es gratis pasados los primeros 3 meses—, la app
dejaría de funcionar sin conexión, que es justo lo que permite imprimir un ejercicio y trabajarlo
en papel. SQLite da el mismo SQL real sin ninguna de las dos cosas.)

## Firestore es la base viva de la app

Distinto del punto anterior: **Firestore nativo** (no Data Connect) tiene un nivel gratuito real
sin tarjeta de crédito (1 GiB, 50k lecturas/20k escrituras/20k borrados por día) y su SDK cliente
cachea localmente (IndexedDB), así que puede seguir sirviendo datos sin conexión después de la
primera sincronización.

**Desde que existe `/admin`, Firestore dejó de ser solo un espejo de consulta: es la base que la
app corriendo realmente lee** (`apps/web/src/state/navdata.ts` trae las 19 colecciones una vez al
iniciar sesión). `data/*.json` y el Excel siguen siendo el import original — y lo que siguen
usando los tests y las herramientas, que no dependen de un proyecto de Firebase real — pero ya
**no se mantienen sincronizados automáticamente** con lo que ve el alumno.

**Importante:** si el instructor edita algo desde `/admin` y después alguien vuelve a correr

```bash
npm run data:firestore
```

ese comando **borra y reescribe cada colección entera**, así que **pisa cualquier edición hecha
desde el panel**. Ya no es un comando de rutina — se corre solo a propósito, para resetear
Firestore al estado que dice el Excel (por ejemplo, tras corregir algo ahí y reimportar con
`tools/build-db.js`).

```bash
npm run data:firestore                    # sube las 19 colecciones (ver tools/upload-firestore.js)
npm run data:firestore -- aerodromes      # sube SOLO esa, deja las demas (ya editadas) intactas
npm run data:firestore -- aerodromes fixes  # varias a la vez, separadas por espacio
```

La segunda forma es la que conviene una vez que ya se editó algo desde `/admin` en otras
colecciones: solo pisa la que se nombra, no las 17.

Requiere una service account key propia (`tools/serviceAccountKey.json`, gitignored — se baja de
Consola Firebase › Configuración del proyecto › Cuentas de servicio) y `firebase-admin` instalado.
Cada corrida borra y vuelve a escribir cada colección entera: si algo desapareció de un JSON,
desaparece también de Firestore.

Hay una colección por archivo, con los anidados embebidos en el documento (igual forma que en el
JSON, sin subcolecciones) y el id del documento tomado de la clave natural de cada registro.
**Única excepción:** Firestore no acepta un array que contenga otro array directo, así que
`airways.segments` (las 3 aerovías partidas en dos filas de la planilla: `UQ802`/`UQ803`/`UT200`)
sube cada tramo envuelto como `{ values: [...] }` en vez de `string[][]` — ver
`sanitizeForFirestore` en `tools/upload-firestore.js`. `/admin` guarda igual (`wrapNestedArrays`
en `apps/web/src/routes/AdminSchema.ts`) y la app lo deshace al leer.

| Colección | Doc ID | Colección | Doc ID |
|---|---|---|---|
| `fixes` | `ident` | `operators` | `icaoPrefix` |
| `procedures` | `ident` | `sampleFlights` | `callsign` |
| `airways` | `ident` | `ssrBlocks` (de `ssr.json`) | `base` |
| `runways` | `ident` | `units` | `id` |
| `approaches` | `code` | `radars` | slug de `equipment` |
| `holdings` | `fix` | `separation` | `runway`+`withDepartures`+`sivigats`+`lvp` |
| `performance` | `level` | `tma` | doc único `scel` (es un objeto, no un array) |
| `aircraftTypes` | `icao` | `aerodromes` | `icao` |
| `flightRoutes` | `callsign` | `categoryPerformance` | `category`-`level` (ej. `turbohelice-FL120`) |

**`aerodromes` no sale de ninguna planilla** (única excepción junto con los datos que agregue el
instructor desde `/admin`, ver `README.md` § "La regla que gobierna el proyecto"): es la lista de
códigos OACI que ya aparecen como `adep`/`ades` en `sample-flights.json`, para que el editor de
ejercicios pueda elegir origen/destino de una lista en vez de escribirlos a mano
(`data/aerodromes.json`). El nombre de cada aeródromo queda en `null` hasta que alguien lo
confirme — no se completó a mano para no inventar un dato sin revisar.

**Importación de OurAirports (N-05, N-13).** `tools/import-ourairports.mjs` completa la base con
[OurAirports](https://ourairports.com/data/) (dominio público, sin garantía de exactitud). Tiene
tres conjuntos:

- `aerodromes`: completa los aeródromos y agrega los de Chile con código OACI, sin helipuertos
  ni cerrados (para el mapa).
- `runways`: los umbrales de los sentidos de pista que ya están en la base. El de un sentido con
  umbral desplazado (35R) no se toma: OurAirports da el extremo de la pista, y el umbral se carga
  con el AIP (AD 2.12).
- `navaids`: posición, elevación y declinación de la estación de los fixes VOR y NDB que ya están
  en la base, buscados por designador entre las radioayudas de Chile. No crea fixes.

```bash
node tools/import-ourairports.mjs                   # simula los tres: qué completaría, qué crearía y qué difiere
node tools/import-ourairports.mjs runways navaids   # solo los conjuntos nombrados
node tools/import-ourairports.mjs navaids --write   # escribe en producción: solo con confirmación
```

No pisa ningún valor existente ni completa el nombre de un registro que ya está (sigue en `null`
hasta que alguien lo confirme); una posición, una elevación o una declinación que difiere de la de
OurAirports se informa para revisarla en `/admin`. Lo que trae marca `positionSource:
'ourairports'` (y `stationDeclinationSource: 'ourairports'` la declinación de un VOR), y al
corregir el dato con el AIP se cambia también la fuente. Antes de escribir respalda los
documentos que toca en `tools/backups/`, que no se versiona.

**Importación del AIP Chile, ENR 3 (N-05).** `tools/import-aip-enr3.mjs` carga las aerovías
chilenas y sus fixes desde los 19 PDF de rutas ATS del AIP (Vol. I, ENR 3.1 convencionales y 3.2
RNAV), públicos en el sitio de la DGAC. Necesita `pdftotext` (Poppler o Xpdf; Git para Windows lo
trae).

```bash
node tools/import-aip-enr3.mjs                # descarga los PDF y simula
node tools/import-aip-enr3.mjs --dir carpeta  # con los PDF ya descargados, con su nombre del AIP
node tools/import-aip-enr3.mjs --write        # escribe en producción: solo con confirmación
node tools/import-aip-enr3.mjs --replace-airways --write  # además reemplaza las aerovías que difieren
```

En las rutas convencionales el nombre del punto y su coordenada no caen en la misma línea del
texto, así que se emparejan por orden y cada ruta se valida contra la distancia publicada de cada
tramo: si una sola no cuadra, la ruta entera queda fuera e informada. Completa la posición de los
fixes que no la tienen, crea los fixes nuevos (alcance `ENR`, y lista los que quedan a menos de
60 NM de SCEL para decidir si son del TMA) y las aerovías que faltan, todo con `positionSource:
'aip'`. La inferior y la superior de un mismo número con el mismo recorrido van en un documento
con niveles «ambos», como `U/Q802`; una ruta interrumpida por territorio de otro Estado se guarda
por `segments`, solo con los puntos que forman algún tramo. No pisa ningún valor: una posición a
más de 0,5 NM de la del AIP se informa para revisarla en `/admin`, y una aerovía de la base con
otra secuencia u otros niveles también, salvo con `--replace-airways`, que reemplaza el documento
entero por el del AIP (y crea aparte la inferior que la base guardaba en un documento «ambos»). Las
aerovías no entran en ningún cálculo: las STAR las nombran por designador en `entryAirways`. El
AIP cambia por ciclos AIRAC, así que se vuelve a ejecutar con cada enmienda de ENR 3. Respalda en
`tools/backups/` los documentos que completa o reemplaza y la lista de los que crea.

**Fondo del mapa (N-20).** `tools/build-map-pack.mjs` arma los archivos estáticos que dibujan el
fondo de `/map`, en `apps/web/public/map/`. Se versionan y la aplicación los sirve tal cual: no
están en Firestore porque no se editan y el mapa los baja una sola vez, sin pedir nada al moverse.

| Archivo | Contenido | Fuente |
|---|---|---|
| `chile-tierra`, `chile-lagos`, `chile-limites` (`.geojson`) | Tierra, lagos y límites de Chile y sus vecinos, 1:10M, simplificados a ~400 m | Natural Earth (dominio público) |
| `ciudades.geojson` | Ciudades de Chile y capitales de los vecinos, con rango (1 capital nacional, 2 regional, 3 otra) | Natural Earth |
| `cumbres.geojson` | Cumbres principales con su elevación en pies | Natural Earth |
| `mundo-tierra`, `mundo-limites` (`.geojson`) | El resto del mundo a 1:50M, para el ámbito Mundo | Natural Earth |
| `relieve.bin` | Elevación de la región en teselas PNG de un canal (nivel × 30 m), zoom 3 a 6, en un solo archivo | Terrain Tiles en AWS (SRTM y GMTED2010 del USGS, ETOPO1 de NOAA) |

```bash
node tools/build-map-pack.mjs                 # descarga las fuentes y reescribe los archivos
node tools/build-map-pack.mjs --dir carpeta   # con los GeoJSON de Natural Earth ya descargados
```

Solo hace falta volver a ejecutarlo para cambiar la región (`REGION` en `tools/map-pack.mjs`, que
debe coincidir con `MAP_REGION` de `apps/web/src/map/basemap.ts`), el detalle o las fuentes.

**`flightRoutes` es la identidad FIJA de un indicativo comercial** (`{ callsign, operator, adep,
ades, category: 'comercial'|'privado' }`), separada a propósito de `sampleFlights` (que sigue
siendo solo el tipo de aeronave/TAS/matrícula de ejemplo — eso sí varía vuelo a vuelo aunque el
número sea el mismo). Sembrada desde `sample-flights.json` (`data/flight-routes.json`, derivado,
no es un archivo nuevo de la planilla). Cuando el editor de ejercicios agrega un vuelo cuyo
indicativo tiene una fila `category: 'comercial'` acá, esa fila manda sobre lo que traiga
`sampleFlights`: indicativo, operador, origen y destino quedan de solo lectura en ese ejercicio —
en la realidad ese número de vuelo siempre es la misma ruta. Sin fila (o `category: 'privado'`,
aviación general/militar), esos campos siguen editables. `sampleFlights` y `flightRoutes` **no se
mantienen sincronizadas automáticamente entre sí**: si alguien edita el origen/destino de un vuelo
directo en `sampleFlights` desde `/admin` sin tocar también su fila en `flightRoutes`, quedan
desalineadas — el editor de ejercicios sigue confiando en `flightRoutes` como la autoridad.

**`categoryPerformance` es la performance de turbohélice y pistón** (N-07), un documento por nivel:
`{ category: 'turbohelice'|'piston', level, altFt, gsKt, climbFtPerMin }`. La tabla de jet sigue
siendo `performance`, y los techos de descenso por fix («Fixes donde se exige») siguen ahí: son del
procedimiento, no de la aeronave. Un vuelo usa la tabla de su categoría según el campo `category`
de su tipo en `aircraftTypes` (`jet`, `turbohelice` o `piston`; ausente = sin clasificar, se
calcula como jet). Con tabla propia, la GS sale de esa tabla y no de la GS de planilla del
procedimiento, que describe un jet; `climbFtPerMin` es el régimen de ascenso de las SID. Los
niveles se crearon sin valores (`data/category-performance.json`, no sale de ninguna planilla) y
los completa el ATC: **una categoría con algún valor vacío no se usa**, y sus vuelos siguen con la
tabla de jet declarando el supuesto.

`operators` tiene en Firestore el campo opcional `telephony`, el callsign radiotelefónico: el
designador del Doc 8585 de OACI («LAN», «SKY») con que se llama al vuelo por radio (N-15). En
`/admin` aparece como «Callsign (designador radiotelefónico)». No sale de ninguna planilla: se
carga desde `/admin`, y un operador sin callsign no lo tiene en el documento. Las strips de ATCsimS
lo imprimen junto al código SSR (`telephonyDesignator` en `core`) y la voz del simulador radar lo
dice; sin él, la strip muestra solo el indicativo escrito y el radar deletrea el código OACI.

**Datos de vigilancia (N-13).** El simulador radar lee de Firestore estos campos opcionales, que no
salen de ninguna planilla y se cargan desde `/admin` (un dato sin cargar no está en el documento):

| Colección | Campos | Para qué |
|---|---|---|
| `radars` | `lat`, `lon`, `elevationFt` | Posición y elevación de la antena. Sin ellas el radar no crea el sensor ni genera blancos |
| `aerodromes` | `lat`, `lon`, `elevationFt`, `magneticVariationDeg` | Posición del aeródromo y variación magnética (grados, positiva al este). El radar usa la de SCEL para mostrar rumbos magnéticos |
| `aerodromes` | `iata`, `country`, `type`, `positionSource` | Para el mapa (N-05): código IATA, país ISO 3166 (`CL`), tamaño (`large`, `medium`, `small`, `heliport`, `seaplane`) y de dónde salen la posición y la elevación (`ourairports`, `aip`, `dependencia`) |
| `runways` | `thresholdLat`, `thresholdLon`, `thresholdElevationFt`, `positionSource` | Umbral de ese sentido de pista: los dos umbrales de una pista física están en sus dos documentos (17L y 35R). La fuente, como en `aerodromes` |
| `fixes` | `dmeNavaid`, `dmeRadialDeg`, `dmeDistanceNm` | Un punto DME (D25AMB) se publica por radioayuda, radial magnético y distancia. Van los tres o ninguno |
| `fixes` | `stationDeclinationDeg` | En una radioayuda VOR, la declinación de su estación (positiva al este) |
| `fixes` | `positionSource`, `stationDeclinationSource` | De dónde salen la posición y la elevación, y la declinación de un VOR (`ourairports`, `aip`, `dependencia`). Van por separado: un VOR puede tener la posición de la planilla y la declinación de OurAirports |

En un punto DME sin coordenadas, `/admin` calcula `lat` y `lon` al guardar: pasa el radial a
verdadero con la declinación de la estación y recorre la distancia sobre la misma esfera con que
el motor mide los directos (`dmeFixPosition` en `packages/core/src/dme.ts`). Si a la radioayuda le
falta la coordenada o la declinación, no guarda: no se usa la variación de hoy en su lugar. Una
coordenada ya cargada no se recalcula; si se aleja más de 0,5 NM de la calculada, la revisión de
integridad lo avisa.

En `radars`, la velocidad de giro se llamaba `rpn` (error de transcripción) y ahora es `rpm`. La
app renombra el campo al leer, así que cada documento queda migrado la primera vez que se guarda
desde `/admin`; el simulador radar lee los dos nombres.

**Forma de las esperas (N-27).** `holdings` tiene en Firestore estos campos opcionales, que no salen
de ninguna planilla: el ATC los carga desde `/admin` (Esperas) con la carta de la STAR o de la
aproximación. Una espera sin ellos sigue siendo válida y quiere decir que la base no tiene su forma.

| Campo | Para qué |
|---|---|
| `inboundCourseDeg` | Rumbo magnético de acercamiento al fix, de 1 a 360 |
| `turn` | Sentido de los virajes: `R` a la derecha (el estándar) o `L` a la izquierda |
| `legMinutes` | Tiempo de alejamiento, como lo dice la carta |
| `legNm` | Alejamiento en NM, solo para la espera que se publica por distancia |
| `maxIasKt` | Velocidad máxima publicada (IAS) |

El acercamiento y los virajes van juntos: la revisión de integridad rechaza uno sin el otro, un
alejamiento sin forma y un alejamiento en minutos y en NM a la vez (`checkIntegrity` en `core`).
Sin alejamiento vale el estándar (1 min hasta 14000 ft, 1,5 min encima) y sin velocidad, la tabla
OACI. El motor de ATCsimS no usa la forma; la lee el simulador radar para volar la espera (su
N-21), y sin ella vuela la estándar OACI.

**Espacios aéreos y altitudes mínimas (N-23).** Dos colecciones que existen solo en Firestore: no
tienen archivo en `data/` ni bloque en `tools/upload-firestore.js`, porque no salen de ninguna
planilla y un espejo completo borraría lo cargado desde `/admin`. Se cargan desde `/admin`; la
carga inicial de la carta MRVAC espera la decisión pendiente de N-23. Los tipos están en `core`
(`Airspace`, `MinimumAltitudeSector`), y el Mapa y el simulador radar los leen.

| Colección | ID del documento | Campos |
|---|---|---|
| `airspaces` | `id`, el designador publicado (`SC-R27`) | `type` (`FIR`, `TMA`, `CTR`, `RESTRICTED`, `DANGER`, `PROHIBITED`), `name`, `polygon`, `lowerFt` (0 = GND), `upperFt` (`null` = UNL) y `source` opcional (sección y enmienda del AIP) |
| `minimumAltitudes` | `id`, el nombre del sector en la carta (`CHAPE`) | `altitudeFt`, `polygon` y `chart` (la carta con su enmienda y fecha) |

`polygon` es la lista de vértices `{ lat, lon }` en grados decimales WGS84, en orden y sin repetir
el primero al final: Firestore no admite un arreglo dentro de otro, así que no se guarda como el
anillo de GeoJSON. Los límites y las altitudes van en pies; un nivel de vuelo, en sus pies (FL245 =
24500). `/admin` no guarda un polígono con menos de tres vértices, con dos vértices seguidos en el
mismo punto o con lados que se cruzan (`polygonIssues` en `core`), y quita el último vértice si
repite el primero.

## Quién puede editar: la colección `users`

Desde que `/admin` permite escribir, ya no alcanza con "solo lectura pública" — hace falta saber
quién tiene permiso de editar. Hay una colección más, `users`, doc ID = uid de Firebase Auth,
`{ email, role: "admin" | "instructor" | "student" | "pseudopiloto" }`. `admin` edita la base
desde `/admin`; `instructor` y `admin` leen y escriben el banco de ejercicios (colección
`scenarios`); `student` (o no tener documento) deja el resto de la app (ver `README.md` § Acceso).
`pseudopiloto` es del simulador radar: opera las aeronaves en una sesión multipuesto y en ATCsimS
tiene lo mismo que `student`.

El simulador radar ([RadarSimSquare](https://github.com/brunosilva9/RadarSimSquare)) usa este
mismo proyecto y guarda sus propias colecciones, todas con prefijo `radar`: `radarScenarios`,
`radarSafetyNetProfiles`, `radarSessions` (con `world`, `events`, `pings` y `snapshots`),
`radarRuns` y `radarBacklogComments` (los comentarios de su backlog, con la misma forma que
`backlogComments`), más `radarPhraseology` si algún día la fraseología sale del código. No son parte de la
base de navegación ni se cargan con ella; sus reglas están en el mismo `firestore.rules`, y el
radar las prueba contra el emulador cargando ese archivo.

`firestore.rules` también trae la regla de `routingRules` (N-02), que todavía no existe, para no
tener que publicar reglas cuando se cree. Al crearla se sigue igual la skill `nueva-coleccion`.
`airspaces` y `minimumAltitudes` ya existen (N-23, más arriba).

`admin` también lee y escribe los comentarios del backlog (colección `backlogComments`, vista
`/backlog`): `{ itemId, kind?, text, authorUid, authorEmail, createdAt, updatedAt }`, con fechas en
epoch ms. `itemId` es el ítem comentado o `general`, la sección «Sugerencias y errores» (N-22);
solo esa lleva `kind` (`recomendacion`, `sugerencia` o `error`), y siempre. Cada autor modifica o
borra solo los suyos. No son parte de la base de navegación ni se cargan con ella; desde el
repositorio se leen con `node tools/backlog-comments.js [N-xx | general]`.

**No hay pantalla para asignar el rol todavía.** El primer admin se crea a mano: Consola Firebase
› Authentication › Users para encontrar el uid, y Firestore Database › colección `users` ›
documento nuevo con ese ID y `{ "role": "admin" }`.

Las reglas de Firestore están en [`firestore.rules`](../firestore.rules), en la raíz del repo. Se
copia el archivo entero y se pega en Consola Firebase › Firestore Database › Reglas, reemplazando
lo que haya: las reglas viven en la consola, así que cada vez que cambie el archivo hay que volver
a pegarlo. Las escrituras de `tools/upload-firestore.js` usan la service account, que las ignora.

Lo que de verdad impide que alguien sin rol `admin` escriba es eso, no el panel: `/admin` en la
app solo evita mostrarle el panel a quien no lo va a poder usar.

## Convención

Todo archivo trae un bloque `_meta` con:

| Campo | Significado |
|---|---|
| `source` | Archivo y hoja de origen |
| `method` | `extracted` = leído por el script (reproducible) · `transcribed` = copiado a mano porque el layout depende de celdas combinadas |
| `note` / `limitation` | Lo que hay que saber antes de usar el archivo |

Y dentro de los registros:

| Campo | Significado |
|---|---|
| `_source` | De dónde salió ese registro concreto |
| `_inferred: true` | El registro no estaba en la base: se creó porque otro lo citaba |
| `_review` | Dato contradictorio o incompleto en la planilla. **No usar sin verificar** |

Unidades: NM, pies, nudos, minutos, grados decimales (negativo S/W).

## Archivos

| Archivo | Registros | Método | Contenido |
|---|---|---|---|
| `fixes.json` | 107 | extraído | Puntos de notificación. 46 con coordenada, 61 sin. En Firestore, además, los datos de los puntos DME (N-13) |
| `procedures.json` | 21 | extraído | 8 STAR + 13 SID con secuencia de fixes y distancias |
| `airways.json` | 15 | extraído | Aerovías con su secuencia de fixes |
| `runways.json` | 4 | extraído | 17L/17R/35L/35R de SCEL. En Firestore, además, el umbral de cada sentido (N-13) |
| `approaches.json` | 9 | transcrito | IAC por pista y requisito SIVIGATS |
| `holdings.json` | 9 | transcrito | Esperas con nivel inferior/superior y MCL. En Firestore, además, la forma de la espera (N-27) |
| `performance.json` | 13 | transcrito | **Velocidad por nivel: el modelo de vuelo del sistema** |
| `separation.json` | 11 | transcrito | Mínimas de espaciamiento en aproximación |
| `radars.json` | 3 | transcrito | Vigilancia ATS (AIP Chile ENR 1.6-7). En Firestore, además, la posición de la antena (N-13) |
| `units.json` | 10 | transcrito | Posiciones de control y frecuencias |
| `tma.json` | — | transcrito | Altitud/nivel de transición, configuraciones |
| `aircraft-types.json` | 18 | extraído | Rango de velocidad por tipo OACI. En Firestore, además, `category` (N-07) |
| `category-performance.json` | 11 | pendiente | GS y ascenso por nivel de turbohélice (7) y pistón (4), sin valores (ver § Firestore) |
| `fleet.json` | 91 | extraído | Matrículas CC-XXX e indicativos especiales |
| `operators.json` | 25 | extraído | Prefijos de indicativo. En Firestore, además, `telephony` (N-15) |
| `sample-flights.json` | 90 | extraído | Catálogo de vuelos comerciales para armar ejercicios |
| `ssr.json` | 45 bloques | extraído | Pool de 360 códigos transpondedor, en bloques de 8 |
| `aerodromes.json` | 32 | derivado | Códigos OACI de origen/destino, para elegir en el editor (no es de planilla, ver § Firestore). En Firestore, además, posición y variación (N-13) |
| `flight-routes.json` | 89 | derivado | Indicativo→operador+ruta fija, separado del tipo de aeronave de ejemplo (ver § Firestore) |
| `index.json` | — | — | Manifiesto |

`sample-flights.json` trae un campo `ssr` por vuelo que hoy no usa nada: ni el editor de
ejercicios ni el generador automático de tráfico lo leen — el código SSR de cada vuelo se asigna
siempre al agregarlo, del pool de `ssr.json`. Queda anotado por si alguien lo busca y no lo
encuentra en uso; no es un bug, es un campo que dejó de hacer falta.

## Cómo leer un procedimiento

```jsonc
{
  "ident": "UMKAL7C",
  "type": "STAR",
  "totalDistNm": 70,
  "sourceTotalTimeMin": 14.035,
  "legs": [
    { "seq": 1, "fix": "UMKAL", "distToEndNm": 70, "legDistNm": null },
    { "seq": 2, "fix": "LOSAN", "distToEndNm": 47, "legDistNm": 23,
      "sourceTimeMin": 3.833, "sourceGsKt": 360 },
    // ...
    { "seq": 7, "fix": "TEGEB", "distToEndNm": 0,  "legDistNm": 9,
      "sourceTimeMin": 2.571, "sourceGsKt": 210 }
  ]
}
```

- **`distToEndNm`** es el dato que usa la fórmula del instructor. El primer tramo no tiene
  `legDistNm` porque es el punto de entrada.
- **`minAltFt` / `maxAltFt` / `maxSpeedKt` van en el tramo, no en el procedimiento.** La hoja
  `05_STAR` pone esas tres columnas junto a un FIX concreto (columna D), así que son la ventana
  *en ese punto*: UMKAL7C dice 24000/24000 sobre UMKAL porque ese es el nivel al que se entra a
  la llegada, no un piso de descenso para toda la STAR.
- **`sourceGsKt`** está *derivado*: `legDistNm / sourceTimeMin × 60`. Revela la
  velocidad que el instructor asume en cada tramo, o sea **el perfil de descenso del procedimiento**.
  UMKAL7C baja 360 → 330 → 300 → 280 → 230 → 210 kt, que es exactamente la escalera de
  `performance.json`.
- Solo **7 de 21** procedimientos traen este perfil: en los otros la planilla omite el tiempo de
  algún tramo y no se puede saber cuál. Ver "Defectos" abajo.
- **`entryAirways`** (solo STAR) es la aerovía que alimenta el fijo de entrada, de la hoja
  `CIRC-STAR-SID` — antes esto solo se sabía cruzando a ojo qué fijo aparecía en qué aerovía de
  `airways.json`, y esa forma de mirarlo se quedaba ciega justo en `ASIMO7D`/`UMKAL7C`, cuyas
  aerovías (`UL322`/`UM799`/`UM529` y `L405`) no tienen geometría en `airways.json`. La hoja lo
  dice directo y cubre las 8 STAR sin excepción.

En las SID el primer tramo va del aeródromo al primer fix, por eso llevan además
`distFromOriginNm`.

## Defectos encontrados en las planillas

Están marcados en el JSON, no corregidos en silencio.

1. ~~`ASIMO7D` tiene 8 fijos y solo 7 distancias.~~ **Corregido a mano, confirmado.** Faltaba
   `PUMAR`; comparando con las otras STAR que comparten cola (`UGOLA 19 → EL220 14 → PUMAR 9 →
   TEGEB 0`) ya se sospechaba `PUMAR = 9`, y se confirmó cruzando `SIMOK7B` —misma cola, secuencia
   completa y limpia. El detalle de qué celdas están corridas en el Excel (y que la corrección
   vive solo en el JSON hasta que se arreglen) está en el campo `_manualFix` de esa entrada en
   `procedures.json`. Mismo defecto de origen en `BUSES_horario_ver5.xlsx`, sin corregir ahí.

2. **14 de 21 procedimientos omiten el tiempo de algún tramo** (normalmente el primero). No afecta
   al cálculo — el motor calcula el tiempo desde la distancia y la performance — pero impide
   reconstruir el perfil de velocidad que el instructor tenía en mente.

3. **`EROLO6E`: 55 NM en la hoja `05_STAR` desde KADAK, 47 NM en `STARs-SIDs-2`.** Marcado con
   `_reviewDist`.

4. **`ALBAL7A`: 80 NM sumando tramos, 78 NM en la tabla resumen de la misma hoja.**

5. **Hay tres tablas de performance en el mismo archivo fuente y no coinciden.** Para FL130 una
   dice 250 kt y las otras dos 270 kt. `performance.json` usa la tabla vertical de la hoja
   `PERFORMANCES` y anota las discrepancias en `_alternatives` y `_review` de cada nivel.
   Es el punto P-01 del informe a ATC, y hasta que se resuelva el motor recibe la tabla como
   parámetro para poder cambiarla sin tocar código.

6. **61 fixes sin coordenada.** Son de tres clases: puntos DME (`D25AMB`, `EL220`), fijos en ruta
   fuera del TMA (`TOY`, `OPTAN`, `CHI`) y un punto definido por altitud (`4000FT`, en DONTI5B:
   el viraje ocurre al alcanzar esa altitud, no sobre una posición). No impiden calcular tiempos
   —que salen de las distancias tabuladas— pero sí cualquier representación gráfica.

## Datos que no están en ninguna planilla

No son defectos: simplemente no aparecen. El motor los suple y **declara el supuesto** en cada
cálculo, para que la interfaz pueda decirlo en vez de callarlo.

1. **La elevación del aeródromo.** Una salida tiene que arrancar de algún sitio. A falta del
   dato, arranca a 6000 ft, que es el nivel más bajo de `performance.json`.
2. **El nivel al que termina una llegada.** Sale del MCL del último fix en `holdings.json`
   (TEGEB = 5000 ft), que es dato real. `EROLO8A` termina en `ISILO`, que no tiene MCL
   publicado: ese procedimiento se calcula con el último nivel conocido y lo avisa.
3. **De qué dirección del mundo viene cada aerovía de entrada, y a qué región pertenece cada
   aeropuerto de origen.** A diferencia de los dos puntos anteriores, esto no es un dato que
   ATC Chile vaya a tener nunca: una planilla de TMA describe el espacio local, no el ruteo
   internacional. `packages/core/src/originRegions.ts` trae, con el mismo tipo de encabezado de
   advertencia que `packages/core/src/provisionalMinima.ts`, una tabla chica anotada a mano solo
   para las aerovías que ya aparecen en `entryAirways` — de qué corredor real vienen (público,
   no inventado) — y otra por prefijo ICAO para el origen del vuelo. La usa el generador de
   tráfico para no asignarle a una llegada una STAR de un corredor geográficamente imposible.
   Dos aerovías (`UL322`/`UM799`/`UM529` de ASIMO7D y `L405` de UMKAL7C) quedan sin región
   asignada a propósito hasta que se confirme con un controlador.

## Limitaciones de alcance

- **Solo configuración SUR (RWY 17L).** Las fuentes no traen procedimientos detallados para NORTE,
  aunque 15 de los 20 escenarios previstos son NORTE.
- **Solo mínimas de espaciamiento en aproximación.** Las de separación en ruta (vertical,
  longitudinal, radar) no están en las planillas.
- **Sin viento.** El modelo asume GS = valor de tabla.
- **Sin categoría de estela** ni velocidad de aproximación por tipo.
- **Los conflictos y los eventos no existen todavía**: las hojas correspondientes del esquema
  maestro están vacías.

Detalle en [`docs/MODELO_DATOS.md`](../docs/MODELO_DATOS.md) §6 y
[`docs/REQUISITOS.md`](../docs/REQUISITOS.md) §10.
