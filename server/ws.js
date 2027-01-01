'use strict';

const crypto = require('crypto');
const { EventEmitter } = require('events');

const WS_MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD_BYTES = 64 * 1024;

const OPCODE = {
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa,
};

const READY_STATE = {
  OPEN: 1,
  CLOSING: 2,
  CLOSED: 3,
};

function encodeFrame(opcode, payloadBuffer = Buffer.alloc(0)) {
  const payload = Buffer.isBuffer(payloadBuffer)
    ? payloadBuffer
    : Buffer.from(payloadBuffer);
  const len = payload.length;

  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payload]);
}

class WSConnection extends EventEmitter {
  constructor(socket) {
    super();
    this.socket = socket;
    this.readyState = READY_STATE.OPEN;
    this.isAlive = true;

    this._buffer = Buffer.alloc(0);
    this._fragments = null;
    this._fragmentOpcode = null;
    this._fragmentSize = 0;
    this._closedEmitted = false;

    socket.setNoDelay(true);

    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('error', () => {
      this._finalizeClose(1006, '');
    });
    socket.on('end', () => {
      this._finalizeClose(1000, '');
    });
    socket.on('close', () => {
      this._finalizeClose(1006, '');
    });
  }

  send(data) {
    if (this.readyState !== READY_STATE.OPEN || this.socket.destroyed) {
      return false;
    }
    const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const opcode = typeof data === 'string' ? OPCODE.TEXT : OPCODE.BINARY;
    try {
      this.socket.write(encodeFrame(opcode, payload));
      return true;
    } catch {
      this._finalizeClose(1006, '');
      return false;
    }
  }

  sendJSON(obj) {
    return this.send(JSON.stringify(obj));
  }

  ping(payload = Buffer.alloc(0)) {
    if (this.readyState !== READY_STATE.OPEN || this.socket.destroyed) {
      return;
    }
    try {
      this.socket.write(encodeFrame(OPCODE.PING, payload));
    } catch {
      this._finalizeClose(1006, '');
    }
  }

  pong(payload = Buffer.alloc(0)) {
    if (this.readyState !== READY_STATE.OPEN || this.socket.destroyed) {
      return;
    }
    try {
      this.socket.write(encodeFrame(OPCODE.PONG, payload));
    } catch {
      this._finalizeClose(1006, '');
    }
  }

  close(code = 1000, reason = '') {
    if (this.readyState >= READY_STATE.CLOSING) {
      return;
    }
    this.readyState = READY_STATE.CLOSING;
    const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 123);
    const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);

    try {
      if (!this.socket.destroyed) {
        this.socket.write(encodeFrame(OPCODE.CLOSE, payload));
        this.socket.end();
      }
    } catch {
      // ignore socket errors during close
    }
    this._finalizeClose(code, reason);
  }

  terminate() {
    this.readyState = READY_STATE.CLOSED;
    try {
      if (!this.socket.destroyed) {
        this.socket.destroy();
      }
    } catch {
      // ignore
    }
    this._finalizeClose(1006, '');
  }

  _finalizeClose(code, reason) {
    this.readyState = READY_STATE.CLOSED;
    if (this._closedEmitted) {
      return;
    }
    this._closedEmitted = true;
    this.emit('close', code, reason);
  }

  _onData(chunk) {
    if (this.readyState !== READY_STATE.OPEN) {
      return;
    }

    this._buffer = this._buffer.length === 0 ? chunk : Buffer.concat([this._buffer, chunk]);

    while (this._buffer.length >= 2 && this.readyState === READY_STATE.OPEN) {
      const b0 = this._buffer[0];
      const b1 = this._buffer[1];

      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;

      if (rsv !== 0) {
        this.close(1002, 'Unsupported RSV bits');
        return;
      }

      if (!masked) {
        this.close(1002, 'Client frames must be masked');
        return;
      }

      let offset = 2;
      if (payloadLen === 126) {
        if (this._buffer.length < 4) {
          break;
        }
        payloadLen = this._buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this._buffer.length < 10) {
          break;
        }
        const bigLen = this._buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
          this.close(1009, 'Payload too large');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_PAYLOAD_BYTES) {
        this.close(1009, 'Payload too large');
        return;
      }

      const frameTotalLen = offset + 4 + payloadLen;
      if (this._buffer.length < frameTotalLen) {
        break;
      }

      const maskKey = this._buffer.subarray(offset, offset + 4);
      const maskedPayload = this._buffer.subarray(offset + 4, frameTotalLen);
      const payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = maskedPayload[i] ^ maskKey[i & 3];
      }

      this._buffer = this._buffer.subarray(frameTotalLen);
      this.isAlive = true;

      // Control frames (0x8 - 0xF)
      if (opcode >= 0x8) {
        if (!fin || payloadLen > 125) {
          this.close(1002, 'Invalid control frame');
          return;
        }

        if (opcode === OPCODE.CLOSE) {
          const code = payloadLen >= 2 ? payload.readUInt16BE(0) : 1000;
          const reason = payloadLen > 2 ? payload.subarray(2).toString('utf8') : '';
          this.close(code, reason);
          return;
        }

        if (opcode === OPCODE.PING) {
          this.pong(payload);
          continue;
        }

        if (opcode === OPCODE.PONG) {
          this.emit('pong', payload);
          continue;
        }

        this.close(1002, 'Unknown control opcode');
        return;
      }

      // Data frames
      if (opcode === OPCODE.CONTINUATION) {
        if (!this._fragments) {
          this.close(1002, 'Unexpected continuation frame');
          return;
        }
        this._fragmentSize += payload.length;
        if (this._fragmentSize > MAX_PAYLOAD_BYTES) {
          this.close(1009, 'Fragmented message too large');
          return;
        }
        this._fragments.push(payload);
        if (fin) {
          const full = Buffer.concat(this._fragments);
          const msgOpcode = this._fragmentOpcode;
          this._fragments = null;
          this._fragmentOpcode = null;
          this._fragmentSize = 0;
          this._emitDataMessage(msgOpcode, full);
        }
      } else if (opcode === OPCODE.TEXT || opcode === OPCODE.BINARY) {
        if (this._fragments) {
          this.close(1002, 'Expected continuation frame');
          return;
        }
        if (fin) {
          this._emitDataMessage(opcode, payload);
        } else {
          this._fragments = [payload];
          this._fragmentOpcode = opcode;
          this._fragmentSize = payload.length;
        }
      } else {
        this.close(1002, 'Unsupported data opcode');
        return;
      }
    }
  }

  _emitDataMessage(opcode, buffer) {
    if (opcode === OPCODE.TEXT) {
      this.emit('message', buffer.toString('utf8'));
    } else {
      this.emit('message', buffer);
    }
  }
}

class WSServer extends EventEmitter {
  constructor(httpServer, options = {}) {
    super();
    this.path = options.path || '/ws';
    this.heartbeatMs = options.heartbeatMs ?? 25000;
    this.clients = new Set();

    this._onUpgrade = (req, socket, head) => this._handleUpgrade(req, socket, head);
    httpServer.on('upgrade', this._onUpgrade);

    if (this.heartbeatMs > 0) {
      this._heartbeatTimer = setInterval(() => {
        for (const client of this.clients) {
          if (!client.isAlive) {
            client.terminate();
            continue;
          }
          client.isAlive = false;
          client.ping();
        }
      }, this.heartbeatMs);
      if (typeof this._heartbeatTimer.unref === 'function') {
        this._heartbeatTimer.unref();
      }
    }
  }

  _handleUpgrade(req, socket, head) {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname !== this.path) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    if (upgradeHeader !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(`${key}${WS_MAGIC}`)
      .digest('base64');

    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey}`,
      '',
      '',
    ].join('\r\n');

    socket.write(responseHeaders);

    const conn = new WSConnection(socket);
    this.clients.add(conn);
    conn.on('close', () => {
      this.clients.delete(conn);
    });

    this.emit('connection', conn, req);

    if (head && head.length > 0) {
      conn._onData(head);
    }
  }

  close() {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
    for (const client of Array.from(this.clients)) {
      client.terminate();
    }
    this.clients.clear();
  }
}

module.exports = {
  WSServer,
  WSConnection,
  READY_STATE,
};
