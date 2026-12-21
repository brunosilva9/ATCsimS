---
name: backlog
description: Gestionar docs/BACKLOG.md de ATCsimS. Usar para agregar un ítem nuevo, pasar un ítem de Maybe a Next, cambiar su alcance, cerrarlo al completar el trabajo o consultar qué está planificado. También antes de empezar cualquier tarea, para ubicar a qué ítem corresponde.
---

# Backlog de ATCsimS

`docs/BACKLOG.md` es la única referencia de lo planificado. Leerlo completo antes de modificarlo.

## Reglas

- Dos niveles: **Next** (comprometido) y **Maybe** (evaluado, no comprometido).
- Identificadores estables: `N-xx` en Next y `M-xx` en Maybe, correlativos. Nunca se reutiliza un
  identificador, aunque el ítem se haya cerrado o eliminado: antes de asignar uno nuevo, revisar el
  historial con `git log --all --oneline | grep -E "N-[0-9]+|M-[0-9]+"`.
- Tono profesional e impersonal, con independencia del tono de la conversación.
- Un ítem Maybe no se implementa sin una decisión explícita del usuario que lo pase a Next.
- Todo ítem, de Next o de Maybe, lleva como primera línea su etiqueta: `**Etiqueta.** ATC` si
  espera una decisión o un dato del ATC (aunque también tenga desarrollo), `**Etiqueta.** Dev` si
  lo que falta es solo desarrollo. `/backlog` la muestra y filtra por ella, y una prueba de
  `apps/web` falla si un ítem no la tiene. Se actualiza cuando cambia lo que falta: al resolverse
  la última decisión del ATC, el ítem pasa a Dev.

## Agregar un ítem

**Next**, con esta plantilla:

```markdown
### N-xx · Título breve en sustantivo

**Etiqueta.** ATC o Dev

**Contexto.** El problema actual y por qué importa, con datos concretos (archivos, cantidades).

**Alcance.**

1. Pasos numerados, cada uno verificable.

**Criterios de aceptación.**

- Condiciones observables que permiten dar el ítem por terminado.

**Decisiones pendientes.**

- Lo que debe decidir el usuario antes o durante el trabajo.

**Depende de.** N-yy, si aplica.
```

**Maybe**: título, etiqueta, y el problema y el valor esperado en dos o tres líneas.

Antes de escribir el contexto, verificar los datos en el código o en la base; no describir el
estado actual de memoria.

## Pasar de Maybe a Next

Solo con una decisión explícita del usuario. El ítem recibe el siguiente `N-xx` y conserva el
anterior entre paréntesis (`N-05 (M-01)`). Se completa con la plantilla de Next y se elimina de
Maybe. Los comentarios dejados con el identificador anterior siguen al ítem: `/backlog` y
`node tools/backlog-comments.js N-xx` los muestran en el nuevo.

## Trabajar un ítem

1. Releer su alcance y sus criterios de aceptación.
2. Leer sus comentarios: `node tools/backlog-comments.js N-xx` (solo lectura). El ATC los deja
   desde `/backlog` con las fuentes, los valores y las dudas del ítem. Si un comentario cambia el
   alcance o resuelve una decisión pendiente, registrarlo en el ítem.
3. Revisar también «Sugerencias y errores»: `node tools/backlog-comments.js general`. Ahí deja el
   ATC lo que no es de un ítem, marcado como recomendación, sugerencia o error. Un error se
   corrige o se registra; una recomendación o sugerencia que pide trabajo se propone como ítem.
4. Si aparece trabajo fuera del alcance, proponer un ítem nuevo en lugar de hacerlo.
5. Si una decisión pendiente se resuelve en la conversación, registrarla en el ítem.

## Cerrar un ítem

1. Comprobar cada criterio de aceptación y decirle al usuario cuáles se cumplen.
2. Eliminar el ítem de `docs/BACKLOG.md` en el mismo commit que completa el trabajo.
3. Citar el identificador en el mensaje del commit, por ejemplo: `Corrige los datos de ASIMO7D y DONTI5B (N-03)`.
4. Si otros ítems dependían de él, actualizar su línea **Depende de**.
