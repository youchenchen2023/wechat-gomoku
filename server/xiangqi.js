'use strict';

const ROWS = 10;
const COLS = 9;
const RED = 1;
const BLACK = 2;

const PIECE_NAMES = {
  K: '帅',
  A: '仕',
  B: '相',
  N: '马',
  R: '车',
  C: '炮',
  P: '兵',
  k: '将',
  a: '士',
  b: '象',
  n: '馬',
  r: '車',
  c: '砲',
  p: '卒',
};

const INITIAL_LAYOUT = [
  ['r', 'n', 'b', 'a', 'k', 'a', 'b', 'n', 'r'],
  [null, null, null, null, null, null, null, null, null],
  [null, 'c', null, null, null, null, null, 'c', null],
  ['p', null, 'p', null, 'p', null, 'p', null, 'p'],
  [null, null, null, null, null, null, null, null, null],
  [null, null, null, null, null, null, null, null, null],
  ['P', null, 'P', null, 'P', null, 'P', null, 'P'],
  [null, 'C', null, null, null, null, null, 'C', null],
  [null, null, null, null, null, null, null, null, null],
  ['R', 'N', 'B', 'A', 'K', 'A', 'B', 'N', 'R'],
];

function createInitialBoard() {
  return INITIAL_LAYOUT.map((row) => row.slice());
}

function cloneBoard(board) {
  return board.map((row) => row.slice());
}

function isValidCoord(row, col) {
  return (
    Number.isInteger(row) &&
    Number.isInteger(col) &&
    row >= 0 &&
    row < ROWS &&
    col >= 0 &&
    col < COLS
  );
}

function getPieceColor(piece) {
  if (!piece) return 0;
  return piece === piece.toUpperCase() ? RED : BLACK;
}

function oppositeSide(side) {
  return side === RED ? BLACK : RED;
}

function isInPalace(row, col, side) {
  if (col < 3 || col > 5) return false;
  return side === RED ? row >= 7 && row <= 9 : row >= 0 && row <= 2;
}

function findKing(board, side) {
  const target = side === RED ? 'K' : 'k';
  const rStart = side === RED ? 7 : 0;
  const rEnd = side === RED ? 9 : 2;
  for (let r = rStart; r <= rEnd; r++) {
    for (let c = 3; c <= 5; c++) {
      if (board[r][c] === target) {
        return { row: r, col: c };
      }
    }
  }
  // Fallback full scan (useful for custom test boards)
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c] === target) {
        return { row: r, col: c };
      }
    }
  }
  return null;
}

function areGeneralsFacing(board) {
  const redKing = findKing(board, RED);
  const blackKing = findKing(board, BLACK);
  if (!redKing || !blackKing || redKing.col !== blackKing.col) {
    return false;
  }
  const col = redKing.col;
  const minR = Math.min(redKing.row, blackKing.row);
  const maxR = Math.max(redKing.row, blackKing.row);
  for (let r = minR + 1; r < maxR; r++) {
    if (board[r][col]) {
      return false;
    }
  }
  return true;
}

function getPseudoMoves(board, row, col) {
  const piece = board[row][col];
  if (!piece) return [];

  const side = getPieceColor(piece);
  const type = piece.toLowerCase();
  const moves = [];

  const pushIfValid = (tr, tc) => {
    if (!isValidCoord(tr, tc)) return;
    const target = board[tr][tc];
    if (target && getPieceColor(target) === side) return;
    moves.push({ row: tr, col: tc, capture: Boolean(target) });
  };

  if (type === 'k') {
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of dirs) {
      const tr = row + dr;
      const tc = col + dc;
      if (isInPalace(tr, tc, side)) {
        pushIfValid(tr, tc);
      }
    }
  } else if (type === 'a') {
    const dirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (const [dr, dc] of dirs) {
      const tr = row + dr;
      const tc = col + dc;
      if (isInPalace(tr, tc, side)) {
        pushIfValid(tr, tc);
      }
    }
  } else if (type === 'b') {
    // Elephant: 2-step diagonal, blocked by elephant eye, cannot cross river
    const dirs = [[-2, -2], [-2, 2], [2, -2], [2, 2]];
    for (const [dr, dc] of dirs) {
      const tr = row + dr;
      const tc = col + dc;
      if (!isValidCoord(tr, tc)) continue;
      if (side === RED && tr < 5) continue;
      if (side === BLACK && tr > 4) continue;
      const eyeR = row + dr / 2;
      const eyeC = col + dc / 2;
      if (board[eyeR][eyeC]) continue; // 塞象眼
      pushIfValid(tr, tc);
    }
  } else if (type === 'n') {
    // Horse: L-shape, blocked by adjacent orthogonal leg (蹩马腿)
    const steps = [
      [-2, -1, -1, 0],
      [-2, 1, -1, 0],
      [2, -1, 1, 0],
      [2, 1, 1, 0],
      [-1, -2, 0, -1],
      [1, -2, 0, -1],
      [-1, 2, 0, 1],
      [1, 2, 0, 1],
    ];
    for (const [dr, dc, legR, legC] of steps) {
      const lr = row + legR;
      const lc = col + legC;
      const tr = row + dr;
      const tc = col + dc;
      if (!isValidCoord(tr, tc)) continue;
      if (board[lr][lc]) continue; // 蹩马腿
      pushIfValid(tr, tc);
    }
  } else if (type === 'r') {
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of dirs) {
      let tr = row + dr;
      let tc = col + dc;
      while (isValidCoord(tr, tc)) {
        const target = board[tr][tc];
        if (!target) {
          moves.push({ row: tr, col: tc, capture: false });
        } else {
          if (getPieceColor(target) !== side) {
            moves.push({ row: tr, col: tc, capture: true });
          }
          break;
        }
        tr += dr;
        tc += dc;
      }
    }
  } else if (type === 'c') {
    // Cannon: moves like Rook on empty squares, captures by jumping over EXACTLY ONE screen piece
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of dirs) {
      let tr = row + dr;
      let tc = col + dc;
      let jumped = false;
      while (isValidCoord(tr, tc)) {
        const target = board[tr][tc];
        if (!jumped) {
          if (!target) {
            moves.push({ row: tr, col: tc, capture: false });
          } else {
            jumped = true;
          }
        } else if (target) {
          if (getPieceColor(target) !== side) {
            moves.push({ row: tr, col: tc, capture: true });
          }
          break;
        }
        tr += dr;
        tc += dc;
      }
    }
  } else if (type === 'p') {
    const forward = side === RED ? -1 : 1;
    pushIfValid(row + forward, col);

    const crossedRiver = side === RED ? row <= 4 : row >= 5;
    if (crossedRiver) {
      pushIfValid(row, col - 1);
      pushIfValid(row, col + 1);
    }
  }

  return moves;
}

function isSideInCheck(board, side) {
  const king = findKing(board, side);
  if (!king) return true;

  // Flying General rule: facing kings is illegal / counts as in check
  if (areGeneralsFacing(board)) {
    return true;
  }

  const enemy = oppositeSide(side);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const piece = board[r][c];
      if (!piece || getPieceColor(piece) !== enemy) continue;
      const pseudo = getPseudoMoves(board, r, c);
      for (const m of pseudo) {
        if (m.row === king.row && m.col === king.col) {
          return true;
        }
      }
    }
  }

  return false;
}

function getLegalMovesFrom(board, fromRow, fromCol) {
  if (!isValidCoord(fromRow, fromCol)) return [];
  const piece = board[fromRow][fromCol];
  if (!piece) return [];

  const side = getPieceColor(piece);
  const pseudo = getPseudoMoves(board, fromRow, fromCol);
  const legal = [];

  for (const m of pseudo) {
    const captured = board[m.row][m.col];
    board[m.row][m.col] = piece;
    board[fromRow][fromCol] = null;

    const leavesOwnKingInCheck = isSideInCheck(board, side);

    board[fromRow][fromCol] = piece;
    board[m.row][m.col] = captured;

    if (!leavesOwnKingInCheck) {
      legal.push(m);
    }
  }

  return legal;
}

function getAllLegalMovesMap(board, side) {
  const map = {};
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const piece = board[r][c];
      if (!piece || getPieceColor(piece) !== side) continue;
      const moves = getLegalMovesFrom(board, r, c);
      if (moves.length > 0) {
        map[`${r},${c}`] = moves;
      }
    }
  }
  return map;
}

function hasAnyLegalMove(board, side) {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const piece = board[r][c];
      if (!piece || getPieceColor(piece) !== side) continue;
      if (getLegalMovesFrom(board, r, c).length > 0) {
        return true;
      }
    }
  }
  return false;
}

function applyMove(board, fromRow, fromCol, toRow, toCol, expectedSide) {
  if (!isValidCoord(fromRow, fromCol) || !isValidCoord(toRow, toCol)) {
    return { ok: false, code: 'INVALID_COORD', message: '走子位置超出棋盘范围' };
  }

  const piece = board[fromRow][fromCol];
  if (!piece) {
    return { ok: false, code: 'NO_PIECE', message: '起始位置没有棋子' };
  }

  const side = getPieceColor(piece);
  if (expectedSide && side !== expectedSide) {
    return { ok: false, code: 'NOT_YOUR_PIECE', message: '只能移动自己的棋子' };
  }

  const legal = getLegalMovesFrom(board, fromRow, fromCol);
  const match = legal.find((m) => m.row === toRow && m.col === toCol);
  if (!match) {
    // Give a helpful hint if the move was pseudo-legal but left own king in check
    const pseudo = getPseudoMoves(board, fromRow, fromCol);
    const wasPseudo = pseudo.some((m) => m.row === toRow && m.col === toCol);
    if (wasPseudo) {
      return {
        ok: false,
        code: 'SELF_CHECK',
        message: '不能送将、不解将或导致将帅照面',
      };
    }
    return { ok: false, code: 'ILLEGAL_MOVE', message: '该走法不符合象棋规则' };
  }

  const captured = board[toRow][toCol] || null;
  board[toRow][toCol] = piece;
  board[fromRow][fromCol] = null;

  const enemy = oppositeSide(side);
  const enemyInCheck = isSideInCheck(board, enemy);
  const enemyHasMove = hasAnyLegalMove(board, enemy);

  let outcome = null;
  if (!enemyHasMove) {
    outcome = {
      winner: side,
      winReason: enemyInCheck ? 'checkmate' : 'stalemate',
    };
  }

  return {
    ok: true,
    piece,
    pieceName: PIECE_NAMES[piece] || piece,
    captured,
    capturedName: captured ? PIECE_NAMES[captured] || captured : null,
    inCheck: enemyInCheck,
    outcome,
  };
}

function rebuildBoard(moves) {
  const board = createInitialBoard();
  for (const m of moves) {
    if (isValidCoord(m.fromRow, m.fromCol) && isValidCoord(m.toRow, m.toCol)) {
      board[m.toRow][m.toCol] = board[m.fromRow][m.fromCol];
      board[m.fromRow][m.fromCol] = null;
    }
  }
  return board;
}

module.exports = {
  ROWS,
  COLS,
  RED,
  BLACK,
  PIECE_NAMES,
  createInitialBoard,
  cloneBoard,
  isValidCoord,
  getPieceColor,
  oppositeSide,
  isInPalace,
  findKing,
  areGeneralsFacing,
  getPseudoMoves,
  isSideInCheck,
  getLegalMovesFrom,
  getAllLegalMovesMap,
  hasAnyLegalMove,
  applyMove,
  rebuildBoard,
};
