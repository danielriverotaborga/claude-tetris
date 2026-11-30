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

// Colores del canvas leídos desde las variables CSS del tema activo
let gridColor = '#22222e';
let highlightColor = 'rgba(255,255,255,0.12)';

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId, rewardPending;
let combo, maxCombo; // bloqueos consecutivos que limpian líneas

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
  combo = cleared ? combo + 1 : 0;
  maxCombo = Math.max(maxCombo, combo);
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
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = highlightColor;
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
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
  // (en la pantalla de inicio aún no hay pieza)
  if (gameOver || !current) return;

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
  if (!next) return;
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
  showGameOverRecords();
  focusRecordName();
}

function togglePause() {
  if (gameOver || !current) return;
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
  commitPendingName(); // reiniciar sin guardar conserva el nombre escrito
  startScreen.classList.add('hidden');
  gameOverRecords.hidden = true; // el overlay se comparte con la pausa
  board = createBoard();
  combo = 0;
  maxCombo = 0;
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

// ---- Récords locales ----
const RECORDS_KEY = 'tetris-records';
const MAX_RECORDS = 5;
const MAX_NAME_LENGTH = 12;
const DEFAULT_NAME = 'Anónimo';
const NAME_FOCUS_DELAY = 600; // ms

const startScreen = document.getElementById('start-screen');
const playBtn = document.getElementById('play-btn');
const recordsPanel = document.getElementById('records');
const recordsBody = document.getElementById('records-body');
const bestComboEl = document.getElementById('best-combo');
const maxLinesEl = document.getElementById('max-lines');
const resetRecordsBtn = document.getElementById('reset-records-btn');
const gameOverRecords = document.getElementById('gameover-records');
const recordMsg = document.getElementById('record-msg');
const recordForm = document.getElementById('record-form');
const recordName = document.getElementById('record-name');

let records = emptyRecords(); // copia en memoria, respaldo si localStorage falla
let storageFailed = false;
let pendingRecord = null; // récord ya guardado que aún admite nombre

function emptyRecords() {
  return { top: [], bestCombo: 0, maxLines: 0 };
}

function isCount(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function cleanName(name) {
  // por puntos de código: no parte emojis por la mitad
  return [...name.trim()].slice(0, MAX_NAME_LENGTH).join('') || DEFAULT_NAME;
}

function isValidRecord(r) {
  return Boolean(r) && typeof r.name === 'string' && typeof r.date === 'string' &&
    isCount(r.score) && isCount(r.lines) && isCount(r.maxCombo);
}

function sortTop(list) {
  // a igualdad de puntos manda el que ya estaba (sort estable)
  return list.sort((a, b) => b.score - a.score).slice(0, MAX_RECORDS);
}

// descarta lo corrupto y conserva lo válido
function sanitizeRecords(data) {
  const top = sortTop((Array.isArray(data?.top) ? data.top : [])
    .filter(isValidRecord)
    .map(({ name, score, lines, maxCombo, date }) => ({ name: cleanName(name), score, lines, maxCombo, date })));
  const best = (stored, key) => Math.max(isCount(stored) ? stored : 0, ...top.map(r => r[key]));
  return {
    top,
    bestCombo: best(data?.bestCombo, 'maxCombo'),
    maxLines: best(data?.maxLines, 'lines'),
  };
}

function readRecords() {
  if (storageFailed) return records;
  let raw;
  try {
    raw = localStorage.getItem(RECORDS_KEY);
  } catch {
    storageFailed = true;
    return records;
  }
  try {
    records = sanitizeRecords(JSON.parse(raw));
  } catch {
    records = emptyRecords(); // JSON ilegible
  }
  return records;
}

function writeRecords(data) {
  records = data;
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(data));
  } catch {
    storageFailed = true;
  }
}

function isSameRecord(a, b) {
  return Boolean(a && b) && a.date === b.date && a.score === b.score;
}

function renderRecords(highlight) {
  const data = readRecords();
  const rows = data.top.map((r, i) => {
    const row = document.createElement('tr');
    const date = new Date(r.date);
    const cells = [
      i + 1,
      r.name,
      r.score.toLocaleString(),
      r.lines,
      r.maxCombo,
      Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('es'),
    ];
    for (const value of cells) row.insertCell().textContent = value;
    if (isSameRecord(r, highlight)) row.className = 'current';
    return row;
  });
  if (!rows.length) {
    const row = document.createElement('tr');
    const cell = row.insertCell();
    cell.colSpan = 6;
    cell.textContent = 'Sin récords todavía';
    rows.push(row);
  }
  recordsBody.replaceChildren(...rows);
  bestComboEl.textContent = data.bestCombo;
  maxLinesEl.textContent = data.maxLines;
}

// guarda la partida terminada; el récord entra ya como anónimo para no perderlo
// aunque se reinicie o se cierre la pestaña antes de escribir el nombre
function saveGameRecords() {
  const data = readRecords();
  const entry = { name: DEFAULT_NAME, score, lines, maxCombo, date: new Date().toISOString() };
  const top = score > 0 ? sortTop([...data.top, entry]) : data.top;
  writeRecords({
    top,
    bestCombo: Math.max(data.bestCombo, maxCombo),
    maxLines: Math.max(data.maxLines, lines),
  });
  pendingRecord = top.includes(entry) ? entry : null;
}

function showGameOverRecords() {
  saveGameRecords();
  recordMsg.hidden = recordForm.hidden = !pendingRecord;
  if (pendingRecord) {
    const rank = records.top.indexOf(pendingRecord) + 1;
    recordMsg.textContent = `¡Nuevo récord! Puesto ${rank}`;
  }
  renderRecords(pendingRecord);
  // el panel pasa de la pantalla de inicio al overlay de game over
  gameOverRecords.append(recordsPanel);
  gameOverRecords.hidden = false;
}

// con retardo: las teclas que aún se estén pulsando no deben acabar en el nombre
function focusRecordName() {
  const record = pendingRecord;
  if (!record) return;
  setTimeout(() => {
    if (pendingRecord === record) recordName.focus();
  }, NAME_FOCUS_DELAY);
}

// una tecla mantenida desde la partida no escribe en el campo
recordName.addEventListener('keydown', e => {
  if (e.repeat && e.key.length === 1) e.preventDefault();
});

// pone el nombre escrito al récord pendiente (botón Guardar o reinicio sin guardar)
function commitPendingName() {
  if (!pendingRecord) return;
  const data = readRecords();
  const entry = data.top.find(r => isSameRecord(r, pendingRecord));
  if (entry) {
    entry.name = cleanName(recordName.value);
    writeRecords(data);
  } else {
    recordMsg.hidden = true; // otra pestaña lo borró o lo sacó del top
  }
  closeRecordForm();
}

function closeRecordForm() {
  pendingRecord = null;
  recordForm.hidden = true;
  recordName.blur();
  recordName.value = '';
}

recordForm.addEventListener('submit', e => {
  e.preventDefault();
  const saved = pendingRecord;
  commitPendingName();
  renderRecords(saved);
});

resetRecordsBtn.addEventListener('click', () => {
  resetRecordsBtn.blur();
  if (!window.confirm('¿Borrar todos los récords? No se puede deshacer.')) return;
  records = emptyRecords();
  try {
    localStorage.removeItem(RECORDS_KEY);
  } catch {
    storageFailed = true;
  }
  closeRecordForm();
  recordMsg.hidden = true;
  renderRecords();
});

playBtn.addEventListener('click', () => {
  playBtn.blur();
  init();
});

document.addEventListener('keydown', e => {
  // en la pantalla de inicio o escribiendo el nombre, las teclas son del navegador
  if (!current || e.target === recordName) return;
  // evita el scroll de la página sin bloquear atajos del navegador ni el botón enfocado
  const clicksButton = e.target === restartBtn || (gameOver && e.target.tagName === 'BUTTON');
  const scrolls = e.code.startsWith('Arrow') || (e.code === 'Space' && !clicksButton);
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
  const styles = getComputedStyle(document.documentElement);
  gridColor = styles.getPropertyValue('--grid').trim();
  highlightColor = styles.getPropertyValue('--highlight').trim();
  themeToggle.setAttribute('aria-pressed', String(theme === 'light'));
  themeText.textContent = theme === 'light' ? 'LIGHT' : 'DARK';
  // repintar ya: en pausa o game over el loop no se ejecuta
  draw();
  drawNext();
}

themeToggle.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  themeToggle.blur(); // evita que Space/Enter activen el botón
});

// la partida no arranca hasta pulsar Jugar
board = createBoard();
renderRecords();
applyTheme('dark');
playBtn.focus(); // Enter o Space empiezan directamente
