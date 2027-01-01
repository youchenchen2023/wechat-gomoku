'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const xq = require('../server/xiangqi');

function emptyBoard() {
  return Array.from({ length: xq.ROWS }, () => new Array(xq.COLS).fill(null));
}

test('initial Xiangqi board has exact 44 legal opening moves for Red', () => {
  const board = xq.createInitialBoard();
  const map = xq.getAllLegalMovesMap(board, xq.RED);
  const total = Object.values(map).reduce((sum, list) => sum + list.length, 0);
  assert.equal(total, 44);
  assert.equal(xq.isSideInCheck(board, xq.RED), false);
  assert.equal(xq.isSideInCheck(board, xq.BLACK), false);
});

test('Horse leg block (蹩马腿) and Elephant eye/river limits (塞象眼/不过河)', () => {
  const board = emptyBoard();
  board[9][4] = 'K';
  board[0][3] = 'k';
  board[7][4] = 'N';
  board[6][4] = 'P'; // blocks upward leg of horse at (7,4)

  const horseMoves = xq.getLegalMovesFrom(board, 7, 4);
  // Upward moves (5,3) and (5,5) must be blocked
  assert.equal(horseMoves.some((m) => m.row === 5 && m.col === 3), false);
  assert.equal(horseMoves.some((m) => m.row === 5 && m.col === 5), false);
  // Left/right/downward moves remain legal (e.g. (6,2), (8,2), (9,3), (9,5), (8,6), (6,6))
  assert.equal(horseMoves.some((m) => m.row === 6 && m.col === 2), true);

  // Elephant at (5,2): cannot cross river to (3,0)/(3,4), and (7,4) blocked by eye at (6,3)
  board[5][2] = 'B';
  board[6][3] = 'p'; // 塞象眼 toward (7,4)
  const elephantMoves = xq.getLegalMovesFrom(board, 5, 2);
  assert.equal(elephantMoves.some((m) => m.row === 3), false); // cannot cross river
  assert.equal(elephantMoves.some((m) => m.row === 7 && m.col === 4), false); // eye blocked
  assert.equal(elephantMoves.some((m) => m.row === 7 && m.col === 0), true); // open eye
});

test('Cannon screen capture (炮打隔山) and Pawn river crossing (兵卒过河)', () => {
  const board = emptyBoard();
  board[9][4] = 'K';
  board[0][3] = 'k';
  board[7][1] = 'C';
  board[4][1] = 'p'; // first screen
  board[2][1] = 'n'; // capturable target behind 1 screen
  board[0][1] = 'r'; // behind 2 screens -> NOT capturable

  const cannonMoves = xq.getLegalMovesFrom(board, 7, 1);
  assert.equal(cannonMoves.some((m) => m.row === 4 && m.col === 1), false); // cannot capture screen directly
  assert.equal(cannonMoves.some((m) => m.row === 2 && m.col === 1 && m.capture), true);
  assert.equal(cannonMoves.some((m) => m.row === 0 && m.col === 1), false);

  // Red Pawn before river (row 6): forward only
  board[6][6] = 'P';
  const beforeRiver = xq.getLegalMovesFrom(board, 6, 6);
  assert.deepEqual(beforeRiver, [{ row: 5, col: 6, capture: false }]);

  // Red Pawn after river (row 4): forward, left, right (never backward)
  board[4][6] = 'P';
  const afterRiver = xq.getLegalMovesFrom(board, 4, 6);
  assert.equal(afterRiver.length, 3);
  assert.equal(afterRiver.some((m) => m.row === 5 && m.col === 6), false);
});

test('Flying General rule (将帅不对面) forbids exposing facing kings', () => {
  const board = emptyBoard();
  board[9][4] = 'K';
  board[0][4] = 'k';
  board[5][4] = 'R'; // only piece separating the two kings

  // Moving Red Rook off col 4 exposes flying general -> illegal!
  const rookMoves = xq.getLegalMovesFrom(board, 5, 4);
  assert.equal(rookMoves.every((m) => m.col === 4), true);

  const illegal = xq.applyMove(board, 5, 4, 5, 5, xq.RED);
  assert.equal(illegal.ok, false);
  assert.equal(illegal.code, 'SELF_CHECK');
});

test('Checkmate (绝杀) and Stalemate (困毙) both award victory in Chinese Chess', () => {
  // 1. Classic Checkmate: Red King at (9,5), Black King trapped at (0,4), Red Rooks at (1,0) and (2,8) -> (2,8) moves to (0,8) checkmate!
  const mateBoard = emptyBoard();
  mateBoard[9][5] = 'K';
  mateBoard[0][4] = 'k';
  mateBoard[1][0] = 'R'; // cuts off row 1
  mateBoard[2][8] = 'R'; // will deliver mate on row 0

  const mateRes = xq.applyMove(mateBoard, 2, 8, 0, 8, xq.RED);
  assert.equal(mateRes.ok, true);
  assert.equal(mateRes.inCheck, true);
  assert.deepEqual(mateRes.outcome, { winner: xq.RED, winReason: 'checkmate' });

  // 2. Classic Stalemate (困毙): Black King at (0,3) not in check, Red King controls col 4 at (9,4), Red Rook moves to (1,8) sealing row 1!
  const staleBoard = emptyBoard();
  staleBoard[9][4] = 'K'; // controls col 4 via Flying General!
  staleBoard[0][3] = 'k'; // corner of palace: can only go (0,4) [facing K] or (1,3) [sealed by Rook]!
  staleBoard[2][8] = 'R';

  const staleRes = xq.applyMove(staleBoard, 2, 8, 1, 8, xq.RED);
  assert.equal(staleRes.ok, true);
  assert.equal(staleRes.inCheck, false);
  assert.deepEqual(staleRes.outcome, { winner: xq.RED, winReason: 'stalemate' });
});
