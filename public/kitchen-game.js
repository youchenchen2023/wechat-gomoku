'use strict';

(function attachKitchenGame(global) {
  const KC = global.KitchenCore;
  const {
    WORLD_W,
    WORLD_H,
    HUD_TOP_H,
    GRID_COLS,
    GRID_ROWS,
    TILE,
    CHOP_TIME,
    WASH_TIME,
    POT_COOK_TIME,
    PAN_COOK_TIME,
    BURN_WARN_TIME,
    BURN_FAIL_TIME,
    INGREDIENTS,
    RECIPES,
    LEVELS,
  } = KC;

  const CHEF_SPEED = 270;
  const DASH_SPEED = 590;
  const DASH_DURATION = 0.16;
  const DASH_COOLDOWN = 0.85;
  const CHEF_RADIUS = 23;
  const SYNC_INTERVAL_MS = 45;

  function formatTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function fillRoundRect(ctx, x, y, w, h, r) {
    if (typeof ctx.roundRect === 'function') {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function createChefVisual(spawn, color) {
    return {
      color,
      x: spawn.x,
      y: spawn.y,
      facingX: 0,
      facingY: 1,
      moving: false,
      dashing: false,
      dashTime: 0,
      dashCd: 0,
      walkPhase: 0,
      targetX: spawn.x,
      targetY: spawn.y,
      hasRemote: false,
    };
  }

  class KitchenGame {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.sound = options.sound || null;
      this.onSyncPos = options.onSyncPos || (() => {});
      this.onInteract = options.onInteract || (() => {});
      this.onWork = options.onWork || (() => {});
      this.onThrow = options.onThrow || (() => {});
      this.onSoloFinished = options.onSoloFinished || (() => {});
      this.onNotice = options.onNotice || (() => {});

      this.width = 0;
      this.height = 0;
      this.dpr = Math.min(global.devicePixelRatio || 1, 2.5);

      this.active = false;
      this.soloMode = false;
      this.soloControlColor = 1;
      this.selfColor = 1;
      this.names = { 1: '红帽主厨', 2: '蓝帽副厨' };

      this.levelIndex = 0;
      this.parsed = KC.parseLevelGrid(0);
      this.state = KC.createInitialKitchenState(0);
      this.chefs = {
        1: createChefVisual(this.parsed.spawn1, 1),
        2: createChefVisual(this.parsed.spawn2, 2),
      };

      // Continuous directional vector (works with both keyboard & mobile virtual joystick!)
      this.keyInput = { up: false, down: false, left: false, right: false };
      this.joyVec = { x: 0, y: 0 };
      this.workHolding = false;
      this._workRepeatAt = 0;

      this.particles = [];
      this.popups = []; // { x, y, text, color, life, maxLife }
      this.flyingItems = []; // { item, fromX, fromY, toX, toY, elapsed, dur }
      this.chopAnim = {}; // key -> timestamp
      this._lastSyncAt = 0;
      this._lastFrameAt = 0;
      this._rafId = null;
      this._resizeRaf = null;
      this._bgCache = null;
      this._soloFinishedNotified = false;
      this._celebration = null;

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
    }

    resize() {
      if (this.canvas.classList.contains('hidden')) return;
      const parent = this.canvas.parentElement;
      if (!parent) return;

      const stage = parent.parentElement;
      if (stage) {
        const stageW = stage.clientWidth;
        const stageH = stage.clientHeight;
        if (stageW <= 0 || stageH <= 0) return;

        const roomView = stage.closest('.room-view');
        const isRotated = Boolean(roomView?.classList.contains('fw-landscape-rot'));
        const isMobileNativeLandscape =
          global.innerHeight <= 540 && global.innerWidth > global.innerHeight;
        const isImmersive = Boolean(
          roomView?.classList.contains('fw-immersive') ||
          isRotated ||
          isMobileNativeLandscape
        );

        let reservedHeight = 2;
        for (const child of stage.children) {
          if (child === parent || child.classList.contains('hidden')) continue;
          const pos = global.getComputedStyle ? global.getComputedStyle(child).position : 'static';
          if (pos === 'absolute' || pos === 'fixed') continue;
          reservedHeight += child.offsetHeight + (isImmersive ? 2 : 8);
        }

        const aspect = WORLD_W / WORLD_H; // 1.6
        const availW = isRotated ? stageW : Math.min(stageW, global.innerWidth);
        const availH = (isRotated ? stageH : Math.min(stageH, global.innerHeight)) - reservedHeight;
        const maxW = isImmersive ? availW : Math.min(stageW, 1480);
        const maxH = isImmersive
          ? Math.max(160, availH)
          : Math.max(180, Math.min(availH, 920));

        let boxW = maxW;
        let boxH = boxW / aspect;
        if (boxH > maxH) {
          boxH = maxH;
          boxW = boxH * aspect;
        }

        const wPx = `${Math.floor(boxW)}px`;
        const hPx = `${Math.floor(boxH)}px`;
        if (parent.style.width !== wPx || parent.style.height !== hPx) {
          parent.style.width = wPx;
          parent.style.height = hPx;
        }
      }

      const w = Math.floor(this.canvas.clientWidth);
      const h = Math.floor(this.canvas.clientHeight);
      if (w < 140 || h < 90) return;

      const dpr = Math.min(global.devicePixelRatio || 1, 2.5);
      if (w === this.width && h === this.height && dpr === this.dpr && this._bgCache) {
        return;
      }

      this.dpr = dpr;
      this.width = w;
      this.height = h;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);

      this._buildBackgroundCache();
      this.render(performance.now());
    }

    start() {
      if (this.active) return;
      this.active = true;
      this._lastFrameAt = performance.now();
      const loop = (now) => {
        if (!this.active) return;
        const dt = Math.min(0.04, Math.max(0.001, (now - this._lastFrameAt) / 1000));
        this._lastFrameAt = now;
        this._update(dt, now);
        this.render(now);
        this._rafId = requestAnimationFrame(loop);
      };
      this._rafId = requestAnimationFrame(loop);
    }

    stop() {
      this.active = false;
      if (this._rafId) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
      this.clearInputs();
    }

    clearInputs() {
      this.keyInput.up = false;
      this.keyInput.down = false;
      this.keyInput.left = false;
      this.keyInput.right = false;
      this.joyVec.x = 0;
      this.joyVec.y = 0;
      this.workHolding = false;
    }

    setKeyInput(dir, pressed) {
      if (dir in this.keyInput) {
        this.keyInput[dir] = Boolean(pressed);
      }
    }

    setJoystick(nx, ny) {
      this.joyVec.x = Math.max(-1, Math.min(1, Number(nx) || 0));
      this.joyVec.y = Math.max(-1, Math.min(1, Number(ny) || 0));
    }

    setSoloMode(enabled) {
      this.soloMode = Boolean(enabled);
      if (this.soloMode) {
        this.soloControlColor = 1;
      }
      this.clearInputs();
    }

    switchSoloRole() {
      if (!this.soloMode) return this.selfColor;
      this.soloControlColor = this.soloControlColor === 1 ? 2 : 1;
      this.clearInputs();
      return this.soloControlColor;
    }

    getControlledColor() {
      return this.soloMode ? this.soloControlColor : this.selfColor;
    }

    loadLevel(levelIndex, serverKitchenState = null, { resetChefs = true } = {}) {
      const idx = KC.clampLevelIndex(levelIndex);
      const changedLevel = idx !== this.levelIndex;
      const prevStatus = this.state ? this.state.roundStatus : 'playing';

      this.levelIndex = idx;
      this.parsed = KC.parseLevelGrid(idx);
      this._soloFinishedNotified = false;

      if (serverKitchenState) {
        this.state = {
          ...KC.createInitialKitchenState(idx),
          ...serverKitchenState,
          items: serverKitchenState.items || {},
          orders: serverKitchenState.orders || [],
          held: serverKitchenState.held || { 1: null, 2: null },
          sinkWash: serverKitchenState.sinkWash || {},
        };
      } else {
        const keepCompleted = this.state ? this.state.completedLevels : [];
        const keepStars = this.state ? this.state.bestStars : {};
        this.state = KC.createInitialKitchenState(idx, keepCompleted, keepStars);
      }

      if (this.state.roundStatus === 'finished' && prevStatus !== 'finished') {
        this._celebration = { start: performance.now(), burstsDone: 0 };
      } else if (this.state.roundStatus !== 'finished') {
        this._celebration = null;
      }

      if (resetChefs || changedLevel) {
        this.chefs = {
          1: createChefVisual(this.parsed.spawn1, 1),
          2: createChefVisual(this.parsed.spawn2, 2),
        };
        this.particles = [];
        this.popups = [];
        this.flyingItems = [];
        this.chopAnim = {};
        this._bgCache = null;
        if (this.width > 0) this._buildBackgroundCache();
      }
    }

    applyServerMeta({ selfColor, names, kitchenState, resetChefs = false }) {
      if (selfColor) this.selfColor = selfColor;
      if (names) this.names = { ...this.names, ...names };
      if (kitchenState) {
        const needReset = resetChefs || kitchenState.levelIndex !== this.levelIndex;
        this.loadLevel(kitchenState.levelIndex, kitchenState, { resetChefs: needReset });
      }
    }

    applyServerTick(msg) {
      if (!msg || !msg.kitchen || this.soloMode) return;
      this.state = {
        ...this.state,
        ...msg.kitchen,
      };
      if (Array.isArray(msg.events)) {
        for (const evt of msg.events) {
          this._handleSimEvent(evt);
        }
      }
    }

    applyServerEvent(msg) {
      if (!msg || !msg.kitchen || this.soloMode) return;
      this.state = {
        ...this.state,
        ...msg.kitchen,
      };
      this._handleActionFeedback(msg.kind, msg.col, msg.row, {
        earned: msg.earned,
        combo: msg.combo,
        recipeName: msg.recipeName,
        ingredient: msg.ingredient,
        item: msg.item,
        fromX: msg.fromX,
        fromY: msg.fromY,
        toX: msg.toX,
        toY: msg.toY,
      });
    }

    applyPeerUpdate(msg) {
      if (!msg || this.soloMode) return;
      const peerColor = msg.color === 1 ? 1 : 2;
      if (peerColor === this.selfColor) return;
      const chef = this.chefs[peerColor];
      if (!chef) return;

      chef.targetX = msg.x;
      chef.targetY = msg.y;
      chef.facingX = msg.facingX ?? chef.facingX;
      chef.facingY = msg.facingY ?? chef.facingY;
      chef.moving = Boolean(msg.moving);
      chef.dashing = Boolean(msg.dashing);
      if (!chef.hasRemote) {
        chef.x = msg.x;
        chef.y = msg.y;
        chef.hasRemote = true;
      }
    }

    // Trigger Smart Interact ("拿 / 放")
    triggerInteract() {
      if (this.state.roundStatus !== 'playing') return;
      const color = this.getControlledColor();
      const chef = this.chefs[color];
      const target = KC.getFacingTile(chef.x, chef.y, chef.facingX, chef.facingY);
      if (!target) return;

      if (this.soloMode) {
        const res = KC.performInteract(this.state, color, target.col, target.row);
        if (res.changed) {
          this._handleActionFeedback(res.effect, target.col, target.row, res);
        } else if (res.notice) {
          this.onNotice(res.notice);
          if (res.effect === 'wrong' && this.sound) this.sound.playBurnWarn();
        }
      } else {
        this.onInteract({
          col: target.col,
          row: target.row,
          x: chef.x,
          y: chef.y,
        });
      }
    }

    // Trigger Throw ("扔菜" if holding food), Work ("切菜/洗盘"), OR Dash ("冲刺")!
    triggerWorkOrDash(isInitialPress = true) {
      if (this.state.roundStatus !== 'playing') return;
      const color = this.getControlledColor();
      const chef = this.chefs[color];
      const held = this.state.held ? this.state.held[color] : null;

      // 1. Holding throwable food -> THROW in a parabolic arc!
      if (isInitialPress && held && held.kind === 'food') {
        if (this.soloMode) {
          this.state.chefs[1] = { x: this.chefs[1].x, y: this.chefs[1].y, facingX: this.chefs[1].facingX, facingY: this.chefs[1].facingY };
          this.state.chefs[2] = { x: this.chefs[2].x, y: this.chefs[2].y, facingX: this.chefs[2].facingX, facingY: this.chefs[2].facingY };
          const res = KC.performThrow(this.state, color, chef.x, chef.y, chef.facingX, chef.facingY);
          if (res.changed) {
            this._handleActionFeedback(res.effect, res.col, res.row, res);
          } else if (res.notice) {
            this.onNotice(res.notice);
          }
        } else {
          this.onThrow({
            x: chef.x,
            y: chef.y,
            facingX: chef.facingX,
            facingY: chef.facingY,
          });
        }
        return;
      }

      const target = KC.getFacingTile(chef.x, chef.y, chef.facingX, chef.facingY);

      if (target && this._canWorkOnTile(target.col, target.row)) {
        if (this.soloMode) {
          const res = KC.performWork(this.state, color, target.col, target.row, 0.42);
          if (res.changed) {
            this._handleActionFeedback(res.effect, target.col, target.row, res);
          }
        } else {
          this.onWork({
            col: target.col,
            row: target.row,
            x: chef.x,
            y: chef.y,
          });
        }
        return;
      }

      // Otherwise perform snappy dash boost on initial press!
      if (isInitialPress && chef.dashCd <= 0) {
        chef.dashTime = DASH_DURATION;
        chef.dashCd = DASH_COOLDOWN;
        chef.dashing = true;
        if (this.sound) this.sound.playDash();
        this._spawnParticles(chef.x, chef.y + 12, '#f5ecd9', 8, 95);
      }
    }

    _canWorkOnTile(col, row) {
      const cell = this.parsed.grid[row]?.[col];
      if (!cell) return false;
      const item = this.state.items[KC.tileKey(col, row)];
      if (!item) return false;
      if (cell.type === 'cutting' && item.kind === 'food' && item.state === 'raw') {
        return Boolean(INGREDIENTS[item.ingredient]?.choppable);
      }
      if (cell.type === 'sink' && item.kind === 'plate' && item.dirty) {
        return true;
      }
      return false;
    }

    getActionButtonHint() {
      const color = this.getControlledColor();
      const held = this.state.held ? this.state.held[color] : null;
      if (held && held.kind === 'food') {
        return { label: '扔 菜', isThrow: true };
      }
      const chef = this.chefs[color];
      const target = KC.getFacingTile(chef.x, chef.y, chef.facingX, chef.facingY);
      if (target && this._canWorkOnTile(target.col, target.row)) {
        const cell = this.parsed.grid[target.row]?.[target.col];
        return { label: cell?.type === 'sink' ? '洗 盘' : '切 菜', isThrow: false };
      }
      return { label: '切 / 冲', isThrow: false };
    }

    _tileCenter(col, row) {
      return {
        x: col * TILE + TILE / 2,
        y: HUD_TOP_H + row * TILE + TILE / 2,
      };
    }

    _handleSimEvent(evt) {
      if (!evt) return;
      if (evt.kind === 'cook_done') {
        if (this.sound) this.sound.playNotice();
        if (evt.key) {
          const [c, r] = evt.key.split(',').map(Number);
          const pos = this._tileCenter(c, r);
          this._spawnPopup(pos.x, pos.y - 18, '熟啦!', '#ffe066');
          this._spawnParticles(pos.x, pos.y, '#ffe066', 10, 90);
        }
      } else if (evt.kind === 'burn_warn') {
        if (this.sound) this.sound.playBurnWarn();
        if (evt.key) {
          const [c, r] = evt.key.split(',').map(Number);
          const pos = this._tileCenter(c, r);
          this._spawnPopup(pos.x, pos.y - 20, '快糊啦!', '#ff6b4a');
        }
      } else if (evt.kind === 'burnt') {
        if (this.sound) this.sound.playSplashDeath();
        if (evt.key) {
          const [c, r] = evt.key.split(',').map(Number);
          const pos = this._tileCenter(c, r);
          this._spawnPopup(pos.x, pos.y - 20, '烧糊了!', '#555555');
          this._spawnParticles(pos.x, pos.y, '#3b3b3b', 16, 120);
        }
      } else if (evt.kind === 'order_expired') {
        if (this.sound) this.sound.playBurnWarn();
        this._spawnPopup(WORLD_W / 2, HUD_TOP_H + 30, '超时 -10', '#ff6b4a');
      }
    }

    _handleActionFeedback(kind, col, row, info = {}) {
      const hasTile = Number.isInteger(col) && Number.isInteger(row);
      const pos = hasTile ? this._tileCenter(col, row) : { x: WORLD_W / 2, y: WORLD_H / 2 };

      if (kind === 'pickup') {
        if (this.sound) this.sound.playPickup();
      } else if (kind === 'drop') {
        if (this.sound) this.sound.playDrop();
      } else if (kind === 'sizzle') {
        if (this.sound) this.sound.playSizzle();
        this._spawnParticles(pos.x, pos.y - 6, '#fff4cc', 9, 85);
      } else if (kind === 'chop' || kind === 'chop_done') {
        if (this.sound) this.sound.playChop();
        if (hasTile) this.chopAnim[KC.tileKey(col, row)] = performance.now();
        const colMap = {
          tomato: '#e8483c',
          lettuce: '#5cc44b',
          onion: '#e8c47a',
          meat: '#c74b42',
          shrimp: '#ff8a6b',
        };
        this._spawnParticles(pos.x, pos.y - 4, colMap[info.ingredient] || '#ffe08a', kind === 'chop_done' ? 14 : 7, 110);
        if (kind === 'chop_done') {
          this._spawnPopup(pos.x, pos.y - 18, '切好!', '#7bf1a8');
        }
      } else if (kind === 'wash' || kind === 'wash_done') {
        if (this.sound) this.sound.playPickup();
        this._spawnParticles(pos.x, pos.y - 4, '#9ee8ff', kind === 'wash_done' ? 14 : 7, 100);
        if (kind === 'wash_done') {
          this._spawnPopup(pos.x, pos.y - 18, '洗净!', '#7fe3ff');
        }
      } else if (kind === 'trash') {
        if (this.sound) this.sound.playDrop();
        this._spawnParticles(pos.x, pos.y, '#888888', 8, 90);
      } else if (kind === 'serve_ok') {
        if (this.sound) this.sound.playServeBell();
        const label = info.combo >= 2
          ? `+${info.earned} 🔥${info.combo}连击!`
          : `+${info.earned}`;
        this._spawnPopup(pos.x - 36, pos.y - 16, label, '#ffe066');
        this._spawnParticles(pos.x - 12, pos.y, '#ffe066', 20, 175);
        this._spawnParticles(pos.x - 12, pos.y, '#7bf1a8', 10, 130);
      } else if (
        kind === 'throw_land' ||
        kind === 'throw_catch' ||
        kind === 'throw_dunk' ||
        kind === 'throw_plate' ||
        kind === 'throw_trash'
      ) {
        if (this.sound) {
          this.sound.playThrow();
          if (kind === 'throw_dunk') setTimeout(() => this.sound.playSizzle(), 220);
          else if (kind === 'throw_catch' || kind === 'throw_plate') setTimeout(() => this.sound.playPickup(), 220);
        }
        const fx = Number.isFinite(info.fromX) ? info.fromX : pos.x;
        const fy = Number.isFinite(info.fromY) ? info.fromY : pos.y;
        const tx = Number.isFinite(info.toX) ? info.toX : pos.x;
        const ty = Number.isFinite(info.toY) ? info.toY : pos.y;
        if (info.item) {
          this.flyingItems.push({
            item: info.item,
            fromX: fx,
            fromY: fy,
            toX: tx,
            toY: ty,
            elapsed: 0,
            dur: 0.27,
          });
        }
        this._spawnParticles(fx, fy, '#fff4d6', 7, 85);
        if (kind === 'throw_catch') {
          this._spawnPopup(tx, ty - 28, '接住啦!', '#7bf1a8');
          this._spawnParticles(tx, ty, '#7bf1a8', 12, 125);
        } else if (kind === 'throw_dunk') {
          this._spawnPopup(tx, ty - 24, '完美进锅!', '#ffe066');
          this._spawnParticles(tx, ty, '#ffe066', 14, 130);
        } else if (kind === 'throw_plate') {
          this._spawnPopup(tx, ty - 24, '精准装盘!', '#7fe3ff');
          this._spawnParticles(tx, ty, '#7fe3ff', 12, 115);
        }
      }
    }

    _spawnParticles(x, y, color, count = 10, speed = 110) {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const mag = speed * (0.35 + Math.random() * 0.75);
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * mag,
          vy: Math.sin(ang) * mag - 25,
          r: 2.5 + Math.random() * 3,
          color,
          life: 0.35 + Math.random() * 0.35,
          maxLife: 0.7,
        });
      }
    }

    _spawnPopup(x, y, text, color = '#ffe066') {
      this.popups.push({
        x,
        y,
        text,
        color,
        life: 1.05,
        maxLife: 1.05,
      });
    }

    _update(dt, now) {
      // Update particles & floating popups
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 220 * dt;
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.y -= 34 * dt;
        pop.life -= dt;
        if (pop.life <= 0) this.popups.splice(i, 1);
      }
      for (let i = this.flyingItems.length - 1; i >= 0; i--) {
        const fl = this.flyingItems[i];
        fl.elapsed += dt;
        if (fl.elapsed >= fl.dur) {
          this._spawnParticles(fl.toX, fl.toY, '#fff3d1', 7, 85);
          this.flyingItems.splice(i, 1);
        }
      }

      // Celebratory fireworks at end of round
      if (this._celebration) {
        const elapsed = Math.max(0, now - this._celebration.start);
        const schedule = [220, 560, 920, 1340];
        while (
          this._celebration.burstsDone < schedule.length &&
          elapsed >= schedule[this._celebration.burstsDone]
        ) {
          const i = this._celebration.burstsDone++;
          const colors = ['#ffe066', '#ff7b54', '#5cd4ff', '#7bf1a8'];
          this._spawnParticles(220 + ((i * 191) % 520), 170 + ((i * 73) % 180), colors[i % colors.length], 22, 195);
        }
      }

      if (this.state.roundStatus !== 'playing') return;

      // Ambient steam particles on active pots/pans sitting on stoves (soft cozy steam if hot off-stove)
      for (const [key, item] of Object.entries(this.state.items)) {
        if (!item) continue;
        if ((item.kind === 'pot' || item.kind === 'pan') && (item.state === 'cooking' || item.state === 'cooked' || item.state === 'burnt')) {
          const [c, r] = key.split(',').map(Number);
          const cell = this.parsed.grid[r]?.[c];
          const onStove = Boolean(cell && (cell.type === 'pot' || cell.type === 'pan'));
          if (Math.random() < dt * (item.state === 'burnt' ? 9 : onStove ? 5 : 2)) {
            const pos = this._tileCenter(c, r);
            this.particles.push({
              x: pos.x + (Math.random() - 0.5) * 18,
              y: pos.y - 10,
              vx: (Math.random() - 0.5) * 14,
              vy: -55 - Math.random() * 35,
              r: 3 + Math.random() * 3,
              color: item.state === 'burnt' ? '#3d3d3d' : (onStove && item.cookSec >= BURN_WARN_TIME ? '#ff8a5b' : 'rgba(255,255,255,0.75)'),
              life: 0.55,
              maxLife: 0.55,
            });
          }
        }
      }

      // 1. Move controlled chef & sync chef positions for solo interact/throw
      const controlled = this.getControlledColor();
      const chef = this.chefs[controlled];
      this._stepLocalChef(chef, dt);
      if (this.soloMode && this.state.chefs) {
        this.state.chefs[1] = { x: this.chefs[1].x, y: this.chefs[1].y, facingX: this.chefs[1].facingX, facingY: this.chefs[1].facingY };
        this.state.chefs[2] = { x: this.chefs[2].x, y: this.chefs[2].y, facingX: this.chefs[2].facingX, facingY: this.chefs[2].facingY };
      }

      // Hold-to-chop / hold-to-wash convenience!
      if (this.workHolding && now - this._workRepeatAt >= 260) {
        const target = KC.getFacingTile(chef.x, chef.y, chef.facingX, chef.facingY);
        if (target && this._canWorkOnTile(target.col, target.row)) {
          this._workRepeatAt = now;
          this.triggerWorkOrDash(false);
        }
      }

      // 2. Smoothly interpolate partner chef in 2P mode
      const otherColor = controlled === 1 ? 2 : 1;
      const other = this.chefs[otherColor];
      if (!this.soloMode && other.hasRemote) {
        const blend = Math.min(1, dt * 16);
        other.x += (other.targetX - other.x) * blend;
        other.y += (other.targetY - other.y) * blend;
        if (other.moving) other.walkPhase += dt * 12;
      }

      // 3. Advance simulation locally in Solo Try Mode
      if (this.soloMode) {
        const { events } = KC.stepKitchenSimulation(this.state, dt);
        for (const evt of events) {
          this._handleSimEvent(evt);
        }
        if (this.state.roundStatus === 'finished' && !this._soloFinishedNotified) {
          this._soloFinishedNotified = true;
          this._celebration = { start: now, burstsDone: 0 };
          if (this.sound) this.sound.playLevelClear();
          this.onSoloFinished(this.levelIndex, this.state.roundStats);
        }
      } else if (now - this._lastSyncAt >= SYNC_INTERVAL_MS) {
        // 4. Stream position to partner in live 2P mode
        this._lastSyncAt = now;
        this.onSyncPos({
          x: chef.x,
          y: chef.y,
          facingX: chef.facingX,
          facingY: chef.facingY,
          moving: chef.moving,
          dashing: chef.dashing,
        });
      }
    }

    _stepLocalChef(chef, dt) {
      if (chef.dashCd > 0) chef.dashCd = Math.max(0, chef.dashCd - dt);
      if (chef.dashTime > 0) {
        chef.dashTime = Math.max(0, chef.dashTime - dt);
        chef.dashing = chef.dashTime > 0;
      } else {
        chef.dashing = false;
      }

      let ix = this.joyVec.x;
      let iy = this.joyVec.y;
      if (this.keyInput.left) ix -= 1;
      if (this.keyInput.right) ix += 1;
      if (this.keyInput.up) iy -= 1;
      if (this.keyInput.down) iy += 1;

      const mag = Math.hypot(ix, iy);
      if (mag > 0.1) {
        const nx = ix / Math.max(1, mag);
        const ny = iy / Math.max(1, mag);
        chef.facingX = nx;
        chef.facingY = ny;
        chef.moving = true;
        chef.walkPhase += dt * (chef.dashing ? 20 : 12);

        const speed = chef.dashing ? DASH_SPEED : CHEF_SPEED;
        this._moveChefAxis(chef, nx * speed * dt, 0);
        this._moveChefAxis(chef, 0, ny * speed * dt);
      } else if (chef.dashing) {
        // Dash forward along facing direction even if movement released
        this._moveChefAxis(chef, chef.facingX * DASH_SPEED * dt, 0);
        this._moveChefAxis(chef, 0, chef.facingY * DASH_SPEED * dt);
      } else {
        chef.moving = false;
      }
    }

    _moveChefAxis(chef, dx, dy) {
      const nextX = chef.x + dx;
      const nextY = chef.y + dy;
      const r = CHEF_RADIUS;

      const minCol = Math.max(0, Math.floor((nextX - r) / TILE));
      const maxCol = Math.min(GRID_COLS - 1, Math.floor((nextX + r) / TILE));
      const minRow = Math.max(0, Math.floor((nextY - r - HUD_TOP_H) / TILE));
      const maxRow = Math.min(GRID_ROWS - 1, Math.floor((nextY + r - HUD_TOP_H) / TILE));

      let blocked = false;
      for (let row = minRow; row <= maxRow; row++) {
        for (let col = minCol; col <= maxCol; col++) {
          const cell = this.parsed.grid[row]?.[col];
          if (cell && cell.solid) {
            blocked = true;
            break;
          }
        }
        if (blocked) break;
      }

      if (!blocked) {
        chef.x = Math.max(r, Math.min(WORLD_W - r, nextX));
        chef.y = Math.max(HUD_TOP_H + r, Math.min(WORLD_H - r, nextY));
      }
    }

    // ==================== RENDERING ====================
    _buildBackgroundCache() {
      const off = document.createElement('canvas');
      off.width = this.canvas.width;
      off.height = this.canvas.height;
      const ctx = off.getContext('2d');
      ctx.scale(this.canvas.width / WORLD_W, this.canvas.height / WORLD_H);

      // Top dark mahogany wooden header for order rail
      const topGrad = ctx.createLinearGradient(0, 0, 0, HUD_TOP_H);
      topGrad.addColorStop(0, '#3a2618');
      topGrad.addColorStop(1, '#26180f');
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, WORLD_W, HUD_TOP_H);
      // Brass hanging bar across order rail
      ctx.fillStyle = '#c89b4b';
      ctx.fillRect(0, 12, WORLD_W, 4);
      ctx.fillStyle = '#1b1008';
      ctx.fillRect(0, HUD_TOP_H - 3, WORLD_W, 3);

      // Cozy honey-oak checkerboard kitchen floor & counters
      for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          const cell = this.parsed.grid[r][c];
          const x = c * TILE;
          const y = HUD_TOP_H + r * TILE;

          // Floor tile
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f1e3ca' : '#e6d3b3';
          ctx.fillRect(x, y, TILE, TILE);
          ctx.strokeStyle = 'rgba(138, 102, 66, 0.14)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);

          if (cell.solid) {
            this._drawStaticStation(ctx, cell, x, y);
          }
        }
      }

      this._bgCache = off;
    }

    _drawStaticStation(ctx, cell, x, y) {
      // Base wooden cabinet shadow & counter top
      ctx.fillStyle = '#7a5230';
      ctx.fillRect(x, y, TILE, TILE);
      ctx.fillStyle = '#b98552';
      ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 8);
      ctx.fillStyle = '#d4a36e';
      ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 14);
      ctx.strokeStyle = '#5c3b1e';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x + 0.8, y + 0.8, TILE - 1.6, TILE - 1.6);

      if (cell.type === 'cutting') {
        // Warm beech cutting board + little kitchen knife
        ctx.fillStyle = '#f3dcb4';
        ctx.fillRect(x + 9, y + 10, TILE - 18, TILE - 22);
        ctx.strokeStyle = '#9e703f';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(x + 9, y + 10, TILE - 18, TILE - 22);
        // Handle hole
        ctx.fillStyle = '#b98552';
        ctx.beginPath();
        ctx.arc(x + 15, y + 16, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (cell.type === 'pot' || cell.type === 'pan') {
        // Dark cast-iron stove top & burner rings
        ctx.fillStyle = '#3c3e42';
        ctx.fillRect(x + 5, y + 5, TILE - 10, TILE - 12);
        ctx.strokeStyle = '#1f2022';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 5, y + 5, TILE - 10, TILE - 12);
        ctx.strokeStyle = '#d9532f';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(x + TILE / 2, y + TILE / 2 - 2, 18, 0, Math.PI * 2);
        ctx.stroke();
      } else if (cell.type === 'crate') {
        // Wooden crate slats + clear ingredient emblem
        ctx.fillStyle = '#9c6838';
        ctx.fillRect(x + 5, y + 5, TILE - 10, TILE - 12);
        ctx.strokeStyle = '#5e3c1b';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(x + 5, y + 5, TILE - 10, TILE - 12);
        this._drawIngredientArt(ctx, cell.ingredient, 'raw', x + TILE / 2, y + TILE / 2 - 3, 1.08);
      } else if (cell.type === 'serve') {
        // Golden conveyor serving pass
        ctx.fillStyle = '#2f353b';
        ctx.fillRect(x + 4, y + 4, TILE - 8, TILE - 8);
        ctx.strokeStyle = '#f0b93c';
        ctx.lineWidth = 2.6;
        ctx.strokeRect(x + 4, y + 4, TILE - 8, TILE - 8);
        // "出餐" badge
        ctx.fillStyle = '#ffe082';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('出餐', x + TILE / 2, y + TILE / 2);
      } else if (cell.type === 'plate_rack') {
        ctx.fillStyle = '#c8d6dc';
        ctx.fillRect(x + 10, y + 10, TILE - 20, TILE - 22);
        ctx.strokeStyle = '#7b919c';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 10, y + 10, TILE - 20, TILE - 22);
      } else if (cell.type === 'sink') {
        // Porcelain wash basin with sparkling blue water & faucet
        ctx.fillStyle = '#eef5f7';
        ctx.fillRect(x + 6, y + 6, TILE - 12, TILE - 14);
        ctx.fillStyle = '#6ec8f5';
        ctx.fillRect(x + 11, y + 12, TILE - 22, TILE - 24);
        ctx.fillStyle = '#8d9ba3';
        ctx.fillRect(x + TILE / 2 - 3, y + 5, 6, 10);
      } else if (cell.type === 'trash') {
        ctx.fillStyle = '#474f54';
        ctx.fillRect(x + 9, y + 8, TILE - 18, TILE - 18);
        ctx.fillStyle = '#272c2f';
        ctx.fillRect(x + 14, y + 13, TILE - 28, TILE - 28);
        ctx.strokeStyle = '#9aa5ac';
        ctx.lineWidth = 1.8;
        ctx.strokeRect(x + 9, y + 8, TILE - 18, TILE - 18);
      }
    }

    render(now = performance.now()) {
      if (!this.width || !this._bgCache) return;
      const ctx = this.ctx;
      const t = now * 0.001;

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this._bgCache, 0, 0);
      ctx.scale(this.canvas.width / WORLD_W, this.canvas.height / WORLD_H);

      // 1. Top Order Rail (Tickets + Score + Combo + Clock)
      this._drawOrderRail(ctx, t);

      // 2. Highlight tile faced by controlled chef (solid station OR floor tile holding dropped food!)
      const controlled = this.getControlledColor();
      const myChef = this.chefs[controlled];
      const faced = KC.getFacingTile(myChef.x, myChef.y, myChef.facingX, myChef.facingY);
      const facedHasFloorItem = faced && this.state.items[KC.tileKey(faced.col, faced.row)];
      if (faced && (this.parsed.grid[faced.row]?.[faced.col]?.solid || facedHasFloorItem)) {
        const hx = faced.col * TILE;
        const hy = HUD_TOP_H + faced.row * TILE;
        ctx.save();
        ctx.strokeStyle = controlled === 1 ? '#ff7b54' : '#4ec3ff';
        ctx.lineWidth = 3.5;
        ctx.fillStyle = controlled === 1 ? 'rgba(255, 140, 80, 0.22)' : 'rgba(78, 195, 255, 0.22)';
        ctx.fillRect(hx + 2, hy + 2, TILE - 4, TILE - 4);
        ctx.strokeRect(hx + 2, hy + 2, TILE - 4, TILE - 4);
        ctx.restore();
      }

      // 2.5 Subtle dotted throw aim trajectory when chef is holding throwable food!
      const myHeld = this.state.held ? this.state.held[controlled] : null;
      if (myHeld && myHeld.kind === 'food' && this.state.roundStatus === 'playing') {
        const rawFx = Number.isFinite(myChef.facingX) ? myChef.facingX : 0;
        const rawFy = Number.isFinite(myChef.facingY) ? myChef.facingY : 0;
        const fLen = Math.hypot(rawFx, rawFy);
        const nx = fLen > 0.001 ? rawFx / fLen : 0;
        const ny = fLen > 0.001 ? rawFy / fLen : 1;
        ctx.save();
        ctx.fillStyle = 'rgba(186, 104, 255, 0.65)';
        for (let step = 1; step <= 4; step++) {
          const d = step * 44;
          const ax = myChef.x + nx * d;
          const ay = myChef.y + ny * d - Math.sin((step / 4.5) * Math.PI) * 16;
          if (ax < 12 || ax > WORLD_W - 12 || ay < HUD_TOP_H + 8 || ay > WORLD_H - 8) break;
          ctx.beginPath();
          ctx.arc(ax, ay, 4.2 - step * 0.45, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 3. Animated Serving Pass chevrons
      for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          if (this.parsed.grid[r][c].type === 'serve') {
            const sx = c * TILE;
            const sy = HUD_TOP_H + r * TILE;
            const off = (t * 28) % 14;
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 224, 130, 0.55)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(sx + 8 + off * 0.5, sy + 12);
            ctx.lineTo(sx + 13 + off * 0.5, sy + 17);
            ctx.lineTo(sx + 8 + off * 0.5, sy + 22);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      // 4. Items sitting on stations (pots, pans, plates, food, progress bars!)
      for (const [key, item] of Object.entries(this.state.items)) {
        if (!item) continue;
        const [col, row] = key.split(',').map(Number);
        const pos = this._tileCenter(col, row);
        this._drawStationItem(ctx, item, key, pos.x, pos.y, t, now);
      }

      // 5. Chefs (sorted by Y for cute natural depth overlap!)
      const chefList = [this.chefs[1], this.chefs[2]].sort((a, b) => a.y - b.y);
      for (const ch of chefList) {
        this._drawChef(ctx, ch, this.state.held[ch.color], ch.color === controlled, t);
      }

      // 5.5 Parabolic Flying Thrown Ingredients!
      for (const fl of this.flyingItems) {
        const u = Math.max(0, Math.min(1, fl.elapsed / fl.dur));
        const gx = fl.fromX + (fl.toX - fl.fromX) * u;
        const gy = fl.fromY + (fl.toY - fl.fromY) * u;
        const arcH = Math.sin(u * Math.PI) * 58;

        ctx.save();
        // Ground shadow shrinking at arc peak
        ctx.fillStyle = 'rgba(30, 18, 10, 0.28)';
        ctx.beginPath();
        ctx.ellipse(gx, gy + 8, 12 * (1 - Math.sin(u * Math.PI) * 0.35), 6 * (1 - Math.sin(u * Math.PI) * 0.35), 0, 0, Math.PI * 2);
        ctx.fill();

        // Spinning thrown ingredient flying high over counters!
        ctx.translate(gx, gy - arcH);
        ctx.rotate(u * Math.PI * 2.2);
        if (fl.item && fl.item.kind === 'food') {
          this._drawIngredientArt(ctx, fl.item.ingredient, fl.item.state, 0, 0, 1.05);
        }
        ctx.restore();
      }

      // 6. Particles
      for (const p of this.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 7. Floating Score / Status Popups
      for (const pop of this.popups) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, pop.life / (pop.maxLife * 0.5));
        ctx.font = 'bold 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(28, 18, 10, 0.85)';
        ctx.strokeText(pop.text, pop.x, pop.y);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
        ctx.restore();
      }

      ctx.restore();
    }

    _drawOrderRail(ctx, t) {
      const orders = this.state.orders || [];
      const cardW = 144;
      const cardH = 72;
      const gap = 8;
      const startX = 12;

      orders.slice(0, 4).forEach((ord, idx) => {
        const rec = RECIPES[ord.recipeId];
        if (!rec) return;
        const x = startX + idx * (cardW + gap);
        const y = 8;
        const ratio = Math.max(0, Math.min(1, ord.remaining / (ord.maxTime || 50)));
        const urgent = ratio < 0.25;
        const shake = urgent ? Math.sin(t * 24) * 1.5 : 0;

        ctx.save();
        ctx.translate(shake, 0);

        // Cream paper ticket card
        ctx.fillStyle = '#fff9ee';
        fillRoundRect(ctx, x, y, cardW, cardH, 8);
        ctx.fill();
        ctx.strokeStyle = urgent ? '#e64935' : '#cfa875';
        ctx.lineWidth = urgent ? 2.4 : 1.6;
        ctx.stroke();

        // Top patience progress bar
        ctx.fillStyle = '#e7dcc8';
        ctx.fillRect(x + 6, y + 5, cardW - 12, 7);
        ctx.fillStyle = ratio > 0.5 ? '#42b874' : ratio > 0.25 ? '#f0a629' : '#e64935';
        ctx.fillRect(x + 6, y + 5, (cardW - 12) * ratio, 7);

        // Dish Name & Points
        ctx.fillStyle = '#2f2014';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(rec.name, x + 8, y + 17);

        ctx.fillStyle = '#b9781c';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`+${rec.points}`, x + cardW - 8, y + 17);

        // Cook method tag + ingredient mini icons row
        const iconCount = rec.icons.length;
        const iconStep = Math.min(28, (cardW - 44) / Math.max(1, iconCount));
        rec.icons.forEach((ing, iIdx) => {
          this._drawIngredientArt(ctx, ing, 'raw', x + 22 + iIdx * iconStep, y + 51, 0.62);
        });

        // Method badge on right (切 / 锅 / 煎)
        const mLabel = rec.cookMethod === 'pot' ? '煮' : rec.cookMethod === 'pan' ? '煎' : '切';
        const mColor = rec.cookMethod === 'pot' ? '#d96b38' : rec.cookMethod === 'pan' ? '#c94a38' : '#3aa374';
        ctx.fillStyle = mColor;
        fillRoundRect(ctx, x + cardW - 30, y + 40, 22, 22, 5);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(mLabel, x + cardW - 19, y + 51);

        ctx.restore();
      });

      // Right Side: Score + Star Progress + Countdown Clock
      const rightBoxX = WORLD_W - 252;
      ctx.save();
      ctx.fillStyle = 'rgba(20, 12, 7, 0.55)';
      fillRoundRect(ctx, rightBoxX, 10, 240, 68, 10);
      ctx.fill();
      ctx.strokeStyle = 'rgba(235, 195, 118, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Score & Stars
      const lvl = LEVELS[this.levelIndex] || LEVELS[0];
      const stars = KC.computeStars(this.state.score, this.levelIndex);
      ctx.fillStyle = '#ffe082';
      ctx.font = 'bold 21px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${this.state.score} 分`, rightBoxX + 12, 16);

      // 3 little live stars
      for (let s = 0; s < 3; s++) {
        ctx.fillStyle = s < stars ? '#ffd43b' : 'rgba(255,255,255,0.22)';
        ctx.font = 'bold 15px sans-serif';
        ctx.fillText('★', rightBoxX + 12 + s * 18, 47);
      }
      ctx.fillStyle = '#d4c3a3';
      ctx.font = '11px sans-serif';
      ctx.fillText(`三星:${lvl.starTargets[2]}`, rightBoxX + 70, 50);

      // Combo badge if >= 2
      if (this.state.combo >= 2) {
        ctx.fillStyle = '#ff7b54';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(`🔥${this.state.combo}连击`, rightBoxX + 90, 21);
      }

      // Big Countdown Clock
      const lowTime = this.state.timeLeft <= 20;
      ctx.fillStyle = lowTime ? (Math.sin(t * 10) > 0 ? '#ff6b57' : '#ffd166') : '#fff6e5';
      ctx.font = 'bold 25px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatTime(this.state.timeLeft), rightBoxX + 228, 44);
      ctx.restore();
    }

    _drawStationItem(ctx, item, key, x, y, t, now) {
      if (item.kind === 'pot') {
        this._drawPot(ctx, item, x, y, t);
      } else if (item.kind === 'pan') {
        this._drawPan(ctx, item, x, y, t);
      } else if (item.kind === 'plate') {
        this._drawPlate(ctx, item, x, y - 2, 1.0);
        // Wash progress bar if washing in sink
        const washSec = this.state.sinkWash[key];
        if (item.dirty && washSec > 0) {
          this._drawProgressBar(ctx, x, y + 22, washSec / WASH_TIME, '#4dc4ff');
        }
      } else if (item.kind === 'food') {
        const chopStamp = this.chopAnim[key] || 0;
        const bounce = now - chopStamp < 140 ? Math.sin(((now - chopStamp) / 140) * Math.PI) * 5 : 0;
        this._drawIngredientArt(ctx, item.ingredient, item.state, x, y - 3 - bounce, 1.0);
        if (item.state === 'raw' && item.chopSec > 0) {
          this._drawProgressBar(ctx, x, y + 22, item.chopSec / CHOP_TIME, '#58cc74');
        }
      }
    }

    _drawPot(ctx, pot, x, y, t) {
      ctx.save();
      // Copper pot handles
      ctx.fillStyle = '#8b4e24';
      ctx.fillRect(x - 24, y - 6, 48, 8);
      // Outer copper body
      ctx.fillStyle = '#c97136';
      ctx.beginPath();
      ctx.arc(x, y - 2, 20, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6e3514';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Inner broth color
      let broth = '#2b2420';
      if (pot.state === 'burnt') {
        broth = '#22201e';
      } else if (pot.ingredients.length > 0) {
        const hasTomato = pot.ingredients.includes('tomato');
        const hasShrimp = pot.ingredients.includes('shrimp');
        broth = hasShrimp ? '#f2784b' : hasTomato ? '#d94832' : '#d6a456';
      }
      ctx.fillStyle = broth;
      ctx.beginPath();
      ctx.arc(x, y - 2, 15, 0, Math.PI * 2);
      ctx.fill();

      // Bubbling animation when cooking/cooked
      if (pot.state === 'cooking' || pot.state === 'cooked') {
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        const b1 = 2 + Math.abs(Math.sin(t * 7 + x)) * 2.5;
        ctx.beginPath();
        ctx.arc(x - 5, y - 4, b1, 0, Math.PI * 2);
        ctx.arc(x + 6, y + 2, 4.5 - b1 * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Ingredient count dots (1/2) while filling
      if (pot.ingredients.length > 0 && pot.state !== 'burnt') {
        for (let i = 0; i < 2; i++) {
          ctx.fillStyle = i < pot.ingredients.length ? '#ffe066' : 'rgba(255,255,255,0.28)';
          ctx.beginPath();
          ctx.arc(x - 6 + i * 12, y - 24, 3.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Progress bar or ready/warn badge
      if (pot.state === 'cooking') {
        this._drawProgressBar(ctx, x, y + 22, pot.cookSec / POT_COOK_TIME, '#58cc74');
      } else if (pot.state === 'cooked') {
        const warn = pot.cookSec >= BURN_WARN_TIME;
        if (warn) {
          const burnRatio = (pot.cookSec - BURN_WARN_TIME) / (BURN_FAIL_TIME - BURN_WARN_TIME);
          this._drawProgressBar(ctx, x, y + 22, burnRatio, Math.sin(t * 16) > 0 ? '#ff4d3b' : '#ffaa3b');
          this._drawTinyBadge(ctx, x, y - 24, '!', '#e64935');
        } else {
          this._drawTinyBadge(ctx, x, y - 24, '✓', '#2ea864');
        }
      } else if (pot.state === 'burnt') {
        this._drawTinyBadge(ctx, x, y - 24, '×', '#383838');
      }
      ctx.restore();
    }

    _drawPan(ctx, pan, x, y, t) {
      ctx.save();
      // Frying pan handle
      ctx.strokeStyle = '#2a2c30';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 14, y + 10);
      ctx.lineTo(x + 25, y + 20);
      ctx.stroke();

      // Cast-iron pan circle
      ctx.fillStyle = '#33363b';
      ctx.beginPath();
      ctx.arc(x, y - 2, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1b1d20';
      ctx.lineWidth = 2;
      ctx.stroke();

      if (pan.ingredient) {
        const drawState = pan.state === 'burnt' ? 'burnt' : (pan.state === 'cooked' ? 'cooked' : 'chopped');
        this._drawIngredientArt(ctx, pan.ingredient, drawState, x, y - 2, 0.88);
      }

      if (pan.state === 'cooking') {
        this._drawProgressBar(ctx, x, y + 22, pan.cookSec / PAN_COOK_TIME, '#58cc74');
      } else if (pan.state === 'cooked') {
        const warn = pan.cookSec >= BURN_WARN_TIME;
        if (warn) {
          const burnRatio = (pan.cookSec - BURN_WARN_TIME) / (BURN_FAIL_TIME - BURN_WARN_TIME);
          this._drawProgressBar(ctx, x, y + 22, burnRatio, Math.sin(t * 16) > 0 ? '#ff4d3b' : '#ffaa3b');
          this._drawTinyBadge(ctx, x, y - 24, '!', '#e64935');
        } else {
          this._drawTinyBadge(ctx, x, y - 24, '✓', '#2ea864');
        }
      } else if (pan.state === 'burnt') {
        this._drawTinyBadge(ctx, x, y - 24, '×', '#383838');
      }
      ctx.restore();
    }

    _drawPlate(ctx, plate, x, y, scale = 1.0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      // Porcelain plate
      ctx.fillStyle = plate.dirty ? '#b8b09c' : '#fcfaf4';
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = plate.dirty ? '#7d7259' : '#c9c2b2';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.strokeStyle = plate.dirty ? '#94896f' : '#e6e0d2';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.stroke();

      if (plate.dirty) {
        // Smudge spots indicating dirty dish
        ctx.fillStyle = '#807052';
        ctx.beginPath();
        ctx.arc(-5, -3, 4, 0, Math.PI * 2);
        ctx.arc(5, 4, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      const items = plate.contents || [];
      const soupKey = items.find((k) => k.startsWith('soup:'));
      if (soupKey) {
        const isShrimp = soupKey.includes('shrimp');
        const isTomato = soupKey.includes('tomato');
        ctx.fillStyle = isShrimp ? '#f2784b' : isTomato ? '#df4a34' : '#dba752';
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.fill();
        // Little garnish leaf
        ctx.fillStyle = '#6ad158';
        ctx.beginPath();
        ctx.ellipse(0, -1, 4.5, 2.5, -0.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (items.includes('raw:bun')) {
        // Stacked adorable burger rendering!
        let layerY = 5;
        // Bottom bun
        ctx.fillStyle = '#d9984a';
        ctx.beginPath();
        ctx.ellipse(0, layerY, 13, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        layerY -= 4;
        if (items.includes('chopped:lettuce')) {
          ctx.fillStyle = '#5ac94c';
          ctx.beginPath();
          ctx.ellipse(0, layerY, 14, 5, 0, 0, Math.PI * 2);
          ctx.fill();
          layerY -= 4;
        }
        if (items.includes('cooked:meat')) {
          ctx.fillStyle = '#6e341c';
          ctx.beginPath();
          ctx.ellipse(0, layerY, 13, 5.5, 0, 0, Math.PI * 2);
          ctx.fill();
          layerY -= 4;
        }
        if (items.includes('chopped:tomato')) {
          ctx.fillStyle = '#e64233';
          ctx.beginPath();
          ctx.ellipse(0, layerY, 11.5, 4.5, 0, 0, Math.PI * 2);
          ctx.fill();
          layerY -= 4;
        }
        // Top sesame bun dome
        ctx.fillStyle = '#e6a553';
        ctx.beginPath();
        ctx.arc(0, layerY + 2, 12.5, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff3cf';
        ctx.fillRect(-5, layerY - 5, 2, 2);
        ctx.fillRect(1, layerY - 7, 2, 2);
        ctx.fillRect(5, layerY - 4, 2, 2);
      } else {
        // Draw each plated ingredient cleanly fanned on the plate
        items.forEach((keyStr, idx) => {
          const [st, ing] = keyStr.split(':');
          const ox = items.length === 1 ? 0 : (idx === 0 ? -5 : 5);
          const oy = items.length === 1 ? 0 : (idx % 2 === 0 ? -2 : 3);
          this._drawIngredientArt(ctx, ing, st, ox, oy, 0.72);
        });
      }

      // Golden sparkle checkmark if matches a complete valid recipe!
      if (KC.matchRecipe(items)) {
        this._drawTinyBadge(ctx, 14, -14, '★', '#f0a824');
      }

      ctx.restore();
    }

    _drawIngredientArt(ctx, ing, state, x, y, scale = 1.0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      if (state === 'burnt') {
        ctx.fillStyle = '#242220';
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (ing === 'tomato') {
        if (state === 'chopped') {
          for (const [ox, oy] of [[-5, -2], [5, 3], [0, -5]]) {
            ctx.fillStyle = '#e84132';
            ctx.beginPath();
            ctx.arc(ox, oy, 6.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ff9c8a';
            ctx.beginPath();
            ctx.arc(ox, oy, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          ctx.fillStyle = '#e83e2e';
          ctx.beginPath();
          ctx.arc(0, 1, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#3da842';
          ctx.beginPath();
          ctx.ellipse(0, -10, 6, 3, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (ing === 'lettuce') {
        if (state === 'chopped') {
          ctx.fillStyle = '#48b846';
          for (const [ox, oy, ang] of [[-5, 2, -0.4], [5, -1, 0.5], [0, -4, 0.1]]) {
            ctx.save();
            ctx.translate(ox, oy);
            ctx.rotate(ang);
            ctx.fillRect(-6, -2.5, 12, 5);
            ctx.restore();
          }
        } else {
          ctx.fillStyle = '#49b547';
          ctx.beginPath();
          ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#92e37d';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(-2, -1, 7, 0.3, Math.PI * 1.4);
          ctx.stroke();
        }
      } else if (ing === 'onion') {
        if (state === 'chopped') {
          for (const [ox, oy] of [[-4, -2], [5, 3]]) {
            ctx.strokeStyle = '#e6bd6c';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(ox, oy, 6, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else {
          ctx.fillStyle = '#d9a452';
          ctx.beginPath();
          ctx.arc(0, 2, 11.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(-4, -8);
          ctx.lineTo(0, -14);
          ctx.lineTo(4, -8);
          ctx.fill();
        }
      } else if (ing === 'meat') {
        if (state === 'cooked') {
          ctx.fillStyle = '#6b3219';
          ctx.beginPath();
          ctx.ellipse(0, 1, 13, 9, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#3d190b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-7, -3);
          ctx.lineTo(-3, 5);
          ctx.moveTo(2, -4);
          ctx.lineTo(6, 4);
          ctx.stroke();
        } else if (state === 'chopped') {
          ctx.fillStyle = '#d45a50';
          ctx.beginPath();
          ctx.ellipse(0, 1, 12.5, 8.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f7c5be';
          ctx.fillRect(-5, -2, 3, 2);
          ctx.fillRect(3, 2, 3, 2);
        } else {
          ctx.fillStyle = '#c43d35';
          ctx.beginPath();
          ctx.ellipse(0, 0, 13, 9.5, -0.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#f7ebe6';
          ctx.beginPath();
          ctx.arc(-4, -1, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (ing === 'bun') {
        ctx.fillStyle = '#e6a553';
        ctx.beginPath();
        ctx.ellipse(0, 1, 13, 10, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff3cf';
        ctx.fillRect(-5, -4, 2.5, 2);
        ctx.fillRect(1, -5, 2.5, 2);
        ctx.fillRect(5, 0, 2.5, 2);
      } else if (ing === 'shrimp') {
        ctx.strokeStyle = state === 'cooked' ? '#ff5f36' : '#ffa185';
        ctx.lineWidth = state === 'chopped' ? 5 : 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, 8, -0.5, Math.PI * 1.15);
        ctx.stroke();
        ctx.fillStyle = '#ff6d45';
        ctx.beginPath();
        ctx.arc(-7, -3, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    _drawProgressBar(ctx, cx, cy, ratio, color) {
      const r = Math.max(0, Math.min(1, ratio));
      const w = 44;
      const h = 7;
      ctx.save();
      ctx.fillStyle = 'rgba(20, 16, 12, 0.78)';
      ctx.fillRect(cx - w / 2 - 1, cy - h / 2 - 1, w + 2, h + 2);
      ctx.fillStyle = color;
      ctx.fillRect(cx - w / 2, cy - h / 2, w * r, h);
      ctx.restore();
    }

    _drawTinyBadge(ctx, x, y, text, bg) {
      ctx.save();
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, x, y + 0.5);
      ctx.restore();
    }

    _drawChef(ctx, chef, heldItem, isControlled, t) {
      const isRed = chef.color === 1;
      const accent = isRed ? '#e8523c' : '#2d93e0';
      const bob = chef.moving ? Math.abs(Math.sin(chef.walkPhase)) * 3.5 : Math.sin(t * 3 + chef.color) * 0.8;

      ctx.save();
      ctx.translate(chef.x, chef.y);

      // Soft ground shadow
      ctx.fillStyle = 'rgba(35, 22, 10, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 15, 18, 9, 0, 0, Math.PI * 2);
      ctx.fill();

      // Active controlled selection ring
      if (isControlled) {
        ctx.strokeStyle = isRed ? 'rgba(232, 82, 60, 0.75)' : 'rgba(45, 147, 224, 0.75)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(0, 14, 22, 11, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Chibi body (apron + scarf)
      ctx.translate(0, -bob);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(0, 2, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-10, 3, 20, 10);

      // Cute head
      ctx.fillStyle = '#ffdfc4';
      ctx.beginPath();
      ctx.arc(0, -8, 14, 0, Math.PI * 2);
      ctx.fill();

      // Eyes oriented subtly toward facing vector
      const ex = (chef.facingX || 0) * 3.5;
      const ey = (chef.facingY || 0) * 2;
      ctx.fillStyle = '#2c1e16';
      ctx.beginPath();
      ctx.arc(-4.5 + ex, -8 + ey, 2.2, 0, Math.PI * 2);
      ctx.arc(4.5 + ex, -8 + ey, 2.2, 0, Math.PI * 2);
      ctx.fill();
      // Rosy cheeks
      ctx.fillStyle = 'rgba(255, 120, 120, 0.45)';
      ctx.beginPath();
      ctx.arc(-8.5 + ex * 0.6, -5 + ey, 2.6, 0, Math.PI * 2);
      ctx.arc(8.5 + ex * 0.6, -5 + ey, 2.6, 0, Math.PI * 2);
      ctx.fill();

      // Puffy white Chef Toque Hat with colored ribbon!
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-6, -23, 7, 0, Math.PI * 2);
      ctx.arc(6, -23, 7, 0, Math.PI * 2);
      ctx.arc(0, -26, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-11, -22, 22, 6);
      ctx.fillStyle = accent;
      ctx.fillRect(-11, -18, 22, 3.5);

      // Held item carried out in front of chef!
      if (heldItem) {
        const hx = (chef.facingX || 0) * 24;
        const hy = (chef.facingY || 0) * 20 + 2;
        if (heldItem.kind === 'plate') {
          this._drawPlate(ctx, heldItem, hx, hy, 0.9);
        } else if (heldItem.kind === 'food') {
          this._drawIngredientArt(ctx, heldItem.ingredient, heldItem.state, hx, hy, 0.92);
        } else if (heldItem.kind === 'pot') {
          ctx.save();
          ctx.translate(hx, hy);
          ctx.scale(0.84, 0.84);
          this._drawPot(ctx, heldItem, 0, 0, t);
          ctx.restore();
        } else if (heldItem.kind === 'pan') {
          ctx.save();
          ctx.translate(hx, hy);
          ctx.scale(0.84, 0.84);
          this._drawPan(ctx, heldItem, 0, 0, t);
          ctx.restore();
        }
      }

      // Floating mini name badge above chef hat
      const label = (isControlled ? '▼ ' : '') + (this.names[chef.color] || (isRed ? '红帽' : '蓝帽'));
      ctx.font = 'bold 10.5px sans-serif';
      const tw = ctx.measureText(label).width + 10;
      ctx.fillStyle = isControlled ? accent : 'rgba(26, 20, 16, 0.78)';
      fillRoundRect(ctx, -tw / 2, -46, tw, 15, 7);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, -38.5);

      ctx.restore();
    }
  }

  global.KitchenGame = KitchenGame;
})(window);
