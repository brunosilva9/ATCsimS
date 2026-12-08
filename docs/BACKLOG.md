# Backlog

Mejoras y planes de ATCsimS. Este archivo es la referencia única: lo que no está aquí no está
planificado.

## Cómo se usa

Cada ítem está en uno de dos niveles:

| Nivel | Significado |
|---|---|
| **Next** | Comprometido. Se hará, en el orden en que aparece salvo que se indique una dependencia. |
| **Maybe** | Idea evaluada pero no comprometida. Pasa a Next solo con una decisión explícita. |

- Cada ítem tiene un identificador estable (`N-xx` para Next, `M-xx` para Maybe). Si un ítem pasa
  de Maybe a Next, recibe un identificador `N-xx` nuevo y conserva el anterior entre paréntesis.
- Un ítem de Next se describe con contexto, alcance, criterios de aceptación y decisiones
  pendientes. Un ítem de Maybe basta con el problema y el valor esperado.
- Al cerrar un ítem se elimina de este archivo y se cita su identificador en el mensaje del commit
  que lo completa, que es donde queda el registro.

---

## Next

### N-06 · Tope de velocidad sobre el suelo según la aeronave

**Contexto.** La GS de cada tramo sale de la GS de la planilla del procedimiento o de la tabla de
performance por nivel, y ninguna de las dos depende de la aeronave (RN-4.2). Un DHC6 con TAS de
180 kt en VENTANAS1D recorre VTN→TENUT (16,2 NM) a 360 kt, en 2,7 min en lugar de 5,4. La
colección `aircraftTypes` ya tiene velocidad mínima y máxima para los 33 tipos cargados en
Firestore, y cada vuelo del ejercicio tiene su TAS de plan de vuelo; ninguno de los dos datos
interviene hoy en el cálculo.

**Alcance.**

1. Motor (`eto.ts`, `instructions.ts` y `generator.ts`): la GS de cada tramo pasa a ser la menor
   entre la GS del perfil (planilla o tabla) y el tope de la aeronave. Si no hay ningún dato para
   el tope, no se aplica y se declara el supuesto. La velocidad asignada por instrucción conserva
   la precedencia actual.
2. Una instrucción de velocidad fuera del rango mínimo–máximo del tipo se rechaza con un mensaje
   que indique el rango.
3. La strip indica cuándo se aplicó el tope (por ejemplo, «÷ 180 kt (tope: TAS del plan)»).
4. El editor de ejercicios advierte cuando la TAS de un vuelo queda fuera del rango de su tipo o
   cuando el tipo no tiene fila en `aircraftTypes`.
5. Resolver los 17 códigos de tipo usados en Vuelos de ejemplo que no tienen fila en
   `aircraftTypes` (algunos parecen errores de escritura: `A20n`, `B39M`, `DHC8`).
6. Actualizar RN-4.2 en `docs/REQUISITOS.md`.
7. Pruebas: el DHC6 en VENTANAS1D y la invariancia de los vuelos de jet.

**Criterios de aceptación.**

- Ningún tramo de un vuelo supera su tope; el DHC6 del ejemplo vuela VTN→TENUT a 180 kt.
- Las horas de paso de los vuelos de jet no cambian: las pruebas actuales del motor pasan sin
  modificar sus valores esperados.
- La instrucción de velocidad fuera de rango se rechaza.
- El ATC revisó en `/admin` › Tipos de aeronave las velocidades de los 33 tipos existentes y
  completó las de los 13 creados vacíos. Se verifica con la fecha de modificación de cada fila.

**Decisiones tomadas.**

- El tope es la menor entre la TAS del plan y la velocidad máxima del tipo: ninguna de las dos se
  puede superar, y el editor advierte cuando no coinciden.
- Un tipo sin sus dos velocidades, o con un rango incoherente, no se usa en el cálculo hasta que
  se complete: se trata como desconocido.
- De los 17 códigos sin fila, los 13 que son designadores OACI válidos se crearon en
  `aircraftTypes` con nombre y sin velocidades, para que el ATC los complete: B39M, B763, B772,
  B77L, B77W, B748, C340, C525, F900, GLEX, L410, LJ60 y RJ85.
- Toda escritura en `/admin` sella `updatedAt`, en todas las colecciones.

**Decisiones pendientes.**

- Código correcto de los 4 que no son designadores OACI, para corregirlos en Vuelos de ejemplo:
  `A20n` (JAT151, probablemente A20N), `B777` (UAE606, UAL990: B772 o B77W), `DHC8` (DAP560,
  DAP561: DH8A, DH8B, DH8C o DH8D) y `B707` (ROCA: B701 o B703).

**Avance.** Implementados los puntos 1, 2, 3, 4, 6 y 7, y el punto 5 salvo los 4 códigos de la
decisión pendiente. Falta la revisión del ATC.

### N-07 (M-04) · Performance por categoría de aeronave

**Contexto.** Hay una sola tabla de performance (25 niveles en Firestore), que describe un jet.
N-06 limita la GS de las aeronaves lentas, pero el perfil vertical sigue siendo el del jet: una
SID asciende con el régimen de la tabla, sea un B738 o un C172.

**Alcance.**

1. Categoría por tipo de aeronave: jet, turbohélice o pistón.
2. Tablas reducidas de GS y régimen vertical por categoría. La de jet es la tabla actual; las
   nuevas usan pocos niveles, porque el motor toma el nivel tabulado más cercano por debajo:
   - turbohélice: FL250, FL200, FL150, FL120, 10000, 8000 y 6000 ft;
   - pistón: FL120, 10000, 8000 y 6000 ft.
3. Los techos de descenso por fix (columna «Fixes donde se exige») siguen en la tabla común: son
   del procedimiento, no de la aeronave.
4. Motor: GS y régimen vertical según la categoría del vuelo. Sin categoría, se usa la tabla de jet
   y el editor de ejercicios lo advierte.
5. Edición desde `/admin`, siguiendo la skill `nueva-coleccion`.
6. Pruebas por categoría.

**Validación del ATC.** 22 valores: 14 de turbohélice (7 niveles × GS y ascenso) y 8 de pistón
(4 niveles × GS y ascenso). En la misma revisión:

- Si la columna ft/min de la tabla actual es de ascenso o de descenso. El motor la usa para el
  ascenso de las SID; si es de descenso, falta el ascenso del jet (7 valores en los niveles de
  referencia).
- Las diferencias entre GS y NM/min de un mismo nivel (FL110: 250 kt frente a 4,5 NM/min, que
  equivalen a 270 kt), para conservar un solo dato.

**Criterios de aceptación.**

- Una SID de un turbohélice o un pistón asciende con el régimen de su categoría.
- Los vuelos de jet no cambian.
- Los 22 valores validados por el ATC están cargados.

**Decisiones tomadas.**

- Modelo de datos: colección nueva `categoryPerformance`, con un documento por categoría y nivel,
  y campo `category` en `aircraftTypes` (`jet`, `turbohelice` o `piston`). La colección
  `performance` queda como tabla de jet y conserva los techos de descenso por fix.
- Niveles: los del alcance, creados sin valores. El ATC puede agregar o quitar niveles desde
  `/admin`.
- Con tabla propia, la GS sale de la tabla de la categoría y no de la GS de planilla del
  procedimiento, que describe un jet. El tope de N-06 se aplica igual.
- Las tablas nuevas registran el régimen de ascenso (campo «Ascenso (ft/min)»), que es el que usa
  el motor en las SID.
- Una categoría con algún valor vacío no se usa: sus vuelos siguen con la tabla de jet y el motor
  lo declara como supuesto.
- Un tipo sin categoría se calcula como jet y lo advierte el editor, no el motor: un supuesto en
  cada vuelo marcaría el ejercicio completo en la corrección de la prueba.
- La categoría de cada tipo es el tipo de motor de su designador en el Doc 8643 de OACI (J, T o P).

**Avance.** Implementados los puntos 1 a 6. En Firestore: reglas aplicadas, 11 niveles creados sin
valores y categoría asignada a los 46 tipos (28 jet, 13 turbohélice y 5 pistón). Mientras falten
los 22 valores, los turbohélice y los pistón se calculan con la tabla de jet y el motor lo declara
como supuesto. Pendiente: la validación del ATC.

**Depende de.** N-06.

### N-01 · Firestore como única fuente de la base de navegación

**Contexto.** La base se construyó importando las planillas Excel de la dependencia
(`basedatos/`, `tools/build-db.js`) y hoy vive en Firestore, donde se edita desde `/admin`. Las
planillas traen información incorrecta o contradictoria (tres tablas de performance que no
coinciden, procedimientos con distancias incompletas, valores que hubo que corregir a mano) y ya
no son la fuente real de los datos. Sin embargo, el código, la interfaz, las pruebas, las
herramientas y la documentación siguen tratándolas como origen. El objetivo es que el proyecto
quede como si hubiera nacido directamente de las colecciones.

**Alcance.**

1. **Herramientas.** Retirar `tools/build-db.js`, `tools/xlsx.js` y el script `data:build`.
   Convertir `tools/upload-firestore.js` en una herramienta de respaldo y restauración (exportar
   Firestore a un snapshot y restaurarlo), en lugar de un espejo que siembra desde los JSON
   derivados de Excel. Revisar `tools/validate.js` y `tools/build-sqlite.js`.
2. **Datos.** Eliminar los campos de procedencia: `_source`, `_sourceTimesMin`, `_timesNote`,
   `_dist05Star`, `_sourceEntryAirways` y los bloques `_meta.source` / `_meta.method`. Renombrar
   los campos que llevan "source" en el nombre (`sourceGsKt`, `sourceTimeMin`,
   `sourceTotalTimeMin`) a nombres neutros, con migración de los documentos de Firestore. Revisar
   los textos de `_review` que citan hojas.
3. **Código e interfaz.** Reescribir comentarios y mensajes que remiten a las planillas; por
   ejemplo, el error de `eto.ts` que pide "corregir el Excel y volver a importar", el
   encabezado de Navegación ("Lo que se importó de las planillas"), el pie del sitio y la
   etiqueta "GS de planilla" de la strip.
4. **Pruebas.** Las pruebas del motor validan contra los tiempos de las planillas y el paquete
   `@brunosilva9/atcsims-navdata` importa los JSON derivados de ellas. Sustituirlos por fixtures propios del
   repositorio, con valores esperados revisados.
5. **Documentación.** Actualizar `README.md`, `data/README.md`, `docs/MODELO_DATOS.md` y
   `docs/REQUISITOS.md` (incluido RF-4.4, importar los ejercicios desde `01modelo FPV.xlsx`), y el
   paso de validación del workflow de CI.

**Criterios de aceptación.**

- No quedan referencias a Excel, planillas ni `basedatos/` en código, interfaz, pruebas ni
  documentación vigente.
- Firestore es la única fuente de datos en tiempo de ejecución y de edición.
- Las pruebas pasan con fixtures del repositorio, sin depender de archivos derivados de Excel.
- El procedimiento de respaldo y restauración de Firestore está documentado y probado.

**Decisiones pendientes.**

- Destino de `data/*.json`: snapshot de respaldo versionado, fixtures de prueba o eliminación.
- Nombres definitivos de los campos renombrados.
- Criterio de aceptación del motor que reemplaza a "reproducir la planilla" (RN-4.1/4.2).
- Si `basedatos/referencia.jpeg` se conserva como referencia visual de la strip.

**Riesgo.** Se pierde la referencia con que hoy se validan las horas de paso. Mitigación: congelar
los valores esperados actuales como fixtures antes de retirar nada.

**Depende de.** N-03, para no consolidar como fuente datos que ya se sabe que están mal.

### N-02 · Entradas y salidas por defecto según origen y destino

**Contexto.** Al agregar un vuelo, el editor de ejercicios le asigna el primer procedimiento de la
lista, sin considerar de dónde viene ni a dónde va. El generador de tráfico filtra las STAR por
una región gruesa (NORTE, ESTE, SUR) definida en tablas fijas de `packages/core/src/originRegions.ts`
(prefijo OACI → región, aerovía → región), con casos sin asignar (UL322, UM799, UM529, L405, SK).
No existe nada equivalente para las salidas. El resultado son combinaciones poco realistas, como
un vuelo desde Madrid que entra por un corredor del sur.

**Objetivo.** Que cada vuelo reciba por defecto una entrada (o salida) plausible para su origen
(o destino): un vuelo desde LEMD, una de sus una o dos entradas habituales; una salida hacia SAEZ,
la SID hacia su punto de salida.

**Alcance.**

1. Nueva colección de reglas de enrutamiento, editable desde `/admin`: clave por aeródromo o por
   prefijo OACI (gana la más específica), con las entradas (fix o STAR) y salidas (fix o SID)
   admitidas en orden de preferencia. Se llama `routingRules`: su regla ya está en
   `firestore.rules` (N-16).
2. Migrar a esa colección las tablas `AIRWAY_REGION` e `ICAO_PREFIX_REGION` de
   `originRegions.ts`.
3. Editor de ejercicios: al agregar un vuelo, proponer el procedimiento preferido según la regla y
   señalar cuándo el instructor elige uno fuera de las admitidas, sin bloquearlo.
4. Generador de tráfico: usar las reglas en lugar de las tablas fijas, para llegadas y salidas.
5. Pruebas de la resolución de reglas y de su uso en el editor y el generador.

**Criterios de aceptación.**

- Un vuelo con regla recibe por defecto un procedimiento admitido para su origen o destino.
- El generador nunca asigna un procedimiento fuera de las admitidas cuando existe una regla.
- Sin regla, el comportamiento actual se mantiene.
- Las reglas se editan desde `/admin` sin cambiar código.

**Decisiones pendientes.**

- Granularidad de la regla: por fix de entrada, por STAR o por ambos.
- Tabla inicial de entradas por aeródromo y región, a validar con un controlador.
- Si un procedimiento fuera de las admitidas se marca también en la strip o solo en el editor.

### N-03 · Corrección de datos detectados en Firestore

**Contexto.** En la revisión de noviembre de 2026 se detectaron registros que afectan el cálculo
o la integridad de la base. Los de TOY, EL449, NEBEG7A y `tma` salieron en la revisión del 8 de
diciembre de 2026, hecha para el simulador radar (N-13).

| Registro | Problema | Efecto |
|---|---|---|
| ASIMO7D, fix VULBI | Alt. mín 170 y Alt. máx 210; el valor esperado es 21000 / 24000 ft | El perfil se recorta a 210 ft |
| Fixes DEP y TEGEB2 | Latitud positiva (33,40 y 33,20); en el hemisferio sur debe ser negativa | Ubicados en el hemisferio norte: un directo hacia ellos da una distancia errónea, y en el mapa (N-05) aparecerían fuera de Chile |
| Fix DEP | Elevación 1,551 ft; probable error de unidades | Dato de elevación inválido |
| Fixes DEP, TEGEB2 y D43AMB | Sin tipo ni alcance | El fix no cuenta como parte del TMA |
| Fix VANIL | Sin tipo | Clasificación incompleta |
| Tipo C295 | Nombre «FL250»; corresponde a «Airbus C295» | Nombre erróneo en Navegación y en /admin |
| Tipo B789 | Estela «J» (súper), reservada al A388; el B787-9 es «H» | Estela errónea en Navegación; hoy no entra en el cálculo |
| DONTI5B, fix DONTI, y EROLO6E, fix TEGEB | Sin número de secuencia | Orden del tramo indefinido |
| Fix TOY | Longitud −30,2763889, igual a su latitud, y elevación −71,47 ft: la longitud real (−71,4736) quedó en el campo de elevación | El VOR queda en el Atlántico: un directo hacia él da una distancia errónea, y en el mapa (N-05) aparecería fuera de Chile |
| Fix EL449 | Sin tipo y con alcance «STAR», que no es un alcance válido | No cuenta como parte del TMA ni se clasifica como punto DME |
| SID NEBEG7A | `configuration` nulo; sale de la 17L, que es SUR | No aparece en ninguna configuración |
| Documento `tma/scel` | `aerodrome` dice «TMA SANTIAGO»; corresponde a «SCEL» | Un consumidor que busque el aeródromo del TMA por ese campo no lo encuentra |

**Criterios de aceptación.** Todos los registros de la tabla corregidos y verificados en Navegación,
y una nueva auditoría (skill `firestore-auditoria`) sin campos obligatorios vacíos en `fixes` ni en
`procedures`.

### N-04 · Consistencia de los datos editados desde /admin

**Contexto.** Si Firestore pasa a ser la única fuente (N-01), `/admin` debe impedir que se guarden
datos inconsistentes. Hoy hay cuatro brechas conocidas.

**Alcance.**

1. En una STAR, la distancia del tramo se deriva de la distancia restante al importar, pero no al
   editar: un cambio en una deja la otra desactualizada. Derivarla al guardar, o validar que
   ambas coincidan.
2. Validar los campos obligatorios: hoy se pueden guardar fixes sin tipo ni alcance.
3. Numerar la secuencia de los tramos según su orden, en lugar de pedirla a mano.
4. Verificar la edición de aerovías con segmentos: Firestore no admite arreglos anidados y el
   formulario no los envuelve, por lo que probablemente falla al guardar.

**Criterios de aceptación.** Ninguno de los cuatro casos puede producir un registro inconsistente;
cada uno con su prueba.

### N-05 (M-01) · Mapa de aerovías, comenzando por Chile

**Contexto.** La geometría del espacio aéreo solo existe hoy como tablas de distancias. Un mapa
interactivo la hace visible para el alumno, expone los datos faltantes o erróneos y es la base para
reproducir un ejercicio en vivo.

**Alcance.** Cuatro etapas: Chile estático, procedimientos y calidad de datos, ejercicio en vivo y
otras regiones. El detalle (tecnología, inventario de datos, fuentes, modelo de datos y riesgos)
está en [PLAN_MAPA.md](PLAN_MAPA.md).

**Criterios de aceptación de la etapa 1.**

- Vista `/map` con los aeródromos de Chile, las aerovías y los fixes con coordenadas.
- Cada aeródromo muestra su ficha y lo que le falta.
- Los fixes sin coordenadas se listan con acceso a su edición en `/admin`.
- La vista se carga bajo demanda y no aumenta el tamaño inicial de la aplicación.

**Decisiones pendientes.** Las de la sección 10 del plan.

### N-12 · Workflows de GitHub Actions sin Node 20

**Contexto.** GitHub dejó obsoleto Node 20 en sus runners: las acciones que lo declaran se ejecutan
forzadas en Node 24 y cada corrida lo advierte. En las corridas del 8 de diciembre de 2026
avisaron `actions/checkout@v4`, `actions/setup-node@v4`, `actions/configure-pages@v5`,
`actions/upload-artifact@v4` (la usa `actions/upload-pages-artifact@v3`) y `actions/deploy-pages@v4`.
Además, los workflows instalan Node 20 (`node-version: 20` en `deploy.yml`,
`publish-packages.yml` y el workflow de ejemplo del README), una versión sin soporte desde abril de
2026, y los `package.json` de la raíz, core y navdata declaran `"node": ">=20"`. En local se usa
Node 24.

**Alcance.**

1. Subir cada acción de `deploy.yml` y `publish-packages.yml` a la versión mayor que corre en
   Node 24.
2. Cambiar `node-version` en los dos workflows y en el ejemplo del README a la versión elegida.
3. Ajustar `engines` de la raíz, core y navdata a esa versión mínima. En los paquetes publicados
   el cambio sale en la siguiente versión (`npm run release:packages`).

**Criterios de aceptación.**

- Las corridas de Deploy y de Publicar paquetes terminan sin el aviso de Node 20.
- El sitio se despliega y los paquetes se publican igual que antes.

**Decisiones pendientes.**

- Versión de Node para CI y `engines`: una LTS con soporte vigente; la de desarrollo local es 24.

### N-13 · Datos de vigilancia radar del TMA

**Contexto.** El simulador radar ([RadarSimSquare](https://github.com/brunosilva9/RadarSimSquare))
lee la base de ATCsimS desde Firestore y la usa sin escribirla. Sin la posición de las antenas no
puede generar ningún blanco. En la revisión del 8 de diciembre de 2026:

- los 3 documentos de `radars` no tienen coordenadas ni elevación, y la velocidad de giro se llama
  `rpn`;
- ninguno de los 48 aeródromos tiene coordenadas, tampoco SCEL;
- las 4 pistas no tienen umbrales;
- no existe la variación magnética;
- de los 51 fixes que usan los procedimientos SUR, 18 no tienen coordenadas: 7 waypoints (ARSEV,
  DONTI, ESKUL, GENPO, SEKSU, SUPRA, VOVPO), 10 puntos DME sin radial ni distancia (D25AMB, D26VTN,
  D32DGO, D36TBN, D43AMB, EL220, EL250, EL370, EL401, EL449) y el punto de altitud 4000FT.

Las coordenadas de aeródromos y fixes también son la etapa 1 de N-05: se usa el modelo de datos
de [PLAN_MAPA.md](PLAN_MAPA.md) §6 para no hacerlo dos veces.

**Alcance.**

1. `radars`: latitud, longitud y elevación de la antena; renombrar `rpn` a `rpm`, con migración de
   los documentos.
2. `aerodromes`: latitud, longitud y elevación, empezando por SCEL.
3. `runways`: coordenadas y elevación de ambos umbrales de las 4 pistas de SCEL.
4. Variación magnética de SCEL, en `tma` o en el aeródromo.
5. `fixes`: coordenadas de los 7 waypoints; para los 10 puntos DME, radioayuda, radial y distancia,
   con la posición calculada a partir de ellos.
6. Edición de todos los campos nuevos desde `/admin`, siguiendo la skill `nueva-coleccion`.

**Criterios de aceptación.**

- Los tres radares, SCEL y sus cuatro umbrales tienen coordenadas y elevación en Firestore.
- Los 51 fixes de los procedimientos SUR tienen posición o, en el caso de 4000FT, están marcados
  como punto de altitud.
- La pantalla «Datos» del simulador radar los muestra completos.

**Decisiones pendientes.**

- Fuente de la posición de las antenas: la dependencia o el AIP (ENR 1.6).
- Dónde se guarda la variación magnética y con qué época.
- Nombres de los campos. El radar ya los lee con estos, que siguen PLAN_MAPA.md §6: `lat`, `lon` y
  `elevationFt` en `radars` y `aerodromes`; `thresholdLat`, `thresholdLon` y
  `thresholdElevationFt` en `runways`; `magneticVariationDeg` (positiva al este) en `tma` o en el
  aeródromo. Si se eligen otros, se cambian también en el radar.

### N-14 · Tipos de la base en `core`

**Contexto.** `@brunosilva9/atcsims-core` 0.1.0 no exporta tipos para `radars`, `aerodromes`,
`operators`, `units`, `approaches` ni el documento `tma`: solo existen en
`apps/web/src/state/navdata.ts`. El simulador radar los necesita para leer la base sin
redefinirlos, y una copia propia se desalinearía con cada campo nuevo.

**Alcance.**

1. Mover esos tipos a `core`, con los campos nuevos de N-13 y N-15.
2. Importarlos en `apps/web` desde `core`.
3. Publicar una versión de los paquetes (`npm run release:packages`).

**Criterios de aceptación.** `apps/web` y el simulador radar importan los mismos tipos desde
`core`, y `typecheck` pasa en los dos repositorios.

**Depende de.** N-13, para no publicar dos veces.

### N-15 · Designador radiotelefónico de los operadores

**Contexto.** La voz del simulador radar dice el indicativo de cada vuelo. Sin el designador
radiotelefónico (Doc 8585 de OACI: «LAN», «SKY») solo puede deletrear el código OACI del operador.
Los 36 operadores de Firestore tienen prefijo, nombre y país, pero no designador.

**Alcance.** Campo `telephony` en `operators`, opcional y editable desde `/admin`.

**Criterios de aceptación.** Los operadores de los vuelos de ejemplo tienen su designador cargado.

### N-16 · Rol `pseudopiloto` y reglas de las colecciones del radar

**Contexto.** El simulador radar guarda en el mismo proyecto de Firebase sus escenarios, sesiones
multipuesto y resultados, y necesita un rol nuevo para quien opera las aeronaves. Un proyecto tiene
un solo conjunto de reglas, así que las del radar viven en `firestore.rules` de este repositorio,
junto a las de ATCsimS.

**Alcance.**

1. Colecciones `radarScenarios`, `radarSafetyNetProfiles`, `radarSessions` (con las
   subcolecciones `world`, `events`, `pings` y `snapshots`) y `radarRuns`.
2. Rol `pseudopiloto` en `users`.
3. Pruebas de las reglas con el emulador de Firestore, y publicación en la consola.

**Criterios de aceptación.**

- Un alumno no lee una sesión de la que no participa ni escribe eventos a nombre de otro.
- Nadie modifica ni borra un evento.
- Ninguna regla existente de ATCsimS cambia de comportamiento.

**Avance.** Los puntos 1 y 2 están en `firestore.rules` y en `Role` (`apps/web/src/state/role.ts`):
el archivo agrega el bloque del radar sin tocar ninguna regla existente. Para publicar una sola
vez, también adelanta las reglas de lo planificado: `airspaces` (N-05, M-12), `minimumAltitudes`
(M-12) y `routingRules` (N-02) como el resto de la base; `radarPhraseology` (D-08 del radar),
editable solo por admin; y `radarSafetyNetProfiles` legible por cualquier cuenta, porque el puesto
del alumno calcula las alertas con su perfil. Las pruebas del punto 3
están en RadarSimSquare (`apps/radar/test/rules.emulator.test.ts`, `npm run test:emulator`), que
tiene el emulador: cargan este `firestore.rules` entero desde `main` y prueban las escrituras reales
del radar, los tres criterios de aceptación y que la base de navegación, el banco y `users` siguen
igual. Para probar un cambio antes de subirlo, `ATCSIMS_RULES=<ruta a firestore.rules>`. Falta pegar
el archivo en la consola y asignar el rol `pseudopiloto` a quien corresponda (a mano, en `users`).

**Depende de.** RadarSimSquare N-08 (escenarios y resultados) y N-09 (sesiones y rol).

### N-17 · Dependencias con avisos de seguridad

**Contexto.** El 8 de diciembre de 2026, `npm audit` reporta 22 avisos: 3 críticos, 7 altos, 11
moderados y 1 bajo. La mayoría se corrige dentro de las versiones mayores actuales, actualizando
el lockfile:

| Paquete | Versión instalada | Aviso | Dónde se usa |
|---|---|---|---|
| `vite` | 6.4.3 | `launch-editor` del servidor de desarrollo, en Windows; se corrige en 6.4.6 | Desarrollo |
| `react-router` | 7.18.3 | XSS en `meta` y contaminación de prototipos; se corrige en 7.18.5 | App publicada |
| `websocket-driver` | 0.7.5 | Denegación de servicio; lo trae `firebase` a través de `@firebase/database` | Dependencia de `firebase`; la app no importa `@firebase/database` |
| `source-map-js`, `esbuild` | 1.2.1, de `tsup` | Denegación de servicio; lectura de archivos del servidor de desarrollo en Windows | Compilación de los paquetes |
| `fast-xml-parser` | De `firebase-admin` | Denegación de servicio por consumo de CPU | `tools/` |

Hay dos casos que requieren subir de versión mayor y uno que hoy no tiene arreglo:

- **vitest 3.2.7** (crítico, por `tinypool` y `@vitest/mocker`): se corrige en 4.1.12. Solo corre
  las pruebas y no llega al sitio.
- **firebase-admin** (moderado, por `uuid` y `@google-cloud/*`): se corrige en 14.5.1. Solo lo usan
  los scripts de `tools/`.
- **`@grpc/grpc-js`** (alto): `@firebase/firestore` lo fija en `~1.9.0` hasta `firebase` 13.4.0,
  la última versión. No entra en el bundle del navegador y los avisos son del lado servidor.

**Alcance.**

1. Ejecutar `npm audit fix` sin `--force` y verificar `typecheck`, `test` y `build`.
2. Subir vitest a 4.1.12 o posterior. Es compatible con Vite 6 y con Node 24.
3. Subir firebase-admin a 14 y comprobar, solo en lectura, que los scripts de `tools/` que lo usan
   siguen conectando con Firestore.
4. Dejar registrado en este ítem, al cerrarlo, que el aviso de `@grpc/grpc-js` se acepta y por qué.

**Criterios de aceptación.**

- `npm audit` solo reporta la cadena de `@grpc/grpc-js` que trae `firebase`.
- Pasan `typecheck`, `test` y `build`, y el sitio se despliega igual que antes.

**Decisiones pendientes.**

- vitest 4 o 5. La 5 exige Node 22.12 o posterior, lo que conviene decidir junto con N-12.

### N-18 · Ejercicio compartido y receta del banco en `core`

**Contexto.** El simulador radar
([RadarSimSquare](https://github.com/brunosilva9/RadarSimSquare)) tiene que abrir los ejercicios de
ATCsimS: el enlace o el archivo que el instructor reparte, y la receta del banco `scenarios` cuando
quien lo abre es instructor. Ninguno de los dos está en `@brunosilva9/atcsims-core` 0.1.0:

- el formato del enlace y del archivo (`Payload`, `PAYLOAD_VERSION`, `encodePayload`,
  `decodePayload`, `parsePayload`) vive en `apps/web/src/lib/share.ts`;
- la receta (`ScenarioDraft`, `FlightDraft`, `FlightSource`, `BuildContext`, `buildScenario` y sus
  resultados `BuiltScenario`, `RejectedFlight` y `FlightAssumption`) vive en
  `apps/web/src/scenarios/build.ts`.

El radar no copia código de ATCsimS: una copia del formato se desincroniza el día que cambie
`PAYLOAD_VERSION`. `ExerciseMode` está definido dos veces, en `share.ts` y en `build.ts`.

**Alcance.**

1. Mover a `core` el formato del ejercicio compartido (`Payload`, `PAYLOAD_VERSION`,
   `DecodeResult`, `encodePayload`, `decodePayload` y `parsePayload`), con `lz-string` como
   dependencia de `core`. `exerciseLink` y `downloadPayload` quedan en la app, porque usan
   `window` y el DOM.
2. Mover a `core` la receta (`ScenarioDraft`, `FlightDraft`, `FlightSource`, `BuildContext`,
   `buildFlight`, `buildScenario`, `BuiltScenario`, `RejectedFlight` y `FlightAssumption`).
3. Dejar un solo `ExerciseMode`.
4. `apps/web` los importa desde `core`, sin cambiar su comportamiento ni el formato de los enlaces
   ya repartidos.
5. Publicar una versión nueva de `core`.

**Criterios de aceptación.**

- Un enlace y un archivo generados antes del cambio se abren igual después.
- Las pruebas de `share` y de `build` pasan sin cambiar sus expectativas.
- `apps/web` y el radar decodifican el mismo enlace con la misma función de `core`.

**Depende de.** Nada. Lo necesita RadarSimSquare N-12 (ejercicios de ATCsimS en el radar).

---

## Maybe

### M-02 · Configuración NORTE

Incorporar los procedimientos de la configuración NORTE. Hoy solo la configuración SUR, pista 17L,
tiene procedimientos con detalle, y la mayoría de los escenarios previstos son NORTE.

### M-03 · Viento en el cálculo de la velocidad sobre el suelo

Hoy la GS es la velocidad de la tabla de performance. Modelar viento por nivel permitiría
ejercicios más realistas, a costa de más datos por ejercicio.

### M-05 · Velocidad máxima publicada por fix

La velocidad máxima de cada tramo se guarda pero el motor no la impone.

### M-06 · Mínimas de separación de la dependencia

Reemplazar las mínimas provisionales (OACI) en ruta, radar y vertical por las de la dependencia,
cuando ATC las entregue (pendiente P-03).

### M-07 · Gestión de cuentas y roles desde la aplicación

Hoy las cuentas y los roles se crean a mano en la consola de Firebase.

### M-08 · Seguimiento del alumno en vivo

Que el instructor vea el avance del alumno durante el ejercicio, en lugar de recibir la entrega al
final.

### M-09 · Catálogo de conflictos tipo para el generador

El generador acierta el número de encuentros pedido, pero no distingue si el ejercicio resultante
tiene valor didáctico. Un catálogo de conflictos tipo permitiría pedir situaciones concretas.

### M-10 · Ayuda por campo en los formularios de /admin

La definición de cada colección (N-08) explica la colección completa, pero no cada campo: «MCL»,
«Alcance» o «Fixes donde se exige» siguen sin explicación en el formulario de edición. Una ayuda
breve junto a cada campo reduciría los errores de carga del ATC.

### M-11 · Geometría de esperas y aproximaciones

Las 9 esperas solo tienen niveles, y las 9 aproximaciones, IAF y DA/MDA. Para que el simulador
radar las vuele hacen falta el rumbo de acercamiento, el sentido de viraje y el alejamiento de cada
espera, y el curso final, el FAF/FAP, el ángulo de senda y el umbral de cada aproximación. Se
promueve cuando el radar promueva su M-02.

### M-12 · Sectores, áreas restringidas y altitudes mínimas de vigilancia

El traspaso entre sectores y las alertas de área (APW) y de altitud mínima (MSAW) del simulador
radar necesitan polígonos de sectores y de áreas restringidas, peligrosas y prohibidas, y las
altitudes mínimas de vigilancia por área. Amplía la colección `airspaces` que planifica N-05 y
agrega `minimumAltitudes`; las dos ya tienen regla en `firestore.rules` (N-16). Se promueve cuando el radar promueva su M-01, M-04 o M-05.
