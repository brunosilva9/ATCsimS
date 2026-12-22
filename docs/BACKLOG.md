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
- Cada ítem lleva una etiqueta, en la primera línea, que dice quién tiene que moverlo:

  | Etiqueta | Significado |
  |---|---|
  | **ATC** | Espera una decisión o un dato del ATC, aunque también tenga trabajo de desarrollo. |
  | **Dev** | Solo falta trabajo de desarrollo. |

  La etiqueta cambia cuando cambia lo que falta: un ítem pasa a Dev cuando el ATC entrega lo
  último que se le pidió.
- Un ítem de Next se describe con contexto, alcance, criterios de aceptación y decisiones
  pendientes. Un ítem de Maybe basta con el problema y el valor esperado.
- Al cerrar un ítem se elimina de este archivo y se cita su identificador en el mensaje del commit
  que lo completa, que es donde queda el registro.

---

## Next

### N-06 · Tope de velocidad sobre el suelo según la aeronave

**Etiqueta.** ATC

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
decisión pendiente. El 11 de diciembre de 2026 el ATC revisó en `/admin` los 56 tipos de aeronave:
todos tienen velocidad mínima y máxima. Quedan los 4 códigos de la decisión pendiente, que siguen
en 6 vuelos de ejemplo (DAP560 y DAP561, JAT151, ROCA, UAE606 y UAL990), y dos tipos sin fila en
`aircraftTypes` que usan vuelos nuevos: C650 (CCDAC) y FA7X (N700FN), los dos designadores OACI
válidos.

### N-07 (M-04) · Performance por categoría de aeronave

**Etiqueta.** ATC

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
valores y categoría asignada a los 46 tipos (28 jet, 13 turbohélice y 5 pistón). El 11 de
diciembre de 2026 el ATC cargó los 22 valores en `/admin` y cambió los niveles: turbohélice en
6000, 8000, 10 000 y 12 000 ft, FL150, FL180 y FL250; pistón en 6000, 8000, 10 000 y 12 000 ft.
Siguen sin respuesta las dos preguntas de la validación (si la columna ft/min de la tabla de jet
es de ascenso o de descenso, y qué dato se conserva cuando GS y NM/min no coinciden). Además, en
pistón el ascenso crece con la altura (400 ft/min a 6000 ft y 1000 ft/min a 12 000 ft), cuando lo
habitual es que disminuya: confirmarlo con el ATC.

**Depende de.** N-06.

### N-01 · Firestore como única fuente de la base de navegación

**Etiqueta.** Dev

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
   ejemplo, el error de `eto.ts` que pide "corregir el Excel y volver a importar", el pie del
   sitio y la etiqueta "GS de planilla" de la strip. Retirar la vista Navegación (`/navdata`,
   `NavdataExplorer.tsx`): muestra la base como "lo que se importó de las planillas", con
   columnas de origen y tiempos de planilla y la lista de exclusiones del paquete `navdata`. La
   edición está en `/admin` y la consulta sobre la posición en `/map`; lo único que hoy solo da
   Navegación es ver procedimientos, performance, esperas y tipos sin rol de admin, y los
   procedimientos llegan al mapa en la etapa 2 de N-05 (decisión del usuario del 10 de diciembre
   de 2026). Desde esa fecha la vista está fuera del menú y del pie, pero la ruta sigue
   respondiendo.
4. **Pruebas.** Las pruebas del motor validan contra los tiempos de las planillas y el paquete
   `@brunosilva9/atcsims-navdata` importa los JSON derivados de ellas. Sustituirlos por fixtures propios del
   repositorio, con valores esperados revisados.
5. **Documentación.** Actualizar `README.md`, `data/README.md`, `docs/MODELO_DATOS.md` y
   `docs/REQUISITOS.md` (incluido RF-4.4, importar los ejercicios desde `01modelo FPV.xlsx`), y el
   paso de validación del workflow de CI.

**Criterios de aceptación.**

- No quedan referencias a Excel, planillas ni `basedatos/` en código, interfaz, pruebas ni
  documentación vigente. La exportación a Excel de `/admin` y `/print` (N-19) no cuenta: es una
  salida de la base, no una fuente.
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

**Etiqueta.** ATC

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
   `firestore.rules`.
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

**Etiqueta.** ATC

**Contexto.** En la revisión de noviembre de 2026 se detectaron registros que afectan el cálculo
o la integridad de la base. Los de TOY, EL449, NEBEG7A y `tma` salieron en la revisión del 8 de
diciembre de 2026, hecha para el simulador radar (N-13). La lista completa de tramos sin secuencia y
las distancias de EROLO8A y VENTANAS1D salieron al implementar N-04, también el 8 de diciembre.

Quedan los que necesitan el dato del ATC:

| Registro | Problema | Efecto |
|---|---|---|
| Fix DEP | Elevación «1.551» ft: probablemente 1551 escrito con punto de miles | Dato de elevación inválido |
| Fix DEP | Sin tipo (alcance TMA) | Clasificación incompleta |
| Fix TEGEB2 | Sin tipo ni alcance | El fix no cuenta como parte del TMA |
| Fix VANIL | Sin tipo | Clasificación incompleta |
| STAR VENTANAS1D, fix TENUT | La distancia del tramo (16,15 NM) no coincide con lo que baja la distancia restante (16,26 NM) | La hora de paso sale del tramo y la posición de la distancia restante. /admin no deja guardar ese tramo hasta que coincidan (N-04) |

**Avance.** El 8 de diciembre de 2026, con confirmación del usuario y respaldo previo de cada
documento, se corrigieron en Firestore los registros cuyo valor correcto estaba claro:

- Latitud de DEP y TEGEB2 al hemisferio sur (−33,40488889 y −33,1955).
- TOY: longitud −71,4736, que estaba en la elevación; la elevación queda vacía, sin dato.
- ASIMO7D, fix VULBI: 21000 / 24000 ft.
- Tipo C295: nombre «Airbus C295». Tipo B789: estela «H».
- SID NEBEG7A: configuración SUR. `tma/scel`: `aerodrome` «SCEL».
- Tramos numerados según su orden en ANGOD6C, ANGOD8B, DOMINGO6, DONTI5B, DONTI6A, EROLO6E,
  GELUS6A, LINER5A, SABLA8, TABON6A, UMKAL7C y VENTANAS6.

Después, `checkIntegrity` sobre Firestore da solo los dos fallos de EROLO8A y VENTANAS1D, y ningún
procedimiento queda con tramos sin secuencia.

El 10 de diciembre de 2026 el ATC corrigió en `/admin` el tramo de KADAK en EROLO8A (44,02 NM en
los dos datos), D43AMB (tipo DME_FIX, alcance TMA) y el alcance de EL449 (TMA; quedó como
WAYPOINT con sus coordenadas, sin radioayuda). La tabla muestra lo que queda.

**Diferencias con radarsimchile.** El 17 de diciembre de 2026 se comparó Firestore con los datos de
[radarsimchile](https://github.com/Nikuschile/radarsimchile), un simulador radar del TMA Santiago
de un tercero, usado con permiso de su autor. De los 97 fixes comunes, 91 están a menos de
0,05 NM y los umbrales de las 4 pistas coinciden. Esa fuente tiene errores propios (ARSUS en la
posición de SIMOK; su código y su tabla de cartas se contradicen en DONTI5B y NEBEG7A), así que
ninguna de estas diferencias se corrige sin que el ATC confirme el valor con la AIP:

| Registro | Firestore | radarsimchile | Diferencia |
|---|---|---|---|
| Fix KIDUG | 71°05'06"W | 71°05'32"W, citado de la AIP | 0,36 NM |
| Fix EL370 | 71°00'30"W | 71°05'29"W; misma latitud | 4,2 NM; parece un error de tipeo en una de las dos |
| Fix RENCA | Posición de OurAirports | Otra posición | 0,75 NM; falta la posición de la AIP |
| DONTI6A y VENTANAS6, fix DESIT | 6000–9000 ft | 4000–9000 ft | Restricción de nivel |
| DOMINGO6, GELUS6A, TABON6A y VENTANAS6, fix KIDUG | ≥ 7500 ft (sin restricción en VENTANAS6) | 7500–10 000 ft | Restricción de nivel |
| DOMINGO6, fix DGO | ≥ 7500 ft | ≥ 9000 ft | Restricción de nivel |
| DONTI6A, fix DONTI | ≥ 9000 ft | ≥ FL240 | Restricción de nivel |
| ANGOD6C y ANGOD8B, fix ANGOD | ≥ 10 000 ft y sin restricción | ≥ FL200 | Restricción de nivel |
| ANGOD6C, fix GENPO | 5000–9000 ft | ≥ 9000 ft | Restricción de nivel |
| ALBAL7A, fix ALBAL | ≥ FL200 | ≥ FL210 | Restricción de nivel |

**Criterios de aceptación.** Todos los registros de las dos tablas corregidos, o confirmados por el
ATC, y verificados en `/admin`, y una nueva auditoría (skill `firestore-auditoria`) sin campos
obligatorios vacíos en `fixes` ni en `procedures`.

### N-05 (M-01) · Mapa de aerovías, comenzando por Chile

**Etiqueta.** ATC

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

**Decisiones tomadas** (9 de diciembre de 2026, PLAN_MAPA.md §10): aeródromos de OurAirports y
fixes y aerovías del AIP Chile; solo aeródromos chilenos con código OACI, sin helipuertos; la
procedencia de la posición en cada registro (`positionSource`); el mapa lo ve cualquier rol.

**Avance de la etapa 1.** La vista `/map` está hecha y se carga bajo demanda: MapLibre no entra
en la carga inicial. Tiene fondo de OpenFreeMap en los colores del tema, aerovías superiores e
inferiores con su designador, fixes por tipo (los del TMA resaltados, porque el TMA no tiene
polígono en la base), aeródromos por tamaño, capas, la ficha de cada registro con lo que le falta
(`completeness.ts` en `core`) y las listas de fixes y aeródromos sin posición y de aerovías
cortadas, con acceso a su registro en `/admin` (`?coleccion=…&registro=…`). Una aerovía se corta
donde falta un fix, sin unir a sus vecinos. El 10 de diciembre de 2026, con
confirmación del usuario, `tools/import-ourairports.mjs --write` completó 47 de los 48
aeródromos (ZZZZ no es un aeródromo) y creó 120 chilenos con código OACI, todos con
`positionSource: 'ourairports'`; el respaldo de los 47 documentos previos quedó en
`tools/backups/`. Firestore tiene 167 de 168 aeródromos con posición.

El mismo día, con autorización del usuario, `tools/import-aip-enr3.mjs --write` cargó las
aerovías del AIP Chile (ENR 3): las 146 rutas publicadas se leyeron y validaron contra la
distancia de cada tramo; completó la posición de 27 fixes, creó 256 fixes y 95 aerovías, todos
con `positionSource: 'aip'`, con respaldo en `tools/backups/`. Después, también con
autorización del usuario, `--replace-airways --write` reemplazó por la versión del AIP las 12
aerovías de las planillas que diferían (R683, V103, V200, UV200, UV208, UL302, UQ802, UQ803,
UQ805, T200, UT200, UL416), separó en documento propio la inferior de las que el AIP publica con
otro recorrido (V208, Q802, Q803) y corrigió G550 y UL670, que unían puntos aislados por tramos en
territorio argentino. Las secuencias de las planillas tenían puntos que el AIP no publica en esas
rutas (OPTAN, CHI en UQ802, DABIT, CH200, CH400, ETAVA); esos fixes siguen en la base. Firestore
tiene 115 aerovías, todas completas: sus 329 fixes tienen posición. Quedan por resolver en
`/admin`:

- ANKON está a 0,6 NM de la posición del AIP (B684).
- 7 fixes nuevos a menos de 60 NM de SCEL, creados como `ENR`: decidir si son del TMA (VISEK,
  TELAG, SABLA, KODVO, RIBLA, NIDMU, PABEK).

El 20 de diciembre de 2026, a pedido del usuario para no saturar el mapa, se agregó a la etapa 1
el filtro de aerovías por nivel y por red (PLAN_MAPA.md §7), sin trabajo del ATC: de las 115,
69 son superiores (37 solo superiores y 32 superiores e inferiores) y 78 inferiores; por la sigla,
40 son de la red internacional y 75 nacionales, y ninguna queda sin clasificar.

Falta revisar la vista en el navegador con los aeródromos y las aerovías cargados.

### N-13 · Datos de vigilancia radar del TMA

**Etiqueta.** ATC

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
- Época de la variación magnética de SCEL: el valor que se cargue y de qué año es.
- Declinación de cada estación VOR que define un punto DME (AMB, DGO, TBN, VTN) y qué radioayuda
  es «EL» en los puntos EL220 a EL449: no está en `fixes`.

**Decisiones tomadas.**

- Nombres de los campos, los que ya lee el radar (PLAN_MAPA.md §6): `lat`, `lon` y `elevationFt`
  en `radars` y `aerodromes`; `thresholdLat`, `thresholdLon` y `thresholdElevationFt` en
  `runways`, uno por sentido de pista.
- La variación magnética va en el aeródromo (`aerodromes.magneticVariationDeg`, positiva al
  este), como la publica el AIP en AD 2.2; no en `tma`.
- Un punto DME guarda `dmeNavaid`, `dmeRadialDeg` y `dmeDistanceNm`, y su radioayuda VOR, la
  declinación de la estación (`stationDeclinationDeg`). El radial se pasa a verdadero con esa
  declinación y no con la variación de hoy, que puede diferir varios grados.
- `rpn` se renombra al leer y cada documento queda como `rpm` al guardarlo desde `/admin`, sin un
  script que escriba en producción.

**Avance.** El punto 6 está hecho: los campos se editan desde `/admin`, con el rango de latitud,
longitud, radial y variación controlado al guardar. En un punto DME sin coordenadas, `/admin` las
calcula con la coordenada y la declinación de su radioayuda (`dmeFixPosition` en `core`, sobre la
misma esfera que mide los directos), y no guarda si falta alguna de las dos. La revisión de
integridad (`core` y `tools/validate.js`) rechaza un punto DME con datos a medias o una radioayuda
inexistente, y avisa si la posición guardada se aleja más de 0,5 NM de la calculada.

El punto 2 quedó cubierto por el importador de OurAirports (N-05) el 10 de diciembre de 2026: SCEL
tiene latitud, longitud y elevación (1555 ft) con `positionSource: 'ourairports'`. Si el radar
necesita el punto de referencia publicado en el AIP (AD 2.2), se reemplaza desde `/admin`. Faltan
los puntos 1, 3, 4 y 5: antenas, umbrales, variación magnética de SCEL, los 7 waypoints y los 10
puntos DME con la declinación de sus estaciones.

Para los puntos 3 y 5, `tools/import-ourairports.mjs runways navaids` completa umbrales y
radioayudas con OurAirports, con su fuente en `positionSource` y `stationDeclinationSource`
(campos nuevos en `fixes` y `runways`, editables en `/admin`). El 10 de diciembre de 2026, con
confirmación del usuario, `--write` escribió en Firestore 3 umbrales y 8 radioayudas, con el
respaldo de los documentos previos en `tools/backups/`:

- Umbrales de 17L, 17R y 35L. El de 35R no: tiene el umbral desplazado 1800 ft y OurAirports da
  el extremo de la pista, así que se carga con el AIP (AD 2.12).
- Declinación de 7 VOR: AMB 5°, CAR 9°, CHI 8°, ICO 5°, TBN 4°, TOY 4° y VTN 6°, todas al este.
  OurAirports no tiene DGO, y SER no trae declinación.
- Posición y elevación de CHI, ICO y SER, que no tenían. La elevación de ICO (6036 ft) no calza
  con Curicó y hay que revisarla.

Revisión de Firestore del 11 de diciembre de 2026: el ATC cargó en `/admin`, el 10 de diciembre,
la posición, la elevación y las rpm de las antenas de los 3 radares; los umbrales de las 4 pistas
(35R incluido), con fuente `aip`; la variación magnética de SCEL (0,9°); los 7 waypoints, con fuente
`aip`; radioayuda, radial y distancia de los 5 puntos DME de VOR (D25AMB, D26VTN, D32DGO, D36TBN y
D43AMB); la posición de EL220, EL250, EL370, EL401 y EL449, directamente y sin radioayuda; y la
declinación de DGO (1,8°). Los 54 fixes de los procedimientos SUR tienen posición, salvo 4000FT,
que es un punto de altitud. Los dos primeros criterios de aceptación se cumplen. Quedan revisar la
pantalla «Datos» del simulador radar (tercer criterio), la elevación de ICO (6036 ft, no calza con
Curicó) y la declinación de SER, que ningún punto DME usa.

Falta además la radioayuda **PDH** (VOR/DME Pudahuel, 117,20 MHz), que no está en `fixes`. Según
radarsimchile (ver N-03), las cartas de SCEL la usan como referencia junto con AMB: salidas de la
17R por el R177 PDH, de la 35L y la 35R por el R357 PDH/AMB, y GENPO (D10 PDH) y TEMUS (D22 PDH).
Esa fuente la ubica en 33°24'53"S 70°48'05"W; antes de crearla, el ATC confirma posición,
elevación y declinación con la AIP (AD 2.19 de SCEL).

### N-15 · Callsign radiotelefónico de los operadores

**Etiqueta.** ATC

**Contexto.** La voz del simulador radar dice el indicativo de cada vuelo, y las strips lo imprimen.
Sin el callsign radiotelefónico (designador del Doc 8585 de OACI: «LAN», «SKY») el radar solo puede
deletrear el código OACI del operador. Los 36 operadores de Firestore tienen prefijo, nombre y
país, pero no callsign.

**Alcance.** Campo `telephony` en `operators`, opcional y editable desde `/admin`, que imprimen las
strips de ATCsimS y dice la voz del radar. El campo conserva el nombre `telephony` (decisión del 9
de diciembre de 2026): un `callSign` en `operators` se confundiría con `callsign` de los vuelos.

**Criterios de aceptación.** Los operadores de los vuelos de ejemplo tienen su designador cargado.

**Avance.** El campo está en `/admin` (Operadores › Callsign), en el tipo `Operator` y en
`data/README.md`. Las strips de práctica, prueba e impresión lo muestran junto al código SSR
(`telephonyDesignator` en `core`). Falta cargar los callsigns. Revisión de Firestore del 8 de
diciembre de 2026: los 211 vuelos de ejemplo usan 34 prefijos de indicativo (los otros 47 son
matrículas o indicativos sin prefijo OACI); 30 están en `operators` y 4 no (LAP, QTR, THY y UPS), y
hay que crearlos antes de cargarles el designador. El campo `operator` de `sampleFlights` mezcla
prefijos con nombres («LATAM», «Speedbird», «Yellow (DHL)»): el radar busca el operador por el
prefijo del indicativo, no por ese campo.

Revisión del 11 de diciembre de 2026: 35 de los 37 operadores tienen callsign; les falta a LXP y
MIL. Siguen sin crear LAP, QTR, THY y UPS, y un vuelo nuevo usa un quinto prefijo sin operador:
FAU (FAU551).

Revisión del 17 de diciembre de 2026, con radarsimchile como comparación (ver N-03): los 37
operadores tienen callsign, LXP y MIL incluidos. Siguen sin crear LAP, QTR, THY, UPS y FAU. Esa
fuente trae QTR (QATARI), THY (TURKISH) y UPS (UPS), y otros 11 que no usa ningún vuelo de ejemplo
(ANA, BOV, CES, FBZ, FDX, HAL, JOY, KAL, SIA y SWR; LDE es LADECO, que ya no opera). Sus
designadores sirven de punto de partida, no de fuente: escribe «QUANTAS» y «SWISSAIR», cuando el
Doc 8585 dice QANTAS y SWISS. Callsigns de Firestore que el ATC revisa contra el Doc 8585:

- AFR: «Air France»; el designador es AIRFRANS.
- ARG: «Argentinas»; es ARGENTINA.
- LPE: «LAN Perú»; es LANPERU.
- JAT: «Rock-SMART », con guion y un espacio al final; es ROCKSMART.

### N-21 · Mínima de aproximación según haya salidas en la detección de conflictos

**Etiqueta.** ATC

**Contexto.** El 11 de diciembre de 2026 el ATC cargó en `/admin` las 12 mínimas de aproximación
de `separation`, por pista, SIVIGATS, LVP y «con salidas» (`withDepartures`). La detección de
conflictos (`detectConflicts` en `core`) elige la mínima por pista, SIVIGATS y LVP, pero no mira
`withDepartures`: toma la primera fila que coincide, que es la de sin salidas. En la 17L con
SIVIGATS mide con 5 NM aunque el ejercicio tenga salidas, cuando la mínima es 9 NM (15 y 20 NM con
LVP), así que deja pasar conflictos en los IAF. Se verificó con los datos de Firestore: el ejercicio
guardado da 0 conflictos y, al sumarle dos vuelos a un minuto, marca 10 conflictos en 3 encuentros,
todos medidos con 5 NM. El aviso del informe dice además que «las planillas no las traen», un texto
anterior a N-01.

**Alcance.**

1. Motor: un ejercicio es «con salidas» si tiene algún vuelo por una SID. La mínima de aproximación
   se elige también por `withDepartures`; una fila con `withDepartures` vacío vale para los dos
   casos, y la exacta gana sobre ella.
2. La fuente de la mínima en el informe dice qué fila se usó, con salidas o sin ellas.
3. El aviso de mínimas provisionales nombra su origen real (valores genéricos de OACI) y remite a
   M-06, sin citar las planillas.
4. Pruebas: el mismo par de llegadas sobre un IAF de la 17L con SIVIGATS, con y sin una SID en el
   ejercicio (9 NM y 5 NM).

**Criterios de aceptación.**

- Un ejercicio de la 17L con SIVIGATS y alguna SID mide los IAF con 9 NM; sin SID, con 5 NM.
- El informe dice qué mínima aplicó y si fue con salidas.
- Las pruebas actuales de conflictos pasan sin cambiar sus valores esperados.

**Decisiones pendientes.**

- Si «con salidas» se deduce de los vuelos del ejercicio o lo marca el instructor (puede querer
  medir como si hubiera salidas que no están en el ejercicio).

### N-22 · Sugerencias y errores del ATC en el backlog

**Etiqueta.** ATC

**Contexto.** `/backlog` (N-09, cerrado) solo admite comentarios dentro de un ítem
(`backlogComments`, uno por `itemId`). Lo que el ATC encuentra fuera de un ítem, como un error en
una pantalla o en un dato, o una recomendación sobre cómo se trabaja en la dependencia, no tiene
dónde quedar. Al 11 de diciembre de 2026 la colección no tiene ningún comentario: el ATC trabajó
directamente en `/admin`. El mismo día el usuario pidió una caja para recomendaciones,
sugerencias y errores que se vea en el backlog, también en el del simulador radar (RadarSimSquare
N-14), cuyas reglas de Firestore viven en este repositorio.

**Alcance.**

1. Sección «Sugerencias y errores» en `/backlog`, primera del índice y abierta al entrar. Cada
   entrada lleva su tipo (recomendación, sugerencia o error), elegido al escribirla, y lo muestra
   como etiqueta.
2. `backlogComments` con `itemId: 'general'` para esa sección y un campo `kind`, obligatorio en
   ella y prohibido en los comentarios de ítem. Lo exige `firestore.rules`.
3. Regla de `radarBacklogComments`, con la misma forma, para el backlog del radar.
4. `node tools/backlog-comments.js general` las lista; la skill `backlog` y `AGENTS.md` dicen
   cuándo revisarlas.
5. Pruebas de la agrupación, del tipo y del formulario; la regla, en la prueba del radar contra el
   emulador.

**Criterios de aceptación.**

- Con `firestore.rules` publicado, el ATC deja una entrada de cada tipo desde `/backlog` y se ven
  con su etiqueta, también después de recargar.
- Una entrada general sin tipo y un comentario de ítem con tipo son rechazados por las reglas.
- `node tools/backlog-comments.js general` muestra las entradas con su tipo.

**Avance.** El 11 de diciembre de 2026 quedaron hechos los cinco puntos del alcance: pruebas de la
app y del emulador en verde. El 20 de diciembre las reglas activas coincidían con
`firestore.rules` (skill `firestore-auditoria`), así que ya están publicadas. Ese día el ATC tenía
comentarios en ítems de este backlog y una sugerencia en la sección general del radar, pero
ninguna entrada en la de ATCsimS: falta el primer criterio de aceptación.

El mismo día, a pedido del usuario, cada ítem pasó a llevar la etiqueta ATC o Dev, que `/backlog`
muestra y permite filtrar, para que el ATC vea qué espera una decisión suya. Además, los
comentarios dejados en un ítem antes de pasar a Next (los de M-02 y M-03) siguen al ítem
promovido en `/backlog` y en `tools/backlog-comments.js`, en lugar de quedar como de un ítem
cerrado.

### N-23 (M-12) · Altitudes mínimas de vigilancia y áreas restringidas

**Etiqueta.** ATC

**Contexto.** La alerta de altitud mínima (MSAW) del simulador radar (RadarSimSquare M-04) necesita
las altitudes mínimas de vigilancia por sector, y la de área (APW, su M-05), los polígonos de las
áreas restringidas, peligrosas y prohibidas. `minimumAltitudes` y `airspaces` tienen regla en
`firestore.rules`, pero en la revisión del 17 de diciembre de 2026 están vacías en Firestore y no
tienen tipo de dominio, esquema de `/admin` ni lectura en la aplicación. Las fuentes son la carta
MRVAC SCEL del AIP Chile («Carta de altitudes mínimas de vigilancia ATC», INFO SUP AIP S9, AMDT 86,
3 de diciembre de 2020) y el AIP ENR 5.1. radarsimchile (ver N-03) digitalizó esa carta:

- polígonos de 29 sectores, en NM desde el ARP de SCEL;
- valores de 36 sectores con nombre, 7 de ellos sin polígono (ACONCAGUA, QUINTAY1, QUINTAY2,
  CASABLANCA, TBN, PELDEHUE y PAINE), y 6 valores que en la carta no tienen nombre;
- el polígono de SC-R27, Escuela de Aviación, de GND a 9000 ft.

El usuario lo pasó a Next el 17 de diciembre de 2026, para el MSAW del radar. Los sectores de
control, que también eran parte de M-12, quedan en M-14.

**Alcance.**

1. `minimumAltitudes`: un documento por sector de la carta, con nombre, polígono en grados
   decimales WGS84, altitud mínima en ft y la carta de la que sale (enmienda y fecha). Tipo de
   dominio, `/admin`, lectura y documentación según la skill `nueva-coleccion`.
2. `airspaces`: el modelo de PLAN_MAPA.md §6 (tipo, nombre, polígono, límites inferior y
   superior), con los tipos área restringida, peligrosa y prohibida además de FIR, TMA y CTR.
   Primero, las áreas de ENR 5.1 dentro del TMA Santiago, SC-R27 entre ellas.
3. Edición del polígono en `/admin` como lista de vértices, que no se guarda con menos de tres
   vértices o con una coordenada fuera de rango.
4. Carga inicial con un script que simula por defecto y escribe en producción solo con `--write` y
   confirmación del usuario, sellando `updatedAt` y la fuente de cada polígono.
5. Capa en `/map` con los sectores y las áreas, para que el ATC compare la carga con la carta.
6. Pruebas: validación del polígono, conversión de coordenadas y lectura.

**Criterios de aceptación.**

- Los sectores de la carta MRVAC SCEL vigente están en `minimumAltitudes` con su polígono y su
  altitud, y el ATC los verificó contra la carta en `/map`.
- Las áreas de ENR 5.1 del TMA Santiago están en `airspaces` con sus límites.
- Los dos se editan desde `/admin`, y un polígono inválido no se guarda.
- `data/README.md` documenta la forma de los dos, que es lo que lee el radar.

**Decisiones pendientes.**

- Si la carta MRVAC SCEL de 2020 (AMDT 86) sigue vigente o cuál la reemplaza.
- Cómo se obtienen los polígonos: digitalizados de la carta del AIP o convertidos de radarsimchile
  con permiso de su autor (el repositorio no tiene licencia). Su conversión de NM a grados es
  lat = −33,3942 + y/60 y lon = −70,7856 + x/(60 · cos 33,3942°).
- Cómo se representan los 6 valores sin nombre y el límite exterior de la carta, que en
  radarsimchile no tiene valor numérico (FL100–FL070).
- Si las áreas de ENR 5.1 son solo las del TMA Santiago o las de todo Chile, como el mapa.

**Avance.** El 20 de diciembre de 2026 quedaron hechos los puntos 1, 2, 3, 5 y 6:

- en `core`, los tipos `Airspace` y `MinimumAltitudeSector` y la validación del polígono
  (`polygonIssues`);
- en `/admin`, las dos colecciones, con los vértices en una tabla que se reordena y que no guarda
  un polígono inválido;
- su lectura en la aplicación y las capas «Espacios aéreos» y «Altitudes mínimas» del Mapa, con su
  ficha y rotuladas desde el zoom 7. Un polígono que no se puede dibujar se lista en «Sin ubicar».

Las dos colecciones no tienen archivo en `data/` ni bloque en `tools/upload-firestore.js`
(data/README.md). Falta el punto 4, la carga inicial, que espera las decisiones pendientes, y
después la verificación del ATC contra la carta.

### N-24 (M-02) · Configuración NORTE

**Etiqueta.** ATC

**Contexto.** Hoy solo se pueden armar ejercicios en configuración SUR. En la revisión de
Firestore del 20 de diciembre de 2026:

- los 22 procedimientos son de la 17L (14 SID y 8 STAR); no hay ninguno de la 35L ni de la 35R;
- las pistas 35L y 35R existen con configuración NORTE, y `tma/scel` ya asocia NORTE a esas dos
  pistas;
- de las 9 aproximaciones, 2 son de la 35R (IAC 11, VOR, con IAF PEFOR; IAC 16, RNP, con IAF
  ESKUL) y ninguna de la 35L;
- `separation` tiene 4 mínimas de aproximación de la 35R, todas sin LVP, y ninguna de la 35L;
- los 2 ejercicios guardados son SUR, con la 17L en uso.

En la aplicación, la configuración está fija: el ejercicio nuevo (`scenarios/drafts.ts`) y el
generador (`generator.ts`) escriben SUR, y el editor solo ofrece la 17L y la 17R como pista en
uso. Además, el editor lista todos los procedimientos sin mirar su configuración, y las regiones
de llegada del generador (`originRegions.ts`) solo conocen las STAR de la 17L. Según las planillas
originales, 15 de los 20 escenarios previstos eran NORTE (REQUISITOS.md, riesgo 3). El ATC pidió
pasar el ítem a Next el 20 de diciembre de 2026.

**Alcance.**

1. Datos, a cargo del ATC en `/admin`, que ya admite la configuración NORTE: las SID y STAR de la
   35L y la 35R con sus tramos completos (distancia, distancia restante, niveles y GS), las
   aproximaciones que falten y las mínimas de aproximación de las dos pistas.
2. Editor de ejercicios: selector de configuración. La pista en uso sale de
   `tma.runwaysByConfiguration`, y las listas de SID y STAR muestran solo las de la configuración
   elegida. Al cambiar de configuración, los vuelos que quedan con un procedimiento de la otra se
   señalan para reasignarlos, sin borrarlos.
3. Generador de tráfico: recibe la configuración y elige solo procedimientos de ella. Las regiones
   de llegada incluyen las STAR de NORTE, o las reemplazan las reglas de N-02 si ese ítem se
   cierra antes.
4. Detección de conflictos: los IAF y las mínimas de la pista NORTE en uso. Sin mínima cargada
   para esa pista, los IAF se miden con la separación radar provisional, como hoy en la 17R, y el
   informe lo dice.
5. Pruebas: un ejercicio NORTE con sus horas de paso y su conflicto, y que el editor y el
   generador no mezclen configuraciones.
6. Documentación: la limitación «solo configuración SUR» en `data/README.md` y en
   `docs/REQUISITOS.md` (riesgo 3 y alcance del prototipo).

**Criterios de aceptación.**

- Se arma, se calcula, se imprime y se rinde como prueba un ejercicio NORTE, con la 35L o la 35R
  en uso y llegadas y salidas de esa configuración.
- El editor y el generador no ofrecen procedimientos de la otra configuración.
- Los ejercicios SUR no cambian: las pruebas actuales pasan sin cambiar sus valores esperados.
- Los procedimientos NORTE están cargados en Firestore y el ATC los revisó en `/admin`.

**Decisiones pendientes.**

- Qué significan NORTE y SUR en el ejercicio. Las planillas usan las palabras con dos sentidos:
  configuración de pista (17 o 35) y sector del espacio aéreo (ACC NORTE y ACC SUR)
  (MODELO_DATOS.md, fila 6). Este ítem asume la configuración de pista, que es lo que guarda hoy
  `Scenario.configuration`.
- Qué procedimientos NORTE se cargan y de qué fuente: el AIP (AD 2.24 de SCEL) o la documentación
  de la dependencia. También si se cargan todos de una vez o primero los de una pista.
- Si las 9 esperas actuales sirven en NORTE o faltan otras.
- Si el ejercicio sigue con una sola pista en uso o separa la de llegadas de la de salidas.

### N-25 (M-03) · Viento en el cálculo de la velocidad sobre el suelo

**Etiqueta.** ATC

**Contexto.** La GS de cada tramo sale de la GS de planilla del procedimiento o de la tabla de
performance de la categoría, limitada por el tope de la aeronave (N-06 y N-07), y supone aire en
calma. Ningún ejercicio guarda viento: `Weather` tiene QNH, nivel de transición, VMC, visibilidad,
techo y LVP. REQUISITOS.md lo prevé como «debería» (RF-1.5, y RN-4.3: «GS = tabla ±
componente»), pero quedó fuera del prototipo. Con viento, un mismo ejercicio cambia sus horas de
paso y sus conflictos según el nivel, y el alumno tiene que tenerlo en cuenta en su cálculo. El
ATC pidió pasar el ítem a Next el 20 de diciembre de 2026.

**Alcance.**

1. Modelo: viento por capa de niveles en el ejercicio, con dirección en grados y velocidad en kt
   (por ejemplo, 270/30 entre FL100 y FL200). Es un campo opcional: un ejercicio sin viento se
   calcula como hoy, y los ejercicios guardados se siguen abriendo, también en el simulador radar,
   que importa `scenarios`.
2. Motor: la GS del tramo es la velocidad del perfil, con el tope de N-06 ya aplicado, más o menos
   la componente del viento en el nivel al que se recorre el tramo. El método no cambia: hora de
   entrada + distancia ÷ GS.
3. Editor de ejercicios: carga del viento por capa. El generador de tráfico calcula con el viento
   que indique el instructor, para que los encuentros pedidos sigan siendo los del ejercicio.
4. La strip muestra la componente aplicada en cada tramo (por ejemplo, «÷ 330 kt (300 + 30 de
   cola)»).
5. Pruebas: un tramo con viento de frente y otro de cola, y la invariancia de los ejercicios sin
   viento.
6. Documentación: RF-1.5 y RN-4.3 en `docs/REQUISITOS.md`, la limitación «Sin viento» de
   `data/README.md` y la forma del campo, que es la que lee el radar.

**Criterios de aceptación.**

- Un ejercicio sin viento da las mismas horas de paso que hoy: las pruebas actuales pasan sin
  cambiar sus valores esperados.
- Con viento, la GS de cada tramo cambia según la componente en su nivel, y la strip la muestra.
- Un ejercicio con viento se guarda, se reabre, se imprime y se corrige en la prueba con el mismo
  viento.
- Los ejercicios guardados antes del cambio se abren sin errores.

**Decisiones pendientes.**

- Cómo se calcula la componente. Puede salir del rumbo de cada tramo, que se obtiene de las
  coordenadas de sus fixes (las tienen todos los de los procedimientos SUR, salvo el punto de
  altitud 4000FT). También puede ser una componente de frente o de cola que el instructor da por
  capa, más fácil de reproducir a mano en el ejercicio en papel.
- Si solo cuenta la componente a lo largo del tramo (RN-4.3) o también el viento cruzado, que
  reduce la GS.
- Si la dirección del viento es verdadera, como en el pronóstico de altura, o magnética.
- Cuántas capas tiene un ejercicio y en qué niveles.
- Si la velocidad asignada por instrucción es respecto del aire, y se le aplica el viento, o
  respecto del suelo, como hoy.

### N-26 · Modo clase: strips para enseñar

**Etiqueta.** ATC

**Contexto.** El ATC da sus clases sobre la planilla `01modelo FPV.xlsx`. Cada ejercicio tiene su
enunciado (`EX5`) y su corrida trabajada en clase (`5RUN`), con los mismos vuelos. En la corrida:

- las strips están ordenadas en dos columnas, la del sector en que viene cada vuelo y la del
  siguiente;
- están coloreadas: gris las salidas, amarillo y naranjo las llegadas;
- las horas y los niveles están tachados con líneas dibujadas (73 en `5RUN`) y reescritos al lado;
- hay notas en rojo en el margen, como «PEDIR: PREGUNTAR ESTIMADA, POSICIÓN, NIVEL» o «LÍMITE /
  RUTA / NIVEL».

La aplicación tiene la strip, el motor de instrucciones y los modos Prueba y Práctica, que son
para el alumno. Ninguno deja mover una strip, colorearla ni tachar y reescribir un dato a mano. El
usuario pidió el modo el 20 de diciembre de 2026. El detalle está en
[PLAN_MODO_CLASE.md](PLAN_MODO_CLASE.md).

**Alcance.** Tres etapas (PLAN_MODO_CLASE.md §6). Cada una se revisa con el ATC antes de la
siguiente.

1. **Tablero a mano:**
   - las strips de los dos sectores en dos bahías, que se mueven con mouse o teclado;
   - separadores y color de fondo;
   - tachar y reescribir cualquier casilla, en tinta azul o roja;
   - validar lo que dice el alumno: una hora, un nivel o una velocidad escritos se comparan con
     el cálculo, oculto o a la vista;
   - hora, nivel y velocidad de cada fix con doble clic, como en la ficha de prueba, y casillas
     que aceptan solo su dato;
   - reloj fijo con la posición, el nivel y la GS de cada vuelo a esa hora, que se mueve como una
     strip;
   - hora de entrada cambiada con un clic para la clase, sin tocar el ejercicio del banco;
   - respuestas del alumno que se pliegan cuando ya se revisaron;
   - marcador y notas en el margen;
   - cabecera con QNH, nivel de transición, VMC y frecuencias;
   - deshacer, pantalla completa para proyector y guardado en el equipo.
2. **Ayuda del sistema:** instruir con recálculo, mostrar cómo se calcula una hora y mostrar los
   conflictos cuando el instructor quiera.
3. **Banco y momentos:**
   - guardar la corrida en Firestore para prepararla antes de la clase;
   - momentos para avanzar y retroceder;
   - imprimir y exportar a Excel.
4. Pruebas del modelo de marcas, del orden del tablero y de una marca sobre un fix recalculado.

**Avance de la etapa 1.** El 21 de diciembre de 2026 quedó hecho el tablero en `/training`, abierto
con «Training» desde el editor y el banco. Solo lo ve un instructor o un admin. Tiene:

- las dos bahías, con arrastre nativo, Alt + flechas, separadores y fondos;
- tachar, escribir y marcar cualquier casilla. En hora, nivel, velocidad y SSR lo nuevo tacha lo
  anterior; en el resto se agrega, como la aproximación junto a la ruta;
- la validación en tinta azul, con las horas del sistema ocultas o a la vista. Una respuesta que
  el instructor corrige en rojo conserva su ✗;
- las notas con las cuatro frases de la planilla, la cabecera, deshacer y rehacer, tamaño de
  letra, pantalla completa y guardado en el equipo por ejercicio.

El mismo día, a pedido del usuario:

- la bahía del sector actual pasó a la izquierda, con la strip entera, y a la derecha quedó un
  reloj fijo con flechas. Debajo del reloj van la cabecera y una tabla con la posición de cada
  vuelo a esa hora: el punto, la distancia al siguiente, el nivel (≈ si es interpolado) y la GS.
  El punto se marca en verde en la strip. Lo calcula `positionAt` en core, con el tiempo exacto
  de cada tramo;
- con doble clic sobre un fix se abren las casillas H, N y V de la ficha de prueba. Enter pasa al
  fix siguiente, y el nivel y la velocidad quedan bajo la hora, validados con 100 ft y 10 kt;
- cada casilla acepta solo su dato: cifras en hora, nivel y velocidad, octal en el SSR y
  mayúsculas en indicativos y fixes. La barra avisa cuando una casilla es dato del enunciado y no
  se valida.

En la segunda revisión del usuario, también el 21 de diciembre:

- el reloj quedó del alto de una strip y se mueve por el tablero como una más. La tabla de
  posiciones se pliega;
- un clic en la hora de entrada la cambia para la clase y corre el vuelo entero
  (`withEntryTime` en core, que da lo mismo que calcular otra vez). El ejercicio del banco no
  cambia;
- las casillas rechazan lo que no puede ser, con el motivo: horas como 3520, niveles sobre FL600,
  velocidades fuera de 40 a 700 kt. Lo que solo se aleja del cálculo se escribe y sale con ✗;
- las respuestas de cada strip se pliegan con un botón que dice cuántas coinciden.

El 22 de diciembre, con lo que comentó el ATC:

- la strip del sector siguiente mostraba un solo punto, porque los ejercicios traen como
  transferencia el último fix. Ahora el **puente** es el penúltimo: la strip del sector en que
  viene llega hasta él y la del siguiente muestra el fix anterior, el puente y el siguiente
  (EL220, PUMAR y TEGEB en el ejercicio de ejemplo). Igual en la impresión y en el Excel;
- se escribe en la strip misma: el campo de escritura de la barra se quitó, y el doble clic abre
  cualquier casilla en su lugar, con el filtro y el control de valores de siempre. En rojo, también
  las H, N y V de un fix, como corrección del instructor;
- la ruta pasó a `/training`; `/clase` redirige para no romper los enlaces ya compartidos;
- en Firefox la strip se salía de su bahía y la ruta quedaba en vertical: el ancho de cada columna
  de la strip se calculaba con su texto y no con su base.

El modelo está en `apps/web/src/clase/board.ts`, con sus pruebas en `classBoard.test.ts`; la
posición a una hora, en `packages/core/src/position.ts`. Falta
revisarlo con el ATC en un proyector antes de pasar a la etapa 2.

**Criterios de aceptación.**

- Desde un ejercicio del banco, el instructor reproduce en pantalla una corrida como `2RUN`: orden,
  colores, tachados, valores reescritos y notas.
- Mover, tachar, reescribir y colorear funciona con mouse y teclado, y se puede deshacer.
- Una hora, un nivel o una velocidad escritos en la casilla muestran si coinciden con el cálculo,
  con la tolerancia del modo prueba.
- A una hora fijada en el reloj, el tablero dice dónde debería estar cada vuelo, con su nivel y
  su GS, sin otro método que el de las horas de paso.
- Las marcas no cambian el ejercicio guardado ni el cálculo del motor.
- El ATC lo probó en un proyector y se lee desde el fondo de la sala.

**Decisiones tomadas** (usuario, 21 de diciembre de 2026).

- Se enseña con pocas strips por vuelo: el tablero arranca con dos bahías y el modelo admite más.
- El sistema no recalcula ni el instructor calcula: el alumno dice el valor, el instructor lo
  escribe y el sistema lo valida.
- Las corridas se preparan antes o se arman en clase: las dos.
- Se proyecta con mouse: arrastre nativo del navegador, sin `@dnd-kit` ni trazo libre.
- En pantalla se llama «Training» (usuario, 21 de diciembre de 2026), y desde el 22 la ruta es
  `/training`; el código y los documentos lo llaman modo clase.
- El fix puente es el penúltimo del plan (usuario con el ATC, 22 de diciembre de 2026).

**Decisiones pendientes.**

- Preguntas para el ATC (PLAN_MODO_CLASE.md §7). Mientras no responda, los colores son libres:
  - qué significaba cada color y la barra celeste;
  - qué tacha más y qué abreviaturas usa;
  - qué frases quiere tener listas para el margen;
  - si usa las tablas de postación en clase.

### N-27 (M-11) · Geometría de las esperas

**Etiqueta.** ATC

**Contexto.** El simulador radar va a poder dejar una aeronave en espera (su N-21), y para volar
la espera publicada de un fix necesita su forma. El ATC comentó el 22 de diciembre de 2026 que
varios fixes tienen la espera estandarizada: un circuito a 220 kt, con virajes a la derecha en unos
y a la izquierda en otros.

En Firestore, leído el 22 de diciembre de 2026, hay 9 esperas (DABIT, IVANN, KADAK, MORPA, PADOP,
PEFOR, TBN, TEGEB y UGOLA), todas editadas desde `/admin`. Tienen nivel inferior, superior y MCL,
pero ninguna tiene rumbo de acercamiento, sentido del viraje ni largo del tramo. El AIP no las
describe en texto: cada espera está dibujada en las cartas STAR e IAC de SCEL (AD 2), con esos tres
datos y, en algunas, la velocidad máxima.

radarsimchile (ver N-03) trae la geometría de 7 esperas, que sirven de comparación:

| Espera | Acercamiento | Viraje | Tramo | En `holdings` |
|---|---|---|---|---|
| DABIT | 177° | derecha | 6 NM | sí |
| KADAK | 021° | izquierda | 4 NM | sí |
| MORPA | 177° | derecha | 4 NM | sí |
| TEGEB | 177° | izquierda | 4 NM | sí |
| UGOLA | 177° | derecha | 4 NM | sí |
| SEDPA | 177° | izquierda | 4 NM | no |
| VTN | 175° | derecha | 4 NM | no |

De la base faltan IVANN, PADOP, PEFOR y TBN. Los niveles de radarsimchile no coinciden con los de
la base (KADAK desde 10000 ft contra 14000–16000; MORPA desde 12000 contra 13000–16000). Los de la
base son los del ATC y este ítem no los toca.

Este ítem no bloquea al radar: donde no hay espera publicada, el radar vuela la espera estándar.

**Alcance.**

1. Campos opcionales en `HoldingPattern` (`packages/core/src/types.ts`):
   - `inboundCourseDeg`: rumbo magnético de acercamiento, de 1 a 360;
   - `turn`: `'L'` o `'R'`;
   - `legMinutes`: tiempo de alejamiento, o `legNm` si la espera se publica por distancia;
   - `maxIasKt`: velocidad máxima publicada.

   Son `?:`: una espera sin geometría sigue siendo válida y quiere decir que la base no tiene su
   forma.
2. Los campos en el esquema de `/admin` (`AdminSchema.ts`), con su rango. La definición de la
   colección se actualiza: el radar la usa para volar la espera.
3. Regla de integridad (`integrity.ts`): el rumbo y el viraje van juntos, el tramo no va sin
   ellos, y no van a la vez `legMinutes` y `legNm`. El tramo es opcional: sin él vale el estándar
   por nivel, que es lo que dice una carta que no lo anota.
4. El ATC carga los valores desde las cartas en `/admin`, empezando por las esperas de las STAR
   (DABIT, KADAK, MORPA, UGOLA y TEGEB), y decide si se agregan SEDPA, VTN u otras.
5. `data/README.md` y `docs/MODELO_DATOS.md` describen los campos.
6. Versión nueva de core con el tipo, para que el radar lo use. El tag lo empuja el usuario.

**Criterios de aceptación.**

- En `/admin` se carga y se corrige la geometría de una espera, y el formulario rechaza un rumbo
  fuera de 1–360 o una espera con rumbo y sin viraje.
- Las esperas de las STAR tienen su geometría en Firestore, confirmada por el ATC con la carta.
- core publica el tipo en una versión nueva.

**Avance.** El 22 de diciembre de 2026 quedaron hechos los puntos 1, 2, 3 y 5: los cinco campos en
el tipo y en `/admin` › Esperas, con su rango (acercamiento de 1 a 360, virajes de una lista), la
regla de integridad y la documentación. El simulador radar ya lee esos campos de Firestore y vuela
la espera publicada en cuanto el ATC los cargue (su N-21, en verificación). Falta el punto 4, la
carga desde las cartas, y el 6, la versión de core: el radar no la necesita para volar la espera,
solo para tener el tipo.

**Decisiones.**

- Tramo: los dos campos, como se propuso. Minutos, como lo dice la carta, y NM solo para la espera
  que se publique así. Sin ninguno, el estándar por nivel.
- Velocidad: la de cada carta, cuando la trae; para las demás, la tabla OACI (230 kt hasta
  14000 ft, 240 kt hasta FL200 y 265 kt encima). Lo decidió el usuario el 22 de diciembre de 2026
  para el N-21 del radar.

**Decisiones pendientes.**

- Qué esperas se agregan además de las 9 (SEDPA y VTN están en radarsimchile y no en la base).

**Depende de.** Nada.

---

## Maybe

### M-06 · Mínimas de separación de la dependencia

**Etiqueta.** ATC

Fuera de los IAF, la detección de conflictos mide con los valores genéricos de OACI (Doc 4444):
5 NM de separación radar dentro del TMA, 5 min en ruta y 1000 ft en vertical
(`provisionalMinima.ts`), y el informe los marca como provisionales. Si la dependencia aplica esos
mismos valores, basta con confirmarlo y quitar la marca; si aplica otros, se cargan en la base y se
editan desde `/admin`. El 20 de diciembre de 2026 el ATC comentó que no es necesario, y el usuario
decidió conservar el ítem.

### M-07 · Gestión de cuentas y roles desde la aplicación

**Etiqueta.** Dev

Las cuentas se crean a mano en la consola de Firebase, y el rol (`admin` o `instructor`) se asigna
en su documento de `users`, que las reglas no dejan escribir desde la aplicación. Gestionarlos
desde `/admin` permitiría dar de alta instructores y alumnos sin entrar a la consola.

### M-10 · Ayuda por campo en los formularios de /admin

**Etiqueta.** Dev

La definición de cada colección (N-08) explica la colección completa, pero no cada campo: «MCL»,
«Alcance» o «Fixes donde se exige» siguen sin explicación en el formulario de edición. Una ayuda
breve junto a cada campo reduciría los errores de carga del ATC.

### M-11 · Geometría de las aproximaciones

**Etiqueta.** ATC

Las 9 aproximaciones solo tienen tipo, IAF y DA/MDA. Para que el simulador radar las vuele hacen
falta el curso final, el FAF/FAP, el ángulo de senda y el umbral de cada una. El radar las necesita
para el punto 5 de su N-17. La parte de las esperas pasó a Next como N-27 el 22 de diciembre de
2026.

### M-13 · Curvas de nivel y terreno 3D en el mapa

**Etiqueta.** Dev

Curvas de nivel en pies, calculadas en el navegador desde la elevación del mapa (`relieve.bin`,
plugin `maplibre-contour`, BSD-3), y una vista inclinada con el terreno en 3D. Dan más detalle
cerca del TMA que el relieve actual, de unos 2 km, a cambio de más cálculo en el navegador y de
una carta que ya no se lee en planta.

### M-14 · Sectores de control del TMA

**Etiqueta.** ATC

El traspaso entre sectores del simulador radar (su M-01) necesita los polígonos de los sectores de
control del TMA Santiago y la dependencia a la que pertenece cada uno (`units`). No están en
Firestore, y la fuente la define el ATC: el AIP (ENR 2.1) o la documentación de la dependencia. Se
separó de M-12 al pasar este a Next como N-23, y usa la misma colección `airspaces`. Se promueve
cuando el radar promueva su M-01.
