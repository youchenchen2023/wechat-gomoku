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
  const COUNTER_LIFT = 20;
  const ORDER_RAIL_H = 68;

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
      this.avatars = KC.sanitizeAvatars(null);
      this.names = { 1: '乖巧茄子', 2: '高地小牛' };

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
        if (serverKitchenState.avatars) {
          this.avatars = KC.sanitizeAvatars(serverKitchenState.avatars);
        }
        this.state = {
          ...KC.createInitialKitchenState(idx, [], {}, this.avatars),
          ...serverKitchenState,
          items: serverKitchenState.items || {},
          orders: serverKitchenState.orders || [],
          held: serverKitchenState.held || { 1: null, 2: null },
          sinkWash: serverKitchenState.sinkWash || {},
          avatars: { ...this.avatars },
        };
      } else {
        const keepCompleted = this.state ? this.state.completedLevels : [];
        const keepStars = this.state ? this.state.bestStars : {};
        this.state = KC.createInitialKitchenState(idx, keepCompleted, keepStars, this.avatars);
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

    setAvatars(avatars) {
      this.avatars = KC.sanitizeAvatars(avatars);
      if (this.state) {
        this.state.avatars = { ...this.avatars };
      }
    }

    setAvatar(color, avatarId) {
      const c = color === 2 ? 2 : 1;
      this.avatars[c] = KC.sanitizeAvatarId(avatarId, KC.DEFAULT_AVATARS[c]);
      if (this.state) {
        this.state.avatars = { ...this.avatars };
      }
    }

    applyServerMeta({ selfColor, names, avatars, kitchenState, resetChefs = false }) {
      if (selfColor) this.selfColor = selfColor;
      if (avatars) this.setAvatars(avatars);
      if (names) this.names = { ...this.names, ...names };
      if (kitchenState) {
        if (kitchenState.avatars) this.setAvatars(kitchenState.avatars);
        const needReset = resetChefs || kitchenState.levelIndex !== this.levelIndex;
        this.loadLevel(kitchenState.levelIndex, kitchenState, { resetChefs: needReset });
      }
    }

    applyServerTick(msg) {
      if (!msg || !msg.kitchen || this.soloMode) return;
      if (msg.kitchen.avatars) this.setAvatars(msg.kitchen.avatars);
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
      if (msg.kitchen.avatars) this.setAvatars(msg.kitchen.avatars);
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

    _predictControlledThrow(color) {
      if (!this.state || this.state.roundStatus !== 'playing') return null;
      const held = this.state.held ? this.state.held[color] : null;
      if (!held || held.kind !== 'food') return null;
      const chef = this.chefs[color];
      if (!chef || typeof KC.predictThrowTarget !== 'function') return null;
      // Keep chef positions fresh for accurate partner catch / partner held pot/plate prediction
      const stateProxy = {
        ...this.state,
        chefs: {
          1: { x: this.chefs[1].x, y: this.chefs[1].y, facingX: this.chefs[1].facingX, facingY: this.chefs[1].facingY },
          2: { x: this.chefs[2].x, y: this.chefs[2].y, facingX: this.chefs[2].facingX, facingY: this.chefs[2].facingY },
        },
      };
      return KC.predictThrowTarget(stateProxy, color, chef.x, chef.y, chef.facingX, chef.facingY);
    }

    getActionButtonHint() {
      const color = this.getControlledColor();
      const held = this.state.held ? this.state.held[color] : null;
      if (held && held.kind === 'food') {
        const pred = this._predictControlledThrow(color);
        if (pred && pred.effect === 'throw_dunk') return { label: '扔进锅', isThrow: true };
        if (pred && pred.effect === 'throw_plate') return { label: '扔进盘', isThrow: true };
        if (pred && pred.effect === 'throw_catch') return { label: '传搭档', isThrow: true };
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
      const cell = this.parsed.grid[row]?.[col];
      const lift = cell && cell.solid ? COUNTER_LIFT : 0;
      return {
        x: col * TILE + TILE / 2,
        y: HUD_TOP_H + row * TILE + TILE / 2 - lift,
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
          mushroom: '#e8d6b8',
          cheese: '#ffd43b',
          salmon: '#ff8a61',
          rice: '#fffaf0',
          egg: '#ffe052',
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
        const rawTy = Number.isFinite(info.toY) ? info.toY : pos.y;
        const endCol = Math.floor(tx / TILE);
        const endRow = Math.floor((rawTy - HUD_TOP_H) / TILE);
        const endSolid = !info.catcherColor && Boolean(this.parsed.grid[endRow]?.[endCol]?.solid);
        const ty = info.catcherColor ? rawTy - 10 : (endSolid ? rawTy - COUNTER_LIFT : rawTy);
        if (info.item) {
          this.flyingItems.push({
            item: info.item,
            fromX: fx,
            fromY: fy - 12,
            toX: tx,
            toY: ty,
            groundFromY: fy + 10,
            groundToY: rawTy,
            elapsed: 0,
            dur: 0.28,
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
        } else if (kind === 'throw_land' && info.lockedKind === 'cutting') {
          this._spawnPopup(tx, ty - 22, '上砧板!', '#a8f078');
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

    // ==================== 2.5D RENDERING ENGINE ====================
    _buildBackgroundCache() {
      const off = document.createElement('canvas');
      off.width = this.canvas.width;
      off.height = this.canvas.height;
      const ctx = off.getContext('2d');
      ctx.scale(this.canvas.width / WORLD_W, this.canvas.height / WORLD_H);

      const grid = this.parsed.grid;

      // 1. Warm Honey-Oak & Travertine Bistro Checkered Floor (covers 0..WORLD_H beneath raised counters)
      ctx.fillStyle = '#2d1c10';
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);

      for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          const x = c * TILE;
          const y = HUD_TOP_H + r * TILE;
          const light = (r + c) % 2 === 0;

          const tileGrad = ctx.createLinearGradient(x, y, x + TILE, y + TILE);
          if (light) {
            tileGrad.addColorStop(0, '#f8edd8');
            tileGrad.addColorStop(1, '#ecdab9');
          } else {
            tileGrad.addColorStop(0, '#ebd7b5');
            tileGrad.addColorStop(1, '#dec399');
          }
          ctx.fillStyle = tileGrad;
          ctx.fillRect(x, y, TILE, TILE);

          // Subtle top-left bevel sheen & warm terracotta grout line
          ctx.fillStyle = 'rgba(255, 252, 242, 0.34)';
          ctx.fillRect(x + 1, y + 1, TILE - 2, 2);
          ctx.fillRect(x + 1, y + 1, 2, TILE - 2);
          ctx.strokeStyle = 'rgba(138, 96, 56, 0.20)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
        }
      }

      // 2. Baked 2.5D Architectural Drop Shadows cast onto walkable floor tiles (top-left warm sunlight)
      for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          if (grid[r][c].solid) continue;
          const x = c * TILE;
          const y = HUD_TOP_H + r * TILE;
          const northSolid = r > 0 && grid[r - 1][c].solid;
          const westSolid = c > 0 && grid[r][c - 1].solid;
          const nwSolid = r > 0 && c > 0 && grid[r - 1][c - 1].solid;
          const eastSolid = c < GRID_COLS - 1 && grid[r][c + 1].solid;
          const southSolid = r < GRID_ROWS - 1 && grid[r + 1][c].solid;

          if (northSolid) {
            const gN = ctx.createLinearGradient(0, y, 0, y + 22);
            gN.addColorStop(0, 'rgba(42, 22, 10, 0.34)');
            gN.addColorStop(0.55, 'rgba(42, 22, 10, 0.13)');
            gN.addColorStop(1, 'rgba(42, 22, 10, 0)');
            ctx.fillStyle = gN;
            ctx.fillRect(x, y, TILE, 22);
          }

          if (westSolid) {
            const gW = ctx.createLinearGradient(x, 0, x + 20, 0);
            gW.addColorStop(0, 'rgba(42, 22, 10, 0.26)');
            gW.addColorStop(0.55, 'rgba(42, 22, 10, 0.10)');
            gW.addColorStop(1, 'rgba(42, 22, 10, 0)');
            ctx.fillStyle = gW;
            ctx.fillRect(x, y, 20, TILE);
          }

          if (nwSolid && !northSolid && !westSolid) {
            const gNW = ctx.createRadialGradient(x, y, 1, x, y, 22);
            gNW.addColorStop(0, 'rgba(42, 22, 10, 0.24)');
            gNW.addColorStop(1, 'rgba(42, 22, 10, 0)');
            ctx.fillStyle = gNW;
            ctx.fillRect(x, y, 22, 22);
          }

          if (eastSolid) {
            const gE = ctx.createLinearGradient(x + TILE, 0, x + TILE - 7, 0);
            gE.addColorStop(0, 'rgba(48, 26, 12, 0.15)');
            gE.addColorStop(1, 'rgba(48, 26, 12, 0)');
            ctx.fillStyle = gE;
            ctx.fillRect(x + TILE - 7, y, 7, TILE);
          }

          if (southSolid) {
            const gS = ctx.createLinearGradient(0, y + TILE, 0, y + TILE - 8);
            gS.addColorStop(0, 'rgba(48, 26, 12, 0.16)');
            gS.addColorStop(1, 'rgba(48, 26, 12, 0)');
            ctx.fillStyle = gS;
            ctx.fillRect(x, y + TILE - 8, TILE, 8);
          }
        }
      }

      // 3. Delicate warm sunlit diagonal bistro rays across the floor
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const sx = 120 + i * 260;
        const beam = ctx.createLinearGradient(sx, HUD_TOP_H, sx + 150, WORLD_H);
        beam.addColorStop(0, 'rgba(255, 244, 212, 0.08)');
        beam.addColorStop(0.5, 'rgba(255, 244, 212, 0.035)');
        beam.addColorStop(1, 'rgba(255, 244, 212, 0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(sx, HUD_TOP_H);
        ctx.lineTo(sx + 95, HUD_TOP_H);
        ctx.lineTo(sx + 250, WORLD_H);
        ctx.lineTo(sx + 135, WORLD_H);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 4. Top carved dark mahogany header cornice for Order Rail (0 .. ORDER_RAIL_H)
      const topGrad = ctx.createLinearGradient(0, 0, 0, ORDER_RAIL_H);
      topGrad.addColorStop(0, '#462c1a');
      topGrad.addColorStop(0.65, '#301d11');
      topGrad.addColorStop(1, '#1f120a');
      ctx.fillStyle = topGrad;
      ctx.fillRect(0, 0, WORLD_W, ORDER_RAIL_H);

      // Subtle wood trim highlight & brushed brass hanging rail with rivets
      ctx.fillStyle = 'rgba(255, 214, 158, 0.14)';
      ctx.fillRect(0, 1, WORLD_W, 2);
      const brassGrad = ctx.createLinearGradient(0, 8, 0, 13);
      brassGrad.addColorStop(0, '#f0cc78');
      brassGrad.addColorStop(0.5, '#c6933c');
      brassGrad.addColorStop(1, '#8c611e');
      ctx.fillStyle = brassGrad;
      ctx.fillRect(0, 8, WORLD_W, 4);
      for (let bx = 64; bx < WORLD_W; bx += 148) {
        ctx.fillStyle = '#6b4714';
        ctx.fillRect(bx - 3, 6, 6, 8);
        ctx.fillStyle = '#f6dc93';
        ctx.beginPath();
        ctx.arc(bx, 10, 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // Carved bottom cornice molding
      ctx.fillStyle = '#633f24';
      ctx.fillRect(0, ORDER_RAIL_H - 3, WORLD_W, 1.5);
      ctx.fillStyle = '#150c06';
      ctx.fillRect(0, ORDER_RAIL_H - 1.5, WORLD_W, 1.5);

      this._bgCache = off;
    }

    _drawCounter3D(ctx, cell, c, r, t, now, isFaced, facingColor, sittingItem) {
      const grid = this.parsed.grid;
      const x = c * TILE;
      const yBase = HUD_TOP_H + r * TILE;
      const topY = yBase - COUNTER_LIFT;
      const faceY = topY + TILE; // = yBase + TILE - COUNTER_LIFT

      const northSolid = r > 0 && grid[r - 1][c].solid;
      const southSolid = r < GRID_ROWS - 1 && grid[r + 1][c].solid;
      const westSolid = c > 0 && grid[r][c - 1].solid;
      const eastSolid = c < GRID_COLS - 1 && grid[r][c + 1].solid;

      // ===== A. 3D EXTRUDED FRONT CABINET WALL (when exposed south face) =====
      if (!southSolid) {
        const fh = COUNTER_LIFT;
        if (cell.type === 'pot' || cell.type === 'pan') {
          // Cast-iron Chef's Range Oven Front!
          const ovenGrad = ctx.createLinearGradient(0, faceY, 0, faceY + fh);
          ovenGrad.addColorStop(0, '#464a52');
          ovenGrad.addColorStop(0.25, '#303339');
          ovenGrad.addColorStop(1, '#1d1f23');
          ctx.fillStyle = ovenGrad;
          ctx.fillRect(x, faceY, TILE, fh);

          // Metallic control strip + 3 little stove dials
          ctx.fillStyle = '#5c616b';
          ctx.fillRect(x + 4, faceY + 1, TILE - 8, 4);
          for (const kx of [x + 16, x + 40, x + 64]) {
            ctx.fillStyle = '#d4dce6';
            ctx.beginPath();
            ctx.arc(kx, faceY + 3, 2, 0, Math.PI * 2);
            ctx.fill();
          }

          // Oven glass door window (warmer ember glow when actively cooking!)
          const isHot = sittingItem && (sittingItem.state === 'cooking' || sittingItem.state === 'cooked');
          ctx.fillStyle = isHot ? '#5e2914' : '#181a1e';
          fillRoundRect(ctx, x + 13, faceY + 7, TILE - 26, 9, 2);
          ctx.fill();
          if (isHot) {
            const pulse = 0.45 + 0.25 * Math.sin(t * 9 + c);
            ctx.fillStyle = `rgba(255, 126, 48, ${pulse.toFixed(2)})`;
            ctx.fillRect(x + 15, faceY + 8, TILE - 30, 7);
          }
          ctx.strokeStyle = '#757c87';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 13.5, faceY + 7.5, TILE - 27, 8);
          // Oven bar handle
          ctx.fillStyle = '#c8d0da';
          ctx.fillRect(x + 22, faceY + 6, TILE - 44, 1.8);
        } else if (cell.type === 'crate') {
          // Slatted Cedar Wood Crate Front
          const crateGrad = ctx.createLinearGradient(0, faceY, 0, faceY + fh);
          crateGrad.addColorStop(0, '#966232');
          crateGrad.addColorStop(1, '#613c1a');
          ctx.fillStyle = crateGrad;
          ctx.fillRect(x, faceY, TILE, fh);
          // Horizontal wood plank seam & corner posts
          ctx.fillStyle = '#472a10';
          ctx.fillRect(x + 6, faceY + 9, TILE - 12, 1.5);
          ctx.fillStyle = '#754922';
          ctx.fillRect(x + 1, faceY, 7, fh);
          ctx.fillRect(x + TILE - 8, faceY, 7, fh);
          // Tiny brass nail heads
          ctx.fillStyle = '#d4aa6a';
          for (const nx of [x + 4.5, x + TILE - 4.5]) {
            ctx.fillRect(nx - 1, faceY + 4, 2, 2);
            ctx.fillRect(nx - 1, faceY + 13, 2, 2);
          }
        } else if (cell.type === 'sink') {
          // Farmhouse Glazed Ceramic Apron Front
          const sinkGrad = ctx.createLinearGradient(0, faceY, 0, faceY + fh);
          sinkGrad.addColorStop(0, '#edf5f7');
          sinkGrad.addColorStop(0.7, '#d3e1e6');
          sinkGrad.addColorStop(1, '#a9bcc4');
          ctx.fillStyle = sinkGrad;
          ctx.fillRect(x, faceY, TILE, fh);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x + 4, faceY + 2, TILE - 8, 2);
          ctx.strokeStyle = '#8fa4ad';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, faceY + 0.5, TILE - 1, fh - 1);
        } else if (cell.type === 'serve') {
          // Industrial Steel Serving Pass Base with amber stripe
          const passGrad = ctx.createLinearGradient(0, faceY, 0, faceY + fh);
          passGrad.addColorStop(0, '#454e57');
          passGrad.addColorStop(1, '#242a30');
          ctx.fillStyle = passGrad;
          ctx.fillRect(x, faceY, TILE, fh);
          ctx.fillStyle = '#f0b93c';
          ctx.fillRect(x + 4, faceY + 11, TILE - 8, 4);
        } else if (cell.type === 'trash') {
          // Brushed Slate Trash Cabinet with steel foot pedal
          const trGrad = ctx.createLinearGradient(0, faceY, 0, faceY + fh);
          trGrad.addColorStop(0, '#505860');
          trGrad.addColorStop(1, '#2c3136');
          ctx.fillStyle = trGrad;
          ctx.fillRect(x, faceY, TILE, fh);
          ctx.fillStyle = '#9aa5ae';
          fillRoundRect(ctx, x + 28, faceY + 13, 24, 4, 2);
          ctx.fill();
        } else {
          // Warm Walnut Bistro Wood Cabinet Door + Antique Brass Handle!
          const cabGrad = ctx.createLinearGradient(0, faceY, 0, faceY + fh);
          cabGrad.addColorStop(0, '#8f5d35');
          cabGrad.addColorStop(0.5, '#764a27');
          cabGrad.addColorStop(1, '#59351a');
          ctx.fillStyle = cabGrad;
          ctx.fillRect(x, faceY, TILE, fh);

          // Recessed molded cabinet door frame
          ctx.fillStyle = '#683f20';
          ctx.fillRect(x + 7, faceY + 4, TILE - 14, 11);
          ctx.fillStyle = 'rgba(28, 14, 5, 0.45)';
          ctx.fillRect(x + 7, faceY + 4, TILE - 14, 1.5);
          ctx.fillStyle = 'rgba(232, 184, 130, 0.28)';
          ctx.fillRect(x + 7, faceY + 14, TILE - 14, 1.2);

          // Antique brass drawer pull
          ctx.fillStyle = '#472a12';
          ctx.fillRect(x + 31, faceY + 9, 18, 3.2);
          ctx.fillStyle = '#ebbf63';
          fillRoundRect(ctx, x + 31, faceY + 8, 18, 2.8, 1.4);
          ctx.fill();
        }

        // Dark recessed cabinet kickplate / baseboard along floor contact line
        ctx.fillStyle = 'rgba(24, 12, 5, 0.55)';
        ctx.fillRect(x, faceY + fh - 3, TILE, 3);
        // Subtle 3D cabinet vertical seam / right-edge shadow shading
        if (!eastSolid) {
          ctx.fillStyle = 'rgba(24, 12, 5, 0.26)';
          ctx.fillRect(x + TILE - 4, faceY, 4, fh);
        } else {
          ctx.fillStyle = 'rgba(34, 18, 8, 0.35)';
          ctx.fillRect(x + TILE - 1, faceY, 1, fh);
        }
        if (!westSolid) {
          ctx.fillStyle = 'rgba(255, 224, 180, 0.16)';
          ctx.fillRect(x, faceY, 2, fh);
        }
        // Underside overhang shadow just below countertop lip
        ctx.fillStyle = 'rgba(26, 13, 5, 0.38)';
        ctx.fillRect(x, faceY, TILE, 2.5);
      }

      // ===== B. 3D RAISED COUNTERTOP SURFACE (x, topY, TILE, TILE) =====
      const topGrad = ctx.createLinearGradient(x, topY, x + TILE, topY + TILE);
      topGrad.addColorStop(0, '#e3ba85');
      topGrad.addColorStop(0.55, '#d4a36c');
      topGrad.addColorStop(1, '#c28d56');
      ctx.fillStyle = topGrad;
      ctx.fillRect(x, topY, TILE, TILE);

      // Subtle butcher-block horizontal plank woodgrain lines
      ctx.fillStyle = 'rgba(130, 84, 42, 0.10)';
      ctx.fillRect(x + 2, topY + 20, TILE - 4, 1);
      ctx.fillRect(x + 2, topY + 42, TILE - 4, 1);
      ctx.fillRect(x + 2, topY + 62, TILE - 4, 1);

      // Connected 3D architectural edge bevels & seams
      if (!northSolid) {
        ctx.fillStyle = '#f5d9ad';
        ctx.fillRect(x, topY, TILE, 2.5);
        ctx.fillStyle = '#5c381a';
        ctx.fillRect(x, topY, TILE, 1);
      } else {
        ctx.fillStyle = 'rgba(92, 56, 26, 0.25)';
        ctx.fillRect(x, topY, TILE, 1);
      }

      if (!westSolid) {
        ctx.fillStyle = '#f0cfa0';
        ctx.fillRect(x, topY, 2.5, TILE);
        ctx.fillStyle = '#5c381a';
        ctx.fillRect(x, topY, 1, TILE);
      } else {
        ctx.fillStyle = 'rgba(92, 56, 26, 0.22)';
        ctx.fillRect(x, topY, 1, TILE);
      }

      if (!eastSolid) {
        ctx.fillStyle = '#996739';
        ctx.fillRect(x + TILE - 3.5, topY, 3.5, TILE);
        ctx.fillStyle = '#5c381a';
        ctx.fillRect(x + TILE - 1, topY, 1, TILE);
      }

      if (!southSolid) {
        // Thick sunlit countertop front overhang lip
        ctx.fillStyle = '#f0cfa1';
        ctx.fillRect(x, topY + TILE - 4.5, TILE, 2.2);
        ctx.fillStyle = '#6b421f';
        ctx.fillRect(x, topY + TILE - 2.3, TILE, 2.3);
      }

      // ===== C. 3D SCULPTED STATION DETAILS ON TOP =====
      const cx = x + TILE / 2;
      const cy = topY + TILE / 2;

      if (cell.type === 'cutting') {
        // Drop shadow + thick 3D beechwood cutting board!
        ctx.fillStyle = 'rgba(54, 30, 12, 0.26)';
        fillRoundRect(ctx, x + 12, topY + 14, TILE - 20, TILE - 22, 6);
        ctx.fill();

        // Board vertical 3D thickness edge
        ctx.fillStyle = '#b48249';
        fillRoundRect(ctx, x + 9, topY + 14, TILE - 18, TILE - 22, 5);
        ctx.fill();

        // Top sunlit beechwood surface
        const bdGrad = ctx.createLinearGradient(x + 9, topY + 9, x + TILE - 9, topY + TILE - 18);
        bdGrad.addColorStop(0, '#fbf0d8');
        bdGrad.addColorStop(1, '#ecd3a4');
        ctx.fillStyle = bdGrad;
        fillRoundRect(ctx, x + 9, topY + 9, TILE - 18, TILE - 25, 5);
        ctx.fill();
        ctx.strokeStyle = '#a87843';
        ctx.lineWidth = 1.3;
        ctx.stroke();

        // Cute chamfered finger hole & fine knife marks
        ctx.fillStyle = '#9c6c39';
        ctx.beginPath();
        ctx.ellipse(x + 17, topY + 16, 3.2, 2.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(160, 114, 64, 0.30)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 25, topY + 34);
        ctx.lineTo(x + 48, topY + 31);
        ctx.moveTo(x + 27, topY + 41);
        ctx.lineTo(x + 45, topY + 39);
        ctx.stroke();

        // 3D Steel Chef's Knife (animates chopping!)
        const key = KC.tileKey(c, r);
        const chopAge = now - (this.chopAnim[key] || 0);
        const chopAmt = chopAge < 150 ? Math.sin((chopAge / 150) * Math.PI) : 0;
        ctx.save();
        ctx.translate(x + TILE - 18 - chopAmt * 10, topY + 32 - chopAmt * 8);
        ctx.rotate(-0.18 - chopAmt * 0.55);
        // Steel blade
        ctx.fillStyle = '#e5edf2';
        ctx.beginPath();
        ctx.moveTo(-4, -14);
        ctx.lineTo(3, -10);
        ctx.lineTo(3, 4);
        ctx.lineTo(-4, 4);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#7b8a94';
        ctx.lineWidth = 1;
        ctx.stroke();
        // Walnut knife handle
        ctx.fillStyle = '#5c3318';
        fillRoundRect(ctx, -3, 4, 5.5, 11, 2);
        ctx.fill();
        ctx.restore();
      } else if (cell.type === 'pot' || cell.type === 'pan') {
        // Recessed 3D Cast-Iron Cooktop Range
        ctx.fillStyle = '#25272b';
        fillRoundRect(ctx, x + 5, topY + 5, TILE - 10, TILE - 12, 5);
        ctx.fill();
        const stGrad = ctx.createLinearGradient(x + 6, topY + 6, x + TILE - 6, topY + TILE - 8);
        stGrad.addColorStop(0, '#444850');
        stGrad.addColorStop(1, '#2a2c31');
        ctx.fillStyle = stGrad;
        fillRoundRect(ctx, x + 7, topY + 7, TILE - 14, TILE - 16, 4);
        ctx.fill();

        // Recessed central burner well
        ctx.fillStyle = '#181a1d';
        ctx.beginPath();
        ctx.ellipse(cx, cy - 1, 22, 18, 0, 0, Math.PI * 2);
        ctx.fill();

        // Glowing heating coil (pulses bright orange-red when cooking!)
        const isActive = sittingItem && (sittingItem.state === 'cooking' || sittingItem.state === 'cooked');
        if (isActive) {
          const glow = ctx.createRadialGradient(cx, cy - 1, 4, cx, cy - 1, 26);
          const a = 0.55 + 0.2 * Math.sin(t * 10 + c);
          glow.addColorStop(0, `rgba(255, 130, 42, ${a.toFixed(2)})`);
          glow.addColorStop(1, 'rgba(255, 90, 20, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.ellipse(cx, cy - 1, 26, 22, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = isActive ? '#ff7c38' : '#b84828';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(cx, cy - 1, 17, 13.5, 0, 0, Math.PI * 2);
        ctx.stroke();

        // 4 Cast-iron grate arms
        ctx.strokeStyle = '#626873';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(cx - 24, cy - 1);
        ctx.lineTo(cx - 12, cy - 1);
        ctx.moveTo(cx + 12, cy - 1);
        ctx.lineTo(cx + 24, cy - 1);
        ctx.moveTo(cx, cy - 20);
        ctx.lineTo(cx, cy - 10);
        ctx.moveTo(cx, cy + 8);
        ctx.lineTo(cx, cy + 18);
        ctx.stroke();
      } else if (cell.type === 'crate') {
        // 3D Open Wooden Crate with Recessed Cavity & Piled Ingredients!
        ctx.fillStyle = '#5c391a';
        fillRoundRect(ctx, x + 5, topY + 5, TILE - 10, TILE - 12, 4);
        ctx.fill();
        // Outer raised wood rim
        ctx.fillStyle = '#b37a42';
        fillRoundRect(ctx, x + 6, topY + 6, TILE - 12, TILE - 14, 3);
        ctx.fill();
        // Recessed dark interior cavity
        ctx.fillStyle = '#543316';
        fillRoundRect(ctx, x + 12, topY + 12, TILE - 24, TILE - 26, 3);
        ctx.fill();
        // Top-left inner depth shadow inside crate
        ctx.fillStyle = 'rgba(20, 10, 4, 0.42)';
        ctx.fillRect(x + 12, topY + 12, TILE - 24, 5);
        ctx.fillRect(x + 12, topY + 12, 5, TILE - 26);

        // Pile 3 shaded miniature ingredients inside so crate looks rich & full!
        this._drawIngredientArt(ctx, cell.ingredient, 'raw', cx - 10, cy - 5, 0.72);
        this._drawIngredientArt(ctx, cell.ingredient, 'raw', cx + 10, cy - 4, 0.72);
        this._drawIngredientArt(ctx, cell.ingredient, 'raw', cx, cy + 5, 0.88);
      } else if (cell.type === 'serve') {
        // 3D Metallic Conveyor Belt Serving Pass + Brass Bell!
        ctx.fillStyle = '#1e2328';
        fillRoundRect(ctx, x + 4, topY + 4, TILE - 8, TILE - 10, 5);
        ctx.fill();

        // Dark rubber conveyor belt with subtle slats
        const beltGrad = ctx.createLinearGradient(x + 8, topY + 8, x + TILE - 8, topY + TILE - 12);
        beltGrad.addColorStop(0, '#363d45');
        beltGrad.addColorStop(1, '#23282e');
        ctx.fillStyle = beltGrad;
        fillRoundRect(ctx, x + 7, topY + 7, TILE - 14, TILE - 16, 4);
        ctx.fill();

        // Glowing golden rail trim
        ctx.strokeStyle = '#f2be42';
        ctx.lineWidth = 2.4;
        ctx.stroke();

        // Animated luminous chevrons sliding along the belt
        const off = (t * 28) % 16;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 9, topY + 9, TILE - 18, TILE - 20);
        ctx.clip();
        ctx.strokeStyle = 'rgba(255, 224, 130, 0.45)';
        ctx.lineWidth = 2.2;
        for (let chX = x + 6 + off; chX < x + TILE - 6; chX += 16) {
          ctx.beginPath();
          ctx.moveTo(chX - 4, topY + 15);
          ctx.lineTo(chX + 2, topY + 21);
          ctx.lineTo(chX - 4, topY + 27);
          ctx.stroke();
        }
        ctx.restore();

        // Crisp golden "出餐" badge plate
        ctx.fillStyle = 'rgba(18, 22, 26, 0.72)';
        fillRoundRect(ctx, cx - 22, cy - 3, 44, 21, 5);
        ctx.fill();
        ctx.fillStyle = '#ffe28a';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('出餐', cx, cy + 8);

        // Shiny 3D miniature brass service bell at top-right corner!
        ctx.fillStyle = '#6e4914';
        ctx.beginPath();
        ctx.ellipse(x + TILE - 15, topY + 17, 6.5, 4, 0, 0, Math.PI * 2);
        ctx.fill();
        const bellGrad = ctx.createRadialGradient(x + TILE - 17, topY + 13, 1, x + TILE - 15, topY + 15, 6);
        bellGrad.addColorStop(0, '#fff3b8');
        bellGrad.addColorStop(0.55, '#e8b646');
        bellGrad.addColorStop(1, '#9c6c1c');
        ctx.fillStyle = bellGrad;
        ctx.beginPath();
        ctx.arc(x + TILE - 15, topY + 15.5, 5.5, Math.PI, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff8dc';
        ctx.beginPath();
        ctx.arc(x + TILE - 15, topY + 9.8, 1.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (cell.type === 'plate_rack') {
        // 3D Chrome Slatted Plate Return Rack
        ctx.fillStyle = '#7c8e99';
        fillRoundRect(ctx, x + 9, topY + 9, TILE - 18, TILE - 20, 5);
        ctx.fill();
        ctx.fillStyle = '#c5d4dc';
        fillRoundRect(ctx, x + 11, topY + 11, TILE - 22, TILE - 24, 4);
        ctx.fill();
        ctx.strokeStyle = '#eaf4f8';
        ctx.lineWidth = 2;
        for (let ry = topY + 18; ry <= topY + TILE - 20; ry += 10) {
          ctx.beginPath();
          ctx.moveTo(x + 15, ry);
          ctx.lineTo(x + TILE - 15, ry);
          ctx.stroke();
        }
      } else if (cell.type === 'sink') {
        // 3D Porcelain Wash Basin + Shimmering Water + Curved Chrome Goose-Neck Faucet!
        ctx.fillStyle = '#b4c7cf';
        fillRoundRect(ctx, x + 6, topY + 7, TILE - 12, TILE - 14, 6);
        ctx.fill();
        ctx.fillStyle = '#f2f9fb';
        fillRoundRect(ctx, x + 6, topY + 6, TILE - 12, TILE - 17, 6);
        ctx.fill();

        // Recessed basin inner depth & sparkling animated water
        ctx.fillStyle = '#9bb6c2';
        fillRoundRect(ctx, x + 11, topY + 12, TILE - 22, TILE - 27, 4);
        ctx.fill();
        const waterGrad = ctx.createLinearGradient(0, topY + 16, 0, topY + TILE - 15);
        waterGrad.addColorStop(0, '#4bb9f0');
        waterGrad.addColorStop(1, '#7de0ff');
        ctx.fillStyle = waterGrad;
        fillRoundRect(ctx, x + 12, topY + 16, TILE - 24, TILE - 32, 3);
        ctx.fill();

        // Gentle water ripple & soap bubbles
        const rip = Math.sin(t * 4 + c) * 2;
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x + 18 + rip, topY + 26);
        ctx.lineTo(x + 34 + rip, topY + 26);
        ctx.moveTo(x + 42 - rip, topY + 37);
        ctx.lineTo(x + 56 - rip, topY + 37);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.arc(x + 22, topY + 38, 2.8, 0, Math.PI * 2);
        ctx.arc(x + 27, topY + 41, 1.8, 0, Math.PI * 2);
        ctx.fill();

        // 3D Arching Chrome Goose-Neck Faucet on back rim!
        ctx.fillStyle = '#7b8a94';
        ctx.beginPath();
        ctx.ellipse(cx, topY + 10, 8, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#6c7c87';
        ctx.lineWidth = 5.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, topY + 10);
        ctx.quadraticCurveTo(cx, topY - 4, cx, topY + 18);
        ctx.stroke();
        ctx.strokeStyle = '#eef6fa';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx - 0.8, topY + 9);
        ctx.quadraticCurveTo(cx - 0.8, topY - 2, cx - 0.5, topY + 17);
        ctx.stroke();
        // Hot/cold tap knobs
        ctx.fillStyle = '#e65540';
        ctx.beginPath();
        ctx.arc(cx - 10, topY + 10, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#38a0e8';
        ctx.beginPath();
        ctx.arc(cx + 10, topY + 10, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (cell.type === 'trash') {
        // 3D Brushed Metal Cylindrical Trash Chute
        ctx.fillStyle = 'rgba(30, 18, 8, 0.30)';
        fillRoundRect(ctx, x + 11, topY + 11, TILE - 18, TILE - 20, 8);
        ctx.fill();
        const binGrad = ctx.createLinearGradient(x + 9, topY + 8, x + TILE - 9, topY + TILE - 12);
        binGrad.addColorStop(0, '#859099');
        binGrad.addColorStop(1, '#485057');
        ctx.fillStyle = binGrad;
        fillRoundRect(ctx, x + 9, topY + 8, TILE - 18, TILE - 20, 7);
        ctx.fill();
        // Deep dark recessed chute hole
        ctx.fillStyle = '#1b1f22';
        fillRoundRect(ctx, x + 15, topY + 14, TILE - 30, TILE - 32, 5);
        ctx.fill();
        // Inner rear rim shadow highlight
        ctx.strokeStyle = 'rgba(210, 224, 232, 0.45)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 15.5, topY + 14.5, TILE - 31, TILE - 33);
      }

      // ===== D. 3D-ALIGNED CONTROLLED CHEF SELECTION HIGHLIGHT =====
      if (isFaced) {
        const isRed = facingColor === 1;
        ctx.save();
        ctx.fillStyle = isRed ? 'rgba(255, 132, 72, 0.22)' : 'rgba(72, 196, 255, 0.22)';
        ctx.fillRect(x + 2, topY + 2, TILE - 4, TILE - 4);
        ctx.strokeStyle = isRed ? '#ff7b54' : '#4ec3ff';
        ctx.lineWidth = 3.2;
        ctx.strokeRect(x + 2.5, topY + 2.5, TILE - 5, TILE - 5);
        if (!southSolid) {
          ctx.fillStyle = isRed ? 'rgba(255, 132, 72, 0.16)' : 'rgba(72, 196, 255, 0.16)';
          ctx.fillRect(x + 2, faceY, TILE - 4, COUNTER_LIFT - 2);
        }
        ctx.restore();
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

      const controlled = this.getControlledColor();
      const myChef = this.chefs[controlled];
      const faced = KC.getFacingTile(myChef.x, myChef.y, myChef.facingX, myChef.facingY);

      // 1. Floor-tile selection highlight if controlled chef faces a walkable floor tile holding dropped food
      if (faced) {
        const fCell = this.parsed.grid[faced.row]?.[faced.col];
        const fKey = KC.tileKey(faced.col, faced.row);
        if (fCell && !fCell.solid && this.state.items[fKey]) {
          const hx = faced.col * TILE;
          const hy = HUD_TOP_H + faced.row * TILE;
          ctx.save();
          ctx.fillStyle = controlled === 1 ? 'rgba(255, 140, 80, 0.22)' : 'rgba(78, 195, 255, 0.22)';
          ctx.strokeStyle = controlled === 1 ? '#ff7b54' : '#4ec3ff';
          ctx.lineWidth = 3;
          fillRoundRect(ctx, hx + 6, hy + 6, TILE - 12, TILE - 12, 10);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2. TRUE 2.5D PAINTER'S ALGORITHM DEPTH-SORTED SCENE!
      // Solid counters (with items sitting on top), floor-dropped items, and standing 3D chefs
      // are sorted back-to-front by ground-contact Y so chefs walk BEHIND raised island counters
      // and IN FRONT OF front cabinet walls naturally!
      const drawables = [];
      const grid = this.parsed.grid;

      for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          const cell = grid[r][c];
          const key = KC.tileKey(c, r);
          const item = this.state.items[key];

          if (cell.solid) {
            const isFaced = Boolean(faced && faced.col === c && faced.row === r);
            const sortY = HUD_TOP_H + r * TILE + TILE;
            drawables.push({
              sortY,
              tie: 0,
              draw: () => {
                this._drawCounter3D(ctx, cell, c, r, t, now, isFaced, controlled, item);
                if (item) {
                  const cx = c * TILE + TILE / 2;
                  const cy = HUD_TOP_H + r * TILE + TILE / 2 - COUNTER_LIFT;
                  this._drawStationItem(ctx, item, key, cx, cy, t, now, true);
                }
              },
            });
          } else if (item) {
            const sortY = HUD_TOP_H + r * TILE + TILE * 0.56;
            drawables.push({
              sortY,
              tie: 1,
              draw: () => {
                const cx = c * TILE + TILE / 2;
                const cy = HUD_TOP_H + r * TILE + TILE / 2;
                // Soft floor oval contact shadow
                ctx.fillStyle = 'rgba(35, 20, 8, 0.24)';
                ctx.beginPath();
                ctx.ellipse(cx, cy + 12, 18, 9, 0, 0, Math.PI * 2);
                ctx.fill();
                this._drawStationItem(ctx, item, key, cx, cy, t, now, false);
              },
            });
          }
        }
      }

      for (const ch of [this.chefs[1], this.chefs[2]]) {
        drawables.push({
          sortY: ch.y + 18,
          tie: 2 + ch.color,
          draw: () => {
            this._drawChef(ctx, ch, this.state.held[ch.color], ch.color === controlled, t);
          },
        });
      }

      drawables.sort((a, b) => a.sortY - b.sortY || a.tie - b.tie);
      for (let i = 0; i < drawables.length; i++) {
        drawables[i].draw();
      }

      // 3. 3D Parabolic Throw Aim Trajectory Preview (with Magnetic Lock-On onto Pots, Pans & Plates!)
      const myHeld = this.state.held ? this.state.held[controlled] : null;
      if (myHeld && myHeld.kind === 'food' && this.state.roundStatus === 'playing') {
        const pred = this._predictControlledThrow(controlled);
        ctx.save();
        if (pred && pred.locked) {
          const isDunk = pred.effect === 'throw_dunk';
          const isPlate = pred.effect === 'throw_plate';
          const isCatch = pred.effect === 'throw_catch';
          const endSolid = !pred.catcherColor && Number.isInteger(pred.row) && Boolean(this.parsed.grid[pred.row]?.[pred.col]?.solid);
          const destX = pred.toX;
          const destY = pred.catcherColor ? pred.toY - 12 : (endSolid ? pred.toY - COUNTER_LIFT : pred.toY);
          const arcColor = isDunk ? '#ffd43b' : isPlate ? '#5ce1ff' : isCatch ? '#7bf1a8' : '#a8f078';
          const badgeText = isDunk ? '进锅!' : isPlate ? '进盘!' : isCatch ? '接住!' : '砧板';

          const steps = 6;
          for (let i = 1; i <= steps; i++) {
            const u = i / (steps + 1);
            const ax = myChef.x + (destX - myChef.x) * u;
            const ayGround = myChef.y + (pred.toY - myChef.y) * u;
            const ayBase = (myChef.y - 12) + (destY - (myChef.y - 12)) * u;
            const arcLift = Math.sin(u * Math.PI) * 52;
            const ay = ayBase - arcLift;

            ctx.fillStyle = 'rgba(42, 24, 12, 0.20)';
            ctx.beginPath();
            ctx.ellipse(ax, ayGround + 4, 3.6, 1.8, 0, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = arcColor;
            ctx.beginPath();
            ctx.arc(ax, ay, 4.3, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(32, 18, 8, 0.65)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }

          // Pulsing magnetic lock ring right on the target pot / pan / plate!
          const pulse = 1 + Math.sin(t * 9) * 0.10;
          ctx.strokeStyle = arcColor;
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.ellipse(destX, destY, 24 * pulse, 15.5 * pulse, 0, 0, Math.PI * 2);
          ctx.stroke();

          // Crisp floating lock tag ("进锅!" / "进盘!" / "接住!")
          ctx.font = 'bold 11px sans-serif';
          const tw = ctx.measureText(badgeText).width + 10;
          ctx.fillStyle = 'rgba(22, 14, 8, 0.84)';
          fillRoundRect(ctx, destX - tw / 2, destY - 34, tw, 16, 8);
          ctx.fill();
          ctx.strokeStyle = arcColor;
          ctx.lineWidth = 1.3;
          ctx.stroke();
          ctx.fillStyle = arcColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeText, destX, destY - 26);
        } else {
          const rawFx = Number.isFinite(myChef.facingX) ? myChef.facingX : 0;
          const rawFy = Number.isFinite(myChef.facingY) ? myChef.facingY : 0;
          const fLen = Math.hypot(rawFx, rawFy);
          const nx = fLen > 0.001 ? rawFx / fLen : 0;
          const ny = fLen > 0.001 ? rawFy / fLen : 1;
          for (let step = 1; step <= 4; step++) {
            const d = step * 44;
            const ax = myChef.x + nx * d;
            const ayGround = myChef.y + ny * d;
            const arcLift = Math.sin((step / 4.5) * Math.PI) * 28 + 10;
            const ay = ayGround - arcLift;
            if (ax < 12 || ax > WORLD_W - 12 || ayGround < ORDER_RAIL_H + 8 || ayGround > WORLD_H - 8) break;
            ctx.fillStyle = 'rgba(42, 24, 12, 0.22)';
            ctx.beginPath();
            ctx.ellipse(ax, ayGround + 4, 3.8, 2.0, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(186, 104, 255, 0.80)';
            ctx.beginPath();
            ctx.arc(ax, ay, 4.4 - step * 0.45, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // 4. 3D Parabolic Flying Thrown Ingredients (high arc + perspective scale boost!)
      for (const fl of this.flyingItems) {
        const u = Math.max(0, Math.min(1, fl.elapsed / fl.dur));
        const gx = fl.fromX + (fl.toX - fl.fromX) * u;
        const gy = fl.fromY + (fl.toY - fl.fromY) * u;
        const groundY = (fl.groundFromY ?? fl.fromY) + ((fl.groundToY ?? fl.toY) - (fl.groundFromY ?? fl.fromY)) * u;
        const arcSin = Math.sin(u * Math.PI);
        const arcH = arcSin * 72;
        const scaleBoost = 1.0 + arcSin * 0.28;

        ctx.save();
        // Ground shadow shrinking at peak altitude
        ctx.fillStyle = 'rgba(30, 18, 10, 0.26)';
        ctx.beginPath();
        ctx.ellipse(gx, groundY, 13 * (1 - arcSin * 0.42), 6.5 * (1 - arcSin * 0.42), 0, 0, Math.PI * 2);
        ctx.fill();

        // Spinning 3D thrown ingredient soaring cleanly over cabinets!
        ctx.translate(gx, gy - arcH);
        ctx.scale(scaleBoost, scaleBoost);
        ctx.rotate(u * Math.PI * 2.2);
        if (fl.item && fl.item.kind === 'food') {
          this._drawIngredientArt(ctx, fl.item.ingredient, fl.item.state, 0, 0, 1.05);
        }
        ctx.restore();
      }

      // 5. Particles (steam curls, sizzle sparks, chop bursts, fireworks)
      for (const p of this.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 6. Floating Chef Name Badges (drawn post-sort so counters never clip chef names!)
      for (const ch of [this.chefs[1], this.chefs[2]]) {
        this._drawChefBadge(ctx, ch, ch.color === controlled, t);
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

      // 8. Top Order Rail (Tickets + Score + Combo + Clock) cleanly layered atop mahogany cornice
      this._drawOrderRail(ctx, t);

      ctx.restore();
    }

    _drawOrderRail(ctx, t) {
      const orders = this.state.orders || [];
      const cardW = 144;
      const cardH = 60;
      const gap = 8;
      const startX = 12;

      orders.slice(0, 4).forEach((ord, idx) => {
        const rec = RECIPES[ord.recipeId];
        if (!rec) return;
        const x = startX + idx * (cardW + gap);
        const y = 4;
        const ratio = Math.max(0, Math.min(1, ord.remaining / (ord.maxTime || 50)));
        const urgent = ratio < 0.25;
        const shake = urgent ? Math.sin(t * 24) * 1.5 : 0;

        ctx.save();
        ctx.translate(shake, 0);

        // Subtle drop shadow under paper ticket
        ctx.fillStyle = 'rgba(12, 6, 2, 0.35)';
        fillRoundRect(ctx, x + 2, y + 3, cardW, cardH, 7);
        ctx.fill();

        // Cream paper ticket card
        ctx.fillStyle = '#fff9ee';
        fillRoundRect(ctx, x, y, cardW, cardH, 7);
        ctx.fill();
        ctx.strokeStyle = urgent ? '#e64935' : '#cfa875';
        ctx.lineWidth = urgent ? 2.4 : 1.5;
        ctx.stroke();

        // Top patience progress bar
        ctx.fillStyle = '#e7dcc8';
        ctx.fillRect(x + 6, y + 4, cardW - 12, 6);
        ctx.fillStyle = ratio > 0.5 ? '#42b874' : ratio > 0.25 ? '#f0a629' : '#e64935';
        ctx.fillRect(x + 6, y + 4, (cardW - 12) * ratio, 6);

        // Dish Name & Points
        ctx.fillStyle = '#2f2014';
        ctx.font = 'bold 12.5px sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(rec.name, x + 8, y + 14);

        ctx.fillStyle = '#b9781c';
        ctx.font = 'bold 11.5px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`+${rec.points}`, x + cardW - 8, y + 14);

        // Ingredient mini icons row
        const iconCount = rec.icons.length;
        const iconStep = Math.min(28, (cardW - 44) / Math.max(1, iconCount));
        rec.icons.forEach((ing, iIdx) => {
          this._drawIngredientArt(ctx, ing, 'raw', x + 22 + iIdx * iconStep, y + 44, 0.56);
        });

        // Method badge on right (切 / 煮 / 煎)
        const mLabel = rec.cookMethod === 'pot' ? '煮' : rec.cookMethod === 'pan' ? '煎' : '切';
        const mColor = rec.cookMethod === 'pot' ? '#d96b38' : rec.cookMethod === 'pan' ? '#c94a38' : '#3aa374';
        ctx.fillStyle = mColor;
        fillRoundRect(ctx, x + cardW - 28, y + 34, 20, 20, 5);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11.5px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(mLabel, x + cardW - 18, y + 44);

        ctx.restore();
      });

      // Right Side: Score + Star Progress + Countdown Clock
      const rightBoxX = WORLD_W - 252;
      ctx.save();
      ctx.fillStyle = 'rgba(20, 12, 7, 0.62)';
      fillRoundRect(ctx, rightBoxX, 4, 240, 60, 9);
      ctx.fill();
      ctx.strokeStyle = 'rgba(235, 195, 118, 0.38)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Score & Stars
      const lvl = LEVELS[this.levelIndex] || LEVELS[0];
      const stars = KC.computeStars(this.state.score, this.levelIndex);
      ctx.fillStyle = '#ffe082';
      ctx.font = 'bold 20px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`${this.state.score} 分`, rightBoxX + 12, 9);

      // 3 little live stars
      for (let s = 0; s < 3; s++) {
        ctx.fillStyle = s < stars ? '#ffd43b' : 'rgba(255,255,255,0.22)';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText('★', rightBoxX + 12 + s * 17, 38);
      }
      ctx.fillStyle = '#d4c3a3';
      ctx.font = '11px sans-serif';
      ctx.fillText(`三星:${lvl.starTargets[2]}`, rightBoxX + 68, 41);

      // Combo badge if >= 2
      if (this.state.combo >= 2) {
        ctx.fillStyle = '#ff7b54';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(`🔥${this.state.combo}连击`, rightBoxX + 88, 13);
      }

      // Big Countdown Clock
      const lowTime = this.state.timeLeft <= 20;
      ctx.fillStyle = lowTime ? (Math.sin(t * 10) > 0 ? '#ff6b57' : '#ffd166') : '#fff6e5';
      ctx.font = 'bold 24px ui-monospace, monospace';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatTime(this.state.timeLeft), rightBoxX + 228, 35);
      ctx.restore();
    }

    _drawStationItem(ctx, item, key, x, y, t, now) {
      if (item.kind === 'pot') {
        this._drawPot(ctx, item, x, y, t);
      } else if (item.kind === 'pan') {
        this._drawPan(ctx, item, x, y, t);
      } else if (item.kind === 'plate') {
        if (item.dirty && item.washedCount > 0) {
          // Wash sink holding BOTH dirty stack soaking on left AND washed clean drying stack on right!
          this._drawPlate(ctx, { kind: 'plate', contents: [], dirty: true, count: item.count || 1 }, x - 11, y + 1, 0.78);
          this._drawPlate(ctx, { kind: 'plate', contents: [], dirty: false, count: item.washedCount }, x + 13, y - 4, 0.78);
        } else {
          this._drawPlate(ctx, item, x, y - 1, 1.0);
        }
        // Wash progress bar if washing in sink
        const washSec = this.state.sinkWash[key];
        if (item.dirty && washSec > 0) {
          this._drawProgressBar(ctx, x, y + 23, washSec / WASH_TIME, '#4dc4ff');
        }
      } else if (item.kind === 'food') {
        const chopStamp = this.chopAnim[key] || 0;
        const bounce = now - chopStamp < 140 ? Math.sin(((now - chopStamp) / 140) * Math.PI) * 6 : 0;
        // Soft countertop shadow under raw/chopped food
        ctx.fillStyle = 'rgba(38, 22, 10, 0.24)';
        ctx.beginPath();
        ctx.ellipse(x, y + 7, 13, 6.5, 0, 0, Math.PI * 2);
        ctx.fill();
        this._drawIngredientArt(ctx, item.ingredient, item.state, x, y - 2 - bounce, 1.05);
        if (item.state === 'raw' && item.chopSec > 0) {
          this._drawProgressBar(ctx, x, y + 23, item.chopSec / CHOP_TIME, '#58cc74');
        }
      }
    }

    _drawPot(ctx, pot, x, y, t) {
      ctx.save();
      const rimY = y - 10;
      const baseY = y + 6;
      const rx = 20;
      const ry = 12;

      // Soft countertop contact shadow
      ctx.fillStyle = 'rgba(20, 10, 4, 0.34)';
      ctx.beginPath();
      ctx.ellipse(x + 2, baseY + 3, rx + 3, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Twin brass side loop handles
      ctx.strokeStyle = '#7c4319';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x - rx - 1, rimY + 6, 5, Math.PI * 0.55, Math.PI * 1.45);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + rx + 1, rimY + 6, 5, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
      ctx.strokeStyle = '#e8b366';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x - rx - 1, rimY + 5, 4.5, Math.PI * 0.6, Math.PI * 1.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x + rx + 1, rimY + 5, 4.5, -Math.PI * 0.4, Math.PI * 0.4);
      ctx.stroke();

      // 3D Cylindrical Copper Body Wall with metallic cylindrical shading!
      const wallGrad = ctx.createLinearGradient(x - rx, 0, x + rx, 0);
      wallGrad.addColorStop(0, '#783612');
      wallGrad.addColorStop(0.26, '#e08643');
      wallGrad.addColorStop(0.45, '#ffbe7d');
      wallGrad.addColorStop(0.75, '#b85a24');
      wallGrad.addColorStop(1, '#63290c');
      ctx.fillStyle = wallGrad;
      ctx.beginPath();
      ctx.moveTo(x - rx, rimY);
      ctx.lineTo(x - rx, baseY);
      ctx.ellipse(x, baseY, rx, ry, 0, Math.PI, 0, true);
      ctx.lineTo(x + rx, rimY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5e280d';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Decorative copper band highlight near base
      ctx.strokeStyle = 'rgba(255, 224, 178, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(x, baseY - 2, rx - 1, ry - 1, 0, 0.25, Math.PI - 0.25);
      ctx.stroke();

      // Elliptical 3D Top Copper Rim
      const rimGrad = ctx.createLinearGradient(x - rx, rimY - ry, x + rx, rimY + ry);
      rimGrad.addColorStop(0, '#ffcb91');
      rimGrad.addColorStop(0.5, '#cf7638');
      rimGrad.addColorStop(1, '#853c16');
      ctx.fillStyle = rimGrad;
      ctx.beginPath();
      ctx.ellipse(x, rimY, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5e280d';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Inner dark pot well & bubbling 3D broth!
      let broth = '#2b221e';
      if (pot.state === 'burnt') {
        broth = '#1d1b19';
      } else if (pot.ingredients.length > 0) {
        const hasTomato = pot.ingredients.includes('tomato');
        const hasShrimp = pot.ingredients.includes('shrimp');
        const hasMushroom = pot.ingredients.includes('mushroom');
        const hasEgg = pot.ingredients.includes('egg');
        const hasSalmon = pot.ingredients.includes('salmon');
        broth = hasSalmon
          ? '#f08654'
          : hasEgg && hasTomato
            ? '#f06a38'
            : hasShrimp && hasMushroom
              ? '#eb8149'
              : hasShrimp
                ? '#f2784b'
                : hasTomato
                  ? '#df4a33'
                  : hasMushroom
                    ? '#e6d3b0'
                    : '#dca852';
      }
      ctx.fillStyle = '#3a2216';
      ctx.beginPath();
      ctx.ellipse(x, rimY, rx - 4, ry - 2.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = broth;
      ctx.beginPath();
      ctx.ellipse(x, rimY + 1.5, rx - 4.5, ry - 3.2, 0, 0, Math.PI * 2);
      ctx.fill();

      // Glossy broth sheen & lively bubbles
      if (pot.ingredients.length > 0 && pot.state !== 'burnt') {
        ctx.fillStyle = 'rgba(255, 250, 232, 0.35)';
        ctx.beginPath();
        ctx.ellipse(x - 5, rimY - 1, 6, 2.4, -0.2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (pot.state === 'cooking' || pot.state === 'cooked') {
        ctx.fillStyle = 'rgba(255,255,255,0.62)';
        const b1 = 1.8 + Math.abs(Math.sin(t * 7 + x)) * 2.2;
        ctx.beginPath();
        ctx.arc(x - 5, rimY + 1, b1, 0, Math.PI * 2);
        ctx.arc(x + 6, rimY + 3, 4.0 - b1 * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }

      // Ingredient count dots (1/2) floating cleanly above rim
      if (pot.ingredients.length > 0 && pot.state !== 'burnt') {
        for (let i = 0; i < 2; i++) {
          ctx.fillStyle = i < pot.ingredients.length ? '#ffe066' : 'rgba(255,255,255,0.34)';
          ctx.strokeStyle = 'rgba(40, 20, 8, 0.7)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(x - 6 + i * 12, rimY - 16, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Progress bar or ready/warn badge
      if (pot.state === 'cooking') {
        this._drawProgressBar(ctx, x, y + 23, pot.cookSec / POT_COOK_TIME, '#58cc74');
      } else if (pot.state === 'cooked') {
        const warn = pot.cookSec >= BURN_WARN_TIME;
        if (warn) {
          const burnRatio = (pot.cookSec - BURN_WARN_TIME) / (BURN_FAIL_TIME - BURN_WARN_TIME);
          this._drawProgressBar(ctx, x, y + 23, burnRatio, Math.sin(t * 16) > 0 ? '#ff4d3b' : '#ffaa3b');
          this._drawTinyBadge(ctx, x, rimY - 18, '!', '#e64935');
        } else {
          this._drawTinyBadge(ctx, x, rimY - 18, '✓', '#2ea864');
        }
      } else if (pot.state === 'burnt') {
        this._drawTinyBadge(ctx, x, rimY - 18, '×', '#383838');
      }
      ctx.restore();
    }

    _drawPan(ctx, pan, x, y, t) {
      ctx.save();
      const rimY = y - 5;
      const baseY = y + 4;
      const rx = 19.5;
      const ry = 12.5;

      // Soft shadow beneath skillet
      ctx.fillStyle = 'rgba(18, 12, 8, 0.34)';
      ctx.beginPath();
      ctx.ellipse(x + 2, baseY + 3, rx + 2, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      // 3D Angled Wooden-Grip Skillet Handle
      ctx.strokeStyle = '#1b1d21';
      ctx.lineWidth = 7.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x + 14, rimY + 7);
      ctx.lineTo(x + 27, rimY + 17);
      ctx.stroke();
      ctx.strokeStyle = '#8d552c';
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(x + 17, rimY + 9.5);
      ctx.lineTo(x + 26.5, rimY + 16.5);
      ctx.stroke();

      // 3D Cast-Iron Cylindrical Skillet Wall
      const panWall = ctx.createLinearGradient(x - rx, 0, x + rx, 0);
      panWall.addColorStop(0, '#1f2126');
      panWall.addColorStop(0.35, '#4b5059');
      panWall.addColorStop(0.75, '#2b2e33');
      panWall.addColorStop(1, '#16181c');
      ctx.fillStyle = panWall;
      ctx.beginPath();
      ctx.moveTo(x - rx, rimY);
      ctx.lineTo(x - rx, baseY);
      ctx.ellipse(x, baseY, rx, ry, 0, Math.PI, 0, true);
      ctx.lineTo(x + rx, rimY);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#141619';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Skillet top metallic rim & recessed non-stick interior
      ctx.fillStyle = '#474c54';
      ctx.beginPath();
      ctx.ellipse(x, rimY, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1a1c20';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.fillStyle = '#26292e';
      ctx.beginPath();
      ctx.ellipse(x, rimY + 1, rx - 3.5, ry - 2.4, 0, 0, Math.PI * 2);
      ctx.fill();

      if (pan.ingredient) {
        const drawState = pan.state === 'burnt' ? 'burnt' : (pan.state === 'cooked' ? 'cooked' : 'chopped');
        this._drawIngredientArt(ctx, pan.ingredient, drawState, x, rimY + 1, 0.90);
      }

      if (pan.state === 'cooking') {
        this._drawProgressBar(ctx, x, y + 23, pan.cookSec / PAN_COOK_TIME, '#58cc74');
      } else if (pan.state === 'cooked') {
        const warn = pan.cookSec >= BURN_WARN_TIME;
        if (warn) {
          const burnRatio = (pan.cookSec - BURN_WARN_TIME) / (BURN_FAIL_TIME - BURN_WARN_TIME);
          this._drawProgressBar(ctx, x, y + 23, burnRatio, Math.sin(t * 16) > 0 ? '#ff4d3b' : '#ffaa3b');
          this._drawTinyBadge(ctx, x, rimY - 18, '!', '#e64935');
        } else {
          this._drawTinyBadge(ctx, x, rimY - 18, '✓', '#2ea864');
        }
      } else if (pan.state === 'burnt') {
        this._drawTinyBadge(ctx, x, rimY - 18, '×', '#383838');
      }
      ctx.restore();
    }

    _drawPlate(ctx, plate, x, y, scale = 1.0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      const rx = 20.5;
      const ry = 14;
      const stackCount = Math.max(1, Number(plate.count) || 1);
      const underClean = Math.max(0, Number(plate.underClean) || 0);
      const extraUnder = underClean > 0 ? Math.min(4, underClean) : Math.min(4, stackCount - 1);
      const stepY = 4.2;

      // Soft drop shadow at bottom of stack
      ctx.fillStyle = 'rgba(32, 18, 8, 0.28)';
      ctx.beginPath();
      ctx.ellipse(1.5, 5, rx, ry - 1, 0, 0, Math.PI * 2);
      ctx.fill();

      // Draw stacked lower 3D porcelain plates visibly ascending!
      const drawBlankDisc = (oy, isDirtyDisc) => {
        ctx.fillStyle = isDirtyDisc ? '#8c8067' : '#ccc5b6';
        ctx.beginPath();
        ctx.ellipse(0, oy + 3, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        const g = ctx.createLinearGradient(-rx, oy - ry, rx, oy + ry);
        if (isDirtyDisc) {
          g.addColorStop(0, '#c4bba6');
          g.addColorStop(1, '#a69a82');
        } else {
          g.addColorStop(0, '#ffffff');
          g.addColorStop(1, '#f0eadd');
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(0, oy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = isDirtyDisc ? '#7d7259' : '#d2cab9';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      };

      for (let i = 0; i < extraUnder; i++) {
        drawBlankDisc(-i * stepY, underClean > 0 ? false : Boolean(plate.dirty));
      }

      const topOffsetY = -extraUnder * stepY;
      ctx.translate(0, topOffsetY);

      // Top plate body
      drawBlankDisc(0, Boolean(plate.dirty));

      // Inner recessed plate well
      ctx.strokeStyle = plate.dirty ? '#94896f' : '#e4ddd0';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0.5, 13.5, 8.8, 0, 0, Math.PI * 2);
      ctx.stroke();

      if (plate.dirty) {
        // Smudge spots indicating dirty dish
        ctx.fillStyle = '#7a694a';
        ctx.beginPath();
        ctx.ellipse(-5, -1, 4.5, 2.8, -0.3, 0, Math.PI * 2);
        ctx.ellipse(5, 3, 3.8, 2.4, 0.2, 0, Math.PI * 2);
        ctx.fill();
        if (stackCount > 1) {
          this._drawTinyBadge(ctx, 16, -10, `×${stackCount}`, '#8c5b2e');
        }
        ctx.restore();
        return;
      }

      const items = plate.contents || [];
      const soupKey = items.find((k) => k.startsWith('soup:'));
      if (soupKey) {
        const isShrimp = soupKey.includes('shrimp');
        const isTomato = soupKey.includes('tomato');
        const isMushroom = soupKey.includes('mushroom');
        const isEgg = soupKey.includes('egg');
        const isSalmon = soupKey.includes('salmon');
        ctx.fillStyle = isSalmon
          ? '#f08654'
          : isEgg && isTomato
            ? '#f06a38'
            : isShrimp && isMushroom
              ? '#eb8149'
              : isShrimp
                ? '#f2784b'
                : isTomato
                  ? '#df4a34'
                  : isMushroom
                    ? '#e6d3b0'
                    : '#dba752';
        ctx.beginPath();
        ctx.ellipse(0, 0.5, 13.5, 8.8, 0, 0, Math.PI * 2);
        ctx.fill();
        if (isEgg) {
          // Cute golden egg ribbons floating in Tomato Egg Soup!
          ctx.fillStyle = '#ffe56b';
          ctx.beginPath();
          ctx.ellipse(-5, 2, 4.2, 1.8, -0.3, 0, Math.PI * 2);
          ctx.ellipse(5, -2, 3.8, 1.6, 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
        // Cream swirl & fresh basil garnish
        ctx.strokeStyle = 'rgba(255, 248, 224, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0.5, 5.5, 0.3, Math.PI * 1.4);
        ctx.stroke();
        ctx.fillStyle = '#6ad158';
        ctx.beginPath();
        ctx.ellipse(1, -1, 4.5, 2.2, -0.4, 0, Math.PI * 2);
        ctx.fill();
      } else if (items.includes('raw:bun')) {
        // Tall 3D Stacked Gourmet Burger (melty cheese + sunny-side egg layers!)
        let layerY = 3;
        // Bottom bun
        ctx.fillStyle = '#c9863c';
        ctx.beginPath();
        ctx.ellipse(0, layerY + 2, 13, 6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e09e4e';
        ctx.beginPath();
        ctx.ellipse(0, layerY, 13, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
        layerY -= 4.5;
        if (items.includes('chopped:lettuce')) {
          ctx.fillStyle = '#48b846';
          ctx.beginPath();
          ctx.ellipse(0, layerY, 14.5, 5.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#7ce26b';
          ctx.beginPath();
          ctx.ellipse(-4, layerY - 1, 5, 2.5, 0, 0, Math.PI * 2);
          ctx.ellipse(5, layerY + 0.5, 4.5, 2.2, 0, 0, Math.PI * 2);
          ctx.fill();
          layerY -= 4.5;
        }
        if (items.includes('cooked:meat')) {
          ctx.fillStyle = '#522411';
          ctx.beginPath();
          ctx.ellipse(0, layerY + 1.5, 13.5, 5.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#75371d';
          ctx.beginPath();
          ctx.ellipse(0, layerY - 0.5, 13.5, 5.2, 0, 0, Math.PI * 2);
          ctx.fill();
          layerY -= 4.5;
        }
        if (items.includes('chopped:cheese')) {
          // Melty golden cheddar cheese slice draped over patty!
          ctx.fillStyle = '#e6a017';
          ctx.beginPath();
          ctx.moveTo(-14, layerY + 2);
          ctx.lineTo(0, layerY + 5.5);
          ctx.lineTo(14, layerY + 2);
          ctx.lineTo(12, layerY - 2.5);
          ctx.lineTo(-12, layerY - 2.5);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#ffd638';
          ctx.beginPath();
          ctx.ellipse(0, layerY - 1, 13.5, 4.4, 0, 0, Math.PI * 2);
          ctx.fill();
          layerY -= 3.8;
        }
        if (items.includes('cooked:egg')) {
          // Golden sunny-side fried egg peeking out!
          ctx.fillStyle = '#fffdf7';
          ctx.beginPath();
          ctx.ellipse(0, layerY, 13, 4.6, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffbe26';
          ctx.beginPath();
          ctx.ellipse(1, layerY - 1, 5.5, 3.0, 0, 0, Math.PI * 2);
          ctx.fill();
          layerY -= 3.8;
        }
        if (items.includes('chopped:tomato')) {
          ctx.fillStyle = '#d93728';
          ctx.beginPath();
          ctx.ellipse(0, layerY, 12, 4.5, 0, 0, Math.PI * 2);
          ctx.fill();
          layerY -= 4;
        }
        // Glossy 3D Domed Sesame Top Bun
        const bunGrad = ctx.createRadialGradient(-4, layerY - 6, 1, 0, layerY - 1, 14);
        bunGrad.addColorStop(0, '#f7c578');
        bunGrad.addColorStop(0.65, '#e39e48');
        bunGrad.addColorStop(1, '#b57227');
        ctx.fillStyle = bunGrad;
        ctx.beginPath();
        ctx.arc(0, layerY + 2, 13, Math.PI, 0);
        ctx.ellipse(0, layerY + 2, 13, 3.8, 0, 0, Math.PI);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fff5d4';
        ctx.fillRect(-5, layerY - 6, 2.2, 1.8);
        ctx.fillRect(1, layerY - 8, 2.2, 1.8);
        ctx.fillRect(5, layerY - 4.5, 2.2, 1.8);
      } else if (items.includes('raw:rice')) {
        // Adorable 3D Sushi / Donburi Rice Mound + Toppings!
        ctx.fillStyle = '#e2dbd0';
        ctx.beginPath();
        ctx.ellipse(0, 3, 13.5, 8.2, 0, 0, Math.PI * 2);
        ctx.fill();
        const rGrad = ctx.createRadialGradient(-3, -4, 1.5, 0, 0, 14);
        rGrad.addColorStop(0, '#ffffff');
        rGrad.addColorStop(1, '#ede8de');
        ctx.fillStyle = rGrad;
        ctx.beginPath();
        ctx.ellipse(0, 0.5, 13.2, 8.2, 0, 0, Math.PI * 2);
        ctx.fill();
        // Cute little nori seaweed strip for sushi vibes
        if (items.includes('chopped:salmon') || items.includes('cooked:shrimp')) {
          ctx.fillStyle = '#233326';
          ctx.fillRect(-3.2, -7, 6.4, 14.5);
        }
        const toppings = items.filter((k) => k !== 'raw:rice');
        toppings.forEach((keyStr, idx) => {
          const [st, ing] = keyStr.split(':');
          const ox = toppings.length === 1 ? 0 : (idx === 0 ? -4.5 : 4.5);
          const oy = toppings.length === 1 ? -3.5 : (idx % 2 === 0 ? -4.5 : -1.5);
          this._drawIngredientArt(ctx, ing, st, ox, oy, 0.72);
        });
      } else {
        // Draw each plated ingredient cleanly fanned on the 3D plate
        items.forEach((keyStr, idx) => {
          const [st, ing] = keyStr.split(':');
          const ox = items.length === 1 ? 0 : (idx === 0 ? -5.5 : 5.5);
          const oy = items.length === 1 ? -1 : (idx % 2 === 0 ? -2.5 : 2);
          this._drawIngredientArt(ctx, ing, st, ox, oy, 0.72);
        });
      }

      // Golden sparkle badge if matches a complete valid recipe, or stack count badge (×2/×3)!
      if (KC.matchRecipe(items)) {
        this._drawTinyBadge(ctx, 15, -13, '★', '#f0a824');
      } else if (stackCount > 1) {
        this._drawTinyBadge(ctx, 16, -10, `×${stackCount}`, '#2d93e0');
      }

      ctx.restore();
    }

    _drawIngredientArt(ctx, ing, state, x, y, scale = 1.0) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(scale, scale);

      if (state === 'burnt') {
        const bGrad = ctx.createRadialGradient(-3, -4, 1, 0, 0, 12);
        bGrad.addColorStop(0, '#4a4542');
        bGrad.addColorStop(1, '#1a1816');
        ctx.fillStyle = bGrad;
        ctx.beginPath();
        ctx.ellipse(0, 1, 12, 9.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      if (ing === 'tomato') {
        if (state === 'chopped') {
          for (const [ox, oy] of [[-5, -1], [5, 3], [0, -5]]) {
            ctx.fillStyle = '#c92e20';
            ctx.beginPath();
            ctx.ellipse(ox, oy + 1.5, 6.8, 5, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#f24838';
            ctx.beginPath();
            ctx.ellipse(ox, oy, 6.5, 4.6, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#ffaba0';
            ctx.beginPath();
            ctx.ellipse(ox, oy, 3, 2, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          const tGrad = ctx.createRadialGradient(-4, -4, 1.5, 0, 1, 12.5);
          tGrad.addColorStop(0, '#ff7d6b');
          tGrad.addColorStop(0.45, '#e83d2c');
          tGrad.addColorStop(1, '#9e1c12');
          ctx.fillStyle = tGrad;
          ctx.beginPath();
          ctx.ellipse(0, 1, 12.2, 10.6, 0, 0, Math.PI * 2);
          ctx.fill();
          // Glossy specular shine
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.beginPath();
          ctx.ellipse(-4.5, -3.5, 3.2, 1.8, -0.5, 0, Math.PI * 2);
          ctx.fill();
          // Green leafy calyx star
          ctx.fillStyle = '#3da842';
          ctx.beginPath();
          ctx.ellipse(0, -8.5, 6.2, 2.8, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (ing === 'lettuce') {
        if (state === 'chopped') {
          for (const [ox, oy, ang, col] of [[-5, 2, -0.4, '#3fa33e'], [5, -1, 0.5, '#59cc56'], [0, -4, 0.1, '#7ae06c']]) {
            ctx.save();
            ctx.translate(ox, oy);
            ctx.rotate(ang);
            ctx.fillStyle = col;
            fillRoundRect(ctx, -6.5, -2.6, 13, 5.2, 2);
            ctx.fill();
            ctx.restore();
          }
        } else {
          const lGrad = ctx.createRadialGradient(-4, -4, 2, 0, 1, 13);
          lGrad.addColorStop(0, '#8df07a');
          lGrad.addColorStop(0.55, '#49b547');
          lGrad.addColorStop(1, '#267329');
          ctx.fillStyle = lGrad;
          ctx.beginPath();
          ctx.ellipse(0, 1, 12.8, 10.8, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#b4f7a3';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(-2, -1, 6.8, 0.4, Math.PI * 1.4);
          ctx.stroke();
        }
      } else if (ing === 'onion') {
        if (state === 'chopped') {
          for (const [ox, oy] of [[-4.5, -1.5], [5, 2.5]]) {
            ctx.strokeStyle = '#cf9e4a';
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            ctx.ellipse(ox, oy + 1, 6, 4.5, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.strokeStyle = '#f5d48e';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.ellipse(ox, oy, 6, 4.5, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else {
          const oGrad = ctx.createRadialGradient(-4, -3, 1.5, 0, 2, 12);
          oGrad.addColorStop(0, '#ffe2a6');
          oGrad.addColorStop(0.55, '#d9a452');
          oGrad.addColorStop(1, '#8c5d20');
          ctx.fillStyle = oGrad;
          ctx.beginPath();
          ctx.ellipse(0, 2, 11.5, 10, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(-4, -7);
          ctx.lineTo(0, -14);
          ctx.lineTo(4, -7);
          ctx.fill();
        }
      } else if (ing === 'meat') {
        if (state === 'cooked') {
          ctx.fillStyle = '#471e0d';
          ctx.beginPath();
          ctx.ellipse(0, 3, 13, 8.5, 0, 0, Math.PI * 2);
          ctx.fill();
          const mGrad = ctx.createRadialGradient(-4, -2, 1, 0, 0, 13);
          mGrad.addColorStop(0, '#8f4726');
          mGrad.addColorStop(1, '#5e2912');
          ctx.fillStyle = mGrad;
          ctx.beginPath();
          ctx.ellipse(0, 0, 13, 8.5, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#331206';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(-7, -3);
          ctx.lineTo(-3, 4);
          ctx.moveTo(2, -4);
          ctx.lineTo(6, 3);
          ctx.stroke();
        } else if (state === 'chopped') {
          ctx.fillStyle = '#a83c34';
          ctx.beginPath();
          ctx.ellipse(0, 2.5, 12.5, 8, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#df6258';
          ctx.beginPath();
          ctx.ellipse(0, 0.5, 12.5, 8, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fae0dc';
          ctx.fillRect(-5, -2, 3, 2);
          ctx.fillRect(3, 1.5, 3, 2);
        } else {
          ctx.fillStyle = '#91251f';
          ctx.beginPath();
          ctx.ellipse(0, 2.5, 13, 9, -0.15, 0, Math.PI * 2);
          ctx.fill();
          const sGrad = ctx.createRadialGradient(-4, -3, 1, 0, 0, 13);
          sGrad.addColorStop(0, '#e3564d');
          sGrad.addColorStop(1, '#b5322a');
          ctx.fillStyle = sGrad;
          ctx.beginPath();
          ctx.ellipse(0, 0, 13, 9, -0.15, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#faf0eb';
          ctx.beginPath();
          ctx.ellipse(-4, -1, 3.4, 2.4, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (ing === 'bun') {
        ctx.fillStyle = '#b57227';
        ctx.beginPath();
        ctx.ellipse(0, 3, 13, 8.5, 0, 0, Math.PI * 2);
        ctx.fill();
        const bnGrad = ctx.createRadialGradient(-4, -4, 1.5, 0, 0, 13);
        bnGrad.addColorStop(0, '#f7c980');
        bnGrad.addColorStop(0.6, '#e6a553');
        bnGrad.addColorStop(1, '#bd7b2d');
        ctx.fillStyle = bnGrad;
        ctx.beginPath();
        ctx.ellipse(0, 0, 13, 8.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff6d6';
        ctx.fillRect(-5, -4, 2.5, 1.8);
        ctx.fillRect(1, -5, 2.5, 1.8);
        ctx.fillRect(5, -1, 2.5, 1.8);
      } else if (ing === 'shrimp') {
        ctx.strokeStyle = state === 'cooked' ? '#c93818' : '#db775a';
        ctx.lineWidth = state === 'chopped' ? 6 : 8;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 1.5, 8, -0.5, Math.PI * 1.15);
        ctx.stroke();
        ctx.strokeStyle = state === 'cooked' ? '#ff673d' : '#ffab91';
        ctx.lineWidth = state === 'chopped' ? 4.2 : 6;
        ctx.beginPath();
        ctx.arc(0, 0, 8, -0.5, Math.PI * 1.15);
        ctx.stroke();
        ctx.fillStyle = '#ff6d45';
        ctx.beginPath();
        ctx.arc(-7, -3, 3.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (ing === 'mushroom') {
        if (state === 'chopped' || state === 'cooked') {
          const capCol = state === 'cooked' ? '#9e5c24' : '#d6be9c';
          const gillCol = state === 'cooked' ? '#6b3b14' : '#9c7c58';
          const stemCol = state === 'cooked' ? '#c98e4b' : '#f7ecda';
          for (const [ox, oy, rot] of [[-5, 1, -0.3], [5, 2, 0.35], [0, -4, 0.05]]) {
            ctx.save();
            ctx.translate(ox, oy);
            ctx.rotate(rot);
            ctx.fillStyle = stemCol;
            fillRoundRect(ctx, -2.5, 0, 5, 5.5, 1.5);
            ctx.fill();
            ctx.fillStyle = capCol;
            ctx.beginPath();
            ctx.arc(0, 0.5, 6.2, Math.PI, 0);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = gillCol;
            ctx.fillRect(-5, 0, 10, 1.4);
            ctx.restore();
          }
        } else {
          // 3D plump cream button mushroom!
          ctx.fillStyle = '#e5d5bc';
          fillRoundRect(ctx, -4.5, 1, 9, 9.5, 3.5);
          ctx.fill();
          ctx.fillStyle = '#9c7b56';
          ctx.beginPath();
          ctx.ellipse(0, 1.5, 10.5, 3.6, 0, 0, Math.PI * 2);
          ctx.fill();
          const mGrad = ctx.createRadialGradient(-4, -6, 1.5, 0, -2, 13);
          mGrad.addColorStop(0, '#fffaf0');
          mGrad.addColorStop(0.55, '#e8d4b5');
          mGrad.addColorStop(1, '#b5946d');
          ctx.fillStyle = mGrad;
          ctx.beginPath();
          ctx.arc(0, 1.2, 12.2, Math.PI, 0);
          ctx.ellipse(0, 1.2, 12.2, 3.2, 0, 0, Math.PI);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.beginPath();
          ctx.ellipse(-4.5, -5, 3.2, 1.8, -0.4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (ing === 'cheese') {
        if (state === 'chopped') {
          // Stacked bright golden sliced cheddar squares!
          for (const [ox, oy, ang] of [[-2, 2, -0.14], [2, -1, 0.12]]) {
            ctx.save();
            ctx.translate(ox, oy);
            ctx.rotate(ang);
            ctx.fillStyle = '#d99316';
            fillRoundRect(ctx, -9.5, -5.5, 19, 13, 2.5);
            ctx.fill();
            ctx.fillStyle = '#ffd638';
            fillRoundRect(ctx, -9.5, -7, 19, 12, 2.5);
            ctx.fill();
            ctx.fillStyle = '#e8a81c';
            ctx.beginPath();
            ctx.arc(-4, -1, 2.1, 0, Math.PI * 2);
            ctx.arc(4, 1.5, 1.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        } else {
          // 3D golden Swiss cheese wedge with holes!
          ctx.fillStyle = '#d99416';
          ctx.beginPath();
          ctx.moveTo(-12, 1);
          ctx.lineTo(12, 1);
          ctx.lineTo(12, 8.5);
          ctx.lineTo(-12, 8.5);
          ctx.closePath();
          ctx.fill();
          const cGrad = ctx.createLinearGradient(-12, -9, 12, 4);
          cGrad.addColorStop(0, '#ffea75');
          cGrad.addColorStop(0.6, '#ffd238');
          cGrad.addColorStop(1, '#edb01f');
          ctx.fillStyle = cGrad;
          ctx.beginPath();
          ctx.moveTo(-12, 1);
          ctx.lineTo(12, 1);
          ctx.lineTo(5, -10);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = '#b57810';
          ctx.lineWidth = 1.1;
          ctx.stroke();
          // Cute Swiss cheese holes
          ctx.fillStyle = '#b8760d';
          ctx.beginPath();
          ctx.arc(-4, 4.8, 2.2, 0, Math.PI * 2);
          ctx.arc(4.5, 5.2, 1.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e5a319';
          ctx.beginPath();
          ctx.ellipse(0, -3.5, 2.6, 1.7, 0, 0, Math.PI * 2);
          ctx.ellipse(5, -1.2, 1.8, 1.2, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (ing === 'salmon') {
        if (state === 'cooked') {
          // Crispy golden-crust pan-seared salmon fillet!
          ctx.fillStyle = '#a84824';
          fillRoundRect(ctx, -12, -4, 24, 12.5, 4);
          ctx.fill();
          const sGrad = ctx.createLinearGradient(-12, -6, 12, 6);
          sGrad.addColorStop(0, '#ff9c6e');
          sGrad.addColorStop(0.55, '#e86a3a');
          sGrad.addColorStop(1, '#bd4b22');
          ctx.fillStyle = sGrad;
          fillRoundRect(ctx, -12, -6.5, 24, 12, 4);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 224, 185, 0.55)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(-6, -5);
          ctx.lineTo(-2, 4);
          ctx.moveTo(2, -5);
          ctx.lineTo(6, 4);
          ctx.stroke();
        } else if (state === 'chopped') {
          // Glossy coral sashimi slices with white marbling!
          for (const [ox, oy, ang] of [[-4, 1.5, -0.25], [4.5, -1, 0.15]]) {
            ctx.save();
            ctx.translate(ox, oy);
            ctx.rotate(ang);
            ctx.fillStyle = '#d95734';
            fillRoundRect(ctx, -8.5, -3.5, 17, 9, 3);
            ctx.fill();
            ctx.fillStyle = '#ff8459';
            fillRoundRect(ctx, -8.5, -5, 17, 8.5, 3);
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 236, 222, 0.75)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(-4, -4.5);
            ctx.lineTo(-1, 3);
            ctx.moveTo(2, -4.5);
            ctx.lineTo(5, 3);
            ctx.stroke();
            ctx.restore();
          }
        } else {
          // Raw thick striped coral-orange salmon fillet block!
          ctx.fillStyle = '#c44b28';
          fillRoundRect(ctx, -12.5, -4, 25, 12.5, 5);
          ctx.fill();
          const sfGrad = ctx.createLinearGradient(-12, -7, 12, 6);
          sfGrad.addColorStop(0, '#ffa07a');
          sfGrad.addColorStop(0.5, '#ff7347');
          sfGrad.addColorStop(1, '#d94e26');
          ctx.fillStyle = sfGrad;
          fillRoundRect(ctx, -12.5, -7, 25, 12.5, 5);
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 240, 230, 0.72)';
          ctx.lineWidth = 1.7;
          ctx.beginPath();
          ctx.moveTo(-7, -6);
          ctx.lineTo(-3, 4.5);
          ctx.moveTo(0, -6);
          ctx.lineTo(4, 4.5);
          ctx.moveTo(7, -6);
          ctx.lineTo(10, 2.5);
          ctx.stroke();
        }
      } else if (ing === 'rice') {
        // Fluffy 3D white steamed rice mound / onigiri!
        ctx.fillStyle = '#d9d1c5';
        ctx.beginPath();
        ctx.ellipse(0, 3.5, 12.5, 8.2, 0, 0, Math.PI * 2);
        ctx.fill();
        const rGrad = ctx.createRadialGradient(-4, -5, 1.5, 0, 0, 13.5);
        rGrad.addColorStop(0, '#ffffff');
        rGrad.addColorStop(0.7, '#f7f4ee');
        rGrad.addColorStop(1, '#dfd7ca');
        ctx.fillStyle = rGrad;
        ctx.beginPath();
        ctx.arc(0, 1.5, 12, Math.PI, 0);
        ctx.ellipse(0, 1.5, 12, 5.5, 0, 0, Math.PI);
        ctx.closePath();
        ctx.fill();
        // Cute tiny nori wrap on bottom
        ctx.fillStyle = '#243628';
        fillRoundRect(ctx, -4.5, 1.5, 9, 5.8, 1.8);
        ctx.fill();
      } else if (ing === 'egg') {
        if (state === 'cooked') {
          // Iconic 3D glossy sunny-side-up fried egg!
          ctx.fillStyle = '#e0d8c8';
          ctx.beginPath();
          ctx.ellipse(0, 3, 13.5, 9.5, 0.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fffef9';
          ctx.beginPath();
          ctx.ellipse(0, 1, 13.5, 9.5, 0.1, 0, Math.PI * 2);
          ctx.fill();
          const yGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0.5, 6.2);
          yGrad.addColorStop(0, '#ffe866');
          yGrad.addColorStop(0.55, '#ffb71c');
          yGrad.addColorStop(1, '#d97a08');
          ctx.fillStyle = yGrad;
          ctx.beginPath();
          ctx.arc(0.5, 0.5, 5.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
          ctx.beginPath();
          ctx.ellipse(-1.6, -1.6, 2.0, 1.1, -0.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (state === 'chopped') {
          // Cracked whisked golden egg liquid ready for pan/pot!
          ctx.fillStyle = '#fff6d6';
          ctx.beginPath();
          ctx.ellipse(0, 1.5, 11.5, 8.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ffcb38';
          ctx.beginPath();
          ctx.ellipse(0, 1, 8.5, 5.8, -0.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#ff9d14';
          ctx.beginPath();
          ctx.arc(1, 0.5, 3.6, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Smooth 3D cream-amber egg!
          const eGrad = ctx.createRadialGradient(-3.5, -4, 1.5, 0, 1, 12.5);
          eGrad.addColorStop(0, '#fff9ee');
          eGrad.addColorStop(0.55, '#f2d3aa');
          eGrad.addColorStop(1, '#c79862');
          ctx.fillStyle = eGrad;
          ctx.beginPath();
          ctx.ellipse(0, 1, 9.2, 11.5, 0.15, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.beginPath();
          ctx.ellipse(-3, -3.5, 2.4, 1.4, -0.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    _drawProgressBar(ctx, cx, cy, ratio, color) {
      const r = Math.max(0, Math.min(1, ratio));
      const w = 46;
      const h = 7.5;
      ctx.save();
      ctx.fillStyle = 'rgba(20, 14, 10, 0.82)';
      fillRoundRect(ctx, cx - w / 2 - 1.5, cy - h / 2 - 1.5, w + 3, h + 3, 3.5);
      ctx.fill();
      if (r > 0) {
        ctx.fillStyle = color;
        fillRoundRect(ctx, cx - w / 2, cy - h / 2, Math.max(3, w * r), h, 2.5);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.30)';
        ctx.fillRect(cx - w / 2 + 1, cy - h / 2 + 1, Math.max(1, w * r - 2), 2);
      }
      ctx.restore();
    }

    _drawTinyBadge(ctx, x, y, text, bg) {
      ctx.save();
      ctx.fillStyle = 'rgba(20, 12, 6, 0.35)';
      ctx.beginPath();
      ctx.arc(x, y + 2, 9.2, 0, Math.PI * 2);
      ctx.fill();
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

    _drawHeldItem(ctx, heldItem, hx, hy, t) {
      if (!heldItem) return;
      if (heldItem.kind === 'plate') {
        this._drawPlate(ctx, heldItem, hx, hy, 0.90);
      } else if (heldItem.kind === 'food') {
        this._drawIngredientArt(ctx, heldItem.ingredient, heldItem.state, hx, hy, 0.94);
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

    _drawChef(ctx, chef, heldItem, isControlled, t) {
      const av = this.avatars?.[chef.color] || (chef.color === 1 ? 'eggplant' : 'calf');
      if (av === 'calf') {
        this._drawHighlandCalfChef(ctx, chef, heldItem, isControlled, t);
      } else if (av === 'maltese') {
        this._drawMalteseChef(ctx, chef, heldItem, isControlled, t);
      } else if (av === 'retriever') {
        this._drawRetrieverChef(ctx, chef, heldItem, isControlled, t);
      } else {
        this._drawEggplantChef(ctx, chef, heldItem, isControlled, t);
      }
    }

    _drawEggplantChef(ctx, chef, heldItem, isControlled, t) {
      const isRed = chef.color === 1;
      const ringColor = isRed ? 'rgba(232, 82, 60, 0.85)' : 'rgba(45, 147, 224, 0.85)';
      const fx = Number.isFinite(chef.facingX) ? chef.facingX : 0;
      const fy = Number.isFinite(chef.facingY) ? chef.facingY : 1;
      const bob = chef.moving ? Math.abs(Math.sin(chef.walkPhase)) * 4.2 : Math.sin(t * 3 + chef.color) * 0.9;
      const stepStride = chef.moving ? Math.sin(chef.walkPhase) * 4.5 : 0;
      const facingUp = fy < -0.35;

      const hx = fx * 22;
      const hy = fy * 13 - 5;

      ctx.save();
      ctx.translate(chef.x, chef.y);

      // 1. Soft Ground Contact Shadow
      ctx.fillStyle = 'rgba(35, 20, 8, 0.30)';
      ctx.beginPath();
      ctx.ellipse(0, 16, 19.5, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Active controlled luminous underfoot ring
      if (isControlled) {
        const pulse = 1 + Math.sin(t * 6) * 0.05;
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(0, 15.5, 23 * pulse, 11.4 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // If facing UP, draw held item cleanly behind the eggplant body
      if (heldItem && facingUp) {
        this._drawHeldItem(ctx, heldItem, hx, hy - bob, t);
      }

      // 2. Cute Waddling Jellycat Corduroy Plush Feet
      for (const [side, offset] of [[-1, stepStride * 0.55], [1, -stepStride * 0.55]]) {
        const lx = side * 6.5;
        const ly = 13.5 + offset;
        ctx.fillStyle = '#4f352a';
        ctx.beginPath();
        ctx.ellipse(lx, ly, 4.8, 3.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 224, 200, 0.25)';
        ctx.beginPath();
        ctx.ellipse(lx - 1, ly - 1.1, 2.0, 1.0, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Apply bouncy waddle motion
      ctx.translate(0, -bob);

      // 3. Plump Pear/Teardrop Plush Lavender-Plum Eggplant Body!
      const bodyPath = () => {
        ctx.beginPath();
        ctx.moveTo(0, -29);
        ctx.bezierCurveTo(9.5, -28.5, 13.5, -16, 16.2, -3);
        ctx.bezierCurveTo(18.2, 6.8, 12.2, 13.5, 0, 13.5);
        ctx.bezierCurveTo(-12.2, 13.5, -18.2, 6.8, -16.2, -3);
        ctx.bezierCurveTo(-13.5, -16, -9.5, -28.5, 0, -29);
        ctx.closePath();
      };

      const bodyGrad = ctx.createRadialGradient(-5.5, -15, 2.5, 0, -5, 26);
      bodyGrad.addColorStop(0, '#ba9acc');
      bodyGrad.addColorStop(0.50, '#8d6ca2');
      bodyGrad.addColorStop(1, '#5d3e72');
      ctx.fillStyle = bodyGrad;
      bodyPath();
      ctx.fill();

      // Soft plush velvet highlight sheen on upper-left cheek & warm shadow at plump base
      ctx.save();
      bodyPath();
      ctx.clip();
      ctx.fillStyle = 'rgba(248, 232, 255, 0.22)';
      ctx.beginPath();
      ctx.ellipse(-7, -13, 5.5, 11.5, 0.20, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(54, 28, 70, 0.16)';
      ctx.beginPath();
      ctx.ellipse(3, 11.5, 15, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Soft velvety outer outline around eggplant body
      ctx.strokeStyle = '#4a2e5c';
      ctx.lineWidth = 1.25;
      bodyPath();
      ctx.stroke();

      // 4. ICONIC "乖巧" JELLYCAT FACE (bead eyes, plump plum-berry cheeks, sweet stitched smile!)
      if (!facingUp) {
        const ex = fx * 2.8;
        const ey = fy * 1.5;

        // Signature plump dark-plum/berry blush cheeks right beside the smile!
        ctx.fillStyle = 'rgba(98, 44, 114, 0.62)';
        ctx.beginPath();
        ctx.ellipse(-8.0 + ex * 0.72, -7.8 + ey, 3.8, 2.7, -0.1, 0, Math.PI * 2);
        ctx.ellipse(8.0 + ex * 0.72, -7.8 + ey, 3.8, 2.7, 0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(138, 68, 148, 0.35)';
        ctx.beginPath();
        ctx.ellipse(-8.3 + ex * 0.72, -8.3 + ey, 2.0, 1.3, 0, 0, Math.PI * 2);
        ctx.ellipse(7.7 + ex * 0.72, -8.3 + ey, 2.0, 1.3, 0, 0, Math.PI * 2);
        ctx.fill();

        // Glossy black bead eyes
        ctx.fillStyle = '#1c1121';
        ctx.beginPath();
        ctx.arc(-4.5 + ex, -13.8 + ey, 2.25, 0, Math.PI * 2);
        ctx.arc(4.5 + ex, -13.8 + ey, 2.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        ctx.arc(-5.1 + ex, -14.5 + ey, 0.75, 0, Math.PI * 2);
        ctx.arc(3.9 + ex, -14.5 + ey, 0.75, 0, Math.PI * 2);
        ctx.fill();

        // Sweet tiny stitched "乖巧" U-smile
        ctx.strokeStyle = '#24142b';
        ctx.lineWidth = 1.45;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(ex * 0.85, -9.8 + ey, 3.1, 0.18, Math.PI - 0.18);
        ctx.stroke();
      }

      // 5. Iconic Moss-Green Plush 5-Petal Calyx Cap & Curved Olive Stem!
      // Soft shadow cast by green petals onto purple forehead
      ctx.fillStyle = 'rgba(46, 22, 58, 0.25)';
      ctx.beginPath();
      ctx.ellipse(0, -23.0, 11.8, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // Chunky curved plush olive stem rising slightly to the right
      ctx.strokeStyle = '#4f5c24';
      ctx.lineWidth = 6.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, -29.5);
      ctx.quadraticCurveTo(0.8, -36.5, 4.4, -39.2);
      ctx.stroke();
      ctx.strokeStyle = '#8b9d4c';
      ctx.lineWidth = 4.0;
      ctx.beginPath();
      ctx.moveTo(0, -29.5);
      ctx.quadraticCurveTo(0.8, -36.5, 4.4, -39.2);
      ctx.stroke();
      ctx.strokeStyle = '#b4c76f';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-0.5, -31.5);
      ctx.quadraticCurveTo(0.3, -36.0, 3.5, -38.6);
      ctx.stroke();

      // 5 plush wavy rounded moss-green calyx petals draping down over the top!
      const calyxGrad = ctx.createLinearGradient(-11, -31, 11, -20);
      calyxGrad.addColorStop(0, '#9fb05a');
      calyxGrad.addColorStop(0.55, '#7c8d40');
      calyxGrad.addColorStop(1, '#586629');
      const petals = [
        { x: -9.8, y: -25.0, rx: 3.8, ry: 5.0, rot: 0.48 },
        { x: 9.8, y: -25.0, rx: 3.8, ry: 5.0, rot: -0.48 },
        { x: -4.9, y: -23.4, rx: 3.7, ry: 5.4, rot: 0.18 },
        { x: 4.9, y: -23.4, rx: 3.7, ry: 5.4, rot: -0.18 },
        { x: 0, y: -22.8, rx: 3.8, ry: 5.6, rot: 0 },
      ];
      for (const p of petals) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = calyxGrad;
        ctx.strokeStyle = '#485420';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // Plush top green cap dome uniting petals
      ctx.fillStyle = '#8b9d4c';
      ctx.beginPath();
      ctx.ellipse(0, -28.0, 8.8, 3.8, 0, 0, Math.PI * 2);
      ctx.fill();

      // 6. Cute Tiny Plush Stubby Hands holding items or wiggling cheerfully!
      if (heldItem) {
        if (!facingUp) {
          this._drawHeldItem(ctx, heldItem, hx, hy, t);
        }
        const perpX = -fy * 9.5;
        const perpY = fx * 6.5;
        ctx.fillStyle = '#8b6a9e';
        ctx.strokeStyle = '#4a2e5c';
        ctx.lineWidth = 1.0;
        for (const sign of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(hx * 0.65 + perpX * sign, hy * 0.65 + perpY * sign + 1, 3.7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#856499';
        ctx.strokeStyle = '#4a2e5c';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.arc(-16.2, -0.5 + stepStride * 0.45, 3.6, 0, Math.PI * 2);
        ctx.arc(16.2, -0.5 - stepStride * 0.45, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
    }

    _drawHighlandCalfChef(ctx, chef, heldItem, isControlled, t) {
      const isRed = chef.color === 1;
      const accent = isRed ? '#e8523c' : '#2d93e0';
      const ringColor = isRed ? 'rgba(232, 82, 60, 0.85)' : 'rgba(45, 147, 224, 0.85)';
      const fx = Number.isFinite(chef.facingX) ? chef.facingX : 0;
      const fy = Number.isFinite(chef.facingY) ? chef.facingY : 1;
      const bob = chef.moving ? Math.abs(Math.sin(chef.walkPhase)) * 4.2 : Math.sin(t * 3 + chef.color) * 0.9;
      const stepStride = chef.moving ? Math.sin(chef.walkPhase) * 4.5 : 0;
      const tailWag = Math.sin(t * 7.2 + (chef.moving ? chef.walkPhase * 0.5 : 0)) * 3.8;
      const facingUp = fy < -0.35;

      const hx = fx * 22;
      const hy = fy * 13 - 5;

      ctx.save();
      ctx.translate(chef.x, chef.y);

      // 1. Soft Ground Contact Shadow
      ctx.fillStyle = 'rgba(35, 20, 8, 0.30)';
      ctx.beginPath();
      ctx.ellipse(0, 16, 20, 9.5, 0, 0, Math.PI * 2);
      ctx.fill();

      // Active controlled luminous underfoot ring
      if (isControlled) {
        const pulse = 1 + Math.sin(t * 6) * 0.05;
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(0, 15.5, 23.5 * pulse, 11.5 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // If facing UP, draw held item cleanly behind the calf's head/shoulders
      if (heldItem && facingUp) {
        this._drawHeldItem(ctx, heldItem, hx, hy - bob, t);
      }

      // 2. Tiny Dark Chestnut Cloven Hooves stepping alternately!
      for (const [side, offset] of [[-1, stepStride * 0.55], [1, -stepStride * 0.55]]) {
        const lx = side * 6.8;
        const ly = 13.5 + offset;
        ctx.fillStyle = '#3b2112';
        ctx.beginPath();
        ctx.ellipse(lx, ly, 4.8, 3.6, 0, 0, Math.PI * 2);
        ctx.fill();
        // Cute cloven hoof cleft & shine
        ctx.fillStyle = '#734528';
        ctx.beginPath();
        ctx.ellipse(lx - 1, ly - 1.2, 2.0, 1.0, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#1e1008';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(lx, ly + 0.8);
        ctx.lineTo(lx, ly + 3.4);
        ctx.stroke();
      }

      // Apply bouncy trotting motion
      ctx.translate(0, -bob);

      // Helper: draw wagging fluffy ginger Highland tail
      const drawTail = (tx, ty, dir) => {
        ctx.save();
        ctx.strokeStyle = '#a85a22';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(tx + dir * 7, ty + 2 + tailWag * 0.4, tx + dir * 10, ty - 2 + tailWag);
        ctx.stroke();
        // Fluffy chestnut tail tuft
        ctx.fillStyle = '#8a4216';
        ctx.beginPath();
        ctx.ellipse(tx + dir * 11, ty - 2.5 + tailWag, 3.8, 2.8, dir * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#e08e45';
        ctx.beginPath();
        ctx.arc(tx + dir * 10.5, ty - 3 + tailWag, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };

      // Draw tail behind body when facing front/side
      if (!facingUp) {
        drawTail(fx >= 0 ? -11 : 11, 5, fx >= 0 ? -1 : 1);
      }

      // 3. Chubby Fluffy Ginger-Caramel Calf Torso (pure plush shaggy tummy, no boxy apron!)
      const furGrad = ctx.createRadialGradient(-4, -1, 2, 0, 3, 18);
      furGrad.addColorStop(0, '#f2a85a');
      furGrad.addColorStop(0.55, '#c9702d');
      furGrad.addColorStop(1, '#8c4416');
      ctx.fillStyle = furGrad;
      fillRoundRect(ctx, -14.8, -6.5, 29.6, 20.2, 10.8);
      ctx.fill();
      ctx.strokeStyle = '#6e3410';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Shaggy shoulder & hip fluff tufts
      ctx.fillStyle = '#d47c37';
      ctx.beginPath();
      ctx.arc(-13.8, -0.5, 3.7, 0, Math.PI * 2);
      ctx.arc(13.8, -0.5, 3.7, 0, Math.PI * 2);
      ctx.arc(-12.5, 6.2, 3.2, 0, Math.PI * 2);
      ctx.arc(12.5, 6.2, 3.2, 0, Math.PI * 2);
      ctx.fill();

      // Soft warm cream-apricot fluffy belly patch on front!
      if (!facingUp) {
        const bellyGrad = ctx.createRadialGradient(-2, 3.5, 1, 0, 5.5, 10);
        bellyGrad.addColorStop(0, '#fce0b8');
        bellyGrad.addColorStop(0.7, '#ebb576');
        bellyGrad.addColorStop(1, 'rgba(201, 112, 45, 0)');
        ctx.fillStyle = bellyGrad;
        ctx.beginPath();
        ctx.ellipse(0, 5.2, 9.6, 6.8, 0, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // When facing away, cute tail wags visibly right over the fluffy back!
        drawTail(0, 7, 1);
      }

      // 4. Fluffy Floppy Highland Calf Ears (extending left & right!)
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * 15.5, -17.5);
        ctx.rotate(side * 0.28);
        // Caramel outer ear
        ctx.fillStyle = '#ba6527';
        ctx.strokeStyle = '#6e3410';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(0, 0, 6.8, 4.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Soft warm pink inner ear (front view)
        if (!facingUp) {
          ctx.fillStyle = '#f7baa8';
          ctx.beginPath();
          ctx.ellipse(side * -0.5, 0.6, 4.2, 2.2, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        // Little shaggy ear fluff tuft
        ctx.fillStyle = '#e59449';
        ctx.beginPath();
        ctx.arc(side * -3, -2.5, 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. Adorable Tiny Baby Ivory Curved Horns peeking beside the chef hat!
      for (const side of [-1, 1]) {
        ctx.save();
        const hornGrad = ctx.createLinearGradient(side * 9, -24, side * 16, -34);
        hornGrad.addColorStop(0, '#fff7e3');
        hornGrad.addColorStop(0.65, '#e6d2b0');
        hornGrad.addColorStop(1, '#9c7248');
        ctx.fillStyle = hornGrad;
        ctx.strokeStyle = '#694322';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(side * 7.5, -23.5);
        ctx.quadraticCurveTo(side * 15.5, -26, side * 15.8, -33.2);
        ctx.quadraticCurveTo(side * 12.2, -31.8, side * 10.6, -26.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 6. Chubby 3D Shaggy Ginger Highland Calf Head
      const headGrad = ctx.createRadialGradient(-4.5, -21, 2.5, 0, -16, 16.5);
      headGrad.addColorStop(0, '#f5b368');
      headGrad.addColorStop(0.55, '#cf7632');
      headGrad.addColorStop(1, '#8c4417');
      ctx.fillStyle = headGrad;
      ctx.beginPath();
      ctx.ellipse(0, -16, 14.8, 13.0, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6b3310';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Fluffy shaggy cheek-fur tufts on left & right sides of head!
      ctx.fillStyle = '#cf7632';
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(side * 13.2, -13.5, 3.8, 0, Math.PI * 2);
        ctx.arc(side * 11.8, -9.8, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!facingUp) {
        const ex = fx * 2.8;
        const ey = fy * 1.6;

        // Big sparkling glossy dark calf eyes peeking right under the shaggy bangs!
        ctx.fillStyle = '#24140c';
        ctx.beginPath();
        ctx.arc(-5.8 + ex, -15.5 + ey, 2.6, 0, Math.PI * 2);
        ctx.arc(5.8 + ex, -15.5 + ey, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(-6.6 + ex, -16.4 + ey, 1.05, 0, Math.PI * 2);
        ctx.arc(5.0 + ex, -16.4 + ey, 1.05, 0, Math.PI * 2);
        ctx.fill();

        // Wide Soft Cream-Pink Velvet Calf Snout / Muzzle!
        const sx = ex * 0.7;
        const sy = -9.2 + ey * 0.75;
        const snoutGrad = ctx.createRadialGradient(sx - 3, sy - 2.5, 1.5, sx, sy, 11.5);
        snoutGrad.addColorStop(0, '#ffede2');
        snoutGrad.addColorStop(0.6, '#f6c5b0');
        snoutGrad.addColorStop(1, '#db9e86');
        ctx.fillStyle = snoutGrad;
        ctx.beginPath();
        ctx.ellipse(sx, sy, 10.6, 6.1, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#9c6049';
        ctx.lineWidth = 1.0;
        ctx.stroke();

        // Two adorable slanted oval nostrils
        ctx.fillStyle = '#6b3624';
        ctx.beginPath();
        ctx.ellipse(sx - 4.0, sy - 0.8, 1.85, 1.25, -0.35, 0, Math.PI * 2);
        ctx.ellipse(sx + 4.0, sy - 0.8, 1.85, 1.25, 0.35, 0, Math.PI * 2);
        ctx.fill();

        // Sweet tiny calf smile
        ctx.strokeStyle = '#753d29';
        ctx.lineWidth = 1.25;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(sx, sy + 1.2, 2.6, 0.18, Math.PI - 0.18);
        ctx.stroke();

        // Soft rosy cheek blush beside muzzle
        ctx.fillStyle = 'rgba(255, 128, 120, 0.42)';
        ctx.beginPath();
        ctx.ellipse(-10.5 + ex * 0.5, -11.5 + ey * 0.6, 2.5, 1.6, 0, 0, Math.PI * 2);
        ctx.ellipse(10.5 + ex * 0.5, -11.5 + ey * 0.6, 2.5, 1.6, 0, 0, Math.PI * 2);
        ctx.fill();

        // SIGNATURE HIGHLAND CALF FLUFFY SHAGGY FORELOCK BANGS (蓬松高地牛刘海!)
        ctx.fillStyle = 'rgba(72, 30, 8, 0.24)';
        ctx.beginPath();
        ctx.ellipse(0, -18.8, 12.2, 4.2, 0, 0, Math.PI * 2);
        ctx.fill();

        const locks = [
          { x: -9.5, y: -22.2, r: 4.5, col: '#c76d29' },
          { x: 9.5, y: -22.2, r: 4.5, col: '#c76d29' },
          { x: -4.8, y: -21.2, r: 5.0, col: '#e8984c' },
          { x: 4.8, y: -21.2, r: 5.0, col: '#e08b3f' },
          { x: 0, y: -20.5, r: 5.4, col: '#f2ac60' },
        ];
        for (const lk of locks) {
          ctx.fillStyle = lk.col;
          ctx.beginPath();
          ctx.ellipse(lk.x, lk.y, lk.r * 0.92, lk.r * 1.15, (lk.x * 0.03), 0, Math.PI * 2);
          ctx.fill();
        }
        // Extra swoopy golden highlight wisps on bangs
        ctx.strokeStyle = '#ffcf8a';
        ctx.lineWidth = 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-4, -24.5);
        ctx.quadraticCurveTo(-5.5, -20.5, -2.5, -17.5);
        ctx.moveTo(1, -24.5);
        ctx.quadraticCurveTo(0, -20, 2.2, -17.2);
        ctx.stroke();
      } else {
        // Back of fluffy shaggy Highland head
        ctx.fillStyle = '#e08e44';
        for (const [bx, by, br] of [[-7, -21, 4.5], [0, -22.5, 5.2], [7, -21, 4.5], [-4, -15, 4.6], [4, -15, 4.6]]) {
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 7. Cute Mini White Chef Toque Hat with Blue Ribbon perched between the baby horns!
      const hatGrad = ctx.createLinearGradient(-9, -39, 9, -25);
      hatGrad.addColorStop(0, '#ffffff');
      hatGrad.addColorStop(0.65, '#f7f3ec');
      hatGrad.addColorStop(1, '#d8d0c3');
      ctx.fillStyle = hatGrad;
      ctx.beginPath();
      ctx.arc(-4.8, -33, 5.6, 0, Math.PI * 2);
      ctx.arc(4.8, -33, 5.6, 0, Math.PI * 2);
      ctx.arc(0, -35.8, 6.8, 0, Math.PI * 2);
      ctx.fill();
      fillRoundRect(ctx, -8.8, -32.2, 17.6, 6.4, 2.2);
      ctx.fill();
      // Subtle chef hat pleats
      ctx.strokeStyle = 'rgba(148, 136, 120, 0.35)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(-3, -37);
      ctx.lineTo(-3, -29.5);
      ctx.moveTo(3, -37);
      ctx.lineTo(3, -29.5);
      ctx.stroke();
      // Blue chef ribbon band
      ctx.fillStyle = accent;
      ctx.fillRect(-8.8, -28.4, 17.6, 3.2);
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.fillRect(-8.8, -28.4, 8.5, 1.2);

      // 8. Cute Fluffy Calf Forelegs/Hooves holding items or swinging happily!
      if (heldItem) {
        if (!facingUp) {
          this._drawHeldItem(ctx, heldItem, hx, hy, t);
        }
        const perpX = -fy * 9.5;
        const perpY = fx * 6.5;
        for (const sign of [-1, 1]) {
          const px = hx * 0.65 + perpX * sign;
          const py = hy * 0.65 + perpY * sign + 1;
          ctx.fillStyle = '#cf7632';
          ctx.beginPath();
          ctx.arc(px, py, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#3b2112';
          ctx.beginPath();
          ctx.arc(px + fx * 1.4, py + fy * 1.0 + 0.8, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        for (const [side, offset] of [[-1, stepStride * 0.45], [1, -stepStride * 0.45]]) {
          ctx.fillStyle = '#cf7632';
          ctx.beginPath();
          ctx.arc(side * 15, 0 + offset, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#3b2112';
          ctx.beginPath();
          ctx.arc(side * 15.2, 1.8 + offset, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    // 线条小狗 · 小白狗 (Maltese) — bold hand-drawn ink outline, snow-white marshmallow body,
    // perky bear ears, happy open-tongue 'w' smile, rosy paws & wagging white tail!
    _drawMalteseChef(ctx, chef, heldItem, isControlled, t) {
      const isRed = chef.color === 1;
      const ringColor = isRed ? 'rgba(232, 82, 60, 0.85)' : 'rgba(45, 147, 224, 0.85)';
      const fx = Number.isFinite(chef.facingX) ? chef.facingX : 0;
      const fy = Number.isFinite(chef.facingY) ? chef.facingY : 1;
      const bob = chef.moving ? Math.abs(Math.sin(chef.walkPhase)) * 4.5 : Math.sin(t * 3.4 + chef.color) * 1.0;
      const stepStride = chef.moving ? Math.sin(chef.walkPhase) * 4.8 : 0;
      const tailWag = Math.sin(t * 9.0 + (chef.moving ? chef.walkPhase * 0.6 : 0)) * 3.6;
      const facingUp = fy < -0.35;

      const hx = fx * 22;
      const hy = fy * 13 - 5;
      const ink = '#231f20';

      ctx.save();
      ctx.translate(chef.x, chef.y);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 1. Soft Ground Contact Shadow
      ctx.fillStyle = 'rgba(35, 20, 8, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 16, 19, 9.2, 0, 0, Math.PI * 2);
      ctx.fill();

      if (isControlled) {
        const pulse = 1 + Math.sin(t * 6) * 0.05;
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(0, 15.5, 23 * pulse, 11.4 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (heldItem && facingUp) {
        this._drawHeldItem(ctx, heldItem, hx, hy - bob, t);
      }

      // 2. Cute Stubby White Marshmallow Feet with bold ink outline
      for (const [side, offset] of [[-1, stepStride * 0.55], [1, -stepStride * 0.55]]) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(side * 6.8, 12.8 + offset, 4.8, 3.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.translate(0, -bob);

      // Helper: tiny wagging white tail
      const drawWhiteTail = (tx, ty, dir) => {
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(tx + dir * 7, ty - 2 + tailWag * 0.6, tx + dir * 9.5, ty - 5 + tailWag);
        ctx.quadraticCurveTo(tx + dir * 7.5, ty + 3 + tailWag * 0.4, tx, ty + 3.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };

      if (!facingUp) {
        drawWhiteTail(fx >= 0 ? -12.5 : 12.5, 5.5, fx >= 0 ? -1 : 1);
      }

      // 3. Iconic Chubby Snow-White Maltese Body + Perky Round Bear Ears!
      const bodyGrad = ctx.createRadialGradient(-4, -18, 2, 0, -6, 28);
      bodyGrad.addColorStop(0, '#ffffff');
      bodyGrad.addColorStop(0.78, '#fcfbfc');
      bodyGrad.addColorStop(1, '#eae7ec');

      // Perky little round ears (drawn as part of classic Maltese silhouette!)
      for (const side of [-1, 1]) {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.ellipse(side * 10.6, -25.8, 4.6, 4.4, side * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Smooth seamless chubby marshmallow puppy body
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.35;
      ctx.beginPath();
      ctx.moveTo(0, -27.5);
      ctx.bezierCurveTo(10.5, -27.5, 14.5, -21, 13.8, -12.5);
      ctx.bezierCurveTo(16.2, -5.5, 17.0, 5.5, 13.2, 11.2);
      ctx.bezierCurveTo(9.2, 14.2, -9.2, 14.2, -13.2, 11.2);
      ctx.bezierCurveTo(-17.0, 5.5, -16.2, -5.5, -13.8, -12.5);
      ctx.bezierCurveTo(-14.5, -21, -10.5, -27.5, 0, -27.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Seamless white bridge erasing inner ear overlap lines (pure 线条小狗 look!)
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(-7.8, -23.5, 4.2, 3.2, 0.3, 0, Math.PI * 2);
      ctx.ellipse(7.8, -23.5, 4.2, 3.2, -0.3, 0, Math.PI * 2);
      ctx.fill();

      if (facingUp) {
        drawWhiteTail(0, 6.5, 1);
      }

      // 4. Iconic Happy 线条小狗 Face (tiny dot eyes, 'w' smile, cute pink tongue!)
      if (!facingUp) {
        const ex = fx * 2.8;
        const ey = fy * 1.6;

        // Soft rosy cheek blushes
        ctx.fillStyle = 'rgba(255, 142, 152, 0.42)';
        ctx.beginPath();
        ctx.ellipse(-8.2 + ex * 0.7, -14.2 + ey, 2.8, 1.8, 0, 0, Math.PI * 2);
        ctx.ellipse(8.2 + ex * 0.7, -14.2 + ey, 2.8, 1.8, 0, 0, Math.PI * 2);
        ctx.fill();

        // Tiny crisp black dot eyes
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(-4.6 + ex, -17.5 + ey, 1.7, 0, Math.PI * 2);
        ctx.arc(4.6 + ex, -17.5 + ey, 1.7, 0, Math.PI * 2);
        ctx.fill();

        // Tiny black dot nose
        ctx.beginPath();
        ctx.ellipse(ex * 0.9, -15.6 + ey, 1.65, 1.2, 0, 0, Math.PI * 2);
        ctx.fill();

        // Happy little open coral-pink tongue (just like the joyful Maltese in the photo!)
        ctx.fillStyle = '#f26d78';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(ex * 0.9, -11.3 + ey, 2.4, 3.0, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Crisp 'w' muzzle smile right over top of tongue
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-4.2 + ex * 0.9, -14.8 + ey, 8.4, 2.5);
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.7;
        ctx.beginPath();
        ctx.arc(-2.0 + ex * 0.9, -14.0 + ey, 2.0, 0.15, Math.PI - 0.1);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(2.0 + ex * 0.9, -14.0 + ey, 2.0, 0.1, Math.PI - 0.15);
        ctx.stroke();
      }

      // 5. Cute Stubby White Arms / Paws (holding items or cheering playfully!)
      if (heldItem) {
        if (!facingUp) {
          this._drawHeldItem(ctx, heldItem, hx, hy, t);
        }
        const perpX = -fy * 9.5;
        const perpY = fx * 6.5;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.0;
        for (const sign of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(hx * 0.65 + perpX * sign, hy * 0.65 + perpY * sign + 1, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.1;
        for (const [side, offset] of [[-1, stepStride * 0.45], [1, -stepStride * 0.45]]) {
          ctx.save();
          ctx.translate(side * 16.0, -3.5 + offset);
          ctx.rotate(side * -0.45);
          ctx.beginPath();
          ctx.ellipse(0, 0, 4.4, 3.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          // Tiny subtle coral-pink paw heart blush!
          ctx.fillStyle = 'rgba(255, 134, 138, 0.55)';
          ctx.beginPath();
          ctx.arc(side * 1.4, 0, 1.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      ctx.restore();
    }

    // 线条小狗 · 小棕狗 / 小金毛 (Golden Retriever) — bold hand-drawn ink outline, warm honey-tan
    // chubby body, floppy teardrop side ears, cute coral-red collar band & gentle sweet smile!
    _drawRetrieverChef(ctx, chef, heldItem, isControlled, t) {
      const isRed = chef.color === 1;
      const ringColor = isRed ? 'rgba(232, 82, 60, 0.85)' : 'rgba(45, 147, 224, 0.85)';
      const fx = Number.isFinite(chef.facingX) ? chef.facingX : 0;
      const fy = Number.isFinite(chef.facingY) ? chef.facingY : 1;
      const bob = chef.moving ? Math.abs(Math.sin(chef.walkPhase)) * 4.2 : Math.sin(t * 3.1 + chef.color) * 0.9;
      const stepStride = chef.moving ? Math.sin(chef.walkPhase) * 4.5 : 0;
      const tailWag = Math.sin(t * 8.2 + (chef.moving ? chef.walkPhase * 0.55 : 0)) * 3.5;
      const facingUp = fy < -0.35;

      const hx = fx * 22;
      const hy = fy * 13 - 5;
      const ink = '#231f20';

      ctx.save();
      ctx.translate(chef.x, chef.y);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      // 1. Soft Ground Contact Shadow
      ctx.fillStyle = 'rgba(35, 20, 8, 0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 16, 19.5, 9.4, 0, 0, Math.PI * 2);
      ctx.fill();

      if (isControlled) {
        const pulse = 1 + Math.sin(t * 6) * 0.05;
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.ellipse(0, 15.5, 23 * pulse, 11.4 * pulse, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (heldItem && facingUp) {
        this._drawHeldItem(ctx, heldItem, hx, hy - bob, t);
      }

      // 2. Cute Chubby Honey-Tan Feet with bold ink outline
      for (const [side, offset] of [[-1, stepStride * 0.55], [1, -stepStride * 0.55]]) {
        ctx.fillStyle = '#e5be7e';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(side * 6.8, 12.8 + offset, 4.9, 3.6, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.translate(0, -bob);

      // Helper: wagging little tan puppy tail
      const drawTanTail = (tx, ty, dir) => {
        ctx.save();
        ctx.fillStyle = '#e5be7e';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.1;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.quadraticCurveTo(tx + dir * 7.5, ty + 1 + tailWag * 0.5, tx + dir * 10, ty - 3.5 + tailWag);
        ctx.quadraticCurveTo(tx + dir * 7.5, ty + 4.5 + tailWag * 0.4, tx, ty + 4);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      };

      if (!facingUp) {
        drawTanTail(fx >= 0 ? -13 : 13, 5.5, fx >= 0 ? -1 : 1);
      }

      // 3. Chubby Warm Honey-Tan / Light Caramel Retriever Body
      const bodyGrad = ctx.createRadialGradient(-4.5, -18, 2.5, 0, -5, 28);
      bodyGrad.addColorStop(0, '#f3d7a0');
      bodyGrad.addColorStop(0.55, '#e3bc7a');
      bodyGrad.addColorStop(1, '#c99b56');

      const bodyPath = () => {
        ctx.beginPath();
        ctx.moveTo(0, -29);
        ctx.bezierCurveTo(11.5, -29, 15.2, -21, 14.2, -11.5);
        ctx.bezierCurveTo(16.8, -4, 17.5, 6.2, 13.5, 11.6);
        ctx.bezierCurveTo(9.5, 14.4, -9.5, 14.4, -13.5, 11.6);
        ctx.bezierCurveTo(-17.5, 6.2, -16.8, -4, -14.2, -11.5);
        ctx.bezierCurveTo(-15.2, -21, -11.5, -29, 0, -29);
        ctx.closePath();
      };

      ctx.fillStyle = bodyGrad;
      bodyPath();
      ctx.fill();

      // Cute Coral-Red Collar Band curved gently around the neck (exact match to photo!)
      ctx.save();
      bodyPath();
      ctx.clip();
      ctx.strokeStyle = '#f26d63';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(0, -17.5, 16.5, 0.35, Math.PI - 0.35);
      ctx.stroke();
      ctx.restore();

      // Bold hand-drawn charcoal ink body outline
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2.35;
      bodyPath();
      ctx.stroke();

      // 4. Iconic Floppy Teardrop Retriever Side Ears draping smoothly over sides of head!
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(side * 12.8, -16.8);
        ctx.rotate(side * -0.18);
        ctx.fillStyle = '#dfb570';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.25;
        ctx.beginPath();
        ctx.ellipse(0, 0, 4.4, 7.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Smooth inner ear join blend at top
        ctx.fillStyle = '#e3bc7a';
        ctx.beginPath();
        ctx.arc(side * -1.4, -4.5, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (facingUp) {
        drawTanTail(0, 6.5, 1);
      }

      // 5. Sweet Gentle Retriever Face (tiny dot eyes, dark dot nose, calm 'w' smile!)
      if (!facingUp) {
        const ex = fx * 2.8;
        const ey = fy * 1.5;

        // Subtle warm apricot blush cheeks
        ctx.fillStyle = 'rgba(242, 134, 114, 0.34)';
        ctx.beginPath();
        ctx.ellipse(-7.8 + ex * 0.7, -14.2 + ey, 2.6, 1.7, 0, 0, Math.PI * 2);
        ctx.ellipse(7.8 + ex * 0.7, -14.2 + ey, 2.6, 1.7, 0, 0, Math.PI * 2);
        ctx.fill();

        // Tiny dark dot eyes
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.arc(-4.6 + ex, -18.0 + ey, 1.7, 0, Math.PI * 2);
        ctx.arc(4.6 + ex, -18.0 + ey, 1.7, 0, Math.PI * 2);
        ctx.fill();

        // Tiny dark button nose
        ctx.beginPath();
        ctx.ellipse(ex * 0.95, -16.0 + ey, 1.8, 1.3, 0, 0, Math.PI * 2);
        ctx.fill();

        // Calm gentle sweet 'w' smile
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.arc(-2.1 + ex * 0.95, -14.3 + ey, 2.1, 0.15, Math.PI - 0.12);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(2.1 + ex * 0.95, -14.3 + ey, 2.1, 0.12, Math.PI - 0.15);
        ctx.stroke();
      }

      // 6. Cute Chubby Tan Front Paws (gripping held items or resting gently!)
      if (heldItem) {
        if (!facingUp) {
          this._drawHeldItem(ctx, heldItem, hx, hy, t);
        }
        const perpX = -fy * 9.5;
        const perpY = fx * 6.5;
        ctx.fillStyle = '#e5be7e';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.0;
        for (const sign of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(hx * 0.65 + perpX * sign, hy * 0.65 + perpY * sign + 1, 3.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#e5be7e';
        ctx.strokeStyle = ink;
        ctx.lineWidth = 2.1;
        for (const [side, offset] of [[-1, stepStride * 0.4], [1, -stepStride * 0.4]]) {
          ctx.beginPath();
          ctx.ellipse(side * 15.2, -1.0 + offset, 3.8, 3.2, side * 0.25, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      ctx.restore();
    }

    _drawChefBadge(ctx, chef, isControlled, t) {
      const isRed = chef.color === 1;
      const accent = isRed ? '#e8523c' : '#2d93e0';
      const bob = chef.moving ? Math.abs(Math.sin(chef.walkPhase)) * 4.2 : Math.sin(t * 3 + chef.color) * 0.9;
      const avId = this.avatars?.[chef.color] || (isRed ? 'eggplant' : 'calf');
      const avFallback = (KC.AVATARS && KC.AVATARS[avId]?.name) || (isRed ? '乖巧茄子' : '高地小牛');
      const label = (isControlled ? '▼ ' : '') + (this.names[chef.color] || avFallback);

      ctx.save();
      ctx.translate(chef.x, chef.y - bob);
      ctx.font = 'bold 10.5px sans-serif';
      const tw = ctx.measureText(label).width + 11;
      ctx.fillStyle = 'rgba(20, 12, 6, 0.32)';
      fillRoundRect(ctx, -tw / 2, -56, tw, 15.5, 7.5);
      ctx.fill();
      ctx.fillStyle = isControlled ? accent : 'rgba(26, 20, 16, 0.80)';
      fillRoundRect(ctx, -tw / 2, -57.5, tw, 15.5, 7.5);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, -49.5);
      ctx.restore();
    }
  }

  global.KitchenGame = KitchenGame;
})(window);
