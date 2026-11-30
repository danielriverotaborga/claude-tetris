# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Proyecto

Tetris en JavaScript vanilla + Canvas 2D. Sin dependencias, `package.json`, build, lint ni tests. Mantener así salvo petición expresa. Idioma de UI, README y comentarios: español (etiquetas del panel en inglés).

## Comandos

```bash
start index.html               # abrir directo (Windows)
python -m http.server 8000     # o servidor local: http://localhost:8000
npx serve .                    # alternativa con Node
node --check game.js           # única verificación automática: sintaxis
```

Cambios de comportamiento se verifican jugando en el navegador.

## Arquitectura

`game.js` contiene toda la lógica: script clásico (sin módulos) cargado al final de `<body>`, estado en variables globales, se arranca con `init()` (también reinicia). Acoplado a `index.html` por IDs del DOM.

**Dos vías que mutan el juego:** `loop` (gravedad vía `requestAnimationFrame` + acumulador `dropAccum`) y el listener `keydown` (movimiento, rotación, drops, pausa). Ambas acaban en `lockPiece()` → `merge()` → `clearLines()` → `spawn()` → posible `endGame()`. Detener o reanudar el bucle se hace con `cancelAnimationFrame(animId)` / llamada a `loop`, desde `init`, `togglePause` y `endGame`; cualquier cambio de estados debe revisar ambas vías.

**HUD manual:** modificar `score`/`lines`/`level` no repinta; hay que llamar `updateHUD()`. `drawNext()` se ejecuta en `spawn()` y en `refreshCanvas()` (cambio de tema o skin); `draw()` en cada frame.

**Overlay único** (`#overlay`) compartido entre PAUSA y GAME OVER.

## Invariantes

- Índice de tipo de pieza (1–12) = índice en `PIECES` = índice en `COLORS` (paleta retro) y en el `colors` de cada skin de `SKINS` = valor de celda en `board` (0 = vacía). Los números dentro de cada matriz de `PIECES` son ese índice. Una pieza nueva solo aparece si se añade a un grupo (`STANDARD_TYPES`, `PENTOMINO_TYPES`…) que use `randomPiece()`.
- La 1×1 (`SINGLE_TYPE`) no sale al azar: `clearLines()` marca `rewardPending` tras un Tetris y `spawn()` la pone en `next`.
- Piezas son matrices cuadradas; `rotateCW` + wall kicks horizontales en `tryRotate` (no es SRS).
- `COLS`/`ROWS`/`BLOCK` deben coincidir con `width`/`height` de `<canvas id="board">`. La vista previa usa su propio tamaño (`NB = 30`, rejilla 4×4, canvas 120×120).
- `drawBlock` delega en `skin.drawCell` dentro de `save()`/`restore()`. Fondo, rejilla y brillo salen de variables CSS (`data-theme` + `data-skin`); en `style.css` las reglas de skin van después de las de tema.
- Velocidad inicial en `init()`, curva por nivel en `clearLines()`: cambiar ambas coherentemente.
- Si cambian controles, constantes o puntuación, actualizar `README.md` (y la lista de controles en `index.html`).
