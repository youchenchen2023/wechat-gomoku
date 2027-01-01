'use strict';

(function attachXiangqiBoard(global) {
  const ROWS = 10;
  const COLS = 9;
  const PAD_RATIO = 0.62;
  const ASPECT = (COLS - 1 + PAD_RATIO * 2) / (ROWS - 1 + PAD_RATIO * 2); // ~0.9023

  const PIECE_LABELS = {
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

  const MARKER_POSITIONS = [
    [2, 1], [2, 7],
    [7, 1], [7, 7],
    [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
    [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
  ];

  function isRedPiece(code) {
    return Boolean(code) && code === code.toUpperCase();
  }

  class XiangqiBoard {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onMove = options.onMove || (() => {});
      this.onInvalidTap = options.onInvalidTap || (() => {});

      this.width = 0;
      this.height = 0;
      this.dpr = Math.min(global.devicePixelRatio || 1, 3);
      this.step = 40;
      this.padX = 24;
      this.padY = 24;

      this.board = null;
      this.lastMove = null;
      this.legalMoves = {};
      this.inCheck = false;
      this.turn = 1;
      this.selfColor = 1;
      this.flipped = false;
      this.interactive = false;
      this.showHints = true;
      this.selected = null; // { row, col }

      this._woodCanvas = null;
      this._anim = null;
      this._rafId = null;
      this._resizeRaf = null;
      this._lastMoveNum = 0;

      this._bindEvents();
    }

    _scheduleResize() {
      if (this._resizeRaf) return;
      this._resizeRaf = requestAnimationFrame(() => {
        this._resizeRaf = null;
        this.resize();
      });
    }

    _bindEvents() {
      this._onResize = () => this._scheduleResize();
      global.addEventListener('resize', this._onResize);

      if (typeof ResizeObserver !== 'undefined') {
        const target = this.canvas.parentElement?.parentElement || this.canvas.parentElement;
        if (target) {
          this._ro = new ResizeObserver(() => this._scheduleResize());
          this._ro.observe(target);
        }
      }

      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') {
          return;
        }
        const coord = this._clientToCoord(e.clientX, e.clientY);
        if (!coord) return;
        this._handleTap(coord.row, coord.col);
      });
    }

    resize() {
      if (this.canvas.classList.contains('hidden')) return;
      const parent = this.canvas.parentElement;
      if (!parent) return;

      const stage = parent.parentElement;
      if (stage) {
        const stageRect = stage.getBoundingClientRect();
        if (stageRect.width <= 0 || stageRect.height <= 0) return;

        let reservedHeight = 2;
        for (const child of stage.children) {
          if (child !== parent && !child.classList.contains('hidden')) {
            reservedHeight += child.getBoundingClientRect().height + 8;
          }
        }

        const availW = Math.min(stageRect.width, 720);
        const availH = Math.max(220, Math.min(stageRect.height - reservedHeight, 800));

        let boxW = availW;
        let boxH = boxW / ASPECT;
        if (boxH > availH) {
          boxH = availH;
          boxW = boxH * ASPECT;
        }

        const wPx = `${Math.floor(boxW)}px`;
        const hPx = `${Math.floor(boxH)}px`;
        if (parent.style.width !== wPx || parent.style.height !== hPx) {
          parent.style.width = wPx;
          parent.style.height = hPx;
        }
      }

      const rect = this.canvas.getBoundingClientRect();
      const w = Math.floor(rect.width);
      const h = Math.floor(rect.height);
      if (w < 120 || h < 120) return;

      const dpr = Math.min(global.devicePixelRatio || 1, 3);
      if (w === this.width && h === this.height && dpr === this.dpr && this._woodCanvas) {
        return;
      }

      this.dpr = dpr;
      this.width = w;
      this.height = h;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);

      const stepX = w / (COLS - 1 + PAD_RATIO * 2);
      const stepY = h / (ROWS - 1 + PAD_RATIO * 2);
      this.step = Math.min(stepX, stepY);
      this.padX = (w - (COLS - 1) * this.step) / 2;
      this.padY = (h - (ROWS - 1) * this.step) / 2;

      this._buildWoodCache();
      this.render();
    }

    _toView(row, col) {
      return this.flipped
        ? { vr: ROWS - 1 - row, vc: COLS - 1 - col }
        : { vr: row, vc: col };
    }

    _fromView(vr, vc) {
      return this.flipped
        ? { row: ROWS - 1 - vr, col: COLS - 1 - vc }
        : { row: vr, col: vc };
    }

    _coordToPoint(row, col) {
      const { vr, vc } = this._toView(row, col);
      return {
        x: this.padX + vc * this.step,
        y: this.padY + vr * this.step,
      };
    }

    _clientToCoord(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;

      const vc = Math.round((x - this.padX) / this.step);
      const vr = Math.round((y - this.padY) / this.step);
      if (vr < 0 || vr >= ROWS || vc < 0 || vc >= COLS) {
        return null;
      }

      const px = this.padX + vc * this.step;
      const py = this.padY + vr * this.step;
      if (Math.hypot(x - px, y - py) > this.step * 0.56) {
        return null;
      }

      return this._fromView(vr, vc);
    }

    setState({ board, lastMove, legalMoves, inCheck, turn, selfColor, interactive }) {
      const prevMoveNum = this._lastMoveNum;
      this.board = board || null;
      this.lastMove = lastMove || null;
      this.legalMoves = legalMoves || {};
      this.inCheck = Boolean(inCheck);
      this.turn = turn || 1;
      this.selfColor = selfColor || 1;
      this.flipped = this.selfColor === 2;
      this.interactive = Boolean(interactive);

      const nextMoveNum = lastMove ? lastMove.moveNumber || 0 : 0;
      this._lastMoveNum = nextMoveNum;

      if (lastMove && nextMoveNum > prevMoveNum && lastMove.fromRow !== undefined) {
        this._anim = {
          fromRow: lastMove.fromRow,
          fromCol: lastMove.fromCol,
          toRow: lastMove.toRow,
          toCol: lastMove.toCol,
          piece: lastMove.piece,
          start: performance.now(),
          duration: 165,
        };
        this._kickAnimation();
      }

      // Clear selection whenever turn changes or piece no longer belongs to self
      if (!this.interactive) {
        this.selected = null;
      } else if (this.selected && this.board) {
        const piece = this.board[this.selected.row]?.[this.selected.col];
        const color = piece ? (isRedPiece(piece) ? 1 : 2) : 0;
        if (color !== this.selfColor) {
          this.selected = null;
        }
      }

      this.render();
    }

    setShowHints(enabled) {
      this.showHints = Boolean(enabled);
      this.render();
    }

    clearSelection() {
      this.selected = null;
      this.render();
    }

    _handleTap(row, col) {
      if (!this.board) return;
      if (!this.interactive) {
        this.onInvalidTap('NOT_YOUR_TURN');
        return;
      }

      const piece = this.board[row]?.[col];
      const pieceColor = piece ? (isRedPiece(piece) ? 1 : 2) : 0;

      // If a piece is already selected, try moving to (row, col)
      if (this.selected) {
        if (this.selected.row === row && this.selected.col === col) {
          this.selected = null;
          this.render();
          return;
        }

        // Switching to another own piece
        if (pieceColor === this.selfColor) {
          this.selected = { row, col };
          this.render();
          return;
        }

        const key = `${this.selected.row},${this.selected.col}`;
        const legal = this.legalMoves[key] || [];
        const targetMove = legal.find((m) => m.row === row && m.col === col);
        if (targetMove) {
          const from = this.selected;
          this.selected = null;
          this.render();
          this.onMove({
            fromRow: from.row,
            fromCol: from.col,
            toRow: row,
            toCol: col,
          });
          return;
        }

        // Not a legal move target
        this.onInvalidTap(this.inCheck ? 'MUST_RESOLVE_CHECK' : 'ILLEGAL_TARGET');
        return;
      }

      // No piece selected yet: select own piece
      if (pieceColor === this.selfColor) {
        this.selected = { row, col };
        this.render();
      }
    }

    _buildWoodCache() {
      const off = document.createElement('canvas');
      off.width = this.canvas.width;
      off.height = this.canvas.height;
      const ctx = off.getContext('2d');
      ctx.scale(this.dpr, this.dpr);

      const w = this.width;
      const h = this.height;
      const s = this.step;
      const px = this.padX;
      const py = this.padY;
      const gridW = (COLS - 1) * s;
      const gridH = (ROWS - 1) * s;

      // Warm traditional pearwood gradient
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#ebd09a');
      bg.addColorStop(0.5, '#e0ba78');
      bg.addColorStop(1, '#d2a35a');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle wood grain
      ctx.save();
      for (let i = 0; i < 40; i++) {
        const y = (i / 40) * h;
        ctx.beginPath();
        ctx.moveTo(0, y);
        const amp = 1.5 + (i % 3) * 0.6;
        const phase = i * 0.85;
        for (let x = 0; x <= w; x += 26) {
          ctx.lineTo(x, y + Math.sin(x * 0.014 + phase) * amp);
        }
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(128, 82, 28, 0.05)' : 'rgba(255, 244, 214, 0.06)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // Subtle vignette
      const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
      vig.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
      vig.addColorStop(1, 'rgba(90, 52, 16, 0.14)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // Outer decorative double frame around grid
      const frameGap = Math.max(4, s * 0.12);
      ctx.strokeStyle = 'rgba(74, 45, 19, 0.88)';
      ctx.lineWidth = 2.2;
      ctx.strokeRect(px - frameGap, py - frameGap, gridW + frameGap * 2, gridH + frameGap * 2);

      ctx.strokeStyle = 'rgba(74, 45, 19, 0.86)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(px, py, gridW, gridH);

      // Horizontal lines (rows 1..8)
      ctx.lineWidth = 1;
      for (let r = 1; r < ROWS - 1; r++) {
        const y = Math.round(py + r * s) + 0.5;
        ctx.beginPath();
        ctx.moveTo(px, y);
        ctx.lineTo(px + gridW, y);
        ctx.stroke();
      }

      // Vertical lines split cleanly at the river (cols 1..7)
      const riverTopY = py + 4 * s;
      const riverBotY = py + 5 * s;
      for (let c = 1; c < COLS - 1; c++) {
        const x = Math.round(px + c * s) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, py);
        ctx.lineTo(x, riverTopY);
        ctx.moveTo(x, riverBotY);
        ctx.lineTo(x, py + gridH);
        ctx.stroke();
      }

      // Nine Palace diagonals (top & bottom)
      ctx.beginPath();
      // Top palace (rows 0..2, cols 3..5)
      ctx.moveTo(px + 3 * s, py);
      ctx.lineTo(px + 5 * s, py + 2 * s);
      ctx.moveTo(px + 5 * s, py);
      ctx.lineTo(px + 3 * s, py + 2 * s);
      // Bottom palace (rows 7..9, cols 3..5)
      ctx.moveTo(px + 3 * s, py + 7 * s);
      ctx.lineTo(px + 5 * s, py + 9 * s);
      ctx.moveTo(px + 5 * s, py + 7 * s);
      ctx.lineTo(px + 3 * s, py + 9 * s);
      ctx.stroke();

      // Cannon & Pawn corner ticks (炮位/兵位折角星标)
      const gap = Math.max(3, s * 0.1);
      const arm = Math.max(5, s * 0.18);
      ctx.lineWidth = 1.1;
      for (const [mr, mc] of MARKER_POSITIONS) {
        const cx = px + mc * s;
        const cy = py + mr * s;
        const drawLeft = mc > 0;
        const drawRight = mc < COLS - 1;
        ctx.beginPath();
        if (drawLeft) {
          ctx.moveTo(cx - gap - arm, cy - gap);
          ctx.lineTo(cx - gap, cy - gap);
          ctx.lineTo(cx - gap, cy - gap - arm);
          ctx.moveTo(cx - gap - arm, cy + gap);
          ctx.lineTo(cx - gap, cy + gap);
          ctx.lineTo(cx - gap, cy + gap + arm);
        }
        if (drawRight) {
          ctx.moveTo(cx + gap + arm, cy - gap);
          ctx.lineTo(cx + gap, cy - gap);
          ctx.lineTo(cx + gap, cy - gap - arm);
          ctx.moveTo(cx + gap + arm, cy + gap);
          ctx.lineTo(cx + gap, cy + gap);
          ctx.lineTo(cx + gap, cy + gap + arm);
        }
        ctx.stroke();
      }

      // River inscription: 楚河 · 汉界
      const riverY = py + 4.5 * s;
      const riverFont = Math.max(15, Math.min(30, s * 0.56));
      ctx.save();
      ctx.font = `600 ${riverFont}px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "PingFang SC", serif`;
      ctx.fillStyle = 'rgba(84, 52, 22, 0.72)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('楚  河', px + 2 * s, riverY + 1);
      ctx.fillText('汉  界', px + 6 * s, riverY + 1);
      ctx.restore();

      this._woodCanvas = off;
    }

    _kickAnimation() {
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
      }
      const tick = (now) => {
        this.render(now);
        if (this._anim && now - this._anim.start < this._anim.duration) {
          this._rafId = requestAnimationFrame(tick);
        } else {
          this._anim = null;
          this._rafId = null;
          this.render();
        }
      };
      this._rafId = requestAnimationFrame(tick);
    }

    render(now = performance.now()) {
      if (!this.width || !this._woodCanvas) return;

      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this._woodCanvas, 0, 0);
      ctx.scale(this.dpr, this.dpr);

      const radius = this.step * 0.445;

      // 1. Last move trace brackets (from + to)
      if (this.lastMove && this.lastMove.fromRow !== undefined) {
        const fromPt = this._coordToPoint(this.lastMove.fromRow, this.lastMove.fromCol);
        const toPt = this._coordToPoint(this.lastMove.toRow, this.lastMove.toCol);

        // Origin subtle dashed ring
        ctx.save();
        ctx.beginPath();
        ctx.arc(fromPt.x, fromPt.y, radius * 0.42, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(36, 120, 88, 0.65)';
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.restore();

        // Destination corner brackets
        this._drawCornerBox(ctx, toPt.x, toPt.y, radius * 1.06, 'rgba(36, 120, 88, 0.85)');
      }

      // 2. Active check warning ring around threatened King
      if (this.inCheck && this.board) {
        const targetKing = this.turn === 1 ? 'K' : 'k';
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            if (this.board[r][c] === targetKing) {
              const pt = this._coordToPoint(r, c);
              ctx.save();
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, radius * 1.16, 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(214, 48, 36, 0.24)';
              ctx.fill();
              ctx.strokeStyle = '#d63024';
              ctx.lineWidth = 2.8;
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // 3. Legal move hints for selected piece (empty dots drawn under pieces)
      let selectedLegal = [];
      if (this.selected && this.interactive) {
        selectedLegal = this.legalMoves[`${this.selected.row},${this.selected.col}`] || [];
        if (this.showHints) {
          for (const m of selectedLegal) {
            if (!m.capture) {
              const pt = this._coordToPoint(m.row, m.col);
              ctx.save();
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, Math.max(4.5, radius * 0.28), 0, Math.PI * 2);
              ctx.fillStyle = 'rgba(36, 120, 88, 0.78)';
              ctx.fill();
              ctx.beginPath();
              ctx.arc(pt.x, pt.y, Math.max(7.5, radius * 0.44), 0, Math.PI * 2);
              ctx.strokeStyle = 'rgba(36, 120, 88, 0.35)';
              ctx.lineWidth = 1.6;
              ctx.stroke();
              ctx.restore();
            }
          }
        }
      }

      // 4. Draw all pieces on board
      if (this.board) {
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const code = this.board[r][c];
            if (!code) continue;

            // Skip animating destination piece until animation draws it on top
            if (this._anim && this._anim.toRow === r && this._anim.toCol === c) {
              continue;
            }

            const isSelected = Boolean(
              this.selected && this.selected.row === r && this.selected.col === c
            );
            const pt = this._coordToPoint(r, c);
            this._drawPiece(ctx, pt.x, pt.y, radius, code, isSelected);
          }
        }
      }

      // 5. Capture target rings (drawn on top of enemy pieces so they pop clearly!)
      if (this.selected && this.interactive && this.showHints) {
        for (const m of selectedLegal) {
          if (m.capture) {
            const pt = this._coordToPoint(m.row, m.col);
            ctx.save();
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, radius * 1.07, 0, Math.PI * 2);
            ctx.strokeStyle = '#dc3a2b';
            ctx.lineWidth = 3;
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // 6. Sliding move animation drawn above static pieces
      if (this._anim) {
        const t = Math.max(0, Math.min(1, (now - this._anim.start) / this._anim.duration));
        const eased = 1 - Math.pow(1 - t, 3);
        const fromPt = this._coordToPoint(this._anim.fromRow, this._anim.fromCol);
        const toPt = this._coordToPoint(this._anim.toRow, this._anim.toCol);
        const x = fromPt.x + (toPt.x - fromPt.x) * eased;
        const y = fromPt.y + (toPt.y - fromPt.y) * eased;
        this._drawPiece(ctx, x, y, radius * 1.04, this._anim.piece, false);
      }

      ctx.restore();
    }

    _drawCornerBox(ctx, cx, cy, half, color) {
      const arm = half * 0.42;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      // Top-left
      ctx.moveTo(cx - half, cy - half + arm);
      ctx.lineTo(cx - half, cy - half);
      ctx.lineTo(cx - half + arm, cy - half);
      // Top-right
      ctx.moveTo(cx + half - arm, cy - half);
      ctx.lineTo(cx + half, cy - half);
      ctx.lineTo(cx + half, cy - half + arm);
      // Bottom-left
      ctx.moveTo(cx - half, cy + half - arm);
      ctx.lineTo(cx - half, cy + half);
      ctx.lineTo(cx - half + arm, cy + half);
      // Bottom-right
      ctx.moveTo(cx + half - arm, cy + half);
      ctx.lineTo(cx + half, cy + half);
      ctx.lineTo(cx + half, cy + half - arm);
      ctx.stroke();
      ctx.restore();
    }

    _drawPiece(ctx, x, y, baseRadius, code, isSelected) {
      const red = isRedPiece(code);
      const r = isSelected ? baseRadius * 1.07 : baseRadius;
      const drawY = isSelected ? y - 2 : y;

      ctx.save();

      // Selected halo
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(x, drawY, r * 1.12, 0, Math.PI * 2);
        ctx.strokeStyle = '#247858';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }

      // Drop shadow
      ctx.beginPath();
      ctx.arc(x + r * 0.08, drawY + r * 0.14, r, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? 'rgba(42, 24, 8, 0.38)' : 'rgba(48, 28, 10, 0.3)';
      ctx.fill();

      // Carved wooden piece body
      const bodyGrad = ctx.createRadialGradient(
        x - r * 0.28,
        drawY - r * 0.32,
        r * 0.1,
        x,
        drawY,
        r
      );
      bodyGrad.addColorStop(0, '#fff9ec');
      bodyGrad.addColorStop(0.68, '#f4e4c4');
      bodyGrad.addColorStop(0.92, '#dec08f');
      bodyGrad.addColorStop(1, '#b88e54');

      ctx.beginPath();
      ctx.arc(x, drawY, r, 0, Math.PI * 2);
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Outer wood rim
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#996d36';
      ctx.stroke();

      // Inner engraved colored ring
      const ink = red ? '#b9201a' : '#1d2129';
      ctx.beginPath();
      ctx.arc(x, drawY, r * 0.82, 0, Math.PI * 2);
      ctx.lineWidth = Math.max(1.2, r * 0.075);
      ctx.strokeStyle = ink;
      ctx.stroke();

      // Traditional calligraphy character
      const label = PIECE_LABELS[code] || code;
      const fontSize = Math.max(13, r * 1.12);
      ctx.font = `700 ${fontSize}px "STKaiti", "Kaiti SC", "KaiTi", "Songti SC", "PingFang SC", serif`;
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, drawY + r * 0.04);

      ctx.restore();
    }
  }

  global.XiangqiBoard = XiangqiBoard;
})(window);
