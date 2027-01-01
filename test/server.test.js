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

    // 1. Create room with Chinese nickname (tests UTF-8 WebSocket framing)
    c1.send({ type: 'create_room', nickname: '阿明' });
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

    c1.send({ type: 'create_room', nickname: '玩家A' });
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
