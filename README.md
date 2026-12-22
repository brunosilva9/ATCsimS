# ATCsimS

Simulador didáctico de ejercicios de control de tránsito aéreo para el **TMA Santiago (SCEL)**,
posiciones APP y ACC. Reemplaza el ejercicio de papel que hoy prepara el instructor a mano:
las fichas de progreso de vuelo, la planilla de horas de paso y la corrección.

Prototipo. Corre entero en el navegador y se publica como sitio estático, sin servidor propio.
Hay login (Firebase Auth, para restringir quién entra) y en Firestore viven la base de
navegación y el banco de ejercicios de los instructores, así que la primera carga de cada sesión
sí pasa por la red. El trabajo del alumno (sus entregas) no sale de su equipo: viaja como
archivo.

## Empezar

```bash
npm install
npm run dev -w @atcsims/web     # http://localhost:5173
```

Otros comandos:

```bash
npm test              # 198 pruebas: el motor contra los números de las planillas
npm run typecheck     # TypeScript estricto en los tres paquetes
npm run data:build    # reimporta data/*.json desde basedatos/
npm run data:validate # comprueba la integridad de la base
npm run data:sqlite   # exporta data/*.json a SQLite, para explorarla con SQL (Node 22+)
npm run data:firestore # sube data/*.json a Firestore — OJO, pisa lo editado desde /admin (ver data/README.md)
```

## Acceso

La app pide login (Firebase Auth, email y contraseña) antes de mostrar cualquier pantalla.

No hay pantalla de registro propia: las cuentas se crean a mano desde **Consola Firebase >
Authentication > Users > Add user**, con el proveedor **Email/Password** habilitado en
**Authentication > Sign-in method**. Para desarrollar localmente hace falta copiar
`apps/web/.env.example` a `apps/web/.env.local` con la config del proyecto (ver el comentario del
propio archivo).

Adentro, el **rol** sigue siendo mayormente una elección de vista libre (ver "Cómo se usa" abajo)
— con una excepción: `/admin`, donde el instructor edita la base de navegación entera, sí exige un
rol real (`admin`) guardado en la colección `users` de Firestore, y sin ese rol la app ni siquiera
muestra el link. Lo mismo el banco de ejercicios (`/scenarios`): es compartido entre
instructores y lo ven solo las cuentas con rol `instructor` o `admin`, para que el alumno no
conozca la prueba antes. No hay pantalla para asignar roles todavía: se crean a mano en Firestore
(colección `users`, doc ID = el uid de la cuenta, `{ "role": "admin" }` o
`{ "role": "instructor" }`) — el detalle está en [`data/README.md`](data/README.md) y las reglas de
Firestore, en [`firestore.rules`](firestore.rules).

## Cómo se usa

| Vista | Rol | Qué hace |
|---|---|---|
| `/scenarios` | Instructor | Banco de ejercicios compartido entre instructores (Firestore) |
| `/scenarios/:id` | Instructor | Armar el ejercicio y ver los conflictos que genera |
| `/exercise` | Alumno | Trabajar el ejercicio, en práctica o en prueba |
| `/runs` | Instructor | Cargar la entrega del alumno y corregirla |
| `/navdata` | Ambos | Qué se importó de las planillas. Fuera del menú; se retira en N-01 |
| `/map` | Todos | Aeródromos, aerovías y fixes sobre el mapa, con lo que le falta a cada uno (N-05) |
| `/print` | Ambos | Las strips en A4 apaisado para escribir encima, o en Excel |
| `/training` | Instructor | Training: la clase con las strips proyectadas: ordenarlas, tacharlas y validar lo que dice el alumno (N-26). `/clase`, la dirección anterior, redirige aquí |
| `/admin` | Admin | Editar toda la base de navegación, directo en Firestore, y exportarla a Excel |
| `/backlog` | Admin | El backlog del proyecto y los comentarios del ATC en cada ítem |

### Dos modos, y son lo contrario el uno del otro

Lo elige el instructor al armar el ejercicio, y viaja dentro del enlace. Un ejercicio nuevo nace
en prueba; los que se guardaron sin modo siguen siendo práctica.

**Práctica.** El sistema calcula las horas y las va corrigiendo solo. El alumno separa el
tráfico y ve los conflictos aparecer y desaparecer con cada instrucción. Se practica el criterio.

**Prueba.** El alumno calcula a mano la hora de paso, el nivel y la velocidad de cada punto, y
el sistema **no le dice nada**: no hay conflictos marcados, no hay marcas en el diagrama, no hay
casillas que cambien de color. Lo único que devuelve la pantalla es su propio trabajo — el
diagrama se dibuja con sus horas, acertadas o no. Corrige el profesor, al abrir la entrega.
Opcionalmente el alumno también anota las instrucciones que daría, pero **no se aplican**:
recalcular sería resolverle la prueba.

Al corregir, la tolerancia por defecto es ±1 min en la hora (RNF-1), ±100 ft en el nivel y
±10 kt en la velocidad. Una casilla en blanco se cuenta aparte y **no es un error**. Y los
puntos cuya referencia no sale directa de las planillas —un nivel interpolado entre dos
restricciones, un vuelo que arrastra un supuesto del motor— van marcados: el sistema no da por
mala una respuesta contra un número que se inventó él.

### Generar el tráfico

En el editor hay un generador. Se le pide el número de llegadas, de salidas y de **encuentros**,
opcionalmente sobre qué punto y con qué geometría, y sortea tráfico hasta dar con un ejercicio que
cumpla. No inventa ninguna regla: quien dice que dos vuelos están en conflicto es el mismo
`detectConflicts` que usa el resto de la aplicación, con las mismas mínimas y los mismos avisos.

Un **encuentro** es un par de vuelos que hay que separar, no una fila del informe. Dos llegadas
demasiado juntas por la misma STAR pierden la separación sobre cada punto que comparten —seis
filas— pero es un solo problema y se resuelve con una instrucción. El instructor cuenta problemas,
así que el generador también.

El sorteo es **determinista y lleva semilla**. La misma semilla da el mismo ejercicio hoy y en seis
meses, así que el banco guarda la semilla y no el resultado, igual que guarda la receta y no los
números. Y cambiar solo la semilla produce otra versión del mismo ejercicio: es como se le da una
prueba distinta a cada alumno de un curso sin volver a armarla.

Lo que el generador **no** sabe es si el encuentro que salió vale la pena enseñarlo. Eso sale del
catálogo de conflictos tipo, la hoja `07_CONFLICTOS`, que está vacía (ver
[`docs/MODELO_DATOS.md`](docs/MODELO_DATOS.md) §3.5). Mientras siga vacía, lo que entrega es un
borrador con el número de encuentros pedido, y hay que revisarlo antes de darlo.

### Cómo viaja un ejercicio

Sin servidor, un ejercicio viaja de dos formas: **por enlace** (el escenario va comprimido en el
hash de la URL) o **por archivo `.json`**. La entrega del alumno no es un resultado: en práctica
es su lista de instrucciones con la hora de cada una, que el instructor vuelve a aplicar desde
cero; en prueba, lo que escribió en cada casilla.

Para probarlo uno mismo sin repartir nada, el editor tiene **«Probar aquí»**: abre el ejercicio
en una pestaña nueva de la misma app, en el modo que tenga puesto, sin copiar ningún enlace.

Y para comprobar un ejercicio antes de darlo —o corregirlo sin esperar ninguna entrega— el
editor también tiene, al final, **«Clave»**: la solución que calcula el motor, en las mismas
fichas de progreso de siempre. Es la única pantalla que la muestra sin haber recibido nada del
alumno, y solo la ve el instructor.

### Training

**«Training»**, en el editor y en el banco, abre en una pestaña nueva el tablero para proyectar
(etapa 1 de [`docs/PLAN_MODO_CLASE.md`](docs/PLAN_MODO_CLASE.md)). Reemplaza a la planilla en que
el instructor trabaja la corrida frente al curso:

- a la izquierda, la strip del sector en que viene cada vuelo, hasta el **fix puente** (el
  penúltimo del plan, como UGOLA en `2RUN`); a la derecha, un **reloj** fijo y, debajo, la del
  sector siguiente: el fix anterior al puente, el puente y el siguiente. Las strips se ordenan
  arrastrándolas por su asa o con Alt + flechas, con separadores y color de fondo;
- el reloj se pone con flechas a la hora de la que se habla, y una tabla plegable dice dónde
  debería estar cada vuelo a esa hora, con su nivel y su GS. En la strip, ese punto se marca en
  verde. El reloj se mueve por el tablero como una strip;
- **un clic** en la hora de entrada de una strip la cambia para la clase: el vuelo entero se
  corre y el ejercicio del banco no cambia;
- todo se escribe en la strip misma: **doble clic** en una casilla (o Enter si ya está elegida)
  la abre ahí, y acepta solo su dato (cifras en una hora o una velocidad). Lo que no puede ser,
  como las 3520 o 999 kt, no se escribe. Sobre un fix se abren sus casillas H, N y V, como en la
  ficha de prueba, y Enter pasa al fix siguiente. Un clic elige la casilla para tacharla o
  marcarla. Lo escrito en **azul** es lo que dice el alumno: si es una hora, un nivel o una
  velocidad que calcula el motor, la casilla muestra si coincide, con la tolerancia de la prueba.
  Lo escrito en **rojo** es del instructor y no se valida. Las respuestas de una strip se pliegan
  cuando ya se revisaron;
- el cálculo del sistema se oculta mientras el curso calcula y se muestra para corregir;
- notas en el margen, cabecera de la corrida, deshacer, tamaño de letra y pantalla completa.

El tablero se guarda en el equipo, por ejercicio, así que se puede preparar antes de la clase. No
cambia el ejercicio del banco ni el cálculo del motor.

### Imprimir

`/print` también respeta el modo: en **práctica** imprime la strip ya resuelta, en dos tandas
(APP y ACC), partidas en el fix puente como en Training; en **prueba** imprime la ficha **en blanco** —sin ninguna hora
puesta— para que el alumno la trabaje a mano en papel, exactamente como en pantalla.

Ahí mismo hay una casilla, apagada por defecto, **«Incluir la clave»**: si se marca, el mismo
trabajo de impresión agrega después la solución completa, en una hoja aparte con un aviso en
rojo — para la copia del instructor, no para repartir junto con la ficha en blanco.

También imprime el **diagrama tiempo × punto** (en práctica siempre; en prueba, solo dentro de
la clave, porque el diagrama sale con las horas correctas y eso ya es la respuesta). El papel no
tiene scroll, así que se corta en hojas de 45 minutos cada una — lo que entra en una A4 apaisada
— y sigue en la hoja siguiente sin perder el hilo.

Se llega a `/print` desde el editor de un ejercicio (**«Imprimir»**) o directo desde el banco
(**Ejercicios → Imprimir**, sin abrir cada uno).

**«Descargar Excel»** baja lo mismo en un `.xlsx`, una hoja por bloque (strips APP, sector
siguiente y diagrama; en prueba, la ficha en blanco y, si se marcó, la clave), cada una en A4
apaisada y ajustada al ancho de la página. En prueba sin la clave, el libro no trae las horas
resueltas.

### Exportar la base

En `/admin`, **«Exportar la base a Excel»** descarga la base de navegación completa: una hoja por
colección y una fila por documento, tal como está en Firestore (incluidos los opcionales vacíos y
los campos que el formulario no muestra). La primera fila es el nombre del campo y la segunda su
rótulo en `/admin`; las listas simples van separadas por comas y lo estructurado, como JSON.
Exportar solo lee: no cambia ningún documento.

## Estructura

```
basedatos/     Las 16 planillas de ATC. Fuera del repo salvo el inventario y la foto de
               referencia; ver basedatos/INVENTARIO.md
tools/         Importador sin dependencias de .xlsx -> data/*.json, y el validador
data/          La base de navegación en JSON. Generada, no editable a mano
packages/core  El dominio: tipos, motor de horas de paso, perfil vertical, instrucciones,
               conflictos. Sin dependencias y sin saber que existe React. Se publica como
               @brunosilva9/atcsims-core (ver Paquetes en GitHub Packages)
packages/navdata  Carga y sanea data/*.json. Se publica como @brunosilva9/atcsims-navdata
apps/web       Vite + React + TypeScript. Lo único que se despliega. Lee la base de un espejo
               en Firestore (apps/web/src/state/navdata.ts), no de data/*.json directamente
docs/          Modelo de datos y requisitos, escritos para discutirlos con ATC
```

## La regla que gobierna el proyecto

**Los números salen de las planillas o no salen.** Cuando un dato falta, el motor se niega a
calcular y dice por qué, en vez de rellenar el hueco con una deducción que produzca horas que
parecen válidas. Lo mismo con lo que sí hay que suponer: se declara en el resultado y la interfaz
lo muestra.

**Única excepción, deliberada:** desde `/admin`, un usuario con rol `admin` puede agregar o
cambiar datos directo en Firestore —un avión, un vuelo de ejemplo, un fix— sin pasar por el Excel.
Antes de guardar en las 6 colecciones de las que depende el motor (fixes, procedimientos,
aerovías, esperas, performance, espaciamiento) se comprueba que el cambio no rompa un cálculo —
ver `packages/core/src/integrity.ts` y [`data/README.md`](data/README.md). La colección
`aerodromes` (origen/destino elegibles al armar un vuelo) es la misma excepción llevada un paso
más allá: no viene de ninguna planilla, ni siquiera como semilla — son solo los códigos OACI ya
usados en `sample-flights.json`, sin nombre hasta que alguien lo confirme.

Hay tres sitios donde eso es visible y conviene conocerlos antes de tocar nada:

- [`packages/navdata/src/sanitize.ts`](packages/navdata/src/sanitize.ts) — lo que se excluye a
  propósito, con el punto del informe a ATC que lo resolverá. Vacío por ahora: la última exclusión
  (`ASIMO7D`, le faltaba una distancia) se corrigió a mano — ver `_manualFix` en
  `data/procedures.json` y el punto 1 de [`data/README.md`](data/README.md#defectos-encontrados-en-las-planillas).
- [`packages/core/src/provisionalMinima.ts`](packages/core/src/provisionalMinima.ts) — las
  mínimas de separación en ruta, que **no son datos de la dependencia**. Ningún informe de
  conflictos se declara limpio sin decir con qué se midió.
- [`data/README.md`](data/README.md) — el contrato de los JSON, los defectos encontrados en las
  planillas y los dos datos que no están en ninguna.

Si un dato está mal, se corrige **en el Excel** y se reimporta. Así la planilla sigue siendo la
fuente de verdad y el instructor no tiene que aprender JSON.

## Convenciones

- **Código, identificadores y claves de JSON en inglés.** Comentarios y textos de interfaz en
  español. La terminología aeronáutica se respeta tal cual: `fix`, `STAR`, `SID`, `IAC`,
  `holding`, `MCL`, `SSR`, `TAS`, `GS`, `ETO`, `FL`.
- Distancias en NM, altitudes en pies, velocidades en nudos, tiempos en minutos.
- Las horas se guardan como minutos desde medianoche UTC; `HHMM` es solo cómo se escriben.
- Se acumulan sin redondear y se redondean únicamente al mostrarlas, para que una instrucción
  encadenada no arrastre error.

## Publicar

Cada push a `main` o `master` dispara [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml),
que valida la base, comprueba tipos, corre las pruebas y solo entonces publica en GitHub Pages.
Si el motor deja de reproducir los tiempos de las planillas, no se publica nada.

Para activarlo la primera vez: en **Settings › Pages**, poner *Source* en **GitHub Actions**.

Los assets se construyen con rutas relativas, así que el sitio funciona igual bajo
`/ATCsimS/` que en la raíz de un dominio, sin configurar nada.

### Avisos de seguridad aceptados

`npm audit` reporta la cadena de `@grpc/grpc-js` (alto), que trae `firebase` a través de
`@firebase/firestore`: este lo fija en `~1.9.0` hasta `firebase` 13.4.0, la última versión, y la
corrección está en 1.13.6. Se acepta porque gRPC no entra en el bundle del navegador (Firestore usa
WebChannel) y los dos avisos son del lado servidor: certificados en `getAuthContext` y mensajes de
error de los handlers. Se revisa cuando `firebase` suba la versión (N-17, cerrado el 8 de diciembre
de 2026). Cualquier otro aviso se corrige: `npm audit` no debería reportar nada más.

## Paquetes en GitHub Packages

El motor y la base de navegación se publican en GitHub Packages para reutilizarlos desde otros
repositorios, como un simulador de radar:

| Paquete | Contenido |
|---|---|
| `@brunosilva9/atcsims-core` | `packages/core`: tipos, motor de horas de paso, perfil vertical, conflictos, instrucciones, generador y examen. |
| `@brunosilva9/atcsims-navdata` | `packages/navdata`: la base de `data/*.json`, tipada y saneada, incluida dentro del paquete. Depende de la misma versión de core. |

Se publican como JavaScript ESM con sus declaraciones de TypeScript. **Visibilidad:** cada paquete
queda vinculado a este repositorio y hereda su visibilidad, así que mientras el repositorio sea
público, los paquetes también lo son. Aun así, instalar desde GitHub Packages pide un token.

En este repositorio no hace falta compilarlos: la app y sus pruebas los resuelven a `src` con los
alias de Vite y los `paths` de TypeScript. `npm run build:packages` genera `dist/` solo para
revisar lo que se publicaría.

### Publicar una versión

Los dos paquetes van siempre con la misma versión:

```bash
npm run release:packages -- 0.2.0     # versión, lockfile, commit y tag packages-v0.2.0
git push origin main packages-v0.2.0
```

El tag dispara [`.github/workflows/publish-packages.yml`](.github/workflows/publish-packages.yml),
que valida la base, comprueba tipos, corre las pruebas y publica primero core y después navdata. Si
la versión ya está publicada, falla sin publicar nada: una versión publicada no se reemplaza, hay
que subir a otra. Con `--dry-run`, el script muestra los cambios sin hacerlos. El workflow también
se puede lanzar a mano desde la pestaña Actions, y publica la versión que tenga la rama.

### Instalar desde otro repositorio

1. En la raíz del otro repositorio, un `.npmrc`:

   ```ini
   @brunosilva9:registry=https://npm.pkg.github.com
   //npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
   ```

   Ese archivo se puede commitear: no lleva el token, solo el nombre de la variable de entorno.
   **El token real nunca va en un archivo del repositorio**, ni en ese `.npmrc` ni en otro.

2. **En local**, crear un token personal *classic* con solo el permiso `read:packages` (GitHub ›
   Settings › Developer settings › Personal access tokens › Tokens (classic)), dejarlo en la
   variable de entorno e instalar:

   ```powershell
   $env:NODE_AUTH_TOKEN = "<token>"   # en bash: export NODE_AUTH_TOKEN=<token>
   npm install @brunosilva9/atcsims-core @brunosilva9/atcsims-navdata
   ```

   Para no repetirlo en cada terminal, se guarda como variable de entorno del usuario (en Windows,
   `setx NODE_AUTH_TOKEN <token>`), nunca en el `.npmrc` del proyecto.

3. **En GitHub Actions** del otro repositorio, darle acceso de lectura en cada paquete: página del
   paquete › **Package settings** › **Manage Actions access** › agregar el repositorio con rol
   *Read*. Su workflow usa el `GITHUB_TOKEN` del propio repositorio:

   ```yaml
   permissions:
     contents: read
     packages: read
   steps:
     - uses: actions/checkout@v7
     - uses: actions/setup-node@v7
       with:
         node-version: 24
         registry-url: https://npm.pkg.github.com
         scope: '@brunosilva9'
     - run: npm ci
       env:
         NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
   ```

## Lo que este prototipo no es

- **El login distingue dos roles reales: `admin` e `instructor`.** `admin` da acceso a `/admin`;
  `instructor` (y `admin`) al banco de ejercicios. El resto de las vistas sigue siendo una
  elección libre: un instructor también puede abrir `/exercise` como alumno.
- **No hay estado compartido en vivo.** El instructor no ve al alumno trabajando; recibe su
  archivo al final.
- **Genera tráfico, no didáctica.** El generador acierta el número de encuentros que se le pide,
  pero no sabe si el que salió enseña algo: falta el catálogo de conflictos tipo. Lo que produce
  es un borrador para revisar, no un ejercicio listo.
- **La prueba no pone nota.** Da aciertos, desviaciones y blancos; la nota la pone el profesor.
- **Las mínimas de separación en ruta son provisionales** hasta que ATC responda.
- **Solo configuración SUR / pista 17L**, que es de lo único que hay procedimientos con detalle.

Detalle de lo que falta o hay que confirmar con ATC en
[`docs/MODELO_DATOS.md`](docs/MODELO_DATOS.md) §6. Las mejoras planificadas están en
[`docs/BACKLOG.md`](docs/BACKLOG.md).
