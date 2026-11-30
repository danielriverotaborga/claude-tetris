'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#90caf9', // J - azul pálido
  '#ffb74d', // L - orange
  '#f06292', // + - pink
  '#a1887f', // U - brown
  '#90a4ae', // Y - blue grey
  '#ffffff', // 1×1 - white
  '#c6ff00', // 3×3 hueca - lime
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[0,8,0],[8,8,8],[0,8,0]],                  // +
  [[9,0,9],[9,9,9],[0,0,0]],                  // U
  [[0,0,0,0],[10,10,10,10],[0,10,0,0],[0,0,0,0]], // Y
  [[11]],                                      // 1×1
  [[12,12,12],[12,0,12],[12,12,12]],          // 3×3 hueca
];

// grupos de tipos (índices de PIECES)
const STANDARD_TYPES = [1, 2, 3, 4, 5, 6, 7];
const PENTOMINO_TYPES = [8, 9, 10];
const SINGLE_TYPE = 11; // solo como recompensa tras un Tetris
const HOLLOW_TYPE = 12;

// probabilidad de aparición; el resto son piezas estándar
const PENTOMINO_CHANCE = 0.10;
const HOLLOW_CHANCE = 0.03;

const LINE_SCORES = [0, 100, 300, 500, 800];

// Skins: paleta (índice = tipo de pieza) y función que dibuja un bloque.
// Fondo del canvas y rejilla se definen en style.css según data-skin.
const SKINS = {
  retro: { colors: COLORS, drawCell: drawRetroCell },
  neon: {
    colors: [
      null, '#00f0ff', '#fff200', '#d400ff', '#00ff66', '#ff1744', '#2979ff',
      '#ff9100', '#ff2d95', '#b388ff', '#18ffc8', '#ffffff', '#aeff00',
    ],
    drawCell: drawNeonCell,
  },
  pastel: {
    colors: [
      null, '#a8e6ef', '#ffe8a3', '#d7bde2', '#b8e6c1', '#f5b7b1', '#aecbf5',
      '#fad0a0', '#f8bbd9', '#d7c3b8', '#bfd0da', '#d4d4ec', '#e0f0a0',
    ],
    drawCell: drawPastelCell,
  },
  pixel: {
    colors: [
      null, '#29b6c8', '#e8b923', '#9c4dcc', '#4caf50', '#d84343', '#4a7fd6',
      '#ef8a17', '#e0457b', '#8d6e63', '#607d8b', '#d0d0d0', '#9ccc00',
    ],
    drawCell: drawPixelCell,
  },
};
const SKIN_KEY = 'tetris-skin';

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');
const themeToggle = document.getElementById('theme-toggle');
const themeText = document.getElementById('theme-text');
const skinSelect = document.getElementById('skin-select');

// Colores del canvas leídos desde las variables CSS del tema y la skin activos
let gridColor = '#22222e';
let highlightColor = 'rgba(255,255,255,0.12)';
let skin = SKINS.retro;

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId, rewardPending;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function createPiece(type) {
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function randomPiece() {
  const roll = Math.random();
  if (roll < HOLLOW_CHANCE) return createPiece(HOLLOW_TYPE);
  if (roll < HOLLOW_CHANCE + PENTOMINO_CHANCE) return createPiece(pickRandom(PENTOMINO_TYPES));
  return createPiece(pickRandom(STANDARD_TYPES));
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    if (cleared === 4) rewardPending = true; // Tetris
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  }
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  clearLines();
  dropAccum = 0; // la pieza nueva empieza con un intervalo completo
  spawn();
}

function spawn() {
  current = next;
  // la recompensa entra por la vista previa: no cambia la pieza ya anunciada
  next = rewardPending ? createPiece(SINGLE_TYPE) : randomPiece();
  rewardPending = false;
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  context.save(); // restore() deshace alpha, sombras, etc. de la skin
  context.globalAlpha = alpha ?? 1;
  skin.drawCell(context, x * size, y * size, size, skin.colors[colorIndex]);
  context.restore();
}

function drawRetroCell(context, px, py, size, color) {
  context.fillStyle = color;
  context.fillRect(px + 1, py + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = highlightColor;
  context.fillRect(px + 1, py + 1, size - 2, 4);
}

function drawNeonCell(context, px, py, size, color) {
  const alpha = context.globalAlpha;
  context.fillStyle = color;
  context.globalAlpha = alpha * 0.25; // relleno tenue
  context.fillRect(px + 3, py + 3, size - 6, size - 6);
  context.globalAlpha = alpha;
  context.shadowColor = color;
  context.shadowBlur = 12;
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.strokeRect(px + 3, py + 3, size - 6, size - 6);
}

// ruta de rectángulo redondeado; usa arcos si el navegador no tiene roundRect
function roundedPath(context, x, y, w, h, radius) {
  context.beginPath();
  if (context.roundRect) {
    context.roundRect(x, y, w, h, radius);
    return;
  }
  context.moveTo(x + radius, y);
  context.arcTo(x + w, y, x + w, y + h, radius);
  context.arcTo(x + w, y + h, x, y + h, radius);
  context.arcTo(x, y + h, x, y, radius);
  context.arcTo(x, y, x + w, y, radius);
  context.closePath();
}

function drawPastelCell(context, px, py, size, color) {
  context.fillStyle = color;
  roundedPath(context, px + 1.5, py + 1.5, size - 3, size - 3, 8);
  context.fill();
  // contorno: sin él, los tonos claros (sobre todo el fantasma) se pierden en tema claro
  context.strokeStyle = context.globalAlpha < 1 ? '#5a3f6e' : 'rgba(90, 63, 110, 0.35)';
  context.lineWidth = 1;
  context.stroke();
  context.fillStyle = highlightColor;
  roundedPath(context, px + 6, py + 4, size - 12, 6, 3);
  context.fill();
}

// textura sobre una rejilla de 6×6 píxeles gruesos: bisel y tramado interior
function drawPixelCell(context, px, py, size, color) {
  const dot = size / 6;
  context.fillStyle = color;
  context.fillRect(px, py, size, size);
  context.fillStyle = 'rgba(255, 255, 255, 0.4)';
  context.fillRect(px, py, size - dot, dot);             // borde superior
  context.fillRect(px, py + dot, dot, size - 2 * dot);   // borde izquierdo
  context.fillRect(px + 2 * dot, py + 2 * dot, dot, dot); // brillo
  context.fillStyle = 'rgba(0, 0, 0, 0.35)';
  context.fillRect(px, py + size - dot, size, dot);      // borde inferior
  context.fillRect(px + size - dot, py, dot, size - dot); // borde derecho
  context.fillStyle = 'rgba(0, 0, 0, 0.15)';
  for (let r = 1; r < 5; r++)
    for (let c = 1; c < 5; c++)
      if ((r + c) % 2) context.fillRect(px + c * dot, py + r * dot, dot, dot);
}

function drawGrid() {
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // en game over la pieza actual solapa el tablero: no se dibuja
  if (gameOver) return;

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  draw();
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  overlay.classList.remove('hidden');
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    overlay.classList.add('hidden');
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    overlayTitle.textContent = 'PAUSA';
    overlayScore.textContent = '';
    overlay.classList.remove('hidden');
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  // lockPiece() puede haber terminado la partida en este mismo frame
  if (gameOver) return;
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = 1;
  paused = false;
  gameOver = false;
  dropInterval = 1000;
  dropAccum = 0;
  lastTime = performance.now();
  rewardPending = false;
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  restartBtn.blur(); // que Space no vuelva a pulsar el botón durante la partida
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  // evita el scroll de la página sin bloquear atajos del navegador ni el botón enfocado
  const scrolls = e.code.startsWith('Arrow') || (e.code === 'Space' && e.target !== restartBtn);
  if (scrolls && !e.altKey && !e.ctrlKey && !e.metaKey) e.preventDefault();
  if (e.code === 'KeyP') { if (!e.repeat) togglePause(); return; }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      if (!e.repeat) hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);

// Tema: oscuro por defecto; el interruptor cambia a claro
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeToggle.setAttribute('aria-pressed', String(theme === 'light'));
  themeText.textContent = theme === 'light' ? 'LIGHT' : 'DARK';
  refreshCanvas();
}

function refreshCanvas() {
  const styles = getComputedStyle(document.documentElement);
  gridColor = styles.getPropertyValue('--grid').trim();
  highlightColor = styles.getPropertyValue('--highlight').trim();
  // repintar ya: en pausa o game over el loop no se ejecuta
  draw();
  drawNext();
}

themeToggle.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  themeToggle.blur(); // evita que Space/Enter activen el botón
});

// Skin: se guarda en localStorage (puede no estar disponible)
function loadSkin() {
  try {
    return localStorage.getItem(SKIN_KEY);
  } catch {
    return null;
  }
}

function saveSkin(name) {
  try {
    localStorage.setItem(SKIN_KEY, name);
  } catch {
    // sin almacenamiento: la skin dura solo esta sesión
  }
}

function applySkin(name) {
  const id = Object.prototype.hasOwnProperty.call(SKINS, name) ? name : 'retro';
  skin = SKINS[id];
  document.documentElement.dataset.skin = id;
  skinSelect.value = id;
  refreshCanvas();
}

skinSelect.addEventListener('change', () => {
  applySkin(skinSelect.value);
  saveSkin(skinSelect.value);
  skinSelect.blur(); // que las teclas del juego no cambien la skin
});

// si el selector conserva el foco, P no debe saltar a Pastel/Pixel
skinSelect.addEventListener('keydown', e => {
  if (e.code === 'KeyP' && !e.altKey && !e.ctrlKey && !e.metaKey) e.preventDefault();
});

init();
applyTheme('dark');
applySkin(loadSkin());
