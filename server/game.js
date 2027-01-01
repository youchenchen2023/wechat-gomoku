'use strict';

const BOARD_SIZE = 15;
const EMPTY = 0;
const BLACK = 1;
const WHITE = 2;

const DIRECTIONS = [
  [0, 1],  // Horizontal
  [1, 0],  // Vertical
  [1, 1],  // Main diagonal
  [1, -1], // Anti-diagonal
];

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

function checkWin(board, row, col, color) {
  if (!isValidCoord(row, col) || (color !== BLACK && color !== WHITE)) {
    return null;
  }
  if (board[row][col] !== color) {
    return null;
  }

  for (const [dr, dc] of DIRECTIONS) {
    const line = [{ row, col }];

    // Walk backward
    let r = row - dr;
    let c = col - dc;
    while (isValidCoord(r, c) && board[r][c] === color) {
      line.unshift({ row: r, col: c });
      r -= dr;
      c -= dc;
    }

    // Walk forward
    r = row + dr;
    c = col + dc;
    while (isValidCoord(r, c) && board[r][c] === color) {
      line.push({ row: r, col: c });
      r += dr;
      c += dc;
    }

    if (line.length >= 5) {
      return line;
    }
  }

  return null;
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
  createEmptyBoard,
  isValidCoord,
  checkWin,
  isBoardFull,
  getUndoSteps,
  rebuildBoard,
  oppositeColor,
};
