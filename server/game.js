'use strict';

const BOARD_SIZE = 15;
const EMPTY = 0;
const BLACK = 1;
const WHITE = 2;

const RULE_FREE = 'free';
const RULE_RENJU = 'renju';
const TENGEN = { row: 7, col: 7 };

const DIRECTIONS = [
  [0, 1],  // Horizontal
  [1, 0],  // Vertical
  [1, 1],  // Main diagonal
  [1, -1], // Anti-diagonal
];

const FORBIDDEN_LABELS = {
  overline: '长连禁手',
  'double-four': '四四禁手',
  'double-three': '三三禁手',
};

function normalizeRuleMode(raw) {
  return raw === RULE_FREE ? RULE_FREE : RULE_RENJU;
}

function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () => new Array(BOARD_SIZE).fill(EMPTY));
}

function isValidCoord(row, col) {
  return (
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 &&
    row < BOARD_SIZE &&
    col >= 0 &&
    col < BOARD_SIZE
  );
}

function getContiguousLine(board, row, col, color, dr, dc) {
  const line = [{ row, col }];

  let r = row - dr;
  let c = col - dc;
  while (isValidCoord(r, c) && board[r][c] === color) {
    line.unshift({ row: r, col: c });
    r -= dr;
    c -= dc;
  }

  r = row + dr;
  c = col + dc;
  while (isValidCoord(r, c) && board[r][c] === color) {
    line.push({ row: r, col: c });
    r += dr;
    c += dc;
  }

  return line;
}

// In free-style Gomoku (and for White in Renju), 5 or more in a row wins.
// In Renju for Black, ONLY exact 5 in a row wins (6+ is an overline forbidden move).
function checkWin(board, row, col, color, ruleMode = RULE_FREE) {
  if (!isValidCoord(row, col) || (color !== BLACK && color !== WHITE)) {
    return null;
  }
  if (board[row][col] !== color) {
    return null;
  }

  const requireExactFive = ruleMode === RULE_RENJU && color === BLACK;

  for (const [dr, dc] of DIRECTIONS) {
    const line = getContiguousLine(board, row, col, color, dr, dc);
    if (requireExactFive ? line.length === 5 : line.length >= 5) {
      return line;
    }
  }

  return null;
}

function hasExactFive(board, row, col, color) {
  for (const [dr, dc] of DIRECTIONS) {
    if (getContiguousLine(board, row, col, color, dr, dc).length === 5) {
      return true;
    }
  }
  return false;
}

function hasOverline(board, row, col) {
  for (const [dr, dc] of DIRECTIONS) {
    if (getContiguousLine(board, row, col, BLACK, dr, dc).length >= 6) {
      return true;
    }
  }
  return false;
}

// Returns list of empty coordinates within [-4..+4] along (dr, dc) from (row, col)
// where placing BLACK creates an EXACT 5-in-a-row along (dr, dc).
function findExactFivePointsInDir(board, row, col, dr, dc) {
  const points = [];
  for (let d = -4; d <= 4; d++) {
    if (d === 0) continue;
    const r = row + d * dr;
    const c = col + d * dc;
    if (!isValidCoord(r, c) || board[r][c] !== EMPTY) continue;

    board[r][c] = BLACK;
    const len = getContiguousLine(board, r, c, BLACK, dr, dc).length;
    board[r][c] = EMPTY;

    if (len === 5) {
      points.push({ row: r, col: c, d });
    }
  }
  return points;
}

// Checks whether two exact-five points along (dr, dc) form a single straight Open Four (_●●●●_).
function isSingleOpenFour(board, p1, p2, dr, dc) {
  const stepDist = Math.abs(p2.d - p1.d);
  if (stepDist !== 5) {
    return false;
  }
  const minD = Math.min(p1.d, p2.d);
  const startRow = p1.d < p2.d ? p1.row : p2.row;
  const startCol = p1.d < p2.d ? p1.col : p2.col;

  for (let i = 1; i <= 4; i++) {
    const r = startRow + i * dr;
    const c = startCol + i * dc;
    if (!isValidCoord(r, c) || board[r][c] !== BLACK) {
      return false;
    }
  }
  return minD !== undefined;
}

// Counts distinct Fours (活四 / 冲四) created by the BLACK stone at (row, col) along (dr, dc).
// Can return 0, 1, or 2 (handles same-line Double-Four like ●_●●●_● and ●●_●●_●●).
function countFoursInDir(board, row, col, dr, dc) {
  const fivePoints = findExactFivePointsInDir(board, row, col, dr, dc);
  if (fivePoints.length === 0) return 0;
  if (fivePoints.length === 1) return 1;
  if (fivePoints.length === 2 && isSingleOpenFour(board, fivePoints[0], fivePoints[1], dr, dc)) {
    return 1;
  }
  return 2;
}

// Checks if placing BLACK at (r, c) forms a true Open Four (_●●●●_) along (dr, dc)
// that includes the newly placed stone (origRow, origCol).
function formsTrueOpenFourThrough(board, r, c, dr, dc, origRow, origCol) {
  const line = getContiguousLine(board, r, c, BLACK, dr, dc);
  if (line.length !== 4) {
    return false;
  }

  if (!line.some((pt) => pt.row === origRow && pt.col === origCol)) {
    return false;
  }

  const head = line[0];
  const tail = line[3];
  const beforeR = head.row - dr;
  const beforeC = head.col - dc;
  const afterR = tail.row + dr;
  const afterC = tail.col + dc;

  if (
    !isValidCoord(beforeR, beforeC) ||
    !isValidCoord(afterR, afterC) ||
    board[beforeR][beforeC] !== EMPTY ||
    board[afterR][afterC] !== EMPTY
  ) {
    return false;
  }

  // Both ends must make EXACT 5 (not overline 6+)
  board[beforeR][beforeC] = BLACK;
  const beforeLen = getContiguousLine(board, beforeR, beforeC, BLACK, dr, dc).length;
  board[beforeR][beforeC] = EMPTY;
  if (beforeLen !== 5) return false;

  board[afterR][afterC] = BLACK;
  const afterLen = getContiguousLine(board, afterR, afterC, BLACK, dr, dc).length;
  board[afterR][afterC] = EMPTY;
  if (afterLen !== 5) return false;

  return true;
}

// Returns 1 if the BLACK stone at (row, col) creates a true Open Three (活三) along (dr, dc), else 0.
// (By Renju geometry, a single move can create at most one true Open Three per axis.)
// Uses standard Renju recursive verification so fake open threes (whose 4-making spot is forbidden) are excluded.
function hasOpenThreeInDir(board, row, col, dr, dc, depth) {
  for (let d = -3; d <= 3; d++) {
    if (d === 0) continue;
    const r = row + d * dr;
    const c = col + d * dc;
    if (!isValidCoord(r, c) || board[r][c] !== EMPTY) continue;

    board[r][c] = BLACK;
    const isOpenFour = formsTrueOpenFourThrough(board, r, c, dr, dc, row, col);
    board[r][c] = EMPTY;

    if (!isOpenFour) continue;

    // Recursive Renju check: the 4-making spot (r, c) itself must NOT be forbidden for Black!
    if (depth < 6 && analyzeBlackForbidden(board, r, c, depth + 1) !== null) {
      continue;
    }

    return 1;
  }

  return 0;
}

/**
 * Evaluates whether placing a BLACK stone at empty cell (row, col) is a Renju forbidden move.
 * Returns null if legal (or if it immediately wins with exact 5),
 * otherwise returns { type: 'overline' | 'double-four' | 'double-three', label }.
 */
function analyzeBlackForbidden(board, row, col, depth = 0) {
  if (!isValidCoord(row, col) || board[row][col] !== EMPTY) {
    return null;
  }

  board[row][col] = BLACK;
  try {
    // Rule 1: Exact 5 ALWAYS takes priority over any forbidden pattern!
    if (hasExactFive(board, row, col, BLACK)) {
      return null;
    }

    // Rule 2: Overline (6 or more in a row)
    if (hasOverline(board, row, col)) {
      return { type: 'overline', label: FORBIDDEN_LABELS.overline };
    }

    // Rule 3 & 4: Double-Four (四四) and Double-Three (三三)
    let totalFours = 0;
    let totalOpenThrees = 0;

    for (const [dr, dc] of DIRECTIONS) {
      const fours = countFoursInDir(board, row, col, dr, dc);
      if (fours > 0) {
        totalFours += fours;
        if (totalFours >= 2) {
          return { type: 'double-four', label: FORBIDDEN_LABELS['double-four'] };
        }
      } else {
        totalOpenThrees += hasOpenThreeInDir(board, row, col, dr, dc, depth);
      }
    }

    if (totalFours >= 2) {
      return { type: 'double-four', label: FORBIDDEN_LABELS['double-four'] };
    }

    if (totalOpenThrees >= 2) {
      return { type: 'double-three', label: FORBIDDEN_LABELS['double-three'] };
    }

    return null;
  } finally {
    board[row][col] = EMPTY;
  }
}

/**
 * Computes all Renju forbidden intersections for Black on the current board.
 */
function getAllForbiddenPoints(board) {
  let blackCount = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] === BLACK) blackCount++;
    }
  }
  // Fewer than 4 black stones on board cannot form 3-3, 4-4, or overline
  if (blackCount < 4) {
    return [];
  }

  const forbidden = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (board[r][c] !== EMPTY) continue;
      const result = analyzeBlackForbidden(board, r, c, 0);
      if (result) {
        forbidden.push({
          row: r,
          col: c,
          type: result.type,
          label: result.label,
        });
      }
    }
  }
  return forbidden;
}

function isBoardFull(movesCount) {
  return movesCount >= BOARD_SIZE * BOARD_SIZE;
}

function getUndoSteps(moves, requesterColor) {
  if (!Array.isArray(moves) || moves.length === 0) {
    return { ok: false, reason: '当前还没有落子，无法悔棋' };
  }

  const lastMove = moves[moves.length - 1];
  if (lastMove.color === requesterColor) {
    return { ok: true, steps: 1 };
  }

  if (moves.length < 2) {
    return { ok: false, reason: '你还没有落子，无法悔棋' };
  }

  return { ok: true, steps: 2 };
}

function rebuildBoard(moves) {
  const board = createEmptyBoard();
  for (const move of moves) {
    if (isValidCoord(move.row, move.col)) {
      board[move.row][move.col] = move.color;
    }
  }
  return board;
}

function oppositeColor(color) {
  return color === BLACK ? WHITE : BLACK;
}

module.exports = {
  BOARD_SIZE,
  EMPTY,
  BLACK,
  WHITE,
  RULE_FREE,
  RULE_RENJU,
  TENGEN,
  FORBIDDEN_LABELS,
  normalizeRuleMode,
  createEmptyBoard,
  isValidCoord,
  checkWin,
  analyzeBlackForbidden,
  getAllForbiddenPoints,
  isBoardFull,
  getUndoSteps,
  rebuildBoard,
  oppositeColor,
};
