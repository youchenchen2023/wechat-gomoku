'use strict';

(function attachCheckersBoard(global) {
  const SQRT3_HALF = Math.sqrt(3) / 2;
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

  function isInStar(q, r) {
    const s = -q - r;
    return (q >= -4 && r >= -4 && s >= -4) || (q <= 4 && r <= 4 && s <= 4);
  }

  // Build static 121-cell geometry once
  const CELLS = [];
  const CELL_SET = new Set();
  for (let r = -8; r <= 8; r++) {
    for (let q = -8; q <= 8; q++) {
      if (!isInStar(q, r)) continue;
      const k = keyOf(q, r);
      CELLS.push({ q, r, key: k });
      CELL_SET.add(k);
    }
  }

  function getZone(q, r) {
    const s = -q - r;
    if (r >= 5) return 'red';     // Bottom tip (unflipped)
    if (r <= -5) return 'blue';   // Top tip (unflipped)
    if (q >= 5) return 'side1';
    if (q <= -5) return 'side2';
    if (s >= 5) return 'side3';
    if (s <= -5) return 'side4';
    return 'center';
  }

  class CheckersBoard {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onMove = options.onMove || (() => {});
      this.onInvalidTap = options.onInvalidTap || (() => {});

      this.size = 0;
      this.dpr = Math.min(global.devicePixelRatio || 1, 3);
      this.cx = 0;
      this.cy = 0;
      this.unit = 20;

      this.board = {};
      this.lastMove = null;
      this.legalMoves = {};
      this.selfColor = 1;
      this.flipped = false;
      this.interactive = false;
      this.showHints = true;
      this.selected = null; // { q, r, key }
      this.hoverMove = null;

      this._woodCanvas = null;
      this._cachedFlipped = null;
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

      this.canvas.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || !this.interactive || !this.selected) {
          if (this.hoverMove) {
            this.hoverMove = null;
            this.render();
          }
          return;
        }
        const cell = this._clientToCell(e.clientX, e.clientY);
        const list = this.legalMoves[this.selected.key] || [];
        const match = cell ? list.find((m) => m.q === cell.q && m.r === cell.r) : null;
        if (match !== this.hoverMove) {
          this.hoverMove = match || null;
          this.render();
        }
      });

      this.canvas.addEventListener('pointerleave', () => {
        if (this.hoverMove) {
          this.hoverMove = null;
          this.render();
        }
      });

      this.canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') {
          return;
        }
        const cell = this._clientToCell(e.clientX, e.clientY);
        if (!cell) return;
        this._handleTap(cell);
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
        const maxSide = Math.max(
          220,
          Math.floor(Math.min(stageRect.width, stageRect.height - reservedHeight, 780))
        );
        const px = `${maxSide}px`;
        if (parent.style.width !== px || parent.style.height !== px) {
          parent.style.width = px;
          parent.style.height = px;
        }
      }

      const rect = this.canvas.getBoundingClientRect();
      const side = Math.floor(Math.min(rect.width, rect.height));
      if (side < 120) return;

      const dpr = Math.min(global.devicePixelRatio || 1, 3);
      if (
        side === this.size &&
        dpr === this.dpr &&
        this._woodCanvas &&
        this._cachedFlipped === this.flipped
      ) {
        return;
      }

      this.dpr = dpr;
      this.size = side;
      this.canvas.width = Math.round(side * dpr);
      this.canvas.height = Math.round(side * dpr);

      this.cx = side / 2;
      this.cy = side / 2;
      // Vertical span of 121-hole star is 16 * SQRT3_HALF (~13.856 units)
      this.unit = (side * 0.875) / (16 * SQRT3_HALF);

      this._cachedFlipped = this.flipped;
      this._buildWoodCache();
      this.render();
    }

    _axialToPoint(q, r) {
      const vq = this.flipped ? -q : q;
      const vr = this.flipped ? -r : r;
      return {
        x: this.cx + (vq + vr * 0.5) * this.unit,
        y: this.cy + vr * SQRT3_HALF * this.unit,
      };
    }

    _clientToCell(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;

      let best = null;
      let bestDist = this.unit * 0.58;
      for (const cell of CELLS) {
        const pt = this._axialToPoint(cell.q, cell.r);
        const d = Math.hypot(x - pt.x, y - pt.y);
        if (d < bestDist) {
          bestDist = d;
          best = cell;
        }
      }
      return best;
    }

    setState({ board, lastMove, legalMoves, selfColor, interactive }) {
      const prevMoveNum = this._lastMoveNum;
      const prevFlipped = this.flipped;

      this.board = board || {};
      this.lastMove = lastMove || null;
      this.legalMoves = legalMoves || {};
      this.selfColor = selfColor || 1;
      this.flipped = this.selfColor === 2;
      this.interactive = Boolean(interactive);

      if (prevFlipped !== this.flipped && this.size > 0) {
        this._cachedFlipped = this.flipped;
        this._buildWoodCache();
      }

      const nextMoveNum = lastMove ? lastMove.moveNumber || 0 : 0;
      this._lastMoveNum = nextMoveNum;

      if (lastMove && nextMoveNum > prevMoveNum && Array.isArray(lastMove.path) && lastMove.path.length >= 2) {
        const segCount = lastMove.path.length - 1;
        this._anim = {
          path: lastMove.path,
          color: lastMove.color,
          toKey: keyOf(lastMove.toQ, lastMove.toR),
          start: performance.now(),
          segMs: Math.max(115, Math.min(185, 520 / Math.max(segCount, 1))),
        };
        this._kickAnimation();
      }

      if (!this.interactive) {
        this.selected = null;
        this.hoverMove = null;
      } else if (this.selected && this.board[this.selected.key] !== this.selfColor) {
        this.selected = null;
        this.hoverMove = null;
      }

      this.render();
    }

    setShowHints(enabled) {
      this.showHints = Boolean(enabled);
      this.render();
    }

    clearSelection() {
      this.selected = null;
      this.hoverMove = null;
      this.render();
    }

    _handleTap(cell) {
      if (!this.interactive) {
        this.onInvalidTap('NOT_YOUR_TURN');
        return;
      }

      const occupant = this.board[cell.key];

      if (this.selected) {
        if (this.selected.key === cell.key) {
          this.selected = null;
          this.hoverMove = null;
          this.render();
          return;
        }

        if (occupant === this.selfColor) {
          this.selected = cell;
          this.hoverMove = null;
          this.render();
          return;
        }

        const list = this.legalMoves[this.selected.key] || [];
        const match = list.find((m) => m.q === cell.q && m.r === cell.r);
        if (match) {
          const from = this.selected;
          this.selected = null;
          this.hoverMove = null;
          this.render();
          this.onMove({
            fromQ: from.q,
            fromR: from.r,
            toQ: cell.q,
            toR: cell.r,
          });
          return;
        }

        this.onInvalidTap('ILLEGAL_TARGET');
        return;
      }

      if (occupant === this.selfColor) {
        this.selected = cell;
        this.hoverMove = null;
        this.render();
      }
    }

    _buildWoodCache() {
      const off = document.createElement('canvas');
      off.width = this.canvas.width;
      off.height = this.canvas.height;
      const ctx = off.getContext('2d');
      ctx.scale(this.dpr, this.dpr);

      const s = this.size;
      const u = this.unit;

      // Warm honey-walnut wood background
      const bg = ctx.createRadialGradient(this.cx, this.cy, s * 0.08, this.cx, this.cy, s * 0.72);
      bg.addColorStop(0, '#ecd29e');
      bg.addColorStop(0.6, '#deb875');
      bg.addColorStop(1, '#c9974c');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, s, s);

      // Subtle wood grain
      ctx.save();
      for (let i = 0; i < 36; i++) {
        const y = (i / 36) * s;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= s; x += 28) {
          ctx.lineTo(x, y + Math.sin(x * 0.014 + i * 0.8) * 1.6);
        }
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(128, 82, 24, 0.045)' : 'rgba(255, 244, 214, 0.05)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      ctx.restore();

      // Decorative outer wooden circle inlay
      ctx.save();
      ctx.beginPath();
      ctx.arc(this.cx, this.cy, s * 0.482, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(116, 76, 30, 0.34)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // 6-pointed star wooden board contour (12 vertices around center)
      const tipCoords = [
        [4, -8],   // Top (Blue home)
        [4, -4],
        [8, -4],   // Top-Right
        [4, 0],
        [4, 4],    // Bottom-Right
        [0, 4],
        [-4, 8],   // Bottom (Red home)
        [-4, 4],
        [-8, 4],   // Bottom-Left
        [-4, 0],
        [-4, -4],  // Top-Left
        [0, -4],
      ];

      ctx.save();
      ctx.beginPath();
      tipCoords.forEach(([q, r], idx) => {
        const pt = this._axialToPoint(q, r);
        const dx = pt.x - this.cx;
        const dy = pt.y - this.cy;
        const dist = Math.hypot(dx, dy) || 1;
        const expand = idx % 2 === 0 ? u * 0.72 : u * 0.56;
        const px = pt.x + (dx / dist) * expand;
        const py = pt.y + (dy / dist) * expand;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 247, 230, 0.35)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(108, 70, 26, 0.52)';
      ctx.stroke();
      ctx.restore();

      // Softly tinted 6 camp triangles
      const campTriangles = [
        { pts: [[-4, 8], [-4, 5], [-1, 5]], fill: 'rgba(209, 54, 42, 0.17)', stroke: 'rgba(190, 42, 32, 0.36)' }, // Red home
        { pts: [[4, -8], [4, -5], [1, -5]], fill: 'rgba(32, 124, 212, 0.17)', stroke: 'rgba(26, 108, 190, 0.36)' }, // Blue home
        { pts: [[8, -4], [5, -4], [5, -1]], fill: 'rgba(210, 152, 38, 0.11)', stroke: 'rgba(166, 118, 28, 0.2)' },
        { pts: [[-8, 4], [-5, 4], [-5, 1]], fill: 'rgba(42, 148, 102, 0.11)', stroke: 'rgba(36, 122, 84, 0.2)' },
        { pts: [[4, 4], [1, 4], [4, 1]], fill: 'rgba(148, 86, 168, 0.09)', stroke: 'rgba(122, 72, 140, 0.18)' },
        { pts: [[-4, -4], [-1, -4], [-4, -1]], fill: 'rgba(54, 156, 168, 0.09)', stroke: 'rgba(44, 126, 138, 0.18)' },
      ];

      for (const tri of campTriangles) {
        const pts = tri.pts.map(([q, r]) => this._axialToPoint(q, r));
        const tcx = (pts[0].x + pts[1].x + pts[2].x) / 3;
        const tcy = (pts[0].y + pts[1].y + pts[2].y) / 3;
        ctx.save();
        ctx.beginPath();
        pts.forEach((pt, idx) => {
          const dx = pt.x - tcx;
          const dy = pt.y - tcy;
          const d = Math.hypot(dx, dy) || 1;
          const px = pt.x + (dx / d) * u * 0.44;
          const py = pt.y + (dy / d) * u * 0.44;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = tri.fill;
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = tri.stroke;
        ctx.stroke();
        ctx.restore();
      }

      // Triangular lattice lines connecting adjacent holes
      ctx.save();
      ctx.strokeStyle = 'rgba(92, 60, 24, 0.28)';
      ctx.lineWidth = Math.max(0.8, u * 0.04);
      const halfDirs = [[1, 0], [0, 1], [1, -1]];
      ctx.beginPath();
      for (const cell of CELLS) {
        const p1 = this._axialToPoint(cell.q, cell.r);
        for (const [dq, dr] of halfDirs) {
          const nk = keyOf(cell.q + dq, cell.r + dr);
          if (!CELL_SET.has(nk)) continue;
          const p2 = this._axialToPoint(cell.q + dq, cell.r + dr);
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
        }
      }
      ctx.stroke();
      ctx.restore();

      // 121 recessed carved dimple holes
      const holeR = u * 0.28;
      for (const cell of CELLS) {
        const pt = this._axialToPoint(cell.q, cell.r);
        const zone = getZone(cell.q, cell.r);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, holeR, 0, Math.PI * 2);
        const holeGrad = ctx.createRadialGradient(
          pt.x - holeR * 0.3,
          pt.y - holeR * 0.3,
          holeR * 0.1,
          pt.x,
          pt.y,
          holeR
        );
        if (zone === 'red') {
          holeGrad.addColorStop(0, '#c28c68');
          holeGrad.addColorStop(1, '#9d6245');
        } else if (zone === 'blue') {
          holeGrad.addColorStop(0, '#8ca8b8');
          holeGrad.addColorStop(1, '#617e94');
        } else {
          holeGrad.addColorStop(0, '#bd935a');
          holeGrad.addColorStop(1, '#926a36');
        }
        ctx.fillStyle = holeGrad;
        ctx.fill();
        ctx.lineWidth = 0.8;
        ctx.strokeStyle = 'rgba(255, 245, 224, 0.45)';
        ctx.stroke();
        ctx.restore();
      }

      // Subtle top/bottom goal camp label
      const labelFont = Math.max(10, Math.min(13, u * 0.44));
      ctx.save();
      ctx.font = `700 ${labelFont}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(104, 68, 28, 0.64)';
      ctx.fillText('目标营地 ↑', this.cx, this.size * 0.042);
      ctx.fillText('我方起点', this.cx, this.size * 0.958);
      ctx.restore();

      this._woodCanvas = off;
    }

    _kickAnimation() {
      if (this._rafId) cancelAnimationFrame(this._rafId);
      const tick = (now) => {
        this.render(now);
        if (this._anim) {
          const totalDuration = (this._anim.path.length - 1) * this._anim.segMs;
          if (now - this._anim.start < totalDuration) {
            this._rafId = requestAnimationFrame(tick);
            return;
          }
        }
        this._anim = null;
        this._rafId = null;
        this.render();
      };
      this._rafId = requestAnimationFrame(tick);
    }

    _drawPath(ctx, path, strokeStyle, lineWidth, dashed = true) {
      if (!Array.isArray(path) || path.length < 2) return;
      ctx.save();
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (dashed) ctx.setLineDash([5, 4]);
      ctx.beginPath();
      path.forEach((step, idx) => {
        const pt = this._axialToPoint(step.q, step.r);
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();

      // Intermediate hop markers
      ctx.setLineDash([]);
      for (let i = 1; i < path.length - 1; i++) {
        const pt = this._axialToPoint(path[i].q, path[i].r);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(3, this.unit * 0.14), 0, Math.PI * 2);
        ctx.fillStyle = strokeStyle;
        ctx.fill();
      }
      ctx.restore();
    }

    render(now = performance.now()) {
      if (!this.size || !this._woodCanvas) return;

      const ctx = this.ctx;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this._woodCanvas, 0, 0);
      ctx.scale(this.dpr, this.dpr);

      const marbleR = this.unit * 0.39;

      // 1. Last move jump trajectory trail
      if (this.lastMove && Array.isArray(this.lastMove.path) && this.lastMove.path.length >= 2) {
        this._drawPath(
          ctx,
          this.lastMove.path,
          'rgba(218, 152, 28, 0.72)',
          Math.max(2, this.unit * 0.09),
          true
        );
      }

      // 2. Hover multi-hop trajectory preview (desktop)
      if (this.hoverMove && Array.isArray(this.hoverMove.path)) {
        this._drawPath(
          ctx,
          this.hoverMove.path,
          'rgba(36, 120, 88, 0.88)',
          Math.max(2.6, this.unit * 0.11),
          true
        );
      }

      // 3. Legal move hints for selected marble
      if (this.selected && this.interactive && this.showHints) {
        const moves = this.legalMoves[this.selected.key] || [];
        for (const m of moves) {
          const pt = this._axialToPoint(m.q, m.r);
          ctx.save();
          if (m.isJump) {
            // Chain-jump destination: glowing gold-jade target ring
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, marbleR * 0.92, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(36, 120, 88, 0.24)';
            ctx.fill();
            ctx.strokeStyle = m.path.length >= 3 ? '#d88c1a' : '#247858';
            ctx.lineWidth = 2.4;
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(pt.x, pt.y, marbleR * 0.34, 0, Math.PI * 2);
            ctx.fillStyle = m.path.length >= 3 ? '#d88c1a' : '#247858';
            ctx.fill();
          } else {
            // 1-step adjacent move: crisp green dot
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, marbleR * 0.44, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(36, 120, 88, 0.78)';
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 4. Draw all marbles on board
      for (const [k, color] of Object.entries(this.board)) {
        if (!color) continue;
        if (this._anim && this._anim.toKey === k) continue;

        const [qStr, rStr] = k.split(',');
        const pt = this._axialToPoint(Number(qStr), Number(rStr));
        const isSelected = Boolean(this.selected && this.selected.key === k);
        const isLast = Boolean(
          this.lastMove && keyOf(this.lastMove.toQ, this.lastMove.toR) === k
        );
        this._drawMarble(ctx, pt.x, pt.y, marbleR, color, isSelected, isLast);
      }

      // 5. Animated arcing multi-hop marble
      if (this._anim) {
        const elapsed = Math.max(0, now - this._anim.start);
        const segCount = this._anim.path.length - 1;
        const segIdx = Math.max(0, Math.min(segCount - 1, Math.floor(elapsed / this._anim.segMs)));
        const segT = Math.max(0, Math.min(1, (elapsed - segIdx * this._anim.segMs) / this._anim.segMs));
        const eased = segT < 0.5 ? 2 * segT * segT : 1 - Math.pow(-2 * segT + 2, 2) / 2;

        const p1 = this._axialToPoint(this._anim.path[segIdx].q, this._anim.path[segIdx].r);
        const p2 = this._axialToPoint(this._anim.path[segIdx + 1].q, this._anim.path[segIdx + 1].r);
        const x = p1.x + (p2.x - p1.x) * eased;
        const lift = Math.sin(Math.PI * segT) * this.unit * 0.48;
        const y = p1.y + (p2.y - p1.y) * eased - lift;
        const scale = 1 + Math.sin(Math.PI * segT) * 0.14;

        this._drawMarble(ctx, x, y, marbleR * scale, this._anim.color, false, false);
      }

      ctx.restore();
    }

    _drawMarble(ctx, x, y, baseR, color, isSelected, isLast) {
      const r = isSelected ? baseR * 1.12 : baseR;
      const drawY = isSelected ? y - 2 : y;

      ctx.save();

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(x, drawY, r * 1.24, 0, Math.PI * 2);
        ctx.strokeStyle = '#247858';
        ctx.lineWidth = 2.6;
        ctx.stroke();
      } else if (isLast) {
        ctx.beginPath();
        ctx.arc(x, drawY, r * 1.18, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(226, 156, 26, 0.9)';
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // Drop shadow
      ctx.beginPath();
      ctx.arc(x + r * 0.12, drawY + r * 0.18, r, 0, Math.PI * 2);
      ctx.fillStyle = isSelected ? 'rgba(40, 22, 8, 0.36)' : 'rgba(52, 30, 12, 0.28)';
      ctx.fill();

      // Glossy 3D glass marble body
      const grad = ctx.createRadialGradient(
        x - r * 0.32,
        drawY - r * 0.34,
        r * 0.08,
        x,
        drawY,
        r
      );

      if (color === 1) {
        // Ruby Red glass marble
        grad.addColorStop(0, '#ffb5a7');
        grad.addColorStop(0.28, '#e33b2e');
        grad.addColorStop(0.75, '#ad1a14');
        grad.addColorStop(1, '#680d09');
      } else {
        // Sapphire Blue glass marble
        grad.addColorStop(0, '#bfe8ff');
        grad.addColorStop(0.28, '#288ae3');
        grad.addColorStop(0.75, '#1357a3');
        grad.addColorStop(1, '#092e5c');
      }

      ctx.beginPath();
      ctx.arc(x, drawY, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Crisp top-left glass specular dot
      ctx.beginPath();
      ctx.ellipse(x - r * 0.32, drawY - r * 0.34, r * 0.24, r * 0.15, -Math.PI / 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fill();

      ctx.restore();
    }
  }

  global.CheckersBoard = CheckersBoard;
})(window);
