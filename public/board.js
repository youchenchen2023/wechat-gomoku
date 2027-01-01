'use strict';

(function attachBoard(global) {
  const BOARD_SIZE = 15;
  const COL_LABELS = 'ABCDEFGHIJKLMNO';
  const STAR_POINTS = [
    [3, 3],
    [3, 11],
    [7, 7],
    [11, 3],
    [11, 11],
  ];

  function formatCoord(row, col) {
    return `${COL_LABELS[col] || '?'}${BOARD_SIZE - row}`;
  }

  class GomokuBoard {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onSelect = options.onSelect || (() => {});
      this.onHover = options.onHover || (() => {});

      this.size = 0;
      this.dpr = Math.min(global.devicePixelRatio || 1, 3);
      this.padding = 24;
      this.cellSize = 20;

      this.moves = [];
      this.boardMap = new Map();
      this.lastMove = null;
      this.winningLine = null;
      this.forbiddenPoints = [];
      this.forbiddenMap = new Map();
      this.showForbidden = true;
      this.tengenGuide = false;
      this.preview = null; // { row, col, color }
      this.hover = null;   // { row, col, color }
      this.showNumbers = false;
      this.interactive = false;
      this.selfColor = 1;

      this._woodCanvas = null;
      this._animMoveKey = null;
      this._animStart = 0;
      this._rafId = null;
      this._resizeRaf = null;

      this._bindEvents();
      this.resize();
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

      this.canvas.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || !this.interactive) {
          if (this.hover) {
            this.hover = null;
            this.render();
          }
          return;
        }
        const coord = this._clientToCoord(e.clientX, e.clientY);
        if (coord && !this.isOccupied(coord.row, coord.col)) {
          if (!this.hover || this.hover.row !== coord.row || this.hover.col !== coord.col) {
            this.hover = { row: coord.row, col: coord.col, color: this.selfColor };
            this.onHover(coord);
            this.render();
          }
        } else if (this.hover) {
          this.hover = null;
          this.render();
        }
      });

      this.canvas.addEventListener('pointerleave', () => {
        if (this.hover) {
          this.hover = null;
          this.render();
        }
      });

      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') {
          return;
        }
        const coord = this._clientToCoord(e.clientX, e.clientY);
        if (!coord) return;
        this.onSelect(coord, e.pointerType || 'touch');
      });
    }

    resize() {
      if (this.canvas.classList.contains('hidden')) return;
      const parent = this.canvas.parentElement;
      if (!parent) return;

      const stage = parent.parentElement;
      if (stage) {
        const stageRect = stage.getBoundingClientRect();
        let reservedHeight = 2;
        for (const child of stage.children) {
          if (child !== parent && !child.classList.contains('hidden')) {
            reservedHeight += child.getBoundingClientRect().height + 8;
          }
        }
        const maxSide = Math.max(
          200,
          Math.floor(Math.min(stageRect.width, stageRect.height - reservedHeight, 780))
        );
        if (parent.style.width !== `${maxSide}px` || parent.style.height !== `${maxSide}px`) {
          parent.style.width = `${maxSide}px`;
          parent.style.height = `${maxSide}px`;
        }
      }

      const rect = this.canvas.getBoundingClientRect();
      const side = Math.max(190, Math.floor(Math.min(rect.width, rect.height)));
      if (side <= 0) return;

      const dpr = Math.min(global.devicePixelRatio || 1, 3);
      if (side === this.size && dpr === this.dpr && this._woodCanvas) {
        return;
      }

      this.dpr = dpr;
      this.size = side;
      this.canvas.width = Math.round(side * this.dpr);
      this.canvas.height = Math.round(side * this.dpr);

      this.padding = Math.max(14, Math.round(side * 0.044));
      this.cellSize = (side - this.padding * 2) / (BOARD_SIZE - 1);

      this._buildWoodCache();
      this.render();
    }

    _buildWoodCache() {
      const off = document.createElement('canvas');
      off.width = this.canvas.width;
      off.height = this.canvas.height;
      const ctx = off.getContext('2d');
      ctx.scale(this.dpr, this.dpr);

      const s = this.size;

      // Rich Kaya wood base gradient
      const bg = ctx.createLinearGradient(0, 0, s, s);
      bg.addColorStop(0, '#e8c78a');
      bg.addColorStop(0.5, '#ddb46e');
      bg.addColorStop(1, '#cea055');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, s, s);

      // Subtle deterministic wood grain streaks
      ctx.save();
      for (let i = 0; i < 42; i++) {
        const y = (i / 42) * s;
        ctx.beginPath();
        ctx.moveTo(0, y);
        const amp = 1.6 + (i % 4) * 0.7;
        const phase = i * 0.73;
        for (let x = 0; x <= s; x += 24) {
          const offset = Math.sin(x * 0.015 + phase) * amp;
          ctx.lineTo(x, y + offset);
        }
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(136, 88, 30, 0.055)' : 'rgba(255, 240, 205, 0.06)';
        ctx.lineWidth = 1.2 + (i % 3) * 0.6;
        ctx.stroke();
      }
      ctx.restore();

      // Subtle inner vignette
      const vig = ctx.createRadialGradient(s / 2, s / 2, s * 0.28, s / 2, s / 2, s * 0.76);
      vig.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
      vig.addColorStop(1, 'rgba(92, 56, 18, 0.14)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, s, s);

      // Grid lines
      const p = this.padding;
      const step = this.cellSize;
      const gridEnd = p + step * (BOARD_SIZE - 1);

      ctx.strokeStyle = 'rgba(72, 47, 22, 0.82)';
      ctx.lineWidth = 1;
      for (let i = 0; i < BOARD_SIZE; i++) {
        const pos = Math.round(p + i * step) + 0.5;
        ctx.beginPath();
        ctx.moveTo(p, pos);
        ctx.lineTo(gridEnd, pos);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pos, p);
        ctx.lineTo(pos, gridEnd);
        ctx.stroke();
      }

      // Outer crisp double border around grid
      ctx.strokeStyle = 'rgba(72, 47, 22, 0.9)';
      ctx.lineWidth = 1.8;
      ctx.strokeRect(p, p, gridEnd - p, gridEnd - p);

      // Five star points (Hoshi)
      const starRadius = Math.max(2.6, step * 0.13);
      ctx.fillStyle = '#482f16';
      for (const [sr, sc] of STAR_POINTS) {
        ctx.beginPath();
        ctx.arc(p + sc * step, p + sr * step, starRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle edge coordinate labels
      const fontSize = Math.max(8.5, Math.min(12.5, step * 0.34));
      ctx.font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.fillStyle = 'rgba(84, 56, 26, 0.6)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < BOARD_SIZE; i++) {
        const x = p + i * step;
        const y = p + i * step;
        ctx.fillText(COL_LABELS[i], x, p * 0.44);
        ctx.fillText(String(BOARD_SIZE - i), p * 0.42, y);
      }

      this._woodCanvas = off;
    }

    _coordToPoint(row, col) {
      return {
        x: this.padding + col * this.cellSize,
        y: this.padding + row * this.cellSize,
      };
    }

    _clientToCoord(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;

      const col = Math.round((x - this.padding) / this.cellSize);
      const row = Math.round((y - this.padding) / this.cellSize);

      if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) {
        return null;
      }

      const pt = this._coordToPoint(row, col);
      const dist = Math.hypot(x - pt.x, y - pt.y);
      if (dist > this.cellSize * 0.58) {
        return null;
      }

      return { row, col };
    }

    isOccupied(row, col) {
      return this.boardMap.has(`${row},${col}`);
    }

    getForbiddenAt(row, col) {
      return this.forbiddenMap.get(`${row},${col}`) || null;
    }

    setState({
      moves,
      lastMove,
      winningLine,
      forbiddenPoints,
      tengenGuide,
      interactive,
      selfColor,
    }) {
      const prevCount = this.moves.length;
      this.moves = Array.isArray(moves) ? moves : [];
      this.boardMap.clear();
      for (const m of this.moves) {
        this.boardMap.set(`${m.row},${m.col}`, m);
      }

      this.forbiddenPoints = Array.isArray(forbiddenPoints) ? forbiddenPoints : [];
      this.forbiddenMap.clear();
      for (const fp of this.forbiddenPoints) {
        this.forbiddenMap.set(`${fp.row},${fp.col}`, fp);
      }
      this.tengenGuide = Boolean(tengenGuide);

      const newLast = lastMove || (this.moves.length > 0 ? this.moves[this.moves.length - 1] : null);
      if (newLast && this.moves.length > prevCount) {
        this._animMoveKey = `${newLast.row},${newLast.col}`;
        this._animStart = performance.now();
        this._kickAnimation();
      }

      this.lastMove = newLast;
      this.winningLine = winningLine || null;
      this.interactive = Boolean(interactive);
      if (selfColor) {
        this.selfColor = selfColor;
      }

      if (!this.interactive) {
        this.hover = null;
      }

      if (
        this.preview &&
        (this.isOccupied(this.preview.row, this.preview.col) ||
          this.getForbiddenAt(this.preview.row, this.preview.col))
      ) {
        this.preview = null;
      }

      this.render();
    }

    setPreview(preview) {
      this.preview = preview;
      this.render();
    }

    setShowNumbers(enabled) {
      this.showNumbers = Boolean(enabled);
      this.render();
    }

    setShowForbidden(enabled) {
      this.showForbidden = Boolean(enabled);
      this.render();
    }

    _kickAnimation() {
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
      }
      const tick = (now) => {
        this.render(now);
        if (now - this._animStart < 180) {
          this._rafId = requestAnimationFrame(tick);
        } else {
          this._animMoveKey = null;
          this._rafId = null;
          this.render();
        }
      };
      this._rafId = requestAnimationFrame(tick);
    }

    render(now = performance.now()) {
      if (!this.size || !this._woodCanvas) return;

      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this._woodCanvas, 0, 0);
      ctx.scale(this.dpr, this.dpr);

      const radius = this.cellSize * 0.46;

      // Preview crosshair guide (drawn under stones so it looks sleek and uncluttered)
      if (this.preview && this.interactive) {
        const pt = this._coordToPoint(this.preview.row, this.preview.col);
        const p = this.padding;
        const gridEnd = p + this.cellSize * (BOARD_SIZE - 1);

        ctx.save();
        ctx.strokeStyle = 'rgba(36, 120, 88, 0.58)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(p, pt.y);
        ctx.lineTo(gridEnd, pt.y);
        ctx.moveTo(pt.x, p);
        ctx.lineTo(pt.x, gridEnd);
        ctx.stroke();
        ctx.restore();
      }

      // Draw all placed stones
      for (const move of this.moves) {
        const pt = this._coordToPoint(move.row, move.col);
        let scale = 1;
        if (this._animMoveKey === `${move.row},${move.col}`) {
          const t = Math.max(0, Math.min(1, (now - this._animStart) / 150));
          scale = 1.14 - 0.14 * (1 - Math.pow(1 - t, 3));
        }
        this._drawStone(ctx, pt.x, pt.y, radius * scale, move.color, 1);

        if (this.showNumbers) {
          ctx.save();
          const numSize = Math.max(8.5, Math.min(12, radius * 0.92));
          ctx.font = `700 ${numSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const isLatest =
            this.lastMove &&
            this.lastMove.row === move.row &&
            this.lastMove.col === move.col;
          ctx.fillStyle = isLatest
            ? '#ef5744'
            : move.color === 1
              ? 'rgba(255, 255, 255, 0.88)'
              : 'rgba(40, 32, 22, 0.84)';
          ctx.fillText(String(move.moveNumber), pt.x, pt.y + 0.5);
          ctx.restore();
        }
      }

      // Last move indicator (when move numbers are off)
      if (this.lastMove && !this.showNumbers) {
        const pt = this._coordToPoint(this.lastMove.row, this.lastMove.col);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(3, radius * 0.28), 0, Math.PI * 2);
        ctx.fillStyle = '#e04836';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = this.lastMove.color === 1 ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.95)';
        ctx.stroke();
        ctx.restore();
      }

      // Winning 5-in-a-row golden highlight
      if (Array.isArray(this.winningLine) && this.winningLine.length >= 5) {
        const first = this._coordToPoint(this.winningLine[0].row, this.winningLine[0].col);
        const last = this._coordToPoint(
          this.winningLine[this.winningLine.length - 1].row,
          this.winningLine[this.winningLine.length - 1].col
        );

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        ctx.lineTo(last.x, last.y);
        ctx.strokeStyle = 'rgba(246, 189, 54, 0.82)';
        ctx.lineWidth = Math.max(4, radius * 0.34);
        ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(235, 165, 25, 0.75)';
        ctx.shadowBlur = 10;
        ctx.stroke();

        for (const cell of this.winningLine) {
          const pt = this._coordToPoint(cell.row, cell.col);
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, radius * 1.06, 0, Math.PI * 2);
          ctx.strokeStyle = '#f8c346';
          ctx.lineWidth = 2.4;
          ctx.stroke();
        }
        ctx.restore();
      }

      // Tengen (H8) first-move guide ring for Renju tournament rules
      if (this.tengenGuide && this.interactive && !this.isOccupied(7, 7)) {
        const pt = this._coordToPoint(7, 7);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius * 1.05, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(36, 120, 88, 0.14)';
        ctx.fill();
        ctx.strokeStyle = '#247858';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 3]);
        ctx.stroke();

        ctx.setLineDash([]);
        const tipSize = Math.max(9.5, Math.min(12.5, this.cellSize * 0.38));
        ctx.font = `700 ${tipSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.fillStyle = '#1b6045';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('首手天元', pt.x, pt.y + radius * 1.25);
        ctx.restore();
      }

      // Renju forbidden move red X hints (for Black)
      if (this.showForbidden && this.forbiddenPoints.length > 0) {
        const markR = Math.max(5.5, radius * 0.56);
        for (const fp of this.forbiddenPoints) {
          if (this.isOccupied(fp.row, fp.col)) continue;
          const pt = this._coordToPoint(fp.row, fp.col);
          ctx.save();
          // Soft translucent red disc
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, markR * 1.25, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(207, 70, 53, 0.18)';
          ctx.fill();

          // Crisp red X cross
          ctx.strokeStyle = '#d13b2a';
          ctx.lineWidth = Math.max(2, this.cellSize * 0.085);
          ctx.lineCap = 'round';
          const arm = markR * 0.72;
          ctx.beginPath();
          ctx.moveTo(pt.x - arm, pt.y - arm);
          ctx.lineTo(pt.x + arm, pt.y + arm);
          ctx.moveTo(pt.x + arm, pt.y - arm);
          ctx.lineTo(pt.x - arm, pt.y + arm);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Touch preview stone (Anti-misclick mode)
      if (this.preview && this.interactive) {
        const pt = this._coordToPoint(this.preview.row, this.preview.col);
        this._drawStone(ctx, pt.x, pt.y, radius, this.preview.color, 0.62);

        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius * 1.12, 0, Math.PI * 2);
        ctx.strokeStyle = '#247858';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();
      } else if (this.hover && this.interactive) {
        const hoverForbidden = this.getForbiddenAt(this.hover.row, this.hover.col);
        const pt = this._coordToPoint(this.hover.row, this.hover.col);
        if (hoverForbidden) {
          // Draw forbidden tooltip badge on desktop hover
          ctx.save();
          const label = hoverForbidden.label || '禁手';
          const tipFont = Math.max(10.5, Math.min(13, this.cellSize * 0.4));
          ctx.font = `700 ${tipFont}px -apple-system, BlinkMacSystemFont, sans-serif`;
          const textW = ctx.measureText(label).width;
          const boxW = textW + 14;
          const boxH = tipFont + 10;
          const bx = Math.max(4, Math.min(this.size - boxW - 4, pt.x - boxW / 2));
          const by = pt.y - radius - boxH - 6 > 4 ? pt.y - radius - boxH - 6 : pt.y + radius + 6;
          ctx.fillStyle = 'rgba(184, 42, 28, 0.92)';
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(bx, by, boxW, boxH, 6);
          } else {
            ctx.rect(bx, by, boxW, boxH);
          }
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, bx + boxW / 2, by + boxH / 2 + 0.5);
          ctx.restore();
        } else if (!this.tengenGuide || (this.hover.row === 7 && this.hover.col === 7)) {
          // Desktop mouse hover ghost stone
          this._drawStone(ctx, pt.x, pt.y, radius, this.hover.color, 0.36);
        }
      }

      ctx.restore();
    }

    _drawStone(ctx, x, y, r, color, alpha) {
      ctx.save();
      ctx.globalAlpha = alpha;

      // Ground drop shadow
      ctx.beginPath();
      ctx.arc(x + r * 0.12, y + r * 0.15, r, 0, Math.PI * 2);
      ctx.fillStyle = color === 1 ? 'rgba(0, 0, 0, 0.34)' : 'rgba(62, 42, 18, 0.26)';
      ctx.fill();

      // Main 3D radial body
      const grad = ctx.createRadialGradient(
        x - r * 0.32,
        y - r * 0.34,
        r * 0.08,
        x,
        y,
        r
      );

      if (color === 1) {
        grad.addColorStop(0, '#616570');
        grad.addColorStop(0.38, '#262930');
        grad.addColorStop(1, '#0b0c0f');
      } else {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.68, '#f3efe6');
        grad.addColorStop(1, '#cbc2b2');
      }

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      if (color === 2) {
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = 'rgba(130, 114, 92, 0.45)';
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  global.GomokuBoard = GomokuBoard;
  global.formatGomokuCoord = formatCoord;
})(window);
