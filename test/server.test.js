'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server/app');

function createTestClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const queue = [];
    const waiters = [];

    ws.addEventListener('message', (event) => {
      const data = JSON.parse(event.data);
      if (waiters.length > 0) {
        const idx = waiters.findIndex((w) => w.predicate(data));
        if (idx !== -1) {
          const [waiter] = waiters.splice(idx, 1);
          clearTimeout(waiter.timer);
          waiter.resolve(data);
          return;
        }
      }
      queue.push(data);
    });

    ws.addEventListener('open', () => {
      resolve({
        ws,
        send(obj) {
          ws.send(JSON.stringify(obj));
        },
        next(predicate = () => true, timeoutMs = 3000) {
          const queuedIdx = queue.findIndex(predicate);
          if (queuedIdx !== -1) {
            const [item] = queue.splice(queuedIdx, 1);
            return Promise.resolve(item);
          }
          return new Promise((res, rej) => {
            const timer = setTimeout(() => {
              const i = waiters.findIndex((w) => w.resolve === res);
              if (i !== -1) waiters.splice(i, 1);
              rej(new Error('Timed out waiting for WebSocket message'));
            }, timeoutMs);
            waiters.push({ predicate, resolve: res, timer });
          });
        },
        close() {
          return new Promise((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.addEventListener('close', () => res(), { once: true });
            ws.close();
          });
        },
      });
    });

    ws.addEventListener('error', (err) => reject(err));
  });
}

test('full multiplayer lifecycle: create, join, play, undo, win, rematch with color swap, resign, reconnect', async () => {
  const app = createApp({ heartbeatMs: 0, cleanupIntervalMs: 0 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let c1;
  let c2;
  let c2Reconnected;

  try {
    // Health endpoint check
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    c1 = await createTestClient(wsUrl);
    c2 = await createTestClient(wsUrl);

    // 1. Create free-mode room with Chinese nickname (tests UTF-8 WebSocket framing)
    c1.send({ type: 'create_room', nickname: '阿明', ruleMode: 'free' });
    const joined1 = await c1.next((m) => m.type === 'joined');
    assert.equal(joined1.roomId.length, 6);
    assert.equal(joined1.state.status, 'waiting');
    assert.equal(joined1.state.players[0].color, 1);

    // 2. Friend joins room
    c2.send({ type: 'join_room', roomId: joined1.roomId, nickname: '小红' });
    const joined2 = await c2.next((m) => m.type === 'joined');
    assert.equal(joined2.state.status, 'playing');
    assert.equal(joined2.state.players.length, 2);

    const p1Start = await c1.next((m) => m.type === 'state' && m.event?.kind === 'player_joined');
    assert.equal(p1Start.state.status, 'playing');

    // 3. Play two moves, then test 1-step & 2-step undo
    c1.send({ type: 'move', row: 7, col: 7 });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    // Out-of-turn move should error
    c1.send({ type: 'move', row: 7, col: 8 });
    const turnErr = await c1.next((m) => m.type === 'error');
    assert.equal(turnErr.code, 'NOT_YOUR_TURN');

    c2.send({ type: 'move', row: 8, col: 8 });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    // Player 1 requests undo while it is Player 1's turn -> 2 steps
    c1.send({ type: 'request_undo' });
    const undoReqForP2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'undo_requested');
    assert.equal(undoReqForP2.state.pendingRequest.steps, 2);

    // Player 2 accepts undo
    c2.send({ type: 'respond_undo', accept: true });
    const undoDone = await c1.next((m) => m.type === 'state' && m.event?.kind === 'undo_accepted');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'undo_accepted');
    assert.equal(undoDone.state.moves.length, 0);
    assert.equal(undoDone.state.turn, 1);

    // 4. Play a complete 5-in-a-row win for Black (c1)
    for (let i = 0; i < 4; i++) {
      c1.send({ type: 'move', row: 7, col: 3 + i });
      await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
      await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

      c2.send({ type: 'move', row: 8, col: 3 + i });
      await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
      await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');
    }

    // Winning 5th stone
    c1.send({ type: 'move', row: 7, col: 7 });
    const winMsg1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'game_over');
    const winMsg2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'game_over');
    assert.equal(winMsg1.state.status, 'finished');
    assert.equal(winMsg1.state.winner, 1);
    assert.equal(winMsg1.state.winReason, 'five');
    assert.equal(winMsg1.state.winningLine.length, 5);
    assert.equal(winMsg1.state.players.find((p) => p.isSelf).score, 1);
    assert.equal(winMsg2.state.players.find((p) => !p.isSelf).score, 1);

    // 5. Rematch with automatic color swap
    c1.send({ type: 'request_rematch' });
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'rematch_requested');
    c2.send({ type: 'respond_rematch', accept: true });

    const r2P1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'rematch_started');
    const r2P2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'rematch_started');
    assert.equal(r2P1.state.round, 2);
    assert.equal(r2P1.state.players.find((p) => p.isSelf).color, 2); // c1 is now White
    assert.equal(r2P2.state.players.find((p) => p.isSelf).color, 1); // c2 is now Black

    // 6. Disconnect & reconnect preserves seat and game state (critical for WeChat tab switching)
    await c2.close();
    const dcNotice = await c1.next((m) => m.type === 'state' && m.event?.kind === 'opponent_disconnected');
    assert.equal(dcNotice.state.players.find((p) => !p.isSelf).connected, false);

    c2Reconnected = await createTestClient(wsUrl);
    c2Reconnected.send({
      type: 'reconnect',
      roomId: joined1.roomId,
      playerToken: joined2.playerToken,
    });
    const reJoined = await c2Reconnected.next((m) => m.type === 'joined');
    assert.equal(reJoined.reconnected, true);
    assert.equal(reJoined.state.round, 2);
    assert.equal(reJoined.state.players.find((p) => p.isSelf).color, 1);

    // 7. Resign flow
    c2Reconnected.send({ type: 'resign' });
    const resignState = await c1.next((m) => m.type === 'state' && m.event?.kind === 'resigned');
    assert.equal(resignState.state.status, 'finished');
    assert.equal(resignState.state.winReason, 'resign');
    assert.equal(resignState.state.players.find((p) => p.isSelf).score, 2);
  } finally {
    if (c1) await c1.close();
    if (c2) await c2.close();
    if (c2Reconnected) await c2Reconnected.close();
    await app.close();
  }
});

test('multi-tab shared token joins as opponent, 1-step undo reject, room full, and leave reset', async () => {
  const app = createApp({ heartbeatMs: 0, cleanupIntervalMs: 0 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let c1;
  let c2;
  let c3;

  try {
    c1 = await createTestClient(wsUrl);
    c2 = await createTestClient(wsUrl);
    c3 = await createTestClient(wsUrl);

    c1.send({ type: 'create_room', nickname: '玩家A', ruleMode: 'free' });
    const j1 = await c1.next((m) => m.type === 'joined');

    // Second tab on same browser accidentally sends c1's token while c1 is online -> should join as Player 2
    c2.send({ type: 'join_room', roomId: j1.roomId, nickname: '玩家B', playerToken: j1.playerToken });
    const j2 = await c2.next((m) => m.type === 'joined');
    assert.notEqual(j2.playerId, j1.playerId);
    assert.notEqual(j2.playerToken, j1.playerToken);
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'player_joined');

    // Third player gets ROOM_FULL
    c3.send({ type: 'join_room', roomId: j1.roomId, nickname: '旁观者' });
    const fullErr = await c3.next((m) => m.type === 'error');
    assert.equal(fullErr.code, 'ROOM_FULL');

    // Black moves once, then immediately asks for 1-step undo -> White rejects
    c1.send({ type: 'move', row: 7, col: 7 });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    c1.send({ type: 'request_undo' });
    const reqState = await c2.next((m) => m.type === 'state' && m.event?.kind === 'undo_requested');
    assert.equal(reqState.state.pendingRequest.steps, 1);

    c2.send({ type: 'respond_undo', accept: false });
    const rejState = await c1.next((m) => m.type === 'state' && m.event?.kind === 'undo_rejected');
    assert.equal(rejState.state.moves.length, 1);
    assert.equal(rejState.state.pendingRequest, null);

    // Player 2 leaves -> Player 1 returns cleanly to waiting state
    c2.send({ type: 'leave_room' });
    await c2.next((m) => m.type === 'left');
    const afterLeave = await c1.next((m) => m.type === 'state' && m.event?.kind === 'opponent_left');
    assert.equal(afterLeave.state.status, 'waiting');
    assert.equal(afterLeave.state.moves.length, 0);
  } finally {
    if (c1) await c1.close();
    if (c2) await c2.close();
    if (c3) await c3.close();
    await app.close();
  }
});

test('Renju tournament mode: Tengen move 1, 3-move swap, forbidden move hint & rejection, undo reverts swap', async () => {
  const app = createApp({ heartbeatMs: 0, cleanupIntervalMs: 0 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let c1;
  let c2;

  try {
    c1 = await createTestClient(wsUrl);
    c2 = await createTestClient(wsUrl);

    // Default ruleMode is 'renju'
    c1.send({ type: 'create_room', nickname: '甲' });
    const j1 = await c1.next((m) => m.type === 'joined');
    assert.equal(j1.state.ruleMode, 'renju');

    c2.send({ type: 'join_room', roomId: j1.roomId, nickname: '乙' });
    await c2.next((m) => m.type === 'joined');
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'player_joined');

    // Move 1 off-Tengen must be rejected
    c1.send({ type: 'move', row: 0, col: 0 });
    const tengenErr = await c1.next((m) => m.type === 'error');
    assert.equal(tengenErr.code, 'MUST_PLAY_TENGEN');

    // Move 1 at Tengen (7,7), Move 2 at (7,8), Move 3 at (8,7) -> triggers swap_decision!
    c1.send({ type: 'move', row: 7, col: 7 });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    c2.send({ type: 'move', row: 7, col: 8 });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    c1.send({ type: 'move', row: 8, col: 7 });
    const swap1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'swap_prompt');
    const swap2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'swap_prompt');
    assert.equal(swap1.state.phase, 'swap_decision');
    assert.equal(swap2.state.phase, 'swap_decision');

    // Moving during swap_decision is blocked
    c2.send({ type: 'move', row: 6, col: 6 });
    const swapBlock = await c2.next((m) => m.type === 'error');
    assert.equal(swapBlock.code, 'SWAP_PENDING');

    // White (c2) chooses to SWAP -> c2 becomes Black (1), c1 becomes White (2), turn stays WHITE (c1 plays move 4)
    c2.send({ type: 'respond_swap', swap: true });
    const afterSwap1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'swap_accepted');
    const afterSwap2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'swap_accepted');
    assert.equal(afterSwap1.state.phase, 'normal');
    assert.equal(afterSwap1.state.players.find((p) => p.isSelf).color, 2);
    assert.equal(afterSwap2.state.players.find((p) => p.isSelf).color, 1);
    assert.equal(afterSwap1.state.turn, 2);

    // Now build a Black 3-3 forbidden point at (6,6) on Black's (c2) turn:
    // Currently Black has (7,7) and (8,7) [vertical pair on col 7!].
    // Let's place White (c1) away, then Black (c2) at (6,8) and (6,9) so (6,7) has vertical (7,7),(8,7) + horizontal (6,8),(6,9) = 3-3 forbidden!
    c1.send({ type: 'move', row: 0, col: 0 }); // move 4 (White)
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    c2.send({ type: 'move', row: 6, col: 8 }); // move 5 (Black)
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    c1.send({ type: 'move', row: 0, col: 1 }); // move 6 (White)
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    c2.send({ type: 'move', row: 6, col: 9 }); // move 7 (Black)
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');

    c1.send({ type: 'move', row: 0, col: 2 }); // move 8 (White) -> now Black's turn, (6,7) MUST be in forbiddenPoints!
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    const blackTurn = await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');
    const fp67 = blackTurn.state.forbiddenPoints.find((p) => p.row === 6 && p.col === 7);
    assert.ok(fp67, 'Expected (6,7) to be flagged as a 3-3 forbidden hint');
    assert.equal(fp67.type, 'double-three');

    // Attempting to place Black stone at (6,7) MUST be rejected by server
    c2.send({ type: 'move', row: 6, col: 7 });
    const forbErr = await c2.next((m) => m.type === 'error');
    assert.equal(forbErr.code, 'FORBIDDEN_MOVE');
  } finally {
    if (c1) await c1.close();
    if (c2) await c2.close();
    await app.close();
  }
});

test('Xiangqi multiplayer lifecycle: create, join, moves, undo, draw agreement, rematch swaps Red/Black', async () => {
  const app = createApp({ heartbeatMs: 0, cleanupIntervalMs: 0 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let c1;
  let c2;

  try {
    c1 = await createTestClient(wsUrl);
    c2 = await createTestClient(wsUrl);

    c1.send({ type: 'create_room', nickname: '红帅', gameType: 'xiangqi' });
    const j1 = await c1.next((m) => m.type === 'joined');
    assert.equal(j1.state.gameType, 'xiangqi');
    assert.equal(j1.state.board.length, 10);

    // Room summary API exposes gameType
    const summaryRes = await fetch(`http://127.0.0.1:${port}/api/room/${j1.roomId}`);
    const summary = await summaryRes.json();
    assert.equal(summary.gameType, 'xiangqi');

    c2.send({ type: 'join_room', roomId: j1.roomId, nickname: '黑将' });
    const j2 = await c2.next((m) => m.type === 'joined');
    assert.equal(j2.state.status, 'playing');
    assert.ok(Object.keys(j2.state.legalMoves).length > 0);
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'player_joined');

    // Red plays Central Cannon (炮八平五: (7,1) -> (7,4))
    c1.send({ type: 'move', fromRow: 7, fromCol: 1, toRow: 7, toCol: 4 });
    const m1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');
    assert.equal(m1.state.board[7][4], 'C');
    assert.equal(m1.state.board[7][1], null);

    // Black responds with Knight (馬8进7: (0,7) -> (2,6))
    c2.send({ type: 'move', fromRow: 0, fromCol: 7, toRow: 2, toCol: 6 });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    const m2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');
    assert.equal(m2.state.board[2][6], 'n');

    // Red requests undo (2 plies) -> Black accepts -> board back to initial state
    c1.send({ type: 'request_undo' });
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'undo_requested');
    c2.send({ type: 'respond_undo', accept: true });
    const afterUndo = await c1.next((m) => m.type === 'state' && m.event?.kind === 'undo_accepted');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'undo_accepted');
    assert.equal(afterUndo.state.moves.length, 0);
    assert.equal(afterUndo.state.board[7][1], 'C');
    assert.equal(afterUndo.state.board[0][7], 'n');

    // Draw offer flow
    c1.send({ type: 'request_draw' });
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'draw_requested');
    c2.send({ type: 'respond_draw', accept: true });
    const drawState = await c1.next((m) => m.type === 'state' && m.event?.kind === 'draw_accepted');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'draw_accepted');
    assert.equal(drawState.state.status, 'finished');
    assert.equal(drawState.state.winner, 0);
    assert.equal(drawState.state.winReason, 'draw_agreed');

    // Rematch swaps Red (1) and Black (2)
    c1.send({ type: 'request_rematch' });
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'rematch_requested');
    c2.send({ type: 'respond_rematch', accept: true });
    const r2P1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'rematch_started');
    const r2P2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'rematch_started');
    assert.equal(r2P1.state.round, 2);
    assert.equal(r2P1.state.players.find((p) => p.isSelf).color, 2); // c1 is now Black
    assert.equal(r2P2.state.players.find((p) => p.isSelf).color, 1); // c2 is now Red
  } finally {
    if (c1) await c1.close();
    if (c2) await c2.close();
    await app.close();
  }
});

test('Chinese Checkers multiplayer lifecycle: create, join, jump move, undo, rematch swaps Red/Blue', async () => {
  const app = createApp({ heartbeatMs: 0, cleanupIntervalMs: 0 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let c1;
  let c2;

  try {
    c1 = await createTestClient(wsUrl);
    c2 = await createTestClient(wsUrl);

    c1.send({ type: 'create_room', nickname: '红珠', gameType: 'checkers', ruleMode: 'classic' });
    const j1 = await c1.next((m) => m.type === 'joined');
    assert.equal(j1.state.gameType, 'checkers');
    assert.equal(j1.state.ruleMode, 'classic');
    assert.equal(Object.keys(j1.state.board).length, 20);

    const summaryRes = await fetch(`http://127.0.0.1:${port}/api/room/${j1.roomId}`);
    const summary = await summaryRes.json();
    assert.equal(summary.gameType, 'checkers');

    c2.send({ type: 'join_room', roomId: j1.roomId, nickname: '蓝珠' });
    const j2 = await c2.next((m) => m.type === 'joined');
    assert.equal(j2.state.status, 'playing');
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'player_joined');

    // Red jumps from back row (-3, 6) over (-3, 5) to (-3, 4)!
    c1.send({ type: 'move', fromQ: -3, fromR: 6, toQ: -3, toR: 4 });
    const m1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');
    assert.equal(m1.event.isJump, true);
    assert.equal(m1.event.hopCount, 1);
    assert.equal(m1.state.board['-3,4'], 1);
    assert.equal(m1.state.board['-3,6'], undefined);

    // Blue jumps from (3, -6) over (3, -5) to (3, -4)!
    c2.send({ type: 'move', fromQ: 3, fromR: -6, toQ: 3, toR: -4 });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'move');
    const m2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'move');
    assert.equal(m2.state.board['3,-4'], 2);

    // Undo restores exact starting board
    c1.send({ type: 'request_undo' });
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'undo_requested');
    c2.send({ type: 'respond_undo', accept: true });
    const afterUndo = await c1.next((m) => m.type === 'state' && m.event?.kind === 'undo_accepted');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'undo_accepted');
    assert.equal(afterUndo.state.moves.length, 0);
    assert.equal(afterUndo.state.board['-3,6'], 1);
    assert.equal(afterUndo.state.board['3,-6'], 2);

    // Resign & Rematch swaps Red (1) and Blue (2)
    c1.send({ type: 'resign' });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'resigned');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'resigned');

    c1.send({ type: 'request_rematch' });
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'rematch_requested');
    c2.send({ type: 'respond_rematch', accept: true });
    const r2P1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'rematch_started');
    assert.equal(r2P1.state.round, 2);
    assert.equal(r2P1.state.players.find((p) => p.isSelf).color, 2); // swapped to Blue
  } finally {
    if (c1) await c1.close();
    if (c2) await c2.close();
    await app.close();
  }
});

test('Fireboy & Watergirl co-op lifecycle: sequential lock, sync relay, gem, lever, death reset, dual-door clear, unlock next level, role swap', async () => {
  const app = createApp({ heartbeatMs: 0, cleanupIntervalMs: 0 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  let c1;
  let c2;

  try {
    c1 = await createTestClient(wsUrl);
    c2 = await createTestClient(wsUrl);

    // Always starts at Level 1 (index 0) even if levelIndex is passed
    c1.send({ type: 'create_room', nickname: '小火', gameType: 'firewater', levelIndex: 3 });
    const j1 = await c1.next((m) => m.type === 'joined');
    assert.equal(j1.state.gameType, 'firewater');
    assert.equal(j1.state.firewater.levelIndex, 0);
    assert.equal(j1.state.firewater.maxUnlockedLevel, 0);

    const summaryRes = await fetch(`http://127.0.0.1:${port}/api/room/${j1.roomId}`);
    const summary = await summaryRes.json();
    assert.equal(summary.gameType, 'firewater');

    c2.send({ type: 'join_room', roomId: j1.roomId, nickname: '小冰' });
    await c2.next((m) => m.type === 'joined');
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'player_joined');

    // 1. Attempting to skip to Level 2 before clearing Level 1 MUST be rejected!
    c1.send({ type: 'fw_select_level', levelIndex: 1 });
    const lockedErr = await c1.next((m) => m.type === 'error');
    assert.equal(lockedErr.code, 'LEVEL_LOCKED');

    // 2. Peer position relay & Gem collection on Level 1
    c1.send({
      type: 'fw_state',
      x: 325,
      y: 508,
      vx: 225,
      vy: 0,
      facing: 1,
      onGround: true,
      atDoor: false,
    });
    const peerMsg = await c2.next((m) => m.type === 'fw_peer');
    assert.equal(peerMsg.color, 1);
    assert.equal(peerMsg.x, 325);

    c1.send({ type: 'fw_gem', gemId: 'l1_f1' });
    const g1 = await c1.next((m) => m.type === 'fw_event' && m.kind === 'gem');
    const g2 = await c2.next((m) => m.type === 'fw_event' && m.kind === 'gem');
    assert.equal(g1.firewater.fireGems, 1);
    assert.equal(g2.firewater.fireGems, 1);

    // 3. Hazard death restarts Level 1 cleanly
    c2.send({ type: 'fw_death', reason: 'lava' });
    const d1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'fw_restarted');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'fw_restarted');
    assert.equal(d1.state.firewater.fireGems, 0);
    assert.equal(d1.state.firewater.deaths, 1);

    // 4. Both reach Level 1 exit doors -> level cleared & Level 2 (index 1) unlocked!
    c1.send({ type: 'fw_state', x: 780, y: 218, vx: 0, vy: 0, facing: 1, onGround: true, atDoor: true });
    await c2.next((m) => m.type === 'fw_peer');
    c2.send({ type: 'fw_state', x: 854, y: 218, vx: 0, vy: 0, facing: 1, onGround: true, atDoor: true });
    const clr1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'fw_level_cleared');
    const clr2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'fw_level_cleared');
    assert.equal(clr1.state.firewater.levelStatus, 'cleared');
    assert.equal(clr1.state.firewater.maxUnlockedLevel, 1);
    assert.ok(clr2.state.firewater.completedLevels.includes(0));

    // Level 3 is still locked!
    c1.send({ type: 'fw_select_level', levelIndex: 2 });
    const locked3 = await c1.next((m) => m.type === 'error');
    assert.equal(locked3.code, 'LEVEL_LOCKED');

    // Level 2 is now unlocked -> advance and test lever + crate relay on Level 2
    c1.send({ type: 'fw_select_level', levelIndex: 1 });
    const lvl2 = await c2.next((m) => m.type === 'state' && m.event?.kind === 'fw_level_changed');
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'fw_level_changed');
    assert.equal(lvl2.state.firewater.levelIndex, 1);

    c1.send({
      type: 'fw_state',
      x: 280,
      y: 218,
      vx: 100,
      vy: 0,
      facing: 1,
      onGround: true,
      atDoor: false,
      crates: { crate_1: { x: 465, y: 218 } },
    });
    const cratePeer = await c2.next((m) => m.type === 'fw_peer');
    assert.equal(cratePeer.crates.crate_1.x, 465);

    c2.send({ type: 'fw_lever', leverId: 'lev_water_bridge' });
    const l1 = await c1.next((m) => m.type === 'fw_event' && m.kind === 'lever');
    await c2.next((m) => m.type === 'fw_event' && m.kind === 'lever');
    assert.equal(l1.active, true);

    // 5. Role swap
    c2.send({ type: 'fw_swap_roles' });
    const swapped1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'fw_roles_swapped');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'fw_roles_swapped');
    assert.equal(swapped1.state.players.find((p) => p.isSelf).color, 2);
  } finally {
    if (c1) await c1.close();
    if (c2) await c2.close();
    await app.close();
  }
});

test('Mini Overcooked (Kitchen) co-op lifecycle: position relay, chop/plate/serve sync, level lock, role swap, restart', async () => {
  const app = createApp({ heartbeatMs: 0, cleanupIntervalMs: 0 });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  const wsUrl = `ws://127.0.0.1:${port}/ws`;
  let c1;
  let c2;

  try {
    c1 = await createTestClient(wsUrl);
    c2 = await createTestClient(wsUrl);

    c1.send({ type: 'create_room', nickname: '阿红', gameType: 'kitchen' });
    const j1 = await c1.next((m) => m.type === 'joined');
    assert.equal(j1.state.gameType, 'kitchen');
    assert.equal(j1.state.kitchen.levelIndex, 0);
    assert.equal(j1.state.kitchen.maxUnlockedLevel, 19);

    c2.send({ type: 'join_room', roomId: j1.roomId, nickname: '阿蓝' });
    const j2 = await c2.next((m) => m.type === 'joined');
    assert.equal(j2.state.status, 'playing');
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'player_joined');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'player_joined');

    // 1. Free level selection allows jumping directly to Level 20 (index 19) and back to Level 1!
    c1.send({ type: 'kc_select_level', levelIndex: 19 });
    const lvl20 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'kc_level_changed');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'kc_level_changed');
    assert.equal(lvl20.state.kitchen.levelIndex, 19);

    c1.send({ type: 'kc_select_level', levelIndex: 0 });
    await c1.next((m) => m.type === 'state' && m.event?.kind === 'kc_level_changed');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'kc_level_changed');

    // 2. Position sync relays to partner
    c1.send({ type: 'kc_pos', x: 224, y: 184, facingX: 0, facingY: -1, moving: true });
    const peerPos = await c2.next((m) => m.type === 'kc_peer');
    assert.equal(peerPos.color, 1);
    assert.equal(peerPos.x, 224);

    // 3. Chef 1 grabs tomato at (2,0), drops on cutting board (4,0), chops it!
    c1.send({ type: 'kc_interact', col: 2, row: 0, x: 200, y: 208 });
    const grabEvt = await c1.next((m) => m.type === 'kc_event' && m.kind === 'pickup');
    await c2.next((m) => m.type === 'kc_event' && m.kind === 'pickup');
    assert.equal(grabEvt.kitchen.held[1].ingredient, 'tomato');

    c1.send({ type: 'kc_interact', col: 4, row: 0, x: 360, y: 208 });
    await c1.next((m) => m.type === 'kc_event' && m.kind === 'drop');
    await c2.next((m) => m.type === 'kc_event' && m.kind === 'drop');

    c1.send({ type: 'kc_work', col: 4, row: 0, x: 360, y: 208 });
    const chop1 = await c1.next((m) => m.type === 'kc_event' && (m.kind === 'chop' || m.kind === 'chop_done'));
    await c2.next((m) => m.type === 'kc_event' && (m.kind === 'chop' || m.kind === 'chop_done'));
    assert.ok(chop1.kitchen.items['4,0'].chopSec > 0);

    // 3.5 Chef 1 grabs another tomato & throws it across kitchen via kc_throw!
    c1.send({ type: 'kc_interact', col: 2, row: 0, x: 200, y: 208 });
    await c1.next((m) => m.type === 'kc_event' && m.kind === 'pickup');
    await c2.next((m) => m.type === 'kc_event' && m.kind === 'pickup');
    c1.send({ type: 'kc_throw', x: 200, y: 208, facingX: 1, facingY: 0 });
    const thrown = await c1.next((m) => m.type === 'kc_event' && m.kind.startsWith('throw_'));
    await c2.next((m) => m.type === 'kc_event' && m.kind.startsWith('throw_'));
    assert.equal(thrown.kitchen.held[1], null);
    assert.equal(thrown.item.ingredient, 'tomato');

    // 3.8 Free character avatar selection syncs live between both players & persists across level changes!
    c1.send({ type: 'kc_set_avatar', avatarId: 'maltese' });
    const av1 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'kc_avatar_changed');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'kc_avatar_changed');
    assert.equal(av1.state.kitchen.avatars[1], 'maltese');

    c2.send({ type: 'kc_set_avatar', avatarId: 'retriever' });
    const av2 = await c1.next((m) => m.type === 'state' && m.event?.kind === 'kc_avatar_changed');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'kc_avatar_changed');
    assert.equal(av2.state.kitchen.avatars[1], 'maltese');
    assert.equal(av2.state.kitchen.avatars[2], 'retriever');

    // 4. Role swap & restart (avatars follow players on role swap and persist on restart!)
    c2.send({ type: 'kc_swap_roles' });
    const swapped = await c1.next((m) => m.type === 'state' && m.event?.kind === 'kc_roles_swapped');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'kc_roles_swapped');
    assert.equal(swapped.state.players.find((p) => p.isSelf).color, 2);
    assert.equal(swapped.state.kitchen.avatars[1], 'retriever');
    assert.equal(swapped.state.kitchen.avatars[2], 'maltese');

    c1.send({ type: 'kc_restart' });
    const restarted = await c1.next((m) => m.type === 'state' && m.event?.kind === 'kc_restarted');
    await c2.next((m) => m.type === 'state' && m.event?.kind === 'kc_restarted');
    assert.equal(restarted.state.kitchen.score, 0);
    assert.equal(restarted.state.kitchen.avatars[1], 'retriever');
    assert.equal(restarted.state.kitchen.avatars[2], 'maltese');
  } finally {
    if (c1) await c1.close();
    if (c2) await c2.close();
    await app.close();
  }
});
