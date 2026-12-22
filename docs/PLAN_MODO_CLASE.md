# Plan del modo clase: strips para enseñar

Propuesta del 20 de diciembre de 2026, para revisar con el ATC antes de implementar. Ítem del
backlog: N-26. El 21 de diciembre el usuario respondió parte de las preguntas (§7) y pidió empezar
la etapa 1; lo que cambió va en §7 y §8.

## 1. Objetivo

El instructor da la clase con las strips en pantalla, proyectadas, en lugar de la planilla
Excel. Mientras explica, ordena las fichas, las colorea, tacha una hora o un nivel y escribe el
nuevo, y anota en el margen. Es lo que hoy hace a mano en `01modelo FPV.xlsx` al pasar de un
ejercicio a su corrida resuelta.

El modo clase se suma a los dos que ya existen, que son del alumno:

| Modo | Quién lo usa | Quién calcula | Qué se puede hacer |
|---|---|---|---|
| Prueba | El alumno | El alumno | Rellenar la ficha en blanco. El sistema no ayuda. |
| Práctica | El alumno | El sistema | Instruir. El sistema recalcula y muestra los conflictos. |
| **Clase** (nuevo) | El instructor, frente al curso | El alumno, en voz alta. El sistema valida | Mover, colorear, tachar, reescribir y anotar. Escribir lo que dice el alumno y ver si coincide con el cálculo. |

## 2. Cómo se hace hoy en papel

Revisión de `basedatos/01modelo FPV.xlsx` y `basedatos/referencia.jpeg` (inventario en
`basedatos/INVENTARIO.md` §4 y §4b), hecha el 20 de diciembre de 2026.

**Enunciado y corrida.** Cada ejercicio tiene dos hojas: el enunciado (`EX5`, `EX6`) y la corrida
trabajada en clase (`5RUN`, `6RUN`), con los mismos vuelos y los mismos colores. Hay seis
corridas, de `1RUN` a `6RUN`. Lo que agrega la corrida es lo que hizo el instructor: horas y
niveles tachados y reescritos, aproximaciones asignadas y notas.

**Tablero.**

- Dos strips por vuelo, una al lado de la otra: la del sector en que viene y la del siguiente. En
  `2RUN`, LAN715 tiene a la izquierda VULBI → UGOLA por UL322 y a la derecha UGOLA → TEGEB con la
  aproximación Y17L. En `referencia.jpeg` (ACC), LVCTX tiene ANGOD → ANDIX y MUNEP → CHI.
- Una cabecera con la hora (11:32 en `2RUN`, en verde), el QNH (Q1014 HPA, en celeste), el nivel
  de transición (TL110, en naranjo), VMC y las frecuencias (TWR 118,1; 129,7).
- Una barra celeste que separa un grupo de strips del resto.

**Colores de la strip.**

- Gris: las salidas (DGO6, DONTI6A, VTN6, DOMINGO6).
- Amarillo y naranjo: las llegadas. El naranjo parece marcar el grupo que se está secuenciando: en
  `5RUN` son LXP903, CCPVE y LAN775, los tres con una restricción sobre TEGEB (EAT1132,
  TEGEB1127, TEGEB>1122). Hay que confirmarlo con el ATC.
- Celeste en la casilla de ruta: una restricción escrita, como «TEGEB<1132».
- Marcador amarillo sobre un dato, como el indicativo EJERCITOC de `referencia.jpeg`.

**Tachado y reescritura.**

- Los tachados son líneas rectas dibujadas sobre la hoja: 44 en `2RUN` y 73 en `5RUN`. Se tacha
  el nivel o la hora, sin borrarlos, y el valor nuevo se escribe al lado o debajo.
- En papel, la hora se escribe con la hora en grande y los minutos como exponente. La revisada va
  debajo de la estimada (11²¹ sobre 20).

**Lo que escribe el instructor, en rojo.**

- En la strip: la aproximación asignada (IY17L, Y17L) o un nivel (5000).
- En el margen, notas para el alumno: «PEDIR: PREGUNTAR ESTIMADA, POSICIÓN, NIVEL», «NOTIFIQUE:
  DEJANDO», «LÍMITE / RUTA / NIVEL» y «VELOCI / AJUSTAR».

**Material de referencia.** Cada hoja de ejercicio trae imágenes de las tablas de postación del
punto de transferencia (EROLO–ANDIX, PANEX): la distancia de cada fix y los minutos a 240, 300,
360, 420 y 480 kt.

## 3. Qué ya existe en la aplicación

| Pieza | Dónde | Sirve para |
|---|---|---|
| Strip por sector, APP o ACC, del fix de entrada al de transferencia | `FlightProgressStrip.tsx`, `stripData.ts` | Las dos strips de cada vuelo |
| Hora impresa, a mano o tachada; nivel tachado; marcador | `StripPrimitives.tsx` | Dibujar las marcas |
| Instrucciones con recálculo: nivel, velocidad, vector, directo, espera y transferencia. La estimada original queda tachada y la revisada en azul | `core` (`applyInstruction`), `InstructionPanel.tsx` | Cambiar una variable y que el sistema reescriba |
| Cómo se llega a cada hora («VTN 1132 + 16,2 NM ÷ 240 kt = 4,0 min → 1136») | `fixDetail` en `FlightProgressStrip.tsx` | Mostrar el cálculo en clase |
| Banco de ejercicios y enlace con el ejercicio | `scenarios` en Firestore, `#/exercise?e=…` | Abrir la clase desde un ejercicio |
| Impresión y Excel | `/print`, `printWorkbook.ts` | Imprimir la corrida |

Falta todo lo propio de la clase: reordenar strips, tachar y reescribir cualquier casilla a mano,
colorear, anotar, la cabecera del tablero y guardar lo hecho.

## 4. Propuesta

### 4.1 Dónde vive

Un botón **Training** en el editor y en el banco de ejercicios abre el tablero en una pestaña
nueva, a pantalla completa. Lo usa solo un instructor o un admin: el alumno no lo ve, y el
ejercicio guardado no cambia.

### 4.2 El tablero

- **Reloj:** fijo, no corre solo. El instructor lo pone a la hora de la que habla («son las
  11:32») con flechas para la hora y los minutos, ±5 min o el teclado, y vuelve a la hora de inicio
  con un botón (pedido del usuario, 21 de diciembre). Debajo, una tabla dice dónde debería estar
  cada vuelo a esa hora: sobre qué punto o entre cuáles, cuánto le falta al siguiente, su nivel y
  su GS. En la strip se marca en verde ese punto. Sale del mismo cálculo de las horas de paso
  (`positionAt` en core): la hora de cada punto se reconstruye desde la entrada con el tiempo
  exacto de cada tramo. El nivel entre dos puntos es interpolado y se muestra con «≈». Con el
  cálculo oculto, la tabla y la marca verde también se ocultan. El reloj es del alto de una strip,
  se mueve por el tablero como una más (asa o Alt + flechas) y la tabla se pliega cuando ya se
  revisó (pedido del usuario, 21 de diciembre).
- **Hora de entrada de la clase:** un clic sobre la hora de entrada de una strip, que es dato del
  enunciado, la cambia para esta corrida. El vuelo entero se corre los mismos minutos, en las dos
  bahías, y la validación y el reloj siguen la hora nueva. Correr la entrada da lo mismo que
  calcular otra vez (`withEntryTime` en core, probado contra el cálculo). El ejercicio del banco
  no cambia, y la strip marca con una raya roja que la hora no es la del ejercicio.
- **Cabecera:** el QNH, el nivel de transición, VMC o IMC y las frecuencias, junto al reloj. Sale
  del ejercicio, y el instructor la cambia durante la clase.
- **Bahías:** dos columnas, como la planilla. A la izquierda, la strip del sector en que viene
  cada vuelo, hasta el fix puente (§8). A la derecha, debajo del reloj, la del sector siguiente:
  el fix anterior al puente, el puente y el siguiente.
  Se puede mostrar solo una. El modelo admite más bahías, una por sector, aunque en clase se usan
  pocas.
- **Mover:** cada strip se arrastra con el mouse dentro de su bahía o a la otra. Con teclado, se
  elige la strip y se mueve con Alt + flechas.
- **Separadores:** barras de color que se insertan y se mueven como una strip, para agrupar.
- **Para proyector:** tamaño de letra ajustable y colores de papel, que no cambian con el tema
  claro u oscuro.

### 4.3 Marcas a mano

Todo se escribe en la strip misma, nunca en un campo aparte: un clic elige la casilla y la
barra ofrece tachar, marcar y la tinta; el doble clic (o Enter sobre la casilla elegida) la abre
para escribir ahí.

- **Tachar.** El valor queda visible, cruzado, como en papel.
- **Escribir (doble clic).** Una hora, un nivel, una velocidad, un fix o un texto libre, en la
  casilla misma y en la tinta elegida. Enter o salir guardan; Escape cierra sin escribir. En la hora, el nivel,
  la velocidad y el código SSR, el valor anterior queda tachado solo. En el resto lo escrito se
  agrega, como la aproximación junto a la ruta. Cada casilla acepta solo lo que pide: cifras en la
  hora (hasta cuatro), el nivel y la velocidad; del 0 al 7 en el código SSR; mayúsculas sin
  símbolos en el indicativo, los aeródromos y los fixes. Lo mismo el QNH y el TL de la cabecera.
  Además, lo que no puede ser no se escribe: una hora como 3520, un nivel sobre FL600 o bajo
  500 ft, una velocidad fuera de 40 a 700 kt, un SSR sin sus cuatro cifras. Casi siempre es un
  error de tipeo, y se dice el motivo. Lo que se aleja del cálculo sí se escribe y sale con ✗:
  el error del alumno es parte de la clase.
- **Hora, nivel y velocidad de un fix (doble clic).** Abre sobre el fix las tres casillas H, N y V
  de la ficha de prueba. Enter guarda y pasa al fix siguiente de la strip; Escape cierra sin
  guardar. Lo escrito queda en azul bajo la hora del fix, en una fila N y otra V, cada uno con su
  validación. Las tres se deshacen juntas.
- **Plegar las respuestas.** Junto a cada strip con respuestas del alumno, un botón dice cuántas
  coinciden y cuántas no (✓2 ✗1) y las pliega cuando ya se revisaron: la strip vuelve a verse como
  la original. Lo del instructor, en rojo, queda a la vista.
- **Color de la tinta:** azul de lápiz, lo que dice el alumno y se valida, o rojo del instructor,
  que no se valida.
- **Marcador** sobre la casilla.

Además:

- **Color de fondo** de la strip: gris, amarillo, naranjo y los que pida el ATC.
- **Notas en el margen**, con las frases de la planilla listas para elegir («PEDIR: PREGUNTAR
  ESTIMADA, POSICIÓN, NIVEL», «LÍMITE / RUTA / NIVEL»…) o con texto libre.
- **Deshacer y rehacer** (Ctrl + Z), y quitar una marca.

Las marcas son una capa sobre la strip calculada. No cambian el cálculo ni el ejercicio.

### 4.4 Con ayuda del sistema

- **Validar lo que dice el alumno.** Es el centro del modo (respuesta del 21 de diciembre). El
  alumno calcula en voz alta y el instructor escribe su respuesta en la casilla: la hora, el nivel
  o la velocidad de un fix, o el nivel de entrada. El sistema la compara con su cálculo, con la
  misma tolerancia del modo prueba (1 min, 100 ft, 10 kt), y marca si coincide o por cuánto se
  desvía. El cálculo se puede ocultar mientras el curso calcula y mostrar al corregir. Lo que es
  dato del enunciado (el punto de entrada, la TAS del plan) se escribe, pero no se valida, y la
  barra lo dice. Entra en la etapa 1.
- **Instruir.** El instructor da una instrucción y el motor recalcula, como en Práctica: tacha las
  estimadas que cambian y escribe las nuevas. Las marcas a mano se conservan, y la validación
  compara contra la hora recalculada.
- **Mostrar el cálculo** de una hora, con el detalle que ya tiene la strip, para explicarlo en
  voz alta.
- **Conflictos.** Se muestran cuando el instructor quiere que el curso los vea.

### 4.5 Guardar y repetir la clase

- El tablero se guarda solo en el equipo mientras se trabaja: orden, colores, marcas, notas y
  hora.
- Con **Guardar en el banco**, el instructor prepara la corrida en su casa y la abre en la sala.
- **Momentos:** fotos del tablero a una hora (11:32, 11:39) para avanzar y retroceder durante la
  clase, como las hojas `RUN`.
- **Imprimir o exportar a Excel** el tablero tal como quedó.

### 4.6 Fuera de este plan

Se registran aparte si el ATC los pide:

- trazo libre con lápiz sobre la strip;
- que los alumnos vean el tablero en sus equipos, en vivo;
- las tablas de postación como panel de referencia, que no están en Firestore.

## 5. Modelo de datos

El tablero es una capa sobre el ejercicio, no una copia. Cada marca apunta a la casilla por el
fix y el dato, no por su posición: si una instrucción recalcula el vuelo, la marca sigue en su
fix. Si el fix desaparece (un directo), la marca se lista aparte y no se pierde.

```ts
interface ClassBoard {
  readonly id: string;
  readonly scenarioId: string;
  readonly clock: UtcMinutes;
  readonly header: { qnhHpa: number; transitionLevel: string; vmc: boolean; frequencies: string[] };
  /** Cada bahía, con sus strips y separadores en el orden del tablero. */
  readonly bays: readonly { id: string; items: readonly BoardItem[] }[];
  /** Color de fondo de cada strip, por su clave (vuelo + sector). */
  readonly stripFill: Readonly<Record<string, StripFill>>;
  /** En el orden en que se hicieron: permite deshacer y repetir. */
  readonly marks: readonly Mark[];
  readonly notes: readonly Note[];
  /** Etapa 2: instrucciones aplicadas por el motor. */
  readonly instructions: readonly Instruction[];
}

type BoardItem =
  | { kind: 'strip'; flightId: string; sector: 'current' | 'next' }
  | { kind: 'separator'; id: string; color: SeparatorColor; label?: string };

interface Mark {
  readonly stripKey: string;
  /** El dato: nivel, velocidad, ruta, indicativo… o la hora o el nombre de un fix. */
  readonly cell: { field: StripField; fix?: string };
  readonly op: 'strike' | 'write' | 'highlight';
  readonly value?: string;
  readonly ink: 'pen' | 'red';
  readonly at: number;
}
```

Si se guarda en el banco, va en una colección nueva (por ejemplo `classBoards`), que lee y
escribe un instructor. `scenarios` no cambia: la importa el simulador radar.

## 6. Etapas

Cada etapa se revisa con el ATC antes de empezar la siguiente. La etapa 1 está hecha desde el 21
de diciembre de 2026 (ver el avance en N-26) y espera esa revisión.

1. **Tablero a mano:**
   - strips de los dos sectores en dos bahías;
   - mover y separar;
   - color de fondo;
   - tachar y reescribir;
   - validar lo que se escribe contra el cálculo, con el cálculo oculto o a la vista;
   - hora, nivel y velocidad de cada fix con doble clic, y casillas que aceptan solo su dato;
   - reloj fijo, que se mueve como una strip, con la posición, el nivel y la GS de cada vuelo a
     esa hora;
   - hora de entrada cambiada con un clic para la clase, sin tocar el ejercicio;
   - casillas que rechazan lo que no puede ser, y respuestas plegables;
   - marcador y notas;
   - cabecera;
   - deshacer;
   - pantalla completa;
   - guardado en el equipo.
2. **Ayuda del sistema:** instruir con recálculo, mostrar el cálculo y conflictos a pedido.
3. **Banco y momentos:** guardar la corrida en Firestore, momentos, imprimir y Excel.

## 7. Preguntas para el ATC

Siguen abiertas:

1. Qué significaban en sus clases el gris, el amarillo, el naranjo, el verde y el celeste, y qué
   separa la barra celeste del tablero. Mientras tanto, los colores son libres y sin significado
   fijo.
2. Qué tacha y reescribe más: horas, niveles, velocidades, ruta, EAT o aproximación. También qué
   abreviaturas usa en la strip (por ejemplo, «SD» en la salida de OGRO en `2RUN`).
3. Qué frases quiere tener listas para el margen, además de las cuatro de la planilla.
4. Si usa las tablas de postación en clase.

Respondidas por el usuario el 21 de diciembre de 2026:

| Pregunta | Respuesta | Efecto |
|---|---|---|
| Strips por vuelo | Pueden ser más de dos, una por sector, pero se enseña con pocas. | El modelo admite N bahías. El tablero arranca con dos. |
| Recalcular o calcular en voz alta | Ninguna de las dos: el instructor escribe lo que dice el alumno y el sistema valida. | La validación entra en la etapa 1 (§4.4). |
| Preparar la corrida o hacerla en vivo | Las dos: preparar ejemplos o armarlos en clase. | Guardado en el equipo en la etapa 1. En el banco, en la etapa 3. |
| Con qué proyecta | Pantalla con mouse. | Arrastre nativo del navegador, sin librería. No hace falta el trazo libre. |

## 8. Decisiones de desarrollo

- **Nombre y ruta:** «Training», en `/training`, abierta desde el editor y el banco. `/clase`, la
  dirección anterior, redirige con el ejercicio del enlace.
- **Fix puente:** el penúltimo del plan (usuario con el ATC, 22 de diciembre de 2026). La strip
  del sector en que viene llega hasta él; la del siguiente muestra el fix anterior, el puente y el
  siguiente. Los ejercicios guardados traen como transferencia el último fix, que era el valor por
  defecto, y se leen así; un fix de transferencia anterior, elegido con una instrucción, se
  respeta (`bridgeFix` en `stripData.ts`, que usan también la impresión y el Excel).
- **Arrastrar y soltar:** el arrastre nativo del navegador (HTML5), porque se proyecta con mouse.
  No suma dependencias. Con teclado, Alt + ↑ / ↓ dentro de la bahía y Alt + ← / → entre bahías.
  Si más adelante se usa una pantalla táctil, se evalúa `@dnd-kit` (MIT). La vista se carga bajo
  demanda, como el mapa, así que no pesa en la carga inicial.
- **Colección y reglas:** la colección del banco de corridas y su regla en `firestore.rules`, en la
  etapa 3.

## 9. Riesgos

| Riesgo | Mitigación |
|---|---|
| Terminar en una herramienta de dibujo | Marcas estructuradas primero. El trazo libre, solo si el ATC lo necesita. |
| Una marca a mano queda sobre un dato que el motor recalculó | La marca va por fix y dato, no por posición. Si el fix desaparece, se lista aparte. |
| No se lee desde el fondo de la sala | Tamaño ajustable y colores de papel. Prueba con el ATC en un proyector real en la etapa 1. |
| Se proyecta con una pantalla táctil | Hoy es con mouse. Las strips también se mueven con botones y teclado, y se evalúa `@dnd-kit` si cambia. |
| La validación da por mala una respuesta razonable | Misma tolerancia que el modo prueba. El veredicto es una marca chica que el instructor puede quitar. |

## 10. Pruebas

- **Del modelo:** aplicar, deshacer y repetir marcas; mover strips y separadores; guardar y
  leer el tablero.
- **De la strip con marcas:** el valor tachado sigue visible y el nuevo se ve en su tinta.
- **Marca sobre un fix recalculado:** después de una instrucción, la marca sigue en su fix.
- **Con el ATC:** reproducir `2RUN` desde su ejercicio.
