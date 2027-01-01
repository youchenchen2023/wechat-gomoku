'use strict';

const RED = 1;  // Player 1: starts in bottom triangle (r >= 5), goal is top triangle (r <= -5)
const BLUE = 2; // Player 2: starts in top triangle (r <= -5), goal is bottom triangle (r >= 5)

const RULE_CLASSIC = 'classic'; // Adjacent 1-step OR adjacent single-hop chain jumps
const RULE_SUPER = 'super';     // Adjacent 1-step OR symmetric long-distance chain jumps

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, -1],
  [-1, 1],
];

function keyOf(q, r) {
  return `${q},${r}`;
}

function normalizeCheckersRule(raw) {
  return raw === RULE_SUPER ? RULE_SUPER : RULE_CLASSIC;
}

function isInStarBoard(q, r) {
  if (!Number.isInteger(q) || !Number.isInteger(r)) return false;
  const s = -q - r;
  const inTri1 = q >= -4 && r >= -4 && s >= -4;
  const inTri2 = q <= 4 && r <= 4 && s <= 4;
  return inTri1 || inTri2;
}

// Precompute all 121 valid axial coordinates and home camps
const ALL_CELLS = [];
const CELL_SET = new Set();
const RED_HOME_KEYS = new Set();  // Bottom tip: r >= 5
const BLUE_HOME_KEYS = new Set(); // Top tip: r <= -5

for (let r = -8; r <= 8; r++) {
  for (let q = -8; q <= 8; q++) {
    if (!isInStarBoard(q, r)) continue;
    const k = keyOf(q, r);
    ALL_CELLS.push({ q, r, key: k });
    CELL_SET.add(k);
    if (r >= 5) RED_HOME_KEYS.add(k);
    if (r <= -5) BLUE_HOME_KEYS.add(k);
  }
}

function createInitialBoard() {
  const board = {};
  for (const k of RED_HOME_KEYS) {
    board[k] = RED;
  }
  for (const k of BLUE_HOME_KEYS) {
    board[k] = BLUE;
  }
  return board;
}

function getGoalCampKeys(side) {
  return side === RED ? BLUE_HOME_KEYS : RED_HOME_KEYS;
}

function countInGoalCamp(board, side) {
  const goal = getGoalCampKeys(side);
  let count = 0;
  for (const k of goal) {
    if (board[k] === side) count++;
  }
  return count;
}

function getCampProgress(board) {
  return {
    1: countInGoalCamp(board, RED),
    2: countInGoalCamp(board, BLUE),
  };
}

function checkWin(board, side) {
  return countInGoalCamp(board, side) === 10;
}

// Returns immediate single-hop jump landing coordinates from (q, r) on board
// (assuming the moving marble is lifted off `originKey`).
function getJumpNeighbors(board, q, r, originKey, ruleMode) {
  const landings = [];

  for (const [dq, dr] of DIRS) {
    if (ruleMode === RULE_CLASSIC) {
      const midQ = q + dq;
      const midR = r + dr;
      const midKey = keyOf(midQ, midR);
      if (!CELL_SET.has(midKey)) continue;
      if (midKey === originKey || !board[midKey]) continue; // Must jump over an occupied hole

      const landQ = q + dq * 2;
      const landR = r + dr * 2;
      const landKey = keyOf(landQ, landR);
      if (!CELL_SET.has(landKey)) continue;
      if (landKey !== originKey && board[landKey]) continue; // Must land on empty hole

      landings.push({ q: landQ, r: landR, key: landKey });
    } else {
      // Super jump (隔空对称跳): scan along direction until first marble at distance d,
      // then verify landing at 2*d is valid and all cells between d+1..2*d are empty.
      let pivotDist = 0;
      for (let d = 1; d <= 16; d++) {
        const cq = q + dq * d;
        const cr = r + dr * d;
        const ck = keyOf(cq, cr);
        if (!CELL_SET.has(ck)) break;
        if (ck !== originKey && board[ck]) {
          pivotDist = d;
          break;
        }
      }
      if (pivotDist === 0) continue;

      const landDist = pivotDist * 2;
      const landQ = q + dq * landDist;
      const landR = r + dr * landDist;
      const landKey = keyOf(landQ, landR);
      if (!CELL_SET.has(landKey)) continue;

      let pathClear = true;
      for (let d = pivotDist + 1; d <= landDist; d++) {
        const ck = keyOf(q + dq * d, r + dr * d);
        if (!CELL_SET.has(ck) || (ck !== originKey && board[ck])) {
          pathClear = false;
          break;
        }
      }
      if (pathClear) {
        landings.push({ q: landQ, r: landR, key: landKey });
      }
    }
  }

  return landings;
}

/**
 * Computes all legal moves for the marble at (fromQ, fromR).
 * Returns array of { q, r, path: [{ q, r }, ...], isJump: boolean }.
 */
function getLegalMovesFrom(board, fromQ, fromR, ruleMode = RULE_CLASSIC) {
  const originKey = keyOf(fromQ, fromR);
  if (!CELL_SET.has(originKey) || !board[originKey]) {
    return [];
  }

  const results = [];
  const seen = new Set([originKey]);

  // 1. Single adjacent step moves
  for (const [dq, dr] of DIRS) {
    const nq = fromQ + dq;
    const nr = fromR + dr;
    const nk = keyOf(nq, nr);
    if (!CELL_SET.has(nk) || board[nk]) continue;
    seen.add(nk);
    results.push({
      q: nq,
      r: nr,
      isJump: false,
      path: [{ q: fromQ, r: fromR }, { q: nq, r: nr }],
    });
  }

  // 2. BFS chain jumps (shortest hop path recorded for crisp multi-hop animation)
  const queue = [{ q: fromQ, r: fromR, path: [{ q: fromQ, r: fromR }] }];
  const jumpVisited = new Set([originKey]);

  while (queue.length > 0) {
    const cur = queue.shift();
    const hops = getJumpNeighbors(board, cur.q, cur.r, originKey, ruleMode);
    for (const next of hops) {
      if (jumpVisited.has(next.key)) continue;
      jumpVisited.add(next.key);
      const nextPath = [...cur.path, { q: next.q, r: next.r }];
      if (!seen.has(next.key)) {
        seen.add(next.key);
        results.push({
          q: next.q,
          r: next.r,
          isJump: true,
          path: nextPath,
        });
      }
      queue.push({ q: next.q, r: next.r, path: nextPath });
    }
  }

  return results;
}

function getAllLegalMovesMap(board, side, ruleMode = RULE_CLASSIC) {
  const map = {};
  for (const [k, color] of Object.entries(board)) {
    if (color !== side) continue;
    const [qStr, rStr] = k.split(',');
    const q = Number(qStr);
    const r = Number(rStr);
    const moves = getLegalMovesFrom(board, q, r, ruleMode);
    if (moves.length > 0) {
      map[k] = moves;
    }
  }
  return map;
}

function applyMove(board, fromQ, fromR, toQ, toR, expectedSide, ruleMode = RULE_CLASSIC) {
  const fromKey = keyOf(fromQ, fromR);
  const toKey = keyOf(toQ, toR);

  if (!CELL_SET.has(fromKey) || !CELL_SET.has(toKey)) {
    return { ok: false, code: 'INVALID_COORD', message: '落点超出六角星棋盘范围' };
  }

  const color = board[fromKey];
  if (!color) {
    return { ok: false, code: 'NO_PIECE', message: '起始位置没有棋子' };
  }
  if (expectedSide && color !== expectedSide) {
    return { ok: false, code: 'NOT_YOUR_PIECE', message: '只能移动自己的棋子' };
  }

  const legal = getLegalMovesFrom(board, fromQ, fromR, ruleMode);
  const match = legal.find((m) => m.q === toQ && m.r === toR);
  if (!match) {
    return { ok: false, code: 'ILLEGAL_MOVE', message: '无法按当前跳棋规则跳到该位置' };
  }

  delete board[fromKey];
  board[toKey] = color;

  const won = checkWin(board, color);
  const campProgress = getCampProgress(board);

  return {
    ok: true,
    path: match.path,
    isJump: match.isJump,
    hopCount: match.isJump ? match.path.length - 1 : 0,
    campProgress,
    outcome: won ? { winner: color, winReason: 'camp_filled' } : null,
  };
}

function rebuildBoard(moves) {
  const board = createInitialBoard();
  for (const m of moves) {
    const fk = keyOf(m.fromQ, m.fromR);
    const tk = keyOf(m.toQ, m.toR);
    if (board[fk]) {
      board[tk] = board[fk];
      delete board[fk];
    }
  }
  return board;
}

module.exports = {
  RED,
  BLUE,
  RULE_CLASSIC,
  RULE_SUPER,
  ALL_CELLS,
  RED_HOME_KEYS,
  BLUE_HOME_KEYS,
  keyOf,
  normalizeCheckersRule,
  isInStarBoard,
  createInitialBoard,
  getCampProgress,
  checkWin,
  getLegalMovesFrom,
  getAllLegalMovesMap,
  applyMove,
  rebuildBoard,
};
