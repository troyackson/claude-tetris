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
  '#90caf9', // J - pale blue
  '#ffb74d', // L - orange
];

// Paleta más saturada para contraste sobre fondo claro
const COLORS_LIGHT = [
  null,
  '#00acc1', // I
  '#f9a825', // O
  '#8e24aa', // T
  '#43a047', // S
  '#e53935', // Z
  '#3949ab', // J
  '#fb8c00', // L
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
];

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
const startScreen = document.getElementById('start-screen');
const startRecords = document.getElementById('start-records');
const playBtn = document.getElementById('play-btn');
const resetRecordsBtn = document.getElementById('reset-records-btn');
const nameForm = document.getElementById('name-form');
const nameInput = document.getElementById('name-input');
const overRecords = document.getElementById('over-records');

let theme = 'dark';
let themeColors = { grid: '#22222e', highlight: 'rgba(255,255,255,0.12)' };

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;
let combo, bestComboRun, pendingResult, focusTimer;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 7) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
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
  const linesBefore = lines;
  merge();
  clearLines();
  updateCombo(lines > linesBefore);
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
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
  const color = (theme === 'light' ? COLORS_LIGHT : COLORS)[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = themeColors.highlight;
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = themeColors.grid;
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

// ---- Records locales (localStorage) ----
const RECORDS_KEY = 'tetris.records';
const MAX_RECORDS = 5;
const MAX_NAME = 12;

function defaultRecords() {
  return { top: [], bestCombo: 0, maxLines: 0 };
}

function loadRecords() {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    if (!raw) return defaultRecords();
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return defaultRecords();
    const num = v => (Number.isFinite(v) && v > 0 ? v : 0);
    const top = (Array.isArray(d.top) ? d.top : [])
      .filter(t => t && typeof t === 'object' && Number.isFinite(t.score))
      .map(t => ({
        name: String(t.name ?? '').slice(0, MAX_NAME) || 'JUGADOR',
        score: t.score,
        lines: num(t.lines),
        level: num(t.level),
        date: typeof t.date === 'string' ? t.date : '',
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_RECORDS);
    return { top, bestCombo: num(d.bestCombo), maxLines: num(d.maxLines) };
  } catch (e) {
    return defaultRecords(); // JSON corrupto o almacenamiento no disponible
  }
}

function saveRecords(data) {
  try { localStorage.setItem(RECORDS_KEY, JSON.stringify(data)); } catch (e) { /* almacenamiento no disponible */ }
}

function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text; // nunca innerHTML con datos del usuario
  return el;
}

// highlight: índice del top a resaltar (o null)
function renderRecords(container, data, highlight) {
  clearNode(container);
  const list = makeEl('ol');
  for (let i = 0; i < MAX_RECORDS; i++) {
    const t = data.top[i];
    const li = makeEl('li', i === highlight ? 'hl' : '');
    li.appendChild(makeEl('span', 'rec-rank', `${i + 1}.`));
    li.appendChild(makeEl('span', 'rec-name', t ? t.name : '---'));
    li.appendChild(makeEl('span', 'rec-score', t ? t.score.toLocaleString() : '-'));
    list.appendChild(li);
  }
  container.appendChild(list);
  const stats = makeEl('div', 'rec-stats');
  stats.appendChild(makeEl('span', '', `Mejor combo: ${data.bestCombo}`));
  stats.appendChild(makeEl('span', '', `Líneas máx.: ${data.maxLines}`));
  container.appendChild(stats);
}

// Combo: locks consecutivos que limpian al menos una línea
function updateCombo(cleared) {
  combo = cleared ? combo + 1 : 0;
  if (combo > bestComboRun) bestComboRun = combo;
}

function qualifies(data, s) {
  return s > 0 && (data.top.length < MAX_RECORDS || s > data.top[data.top.length - 1].score);
}

// Guarda el resultado pendiente en el top 5; devuelve {data, entry}
function commitRecord(name) {
  const data = loadRecords();
  const entry = {
    name,
    score: pendingResult.score,
    lines: pendingResult.lines,
    level: pendingResult.level,
    date: new Date().toISOString(),
  };
  pendingResult = null;
  clearTimeout(focusTimer);
  data.top.push(entry);
  data.top.sort((a, b) => b.score - a.score); // estable: empates mantienen al más antiguo primero
  data.top = data.top.slice(0, MAX_RECORDS);
  saveRecords(data);
  return { data, entry };
}

function finishRecords() {
  const data = loadRecords();
  data.bestCombo = Math.max(data.bestCombo, bestComboRun);
  data.maxLines = Math.max(data.maxLines, lines);
  saveRecords(data);
  if (qualifies(data, score)) {
    pendingResult = { score, lines, level };
    nameInput.value = 'JUGADOR';
    nameForm.classList.remove('hidden');
    renderRecords(overRecords, data, null);
    // Pequeña demora: evita capturar Espacios de una caída rápida en el input
    focusTimer = setTimeout(() => {
      if (pendingResult) { nameInput.focus(); nameInput.select(); }
    }, 500);
  } else {
    renderRecords(overRecords, data, null);
  }
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  finishRecords();
  overlay.classList.remove('hidden');
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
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
  draw();
  if (gameOver) return;
  animId = requestAnimationFrame(loop);
}

function applyTheme(name, persist) {
  theme = name === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  const style = getComputedStyle(document.documentElement);
  themeColors = {
    grid: style.getPropertyValue('--grid').trim(),
    highlight: style.getPropertyValue('--highlight').trim(),
  };
  themeToggle.textContent = theme === 'light' ? '☾ Modo oscuro' : '☀ Modo claro';
  themeToggle.setAttribute('aria-pressed', String(theme === 'light'));
  if (persist) {
    try { localStorage.setItem('theme', theme); } catch (e) { /* almacenamiento no disponible */ }
  }
  // El loop no corre en pausa / game over: repintar una vez
  if (current && next) { draw(); drawNext(); }
}

function loadTheme() {
  try { return localStorage.getItem('theme'); } catch (e) { return null; }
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
  combo = 0;
  bestComboRun = 0;
  if (pendingResult) commitRecord('JUGADOR'); // reiniciar sin guardar no pierde el record
  clearTimeout(focusTimer);
  nameForm.classList.add('hidden');
  clearNode(overRecords);
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  // Pantalla de inicio o foco en un input/botón de los overlays: no son teclas de juego
  if (!startScreen.classList.contains('hidden')) return;
  if (e.target.closest && e.target.closest('.overlay input, .overlay button')) return;
  if (e.code === 'KeyP') { togglePause(); return; }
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
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', () => {
  init();
  restartBtn.blur(); // evita que Espacio (caída) vuelva a activar el botón
});

playBtn.addEventListener('click', () => {
  startScreen.classList.add('hidden');
  playBtn.blur();
  init();
});

resetRecordsBtn.addEventListener('click', () => {
  resetRecordsBtn.blur();
  if (!confirm('¿Borrar todos los records?')) return;
  saveRecords(defaultRecords());
  renderRecords(startRecords, loadRecords(), null);
  resetRecordsBtn.blur();
});

nameForm.addEventListener('submit', e => {
  e.preventDefault();
  if (!pendingResult) return;
  const name = nameInput.value.trim().slice(0, MAX_NAME) || 'JUGADOR';
  const { data, entry } = commitRecord(name);
  nameForm.classList.add('hidden');
  renderRecords(overRecords, data, data.top.indexOf(entry));
});

themeToggle.addEventListener('click', () => {
  applyTheme(theme === 'light' ? 'dark' : 'light', true);
  themeToggle.blur(); // evita que Espacio (caída) active el botón
});

applyTheme(loadTheme() === 'light' ? 'light' : 'dark', false);
init();
// El juego no arranca hasta pulsar "Jugar" en la pantalla de inicio
cancelAnimationFrame(animId);
draw();
renderRecords(startRecords, loadRecords(), null);
startScreen.classList.remove('hidden');
