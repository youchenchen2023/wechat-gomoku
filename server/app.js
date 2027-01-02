'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WSServer } = require('./ws');
const { RoomManager } = require('./rooms');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function serveStaticFile(req, res, pathname) {
  let targetPath = pathname === '/' ? '/index.html' : pathname;
  try {
    targetPath = decodeURIComponent(targetPath);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const resolved = path.resolve(PUBLIC_DIR, `.${targetPath}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stat) => {
    if (err || !stat.isFile()) {
      // Fallback to index.html for clean routes without extension
      if (!path.extname(targetPath)) {
        const indexPath = path.join(PUBLIC_DIR, 'index.html');
        fs.readFile(indexPath, (readErr, data) => {
          if (readErr) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Not Found');
            return;
          }
          res.writeHead(200, {
            'Content-Type': MIME_TYPES['.html'],
            'Cache-Control': 'no-cache',
          });
          res.end(data);
        });
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(resolved, (readErr, data) => {
      if (readErr) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Internal Server Error');
        return;
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
  });
}

function createApp(options = {}) {
  const roomManager = new RoomManager({
    cleanupIntervalMs: options.cleanupIntervalMs,
  });

  const startedAt = Date.now();

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;

    if (req.method === 'GET' && pathname === '/api/health') {
      sendJson(res, 200, {
        ok: true,
        rooms: roomManager.rooms.size,
        uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      });
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/api/room/')) {
      const roomId = pathname.slice('/api/room/'.length);
      sendJson(res, 200, roomManager.getRoomSummary(roomId));
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    serveStaticFile(req, res, pathname);
  });

  const wss = new WSServer(server, {
    path: '/ws',
    heartbeatMs: options.heartbeatMs ?? 25000,
  });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      if (typeof raw !== 'string') {
        return;
      }
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        ws.sendJSON({ type: 'error', code: 'BAD_JSON', message: '消息格式无效' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') {
        return;
      }

      try {
        switch (msg.type) {
          case 'ping':
            ws.sendJSON({ type: 'pong', ts: Date.now() });
            break;
          case 'create_room':
            roomManager.createRoom(ws, msg);
            break;
          case 'join_room':
            roomManager.joinRoom(ws, msg);
            break;
          case 'reconnect':
            roomManager.reconnectRoom(ws, msg);
            break;
          case 'move':
            roomManager.placeMove(ws, msg);
            break;
          case 'respond_swap':
            roomManager.respondSwap(ws, msg);
            break;
          case 'request_undo':
            roomManager.requestUndo(ws);
            break;
          case 'respond_undo':
            roomManager.respondUndo(ws, msg);
            break;
          case 'request_draw':
            roomManager.requestDraw(ws);
            break;
          case 'respond_draw':
            roomManager.respondDraw(ws, msg);
            break;
          case 'cancel_request':
            roomManager.cancelRequest(ws);
            break;
          case 'resign':
            roomManager.resign(ws);
            break;
          case 'request_rematch':
            roomManager.requestRematch(ws);
            break;
          case 'respond_rematch':
            roomManager.respondRematch(ws, msg);
            break;
          case 'update_nickname':
            roomManager.updateNickname(ws, msg);
            break;
          case 'fw_state':
            roomManager.fwSyncState(ws, msg);
            break;
          case 'fw_gem':
            roomManager.fwCollectGem(ws, msg);
            break;
          case 'fw_lever':
            roomManager.fwToggleLever(ws, msg);
            break;
          case 'fw_death':
            roomManager.fwReportDeath(ws, msg);
            break;
          case 'fw_restart':
            roomManager.fwRestartLevel(ws);
            break;
          case 'fw_select_level':
            roomManager.fwSelectLevel(ws, msg);
            break;
          case 'fw_swap_roles':
            roomManager.fwSwapRoles(ws);
            break;
          case 'kc_pos':
            roomManager.kcSyncPos(ws, msg);
            break;
          case 'kc_interact':
            roomManager.kcInteract(ws, msg);
            break;
          case 'kc_work':
            roomManager.kcWork(ws, msg);
            break;
          case 'kc_throw':
            roomManager.kcThrow(ws, msg);
            break;
          case 'kc_restart':
            roomManager.kcRestartLevel(ws);
            break;
          case 'kc_select_level':
            roomManager.kcSelectLevel(ws, msg);
            break;
          case 'kc_swap_roles':
            roomManager.kcSwapRoles(ws);
            break;
          case 'kc_set_avatar':
            roomManager.kcSetAvatar(ws, msg);
            break;
          case 'leave_room':
            roomManager.leaveRoom(ws);
            break;
          default:
            ws.sendJSON({ type: 'error', code: 'UNKNOWN_TYPE', message: '不支持的操作类型' });
            break;
        }
      } catch (err) {
        console.error('[WS handler error]', err);
        ws.sendJSON({ type: 'error', code: 'SERVER_ERROR', message: '服务器处理异常，请重试' });
      }
    });

    ws.on('close', () => {
      roomManager.handleDisconnect(ws);
    });
  });

  function close() {
    wss.close();
    roomManager.close();
    return new Promise((resolve) => {
      server.close(() => resolve());
    });
  }

  return { server, wss, roomManager, close };
}

module.exports = { createApp };
