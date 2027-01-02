'use strict';

(function attachFirewaterGame(global) {
  const { WORLD_W, WORLD_H, CHAR_W, CHAR_H, LEVELS } = global.FirewaterLevels;

  const MOVE_SPEED = 225;
  const GRAVITY = 1280;
  const JUMP_VY = -515;
  const MAX_FALL = 640;
  const COYOTE_SEC = 0.095;
  const JUMP_BUF_SEC = 0.11;
  const SYNC_INTERVAL_MS = 45;

  function aabbOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function createChar(spawn, color) {
    return {
      color,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      w: CHAR_W,
      h: CHAR_H,
      facing: 1,
      onGround: false,
      coyote: 0,
      jumpBuf: 0,
      atDoor: false,
      ridingMoverId: null,
      // Smooth remote interpolation targets
      targetX: spawn.x,
      targetY: spawn.y,
      targetVx: 0,
      targetVy: 0,
      hasRemote: false,
    };
  }

  class FirewaterGame {
    constructor(canvas, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.sound = options.sound || null;
      this.onSyncState = options.onSyncState || (() => {});
      this.onCollectGem = options.onCollectGem || (() => {});
      this.onToggleLever = options.onToggleLever || (() => {});
      this.onDeath = options.onDeath || (() => {});
      this.onSoloCleared = options.onSoloCleared || (() => {});

      this.width = 0;
      this.height = 0;
      this.dpr = Math.min(global.devicePixelRatio || 1, 2.5);

      this.active = false;
      this.soloMode = false;
      this.soloControlColor = 1; // 1 = Fireboy, 2 = Watergirl
      this.selfColor = 1;
      this.levelIndex = 0;
      this.level = LEVELS[0];
      this.levelStatus = 'playing'; // 'playing' | 'cleared'
      this.names = { 1: '火娃', 2: '冰娃' };

      this.chars = {
        1: createChar(this.level.fireSpawn, 1),
        2: createChar(this.level.waterSpawn, 2),
      };
      this.movers = [];
      this.crates = [];
      this.collectedGems = new Set();
      this.levers = {};
      this.buttonStates = {};
      this.leverCooldowns = {};
      this.portalCooldowns = {};
      this.springBounceAt = {};
      this.conveyorOffsets = {};
      this._lastWindSfxAt = 0;
      this.particles = [];

      this.input = { left: false, right: false, jump: false };
      this._jumpPressedEdge = false;
      this._deathReported = false;
      this._soloClearedNotified = false;
      this._celebration = null;
      this._lastSyncAt = 0;
      this._lastFrameAt = 0;
      this._rafId = null;
      this._resizeRaf = null;
      this._bgCache = null;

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
        // Use clientWidth/clientHeight so CSS 90deg landscape rotation preserves exact local dimensions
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

        let reservedHeight = isImmersive ? 0 : 2;
        if (!isImmersive) {
          for (const child of stage.children) {
            if (child === parent || child.classList.contains('hidden')) continue;
            const pos = global.getComputedStyle ? global.getComputedStyle(child).position : 'static';
            if (pos === 'absolute' || pos === 'fixed') continue;
            reservedHeight += child.offsetHeight + 8;
          }
        }

        const aspect = WORLD_W / WORLD_H; // 1.6
        const availW = isRotated ? stageW : Math.min(stageW, global.innerWidth);
        const availH = isRotated ? stageH : Math.min(stageH, global.innerHeight);
        const maxW = isImmersive ? availW : Math.min(stageW, 1480);
        const maxH = isImmersive
          ? availH
          : Math.max(180, Math.min(stageH - reservedHeight, 920));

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
      this.input.left = false;
      this.input.right = false;
      this.input.jump = false;
      this._jumpPressedEdge = false;
    }

    setInput(action, pressed) {
      if (action === 'jump' && pressed && !this.input.jump) {
        this._jumpPressedEdge = true;
      }
      if (action in this.input) {
        this.input[action] = Boolean(pressed);
      }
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

    loadLevel(levelIndex, fwState = null, { resetChars = true } = {}) {
      const idx = Math.max(0, Math.min(LEVELS.length - 1, Number(levelIndex) || 0));
      const changedLevel = idx !== this.levelIndex;
      const prevStatus = this.levelStatus;
      this.levelIndex = idx;
      this.level = LEVELS[idx];
      this.levelStatus = fwState ? fwState.levelStatus || 'playing' : 'playing';

      this.collectedGems = new Set(fwState && Array.isArray(fwState.collectedGems) ? fwState.collectedGems : []);
      this.levers = fwState && fwState.levers ? { ...fwState.levers } : {};
      this._deathReported = false;
      this._soloClearedNotified = false;
      this.leverCooldowns = {};
      this.portalCooldowns = {};
      this.springBounceAt = {};
      this.conveyorOffsets = {};

      if (this.levelStatus === 'cleared' && prevStatus !== 'cleared') {
        this.triggerClearCelebration();
      } else if (this.levelStatus !== 'cleared') {
        this._celebration = null;
      }

      if (resetChars || changedLevel || this.movers.length === 0) {
        this.chars = {
          1: createChar(this.level.fireSpawn, 1),
          2: createChar(this.level.waterSpawn, 2),
        };
        this.movers = this.level.movers.map((m) => ({
          ...m,
          x: m.restX,
          y: m.restY,
          dx: 0,
          dy: 0,
          _phase: 0,
        }));
        this.crates = this.level.crates.map((c) => {
          const saved = fwState && fwState.crates && fwState.crates[c.id];
          return {
            ...c,
            x: saved ? saved.x : c.x,
            y: saved ? saved.y : c.y,
            vy: 0,
          };
        });
        this.particles = [];
        this._bgCache = null;
        if (this.width > 0) this._buildBackgroundCache();
      } else if (fwState && fwState.crates) {
        for (const crate of this.crates) {
          const saved = fwState.crates[crate.id];
          if (saved) {
            crate.x = saved.x;
            crate.y = saved.y;
          }
        }
      }
    }

    applyServerMeta({ selfColor, names, firewaterState, resetChars = false }) {
      if (selfColor) this.selfColor = selfColor;
      if (names) this.names = { ...this.names, ...names };
      if (firewaterState) {
        const needsReset = resetChars || firewaterState.levelIndex !== this.levelIndex;
        this.loadLevel(firewaterState.levelIndex, firewaterState, { resetChars: needsReset });
      }
    }

    applyServerEvent(msg) {
      if (!msg || !msg.firewater) return;
      this.collectedGems = new Set(msg.firewater.collectedGems || []);
      this.levers = { ...(msg.firewater.levers || {}) };
      if (msg.kind === 'gem' && this.sound) {
        this.sound.playGem();
      } else if (msg.kind === 'lever' && this.sound) {
        this.sound.playLever();
      }
    }

    applyPeerUpdate(msg) {
      if (!msg || this.soloMode) return;
      const peerColor = msg.color === 1 ? 1 : 2;
      if (peerColor === this.selfColor) return;
      const ch = this.chars[peerColor];
      if (!ch) return;

      ch.targetX = msg.x;
      ch.targetY = msg.y;
      ch.targetVx = msg.vx || 0;
      ch.targetVy = msg.vy || 0;
      ch.facing = msg.facing || 1;
      ch.onGround = Boolean(msg.onGround);
      ch.atDoor = Boolean(msg.atDoor);
      if (!ch.hasRemote) {
        ch.x = msg.x;
        ch.y = msg.y;
        ch.hasRemote = true;
      }

      if (msg.crates && typeof msg.crates === 'object') {
        for (const crate of this.crates) {
          const remoteCrate = msg.crates[crate.id];
          if (remoteCrate) {
            crate.x += (remoteCrate.x - crate.x) * 0.65;
            crate.y += (remoteCrate.y - crate.y) * 0.65;
          }
        }
      }
    }

    triggerClearCelebration() {
      const now = performance.now();
      this._celebration = {
        start: now,
        burstsDone: 0,
      };
      this.clearInputs();
      this.chars[1].atDoor = true;
      this.chars[2].atDoor = true;
      // Snap celebratory sparkles right out of both doors
      const fd = this.level.fireDoor;
      const wd = this.level.waterDoor;
      this._spawnParticles(fd.x + fd.w / 2, fd.y + 18, '#ff8e3c', 26, 220);
      this._spawnParticles(wd.x + wd.w / 2, wd.y + 18, '#5cd4ff', 26, 220);
      this._spawnParticles((fd.x + wd.x + wd.w) / 2, fd.y, '#ffe066', 32, 260);
    }

    _spawnParticles(x, y, color, count = 12, speed = 130) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const mag = speed * (0.35 + Math.random() * 0.8);
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * mag,
          vy: Math.sin(angle) * mag - 40,
          r: 2.5 + Math.random() * 3.5,
          color,
          life: 0.45 + Math.random() * 0.45,
          maxLife: 0.9,
        });
      }
    }

    _isTriggerActive(tid) {
      return Boolean(this.buttonStates[tid]) || Boolean(this.levers[tid]);
    }

    _areTriggersSatisfied(triggers, requireAll = false, defaultWhenEmpty = true) {
      if (!triggers || triggers.length === 0) return defaultWhenEmpty;
      return requireAll
        ? triggers.every((tid) => this._isTriggerActive(tid))
        : triggers.some((tid) => this._isTriggerActive(tid));
    }

    _getConveyorSpeed(conv) {
      const reversed =
        conv.reverseTriggers &&
        conv.reverseTriggers.length > 0 &&
        conv.reverseTriggers.some((tid) => this._isTriggerActive(tid));
      return reversed ? -conv.speed : conv.speed;
    }

    _update(dt, now) {
      // Update particles even when cleared
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 300 * dt;
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      // Staggered celebration fireworks during clear animation
      if (this._celebration) {
        const elapsed = Math.max(0, now - this._celebration.start);
        const burstSchedule = [260, 580, 920, 1320, 1750];
        while (
          this._celebration.burstsDone < burstSchedule.length &&
          elapsed >= burstSchedule[this._celebration.burstsDone]
        ) {
          const i = this._celebration.burstsDone;
          this._celebration.burstsDone += 1;
          const fx = 180 + ((i * 173) % 600);
          const fy = 95 + ((i * 67) % 150);
          const colors = ['#ffe066', '#ff6e40', '#4dd0ff', '#7bf1a8', '#f7aef8'];
          this._spawnParticles(fx, fy, colors[i % colors.length], 24, 210);
        }
      }

      if (this.levelStatus !== 'playing') return;

      // 1. Evaluate all buttons (pressed by Fireboy, Watergirl, or any Crate)
      const pressedButtons = {};
      for (const btn of this.level.buttons) {
        const zone = { x: btn.x - 2, y: btn.y - 6, w: btn.w + 4, h: btn.h + 8 };
        let pressed =
          aabbOverlap(this.chars[1], zone) || aabbOverlap(this.chars[2], zone);
        if (!pressed) {
          for (const crate of this.crates) {
            if (aabbOverlap(crate, zone)) {
              pressed = true;
              break;
            }
          }
        }
        pressedButtons[btn.id] = pressed;
      }
      this.buttonStates = pressedButtons;

      // 2. Move mechanical elevators, bridges, patrolling rune platforms & dual-lock gates
      for (const mover of this.movers) {
        const prevX = mover.x;
        const prevY = mover.y;

        if (mover.oscillate) {
          const running = this._areTriggersSatisfied(mover.triggers, Boolean(mover.requireAll), true);
          if (running) {
            const period = mover.period || 4.5;
            mover._phase = (mover._phase || 0) + (dt / period) * Math.PI * 2;
            const u = 0.5 - 0.5 * Math.cos(mover._phase);
            mover.x = mover.restX + (mover.activeX - mover.restX) * u;
            mover.y = mover.restY + (mover.activeY - mover.restY) * u;
          }
        } else {
          const isActive = this._areTriggersSatisfied(mover.triggers, Boolean(mover.requireAll), false);
          const targetX = isActive ? mover.activeX : mover.restX;
          const targetY = isActive ? mover.activeY : mover.restY;
          const dxTotal = targetX - mover.x;
          const dyTotal = targetY - mover.y;
          const dist = Math.hypot(dxTotal, dyTotal);
          const maxStep = mover.speed * dt;

          if (dist <= maxStep || dist === 0) {
            mover.x = targetX;
            mover.y = targetY;
          } else {
            mover.x += (dxTotal / dist) * maxStep;
            mover.y += (dyTotal / dist) * maxStep;
          }
        }
        mover.dx = mover.x - prevX;
        mover.dy = mover.y - prevY;
      }

      // 2.5 Advance animated conveyor belt scroll offsets
      for (const conv of this.level.conveyors || []) {
        const spd = this._getConveyorSpeed(conv);
        this.conveyorOffsets[conv.id] = (this.conveyorOffsets[conv.id] || 0) + spd * dt;
      }

      // 3. Simulate locally controlled character(s)
      const controlled = this.getControlledColor();
      const ch = this.chars[controlled];
      this._stepLocalCharacter(ch, dt, now);

      if (this.soloMode) {
        // Also apply gravity / elevator riding / wind fans to the idle partner in solo preview
        const other = this.chars[controlled === 1 ? 2 : 1];
        this._stepIdleCharacter(other, dt, now);
      } else {
        // Smooth remote partner interpolation
        const peer = this.chars[controlled === 1 ? 2 : 1];
        if (peer.hasRemote) {
          const blend = Math.min(1, dt * 16);
          peer.x += (peer.targetX - peer.x) * blend;
          peer.y += (peer.targetY - peer.y) * blend;
          peer.vx = peer.targetVx;
          peer.vy = peer.targetVy;
        } else {
          this._stepIdleCharacter(peer, dt, now);
        }
      }

      // 4. Simulate crate gravity & conveyor riding
      this._stepCratesGravity(dt);

      // 5. Check gems, levers, hazards & exit doors for controlled character
      this._checkInteractions(ch, now);

      // 6. Check solo level clear
      if (this.soloMode && this.chars[1].atDoor && this.chars[2].atDoor && !this._soloClearedNotified) {
        this._soloClearedNotified = true;
        this.levelStatus = 'cleared';
        this.triggerClearCelebration();
        if (this.sound) this.sound.playLevelClear();
        this.onSoloCleared(this.levelIndex);
      }

      // 7. Throttled state sync to server in live 2P mode
      if (!this.soloMode && now - this._lastSyncAt >= SYNC_INTERVAL_MS) {
        this._lastSyncAt = now;
        const cratesPayload = {};
        for (const c of this.crates) {
          cratesPayload[c.id] = { x: c.x, y: c.y };
        }
        this.onSyncState({
          x: ch.x,
          y: ch.y,
          vx: ch.vx,
          vy: ch.vy,
          facing: ch.facing,
          onGround: ch.onGround,
          atDoor: ch.atDoor,
          crates: this.crates.length > 0 ? cratesPayload : undefined,
        });
      }
    }

    _getAllSolidRects(excludeCrateId = null) {
      const rects = [...this.level.solids, ...this.movers, ...(this.level.conveyors || [])];
      for (const c of this.crates) {
        if (c.id !== excludeCrateId) rects.push(c);
      }
      return rects;
    }

    _getStandingConveyorVx(ent) {
      for (const conv of this.level.conveyors || []) {
        const feetClose = Math.abs(ent.y + ent.h - conv.y) <= 3;
        const horizOn = ent.x + ent.w > conv.x + 1 && ent.x < conv.x + conv.w - 1;
        if (feetClose && horizOn) {
          return this._getConveyorSpeed(conv);
        }
      }
      return 0;
    }

    _applyWindFans(ch, dt, now, withSound = false) {
      for (const fan of this.level.fans || []) {
        const active = this._areTriggersSatisfied(fan.triggers, false, true);
        if (!active) continue;
        if (!aabbOverlap(ch, fan)) continue;

        const maxUp = fan.maxUpVy || 345;
        const force = fan.force || 2600;
        // Gentle air-cushion hover near the top of the wind column
        if (ch.y <= fan.y + 14) {
          ch.vy = Math.max(-110, ch.vy - force * 0.45 * dt);
        } else {
          ch.vy = Math.max(-maxUp, ch.vy - force * dt);
        }
        ch.onGround = false;
        ch.ridingMoverId = null;

        if (Math.random() < dt * 12) {
          this.particles.push({
            x: ch.x + Math.random() * ch.w,
            y: ch.y + ch.h,
            vx: (Math.random() - 0.5) * 28,
            vy: -140 - Math.random() * 110,
            r: 2 + Math.random() * 2,
            color: fan.color || '#7cf5d4',
            life: 0.32,
            maxLife: 0.32,
          });
        }

        if (withSound && this.sound && now - this._lastWindSfxAt > 460) {
          this._lastWindSfxAt = now;
          this.sound.playWindPulse();
        }
      }
    }

    _stepIdleCharacter(ch, dt, now = performance.now()) {
      // Ride moving elevator if standing on one
      if (ch.ridingMoverId) {
        const mover = this.movers.find((m) => m.id === ch.ridingMoverId);
        if (mover) {
          ch.x += mover.dx;
          ch.y += mover.dy;
        }
      }
      // Ride conveyor belt if standing on one
      const convVx = this._getStandingConveyorVx(ch);
      if (convVx !== 0) {
        ch.x += convVx * dt;
        const blockers = this._getAllSolidRects();
        for (const s of blockers) {
          if (!aabbOverlap(ch, s)) continue;
          if (convVx > 0) ch.x = s.x - ch.w;
          else ch.x = s.x + s.w;
        }
      }
      this._applyWindFans(ch, dt, now, false);
      ch.vy = Math.min(MAX_FALL, ch.vy + GRAVITY * dt);
      ch.y += ch.vy * dt;
      ch.onGround = false;
      ch.ridingMoverId = null;

      const solids = this._getAllSolidRects();
      for (const s of solids) {
        if (!aabbOverlap(ch, s)) continue;
        if (ch.vy >= 0) {
          ch.y = s.y - ch.h;
          ch.vy = 0;
          ch.onGround = true;
          if (s.id && this.movers.includes(s)) ch.ridingMoverId = s.id;
        } else {
          ch.y = s.y + s.h;
          ch.vy = 0;
        }
      }

      const door = ch.color === 1 ? this.level.fireDoor : this.level.waterDoor;
      ch.atDoor = aabbOverlap(ch, door);
    }

    _stepLocalCharacter(ch, dt, now = performance.now()) {
      // Carry along with moving platform we're standing on
      if (ch.ridingMoverId) {
        const mover = this.movers.find((m) => m.id === ch.ridingMoverId);
        if (mover) {
          ch.x += mover.dx;
          ch.y += mover.dy;
        }
      }

      // Horizontal input + conveyor belt carry
      let moveDir = 0;
      if (this.input.left) moveDir -= 1;
      if (this.input.right) moveDir += 1;

      if (moveDir !== 0) {
        ch.vx = moveDir * MOVE_SPEED;
        ch.facing = moveDir;
      } else {
        ch.vx = 0;
      }
      const convVx = ch.onGround ? this._getStandingConveyorVx(ch) : 0;

      // Coyote time & jump buffer
      if (ch.onGround) {
        ch.coyote = COYOTE_SEC;
      } else {
        ch.coyote = Math.max(0, ch.coyote - dt);
      }

      if (this._jumpPressedEdge) {
        ch.jumpBuf = JUMP_BUF_SEC;
        this._jumpPressedEdge = false;
      } else {
        ch.jumpBuf = Math.max(0, ch.jumpBuf - dt);
      }

      if (ch.jumpBuf > 0 && ch.coyote > 0) {
        ch.vy = JUMP_VY;
        ch.onGround = false;
        ch.coyote = 0;
        ch.jumpBuf = 0;
        ch.ridingMoverId = null;
        if (this.sound) this.sound.playJump();
        this._spawnParticles(
          ch.x + ch.w / 2,
          ch.y + ch.h,
          ch.color === 1 ? '#ff9d42' : '#74d6ff',
          5,
          75
        );
      }

      // Horizontal move & crate pushing
      const stepX = (ch.vx + convVx) * dt;
      ch.x += stepX;

      const staticSolids = [...this.level.solids, ...this.movers, ...(this.level.conveyors || [])];
      // First push crates cleanly if colliding horizontally
      if (stepX !== 0) {
        for (const crate of this.crates) {
          if (!aabbOverlap(ch, crate)) continue;
          const pushDelta = stepX > 0
            ? (ch.x + ch.w) - crate.x
            : ch.x - (crate.x + crate.w);
          const origCrateX = crate.x;
          crate.x += pushDelta * 0.85;

          const crateBlockers = this._getAllSolidRects(crate.id);
          for (const blk of crateBlockers) {
            if (!aabbOverlap(crate, blk)) continue;
            if (pushDelta > 0) crate.x = blk.x - crate.w;
            else crate.x = blk.x + blk.w;
          }

          // Re-clamp character against crate's final position
          if (aabbOverlap(ch, crate)) {
            if (stepX > 0) ch.x = crate.x - ch.w;
            else ch.x = crate.x + crate.w;
          }
          if (Math.abs(crate.x - origCrateX) > 0.1) {
            this._lastSyncAt = 0; // Push crate position immediately
          }
        }
      }

      for (const s of staticSolids) {
        if (!aabbOverlap(ch, s)) continue;
        if (stepX > 0) ch.x = s.x - ch.w;
        else if (stepX < 0) ch.x = s.x + s.w;
      }

      // Vertical move, wind fans & landing
      this._applyWindFans(ch, dt, now, true);
      ch.vy = Math.min(MAX_FALL, ch.vy + GRAVITY * dt);
      ch.y += ch.vy * dt;
      ch.onGround = false;
      ch.ridingMoverId = null;

      const allSolids = this._getAllSolidRects();
      for (const s of allSolids) {
        if (!aabbOverlap(ch, s)) continue;
        if (ch.vy >= 0) {
          ch.y = s.y - ch.h;
          ch.vy = 0;
          ch.onGround = true;
          if (s.id && this.movers.includes(s)) {
            ch.ridingMoverId = s.id;
          }
        } else {
          ch.y = s.y + s.h;
          ch.vy = 0;
        }
      }
    }

    _stepCratesGravity(dt) {
      for (const crate of this.crates) {
        // Conveyors smoothly carry stone crates!
        const convVx = this._getStandingConveyorVx(crate);
        if (convVx !== 0) {
          const origX = crate.x;
          crate.x += convVx * dt;
          const horizBlockers = this._getAllSolidRects(crate.id);
          for (const blk of horizBlockers) {
            if (!aabbOverlap(crate, blk)) continue;
            if (convVx > 0) crate.x = blk.x - crate.w;
            else crate.x = blk.x + blk.w;
          }
          if (Math.abs(crate.x - origX) > 0.05) {
            this._lastSyncAt = 0;
          }
        }

        crate.vy = Math.min(MAX_FALL, crate.vy + GRAVITY * dt);
        crate.y += crate.vy * dt;
        const blockers = this._getAllSolidRects(crate.id);
        for (const blk of blockers) {
          if (!aabbOverlap(crate, blk)) continue;
          if (crate.vy >= 0) {
            crate.y = blk.y - crate.h;
            crate.vy = 0;
          } else {
            crate.y = blk.y + blk.h;
            crate.vy = 0;
          }
        }
      }
    }

    _checkInteractions(ch, now) {
      // 1. Gems (Fireboy collects fire gems, Watergirl collects water gems)
      const wantType = ch.color === 1 ? 'fire' : 'water';
      for (const gem of this.level.gems) {
        if (gem.type !== wantType || this.collectedGems.has(gem.id)) continue;
        const gemBox = { x: gem.x - 13, y: gem.y - 13, w: 26, h: 26 };
        if (aabbOverlap(ch, gemBox)) {
          this.collectedGems.add(gem.id);
          if (this.sound) this.sound.playGem();
          this._spawnParticles(
            gem.x,
            gem.y,
            wantType === 'fire' ? '#ff5f40' : '#4cc3ff',
            14,
            140
          );
          this.onCollectGem(gem.id);
        }
      }

      // 2. Levers (walk through to flip cleanly with cooldown)
      for (const lev of this.level.levers) {
        const levBox = { x: lev.x - 16, y: lev.y - 30, w: 32, h: 30 };
        if (aabbOverlap(ch, levBox)) {
          const lastAt = this.leverCooldowns[lev.id] || 0;
          if (now - lastAt > 700) {
            this.leverCooldowns[lev.id] = now;
            this.levers[lev.id] = !this.levers[lev.id];
            if (this.sound) this.sound.playLever();
            if (!this.soloMode) {
              this.onToggleLever(lev.id);
            }
          }
        }
      }

      // 2.5 Spring Bounce Pads (high temple jump launch!)
      for (const sp of this.level.springs || []) {
        const spZone = { x: sp.x - 2, y: sp.y - 4, w: sp.w + 4, h: sp.h + 6 };
        const lastBounce = this.springBounceAt[sp.id] || 0;
        if (aabbOverlap(ch, spZone) && ch.vy >= -40 && now - lastBounce > 220) {
          this.springBounceAt[sp.id] = now;
          ch.vy = -(sp.power || 650);
          ch.onGround = false;
          ch.coyote = 0;
          ch.ridingMoverId = null;
          if (this.sound) this.sound.playSpring();
          this._spawnParticles(sp.x + sp.w / 2, sp.y, sp.color || '#ffe066', 14, 160);
        }
      }

      // 2.8 Paired Rune Portals (instant bidirectional warp with per-char cooldown)
      const lastWarp = this.portalCooldowns[ch.color] || 0;
      if (now - lastWarp > 850) {
        for (const pt of this.level.portals || []) {
          const open = this._areTriggersSatisfied(pt.triggers, false, true);
          if (!open) continue;
          const boxA = { x: pt.ax + 4, y: pt.ay + 6, w: pt.w - 8, h: pt.h - 6 };
          const boxB = { x: pt.bx + 4, y: pt.by + 6, w: pt.w - 8, h: pt.h - 6 };
          let destX = null;
          let destY = null;
          let fromCx = 0;
          let fromCy = 0;
          if (aabbOverlap(ch, boxA)) {
            destX = pt.bx + (pt.w - ch.w) / 2;
            destY = pt.by + pt.h - ch.h;
            fromCx = pt.ax + pt.w / 2;
            fromCy = pt.ay + pt.h / 2;
          } else if (aabbOverlap(ch, boxB)) {
            destX = pt.ax + (pt.w - ch.w) / 2;
            destY = pt.ay + pt.h - ch.h;
            fromCx = pt.bx + pt.w / 2;
            fromCy = pt.by + pt.h / 2;
          }
          if (destX !== null) {
            this.portalCooldowns[ch.color] = now;
            ch.x = destX;
            ch.y = destY;
            ch.vy = 0;
            ch.ridingMoverId = null;
            this._lastSyncAt = 0;
            if (this.sound) this.sound.playPortal();
            this._spawnParticles(fromCx, fromCy, pt.color || '#b88cff', 16, 150);
            this._spawnParticles(destX + ch.w / 2, destY + ch.h / 2, pt.color || '#b88cff', 18, 175);
            break;
          }
        }
      }

      // 3. Elemental hazards (flush feet box so walking across flush bridges is 100% safe)
      const feetBox = { x: ch.x + 4, y: ch.y + ch.h - 10, w: ch.w - 8, h: 10 };
      for (const haz of this.level.hazards) {
        if (!aabbOverlap(feetBox, haz)) continue;
        const isLethal =
          haz.type === 'poison' ||
          (haz.type === 'lava' && ch.color === 2) ||
          (haz.type === 'water' && ch.color === 1);

        if (isLethal && !this._deathReported) {
          this._deathReported = true;
          if (this.sound) this.sound.playSplashDeath();
          this._spawnParticles(
            ch.x + ch.w / 2,
            ch.y + ch.h / 2,
            haz.type === 'poison' ? '#70e042' : ch.color === 1 ? '#ff6a33' : '#4dc4ff',
            22,
            180
          );
          if (this.soloMode) {
            setTimeout(() => {
              this.loadLevel(this.levelIndex, null, { resetChars: true });
            }, 380);
          } else {
            this.onDeath(haz.type);
          }
          return;
        }
      }

      // 4. Exit door overlap
      const myDoor = ch.color === 1 ? this.level.fireDoor : this.level.waterDoor;
      ch.atDoor = aabbOverlap(ch, myDoor);
    }

    // ==================== RENDERING ====================
    _buildBackgroundCache() {
      const off = document.createElement('canvas');
      off.width = this.canvas.width;
      off.height = this.canvas.height;
      const ctx = off.getContext('2d');
      const sx = this.canvas.width / WORLD_W;
      const sy = this.canvas.height / WORLD_H;
      ctx.scale(sx, sy);

      // Deep emerald Forest Temple interior stone wall
      const bg = ctx.createLinearGradient(0, 0, 0, WORLD_H);
      bg.addColorStop(0, '#1e2720');
      bg.addColorStop(0.55, '#253027');
      bg.addColorStop(1, '#1a221b');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, WORLD_W, WORLD_H);

      // Carved stone brick masonry pattern
      ctx.strokeStyle = 'rgba(14, 19, 15, 0.45)';
      ctx.lineWidth = 1.5;
      const brickH = 36;
      const brickW = 68;
      for (let row = 0; row * brickH < WORLD_H; row++) {
        const y = row * brickH;
        const offset = (row % 2) * (brickW / 2);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(WORLD_W, y);
        ctx.stroke();
        for (let x = offset; x < WORLD_W; x += brickW) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + brickH);
          ctx.stroke();
        }
      }

      // Hanging temple vines in background
      ctx.save();
      ctx.strokeStyle = 'rgba(68, 124, 68, 0.34)';
      ctx.lineWidth = 3;
      const vineXs = [150, 320, 510, 690, 840];
      vineXs.forEach((vx, idx) => {
        const len = 70 + (idx % 3) * 42;
        ctx.beginPath();
        ctx.moveTo(vx, 24);
        ctx.quadraticCurveTo(vx + (idx % 2 === 0 ? 12 : -12), 24 + len / 2, vx, 24 + len);
        ctx.stroke();
      });
      ctx.restore();

      // Static temple platforms with lush moss trim
      for (const s of this.level.solids) {
        const grad = ctx.createLinearGradient(s.x, s.y, s.x, s.y + s.h);
        grad.addColorStop(0, '#626d5a');
        grad.addColorStop(1, '#444e3e');
        ctx.fillStyle = grad;
        ctx.fillRect(s.x, s.y, s.w, s.h);

        ctx.strokeStyle = '#2d3528';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(s.x + 0.5, s.y + 0.5, s.w - 1, s.h - 1);

        // Top moss layer on horizontal walkable ledges (skip outer border walls)
        if (s.y > 24 && s.y < WORLD_H - 24 && s.h >= 16) {
          ctx.fillStyle = '#4c944c';
          ctx.fillRect(s.x + 1, s.y, s.w - 2, 5);
          ctx.fillStyle = '#6ab864';
          ctx.fillRect(s.x + 2, s.y, s.w - 4, 2);
        }
      }

      this._bgCache = off;
    }

    render(now = performance.now()) {
      if (!this.width || !this._bgCache) return;
      const ctx = this.ctx;

      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this._bgCache, 0, 0);

      const sx = this.canvas.width / WORLD_W;
      const sy = this.canvas.height / WORLD_H;
      ctx.scale(sx, sy);

      const t = now * 0.001;

      // 1. Ambient flickering temple wall torches
      const torchCoords = [[120, 480], [480, 340], [820, 180]];
      for (const [tx, ty] of torchCoords) {
        const flicker = 0.88 + Math.sin(t * 9 + tx) * 0.12;
        const glow = ctx.createRadialGradient(tx, ty, 2, tx, ty, 54 * flicker);
        glow.addColorStop(0, 'rgba(255, 196, 86, 0.22)');
        glow.addColorStop(1, 'rgba(255, 140, 40, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(tx, ty, 54 * flicker, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Twin Exit Doors (Fire Door & Water Door)
      this._drawDoor(ctx, this.level.fireDoor, 'fire', this.chars[1].atDoor, t);
      this._drawDoor(ctx, this.level.waterDoor, 'water', this.chars[2].atDoor, t);

      // Celebratory golden temple portal beams & radial light wave when level cleared
      if (this._celebration) {
        const cSec = Math.max(0, (now - this._celebration.start) / 1000);
        const beamAlpha = Math.min(0.65, cSec * 1.4) * (0.82 + Math.sin(t * 8) * 0.18);
        for (const [door, col] of [
          [this.level.fireDoor, 'rgba(255, 196, 86,'],
          [this.level.waterDoor, 'rgba(120, 224, 255,'],
        ]) {
          ctx.save();
          const cx = door.x + door.w / 2;
          const grad = ctx.createLinearGradient(cx, door.y + door.h, cx, Math.max(0, door.y - 170));
          grad.addColorStop(0, `${col} ${beamAlpha})`);
          grad.addColorStop(1, `${col} 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(door.x - 2, door.y + door.h);
          ctx.lineTo(door.x + door.w + 2, door.y + door.h);
          ctx.lineTo(door.x + door.w + 28, Math.max(0, door.y - 170));
          ctx.lineTo(door.x - 28, Math.max(0, door.y - 170));
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

        // Expanding golden shockwave ring during first 1.2s
        if (cSec < 1.2) {
          const midX = (this.level.fireDoor.x + this.level.waterDoor.x + this.level.waterDoor.w) / 2;
          const midY = this.level.fireDoor.y + this.level.fireDoor.h / 2;
          ctx.save();
          ctx.beginPath();
          ctx.arc(midX, midY, 24 + cSec * 360, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 224, 102, ${Math.max(0, (1 - cSec / 1.2) * 0.7)})`;
          ctx.lineWidth = 4;
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2.5 Upward Wind Fan Columns & Vent Grates
      for (const fan of this.level.fans || []) {
        this._drawFan(ctx, fan, t);
      }

      // 2.8 Paired Glowing Rune Portals
      for (const pt of this.level.portals || []) {
        this._drawPortalPair(ctx, pt, t);
      }

      // 3. Elemental Hazards (animated ripples)
      for (const h of this.level.hazards) {
        this._drawHazard(ctx, h, t);
      }

      // 3.5 Moving Stone Conveyor Belts
      for (const conv of this.level.conveyors || []) {
        this._drawConveyor(ctx, conv, t);
      }

      // 4. Mechanical Buttons, Levers & Spring Bounce Pads
      for (const btn of this.level.buttons) {
        const pressed = Boolean(this.buttonStates[btn.id]);
        const h = pressed ? 4 : btn.h;
        const y = btn.y + (btn.h - h);
        ctx.fillStyle = '#31382e';
        ctx.fillRect(btn.x - 3, btn.y + btn.h - 3, btn.w + 6, 4);
        ctx.fillStyle = btn.color;
        ctx.fillRect(btn.x, y, btn.w, h);
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(btn.x + 4, y + 1, btn.w - 8, 2);
      }

      for (const sp of this.level.springs || []) {
        this._drawSpring(ctx, sp, now);
      }

      for (const lev of this.level.levers) {
        const active = Boolean(this.levers[lev.id]);
        ctx.save();
        ctx.translate(lev.x, lev.y);
        // Base
        ctx.fillStyle = '#3a4236';
        ctx.beginPath();
        ctx.arc(0, 0, 10, Math.PI, 0);
        ctx.fill();
        // Arm
        ctx.rotate(active ? 0.55 : -0.55);
        ctx.strokeStyle = '#cbd4c4';
        ctx.lineWidth = 4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -2);
        ctx.lineTo(0, -24);
        ctx.stroke();
        // Colored knob
        ctx.fillStyle = lev.color;
        ctx.beginPath();
        ctx.arc(0, -25, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5. Moving Elevators, Bridges, Patrolling Rune Platforms & Dual-Lock Gates
      for (const m of this.movers) {
        ctx.save();
        // Soft hovering rune glow under oscillating platforms
        if (m.oscillate) {
          const glow = ctx.createLinearGradient(m.x, m.y + m.h, m.x, m.y + m.h + 14);
          glow.addColorStop(0, 'rgba(78, 205, 196, 0.45)');
          glow.addColorStop(1, 'rgba(78, 205, 196, 0)');
          ctx.fillStyle = glow;
          ctx.fillRect(m.x + 6, m.y + m.h, m.w - 12, 14);
        }

        ctx.fillStyle = '#475044';
        ctx.fillRect(m.x, m.y, m.w, m.h);
        ctx.strokeStyle = m.color;
        ctx.lineWidth = 2.6;
        ctx.strokeRect(m.x + 1.3, m.y + 1.3, m.w - 2.6, m.h - 2.6);
        // Center indicator strip or dual-lock gems
        if (m.requireAll && m.triggers && m.triggers.length > 1) {
          const count = m.triggers.length;
          const isVert = m.h > m.w;
          for (let i = 0; i < count; i++) {
            const lit = this._isTriggerActive(m.triggers[i]);
            const gx = isVert ? m.x + m.w / 2 : m.x + ((i + 1) / (count + 1)) * m.w;
            const gy = isVert ? m.y + ((i + 1) / (count + 1)) * m.h : m.y + m.h / 2;
            ctx.beginPath();
            ctx.arc(gx, gy, 5.2, 0, Math.PI * 2);
            ctx.fillStyle = lit ? '#ffe66d' : '#1f251e';
            ctx.fill();
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = lit ? '#ffffff' : m.color;
            ctx.stroke();
          }
        } else {
          ctx.fillStyle = m.color;
          if (m.w >= m.h) {
            ctx.fillRect(m.x + 10, m.y + m.h / 2 - 2.5, m.w - 20, 5);
          } else {
            ctx.fillRect(m.x + m.w / 2 - 2.5, m.y + 10, 5, m.h - 20);
          }
        }
        ctx.restore();
      }

      // 6. Pushable Crates
      for (const c of this.crates) {
        ctx.save();
        ctx.fillStyle = '#8b6a43';
        ctx.fillRect(c.x, c.y, c.w, c.h);
        ctx.strokeStyle = '#4f381e';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(c.x + 1, c.y + 1, c.w - 2, c.h - 2);
        ctx.beginPath();
        ctx.moveTo(c.x + 4, c.y + 4);
        ctx.lineTo(c.x + c.w - 4, c.y + c.h - 4);
        ctx.moveTo(c.x + c.w - 4, c.y + 4);
        ctx.lineTo(c.x + 4, c.y + c.h - 4);
        ctx.strokeStyle = '#6b4e2d';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // 7. Collectible Elemental Gems
      for (const gem of this.level.gems) {
        if (this.collectedGems.has(gem.id)) continue;
        this._drawGem(ctx, gem, t);
      }

      // 8. Characters (Fireboy & Watergirl — joyful portal hop + fade during clear animation!)
      if (this._celebration) {
        const cSec = Math.max(0, (now - this._celebration.start) / 1000);
        const fade = Math.max(0, 1 - Math.max(0, cSec - 0.55) / 0.55);
        if (fade > 0.02) {
          const hop = Math.abs(Math.sin(cSec * 12)) * 14 * fade;
          for (const [col, door] of [[1, this.level.fireDoor], [2, this.level.waterDoor]]) {
            const ch = this.chars[col];
            const targetX = door.x + (door.w - ch.w) / 2;
            const targetY = door.y + door.h - ch.h;
            const blend = Math.min(1, cSec * 4.5);
            const drawCh = {
              ...ch,
              x: ch.x + (targetX - ch.x) * blend,
              y: ch.y + (targetY - ch.y) * blend - hop,
              vx: 0,
            };
            ctx.save();
            ctx.globalAlpha = fade;
            this._drawCharacter(ctx, drawCh, t);
            ctx.restore();
          }
        }
      } else {
        this._drawCharacter(ctx, this.chars[1], t);
        this._drawCharacter(ctx, this.chars[2], t);
      }

      // 9. Particles
      for (const p of this.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
    }

    _drawFan(ctx, fan, t) {
      const active = this._areTriggersSatisfied(fan.triggers, false, true);
      const baseY = fan.y + fan.h;
      ctx.save();

      if (active) {
        // Translucent rising emerald wind column
        const grad = ctx.createLinearGradient(fan.x, baseY, fan.x, fan.y);
        grad.addColorStop(0, 'rgba(69, 217, 181, 0.32)');
        grad.addColorStop(0.65, 'rgba(120, 245, 220, 0.14)');
        grad.addColorStop(1, 'rgba(120, 245, 220, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(fan.x + 2, fan.y, fan.w - 4, fan.h);

        // Animated rising wind ribbons
        ctx.strokeStyle = 'rgba(182, 255, 240, 0.55)';
        ctx.lineWidth = 1.8;
        for (let i = 0; i < 4; i++) {
          const laneX = fan.x + 10 + ((fan.w - 20) * i) / 3;
          const phase = ((t * 1.45 + i * 0.27) % 1);
          const segY = baseY - phase * fan.h;
          const segH = Math.min(34, segY - fan.y);
          if (segH > 6) {
            ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.85;
            ctx.beginPath();
            ctx.moveTo(laneX + Math.sin(t * 7 + i) * 3, segY);
            ctx.quadraticCurveTo(
              laneX - Math.sin(t * 7 + i) * 4,
              segY - segH * 0.5,
              laneX + Math.sin(t * 7 + i + 1) * 3,
              segY - segH
            );
            ctx.stroke();
          }
        }
        ctx.globalAlpha = 1;
      }

      // Carved stone vent grate at bottom
      ctx.fillStyle = '#2d3731';
      ctx.fillRect(fan.x - 2, baseY - 8, fan.w + 4, 9);
      ctx.strokeStyle = active ? (fan.color || '#45d9b5') : '#5d6b62';
      ctx.lineWidth = 2;
      ctx.strokeRect(fan.x - 2, baseY - 8, fan.w + 4, 9);

      // Spinning rotor indicator bar inside vent
      const bladeSpan = active ? Math.abs(Math.sin(t * 18)) * (fan.w - 14) : (fan.w - 18) * 0.5;
      ctx.fillStyle = active ? '#8cfce0' : '#4a554e';
      ctx.fillRect(fan.x + (fan.w - bladeSpan) / 2, baseY - 5, bladeSpan, 3);
      ctx.restore();
    }

    _drawPortalPair(ctx, pt, t) {
      const open = this._areTriggersSatisfied(pt.triggers, false, true);
      const color = pt.color || '#a66bff';
      for (const [px, py] of [[pt.ax, pt.ay], [pt.bx, pt.by]]) {
        const cx = px + pt.w / 2;
        const cy = py + pt.h / 2;
        const rx = pt.w * 0.45;
        const ry = pt.h * 0.46;
        ctx.save();

        // Stone base plinth
        ctx.fillStyle = '#363d34';
        ctx.fillRect(px - 2, py + pt.h - 5, pt.w + 4, 6);

        if (open) {
          // Outer arcane halo
          const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(rx, ry) + 10);
          glow.addColorStop(0, '#ffffff');
          glow.addColorStop(0.35, color);
          glow.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = 0.52 + Math.sin(t * 6) * 0.14;
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(rx, ry) + 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;

          // Swirling elliptical vortex
          ctx.fillStyle = '#201238';
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = color;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx * 0.62, ry * 0.65, 0, t * 4.5, t * 4.5 + Math.PI * 1.35);
          ctx.stroke();
        } else {
          // Dormant sealed stone ring
          ctx.fillStyle = '#1b201d';
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#56615a';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([4, 4]);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    _drawConveyor(ctx, conv, t) {
      const spd = this._getConveyorSpeed(conv);
      const dir = spd >= 0 ? 1 : -1;
      const offset = ((this.conveyorOffsets[conv.id] || 0) % 18 + 18) % 18;
      const accent = conv.color || '#d99b38';

      ctx.save();
      // Forged iron housing
      ctx.fillStyle = '#333934';
      ctx.fillRect(conv.x, conv.y, conv.w, conv.h);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(conv.x + 1, conv.y + 1, conv.w - 2, conv.h - 2);

      // Moving direction chevrons clipped inside track
      ctx.beginPath();
      ctx.rect(conv.x + 6, conv.y + 2, conv.w - 12, conv.h - 4);
      ctx.clip();

      ctx.strokeStyle = '#ffd57a';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const midY = conv.y + conv.h / 2;
      for (let x = conv.x - 18 + offset; x < conv.x + conv.w + 18; x += 18) {
        ctx.beginPath();
        ctx.moveTo(x - dir * 4, midY - 4);
        ctx.lineTo(x + dir * 2, midY);
        ctx.lineTo(x - dir * 4, midY + 4);
        ctx.stroke();
      }
      ctx.restore();

      // Spinning end gears
      ctx.save();
      const r = Math.min(6, conv.h * 0.36);
      for (const gx of [conv.x + 8, conv.x + conv.w - 8]) {
        const gy = conv.y + conv.h / 2;
        ctx.fillStyle = '#242925';
        ctx.beginPath();
        ctx.arc(gx, gy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        const ang = t * (dir * 5);
        ctx.beginPath();
        ctx.moveTo(gx + Math.cos(ang) * r * 0.7, gy + Math.sin(ang) * r * 0.7);
        ctx.lineTo(gx - Math.cos(ang) * r * 0.7, gy - Math.sin(ang) * r * 0.7);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawSpring(ctx, sp, now) {
      const elapsed = now - (this.springBounceAt[sp.id] || -9999);
      const lift = elapsed >= 0 && elapsed < 260 ? Math.sin((elapsed / 260) * Math.PI) * 11 : 0;
      const topY = sp.y - lift;
      const baseY = sp.y + sp.h;

      ctx.save();
      // Base plate
      ctx.fillStyle = '#3a4236';
      ctx.fillRect(sp.x - 2, baseY - 4, sp.w + 4, 4);

      // Animated coiled bronze spring zig-zag (cleanly interpolated between base and bounce cap)
      const yBot = baseY - 4;
      const yTop = topY + 6;
      ctx.strokeStyle = '#c9a66b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      const cx = sp.x + sp.w / 2;
      const span = sp.w * 0.28;
      ctx.moveTo(cx - span, yBot);
      ctx.lineTo(cx + span, yBot * 0.67 + yTop * 0.33);
      ctx.lineTo(cx - span, yBot * 0.33 + yTop * 0.67);
      ctx.lineTo(cx + span, yTop);
      ctx.stroke();

      // Golden-jade curved bounce cap
      ctx.fillStyle = sp.color || '#e8b931';
      ctx.fillRect(sp.x, topY, sp.w, 6);
      ctx.fillStyle = '#fff3b0';
      ctx.fillRect(sp.x + 4, topY + 1, sp.w - 8, 2);
      ctx.restore();
    }

    _drawDoor(ctx, door, kind, lit, t) {
      const accent = kind === 'fire' ? '#ef5935' : '#35a7ef';
      ctx.save();

      // Stone arch frame
      ctx.fillStyle = '#384135';
      ctx.fillRect(door.x - 4, door.y - 4, door.w + 8, door.h + 4);

      // Inner portal
      if (lit) {
        const pulse = 0.8 + Math.sin(t * 6) * 0.2;
        const grad = ctx.createLinearGradient(door.x, door.y, door.x, door.y + door.h);
        grad.addColorStop(0, kind === 'fire' ? '#ffe082' : '#b3f0ff');
        grad.addColorStop(1, accent);
        ctx.fillStyle = grad;
        ctx.globalAlpha = pulse;
        ctx.fillRect(door.x, door.y, door.w, door.h);
        ctx.globalAlpha = 1;
      } else {
        ctx.fillStyle = '#181e19';
        ctx.fillRect(door.x, door.y, door.w, door.h);
      }

      ctx.strokeStyle = accent;
      ctx.lineWidth = lit ? 3.5 : 2.2;
      ctx.strokeRect(door.x, door.y, door.w, door.h);

      // Elemental emblem above door center
      const cx = door.x + door.w / 2;
      const cy = door.y + 22;
      ctx.fillStyle = lit ? '#ffffff' : accent;
      ctx.beginPath();
      if (kind === 'fire') {
        ctx.moveTo(cx, cy - 11);
        ctx.quadraticCurveTo(cx + 9, cy, cx + 6, cy + 9);
        ctx.quadraticCurveTo(cx, cy + 13, cx - 6, cy + 9);
        ctx.quadraticCurveTo(cx - 9, cy, cx, cy - 11);
      } else {
        ctx.moveTo(cx, cy - 11);
        ctx.bezierCurveTo(cx + 9, cy + 1, cx + 8, cy + 11, cx, cy + 11);
        ctx.bezierCurveTo(cx - 8, cy + 11, cx - 9, cy + 1, cx, cy - 11);
      }
      ctx.fill();

      ctx.restore();
    }

    _drawHazard(ctx, h, t) {
      ctx.save();
      let fill;
      let surface;
      if (h.type === 'lava') {
        fill = '#d93d18';
        surface = '#ffb238';
      } else if (h.type === 'water') {
        fill = '#1a84d6';
        surface = '#8fe4ff';
      } else {
        fill = '#3da32a';
        surface = '#a2f542';
      }

      ctx.fillStyle = fill;
      ctx.fillRect(h.x, h.y + 2, h.w, h.h);

      // Animated wave crest
      ctx.beginPath();
      ctx.moveTo(h.x, h.y + 3);
      for (let x = 0; x <= h.w; x += 10) {
        const wave = Math.sin(t * 5.2 + (h.x + x) * 0.08) * 2.2;
        ctx.lineTo(h.x + x, h.y + 2 + wave);
      }
      ctx.lineTo(h.x + h.w, h.y + h.h);
      ctx.lineTo(h.x, h.y + h.h);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();

      ctx.strokeStyle = surface;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let x = 0; x <= h.w; x += 10) {
        const wave = Math.sin(t * 5.2 + (h.x + x) * 0.08) * 2.2;
        if (x === 0) ctx.moveTo(h.x + x, h.y + 2 + wave);
        else ctx.lineTo(h.x + x, h.y + 2 + wave);
      }
      ctx.stroke();
      ctx.restore();
    }

    _drawGem(ctx, gem, t) {
      const bob = Math.sin(t * 4.2 + gem.x * 0.05) * 4;
      const gx = gem.x;
      const gy = gem.y + bob;
      const isFire = gem.type === 'fire';

      ctx.save();
      // Glow
      const glow = ctx.createRadialGradient(gx, gy, 2, gx, gy, 18);
      glow.addColorStop(0, isFire ? 'rgba(255, 110, 64, 0.55)' : 'rgba(64, 196, 255, 0.55)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(gx, gy, 18, 0, Math.PI * 2);
      ctx.fill();

      // Faceted diamond shape
      ctx.beginPath();
      ctx.moveTo(gx, gy - 11);
      ctx.lineTo(gx + 9, gy - 2);
      ctx.lineTo(gx, gy + 11);
      ctx.lineTo(gx - 9, gy - 2);
      ctx.closePath();
      ctx.fillStyle = isFire ? '#ff4a2b' : '#2bb6ff';
      ctx.fill();
      ctx.strokeStyle = isFire ? '#ffd2a6' : '#d6f5ff';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Inner facet highlight
      ctx.beginPath();
      ctx.moveTo(gx, gy - 7);
      ctx.lineTo(gx + 4, gy - 2);
      ctx.lineTo(gx, gy + 2);
      ctx.lineTo(gx - 4, gy - 2);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.fill();
      ctx.restore();
    }

    _drawCharacter(ctx, ch, t) {
      const isFire = ch.color === 1;
      const cx = ch.x + ch.w / 2;
      const bottomY = ch.y + ch.h;
      const moving = Math.abs(ch.vx) > 8 && ch.onGround;
      const stride = moving ? Math.sin(t * 16) * 4 : 0;
      const isControlled = ch.color === this.getControlledColor();

      ctx.save();

      // Soft elemental aura
      const aura = ctx.createRadialGradient(cx, ch.y + 18, 4, cx, ch.y + 18, 28);
      aura.addColorStop(0, isFire ? 'rgba(255, 118, 48, 0.36)' : 'rgba(62, 198, 255, 0.36)');
      aura.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, ch.y + 18, 28, 0, Math.PI * 2);
      ctx.fill();

      // Legs
      ctx.strokeStyle = isFire ? '#d93718' : '#187ec9';
      ctx.lineWidth = 4.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 4, bottomY - 12);
      ctx.lineTo(cx - 4 - stride, bottomY - 2);
      ctx.moveTo(cx + 4, bottomY - 12);
      ctx.lineTo(cx + 4 + stride, bottomY - 2);
      ctx.stroke();

      // Torso
      ctx.fillStyle = isFire ? '#ef4d25' : '#2aa5f0';
      ctx.beginPath();
      ctx.ellipse(cx, bottomY - 17, 9, 10, 0, 0, Math.PI * 2);
      ctx.fill();

      // Head + animated elemental hair
      const headY = ch.y + 12;
      const sway = Math.sin(t * 10 + ch.color) * 2.5;
      ctx.fillStyle = isFire ? '#ff7d26' : '#58d0ff';
      ctx.beginPath();
      ctx.moveTo(cx - 10, headY + 2);
      if (isFire) {
        // Spiky flickering flames
        ctx.lineTo(cx - 7 + sway * 0.5, headY - 13);
        ctx.lineTo(cx - 2, headY - 6);
        ctx.lineTo(cx + 1 + sway, headY - 16);
        ctx.lineTo(cx + 5, headY - 7);
        ctx.lineTo(cx + 9 + sway * 0.5, headY - 12);
      } else {
        // Flowing water droplet crest
        ctx.quadraticCurveTo(cx - 10, headY - 10, cx + sway, headY - 15);
        ctx.quadraticCurveTo(cx + 11, headY - 9, cx + 10, headY + 2);
      }
      ctx.lineTo(cx + 10, headY + 2);
      ctx.closePath();
      ctx.fill();

      // Face circle
      ctx.fillStyle = isFire ? '#ff642b' : '#35b7ff';
      ctx.beginPath();
      ctx.arc(cx, headY + 2, 9.5, 0, Math.PI * 2);
      ctx.fill();

      // Expressive eyes looking in facing direction
      const eyeOffset = ch.facing * 2.5;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(cx - 3 + eyeOffset, headY + 1, 2.5, 3.2, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 3.5 + eyeOffset, headY + 1, 2.5, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#181c20';
      ctx.beginPath();
      ctx.arc(cx - 2.6 + eyeOffset * 1.15, headY + 1.2, 1.3, 0, Math.PI * 2);
      ctx.arc(cx + 3.9 + eyeOffset * 1.15, headY + 1.2, 1.3, 0, Math.PI * 2);
      ctx.fill();

      // Floating nickname pill above character
      const tag = isControlled ? `▼ ${this.names[ch.color]}` : this.names[ch.color];
      ctx.font = '700 10.5px -apple-system, BlinkMacSystemFont, sans-serif';
      const tw = ctx.measureText(tag).width;
      const bw = tw + 10;
      const bh = 16;
      const bx = cx - bw / 2;
      const by = ch.y - 26;
      ctx.fillStyle = isControlled
        ? isFire
          ? 'rgba(214, 58, 24, 0.88)'
          : 'rgba(24, 128, 206, 0.88)'
        : 'rgba(20, 26, 22, 0.7)';
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(bx, by, bw, bh, 8);
      } else {
        ctx.rect(bx, by, bw, bh);
      }
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, cx, by + bh / 2 + 0.5);

      ctx.restore();
    }
  }

  global.FirewaterGame = FirewaterGame;
})(window);
