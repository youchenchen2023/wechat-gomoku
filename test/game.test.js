'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  BOARD_SIZE,
  BLACK,
  WHITE,
  createEmptyBoard,
  checkWin,
  isBoardFull,
  getUndoSteps,
  rebuildBoard,
} = require('../server/game');

test('checkWin detects 5 in a row across all 4 directions', () => {
  // Horizontal
  const hBoard = createEmptyBoard();
  for (let c = 3; c <= 7; c++) hBoard[7][c] = BLACK;
  const hWin = checkWin(hBoard, 7, 5, BLACK);
  assert.equal(hWin.length, 5);
  assert.deepEqual(hWin[0], { row: 7, col: 3 });
  assert.deepEqual(hWin[4], { row: 7, col: 7 });

  // Vertical
  const vBoard = createEmptyBoard();
  for (let r = 2; r <= 6; r++) vBoard[r][10] = WHITE;
  const vWin = checkWin(vBoard, 6, 10, WHITE);
  assert.equal(vWin.length, 5);
  assert.deepEqual(vWin[0], { row: 2, col: 10 });
  assert.deepEqual(vWin[4], { row: 6, col: 10 });

  // Main diagonal
  const d1Board = createEmptyBoard();
  for (let i = 0; i < 5; i++) d1Board[4 + i][4 + i] = BLACK;
  const d1Win = checkWin(d1Board, 6, 6, BLACK);
  assert.equal(d1Win.length, 5);
  assert.deepEqual(d1Win[0], { row: 4, col: 4 });
  assert.deepEqual(d1Win[4], { row: 8, col: 8 });

  // Anti-diagonal (6 in a row also wins in free-style Gomoku)
  const d2Board = createEmptyBoard();
  for (let i = 0; i < 6; i++) d2Board[2 + i][12 - i] = WHITE;
  const d2Win = checkWin(d2Board, 4, 10, WHITE);
  assert.equal(d2Win.length, 6);
});

test('checkWin returns null for 4 in a row or blocked lines', () => {
  const board = createEmptyBoard();
  for (let c = 0; c < 4; c++) board[0][c] = BLACK;
  board[0][4] = WHITE;
  assert.equal(checkWin(board, 0, 3, BLACK), null);
});

test('getUndoSteps computes 1 step when requester moved last, 2 steps when opponent moved last', () => {
  assert.equal(getUndoSteps([], BLACK).ok, false);

  const oneMove = [{ row: 7, col: 7, color: BLACK, moveNumber: 1 }];
  assert.deepEqual(getUndoSteps(oneMove, BLACK), { ok: true, steps: 1 });
  assert.equal(getUndoSteps(oneMove, WHITE).ok, false);

  const twoMoves = [
    { row: 7, col: 7, color: BLACK, moveNumber: 1 },
    { row: 7, col: 8, color: WHITE, moveNumber: 2 },
  ];
  assert.deepEqual(getUndoSteps(twoMoves, BLACK), { ok: true, steps: 2 });
  assert.deepEqual(getUndoSteps(twoMoves, WHITE), { ok: true, steps: 1 });
});

test('rebuildBoard restores exact board state and isBoardFull detects draw', () => {
  const moves = [
    { row: 0, col: 0, color: BLACK, moveNumber: 1 },
    { row: 14, col: 14, color: WHITE, moveNumber: 2 },
  ];
  const board = rebuildBoard(moves);
  assert.equal(board[0][0], BLACK);
  assert.equal(board[14][14], WHITE);
  assert.equal(board[7][7], 0);
  assert.equal(isBoardFull(BOARD_SIZE * BOARD_SIZE - 1), false);
  assert.equal(isBoardFull(BOARD_SIZE * BOARD_SIZE), true);
});
