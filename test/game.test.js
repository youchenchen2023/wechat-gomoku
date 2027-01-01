'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  BOARD_SIZE,
  BLACK,
  WHITE,
  RULE_FREE,
  RULE_RENJU,
  createEmptyBoard,
  checkWin,
  analyzeBlackForbidden,
  getAllForbiddenPoints,
  isBoardFull,
  getUndoSteps,
  rebuildBoard,
} = require('../server/game');

function place(board, coords, color) {
  for (const [r, c] of coords) {
    board[r][c] = color;
  }
}

test('checkWin detects 5 in a row across all 4 directions in free mode', () => {
  const hBoard = createEmptyBoard();
  for (let c = 3; c <= 7; c++) hBoard[7][c] = BLACK;
  const hWin = checkWin(hBoard, 7, 5, BLACK, RULE_FREE);
  assert.equal(hWin.length, 5);
  assert.deepEqual(hWin[0], { row: 7, col: 3 });
  assert.deepEqual(hWin[4], { row: 7, col: 7 });

  const vBoard = createEmptyBoard();
  for (let r = 2; r <= 6; r++) vBoard[r][10] = WHITE;
  const vWin = checkWin(vBoard, 6, 10, WHITE, RULE_FREE);
  assert.equal(vWin.length, 5);

  const d1Board = createEmptyBoard();
  for (let i = 0; i < 5; i++) d1Board[4 + i][4 + i] = BLACK;
  const d1Win = checkWin(d1Board, 6, 6, BLACK, RULE_FREE);
  assert.equal(d1Win.length, 5);

  // 6 in a row wins in free mode and for White in Renju
  const d2Board = createEmptyBoard();
  for (let i = 0; i < 6; i++) d2Board[2 + i][12 - i] = WHITE;
  assert.equal(checkWin(d2Board, 4, 10, WHITE, RULE_FREE).length, 6);
  assert.equal(checkWin(d2Board, 4, 10, WHITE, RULE_RENJU).length, 6);
});

test('checkWin returns null for 4 in a row or blocked lines', () => {
  const board = createEmptyBoard();
  for (let c = 0; c < 4; c++) board[0][c] = BLACK;
  board[0][4] = WHITE;
  assert.equal(checkWin(board, 0, 3, BLACK, RULE_FREE), null);
});

test('Renju overline: 6+ is forbidden for Black, but exact 5 wins even with simultaneous overline', () => {
  const board = createEmptyBoard();
  // Horizontal: ●●● _ ●● at row 7, cols 3,4,5 and 7,8 -> placing at (7,6) makes 6 in a row
  place(board, [[7, 3], [7, 4], [7, 5], [7, 7], [7, 8]], BLACK);
  const f1 = analyzeBlackForbidden(board, 7, 6);
  assert.equal(f1?.type, 'overline');

  // Verify Black 6-in-a-row does NOT win in Renju
  board[7][6] = BLACK;
  assert.equal(checkWin(board, 7, 6, BLACK, RULE_RENJU), null);
  board[7][6] = 0;

  // Now add 4 vertical black stones so (7,6) makes BOTH horizontal 6 AND vertical exact 5 -> exact 5 wins!
  place(board, [[3, 6], [4, 6], [5, 6], [6, 6]], BLACK);
  assert.equal(analyzeBlackForbidden(board, 7, 6), null);
  board[7][6] = BLACK;
  assert.equal(checkWin(board, 7, 6, BLACK, RULE_RENJU)?.length, 5);
});

test('Renju double-four: crossing 4-4 and same-line 4-4 are forbidden, single open four is legal', () => {
  // 1. Crossing 4-4: horizontal ●●● at (7,4..6) + vertical ●●● at (4..6,7), meeting at (7,7)
  const cross = createEmptyBoard();
  place(cross, [[7, 4], [7, 5], [7, 6], [4, 7], [5, 7], [6, 7]], BLACK);
  assert.equal(analyzeBlackForbidden(cross, 7, 7)?.type, 'double-four');

  // 2. Single open four (_●●●_ + 1 stone) is legal
  const singleFour = createEmptyBoard();
  place(singleFour, [[7, 4], [7, 5], [7, 6]], BLACK);
  assert.equal(analyzeBlackForbidden(singleFour, 7, 7), null);

  // 3. Same-line 4-4: ● _ ● [X] ● _ ● at cols 2, 4, (5), 6, 8
  const sameLine = createEmptyBoard();
  place(sameLine, [[7, 2], [7, 4], [7, 6], [7, 8]], BLACK);
  assert.equal(analyzeBlackForbidden(sameLine, 7, 5)?.type, 'double-four');

  // 4. Same-line 4-4: ●● _ ● [X] _ ●● at cols 2,3, 5, (6), 8,9
  const sameLine2 = createEmptyBoard();
  place(sameLine2, [[7, 2], [7, 3], [7, 5], [7, 8], [7, 9]], BLACK);
  assert.equal(analyzeBlackForbidden(sameLine2, 7, 6)?.type, 'double-four');
});

test('Renju double-three: crossing 3-3 is forbidden, 4-3 and dead-three + live-three are legal', () => {
  // 1. Straight crossing 3-3 at (7,7): horizontal (7,8),(7,9) + vertical (8,7),(9,7)
  const cross33 = createEmptyBoard();
  place(cross33, [[7, 8], [7, 9], [8, 7], [9, 7]], BLACK);
  assert.equal(analyzeBlackForbidden(cross33, 7, 7)?.type, 'double-three');

  // 2. Jump 3-3 at (7,7): horizontal (7,8),(7,10) + vertical (5,7),(6,7)
  const jump33 = createEmptyBoard();
  place(jump33, [[7, 8], [7, 10], [5, 7], [6, 7]], BLACK);
  assert.equal(analyzeBlackForbidden(jump33, 7, 7)?.type, 'double-three');

  // 3. Single straight open three MUST be legal (regression test against double-counting ends)
  const single3 = createEmptyBoard();
  place(single3, [[7, 6], [7, 8]], BLACK);
  assert.equal(analyzeBlackForbidden(single3, 7, 7), null);

  // 4. Four-Three (四三杀招) MUST be legal!
  const fourThree = createEmptyBoard();
  place(fourThree, [[7, 4], [7, 5], [7, 6], [8, 7], [9, 7]], BLACK);
  assert.equal(analyzeBlackForbidden(fourThree, 7, 7), null);

  // 5. Blocked/dead three (眠三) + one open three MUST be legal!
  const deadPlusLive = createEmptyBoard();
  place(deadPlusLive, [[7, 8], [7, 9], [8, 7], [9, 7]], BLACK);
  place(deadPlusLive, [[7, 10]], WHITE); // blocks horizontal open three into a dead three
  assert.equal(analyzeBlackForbidden(deadPlusLive, 7, 7), null);
});

test('Renju recursive fake open three: pseudo 3-3 whose 4-making spot is itself forbidden is legal', () => {
  // Construct a board where placing at (7,7) creates:
  // - Vertical true open three: (5,7), (6,7), [7,7]
  // - Horizontal jump three: (7,5), [7,7], (7,8) -> its ONLY open-four extension point is (7,6)!
  // Make (7,6) itself a vertical overline or double-four for Black (e.g. 5 black stones above/below (7,6) so (7,6) is 6-in-a-row overline)!
  const board = createEmptyBoard();
  place(board, [[5, 7], [6, 7], [7, 5], [7, 8]], BLACK);
  // First verify WITHOUT the fake-three trap, (7,7) IS a double-three forbidden move!
  assert.equal(analyzeBlackForbidden(board, 7, 7)?.type, 'double-three');

  // Now place 5 black stones along col 6 around (7,6): (4,6),(5,6),(6,6),(8,6),(9,6) -> (7,6) becomes 6-in-a-row overline!
  place(board, [[4, 6], [5, 6], [6, 6], [8, 6], [9, 6]], BLACK);
  // Because (7,6) is forbidden for Black (overline), the horizontal three is a FAKE open three!
  // Wait: verify (7,7) doesn't accidentally form a diagonal line with col 6 stones — check no diagonal 3 was created:
  // Diagonal (1,1) through (7,7): (6,6) is BLACK, (8,8) empty -> only 2 stones; anti-diagonal: (8,6) is BLACK, (6,8) empty -> only 2 stones!
  assert.equal(analyzeBlackForbidden(board, 7, 7), null);
});

test('getAllForbiddenPoints lists forbidden intersections accurately', () => {
  const board = createEmptyBoard();
  place(board, [[7, 8], [7, 9], [8, 7], [9, 7]], BLACK);
  const points = getAllForbiddenPoints(board);
  assert.ok(points.some((p) => p.row === 7 && p.col === 7 && p.type === 'double-three'));
});

test('getUndoSteps and rebuildBoard work properly', () => {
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

  const board = rebuildBoard(twoMoves);
  assert.equal(board[7][7], BLACK);
  assert.equal(board[7][8], WHITE);
  assert.equal(isBoardFull(BOARD_SIZE * BOARD_SIZE - 1), false);
  assert.equal(isBoardFull(BOARD_SIZE * BOARD_SIZE), true);
});
