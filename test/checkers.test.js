'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const ck = require('../server/checkers');

test('Chinese Checkers star board has exact 121 holes and 10 marbles per camp', () => {
  assert.equal(ck.ALL_CELLS.length, 121);
  assert.equal(ck.RED_HOME_KEYS.size, 10);
  assert.equal(ck.BLUE_HOME_KEYS.size, 10);

  const board = ck.createInitialBoard();
  assert.equal(Object.keys(board).length, 20);
  assert.deepEqual(ck.getCampProgress(board), { 1: 0, 2: 0 });
});

test('Classic mode supports adjacent moves and multi-hop chain jumps', () => {
  const board = {};
  board[ck.keyOf(0, 4)] = ck.RED;  // moving marble
  board[ck.keyOf(0, 3)] = ck.RED;  // hop 1 pivot -> lands at (0, 2)
  board[ck.keyOf(0, 1)] = ck.BLUE; // hop 2 pivot -> lands at (0, 0)
  board[ck.keyOf(1, -1)] = ck.RED; // hop 3 pivot along (1,-1) -> lands at (2, -2)

  const moves = ck.getLegalMovesFrom(board, 0, 4, ck.RULE_CLASSIC);

  // Adjacent step to (1, 3)
  const stepMove = moves.find((m) => m.q === 1 && m.r === 3);
  assert.ok(stepMove);
  assert.equal(stepMove.isJump, false);

  // 3-hop chain jump (0,4) -> (0,2) -> (0,0) -> (2,-2)
  const chainMove = moves.find((m) => m.q === 2 && m.r === -2);
  assert.ok(chainMove, 'Expected 3-hop chain landing at (2,-2)');
  assert.equal(chainMove.isJump, true);
  assert.equal(chainMove.path.length, 4);
});

test('Super jump mode allows symmetric long-distance leaps and blocks obstructed landings', () => {
  const board = {};
  board[ck.keyOf(0, 4)] = ck.RED;  // mover
  board[ck.keyOf(0, 1)] = ck.BLUE; // pivot at distance 3 along (0, -1) -> lands at (0, -2)

  const classicMoves = ck.getLegalMovesFrom(board, 0, 4, ck.RULE_CLASSIC);
  assert.equal(classicMoves.some((m) => m.q === 0 && m.r === -2), false);

  const superMoves = ck.getLegalMovesFrom(board, 0, 4, ck.RULE_SUPER);
  const longLeap = superMoves.find((m) => m.q === 0 && m.r === -2);
  assert.ok(longLeap, 'Expected super jump to land symmetrically at (0,-2)');
  assert.equal(longLeap.isJump, true);

  // Obstructing cell (0, -1) between pivot (0, 1) and landing (0, -2) must block the super jump
  board[ck.keyOf(0, -1)] = ck.RED;
  const blockedMoves = ck.getLegalMovesFrom(board, 0, 4, ck.RULE_SUPER);
  assert.equal(blockedMoves.some((m) => m.q === 0 && m.r === -2), false);
});

test('Filling all 10 opponent home holes triggers camp_filled victory', () => {
  const board = {};
  const goalKeys = Array.from(ck.BLUE_HOME_KEYS);
  // Put 9 Red marbles already inside Blue camp, and 10th Red marble adjacent right outside
  const missingKey = ck.keyOf(1, -5); // in BLUE_HOME_KEYS (r=-5, q=1, s=4)
  for (const k of goalKeys) {
    if (k !== missingKey) board[k] = ck.RED;
  }
  board[ck.keyOf(1, -4)] = ck.RED; // 1 step south of (1,-5)
  board[ck.keyOf(-4, 8)] = ck.BLUE;

  assert.equal(ck.checkWin(board, ck.RED), false);
  const res = ck.applyMove(board, 1, -4, 1, -5, ck.RED, ck.RULE_CLASSIC);
  assert.equal(res.ok, true);
  assert.deepEqual(res.outcome, { winner: ck.RED, winReason: 'camp_filled' });
  assert.equal(res.campProgress[1], 10);
});
