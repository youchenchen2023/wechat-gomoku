'use strict';

const crypto = require('crypto');
const {
  BOARD_SIZE,
  EMPTY,
  BLACK,
  WHITE,
  RULE_RENJU,
  TENGEN,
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
} = require('./game');
const xiangqi = require('./xiangqi');
const checkers = require('./checkers');
const firewater = require('./firewater');
const kitchen = require('../public/kitchen-core');

const GAME_GOMOKU = 'gomoku';
const GAME_XIANGQI = 'xiangqi';
const GAME_CHECKERS = 'checkers';
const GAME_FIREWATER = 'firewater';
const GAME_KITCHEN = 'kitchen';

const MAX_NICKNAME_LEN = 12;
const ROOM_IDLE_DISCONNECTED_MS = 30 * 60 * 1000;
const ROOM_IDLE_MAX_MS = 4 * 60 * 60 * 1000;

function normalizeGameType(raw) {
  if (raw === GAME_XIANGQI) return GAME_XIANGQI;
  if (raw === GAME_CHECKERS) return GAME_CHECKERS;
  if (raw === GAME_FIREWATER) return GAME_FIREWATER;
  if (raw === GAME_KITCHEN) return GAME_KITCHEN;
  return GAME_GOMOKU;
}

function sanitizeNickname(raw, fallback) {
  if (typeof raw !== 'string') {
    return fallback;
  }
  const cleaned = raw.replace(/[\r\n\t\u0000-\u001f]/g, '').trim().slice(0, MAX_NICKNAME_LEN);
  return cleaned || fallback;
}

function normalizeRoomId(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') {
    return '';
  }
  return String(raw).replace(/\D/g, '').slice(0, 6);
}

class RoomManager {
  constructor(options = {}) {
    this.rooms = new Map();
    this.socketMap = new WeakMap();
    this.cleanupIntervalMs = options.cleanupIntervalMs ?? 5 * 60 * 1000;
    this.kitchenTickMs = options.kitchenTickMs ?? 250;

    if (this.cleanupIntervalMs > 0) {
      this._cleanupTimer = setInterval(() => {
        this.cleanupExpiredRooms();
      }, this.cleanupIntervalMs);
      if (typeof this._cleanupTimer.unref === 'function') {
        this._cleanupTimer.unref();
      }
    }

    if (this.kitchenTickMs > 0) {
      this._kitchenTimer = setInterval(() => {
        this._tickAllKitchenRooms(this.kitchenTickMs / 1000);
      }, this.kitchenTickMs);
      if (typeof this._kitchenTimer.unref === 'function') {
        this._kitchenTimer.unref();
      }
    }
  }

  close() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
    if (this._kitchenTimer) {
      clearInterval(this._kitchenTimer);
      this._kitchenTimer = null;
    }
  }

  _generateRoomId() {
    for (let attempt = 0; attempt < 100; attempt++) {
      const num = crypto.randomInt(100000, 1000000);
      const id = String(num);
      if (!this.rooms.has(id)) {
        return id;
      }
    }
    return String(Date.now()).slice(-6);
  }

  _generateToken() {
    return crypto.randomBytes(16).toString('hex');
  }

  _sendError(ws, code, message) {
    ws.sendJSON({ type: 'error', code, message });
  }

  _resetBoardForRound(room) {
    if (room.gameType === GAME_XIANGQI) {
      room.board = xiangqi.createInitialBoard();
    } else if (room.gameType === GAME_CHECKERS) {
      room.board = checkers.createInitialBoard();
    } else if (room.gameType === GAME_FIREWATER) {
      room.board = null;
      const keepCompleted = room.fw ? room.fw.completedLevels : [];
      const keepLevel = room.fw ? room.fw.levelIndex : 0;
      room.fw = firewater.createInitialFirewaterState(keepLevel, keepCompleted);
    } else if (room.gameType === GAME_KITCHEN) {
      room.board = null;
      const keepCompleted = room.kc ? room.kc.completedLevels : [];
      const keepStars = room.kc ? room.kc.bestStars : {};
      const keepLevel = room.kc ? room.kc.levelIndex : 0;
      room.kc = kitchen.createInitialKitchenState(keepLevel, keepCompleted, keepStars);
    } else {
      room.board = createEmptyBoard();
    }
    room.moves = [];
    room.turn = 1; // 1 = Black (Gomoku), Red (Xiangqi/Checkers), Fireboy (Firewater)
    room.phase = 'normal';
    room.swapResolved = false;
    room.swappedThisRound = false;
    room.inCheck = false;
    room.legalMoves = {};
    room.campProgress = { 1: 0, 2: 0 };
    room.winner = null;
    room.winReason = null;
    room.winningLine = null;
    room.pendingRequest = null;
    room.forbiddenPoints = [];
  }

  _refreshDerivedState(room) {
    if (room.gameType === GAME_FIREWATER || room.gameType === GAME_KITCHEN) {
      room.forbiddenPoints = [];
      room.inCheck = false;
      room.legalMoves = {};
      return;
    }

    if (room.gameType === GAME_XIANGQI) {
      room.forbiddenPoints = [];
      if (room.status === 'playing') {
        room.inCheck = xiangqi.isSideInCheck(room.board, room.turn);
        room.legalMoves = xiangqi.getAllLegalMovesMap(room.board, room.turn);
      } else {
        room.legalMoves = {};
      }
      return;
    }

    if (room.gameType === GAME_CHECKERS) {
      room.forbiddenPoints = [];
      room.inCheck = false;
      room.campProgress = checkers.getCampProgress(room.board);
      room.legalMoves =
        room.status === 'playing'
          ? checkers.getAllLegalMovesMap(room.board, room.turn, room.ruleMode)
          : {};
      return;
    }

    room.inCheck = false;
    room.legalMoves = {};
    if (
      room.ruleMode === RULE_RENJU &&
      room.status === 'playing' &&
      room.phase === 'normal' &&
      room.turn === BLACK
    ) {
      room.forbiddenPoints = getAllForbiddenPoints(room.board);
    } else {
      room.forbiddenPoints = [];
    }
  }

  _serializeRoom(room, viewerPlayerId) {
    const players = room.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      color: p.color,
      score: p.score,
      connected: p.connected,
      isSelf: p.id === viewerPlayerId,
    }));

    const lastMove = room.moves.length > 0 ? room.moves[room.moves.length - 1] : null;

    const base = {
      roomId: room.id,
      gameType: room.gameType,
      ruleMode: room.ruleMode,
      round: room.round,
      status: room.status,
      phase: room.phase,
      swappedThisRound: room.swappedThisRound,
      boardSize: room.gameType === GAME_XIANGQI ? xiangqi.ROWS : BOARD_SIZE,
      turn: room.turn,
      moves: room.moves,
      lastMove,
      forbiddenPoints: room.forbiddenPoints,
      inCheck: room.inCheck,
      winner: room.winner,
      winReason: room.winReason,
      winningLine: room.winningLine,
      pendingRequest: room.pendingRequest ? { ...room.pendingRequest } : null,
      players,
    };

    if (room.gameType === GAME_XIANGQI) {
      base.board = room.board;
      base.legalMoves = room.legalMoves;
    } else if (room.gameType === GAME_CHECKERS) {
      base.board = room.board;
      base.legalMoves = room.legalMoves;
      base.campProgress = room.campProgress;
    } else if (room.gameType === GAME_FIREWATER && room.fw) {
      base.firewater = firewater.serializeFirewaterState(room.fw);
    } else if (room.gameType === GAME_KITCHEN && room.kc) {
      base.kitchen = kitchen.serializeKitchenState(room.kc);
    }

    return base;
  }

  _broadcastRoom(room, event = null) {
    room.updatedAt = Date.now();
    this._refreshDerivedState(room);
    for (const player of room.players) {
      if (player.connected && player.ws) {
        const payload = {
          type: 'state',
          state: this._serializeRoom(room, player.id),
        };
        if (event) {
          payload.event = event;
        }
        player.ws.sendJSON(payload);
      }
    }
  }

  _detachSocketQuietly(ws) {
    const binding = this.socketMap.get(ws);
    if (!binding) {
      return;
    }
    this.socketMap.delete(ws);
    const room = this.rooms.get(binding.roomId);
    if (!room) {
      return;
    }
    const player = room.players.find((p) => p.id === binding.playerId);
    if (player && player.ws === ws) {
      player.ws = null;
      player.connected = false;
    }
  }

  _getContext(ws) {
    const binding = this.socketMap.get(ws);
    if (!binding) {
      return null;
    }
    const room = this.rooms.get(binding.roomId);
    if (!room) {
      this.socketMap.delete(ws);
      return null;
    }
    const player = room.players.find((p) => p.id === binding.playerId);
    if (!player) {
      this.socketMap.delete(ws);
      return null;
    }
    const opponent = room.players.find((p) => p.id !== binding.playerId) || null;
    return { room, player, opponent };
  }

  getRoomSummary(rawRoomId) {
    const roomId = normalizeRoomId(rawRoomId);
    const room = this.rooms.get(roomId);
    if (!room) {
      return { exists: false };
    }
    return {
      exists: true,
      roomId: room.id,
      gameType: room.gameType,
      ruleMode: room.ruleMode,
      status: room.status,
      playerCount: room.players.length,
      full: room.players.length >= 2 && room.players.every((p) => p.connected),
    };
  }

  createRoom(ws, payload = {}) {
    this._detachSocketQuietly(ws);

    const roomId = this._generateRoomId();
    const token = this._generateToken();
    const gameType = normalizeGameType(payload.gameType);
    let ruleMode;
    if (gameType === GAME_XIANGQI) {
      ruleMode = 'standard';
    } else if (gameType === GAME_CHECKERS) {
      ruleMode = checkers.normalizeCheckersRule(payload.ruleMode);
    } else if (gameType === GAME_FIREWATER) {
      ruleMode = 'coop';
    } else if (gameType === GAME_KITCHEN) {
      ruleMode = 'coop';
    } else {
      ruleMode = normalizeRuleMode(payload.ruleMode);
    }
    const initKitchenAvatars =
      gameType === GAME_KITCHEN ? kitchen.sanitizeAvatars(payload.kitchenAvatars) : null;
    const defaultName =
      gameType === GAME_KITCHEN
        ? kitchen.AVATARS[initKitchenAvatars[1]].name
        : gameType === GAME_FIREWATER
          ? '火娃'
          : gameType === GAME_XIANGQI || gameType === GAME_CHECKERS
            ? '红方棋手'
            : '棋手一号';

    const nickname = sanitizeNickname(payload.nickname, defaultName);

    const player = {
      id: 'p1',
      token,
      nickname,
      color: 1, // Gomoku Black, Xiangqi Red, Checkers Red, Firewater Fireboy, Kitchen Red Chef
      score: 0,
      connected: true,
      ws,
    };

    const initialBoard =
      gameType === GAME_XIANGQI
        ? xiangqi.createInitialBoard()
        : gameType === GAME_CHECKERS
          ? checkers.createInitialBoard()
          : gameType === GAME_FIREWATER || gameType === GAME_KITCHEN
            ? null
            : createEmptyBoard();

    // Firewater & Kitchen rooms always begin at Level 1 (index 0) and unlock sequentially
    const room = {
      id: roomId,
      gameType,
      ruleMode,
      round: 1,
      status: 'waiting',
      phase: 'normal',
      swapResolved: false,
      swappedThisRound: false,
      board: initialBoard,
      fw: gameType === GAME_FIREWATER ? firewater.createInitialFirewaterState(0) : null,
      kc: gameType === GAME_KITCHEN ? kitchen.createInitialKitchenState(payload.levelIndex || 0, [], {}, initKitchenAvatars) : null,
      moves: [],
      turn: 1,
      inCheck: false,
      legalMoves: {},
      campProgress: { 1: 0, 2: 0 },
      forbiddenPoints: [],
      winner: null,
      winReason: null,
      winningLine: null,
      pendingRequest: null,
      players: [player],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    this.rooms.set(roomId, room);
    this.socketMap.set(ws, { roomId, playerId: player.id });

    ws.sendJSON({
      type: 'joined',
      roomId,
      playerId: player.id,
      playerToken: token,
      reconnected: false,
      state: this._serializeRoom(room, player.id),
    });
  }

  joinRoom(ws, payload = {}) {
    const roomId = normalizeRoomId(payload.roomId);
    if (!roomId || roomId.length !== 6) {
      this._sendError(ws, 'INVALID_ROOM_ID', '请输入 6 位数字房间号');
      return;
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      this._sendError(ws, 'ROOM_NOT_FOUND', '未找到该房间，可能已结束或房间号有误');
      return;
    }

    const token = typeof payload.playerToken === 'string' ? payload.playerToken : '';
    const existingByToken = token ? room.players.find((p) => p.token === token) : null;

    if (existingByToken && (!existingByToken.connected || existingByToken.ws === ws)) {
      this._detachSocketQuietly(ws);
      existingByToken.ws = ws;
      existingByToken.connected = true;
      if (typeof payload.nickname === 'string' && payload.nickname.trim()) {
        existingByToken.nickname = sanitizeNickname(payload.nickname, existingByToken.nickname);
      }
      this.socketMap.set(ws, { roomId: room.id, playerId: existingByToken.id });
      this._refreshDerivedState(room);

      ws.sendJSON({
        type: 'joined',
        roomId: room.id,
        playerId: existingByToken.id,
        playerToken: existingByToken.token,
        reconnected: true,
        state: this._serializeRoom(room, existingByToken.id),
      });

      this._broadcastRoom(room, {
        kind: 'player_reconnected',
        playerId: existingByToken.id,
        nickname: existingByToken.nickname,
      });
      return;
    }

    if (room.players.length >= 2) {
      this._sendError(ws, 'ROOM_FULL', '房间已满，两位棋手已就位');
      return;
    }

    this._detachSocketQuietly(ws);

    const host = room.players[0];
    const newPlayerId = host && host.id === 'p1' ? 'p2' : 'p1';
    const newColor = host ? oppositeColor(host.color) : 1;
    const defaultName =
      room.gameType === GAME_KITCHEN
        ? kitchen.AVATARS[kitchen.sanitizeAvatars(room.kc?.avatars)[newColor]].name
        : room.gameType === GAME_FIREWATER
          ? newColor === 2
            ? '冰娃'
            : '火娃'
          : room.gameType === GAME_XIANGQI
          ? newColor === 2
            ? '黑方棋手'
            : '红方棋手'
          : room.gameType === GAME_CHECKERS
            ? newColor === 2
              ? '蓝方棋手'
              : '红方棋手'
            : newColor === WHITE
              ? '棋手二号'
              : '棋手一号';
    const nickname = sanitizeNickname(payload.nickname, defaultName);
    const newToken = this._generateToken();

    const newPlayer = {
      id: newPlayerId,
      token: newToken,
      nickname,
      color: newColor,
      score: 0,
      connected: true,
      ws,
    };

    room.players.push(newPlayer);
    if (room.players.length === 2 && room.status === 'waiting') {
      room.status = 'playing';
      this._resetBoardForRound(room);
    }

    this.socketMap.set(ws, { roomId: room.id, playerId: newPlayer.id });
    this._refreshDerivedState(room);

    ws.sendJSON({
      type: 'joined',
      roomId: room.id,
      playerId: newPlayer.id,
      playerToken: newToken,
      reconnected: false,
      state: this._serializeRoom(room, newPlayer.id),
    });

    this._broadcastRoom(room, {
      kind: 'player_joined',
      playerId: newPlayer.id,
      nickname: newPlayer.nickname,
    });
  }

  reconnectRoom(ws, payload = {}) {
    const roomId = normalizeRoomId(payload.roomId);
    const token = typeof payload.playerToken === 'string' ? payload.playerToken : '';

    const room = this.rooms.get(roomId);
    if (!room) {
      this._sendError(ws, 'ROOM_NOT_FOUND', '原房间已关闭或不存在');
      return;
    }

    const player = room.players.find((p) => p.token === token);
    if (!player) {
      this._sendError(ws, 'INVALID_SESSION', '会话已失效，请重新加入房间');
      return;
    }

    const previousWs = player.ws;
    if (previousWs && previousWs !== ws) {
      this.socketMap.delete(previousWs);
    }

    player.ws = ws;
    player.connected = true;
    this.socketMap.set(ws, { roomId: room.id, playerId: player.id });
    this._refreshDerivedState(room);

    ws.sendJSON({
      type: 'joined',
      roomId: room.id,
      playerId: player.id,
      playerToken: player.token,
      reconnected: true,
      state: this._serializeRoom(room, player.id),
    });

    this._broadcastRoom(room, {
      kind: 'player_reconnected',
      playerId: player.id,
      nickname: player.nickname,
    });
  }

  placeMove(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      this._sendError(ws, 'NOT_IN_ROOM', '你当前不在任何房间中');
      return;
    }

    const { room, player } = ctx;
    if (room.status !== 'playing') {
      this._sendError(ws, 'GAME_NOT_PLAYING', '当前未处于对局中');
      return;
    }

    if (room.phase === 'swap_decision') {
      this._sendError(ws, 'SWAP_PENDING', '三手可交换阶段：请等待白方决定是否互换黑白');
      return;
    }

    if (room.pendingRequest && (room.pendingRequest.type === 'undo' || room.pendingRequest.type === 'draw')) {
      const msg =
        room.pendingRequest.type === 'undo'
          ? '请先处理当前的悔棋请求'
          : '请先处理当前的求和请求';
      this._sendError(ws, 'REQUEST_PENDING', msg);
      return;
    }

    if (room.turn !== player.color) {
      this._sendError(ws, 'NOT_YOUR_TURN', '现在是对方回合，请稍候');
      return;
    }

    if (room.gameType === GAME_XIANGQI) {
      this._placeXiangqiMove(ws, room, player, payload);
      return;
    }

    if (room.gameType === GAME_CHECKERS) {
      this._placeCheckersMove(ws, room, player, payload);
      return;
    }

    this._placeGomokuMove(ws, room, player, payload);
  }

  _placeCheckersMove(ws, room, player, payload) {
    const fromQ = Number(payload.fromQ);
    const fromR = Number(payload.fromR);
    const toQ = Number(payload.toQ);
    const toR = Number(payload.toR);

    const res = checkers.applyMove(
      room.board,
      fromQ,
      fromR,
      toQ,
      toR,
      player.color,
      room.ruleMode
    );
    if (!res.ok) {
      this._sendError(ws, res.code, res.message);
      return;
    }

    const move = {
      fromQ,
      fromR,
      toQ,
      toR,
      path: res.path,
      isJump: res.isJump,
      hopCount: res.hopCount,
      color: player.color,
      moveNumber: room.moves.length + 1,
    };
    room.moves.push(move);
    room.campProgress = res.campProgress;

    if (res.outcome) {
      room.status = 'finished';
      room.winner = res.outcome.winner;
      room.winReason = res.outcome.winReason;
      room.winningLine = null;
      player.score += 1;

      this._broadcastRoom(room, {
        kind: 'game_over',
        move,
        winner: player.color,
        winnerNickname: player.nickname,
        winReason: res.outcome.winReason,
        hopCount: res.hopCount,
      });
      return;
    }

    room.turn = oppositeColor(player.color);
    this._broadcastRoom(room, {
      kind: 'move',
      move,
      byPlayerId: player.id,
      hopCount: res.hopCount,
      isJump: res.isJump,
    });
  }

  _placeXiangqiMove(ws, room, player, payload) {
    const fromRow = Number(payload.fromRow);
    const fromCol = Number(payload.fromCol);
    const toRow = Number(payload.toRow);
    const toCol = Number(payload.toCol);

    const res = xiangqi.applyMove(room.board, fromRow, fromCol, toRow, toCol, player.color);
    if (!res.ok) {
      this._sendError(ws, res.code, res.message);
      return;
    }

    const move = {
      fromRow,
      fromCol,
      toRow,
      toCol,
      piece: res.piece,
      pieceName: res.pieceName,
      captured: res.captured,
      capturedName: res.capturedName,
      color: player.color,
      moveNumber: room.moves.length + 1,
      inCheck: res.inCheck,
    };
    room.moves.push(move);
    room.inCheck = res.inCheck;

    if (res.outcome) {
      room.status = 'finished';
      room.winner = res.outcome.winner;
      room.winReason = res.outcome.winReason;
      room.winningLine = null;
      player.score += 1;

      this._broadcastRoom(room, {
        kind: 'game_over',
        move,
        winner: player.color,
        winnerNickname: player.nickname,
        winReason: res.outcome.winReason,
        inCheck: res.inCheck,
        captured: res.captured,
      });
      return;
    }

    room.turn = oppositeColor(player.color);
    this._broadcastRoom(room, {
      kind: 'move',
      move,
      byPlayerId: player.id,
      inCheck: res.inCheck,
      captured: res.captured,
    });
  }

  _placeGomokuMove(ws, room, player, payload) {
    const row = Number(payload.row);
    const col = Number(payload.col);
    if (!isValidCoord(row, col)) {
      this._sendError(ws, 'INVALID_COORD', '落子位置超出棋盘范围');
      return;
    }

    if (room.board[row][col] !== EMPTY) {
      this._sendError(ws, 'CELL_OCCUPIED', '该位置已有棋子');
      return;
    }

    if (room.ruleMode === RULE_RENJU) {
      if (room.moves.length === 0 && (row !== TENGEN.row || col !== TENGEN.col)) {
        this._sendError(ws, 'MUST_PLAY_TENGEN', '正规赛事规则：黑棋第 1 手必须落在天元 H8');
        return;
      }

      if (player.color === BLACK) {
        const forbidden = analyzeBlackForbidden(room.board, row, col);
        if (forbidden) {
          this._sendError(
            ws,
            'FORBIDDEN_MOVE',
            `该点为黑棋「${forbidden.label}」，正规赛事禁止落子`
          );
          return;
        }
      }
    }

    room.board[row][col] = player.color;
    const move = {
      row,
      col,
      color: player.color,
      moveNumber: room.moves.length + 1,
    };
    room.moves.push(move);

    const winningLine = checkWin(room.board, row, col, player.color, room.ruleMode);
    if (winningLine) {
      room.status = 'finished';
      room.winner = player.color;
      room.winReason = 'five';
      room.winningLine = winningLine;
      player.score += 1;

      this._broadcastRoom(room, {
        kind: 'game_over',
        move,
        winner: player.color,
        winnerNickname: player.nickname,
        winReason: 'five',
      });
      return;
    }

    if (isBoardFull(room.moves.length)) {
      room.status = 'finished';
      room.winner = 0;
      room.winReason = 'draw';
      room.winningLine = null;

      this._broadcastRoom(room, {
        kind: 'game_over',
        move,
        winner: 0,
        winReason: 'draw',
      });
      return;
    }

    room.turn = oppositeColor(player.color);

    if (room.ruleMode === RULE_RENJU && room.moves.length === 3 && !room.swapResolved) {
      room.phase = 'swap_decision';
      this._broadcastRoom(room, {
        kind: 'swap_prompt',
        move,
        byPlayerId: player.id,
      });
      return;
    }

    this._broadcastRoom(room, {
      kind: 'move',
      move,
      byPlayerId: player.id,
    });
  }

  respondSwap(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      this._sendError(ws, 'NOT_IN_ROOM', '你当前不在任何房间中');
      return;
    }

    const { room, player } = ctx;
    if (room.gameType !== GAME_GOMOKU || room.status !== 'playing' || room.phase !== 'swap_decision') {
      this._sendError(ws, 'NO_SWAP_PENDING', '当前不在三手交换阶段');
      return;
    }

    if (player.color !== WHITE) {
      this._sendError(ws, 'ONLY_WHITE_SWAPS', '三手可交换由白方决定');
      return;
    }

    const shouldSwap = Boolean(payload.swap);
    room.swapResolved = true;
    room.phase = 'normal';

    if (shouldSwap) {
      for (const p of room.players) {
        p.color = oppositeColor(p.color);
      }
      room.swappedThisRound = true;
      room.turn = WHITE;
      this._broadcastRoom(room, {
        kind: 'swap_accepted',
        byPlayerId: player.id,
        byNickname: player.nickname,
      });
    } else {
      room.turn = WHITE;
      this._broadcastRoom(room, {
        kind: 'swap_declined',
        byPlayerId: player.id,
        byNickname: player.nickname,
      });
    }
  }

  requestUndo(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      this._sendError(ws, 'NOT_IN_ROOM', '你当前不在任何房间中');
      return;
    }

    const { room, player, opponent } = ctx;
    if (room.status !== 'playing') {
      this._sendError(ws, 'GAME_NOT_PLAYING', '只有在对局进行中才能悔棋');
      return;
    }
    if (room.phase === 'swap_decision') {
      this._sendError(ws, 'SWAP_PENDING', '请先完成三手交换选择');
      return;
    }
    if (!opponent || !opponent.connected) {
      this._sendError(ws, 'OPPONENT_OFFLINE', '对方暂不在线，无法发起悔棋');
      return;
    }
    if (room.pendingRequest) {
      this._sendError(ws, 'REQUEST_PENDING', '当前已有待处理的请求');
      return;
    }

    const check = getUndoSteps(room.moves, player.color);
    if (!check.ok) {
      this._sendError(ws, 'CANNOT_UNDO', check.reason);
      return;
    }

    room.pendingRequest = {
      type: 'undo',
      fromPlayerId: player.id,
      fromNickname: player.nickname,
      steps: check.steps,
    };

    this._broadcastRoom(room, {
      kind: 'undo_requested',
      fromPlayerId: player.id,
      fromNickname: player.nickname,
      steps: check.steps,
    });
  }

  respondUndo(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      return;
    }
    const { room, player } = ctx;
    if (!room.pendingRequest || room.pendingRequest.type !== 'undo') {
      this._sendError(ws, 'NO_PENDING_UNDO', '当前没有待处理的悔棋请求');
      return;
    }
    if (room.pendingRequest.fromPlayerId === player.id) {
      this._sendError(ws, 'INVALID_RESPONDER', '不能回复自己发起的悔棋请求');
      return;
    }

    const accept = Boolean(payload.accept);
    const req = room.pendingRequest;
    const requester = room.players.find((p) => p.id === req.fromPlayerId);
    room.pendingRequest = null;

    if (accept && requester) {
      const stepsToPop = Math.min(req.steps, room.moves.length);
      room.moves.splice(room.moves.length - stepsToPop, stepsToPop);

      if (room.gameType === GAME_XIANGQI) {
        room.board = xiangqi.rebuildBoard(room.moves);
      } else if (room.gameType === GAME_CHECKERS) {
        room.board = checkers.rebuildBoard(room.moves);
      } else {
        room.board = rebuildBoard(room.moves);
        if (room.ruleMode === RULE_RENJU && room.moves.length < 3) {
          if (room.swappedThisRound) {
            for (const p of room.players) {
              p.color = oppositeColor(p.color);
            }
            room.swappedThisRound = false;
          }
          room.swapResolved = false;
          room.phase = 'normal';
        }
      }

      room.turn = room.moves.length % 2 === 0 ? 1 : 2;

      this._broadcastRoom(room, {
        kind: 'undo_accepted',
        steps: stepsToPop,
        byNickname: player.nickname,
      });
    } else {
      this._broadcastRoom(room, {
        kind: 'undo_rejected',
        byNickname: player.nickname,
      });
    }
  }

  requestDraw(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      this._sendError(ws, 'NOT_IN_ROOM', '你当前不在任何房间中');
      return;
    }
    const { room, player, opponent } = ctx;
    if (room.status !== 'playing') {
      this._sendError(ws, 'GAME_NOT_PLAYING', '只有在对局进行中才能求和');
      return;
    }
    if (room.phase === 'swap_decision') {
      this._sendError(ws, 'SWAP_PENDING', '请先完成三手交换选择');
      return;
    }
    if (!opponent || !opponent.connected) {
      this._sendError(ws, 'OPPONENT_OFFLINE', '对方暂不在线，无法发起求和');
      return;
    }
    if (room.pendingRequest) {
      this._sendError(ws, 'REQUEST_PENDING', '当前已有待处理的请求');
      return;
    }

    room.pendingRequest = {
      type: 'draw',
      fromPlayerId: player.id,
      fromNickname: player.nickname,
    };

    this._broadcastRoom(room, {
      kind: 'draw_requested',
      fromPlayerId: player.id,
      fromNickname: player.nickname,
    });
  }

  respondDraw(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      return;
    }
    const { room, player } = ctx;
    if (!room.pendingRequest || room.pendingRequest.type !== 'draw') {
      this._sendError(ws, 'NO_PENDING_DRAW', '当前没有待处理的求和请求');
      return;
    }
    if (room.pendingRequest.fromPlayerId === player.id) {
      this._sendError(ws, 'INVALID_RESPONDER', '不能回复自己发起的求和请求');
      return;
    }

    const accept = Boolean(payload.accept);
    room.pendingRequest = null;

    if (accept) {
      room.status = 'finished';
      room.winner = 0;
      room.winReason = 'draw_agreed';
      room.winningLine = null;
      this._broadcastRoom(room, {
        kind: 'draw_accepted',
        byNickname: player.nickname,
      });
    } else {
      this._broadcastRoom(room, {
        kind: 'draw_rejected',
        byNickname: player.nickname,
      });
    }
  }

  cancelRequest(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      return;
    }
    const { room, player } = ctx;
    if (!room.pendingRequest || room.pendingRequest.fromPlayerId !== player.id) {
      return;
    }
    const cancelledType = room.pendingRequest.type;
    room.pendingRequest = null;
    this._broadcastRoom(room, {
      kind: 'request_cancelled',
      requestType: cancelledType,
      byNickname: player.nickname,
    });
  }

  resign(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      this._sendError(ws, 'NOT_IN_ROOM', '你当前不在任何房间中');
      return;
    }
    const { room, player, opponent } = ctx;
    if (room.status !== 'playing' || !opponent) {
      this._sendError(ws, 'GAME_NOT_PLAYING', '当前未处于对局中');
      return;
    }

    room.status = 'finished';
    room.phase = 'normal';
    room.winner = opponent.color;
    room.winReason = 'resign';
    room.winningLine = null;
    room.pendingRequest = null;
    opponent.score += 1;

    this._broadcastRoom(room, {
      kind: 'resigned',
      byPlayerId: player.id,
      byNickname: player.nickname,
      winner: opponent.color,
      winnerNickname: opponent.nickname,
    });
  }

  requestRematch(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      this._sendError(ws, 'NOT_IN_ROOM', '你当前不在任何房间中');
      return;
    }
    const { room, player, opponent } = ctx;
    if (room.status !== 'finished') {
      this._sendError(ws, 'GAME_NOT_FINISHED', '当前对局尚未结束');
      return;
    }
    if (!opponent || !opponent.connected) {
      this._sendError(ws, 'OPPONENT_OFFLINE', '对方暂不在线，等待对方重连后再开新局');
      return;
    }

    if (
      room.pendingRequest &&
      room.pendingRequest.type === 'rematch' &&
      room.pendingRequest.fromPlayerId !== player.id
    ) {
      this._startRematch(room);
      return;
    }

    if (room.pendingRequest && room.pendingRequest.fromPlayerId === player.id) {
      return;
    }

    room.pendingRequest = {
      type: 'rematch',
      fromPlayerId: player.id,
      fromNickname: player.nickname,
    };

    this._broadcastRoom(room, {
      kind: 'rematch_requested',
      fromPlayerId: player.id,
      fromNickname: player.nickname,
    });
  }

  respondRematch(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      return;
    }
    const { room, player } = ctx;
    if (!room.pendingRequest || room.pendingRequest.type !== 'rematch') {
      return;
    }
    if (room.pendingRequest.fromPlayerId === player.id) {
      return;
    }

    const accept = Boolean(payload.accept);
    if (accept) {
      this._startRematch(room);
    } else {
      room.pendingRequest = null;
      this._broadcastRoom(room, {
        kind: 'rematch_rejected',
        byNickname: player.nickname,
      });
    }
  }

  _startRematch(room) {
    for (const p of room.players) {
      p.color = oppositeColor(p.color);
    }
    room.round += 1;
    room.status = 'playing';
    this._resetBoardForRound(room);

    this._broadcastRoom(room, {
      kind: 'rematch_started',
      round: room.round,
    });
  }

  // ==================== FIREBOY & WATERGIRL CO-OP REAL-TIME SYNC ====================
  fwSyncState(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player, opponent } = ctx;
    if (room.gameType !== GAME_FIREWATER || !room.fw || room.status !== 'playing') return;
    if (room.fw.levelStatus !== 'playing') return;

    room.updatedAt = Date.now();

    const x = Number(payload.x);
    const y = Number(payload.y);
    const vx = Number(payload.vx) || 0;
    const vy = Number(payload.vy) || 0;
    const facing = Number(payload.facing) >= 0 ? 1 : -1;
    const onGround = Boolean(payload.onGround);
    const atDoor = Boolean(payload.atDoor);

    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    // Persist any pushed crate positions safely
    const meta = firewater.getLevelMeta(room.fw.levelIndex);
    let crateUpdates = null;
    if (payload.crates && typeof payload.crates === 'object') {
      for (const [cid, pos] of Object.entries(payload.crates)) {
        if (!meta.crateIds.has(cid) || !pos) continue;
        const cx = Number(pos.x);
        const cy = Number(pos.y);
        if (Number.isFinite(cx) && Number.isFinite(cy)) {
          room.fw.crates[cid] = { x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10 };
          if (!crateUpdates) crateUpdates = {};
          crateUpdates[cid] = room.fw.crates[cid];
        }
      }
    }

    // Forward lightweight peer state directly to partner
    if (opponent && opponent.connected && opponent.ws) {
      opponent.ws.sendJSON({
        type: 'fw_peer',
        color: player.color,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        vx: Math.round(vx),
        vy: Math.round(vy),
        facing,
        onGround,
        atDoor,
        crates: crateUpdates,
      });
    }

    // Check dual-door level completion
    room.fw.atDoor[player.color] = atDoor;
    if (room.fw.atDoor[1] && room.fw.atDoor[2]) {
      room.fw.levelStatus = 'cleared';
      const elapsedMs = Math.max(1000, Date.now() - room.fw.startedAt);
      const grade = firewater.computeClearGrade(room.fw.collectedGems, meta, elapsedMs);
      if (!room.fw.completedLevels.includes(room.fw.levelIndex)) {
        room.fw.completedLevels.push(room.fw.levelIndex);
        room.fw.completedLevels.sort((a, b) => a - b);
      }
      room.fw.maxUnlockedLevel = firewater.computeMaxUnlockedLevel(room.fw.completedLevels);
      room.fw.clearStats = {
        elapsedMs,
        grade,
        collectedCount: room.fw.collectedGems.length,
        totalGems: meta.totalGems,
      };
      for (const p of room.players) {
        p.score = room.fw.completedLevels.length;
      }

      this._broadcastRoom(room, {
        kind: 'fw_level_cleared',
        levelIndex: room.fw.levelIndex,
        levelName: meta.name,
        clearStats: room.fw.clearStats,
      });
    }
  }

  fwCollectGem(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room } = ctx;
    if (room.gameType !== GAME_FIREWATER || !room.fw || room.fw.levelStatus !== 'playing') return;

    const gemId = typeof payload.gemId === 'string' ? payload.gemId : '';
    const meta = firewater.getLevelMeta(room.fw.levelIndex);
    if (!meta.gemIds.has(gemId)) return;
    if (room.fw.collectedGems.includes(gemId)) return;

    room.fw.collectedGems.push(gemId);
    room.updatedAt = Date.now();

    const serialized = firewater.serializeFirewaterState(room.fw);
    for (const p of room.players) {
      if (p.connected && p.ws) {
        p.ws.sendJSON({
          type: 'fw_event',
          kind: 'gem',
          gemId,
          firewater: serialized,
        });
      }
    }
  }

  fwToggleLever(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room } = ctx;
    if (room.gameType !== GAME_FIREWATER || !room.fw || room.fw.levelStatus !== 'playing') return;

    const leverId = typeof payload.leverId === 'string' ? payload.leverId : '';
    const meta = firewater.getLevelMeta(room.fw.levelIndex);
    if (!meta.leverIds.has(leverId)) return;

    const now = Date.now();
    const lastAt = room.fw.lastLeverToggleAt[leverId] || 0;
    if (now - lastAt < 350) return;

    room.fw.lastLeverToggleAt[leverId] = now;
    room.fw.levers[leverId] = !room.fw.levers[leverId];
    room.updatedAt = now;

    const serialized = firewater.serializeFirewaterState(room.fw);
    for (const p of room.players) {
      if (p.connected && p.ws) {
        p.ws.sendJSON({
          type: 'fw_event',
          kind: 'lever',
          leverId,
          active: room.fw.levers[leverId],
          firewater: serialized,
        });
      }
    }
  }

  fwReportDeath(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_FIREWATER || !room.fw || room.fw.levelStatus !== 'playing') return;

    const reason = typeof payload.reason === 'string' ? payload.reason : 'hazard';
    const prevDeaths = room.fw.deaths + 1;
    const idx = room.fw.levelIndex;
    const completed = room.fw.completedLevels;

    room.fw = firewater.createInitialFirewaterState(idx, completed);
    room.fw.deaths = prevDeaths;

    this._broadcastRoom(room, {
      kind: 'fw_restarted',
      reason,
      victimNickname: player.nickname,
      victimColor: player.color,
    });
  }

  fwRestartLevel(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_FIREWATER || !room.fw) return;

    const idx = room.fw.levelIndex;
    const completed = room.fw.completedLevels;
    const prevDeaths = room.fw.deaths;
    room.fw = firewater.createInitialFirewaterState(idx, completed);
    room.fw.deaths = prevDeaths;

    this._broadcastRoom(room, {
      kind: 'fw_restarted',
      reason: 'manual',
      byNickname: player.nickname,
    });
  }

  fwSelectLevel(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_FIREWATER || !room.fw) return;

    const nextIdx = firewater.clampLevelIndex(payload.levelIndex);
    const maxUnlocked = firewater.computeMaxUnlockedLevel(room.fw.completedLevels);
    if (nextIdx > maxUnlocked) {
      this._sendError(
        ws,
        'LEVEL_LOCKED',
        `请先通过第 ${maxUnlocked + 1} 关，才能解锁第 ${nextIdx + 1} 关`
      );
      return;
    }

    const completed = room.fw.completedLevels;
    room.fw = firewater.createInitialFirewaterState(nextIdx, completed);
    room.round = nextIdx + 1;

    this._broadcastRoom(room, {
      kind: 'fw_level_changed',
      levelIndex: nextIdx,
      byNickname: player.nickname,
    });
  }

  fwSwapRoles(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_FIREWATER || !room.fw) return;

    for (const p of room.players) {
      p.color = oppositeColor(p.color);
    }
    const idx = room.fw.levelIndex;
    const completed = room.fw.completedLevels;
    room.fw = firewater.createInitialFirewaterState(idx, completed);

    this._broadcastRoom(room, {
      kind: 'fw_roles_swapped',
      byNickname: player.nickname,
    });
  }

  // ==================== MINI OVERCOOKED (KITCHEN) CO-OP HANDLERS ====================
  _tickAllKitchenRooms(dt) {
    for (const room of this.rooms.values()) {
      if (
        room.gameType !== GAME_KITCHEN ||
        room.status !== 'playing' ||
        !room.kc ||
        room.kc.roundStatus !== 'playing'
      ) {
        continue;
      }
      // Pause timer gracefully if nobody is connected
      const anyOnline = room.players.some((p) => p.connected && p.ws);
      if (!anyOnline) continue;

      const { events } = kitchen.stepKitchenSimulation(room.kc, dt);
      const serialized = kitchen.serializeKitchenState(room.kc);
      const finishedEvt = events.find((e) => e.kind === 'round_finished');

      if (finishedEvt) {
        for (const p of room.players) {
          p.score = room.kc.completedLevels.length;
        }
        const lvl = kitchen.LEVELS[room.kc.levelIndex];
        this._broadcastRoom(room, {
          kind: 'kc_round_finished',
          levelIndex: room.kc.levelIndex,
          levelName: lvl ? lvl.name : '',
          stats: finishedEvt.stats,
        });
      } else {
        for (const p of room.players) {
          if (p.connected && p.ws) {
            p.ws.sendJSON({
              type: 'kc_tick',
              kitchen: serialized,
              events,
            });
          }
        }
      }
    }
  }

  kcSyncPos(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player, opponent } = ctx;
    if (room.gameType !== GAME_KITCHEN || room.status !== 'playing' || !room.kc) return;

    const x = Number(payload.x);
    const y = Number(payload.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    const cx = Math.max(0, Math.min(kitchen.WORLD_W, x));
    const cy = Math.max(kitchen.HUD_TOP_H, Math.min(kitchen.WORLD_H, y));
    const fx = Number.isFinite(Number(payload.facingX)) ? Number(payload.facingX) : 0;
    const fy = Number.isFinite(Number(payload.facingY)) ? Number(payload.facingY) : 1;

    room.kc.chefs[player.color] = {
      x: cx,
      y: cy,
      facingX: fx,
      facingY: fy,
      moving: Boolean(payload.moving),
    };
    room.updatedAt = Date.now();

    if (opponent && opponent.connected && opponent.ws) {
      opponent.ws.sendJSON({
        type: 'kc_peer',
        color: player.color,
        x: cx,
        y: cy,
        facingX: fx,
        facingY: fy,
        moving: Boolean(payload.moving),
        dashing: Boolean(payload.dashing),
      });
    }
  }

  kcInteract(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_KITCHEN || room.status !== 'playing' || !room.kc) return;

    const col = Number(payload.col);
    const row = Number(payload.row);
    if (!Number.isInteger(col) || !Number.isInteger(row)) return;

    // Update chef position if provided so proximity validation is accurate
    if (Number.isFinite(Number(payload.x)) && Number.isFinite(Number(payload.y))) {
      room.kc.chefs[player.color] = {
        ...room.kc.chefs[player.color],
        x: Number(payload.x),
        y: Number(payload.y),
      };
    }
    if (!kitchen.isChefNearTile(room.kc.chefs[player.color], col, row)) return;

    const res = kitchen.performInteract(room.kc, player.color, col, row);
    room.updatedAt = Date.now();
    if (!res.changed) {
      if (res.notice) {
        ws.sendJSON({ type: 'kc_notice', message: res.notice, effect: res.effect || null, col, row });
      }
      return;
    }

    const serialized = kitchen.serializeKitchenState(room.kc);
    for (const p of room.players) {
      if (p.connected && p.ws) {
        p.ws.sendJSON({
          type: 'kc_event',
          kind: res.effect || 'interact',
          byColor: player.color,
          col,
          row,
          earned: res.earned || 0,
          combo: res.combo || 0,
          recipeName: res.recipeName || '',
          kitchen: serialized,
        });
      }
    }
  }

  kcWork(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_KITCHEN || room.status !== 'playing' || !room.kc) return;

    const col = Number(payload.col);
    const row = Number(payload.row);
    if (!Number.isInteger(col) || !Number.isInteger(row)) return;
    if (Number.isFinite(Number(payload.x)) && Number.isFinite(Number(payload.y))) {
      room.kc.chefs[player.color] = {
        ...room.kc.chefs[player.color],
        x: Number(payload.x),
        y: Number(payload.y),
      };
    }
    if (!kitchen.isChefNearTile(room.kc.chefs[player.color], col, row)) return;

    const res = kitchen.performWork(room.kc, player.color, col, row, 0.42);
    if (!res.changed) return;
    room.updatedAt = Date.now();

    const serialized = kitchen.serializeKitchenState(room.kc);
    for (const p of room.players) {
      if (p.connected && p.ws) {
        p.ws.sendJSON({
          type: 'kc_event',
          kind: res.effect || 'chop',
          byColor: player.color,
          col,
          row,
          ingredient: res.ingredient || null,
          kitchen: serialized,
        });
      }
    }
  }

  kcThrow(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_KITCHEN || room.status !== 'playing' || !room.kc) return;

    const x = Number.isFinite(Number(payload.x)) ? Number(payload.x) : room.kc.chefs[player.color]?.x;
    const y = Number.isFinite(Number(payload.y)) ? Number(payload.y) : room.kc.chefs[player.color]?.y;
    const fx = Number.isFinite(Number(payload.facingX)) ? Number(payload.facingX) : 0;
    const fy = Number.isFinite(Number(payload.facingY)) ? Number(payload.facingY) : 1;

    if (Number.isFinite(x) && Number.isFinite(y)) {
      room.kc.chefs[player.color] = {
        ...room.kc.chefs[player.color],
        x,
        y,
        facingX: fx,
        facingY: fy,
      };
    }

    const res = kitchen.performThrow(room.kc, player.color, x, y, fx, fy);
    room.updatedAt = Date.now();
    if (!res.changed) {
      if (res.notice) {
        ws.sendJSON({ type: 'kc_notice', message: res.notice });
      }
      return;
    }

    const serialized = kitchen.serializeKitchenState(room.kc);
    for (const p of room.players) {
      if (p.connected && p.ws) {
        p.ws.sendJSON({
          type: 'kc_event',
          kind: res.effect || 'throw_land',
          byColor: player.color,
          col: res.col,
          row: res.row,
          item: res.item,
          fromX: res.fromX,
          fromY: res.fromY,
          toX: res.toX,
          toY: res.toY,
          catcherColor: res.catcherColor || null,
          kitchen: serialized,
        });
      }
    }
  }

  kcRestartLevel(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_KITCHEN || !room.kc) return;

    const idx = room.kc.levelIndex;
    const completed = room.kc.completedLevels;
    const stars = room.kc.bestStars;
    const avatars = kitchen.sanitizeAvatars(room.kc.avatars);
    room.kc = kitchen.createInitialKitchenState(idx, completed, stars, avatars);

    this._broadcastRoom(room, {
      kind: 'kc_restarted',
      byNickname: player.nickname,
    });
  }

  kcSelectLevel(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_KITCHEN || !room.kc) return;

    const nextIdx = kitchen.clampLevelIndex(payload.levelIndex);
    const completed = room.kc.completedLevels;
    const stars = room.kc.bestStars;
    const avatars = kitchen.sanitizeAvatars(room.kc.avatars);
    room.kc = kitchen.createInitialKitchenState(nextIdx, completed, stars, avatars);
    room.round = nextIdx + 1;

    this._broadcastRoom(room, {
      kind: 'kc_level_changed',
      levelIndex: nextIdx,
      byNickname: player.nickname,
    });
  }

  kcSwapRoles(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_KITCHEN || !room.kc) return;

    for (const p of room.players) {
      p.color = oppositeColor(p.color);
    }
    const idx = room.kc.levelIndex;
    const completed = room.kc.completedLevels;
    const stars = room.kc.bestStars;
    const prevAv = kitchen.sanitizeAvatars(room.kc.avatars);
    const swappedAv = { 1: prevAv[2], 2: prevAv[1] };
    room.kc = kitchen.createInitialKitchenState(idx, completed, stars, swappedAv);

    this._broadcastRoom(room, {
      kind: 'kc_roles_swapped',
      byNickname: player.nickname,
    });
  }

  kcSetAvatar(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) return;
    const { room, player } = ctx;
    if (room.gameType !== GAME_KITCHEN || !room.kc) return;

    const defaultNames = new Set([
      '红帽主厨',
      '蓝帽副厨',
      ...Object.values(kitchen.AVATARS).map((a) => a.name),
    ]);
    const nextAvatars = kitchen.sanitizeAvatars(room.kc.avatars);

    if (payload.avatars && typeof payload.avatars === 'object' && room.status === 'waiting') {
      nextAvatars[1] = kitchen.sanitizeAvatarId(payload.avatars[1], nextAvatars[1]);
      nextAvatars[2] = kitchen.sanitizeAvatarId(payload.avatars[2], nextAvatars[2]);
    } else if (typeof payload.avatarId === 'string') {
      const canChooseAnySlot = room.status === 'waiting';
      const targetColor =
        canChooseAnySlot && (payload.color === 1 || payload.color === 2)
          ? payload.color
          : player.color;
      nextAvatars[targetColor] = kitchen.sanitizeAvatarId(payload.avatarId, nextAvatars[targetColor]);
    } else {
      return;
    }

    room.kc.avatars = nextAvatars;
    for (const p of room.players) {
      if (defaultNames.has(p.nickname)) {
        p.nickname = kitchen.AVATARS[nextAvatars[p.color]].name;
      }
    }
    room.updatedAt = Date.now();

    this._broadcastRoom(room, {
      kind: 'kc_avatar_changed',
      byColor: player.color,
      byNickname: player.nickname,
      avatars: { ...nextAvatars },
    });
  }

  updateNickname(ws, payload = {}) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      return;
    }
    const { room, player } = ctx;
    const nextName = sanitizeNickname(payload.nickname, player.nickname);
    if (nextName === player.nickname) {
      return;
    }
    player.nickname = nextName;
    if (room.pendingRequest && room.pendingRequest.fromPlayerId === player.id) {
      room.pendingRequest.fromNickname = nextName;
    }
    this._broadcastRoom(room, {
      kind: 'nickname_updated',
      playerId: player.id,
      nickname: nextName,
    });
  }

  leaveRoom(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      ws.sendJSON({ type: 'left' });
      return;
    }

    const { room, player } = ctx;
    this.socketMap.delete(ws);
    room.players = room.players.filter((p) => p.id !== player.id);

    ws.sendJSON({ type: 'left' });

    if (room.players.length === 0) {
      this.rooms.delete(room.id);
      return;
    }

    const remaining = room.players[0];
    remaining.color = 1;
    remaining.score = 0;
    room.round = 1;
    room.status = 'waiting';
    this._resetBoardForRound(room);

    this._broadcastRoom(room, {
      kind: 'opponent_left',
      nickname: player.nickname,
    });
  }

  handleDisconnect(ws) {
    const ctx = this._getContext(ws);
    if (!ctx) {
      return;
    }
    const { room, player } = ctx;
    this.socketMap.delete(ws);

    if (player.ws !== ws) {
      return;
    }

    player.ws = null;
    player.connected = false;

    this._broadcastRoom(room, {
      kind: 'opponent_disconnected',
      playerId: player.id,
      nickname: player.nickname,
    });
  }

  cleanupExpiredRooms(now = Date.now()) {
    for (const [roomId, room] of this.rooms.entries()) {
      const idleMs = now - room.updatedAt;
      const anyConnected = room.players.some((p) => p.connected);
      if ((!anyConnected && idleMs > ROOM_IDLE_DISCONNECTED_MS) || idleMs > ROOM_IDLE_MAX_MS) {
        this.rooms.delete(roomId);
      }
    }
  }
}

module.exports = {
  RoomManager,
  GAME_GOMOKU,
  GAME_XIANGQI,
  GAME_CHECKERS,
  GAME_FIREWATER,
  GAME_KITCHEN,
  normalizeGameType,
  sanitizeNickname,
  normalizeRoomId,
};
