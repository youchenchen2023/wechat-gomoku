'use strict';

(function initApp(global) {
  const NICKNAME_KEY = 'gomoku_nickname';
  const CONFIRM_MODE_KEY = 'gomoku_confirm_mode';

  const isCoarsePointer = Boolean(
    global.matchMedia && global.matchMedia('(pointer: coarse)').matches
  );

  function loadConfirmMode() {
    try {
      const saved = global.localStorage.getItem(CONFIRM_MODE_KEY);
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      // ignore
    }
    return isCoarsePointer;
  }

  function formatRoomCode(code) {
    if (!code) return '------';
    const clean = String(code).replace(/\D/g, '');
    return clean.length === 6 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
  }

  function tokenKey(roomId) {
    return `gomoku_token_${roomId}`;
  }

  function saveToken(roomId, token) {
    if (!roomId || !token) return;
    try {
      global.sessionStorage.setItem(tokenKey(roomId), token);
    } catch {
      // ignore
    }
    try {
      global.localStorage.setItem(tokenKey(roomId), token);
    } catch {
      // ignore
    }
  }

  function loadToken(roomId) {
    if (!roomId) return '';
    try {
      const sess = global.sessionStorage.getItem(tokenKey(roomId));
      if (sess) return sess;
    } catch {
      // ignore
    }
    try {
      return global.localStorage.getItem(tokenKey(roomId)) || '';
    } catch {
      return '';
    }
  }

  function clearToken(roomId) {
    if (!roomId) return;
    try {
      global.sessionStorage.removeItem(tokenKey(roomId));
    } catch {
      // ignore
    }
    try {
      global.localStorage.removeItem(tokenKey(roomId));
    } catch {
      // ignore
    }
  }

  async function copyText(text) {
    if (navigator.clipboard && global.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fallback below for WeChat WebView
      }
    }

    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.focus();
    area.select();
    area.setSelectionRange(0, text.length);

    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(area);
    return ok;
  }

  // ==================== DOM ELEMENTS ====================
  const el = {
    toast: document.getElementById('toast'),
    lobbyView: document.getElementById('lobby-view'),
    roomView: document.getElementById('room-view'),

    // Lobby
    inviteEntryBox: document.getElementById('invite-entry-box'),
    inviteEntryBadge: document.getElementById('invite-entry-badge'),
    inviteEntryCode: document.getElementById('invite-entry-code'),
    btnDirectJoin: document.getElementById('btn-direct-join'),
    btnDismissInvite: document.getElementById('btn-dismiss-invite'),
    lobbyStandardActions: document.getElementById('lobby-standard-actions'),
    inputNickname: document.getElementById('input-nickname'),
    btnGameGomoku: document.getElementById('btn-game-gomoku'),
    btnGameXiangqi: document.getElementById('btn-game-xiangqi'),
    btnGameCheckers: document.getElementById('btn-game-checkers'),
    btnGameFirewater: document.getElementById('btn-game-firewater'),
    btnGameKitchen: document.getElementById('btn-game-kitchen'),
    gomokuRuleSection: document.getElementById('gomoku-rule-section'),
    xiangqiRuleNote: document.getElementById('xiangqi-rule-note'),
    checkersRuleSection: document.getElementById('checkers-rule-section'),
    firewaterRuleSection: document.getElementById('firewater-rule-section'),
    kitchenRuleSection: document.getElementById('kitchen-rule-section'),
    kcLobbyLevels: document.getElementById('kc-lobby-levels'),
    kcLobbyAvatars: document.getElementById('kc-lobby-avatars'),
    btnRuleRenju: document.getElementById('btn-rule-renju'),
    btnRuleFree: document.getElementById('btn-rule-free'),
    btnCheckersClassic: document.getElementById('btn-checkers-classic'),
    btnCheckersSuper: document.getElementById('btn-checkers-super'),
    btnCreateRoom: document.getElementById('btn-create-room'),
    joinForm: document.getElementById('join-form'),
    inputRoomId: document.getElementById('input-room-id'),
    btnJoinRoom: document.getElementById('btn-join-room'),
    lobbyConnStatus: document.getElementById('lobby-conn-status'),

    // Room top bar
    btnLeaveRoom: document.getElementById('btn-leave-room'),
    btnRoomPill: document.getElementById('btn-room-pill'),
    headerRoomCode: document.getElementById('header-room-code'),
    roomConnDot: document.getElementById('room-conn-dot'),
    btnToggleForbidden: document.getElementById('btn-toggle-forbidden'),
    btnToggleHints: document.getElementById('btn-toggle-hints'),
    btnToggleNumbers: document.getElementById('btn-toggle-numbers'),
    btnToggleSound: document.getElementById('btn-toggle-sound'),
    iconSoundOn: document.getElementById('icon-sound-on'),
    iconSoundOff: document.getElementById('icon-sound-off'),

    // Opponent
    opponentCard: document.getElementById('opponent-card'),
    opponentStone: document.getElementById('opponent-stone'),
    opponentName: document.getElementById('opponent-name'),
    opponentOnlineTag: document.getElementById('opponent-online-tag'),
    opponentCheckTag: document.getElementById('opponent-check-tag'),
    opponentRole: document.getElementById('opponent-role'),
    opponentTurnBadge: document.getElementById('opponent-turn-badge'),
    opponentScore: document.getElementById('opponent-score'),

    // Board & overlays
    boardFrame: document.getElementById('board-frame'),
    boardCanvas: document.getElementById('board-canvas'),
    xiangqiCanvas: document.getElementById('xiangqi-canvas'),
    checkersCanvas: document.getElementById('checkers-canvas'),
    firewaterCanvas: document.getElementById('firewater-canvas'),
    kitchenCanvas: document.getElementById('kitchen-canvas'),
    fwHud: document.getElementById('fw-hud'),
    fwLevelTitle: document.getElementById('fw-level-title'),
    fwGemsCounter: document.getElementById('fw-gems-counter'),
    fwHudLevels: document.getElementById('fw-hud-levels'),
    kcHudLvlCtrl: document.getElementById('kc-hud-lvl-ctrl'),
    btnKcLvlPrev: document.getElementById('btn-kc-lvl-prev'),
    btnKcLvlPicker: document.getElementById('btn-kc-lvl-picker'),
    btnKcLvlNext: document.getElementById('btn-kc-lvl-next'),
    kcLevelBar: document.getElementById('kc-level-bar'),
    kcLevelGrid: document.getElementById('kc-level-grid'),
    btnKcLevelDone: document.getElementById('btn-kc-level-done'),
    btnFwHudRestart: document.getElementById('btn-fw-hud-restart'),
    btnFwBgm: document.getElementById('btn-fw-bgm'),
    btnKcAvatar: document.getElementById('btn-kc-avatar'),
    btnFwLayout: document.getElementById('btn-fw-layout'),
    btnFwSidebar: document.getElementById('btn-fw-sidebar'),
    btnFwLandscape: document.getElementById('btn-fw-landscape'),
    btnFwFullscreen: document.getElementById('btn-fw-fullscreen'),
    arcadeLayoutBar: document.getElementById('arcade-layout-bar'),
    kcAvatarBar: document.getElementById('kc-avatar-bar'),
    kcAvPresets: document.getElementById('kc-av-presets'),
    btnKcAvatarDone: document.getElementById('btn-kc-avatar-done'),
    kcAvRow1: document.getElementById('kc-av-row-1'),
    kcAvRow2: document.getElementById('kc-av-row-2'),
    kcAvLabel1: document.getElementById('kc-av-label-1'),
    kcAvLabel2: document.getElementById('kc-av-label-2'),
    btnPadSmaller: document.getElementById('btn-pad-smaller'),
    padScaleSlider: document.getElementById('pad-scale-slider'),
    btnPadLarger: document.getElementById('btn-pad-larger'),
    padScaleLabel: document.getElementById('pad-scale-label'),
    btnPadReset: document.getElementById('btn-pad-reset'),
    btnPadDone: document.getElementById('btn-pad-done'),
    fwDpad: document.querySelector('#fw-touch-pad .fw-dpad'),
    kcActionBtns: document.querySelector('#kc-touch-pad .kc-action-btns'),
    btnFwSoloTry: document.getElementById('btn-fw-solo-try'),
    fwClearOverlay: document.getElementById('fw-clear-overlay'),
    fwClearMedal: document.getElementById('fw-clear-medal'),
    fwClearStars: document.getElementById('fw-clear-stars'),
    fwClearTitle: document.getElementById('fw-clear-title'),
    fwClearSub: document.getElementById('fw-clear-sub'),
    btnFwReplay: document.getElementById('btn-fw-replay'),
    btnFwNext: document.getElementById('btn-fw-next'),
    fwTouchPad: document.getElementById('fw-touch-pad'),
    btnFwLeft: document.getElementById('btn-fw-left'),
    btnFwRight: document.getElementById('btn-fw-right'),
    btnFwJump: document.getElementById('btn-fw-jump'),
    btnFwSoloSwitch: document.getElementById('btn-fw-solo-switch'),
    kcTouchPad: document.getElementById('kc-touch-pad'),
    kcJoyBase: document.getElementById('kc-joy-base'),
    kcJoyKnob: document.getElementById('kc-joy-knob'),
    btnKcSoloSwitch: document.getElementById('btn-kc-solo-switch'),
    btnKcWork: document.getElementById('btn-kc-work'),
    btnKcInteract: document.getElementById('btn-kc-interact'),
    checkCallout: document.getElementById('check-callout'),
    waitingOverlay: document.getElementById('waiting-overlay'),
    waitingTitle: document.getElementById('waiting-title'),
    waitingRoomCode: document.getElementById('waiting-room-code'),
    btnWaitingCopy: document.getElementById('btn-waiting-copy'),

    swapBar: document.getElementById('swap-bar'),
    swapBarText: document.getElementById('swap-bar-text'),
    swapBarActions: document.getElementById('swap-bar-actions'),
    btnSwapKeep: document.getElementById('btn-swap-keep'),
    btnSwapTake: document.getElementById('btn-swap-take'),

    confirmMoveBar: document.getElementById('confirm-move-bar'),
    confirmMoveLabel: document.getElementById('confirm-move-label'),
    btnCancelPreview: document.getElementById('btn-cancel-preview'),
    btnConfirmMove: document.getElementById('btn-confirm-move'),

    pendingBar: document.getElementById('pending-bar'),
    pendingBarText: document.getElementById('pending-bar-text'),
    btnCancelRequest: document.getElementById('btn-cancel-request'),

    resultBanner: document.getElementById('result-banner'),
    resultTitle: document.getElementById('result-title'),
    resultSubtitle: document.getElementById('result-subtitle'),
    btnBannerRematch: document.getElementById('btn-banner-rematch'),

    // Self
    selfCard: document.getElementById('self-card'),
    selfStone: document.getElementById('self-stone'),
    selfName: document.getElementById('self-name'),
    btnEditName: document.getElementById('btn-edit-name'),
    selfCheckTag: document.getElementById('self-check-tag'),
    selfRole: document.getElementById('self-role'),
    selfTurnBadge: document.getElementById('self-turn-badge'),
    selfScore: document.getElementById('self-score'),

    // Action bar
    btnUndo: document.getElementById('btn-undo'),
    btnUndoLabel: document.getElementById('btn-undo-label'),
    btnDraw: document.getElementById('btn-draw'),
    btnDrawLabel: document.getElementById('btn-draw-label'),
    btnResign: document.getElementById('btn-resign'),
    btnRematch: document.getElementById('btn-rematch'),
    btnRematchLabel: document.getElementById('btn-rematch-label'),
    btnConfirmMode: document.getElementById('btn-confirm-mode'),
    btnConfirmModeLabel: document.getElementById('btn-confirm-mode-label'),
    btnFwRestart: document.getElementById('btn-fw-restart'),
    btnFwSwap: document.getElementById('btn-fw-swap'),
    btnFwSwapLabel: document.getElementById('btn-fw-swap-label'),
    btnInvite: document.getElementById('btn-invite'),

    // Modals
    modalBackdrop: document.getElementById('modal-backdrop'),
    modalTitle: document.getElementById('modal-title'),
    modalDesc: document.getElementById('modal-desc'),
    modalInputWrap: document.getElementById('modal-input-wrap'),
    modalInput: document.getElementById('modal-input'),
    modalBtnCancel: document.getElementById('modal-btn-cancel'),
    modalBtnConfirm: document.getElementById('modal-btn-confirm'),

    inviteModal: document.getElementById('invite-modal'),
    btnCloseInviteModal: document.getElementById('btn-close-invite-modal'),
    inviteModalCode: document.getElementById('invite-modal-code'),
    inviteMessagePreview: document.getElementById('invite-message-preview'),
    btnCopyInviteMsg: document.getElementById('btn-copy-invite-msg'),
    btnCopyRoomOnly: document.getElementById('btn-copy-room-only'),
  };

  // ==================== APP STATE ====================
  const sound = new global.SoundEffects();

  const state = {
    ws: null,
    wsConnected: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    pingTimer: null,
    pendingAction: null,

    roomId: null,
    playerId: null,
    playerToken: null,
    room: null,

    inviteRoomFromUrl: null,
    selectedGameType: 'gomoku',
    selectedRuleMode: 'renju',
    selectedCheckersRule: 'classic',
    selectedKitchenLevel: 0,
    selectedKitchenAvatars: { 1: 'eggplant', 2: 'calf' },
    kcAvatarPickerOpen: false,
    kcLevelPickerOpen: false,
    fwSoloTry: false,
    fwSoloCompleted: new Set(),
    kcSoloTry: false,
    kcSoloCompleted: new Set(),
    kcSoloBestStars: {},
    fwFullscreen: false,
    fwLandscapeRot: false,
    sidebarHidden: (() => {
      try {
        return global.localStorage.getItem('gomoku_arcade_hide_sidebar') === '1';
      } catch {
        return false;
      }
    })(),
    padEditMode: false,
    confirmMode: loadConfirmMode(),
    showNumbers: false,
    showForbidden: true,
    showMoveHints: true,
    previewCoord: null,

    activeModalKind: null,
    modalHandlers: null,
  };

  document.addEventListener('pointerdown', () => sound.unlock(), { passive: true });
  document.addEventListener('keydown', () => sound.unlock(), { passive: true });

  // ==================== TOAST & CHECK CALLOUT ====================
  let toastTimer = null;
  function showToast(message, duration = 2600) {
    el.toast.textContent = message;
    el.toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.remove('show');
    }, duration);
  }

  let checkCalloutTimer = null;
  function flashCheckCallout() {
    el.checkCallout.classList.remove('hidden');
    if (checkCalloutTimer) clearTimeout(checkCalloutTimer);
    checkCalloutTimer = setTimeout(() => {
      el.checkCallout.classList.add('hidden');
    }, 1200);
  }

  // ==================== BOARDS INIT ====================
  const gomokuBoard = new global.GomokuBoard(el.boardCanvas, {
    onSelect: (coord) => handleGomokuTap(coord),
  });

  const xiangqiBoard = new global.XiangqiBoard(el.xiangqiCanvas, {
    onMove: ({ fromRow, fromCol, toRow, toCol }) => {
      sendWS({ type: 'move', fromRow, fromCol, toRow, toCol });
    },
    onInvalidTap: (reason) => {
      if (reason === 'NOT_YOUR_TURN') {
        showToast('现在是对方回合，请稍候');
      } else if (reason === 'MUST_RESOLVE_CHECK') {
        showToast('正在被将军，必须先应将（不能送将）');
      } else if (reason === 'ILLEGAL_TARGET') {
        showToast('该落点不符合象棋走法或会导致老将照面');
      }
    },
  });

  const checkersBoard = new global.CheckersBoard(el.checkersCanvas, {
    onMove: ({ fromQ, fromR, toQ, toR }) => {
      sendWS({ type: 'move', fromQ, fromR, toQ, toR });
    },
    onInvalidTap: (reason) => {
      if (reason === 'NOT_YOUR_TURN') {
        showToast('现在是对方回合，请稍候');
      } else if (reason === 'ILLEGAL_TARGET') {
        showToast('无法跳到该孔位，请选择高亮提示的位置');
      }
    },
  });

  const firewaterGame = new global.FirewaterGame(el.firewaterCanvas, {
    sound,
    onSyncState: (payload) => {
      sendWS({ type: 'fw_state', ...payload });
    },
    onCollectGem: (gemId) => {
      if (state.fwSoloTry) {
        renderFirewaterHudOnly();
      } else {
        sendWS({ type: 'fw_gem', gemId });
      }
    },
    onToggleLever: (leverId) => {
      sendWS({ type: 'fw_lever', leverId });
    },
    onDeath: (reason) => {
      sendWS({ type: 'fw_death', reason });
    },
    onSoloCleared: (idx) => {
      state.fwSoloCompleted.add(idx);
      const hasNext = idx + 1 < global.FirewaterLevels.LEVELS.length;
      showToast(
        hasNext
          ? `🎉 第 ${idx + 1} 关试玩通关！已解锁第 ${idx + 2} 关`
          : `🏆 全部 ${global.FirewaterLevels.LEVELS.length} 关试玩通关！快拉微信好友一起联机吧！`,
        3400
      );
      renderRoom();
    },
  });

  const kitchenGame = new global.KitchenGame(el.kitchenCanvas, {
    sound,
    onSyncPos: (payload) => {
      sendWS({ type: 'kc_pos', ...payload });
    },
    onInteract: (payload) => {
      sendWS({ type: 'kc_interact', ...payload });
    },
    onWork: (payload) => {
      sendWS({ type: 'kc_work', ...payload });
    },
    onThrow: (payload) => {
      sendWS({ type: 'kc_throw', ...payload });
    },
    onNotice: (message) => {
      showToast(message, 2000);
    },
    onSoloFinished: (idx, stats) => {
      const stars = stats ? stats.stars : 0;
      if (stars >= 1) {
        state.kcSoloCompleted.add(idx);
        state.kcSoloBestStars[idx] = Math.max(state.kcSoloBestStars[idx] || 0, stars);
      }
      const hasNext = idx + 1 < global.KitchenCore.LEVELS.length;
      if (stars >= 1) {
        showToast(
          hasNext
            ? `🍳 第 ${idx + 1} 关试玩拿到 ${stars} 星！已解锁第 ${idx + 2} 关`
            : `🏆 全部 ${global.KitchenCore.LEVELS.length} 关厨房试玩通关！快邀另一半联机营业吧！`,
          3400
        );
      } else {
        showToast('本局未达到 1 星目标，再试一次吧！', 2800);
      }
      renderRoom();
    },
  });

  function clearAllBoardSelections() {
    state.previewCoord = null;
    gomokuBoard.setPreview(null);
    xiangqiBoard.clearSelection();
    checkersBoard.clearSelection();
    firewaterGame.clearInputs();
    kitchenGame.clearInputs();
  }

  function getRoomGameType(room = state.room) {
    if (!room) return 'gomoku';
    if (room.gameType === 'xiangqi') return 'xiangqi';
    if (room.gameType === 'checkers') return 'checkers';
    if (room.gameType === 'firewater') return 'firewater';
    if (room.gameType === 'kitchen') return 'kitchen';
    return 'gomoku';
  }

  function isXiangqiRoom(room = state.room) {
    return getRoomGameType(room) === 'xiangqi';
  }

  function isCheckersRoom(room = state.room) {
    return getRoomGameType(room) === 'checkers';
  }

  function isFirewaterRoom(room = state.room) {
    return getRoomGameType(room) === 'firewater';
  }

  function isKitchenRoom(room = state.room) {
    return getRoomGameType(room) === 'kitchen';
  }

  function isArcadeRoom(room = state.room) {
    return isFirewaterRoom(room) || isKitchenRoom(room);
  }

  function resizeActiveBoard() {
    const gt = getRoomGameType();
    if (gt === 'xiangqi') {
      xiangqiBoard.resize();
    } else if (gt === 'checkers') {
      checkersBoard.resize();
    } else if (gt === 'firewater') {
      firewaterGame.resize();
    } else if (gt === 'kitchen') {
      kitchenGame.resize();
    } else {
      gomokuBoard.resize();
    }
  }

  // ==================== URL & INVITE HELPERS ====================
  function getInviteUrl(roomId) {
    const url = new URL(global.location.href);
    url.search = '';
    url.hash = '';
    if (roomId) {
      url.searchParams.set('room', roomId);
    }
    return url.toString();
  }

  function updateBrowserUrl(roomId) {
    try {
      const url = new URL(global.location.href);
      if (roomId) {
        url.searchParams.set('room', roomId);
      } else {
        url.searchParams.delete('room');
      }
      global.history.replaceState({}, '', url.toString());
    } catch {
      // ignore
    }

    if (roomId) {
      const gt = getRoomGameType();
      const titleGame =
        gt === 'xiangqi'
          ? '中国象棋'
          : gt === 'checkers'
            ? '中国跳棋'
            : gt === 'firewater'
              ? '森林冰火人'
              : gt === 'kitchen'
                ? '双人萌厨'
                : '五子棋';
      document.title = `房号 ${roomId} · 木韵${titleGame}（点开直接玩）`;
    } else {
      document.title = '木韵棋社 · 五子棋 · 象棋 · 跳棋 · 冰火人 · 双人萌厨';
    }
  }

  function buildInviteText(roomId) {
    const link = getInviteUrl(roomId);
    if (isXiangqiRoom()) {
      return `来杀一盘中国象棋！点开链接直接进房对弈：\n${link}\n房间号：${roomId}`;
    }
    if (isCheckersRoom()) {
      const cRule = state.room && state.room.ruleMode === 'super' ? '超级远跳' : '经典标准跳';
      return `来玩一局中国跳棋（${cRule}）！点开链接直接进房：\n${link}\n房间号：${roomId}`;
    }
    if (isFirewaterRoom()) {
      return `来一起双人闯关森林冰火人！你控冰娃我控火娃，点开直接进房：\n${link}\n房间号：${roomId}`;
    }
    if (isKitchenRoom()) {
      return `来和我开一家「双人萌厨」小馆（迷你胡闹厨房）！切菜煮锅传菜冲三星，点开直接进房：\n${link}\n房间号：${roomId}`;
    }
    const modeLabel =
      state.room && state.room.ruleMode === 'free' ? '休闲无禁手' : '正规赛事（有禁手）';
    return `来下一局${modeLabel}五子棋！点开链接直接进房对弈：\n${link}\n房间号：${roomId}`;
  }

  function getSavedNickname() {
    try {
      return global.localStorage.getItem(NICKNAME_KEY) || '';
    } catch {
      return '';
    }
  }

  function saveNickname(name) {
    try {
      global.localStorage.setItem(NICKNAME_KEY, name);
    } catch {
      // ignore
    }
  }

  // ==================== WEBSOCKET CONNECTION ====================
  function setConnectionUI(status) {
    const dot = el.lobbyConnStatus.querySelector('.status-dot');
    const text = el.lobbyConnStatus.querySelector('.conn-text');

    if (status === 'online') {
      dot.className = 'status-dot online';
      text.textContent = '已连接，随时开局';
      el.roomConnDot.className = 'status-dot online';
      el.roomConnDot.title = '连接正常';
    } else if (status === 'connecting') {
      dot.className = 'status-dot';
      text.textContent = '正在连接服务器...';
      el.roomConnDot.className = 'status-dot';
      el.roomConnDot.title = '连接中';
    } else {
      dot.className = 'status-dot offline';
      text.textContent = '连接断开，正在重连...';
      el.roomConnDot.className = 'status-dot offline';
      el.roomConnDot.title = '正在重连';
    }
  }

  function connectWS() {
    if (state.ws && (state.ws.readyState === WebSocket.OPEN || state.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    setConnectionUI('connecting');
    const protocol = global.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${global.location.host}/ws`;

    const ws = new WebSocket(wsUrl);
    state.ws = ws;

    ws.addEventListener('open', () => {
      state.wsConnected = true;
      state.reconnectAttempts = 0;
      setConnectionUI('online');
      startPingLoop();

      if (state.roomId && state.playerToken) {
        sendWS({
          type: 'reconnect',
          roomId: state.roomId,
          playerToken: state.playerToken,
        });
      } else if (state.pendingAction) {
        const action = state.pendingAction;
        state.pendingAction = null;
        sendWS(action);
      }
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      handleServerMessage(msg);
    });

    ws.addEventListener('close', () => {
      state.wsConnected = false;
      stopPingLoop();
      setConnectionUI('offline');
      scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // handled by close
    });
  }

  function scheduleReconnect() {
    if (state.reconnectTimer) return;
    const delay = Math.min(5000, 800 * Math.pow(1.45, state.reconnectAttempts));
    state.reconnectAttempts += 1;
    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      connectWS();
    }, delay);
  }

  function startPingLoop() {
    stopPingLoop();
    state.pingTimer = setInterval(() => {
      if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        sendWS({ type: 'ping' });
      }
    }, 20000);
  }

  function stopPingLoop() {
    if (state.pingTimer) {
      clearInterval(state.pingTimer);
      state.pingTimer = null;
    }
  }

  function sendWS(payload) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify(payload));
      return true;
    }
    state.pendingAction = payload;
    connectWS();
    return false;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      sound.resumeTempleBgmForVisibility();
      if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
        connectWS();
      } else {
        sendWS({ type: 'ping' });
      }
    } else {
      sound.pauseTempleBgmForVisibility();
    }
  });

  global.addEventListener('online', () => {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      connectWS();
    }
  });

  // ==================== SERVER MESSAGE HANDLING ====================
  function handleServerMessage(msg) {
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case 'pong':
        return;

      case 'fw_peer':
        firewaterGame.applyPeerUpdate(msg);
        return;

      case 'fw_event':
        if (state.room && msg.firewater) {
          state.room.firewater = msg.firewater;
          firewaterGame.applyServerEvent(msg);
          renderFirewaterHudOnly();
        }
        return;

      case 'kc_peer':
        kitchenGame.applyPeerUpdate(msg);
        return;

      case 'kc_tick':
        if (state.room && msg.kitchen) {
          state.room.kitchen = msg.kitchen;
          kitchenGame.applyServerTick(msg);
          renderKitchenHudOnly();
        }
        return;

      case 'kc_event':
        if (state.room && msg.kitchen) {
          state.room.kitchen = msg.kitchen;
          kitchenGame.applyServerEvent(msg);
          renderKitchenHudOnly();
        }
        return;

      case 'kc_notice':
        if (msg.message) showToast(msg.message, 2000);
        if (msg.effect === 'wrong') sound.playBurnWarn();
        return;

      case 'joined': {
        state.roomId = msg.roomId;
        state.playerId = msg.playerId;
        state.playerToken = msg.playerToken;
        state.room = msg.state;
        state.fwSoloTry = false;
        state.kcSoloTry = false;
        clearAllBoardSelections();

        saveToken(msg.roomId, msg.playerToken);
        updateBrowserUrl(msg.roomId);
        showRoomView();
        syncFirewaterFromRoom(true);
        syncKitchenFromRoom(true);
        renderRoom();

        if (msg.reconnected) {
          showToast('已恢复对局连接');
        }
        return;
      }

      case 'state': {
        state.room = msg.state;
        handleRoomEvent(msg.event, msg.state);
        renderRoom();
        return;
      }

      case 'left': {
        clearCurrentRoomToLobby();
        return;
      }

      case 'error': {
        showToast(msg.message || '操作失败');
        if (
          (msg.code === 'ROOM_NOT_FOUND' || msg.code === 'INVALID_SESSION') &&
          state.roomId
        ) {
          clearToken(state.roomId);
          clearCurrentRoomToLobby();
        }
        return;
      }

      default:
        return;
    }
  }

  function handleRoomEvent(event, room) {
    if (!event) return;
    const self = room.players.find((p) => p.isSelf);
    const xiangqiMode = isXiangqiRoom(room);
    const checkersMode = isCheckersRoom(room);
    const fwMode = isFirewaterRoom(room);
    const kcMode = isKitchenRoom(room);

    switch (event.kind) {
      case 'player_joined':
        if (fwMode) {
          state.fwSoloTry = false;
          syncFirewaterFromRoom(true);
        }
        if (kcMode) {
          state.kcSoloTry = false;
          syncKitchenFromRoom(true);
        }
        if (event.playerId !== state.playerId) {
          sound.playNotice();
          showToast(
            kcMode
              ? `「${event.nickname}」加入萌厨小馆，双人营业开始！`
              : fwMode
                ? `「${event.nickname}」加入神殿，双人闯关开始！`
                : `「${event.nickname}」已加入房间，对局开始！`
          );
        }
        break;

      case 'kc_restarted':
        syncKitchenFromRoom(true);
        showToast(`「${event.byNickname || '主厨'}」重新开始了本关营业`);
        break;

      case 'kc_level_changed':
        syncKitchenFromRoom(true);
        sound.playNotice();
        showToast(`已切换到第 ${event.levelIndex + 1} 关餐厅`);
        break;

      case 'kc_roles_swapped':
        syncKitchenFromRoom(true);
        sound.playNotice();
        showToast('双方已互换萌厨角色位置！');
        break;

      case 'kc_avatar_changed':
        syncKitchenFromRoom(false);
        sound.playNotice();
        showToast(`「${event.byNickname || '主厨'}」切换了萌厨形象！`);
        break;

      case 'kc_round_finished':
        syncKitchenFromRoom(false);
        if (event.stats && event.stats.passed) {
          sound.playLevelClear();
          showToast(`🍳 「${event.levelName}」打烊结算：${event.stats.stars} 颗星 · ${event.stats.score} 分！`, 3600);
        } else {
          sound.playNotice();
          showToast(`「${event.levelName}」本局 ${event.stats?.score || 0} 分，再冲一次拿下三星！`, 3200);
        }
        break;

      case 'fw_restarted': {
        syncFirewaterFromRoom(true);
        if (event.reason === 'lava') {
          showToast('冰娃碰到熔岩啦，本关重新开始！');
        } else if (event.reason === 'water') {
          showToast('火娃碰到冰水啦，本关重新开始！');
        } else if (event.reason === 'poison') {
          showToast('踩到剧毒绿沼啦，本关重新开始！');
        } else {
          showToast(`「${event.byNickname || '玩家'}」重开了本关`);
        }
        break;
      }

      case 'fw_level_changed':
        syncFirewaterFromRoom(true);
        sound.playNotice();
        showToast(`已切换到第 ${event.levelIndex + 1} 关`);
        break;

      case 'fw_roles_swapped':
        syncFirewaterFromRoom(true);
        sound.playNotice();
        showToast('双方已互换火娃 / 冰娃角色！');
        break;

      case 'fw_level_cleared':
        syncFirewaterFromRoom(false);
        sound.playLevelClear();
        showToast(`🎉 恭喜通关「${event.levelName}」！评级 ${event.clearStats?.grade || 'A'}`, 3500);
        break;

      case 'player_reconnected':
        if (event.playerId !== state.playerId) {
          showToast(`「${event.nickname}」已回到对局`);
        }
        break;

      case 'opponent_disconnected':
        if (event.playerId !== state.playerId) {
          showToast(`「${event.nickname}」暂时离开，等待重连...`);
        }
        break;

      case 'opponent_left':
        closeGenericModal();
        clearAllBoardSelections();
        sound.playNotice();
        showToast(`「${event.nickname}」已退出房间`);
        break;

      case 'move':
        state.previewCoord = null;
        gomokuBoard.setPreview(null);
        if (xiangqiMode && event.inCheck) {
          sound.playCheck();
          flashCheckCallout();
        } else if (xiangqiMode && event.captured) {
          sound.playCapture();
        } else if (checkersMode) {
          sound.playHop(event.hopCount || 1);
          if (event.hopCount >= 2) {
            showToast(`漂亮！${event.hopCount} 连跳！`, 1800);
          }
        } else {
          sound.playStone(event.byPlayerId === state.playerId);
        }
        break;

      case 'swap_prompt':
        state.previewCoord = null;
        gomokuBoard.setPreview(null);
        sound.playStone(event.byPlayerId === state.playerId);
        if (self && self.color === 2) {
          showToast('已落第 3 手！轮到你决定是否三手交换黑白');
        } else {
          showToast('第 3 手已落，等待白方决定是否互换黑白');
        }
        break;

      case 'swap_accepted':
        sound.playNotice();
        showToast(`「${event.byNickname}」选择三手交换，双方已互换黑白！`);
        break;

      case 'swap_declined':
        sound.playNotice();
        showToast(`「${event.byNickname}」保持白棋，对局继续`);
        break;

      case 'game_over': {
        clearAllBoardSelections();
        closeGenericModal();
        const didWin = self && event.winner === self.color;
        sound.playWin(didWin || event.winner === 0);
        if (event.winReason === 'draw') {
          showToast('棋盘已满，本局和棋！');
        } else if (event.winReason === 'checkmate') {
          showToast(didWin ? '绝杀获胜！精彩对局！' : `「${event.winnerNickname}」绝杀获胜`);
        } else if (event.winReason === 'stalemate') {
          showToast(didWin ? '困毙对手获胜！' : `「${event.winnerNickname}」困毙获胜`);
        } else if (event.winReason === 'camp_filled') {
          showToast(didWin ? '🎉 10 颗弹珠率先全部归位获胜！' : `「${event.winnerNickname}」率先全员归位获胜`);
        } else {
          showToast(didWin ? '恭喜你，五子连珠获胜！' : `「${event.winnerNickname}」五子连珠获胜`);
        }
        break;
      }

      case 'resigned': {
        clearAllBoardSelections();
        closeGenericModal();
        const didWin = self && event.winner === self.color;
        sound.playWin(didWin);
        if (event.byPlayerId === state.playerId) {
          showToast('你已认输，点击「再来一局」可再战');
        } else {
          showToast(`「${event.byNickname}」已认输，你获得了胜利！`);
        }
        break;
      }

      case 'draw_requested':
        if (event.fromPlayerId !== state.playerId) {
          sound.playNotice();
        }
        break;

      case 'draw_accepted':
        closeGenericModal();
        clearAllBoardSelections();
        sound.playWin(true);
        showToast('双方协议和棋！');
        break;

      case 'draw_rejected':
        closeGenericModal();
        showToast(`「${event.byNickname}」拒绝了求和请求，继续对弈`);
        break;

      case 'undo_requested':
        if (event.fromPlayerId !== state.playerId) {
          sound.playNotice();
        }
        break;

      case 'undo_accepted':
        clearAllBoardSelections();
        closeGenericModal();
        sound.playNotice();
        showToast(`悔棋成功，已撤回 ${event.steps} 步`);
        break;

      case 'undo_rejected':
        closeGenericModal();
        showToast(`「${event.byNickname}」拒绝了悔棋请求`);
        break;

      case 'rematch_requested':
        if (event.fromPlayerId !== state.playerId) {
          sound.playNotice();
        }
        break;

      case 'rematch_started':
        clearAllBoardSelections();
        closeGenericModal();
        sound.playNotice();
        showToast(
          xiangqiMode
            ? `第 ${event.round} 局开始！双方已互换红黑先后手`
            : checkersMode
              ? `第 ${event.round} 局开始！双方已互换红蓝先后手`
              : `第 ${event.round} 局开始！双方已互换黑白先后手`
        );
        break;

      case 'rematch_rejected':
        closeGenericModal();
        showToast(`「${event.byNickname}」暂未开始新一局`);
        break;

      case 'request_cancelled':
        closeGenericModal();
        if (event.byNickname && self && event.byNickname !== self.nickname) {
          showToast('对方撤回了请求');
        }
        break;

      default:
        break;
    }
  }

  // ==================== VIEW SWITCHING ====================
  function showRoomView() {
    el.lobbyView.classList.add('hidden');
    el.roomView.classList.remove('hidden');
    requestAnimationFrame(() => resizeActiveBoard());
  }

  function syncFirewaterFromRoom(resetChars = false) {
    if (!state.room || !isFirewaterRoom()) {
      firewaterGame.stop();
      if (!isKitchenRoom()) sound.stopTempleBgm();
      return;
    }
    const { self } = getPlayers();
    const names = { 1: '火娃', 2: '冰娃' };
    for (const p of state.room.players) {
      names[p.color] = p.nickname;
    }
    const isSolo = state.room.status === 'waiting' && state.fwSoloTry;
    firewaterGame.setSoloMode(isSolo);
    firewaterGame.applyServerMeta({
      selfColor: self ? self.color : 1,
      names,
      firewaterState: state.room.firewater,
      resetChars,
    });
    if (state.room.status === 'playing' || isSolo) {
      firewaterGame.start();
      sound.startTempleBgm();
    } else {
      firewaterGame.stop();
      sound.stopTempleBgm();
      firewaterGame.render();
    }
  }

  function getActiveKitchenAvatars() {
    const KC = global.KitchenCore;
    if (state.room && state.room.kitchen && state.room.kitchen.avatars) {
      return KC.sanitizeAvatars(state.room.kitchen.avatars);
    }
    return KC.sanitizeAvatars(kitchenGame.avatars);
  }

  function getKitchenAvatarMeta(color) {
    const KC = global.KitchenCore;
    const avs = getActiveKitchenAvatars();
    const id = avs[color === 2 ? 2 : 1];
    return KC.AVATARS[id] || KC.AVATARS.eggplant;
  }

  function syncKitchenFromRoom(resetChefs = false) {
    if (!state.room || !isKitchenRoom()) {
      kitchenGame.stop();
      if (!isFirewaterRoom()) sound.stopKitchenBgm();
      return;
    }
    const { self } = getPlayers();
    const avatars = getActiveKitchenAvatars();
    const KC = global.KitchenCore;
    const names = {
      1: KC.AVATARS[avatars[1]].name,
      2: KC.AVATARS[avatars[2]].name,
    };
    for (const p of state.room.players) {
      names[p.color] = p.nickname;
    }
    const isSolo = state.room.status === 'waiting' && state.kcSoloTry;
    kitchenGame.setSoloMode(isSolo);
    const initialIdx = state.room.kitchen ? state.room.kitchen.levelIndex : 0;
    kitchenGame.applyServerMeta({
      selfColor: self ? self.color : 1,
      names,
      avatars,
      kitchenState: isSolo ? null : state.room.kitchen,
      resetChefs,
    });
    if (isSolo && resetChefs) {
      kitchenGame.loadLevel(initialIdx, null, { resetChefs: true });
    }
    if (state.room.status === 'playing' || isSolo) {
      kitchenGame.start();
      sound.startKitchenBgm();
    } else {
      kitchenGame.stop();
      sound.stopKitchenBgm();
      kitchenGame.render();
    }
  }

  function renderKitchenHudOnly() {
    if (!state.room || !isKitchenRoom()) return;
    const isSolo = state.room.status === 'waiting' && state.kcSoloTry;
    const kc = isSolo ? kitchenGame.state : state.room.kitchen;
    if (!kc) return;
    const lvl = global.KitchenCore.LEVELS[kc.levelIndex] || global.KitchenCore.LEVELS[0];
    const stars = global.KitchenCore.computeStars(kc.score || 0, kc.levelIndex);
    const starText = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    el.fwLevelTitle.textContent = `第 ${kc.levelIndex + 1} 关 · ${lvl.name}`;
    el.fwGemsCounter.textContent = `${starText} ${kc.score || 0}分 · 已出${kc.servedCount || 0}盘`;
  }

  function getKitchenMaxUnlocked() {
    // All 4 Kitchen levels are freely selectable!
    return global.KitchenCore.LEVELS.length - 1;
  }

  function renderFirewaterHudOnly() {
    if (!state.room || !state.room.firewater) return;
    const fw = state.room.firewater;
    const lvl = global.FirewaterLevels.LEVELS[fw.levelIndex] || global.FirewaterLevels.LEVELS[0];
    const totalFire = lvl.gems.filter((g) => g.type === 'fire').length;
    const totalWater = lvl.gems.filter((g) => g.type === 'water').length;
    let fireCount = fw.fireGems;
    let waterCount = fw.waterGems;
    if (state.fwSoloTry) {
      fireCount = lvl.gems.filter((g) => g.type === 'fire' && firewaterGame.collectedGems.has(g.id)).length;
      waterCount = lvl.gems.filter((g) => g.type === 'water' && firewaterGame.collectedGems.has(g.id)).length;
    }
    el.fwLevelTitle.textContent = `第 ${fw.levelIndex + 1} 关 · ${lvl.name}`;
    el.fwGemsCounter.textContent = `🔥 ${fireCount}/${totalFire} · 💧 ${waterCount}/${totalWater}`;
  }

  function getFirewaterMaxUnlocked() {
    if (!state.room || !state.room.firewater) return 0;
    const total = state.room.firewater.totalLevels || global.FirewaterLevels.LEVELS.length;
    if (state.room.status === 'waiting' && state.fwSoloTry) {
      let u = 0;
      while (u < total - 1 && state.fwSoloCompleted.has(u)) {
        u += 1;
      }
      return u;
    }
    return Number(state.room.firewater.maxUnlockedLevel) || 0;
  }

  function setFirewaterFullscreen(enabled, { landscapeRotate = false } = {}) {
    const next = Boolean(enabled) && isArcadeRoom();
    const isCurrentlyPortrait = global.innerHeight > global.innerWidth;
    const shouldRotate = next && landscapeRotate && isCurrentlyPortrait;

    state.fwFullscreen = next;
    state.fwLandscapeRot = shouldRotate;

    el.roomView.classList.toggle('fw-immersive', next);
    el.roomView.classList.toggle('fw-landscape-rot', shouldRotate);
    el.btnFwFullscreen.classList.toggle('active', next && !shouldRotate);
    el.btnFwFullscreen.textContent = next && !shouldRotate ? '退出全屏' : '全屏';
    el.btnFwLandscape.classList.toggle('active', shouldRotate);
    el.btnFwLandscape.textContent = shouldRotate ? '恢复竖屏' : '横屏';

    if (next) {
      if (!document.fullscreenElement && el.roomView.requestFullscreen) {
        el.roomView.requestFullscreen()
          .then(() => {
            if (landscapeRotate && global.screen?.orientation?.lock) {
              global.screen.orientation.lock('landscape').catch(() => {});
            }
          })
          .catch(() => {});
      }
    } else {
      if (global.screen?.orientation?.unlock) {
        try {
          global.screen.orientation.unlock();
        } catch {
          // ignore
        }
      }
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }

    requestAnimationFrame(() => resizeActiveBoard());
    setTimeout(() => resizeActiveBoard(), 140);
  }

  // If the phone physically rotates to landscape while manual 90deg rotation is active,
  // remove CSS rotation so it never double-rotates.
  global.addEventListener('resize', () => {
    if (state.fwLandscapeRot && global.innerWidth >= global.innerHeight) {
      state.fwLandscapeRot = false;
      el.roomView.classList.remove('fw-landscape-rot');
      el.btnFwLandscape.classList.remove('active');
      el.btnFwLandscape.textContent = '横屏';
    }
    if (state.room) {
      requestAnimationFrame(() => resizeActiveBoard());
    }
  });

  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && state.fwFullscreen) {
      state.fwFullscreen = false;
      state.fwLandscapeRot = false;
      el.roomView.classList.remove('fw-immersive', 'fw-landscape-rot');
      el.btnFwFullscreen.classList.remove('active');
      el.btnFwFullscreen.textContent = '全屏';
      el.btnFwLandscape.classList.remove('active');
      el.btnFwLandscape.textContent = '横屏';
      requestAnimationFrame(() => resizeActiveBoard());
    }
  });

  function clearCurrentRoomToLobby() {
    if (state.fwFullscreen) {
      setFirewaterFullscreen(false);
    }
    if (state.padEditMode) {
      setPadEditMode(false);
    }
    state.roomId = null;
    state.playerId = null;
    state.playerToken = null;
    state.room = null;
    state.fwSoloTry = false;
    state.fwSoloCompleted.clear();
    state.kcSoloTry = false;
    state.kcSoloCompleted.clear();
    state.kcSoloBestStars = {};
    firewaterGame.stop();
    kitchenGame.stop();
    sound.stopTempleBgm();
    clearAllBoardSelections();
    closeGenericModal();
    closeInviteModal();
    updateBrowserUrl(null);

    el.roomView.classList.add('hidden');
    el.lobbyView.classList.remove('hidden');
    el.inviteEntryBox.classList.add('hidden');
    el.lobbyStandardActions.classList.remove('hidden');
  }

  // ==================== RENDERING ROOM ====================
  function getPlayers() {
    if (!state.room) return { self: null, opponent: null };
    const self = state.room.players.find((p) => p.isSelf) || null;
    const opponent = state.room.players.find((p) => !p.isSelf) || null;
    return { self, opponent };
  }

  function isMyTurn() {
    const { self } = getPlayers();
    return Boolean(
      state.room &&
      state.room.status === 'playing' &&
      state.room.phase !== 'swap_decision' &&
      self &&
      state.room.turn === self.color &&
      !(
        state.room.pendingRequest &&
        (state.room.pendingRequest.type === 'undo' || state.room.pendingRequest.type === 'draw')
      )
    );
  }

  function renderStoneBadge(badgeEl, gameType, color) {
    if (gameType === 'xiangqi') {
      badgeEl.className = `stone-badge ${color === 1 ? 'xiangqi-red' : 'xiangqi-black'}`;
      badgeEl.textContent = color === 1 ? '帅' : '将';
    } else if (gameType === 'checkers') {
      badgeEl.className = `stone-badge ${color === 1 ? 'marble-red' : 'marble-blue'}`;
      badgeEl.textContent = '';
    } else if (gameType === 'firewater') {
      badgeEl.className = `stone-badge ${color === 1 ? 'fw-fire' : 'fw-water'}`;
      badgeEl.textContent = color === 1 ? '🔥' : '💧';
    } else if (gameType === 'kitchen') {
      badgeEl.className = `stone-badge ${color === 1 ? 'kc-red' : 'kc-blue'}`;
      badgeEl.textContent = getKitchenAvatarMeta(color).emoji;
    } else {
      badgeEl.className = `stone-badge ${color === 1 ? 'black' : 'white'}`;
      badgeEl.textContent = '';
    }
  }

  function renderRoom() {
    const room = state.room;
    if (!room) return;

    const gameType = getRoomGameType(room);
    const xiangqiMode = gameType === 'xiangqi';
    const checkersMode = gameType === 'checkers';
    const fwMode = gameType === 'firewater';
    const kcMode = gameType === 'kitchen';
    const arcadeMode = fwMode || kcMode;
    const gomokuMode = gameType === 'gomoku';
    const isRenju = gomokuMode && room.ruleMode !== 'free';
    const { self, opponent } = getPlayers();
    const myTurn = isMyTurn();

    // Switch visible canvas & board frame mode
    el.roomView.classList.toggle('firewater-room', arcadeMode);
    el.roomView.classList.toggle('kitchen-room', kcMode);
    el.roomView.classList.toggle('sidebar-hidden', arcadeMode && state.sidebarHidden);
    if (el.btnFwSidebar) {
      el.btnFwSidebar.classList.toggle('active', state.sidebarHidden);
      el.btnFwSidebar.textContent = state.sidebarHidden ? '显示侧栏' : '隐藏侧栏';
    }
    if (arcadeMode) {
      applySavedPadLayout();
    }
    el.boardFrame.classList.toggle('xiangqi-frame', xiangqiMode);
    el.boardFrame.classList.toggle('firewater-frame', arcadeMode);
    el.boardFrame.classList.toggle('kitchen-frame', kcMode);
    el.boardCanvas.classList.toggle('hidden', !gomokuMode);
    el.xiangqiCanvas.classList.toggle('hidden', !xiangqiMode);
    el.checkersCanvas.classList.toggle('hidden', !checkersMode);
    el.firewaterCanvas.classList.toggle('hidden', !fwMode);
    el.kitchenCanvas.classList.toggle('hidden', !kcMode);

    // Arcade HUD & Touch pads
    el.fwHud.classList.toggle('hidden', !arcadeMode);
    if (el.fwHudLevels) el.fwHudLevels.classList.toggle('hidden', !fwMode);
    if (el.kcHudLvlCtrl) el.kcHudLvlCtrl.classList.toggle('hidden', !kcMode);
    if (el.btnKcAvatar) {
      el.btnKcAvatar.classList.toggle('hidden', !kcMode);
      el.btnKcAvatar.classList.toggle('active', kcMode && state.kcAvatarPickerOpen);
    }
    if (!kcMode && state.kcAvatarPickerOpen) {
      state.kcAvatarPickerOpen = false;
    }
    if (!kcMode && state.kcLevelPickerOpen) {
      state.kcLevelPickerOpen = false;
    }
    if (el.btnKcLvlPicker) {
      el.btnKcLvlPicker.classList.toggle('active', kcMode && state.kcLevelPickerOpen);
    }
    if (el.kcLevelBar) {
      el.kcLevelBar.classList.toggle('hidden', !(kcMode && state.kcLevelPickerOpen));
    }
    if (el.kcAvatarBar) {
      el.kcAvatarBar.classList.toggle('hidden', !(kcMode && state.kcAvatarPickerOpen));
      if (kcMode && state.kcAvatarPickerOpen) {
        const avs = getActiveKitchenAvatars();
        const isWaiting = room.status === 'waiting';
        const myColor = self ? self.color : 1;
        if (el.kcAvRow1) el.kcAvRow1.classList.toggle('hidden', !isWaiting && myColor !== 1);
        if (el.kcAvRow2) el.kcAvRow2.classList.toggle('hidden', !isWaiting && myColor !== 2);
        if (el.kcAvLabel1) el.kcAvLabel1.textContent = isWaiting ? '红方' : '我的角色';
        if (el.kcAvLabel2) el.kcAvLabel2.textContent = isWaiting ? '蓝方' : '我的角色';
        el.kcAvatarBar.querySelectorAll('.kc-pair-btn').forEach((btn) => {
          btn.classList.toggle('hidden', !isWaiting);
          const match = btn.dataset.p1 === avs[1] && btn.dataset.p2 === avs[2];
          btn.classList.toggle('active', match);
        });
        const titleEl = el.kcAvatarBar.querySelector('.kc-av-title');
        if (titleEl) titleEl.textContent = isWaiting ? '一键套装' : '选择我的萌厨形象';
        el.kcAvatarBar.querySelectorAll('.kc-av-btn').forEach((btn) => {
          const c = Number(btn.dataset.color);
          btn.classList.toggle('active', avs[c] === btn.dataset.avatar);
        });
      }
    }
    el.fwTouchPad.classList.toggle('hidden', !fwMode);
    el.kcTouchPad.classList.toggle('hidden', !kcMode);
    el.btnFwSoloTry.classList.toggle('hidden', !arcadeMode);
    el.btnFwSoloTry.textContent = kcMode
      ? '好友未到？先单人控双厨试玩'
      : '好友未到？先单人控双角色试玩';

    // Header
    el.headerRoomCode.textContent = formatRoomCode(room.roomId);
    el.waitingRoomCode.textContent = formatRoomCode(room.roomId);
    el.waitingTitle.textContent = xiangqiMode
      ? '等待好友加入象棋房'
      : checkersMode
        ? '等待好友加入跳棋房'
        : fwMode
          ? '等待搭档加入森林神殿'
          : kcMode
            ? '等待搭档加入萌厨小馆'
            : '等待好友加入五子棋房';

    el.btnToggleForbidden.classList.toggle('hidden', !isRenju);
    el.btnToggleForbidden.classList.toggle('active', state.showForbidden);
    el.btnToggleHints.classList.toggle('hidden', gomokuMode || arcadeMode);
    el.btnToggleHints.classList.toggle('active', state.showMoveHints);
    el.btnToggleNumbers.classList.toggle('hidden', !gomokuMode);
    el.btnToggleNumbers.classList.toggle('active', state.showNumbers);

    // Waiting overlay (can be dismissed in Firewater or Kitchen solo try mode)
    const showWaiting =
      room.status === 'waiting' && !(fwMode && state.fwSoloTry) && !(kcMode && state.kcSoloTry);
    el.waitingOverlay.classList.toggle('hidden', !showWaiting);

    const campProgress = room.campProgress || { 1: 0, 2: 0 };

    // Self card
    if (self) {
      el.selfName.textContent = self.nickname;
      renderStoneBadge(el.selfStone, gameType, self.color);
      if (xiangqiMode) {
        el.selfRole.textContent = `${self.color === 1 ? '红方 · 先手' : '黑方 · 后手'} · 第 ${room.round} 局 · 中国象棋`;
      } else if (checkersMode) {
        const modeTag = room.ruleMode === 'super' ? '超级远跳' : '经典跳棋';
        const done = campProgress[self.color] || 0;
        el.selfRole.textContent = `${self.color === 1 ? '红方 · 先手' : '蓝方 · 后手'} · 归位 ${done}/10 · ${modeTag}`;
      } else if (fwMode) {
        el.selfRole.textContent = `${self.color === 1 ? '火娃（踏熔岩 · 怕冰水）' : '冰娃（渡冰水 · 怕熔岩）'}`;
      } else if (kcMode) {
        const selfAv = getKitchenAvatarMeta(self.color);
        el.selfRole.textContent = `${selfAv.name} · 双人协作营业`;
      } else {
        const ruleShort = isRenju ? '赛事禁手' : '无禁手';
        el.selfRole.textContent = `${self.color === 1 ? '黑棋 · 先手' : '白棋 · 后手'} · 第 ${room.round} 局 · ${ruleShort}`;
      }
      el.selfScore.textContent = String(self.score);
      el.selfCard.classList.toggle('active-turn', !arcadeMode && room.status === 'playing' && room.turn === self.color);
      el.selfTurnBadge.classList.toggle('hidden', arcadeMode || !(room.status === 'playing' && room.turn === self.color));
      el.selfCheckTag.classList.toggle(
        'hidden',
        !(xiangqiMode && room.status === 'playing' && room.inCheck && room.turn === self.color)
      );
    }

    // Opponent card
    if (opponent) {
      el.opponentName.textContent = opponent.nickname;
      renderStoneBadge(el.opponentStone, gameType, opponent.color);
      if (xiangqiMode) {
        el.opponentRole.textContent = opponent.color === 1 ? '红方 · 先手' : '黑方 · 后手';
      } else if (checkersMode) {
        const done = campProgress[opponent.color] || 0;
        el.opponentRole.textContent = `${opponent.color === 1 ? '红方 · 先手' : '蓝方 · 后手'} · 归位 ${done}/10`;
      } else if (fwMode) {
        el.opponentRole.textContent = opponent.color === 1 ? '搭档 · 火娃' : '搭档 · 冰娃';
      } else if (kcMode) {
        const oppAv = getKitchenAvatarMeta(opponent.color);
        el.opponentRole.textContent = `搭档 · ${oppAv.name}`;
      } else {
        el.opponentRole.textContent = opponent.color === 1 ? '黑棋 · 先手' : '白棋 · 后手';
      }
      el.opponentScore.textContent = String(opponent.score);
      el.opponentOnlineTag.classList.toggle('hidden', opponent.connected);
      el.opponentCard.classList.toggle('active-turn', !arcadeMode && room.status === 'playing' && room.turn === opponent.color);
      el.opponentTurnBadge.classList.toggle(
        'hidden',
        arcadeMode || !(room.status === 'playing' && room.turn === opponent.color && opponent.connected)
      );
      el.opponentCheckTag.classList.toggle(
        'hidden',
        !(xiangqiMode && room.status === 'playing' && room.inCheck && room.turn === opponent.color)
      );
    } else {
      const oppColor = self && self.color === 1 ? 2 : 1;
      el.opponentName.textContent = arcadeMode ? '等待搭档加入...' : '等待好友加入...';
      renderStoneBadge(el.opponentStone, gameType, oppColor);
      el.opponentRole.textContent = xiangqiMode
        ? oppColor === 2
          ? '黑方 · 后手'
          : '红方 · 先手'
        : checkersMode
          ? oppColor === 2
            ? '蓝方 · 后手'
            : '红方 · 先手'
          : fwMode
            ? oppColor === 2
              ? '搭档 · 冰娃'
              : '搭档 · 火娃'
            : kcMode
              ? `搭档 · ${getKitchenAvatarMeta(oppColor).name}`
              : oppColor === 2
                ? '白棋 · 后手'
                : '黑棋 · 先手';
      el.opponentScore.textContent = '0';
      el.opponentOnlineTag.classList.add('hidden');
      el.opponentCheckTag.classList.add('hidden');
      el.opponentCard.classList.remove('active-turn');
      el.opponentTurnBadge.classList.add('hidden');
    }

    // Active Board update
    if (fwMode) {
      const fw = room.firewater;
      if (fw) {
        renderFirewaterHudOnly();
        const isSolo = room.status === 'waiting' && state.fwSoloTry;
        const completedSet = isSolo
          ? state.fwSoloCompleted
          : new Set(fw.completedLevels || []);
        const maxUnlocked = getFirewaterMaxUnlocked();

        el.fwHudLevels.querySelectorAll('.fw-mini-lvl').forEach((btn) => {
          const idx = Number(btn.dataset.level);
          const inRange = idx < fw.totalLevels;
          btn.classList.toggle('hidden', !inRange);
          if (!inRange) return;
          const isUnlocked = idx <= maxUnlocked;
          const isCleared = completedSet.has(idx);
          btn.classList.toggle('active', idx === fw.levelIndex);
          btn.classList.toggle('cleared', isCleared);
          btn.classList.toggle('locked', !isUnlocked);
          if (!isUnlocked) {
            btn.textContent = `🔒${idx + 1}`;
          } else if (isCleared) {
            btn.textContent = `✓${idx + 1}`;
          } else {
            btn.textContent = String(idx + 1);
          }
        });

        const isClearedNow =
          fw.levelStatus === 'cleared' || (isSolo && firewaterGame.levelStatus === 'cleared');
        el.fwClearOverlay.classList.toggle('hidden', !isClearedNow);
        if (isClearedNow) {
          const stats = fw.clearStats;
          const hasNext = fw.levelIndex + 1 < fw.totalLevels;
          const grade = stats ? stats.grade : 'S';
          const starCount = grade === 'S' ? 3 : grade === 'A' ? 2 : 1;

          el.fwClearMedal.textContent = hasNext ? grade : '🏆';
          el.fwClearStars.querySelectorAll('.fw-star').forEach((star, i) => {
            star.classList.toggle('lit', i < starCount);
          });

          if (!hasNext) {
            el.fwClearTitle.textContent = `🎉 全部 ${fw.totalLevels} 关完美通关！`;
          } else {
            el.fwClearTitle.textContent = `第 ${fw.levelIndex + 1} 关通关！`;
          }

          if (stats) {
            const sec = Math.max(1, Math.round(stats.elapsedMs / 1000));
            el.fwClearSub.textContent = `用时 ${sec} 秒 · 收集宝石 ${stats.collectedCount}/${stats.totalGems}${hasNext ? ` · 已解锁第 ${fw.levelIndex + 2} 关` : ''}`;
          } else {
            el.fwClearSub.textContent = hasNext
              ? `试玩通关！已解锁第 ${fw.levelIndex + 2} 关`
              : `全部 ${fw.totalLevels} 关试玩通关！快邀好友联机挑战吧！`;
          }

          el.btnFwNext.classList.toggle('hidden', !hasNext);
          if (hasNext) {
            el.btnFwNext.textContent = `进入第 ${fw.levelIndex + 2} 关 →`;
          }
        }
      }

      const isSolo = room.status === 'waiting' && state.fwSoloTry;
      el.btnFwSoloSwitch.classList.toggle('hidden', !isSolo);
      if (isSolo) {
        const cur = firewaterGame.getControlledColor();
        el.btnFwSoloSwitch.textContent = cur === 1 ? '当前：火娃 · 点此切冰娃' : '当前：冰娃 · 点此切火娃';
      }

      el.confirmMoveBar.classList.add('hidden');
      el.swapBar.classList.add('hidden');
      el.resultBanner.classList.add('hidden');
    } else if (kcMode) {
      const isSolo = room.status === 'waiting' && state.kcSoloTry;
      const kc = isSolo ? kitchenGame.state : room.kitchen;
      const totalLevels = global.KitchenCore.LEVELS.length;
      if (kc) {
        renderKitchenHudOnly();
        const completedSet = isSolo
          ? state.kcSoloCompleted
          : new Set(kc.completedLevels || []);
        const bestStars = isSolo ? state.kcSoloBestStars : (kc.bestStars || {});

        if (el.btnKcLvlPicker) {
          el.btnKcLvlPicker.textContent = `选关 ${kc.levelIndex + 1}/${totalLevels} ▾`;
        }
        if (el.btnKcLvlPrev) {
          el.btnKcLvlPrev.disabled = kc.levelIndex <= 0;
        }
        if (el.btnKcLvlNext) {
          el.btnKcLvlNext.disabled = kc.levelIndex >= totalLevels - 1;
        }
        if (el.kcLevelGrid) {
          el.kcLevelGrid.querySelectorAll('.kc-lvl-tile').forEach((tile) => {
            const idx = Number(tile.dataset.level);
            const st = bestStars[idx] || 0;
            const isCleared = completedSet.has(idx) || st > 0;
            tile.classList.toggle('active', idx === kc.levelIndex);
            tile.classList.toggle('cleared', isCleared);
            const starEl = tile.querySelector('.kc-lvl-stars');
            if (starEl) {
              starEl.textContent = st > 0 ? `${'★'.repeat(st)}${'☆'.repeat(3 - st)}` : '☆☆☆';
            }
          });
        }

        const isFinished = kc.roundStatus === 'finished';
        el.fwClearOverlay.classList.toggle('hidden', !isFinished);
        if (isFinished) {
          const stats = kc.roundStats || {
            score: kc.score,
            stars: global.KitchenCore.computeStars(kc.score, kc.levelIndex),
            servedCount: kc.servedCount,
            maxCombo: kc.maxCombo,
            passed: global.KitchenCore.computeStars(kc.score, kc.levelIndex) >= 1,
          };
          const hasNext = kc.levelIndex + 1 < totalLevels;

          el.fwClearMedal.textContent = stats.stars === 3 ? '🏆' : stats.passed ? '🍳' : '😅';
          el.fwClearStars.querySelectorAll('.fw-star').forEach((star, i) => {
            star.classList.toggle('lit', i < stats.stars);
          });

          if (!stats.passed) {
            el.fwClearTitle.textContent = `第 ${kc.levelIndex + 1} 关差一点点！`;
          } else if (!hasNext) {
            el.fwClearTitle.textContent = `🎉 全部 ${totalLevels} 家星级餐厅通关！`;
          } else {
            el.fwClearTitle.textContent = `第 ${kc.levelIndex + 1} 关圆满打烊！`;
          }

          el.fwClearSub.textContent = `总分 ${stats.score} · 成功出餐 ${stats.servedCount} 盘 · 最高 ${stats.maxCombo} 连击`;
          el.btnFwNext.classList.toggle('hidden', !hasNext);
          if (hasNext) {
            el.btnFwNext.textContent = `进入第 ${kc.levelIndex + 2} 关 →`;
          }
        }
      }

      el.btnKcSoloSwitch.classList.toggle('hidden', !isSolo);
      if (isSolo) {
        const cur = kitchenGame.getControlledColor();
        const curAv = getKitchenAvatarMeta(cur).name;
        const nextAv = getKitchenAvatarMeta(cur === 1 ? 2 : 1).name;
        el.btnKcSoloSwitch.textContent = `${curAv} → 切${nextAv}`;
      }

      el.confirmMoveBar.classList.add('hidden');
      el.swapBar.classList.add('hidden');
      el.resultBanner.classList.add('hidden');
    } else if (xiangqiMode) {
      el.fwClearOverlay.classList.add('hidden');
      xiangqiBoard.setShowHints(state.showMoveHints);
      xiangqiBoard.setState({
        board: room.board,
        lastMove: room.lastMove,
        legalMoves: room.legalMoves,
        inCheck: room.inCheck,
        turn: room.turn,
        selfColor: self ? self.color : 1,
        interactive: myTurn,
      });
      el.confirmMoveBar.classList.add('hidden');
      el.swapBar.classList.add('hidden');
    } else if (checkersMode) {
      el.fwClearOverlay.classList.add('hidden');
      checkersBoard.setShowHints(state.showMoveHints);
      checkersBoard.setState({
        board: room.board,
        lastMove: room.lastMove,
        legalMoves: room.legalMoves,
        selfColor: self ? self.color : 1,
        interactive: myTurn,
      });
      el.confirmMoveBar.classList.add('hidden');
      el.swapBar.classList.add('hidden');
    } else {
      el.fwClearOverlay.classList.add('hidden');
      const isTengenGuide = Boolean(isRenju && room.moves.length === 0 && myTurn);
      gomokuBoard.setShowForbidden(isRenju && state.showForbidden);
      gomokuBoard.setState({
        moves: room.moves,
        lastMove: room.lastMove,
        winningLine: room.winningLine,
        forbiddenPoints: isRenju ? room.forbiddenPoints : [],
        tengenGuide: isTengenGuide,
        interactive: myTurn,
        selfColor: self ? self.color : 1,
      });

      if (!myTurn && state.previewCoord) {
        state.previewCoord = null;
        gomokuBoard.setPreview(null);
      }

      // Renju 3-move swap bar
      if (room.status === 'playing' && room.phase === 'swap_decision') {
        const amWhite = Boolean(self && self.color === 2);
        el.swapBar.classList.remove('hidden');
        if (amWhite) {
          el.swapBarText.textContent = '三手可交换：观察前 3 手，是否与对方互换黑白？';
          el.swapBarActions.classList.remove('hidden');
        } else {
          el.swapBarText.textContent = '三手可交换阶段：等待白方决定是否互换黑白...';
          el.swapBarActions.classList.add('hidden');
        }
      } else {
        el.swapBar.classList.add('hidden');
      }

      // Gomoku anti-misclick confirmation bar
      if (state.previewCoord && myTurn) {
        const coordName = global.formatGomokuCoord(state.previewCoord.row, state.previewCoord.col);
        el.confirmMoveLabel.textContent = `预选落点 ${coordName}（再点一次或点确认落子）`;
        el.confirmMoveBar.classList.remove('hidden');
      } else {
        el.confirmMoveBar.classList.add('hidden');
      }
    }

    // Pending requests (outbound bar vs inbound modal)
    const req = room.pendingRequest;
    const isOutboundReq = Boolean(req && self && req.fromPlayerId === self.id);
    const isInboundReq = Boolean(req && self && req.fromPlayerId !== self.id);

    if (isOutboundReq) {
      if (req.type === 'undo') {
        el.pendingBarText.textContent = `已请求悔棋（撤回 ${req.steps} 步），等待对方同意...`;
      } else if (req.type === 'draw') {
        el.pendingBarText.textContent = '已发起求和请求，等待对方回复...';
      } else {
        el.pendingBarText.textContent = '已发出「再来一局」邀请，等待对方同意...';
      }
      el.pendingBar.classList.remove('hidden');
    } else {
      el.pendingBar.classList.add('hidden');
    }

    if (isInboundReq) {
      if (req.type === 'undo' && state.activeModalKind !== 'undo_incoming') {
        openGenericModal({
          kind: 'undo_incoming',
          title: '对方请求悔棋',
          desc: `「${req.fromNickname}」请求悔棋（将撤回最近 ${req.steps} 步），是否同意？`,
          cancelText: '拒绝',
          confirmText: '同意悔棋',
          onCancel: () => sendWS({ type: 'respond_undo', accept: false }),
          onConfirm: () => sendWS({ type: 'respond_undo', accept: true }),
        });
      } else if (req.type === 'draw' && state.activeModalKind !== 'draw_incoming') {
        openGenericModal({
          kind: 'draw_incoming',
          title: '对方提议和棋',
          desc: `「${req.fromNickname}」向你请求求和，是否同意本局和棋？`,
          cancelText: '拒绝求和',
          confirmText: '同意和棋',
          onCancel: () => sendWS({ type: 'respond_draw', accept: false }),
          onConfirm: () => sendWS({ type: 'respond_draw', accept: true }),
        });
      } else if (req.type === 'rematch' && state.activeModalKind !== 'rematch_incoming') {
        const swapDesc = xiangqiMode
          ? '双方将自动互换红黑先后手'
          : checkersMode
            ? '双方将自动互换红蓝先后手'
            : '双方将自动互换黑白先后手';
        openGenericModal({
          kind: 'rematch_incoming',
          title: '再来一局邀请',
          desc: `「${req.fromNickname}」邀请再来一局！下一局${swapDesc}。`,
          cancelText: '暂不',
          confirmText: '同意开局',
          onCancel: () => sendWS({ type: 'respond_rematch', accept: false }),
          onConfirm: () => sendWS({ type: 'respond_rematch', accept: true }),
        });
      }
    } else if (
      state.activeModalKind === 'undo_incoming' ||
      state.activeModalKind === 'draw_incoming' ||
      state.activeModalKind === 'rematch_incoming'
    ) {
      closeGenericModal();
    }

    // Result banner (board games only; Firewater & Kitchen use fwClearOverlay)
    if (!arcadeMode && room.status === 'finished') {
      const winnerPlayer = room.players.find((p) => p.color === room.winner);
      const reasonMap = {
        five: '五子连珠',
        checkmate: '绝杀',
        stalemate: '困毙',
        camp_filled: '10 颗棋子全部归位',
        resign: '对方认输',
        draw: '棋盘已满和棋',
        draw_agreed: '双方协议和棋',
      };
      const reasonText = reasonMap[room.winReason] || '对局结束';

      if (room.winner === 0) {
        el.resultTitle.textContent = '本局和棋！';
      } else if (self && room.winner === self.color) {
        el.resultTitle.textContent = '🎉 恭喜你获胜！';
      } else {
        el.resultTitle.textContent = `${winnerPlayer ? winnerPlayer.nickname : '对方'} 获胜`;
      }
      el.resultSubtitle.textContent = `${reasonText} · 第 ${room.round} 局 · 共 ${room.moves.length} 步`;

      if (isOutboundReq && req.type === 'rematch') {
        el.btnBannerRematch.textContent = '等待对方...';
        el.btnBannerRematch.disabled = true;
      } else if (isInboundReq && req.type === 'rematch') {
        el.btnBannerRematch.textContent = '同意再来一局';
        el.btnBannerRematch.disabled = false;
      } else {
        el.btnBannerRematch.textContent = '再来一局';
        el.btnBannerRematch.disabled = !(opponent && opponent.connected);
      }

      el.resultBanner.classList.remove('hidden');
    } else {
      el.resultBanner.classList.add('hidden');
    }

    // Bottom action bar buttons
    const canUndo = Boolean(
      room.status === 'playing' &&
      room.phase !== 'swap_decision' &&
      self &&
      opponent &&
      opponent.connected &&
      !req &&
      (room.moves.length >= 2 || (room.moves.length === 1 && room.moves[0].color === self.color))
    );

    const canDraw = Boolean(
      !gomokuMode &&
      room.status === 'playing' &&
      opponent &&
      opponent.connected &&
      !req
    );

    if (arcadeMode) {
      el.btnUndo.classList.add('hidden');
      el.btnDraw.classList.add('hidden');
      el.btnResign.classList.add('hidden');
      el.btnRematch.classList.add('hidden');
      el.btnConfirmMode.classList.add('hidden');
      el.btnFwRestart.classList.remove('hidden');
      el.btnFwSwap.classList.remove('hidden');
      if (kcMode) {
        el.btnFwSwapLabel.textContent = room.status === 'waiting' && state.kcSoloTry ? '切换红/蓝厨' : '换角色';
      } else {
        el.btnFwSwapLabel.textContent = room.status === 'waiting' && state.fwSoloTry ? '切换火/冰' : '换角色';
      }
    } else if (room.status === 'finished') {
      el.btnFwRestart.classList.add('hidden');
      el.btnFwSwap.classList.add('hidden');
      el.btnUndo.classList.add('hidden');
      el.btnDraw.classList.add('hidden');
      el.btnResign.classList.add('hidden');
      el.btnRematch.classList.remove('hidden');
      el.btnRematch.disabled = !(opponent && opponent.connected) || (isOutboundReq && req.type === 'rematch');
      el.btnRematchLabel.textContent =
        isOutboundReq && req.type === 'rematch'
          ? '等待同意'
          : isInboundReq && req.type === 'rematch'
            ? '同意再战'
            : '再来一局';
      el.btnConfirmMode.classList.toggle('hidden', !gomokuMode);
    } else {
      el.btnFwRestart.classList.add('hidden');
      el.btnFwSwap.classList.add('hidden');
      el.btnUndo.classList.remove('hidden');
      el.btnResign.classList.remove('hidden');
      el.btnRematch.classList.add('hidden');
      el.btnDraw.classList.toggle('hidden', gomokuMode);
      el.btnConfirmMode.classList.toggle('hidden', !gomokuMode);

      if (isOutboundReq && req.type === 'undo') {
        el.btnUndo.disabled = false;
        el.btnUndoLabel.textContent = '取消悔棋';
      } else {
        el.btnUndo.disabled = !canUndo;
        el.btnUndoLabel.textContent = '悔棋';
      }

      if (isOutboundReq && req.type === 'draw') {
        el.btnDraw.disabled = false;
        el.btnDrawLabel.textContent = '取消求和';
      } else {
        el.btnDraw.disabled = !canDraw;
        el.btnDrawLabel.textContent = '求和';
      }

      el.btnResign.disabled = room.status !== 'playing';
    }

    el.btnConfirmModeLabel.textContent = state.confirmMode ? '防误触:开' : '防误触:关';
    el.btnConfirmMode.classList.toggle('active-state', state.confirmMode);
    el.iconSoundOn.classList.toggle('hidden', !sound.enabled);
    el.iconSoundOff.classList.toggle('hidden', sound.enabled);
    if (el.btnFwBgm) {
      const bgmOn = sound.enabled && sound.bgmEnabled;
      el.btnFwBgm.classList.toggle('active', bgmOn);
      el.btnFwBgm.textContent = bgmOn ? '🎵' : '🔇';
    }

    const visibleButtons = Array.from(document.querySelectorAll('.action-bar .action-btn')).filter(
      (b) => !b.classList.contains('hidden')
    ).length;
    document.querySelector('.action-bar').style.gridTemplateColumns = `repeat(${visibleButtons}, 1fr)`;

    requestAnimationFrame(() => resizeActiveBoard());
  }

  // ==================== GOMOKU BOARD INTERACTION ====================
  function handleGomokuTap(coord) {
    if (!state.room || isXiangqiRoom()) return;
    if (state.room.status !== 'playing') return;
    if (state.room.phase === 'swap_decision') {
      showToast('请先完成三手可交换选择');
      return;
    }
    if (state.room.pendingRequest && state.room.pendingRequest.type === 'undo') {
      showToast('请先处理当前的悔棋请求');
      return;
    }

    const { self } = getPlayers();
    if (!self || state.room.turn !== self.color) {
      showToast('现在是对方回合，请稍候');
      return;
    }

    if (gomokuBoard.isOccupied(coord.row, coord.col)) {
      return;
    }

    if (state.room.ruleMode !== 'free') {
      if (state.room.moves.length === 0 && (coord.row !== 7 || coord.col !== 7)) {
        showToast('正规赛事规则：黑棋第 1 手必须落在天元 H8');
        return;
      }
      if (self.color === 1) {
        const forbidden = gomokuBoard.getForbiddenAt(coord.row, coord.col);
        if (forbidden) {
          showToast(`此处为黑棋「${forbidden.label}」，正规赛事禁止落子`);
          return;
        }
      }
    }

    if (!state.confirmMode) {
      submitGomokuMove(coord.row, coord.col);
      return;
    }

    if (
      state.previewCoord &&
      state.previewCoord.row === coord.row &&
      state.previewCoord.col === coord.col
    ) {
      submitGomokuMove(coord.row, coord.col);
      return;
    }

    state.previewCoord = { row: coord.row, col: coord.col, color: self.color };
    gomokuBoard.setPreview(state.previewCoord);
    renderRoom();
  }

  function submitGomokuMove(row, col) {
    state.previewCoord = null;
    gomokuBoard.setPreview(null);
    sendWS({ type: 'move', row, col });
  }

  // ==================== MODALS ====================
  function openGenericModal({
    kind,
    title,
    desc,
    cancelText = '取消',
    confirmText = '确定',
    danger = false,
    inputValue = null,
    onCancel = null,
    onConfirm = null,
  }) {
    state.activeModalKind = kind;
    state.modalHandlers = { onCancel, onConfirm };

    el.modalTitle.textContent = title;
    el.modalDesc.textContent = desc;
    el.modalBtnCancel.textContent = cancelText;
    el.modalBtnConfirm.textContent = confirmText;
    el.modalBtnConfirm.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;

    if (inputValue !== null) {
      el.modalInputWrap.classList.remove('hidden');
      el.modalInput.value = inputValue;
    } else {
      el.modalInputWrap.classList.add('hidden');
    }

    el.modalBackdrop.classList.remove('hidden');
    if (inputValue !== null) {
      setTimeout(() => el.modalInput.focus(), 40);
    }
  }

  function closeGenericModal() {
    state.activeModalKind = null;
    state.modalHandlers = null;
    el.modalBackdrop.classList.add('hidden');
  }

  function openInviteModal() {
    if (!state.roomId) return;
    el.inviteModalCode.textContent = formatRoomCode(state.roomId);
    el.inviteMessagePreview.textContent = buildInviteText(state.roomId);
    el.inviteModal.classList.remove('hidden');
  }

  function closeInviteModal() {
    el.inviteModal.classList.add('hidden');
  }

  // ==================== LOBBY CONTROLS ====================
  el.inputNickname.value = getSavedNickname();
  el.inputNickname.addEventListener('input', () => {
    saveNickname(el.inputNickname.value.trim());
  });

  el.inputRoomId.addEventListener('input', () => {
    el.inputRoomId.value = el.inputRoomId.value.replace(/\D/g, '').slice(0, 6);
  });

  function setGameType(type) {
    state.selectedGameType =
      type === 'xiangqi'
        ? 'xiangqi'
        : type === 'checkers'
          ? 'checkers'
          : type === 'firewater'
            ? 'firewater'
            : type === 'kitchen'
              ? 'kitchen'
              : 'gomoku';
    const gt = state.selectedGameType;

    el.btnGameGomoku.classList.toggle('active', gt === 'gomoku');
    el.btnGameGomoku.setAttribute('aria-selected', String(gt === 'gomoku'));
    el.btnGameXiangqi.classList.toggle('active', gt === 'xiangqi');
    el.btnGameXiangqi.setAttribute('aria-selected', String(gt === 'xiangqi'));
    el.btnGameCheckers.classList.toggle('active', gt === 'checkers');
    el.btnGameCheckers.setAttribute('aria-selected', String(gt === 'checkers'));
    el.btnGameFirewater.classList.toggle('active', gt === 'firewater');
    el.btnGameFirewater.setAttribute('aria-selected', String(gt === 'firewater'));
    el.btnGameKitchen.classList.toggle('active', gt === 'kitchen');
    el.btnGameKitchen.setAttribute('aria-selected', String(gt === 'kitchen'));

    el.gomokuRuleSection.classList.toggle('hidden', gt !== 'gomoku');
    el.xiangqiRuleNote.classList.toggle('hidden', gt !== 'xiangqi');
    el.checkersRuleSection.classList.toggle('hidden', gt !== 'checkers');
    el.firewaterRuleSection.classList.toggle('hidden', gt !== 'firewater');
    el.kitchenRuleSection.classList.toggle('hidden', gt !== 'kitchen');

    el.btnCreateRoom.textContent =
      gt === 'xiangqi'
        ? '创建象棋房间 · 邀好友'
        : gt === 'checkers'
          ? '创建跳棋房间 · 邀好友'
          : gt === 'firewater'
            ? '创建冰火人房间 · 邀搭档'
            : gt === 'kitchen'
              ? '创建双人萌厨房间 · 邀搭档'
              : '创建五子棋房间 · 邀好友';
  }

  function setRuleMode(mode) {
    state.selectedRuleMode = mode === 'free' ? 'free' : 'renju';
    const isRenju = state.selectedRuleMode === 'renju';
    el.btnRuleRenju.classList.toggle('active', isRenju);
    el.btnRuleRenju.setAttribute('aria-checked', String(isRenju));
    el.btnRuleFree.classList.toggle('active', !isRenju);
    el.btnRuleFree.setAttribute('aria-checked', String(!isRenju));
  }

  function setCheckersRule(mode) {
    state.selectedCheckersRule = mode === 'super' ? 'super' : 'classic';
    const isClassic = state.selectedCheckersRule === 'classic';
    el.btnCheckersClassic.classList.toggle('active', isClassic);
    el.btnCheckersClassic.setAttribute('aria-checked', String(isClassic));
    el.btnCheckersSuper.classList.toggle('active', !isClassic);
    el.btnCheckersSuper.setAttribute('aria-checked', String(!isClassic));
  }

  el.btnGameGomoku.addEventListener('click', () => setGameType('gomoku'));
  el.btnGameXiangqi.addEventListener('click', () => setGameType('xiangqi'));
  el.btnGameCheckers.addEventListener('click', () => setGameType('checkers'));
  el.btnGameFirewater.addEventListener('click', () => setGameType('firewater'));
  el.btnGameKitchen.addEventListener('click', () => setGameType('kitchen'));
  el.btnRuleRenju.addEventListener('click', () => setRuleMode('renju'));
  el.btnRuleFree.addEventListener('click', () => setRuleMode('free'));
  el.btnCheckersClassic.addEventListener('click', () => setCheckersRule('classic'));
  el.btnCheckersSuper.addEventListener('click', () => setCheckersRule('super'));

  if (el.kcLobbyLevels) {
    el.kcLobbyLevels.addEventListener('click', (e) => {
      const btn = e.target.closest('.kc-lvl-pick');
      if (!btn) return;
      state.selectedKitchenLevel = Number(btn.dataset.level) || 0;
      el.kcLobbyLevels.querySelectorAll('.kc-lvl-pick').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.level) === state.selectedKitchenLevel);
      });
    });
  }

  if (el.kcLobbyAvatars) {
    el.kcLobbyAvatars.addEventListener('click', (e) => {
      const btn = e.target.closest('.kc-pair-pick');
      if (!btn) return;
      state.selectedKitchenAvatars = {
        1: btn.dataset.p1 || 'eggplant',
        2: btn.dataset.p2 || 'calf',
      };
      el.kcLobbyAvatars.querySelectorAll('.kc-pair-pick').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  }

  el.btnCreateRoom.addEventListener('click', () => {
    const nickname = el.inputNickname.value.trim();
    saveNickname(nickname);
    const ruleMode =
      state.selectedGameType === 'checkers'
        ? state.selectedCheckersRule
        : state.selectedRuleMode;
    sendWS({
      type: 'create_room',
      nickname,
      gameType: state.selectedGameType,
      ruleMode,
      levelIndex: state.selectedGameType === 'kitchen' ? state.selectedKitchenLevel : undefined,
      kitchenAvatars: state.selectedGameType === 'kitchen' ? state.selectedKitchenAvatars : undefined,
    });
  });

  el.joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const roomId = el.inputRoomId.value.replace(/\D/g, '');
    if (roomId.length !== 6) {
      showToast('请输入完整的 6 位数字房间号');
      el.inputRoomId.focus();
      return;
    }
    const nickname = el.inputNickname.value.trim();
    saveNickname(nickname);
    const savedToken = loadToken(roomId);
    sendWS({ type: 'join_room', roomId, nickname, playerToken: savedToken });
  });

  el.btnDirectJoin.addEventListener('click', () => {
    if (!state.inviteRoomFromUrl) return;
    const nickname = el.inputNickname.value.trim();
    saveNickname(nickname);
    const savedToken = loadToken(state.inviteRoomFromUrl);
    sendWS({
      type: 'join_room',
      roomId: state.inviteRoomFromUrl,
      nickname,
      playerToken: savedToken,
    });
  });

  el.btnDismissInvite.addEventListener('click', () => {
    state.inviteRoomFromUrl = null;
    updateBrowserUrl(null);
    el.inviteEntryBox.classList.add('hidden');
    el.lobbyStandardActions.classList.remove('hidden');
  });

  // ==================== ROOM CONTROLS ====================
  el.btnLeaveRoom.addEventListener('click', () => {
    if (state.room && state.room.status === 'playing') {
      openGenericModal({
        kind: 'leave_confirm',
        title: '退出当前房间？',
        desc: '对局仍在进行中，退出后本局将会结束并通知好友。',
        cancelText: '继续下棋',
        confirmText: '确认退出',
        danger: true,
        onConfirm: () => {
          clearToken(state.roomId);
          sendWS({ type: 'leave_room' });
        },
      });
    } else {
      clearToken(state.roomId);
      sendWS({ type: 'leave_room' });
    }
  });

  el.btnRoomPill.addEventListener('click', () => openInviteModal());
  el.btnInvite.addEventListener('click', () => openInviteModal());

  el.btnWaitingCopy.addEventListener('click', async () => {
    if (!state.roomId) return;
    const ok = await copyText(buildInviteText(state.roomId));
    showToast(ok ? '已复制邀请文案，快去微信粘贴发给好友！' : '复制失败，请点击右上角转发或手动复制房号');
  });

  el.btnToggleForbidden.addEventListener('click', () => {
    state.showForbidden = !state.showForbidden;
    gomokuBoard.setShowForbidden(state.showForbidden);
    renderRoom();
    showToast(state.showForbidden ? '已开启黑棋禁手红叉提示' : '已隐藏禁手红叉（仍严格执行禁手拦截）');
  });

  el.btnToggleHints.addEventListener('click', () => {
    state.showMoveHints = !state.showMoveHints;
    xiangqiBoard.setShowHints(state.showMoveHints);
    checkersBoard.setShowHints(state.showMoveHints);
    renderRoom();
    showToast(state.showMoveHints ? '已开启可走位置提示' : '已关闭落点提示（仍严格校验规则）');
  });

  el.btnToggleNumbers.addEventListener('click', () => {
    state.showNumbers = !state.showNumbers;
    gomokuBoard.setShowNumbers(state.showNumbers);
    renderRoom();
  });

  el.btnSwapKeep.addEventListener('click', () => {
    sendWS({ type: 'respond_swap', swap: false });
  });

  el.btnSwapTake.addEventListener('click', () => {
    sendWS({ type: 'respond_swap', swap: true });
  });

  el.btnToggleSound.addEventListener('click', () => {
    const on = sound.toggle();
    renderRoom();
    showToast(on ? '已开启落子音效' : '已关闭音效');
  });

  el.btnConfirmMode.addEventListener('click', () => {
    state.confirmMode = !state.confirmMode;
    try {
      global.localStorage.setItem(CONFIRM_MODE_KEY, state.confirmMode ? '1' : '0');
    } catch {
      // ignore
    }
    if (!state.confirmMode && state.previewCoord) {
      state.previewCoord = null;
      gomokuBoard.setPreview(null);
    }
    renderRoom();
    showToast(state.confirmMode ? '已开启防误触：先点选再确认落子' : '已关闭防误触：点击即落子');
  });

  el.btnCancelPreview.addEventListener('click', () => {
    state.previewCoord = null;
    gomokuBoard.setPreview(null);
    renderRoom();
  });

  el.btnConfirmMove.addEventListener('click', () => {
    if (state.previewCoord) {
      submitGomokuMove(state.previewCoord.row, state.previewCoord.col);
    }
  });

  el.btnCancelRequest.addEventListener('click', () => {
    sendWS({ type: 'cancel_request' });
  });

  el.btnUndo.addEventListener('click', () => {
    if (!state.room) return;
    const { self } = getPlayers();
    if (
      state.room.pendingRequest &&
      state.room.pendingRequest.type === 'undo' &&
      self &&
      state.room.pendingRequest.fromPlayerId === self.id
    ) {
      sendWS({ type: 'cancel_request' });
      return;
    }
    sendWS({ type: 'request_undo' });
  });

  el.btnDraw.addEventListener('click', () => {
    if (!state.room) return;
    const { self } = getPlayers();
    if (
      state.room.pendingRequest &&
      state.room.pendingRequest.type === 'draw' &&
      self &&
      state.room.pendingRequest.fromPlayerId === self.id
    ) {
      sendWS({ type: 'cancel_request' });
      return;
    }
    openGenericModal({
      kind: 'draw_confirm',
      title: '向对方请求求和？',
      desc: '发送后需对方同意才会判定本局和棋。',
      cancelText: '再下几步',
      confirmText: '发出求和',
      onConfirm: () => sendWS({ type: 'request_draw' }),
    });
  });

  el.btnResign.addEventListener('click', () => {
    openGenericModal({
      kind: 'resign',
      title: '确定要认输吗？',
      desc: '认输后本局立即判负，但随时可以和好友再来一局。',
      cancelText: '再想想',
      confirmText: '确认认输',
      danger: true,
      onConfirm: () => sendWS({ type: 'resign' }),
    });
  });

  function triggerRematch() {
    if (!state.room) return;
    const { self } = getPlayers();
    const req = state.room.pendingRequest;
    if (req && req.type === 'rematch' && self && req.fromPlayerId !== self.id) {
      sendWS({ type: 'respond_rematch', accept: true });
    } else {
      sendWS({ type: 'request_rematch' });
    }
  }

  el.btnRematch.addEventListener('click', triggerRematch);
  el.btnBannerRematch.addEventListener('click', triggerRematch);

  el.btnEditName.addEventListener('click', () => {
    const { self } = getPlayers();
    openGenericModal({
      kind: 'rename',
      title: '修改我的昵称',
      desc: '修改后会立即同步显示在好友的棋盘上。',
      cancelText: '取消',
      confirmText: '保存',
      inputValue: self ? self.nickname : getSavedNickname(),
      onConfirm: () => {
        const nextName = el.modalInput.value.trim();
        if (!nextName) {
          showToast('昵称不能为空');
          return;
        }
        saveNickname(nextName);
        el.inputNickname.value = nextName;
        sendWS({ type: 'update_nickname', nickname: nextName });
      },
    });
  });

  el.modalBtnCancel.addEventListener('click', () => {
    const handler = state.modalHandlers && state.modalHandlers.onCancel;
    closeGenericModal();
    if (handler) handler();
  });

  el.modalBtnConfirm.addEventListener('click', () => {
    const handler = state.modalHandlers && state.modalHandlers.onConfirm;
    closeGenericModal();
    if (handler) handler();
  });

  el.btnCloseInviteModal.addEventListener('click', closeInviteModal);
  el.inviteModal.addEventListener('click', (e) => {
    if (e.target === el.inviteModal) closeInviteModal();
  });

  el.btnCopyInviteMsg.addEventListener('click', async () => {
    if (!state.roomId) return;
    const ok = await copyText(buildInviteText(state.roomId));
    showToast(ok ? '已复制邀请文案，快去微信粘贴发给好友！' : '复制失败，请长按上方文字手动复制');
    if (ok) closeInviteModal();
  });

  el.btnCopyRoomOnly.addEventListener('click', async () => {
    if (!state.roomId) return;
    const ok = await copyText(state.roomId);
    showToast(ok ? `房间号 ${state.roomId} 已复制` : '复制失败，请手动记录房间号');
    if (ok) closeInviteModal();
  });

  // ==================== FIREWATER CONTROLS (TOUCH + KEYBOARD) ====================
  function bindHoldButton(btn, action) {
    const activePointers = new Set();
    const press = (e) => {
      if (state.padEditMode) return;
      e.preventDefault();
      sound.unlock();
      if (btn.setPointerCapture && e.pointerId !== undefined) {
        try {
          btn.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      activePointers.add(e.pointerId ?? 'mouse');
      btn.classList.add('pressed');
      firewaterGame.setInput(action, true);
    };
    const release = (e) => {
      activePointers.delete(e.pointerId ?? 'mouse');
      if (activePointers.size === 0) {
        btn.classList.remove('pressed');
        firewaterGame.setInput(action, false);
      }
    };
    btn.addEventListener('pointerdown', press);
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  }

  bindHoldButton(el.btnFwLeft, 'left');
  bindHoldButton(el.btnFwRight, 'right');
  bindHoldButton(el.btnFwJump, 'jump');

  global.addEventListener('keydown', (e) => {
    if (!isFirewaterRoom() || !firewaterGame.active) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;

    const code = e.code;
    if (code === 'ArrowLeft' || code === 'KeyA') {
      e.preventDefault();
      firewaterGame.setInput('left', true);
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      e.preventDefault();
      firewaterGame.setInput('right', true);
    } else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') {
      e.preventDefault();
      firewaterGame.setInput('jump', true);
    } else if (code === 'KeyR') {
      e.preventDefault();
      if (state.room && state.room.status === 'waiting' && state.fwSoloTry) {
        firewaterGame.loadLevel(firewaterGame.levelIndex, null, { resetChars: true });
      } else {
        sendWS({ type: 'fw_restart' });
      }
    } else if (code === 'Tab' || code === 'KeyQ') {
      if (state.room && state.room.status === 'waiting' && state.fwSoloTry) {
        e.preventDefault();
        firewaterGame.switchSoloRole();
        renderRoom();
      }
    }
  });

  global.addEventListener('keyup', (e) => {
    if (!isFirewaterRoom()) return;
    const code = e.code;
    if (code === 'ArrowLeft' || code === 'KeyA') {
      firewaterGame.setInput('left', false);
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      firewaterGame.setInput('right', false);
    } else if (code === 'ArrowUp' || code === 'KeyW' || code === 'Space') {
      firewaterGame.setInput('jump', false);
    }
  });

  global.addEventListener('blur', () => {
    firewaterGame.clearInputs();
    kitchenGame.clearInputs();
  });

  // ==================== CUSTOM TOUCH LAYOUT (RESIZE + DRAG) & SIDEBAR TOGGLE ====================
  const DEFAULT_PAD_LAYOUT = { scale: 1.0, lx: 0, ly: 0, rx: 0, ry: 0 };

  function padStorageKey(gt = getRoomGameType()) {
    return `gomoku_pad_layout_${gt === 'kitchen' ? 'kitchen' : 'firewater'}`;
  }

  function loadPadLayout(gt = getRoomGameType()) {
    try {
      const raw = global.localStorage.getItem(padStorageKey(gt));
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          scale: Math.max(0.7, Math.min(1.75, Number(parsed.scale) || 1.0)),
          lx: Number(parsed.lx) || 0,
          ly: Number(parsed.ly) || 0,
          rx: Number(parsed.rx) || 0,
          ry: Number(parsed.ry) || 0,
        };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_PAD_LAYOUT };
  }

  function savePadLayout(layout, gt = getRoomGameType()) {
    try {
      global.localStorage.setItem(padStorageKey(gt), JSON.stringify(layout));
    } catch {
      // ignore
    }
  }

  let currentPadLayout = { ...DEFAULT_PAD_LAYOUT };

  function applyPadLayoutVars(layout) {
    currentPadLayout = { ...layout };
    const targets = [el.fwTouchPad, el.kcTouchPad].filter(Boolean);
    for (const pad of targets) {
      pad.style.setProperty('--pad-scale', String(layout.scale));
      pad.style.setProperty('--pad-lx', `${Math.round(layout.lx)}px`);
      pad.style.setProperty('--pad-ly', `${Math.round(layout.ly)}px`);
      pad.style.setProperty('--pad-rx', `${Math.round(layout.rx)}px`);
      pad.style.setProperty('--pad-ry', `${Math.round(layout.ry)}px`);
    }
    const pct = Math.round(layout.scale * 100);
    if (el.padScaleSlider) el.padScaleSlider.value = String(pct);
    if (el.padScaleLabel) el.padScaleLabel.textContent = `${pct}%`;
  }

  function applySavedPadLayout() {
    applyPadLayoutVars(loadPadLayout());
  }

  function setPadEditMode(enabled) {
    const next = Boolean(enabled) && isArcadeRoom();
    state.padEditMode = next;
    el.roomView.classList.toggle('pad-edit-mode', next);
    if (el.arcadeLayoutBar) el.arcadeLayoutBar.classList.toggle('hidden', !next);
    if (el.btnFwLayout) el.btnFwLayout.classList.toggle('active', next);
    if (next) {
      firewaterGame.clearInputs();
      kitchenGame.clearInputs();
      applySavedPadLayout();
    }
  }

  function updatePadScalePercent(pct) {
    const clamped = Math.max(70, Math.min(175, Math.round(Number(pct) || 100)));
    const next = { ...currentPadLayout, scale: clamped / 100 };
    applyPadLayoutVars(next);
    savePadLayout(next);
  }

  function bindDraggablePadGroup(container, side) {
    if (!container) return;
    let dragId = null;
    let startClientX = 0;
    let startClientY = 0;
    let startOx = 0;
    let startOy = 0;

    container.addEventListener(
      'pointerdown',
      (e) => {
        if (!state.padEditMode) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        dragId = e.pointerId;
        startClientX = e.clientX;
        startClientY = e.clientY;
        startOx = side === 'left' ? currentPadLayout.lx : currentPadLayout.rx;
        startOy = side === 'left' ? currentPadLayout.ly : currentPadLayout.ry;
        if (container.setPointerCapture) {
          try {
            container.setPointerCapture(e.pointerId);
          } catch {
            // ignore
          }
        }
      },
      { capture: true }
    );

    container.addEventListener(
      'pointermove',
      (e) => {
        if (!state.padEditMode || dragId !== e.pointerId) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        const rawDx = e.clientX - startClientX;
        const rawDy = e.clientY - startClientY;
        // Account for 90deg CW rotated landscape mode seamlessly!
        const dx = state.fwLandscapeRot ? rawDy : rawDx;
        const dy = state.fwLandscapeRot ? -rawDx : rawDy;

        const maxX = Math.max(260, global.innerWidth * 0.45);
        const maxY = Math.max(260, global.innerHeight * 0.72);
        const nx = Math.max(-maxX, Math.min(maxX, startOx + dx));
        const ny = Math.max(-maxY, Math.min(120, startOy + dy));

        const next = { ...currentPadLayout };
        if (side === 'left') {
          next.lx = nx;
          next.ly = ny;
        } else {
          next.rx = nx;
          next.ry = ny;
        }
        applyPadLayoutVars(next);
      },
      { capture: true }
    );

    const endDrag = (e) => {
      if (dragId === null || (e && e.pointerId !== undefined && dragId !== e.pointerId)) return;
      dragId = null;
      savePadLayout(currentPadLayout);
    };
    container.addEventListener('pointerup', endDrag, { capture: true });
    container.addEventListener('pointercancel', endDrag, { capture: true });
    container.addEventListener('lostpointercapture', endDrag, { capture: true });
  }

  bindDraggablePadGroup(el.kcJoyBase, 'left');
  bindDraggablePadGroup(el.kcActionBtns, 'right');
  bindDraggablePadGroup(el.fwDpad, 'left');
  bindDraggablePadGroup(el.btnFwJump, 'right');

  // Populate all 20 Kitchen restaurant buttons dynamically from KitchenCore.LEVELS
  if (global.KitchenCore && Array.isArray(global.KitchenCore.LEVELS)) {
    const levels = global.KitchenCore.LEVELS;
    if (el.kcLobbyLevels) {
      el.kcLobbyLevels.innerHTML = '';
      levels.forEach((lvl, idx) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `fw-journey-step kc-lvl-pick${idx === state.selectedKitchenLevel ? ' active' : ''}`;
        b.dataset.level = String(idx);
        b.textContent = `${lvl.id}. ${lvl.name}`;
        el.kcLobbyLevels.appendChild(b);
      });
    }
    if (el.kcLevelGrid) {
      el.kcLevelGrid.innerHTML = '';
      levels.forEach((lvl, idx) => {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'kc-lvl-tile';
        tile.dataset.level = String(idx);
        tile.innerHTML = `<span class="kc-lvl-tile-top"><span>第${lvl.id}关</span><span class="kc-lvl-stars">☆☆☆</span></span><span class="kc-lvl-tile-name">${lvl.name}</span>`;
        el.kcLevelGrid.appendChild(tile);
      });
    }
  }

  function selectKitchenLevelByIndex(idx) {
    const total = global.KitchenCore.LEVELS.length;
    const nextIdx = Math.max(0, Math.min(total - 1, idx));
    state.kcLevelPickerOpen = false;
    if (state.room && state.room.status === 'waiting' && state.kcSoloTry) {
      kitchenGame.loadLevel(nextIdx, null, { resetChefs: true });
      if (state.room.kitchen) {
        state.room.kitchen.levelIndex = nextIdx;
        state.room.kitchen.levelName = global.KitchenCore.LEVELS[nextIdx].name;
      }
      renderRoom();
    } else {
      sendWS({ type: 'kc_select_level', levelIndex: nextIdx });
      renderRoom();
    }
  }

  if (el.btnKcLvlPicker) {
    el.btnKcLvlPicker.addEventListener('click', () => {
      if (!isKitchenRoom()) return;
      if (state.padEditMode) setPadEditMode(false);
      if (state.kcAvatarPickerOpen) state.kcAvatarPickerOpen = false;
      state.kcLevelPickerOpen = !state.kcLevelPickerOpen;
      renderRoom();
    });
  }
  if (el.btnKcLevelDone) {
    el.btnKcLevelDone.addEventListener('click', () => {
      state.kcLevelPickerOpen = false;
      renderRoom();
    });
  }
  if (el.btnKcLvlPrev) {
    el.btnKcLvlPrev.addEventListener('click', () => {
      if (!isKitchenRoom()) return;
      const cur = state.kcSoloTry ? kitchenGame.levelIndex : (state.room?.kitchen?.levelIndex || 0);
      if (cur > 0) selectKitchenLevelByIndex(cur - 1);
    });
  }
  if (el.btnKcLvlNext) {
    el.btnKcLvlNext.addEventListener('click', () => {
      if (!isKitchenRoom()) return;
      const cur = state.kcSoloTry ? kitchenGame.levelIndex : (state.room?.kitchen?.levelIndex || 0);
      if (cur + 1 < global.KitchenCore.LEVELS.length) selectKitchenLevelByIndex(cur + 1);
    });
  }
  if (el.kcLevelGrid) {
    el.kcLevelGrid.addEventListener('click', (e) => {
      const tile = e.target.closest('.kc-lvl-tile');
      if (!tile) return;
      selectKitchenLevelByIndex(Number(tile.dataset.level) || 0);
    });
  }

  if (el.btnKcAvatar) {
    el.btnKcAvatar.addEventListener('click', () => {
      if (!isKitchenRoom()) return;
      if (state.padEditMode) setPadEditMode(false);
      if (state.kcLevelPickerOpen) state.kcLevelPickerOpen = false;
      state.kcAvatarPickerOpen = !state.kcAvatarPickerOpen;
      renderRoom();
    });
  }

  if (el.btnKcAvatarDone) {
    el.btnKcAvatarDone.addEventListener('click', () => {
      state.kcAvatarPickerOpen = false;
      renderRoom();
    });
  }

  if (el.kcAvatarBar) {
    el.kcAvatarBar.addEventListener('click', (e) => {
      if (!isKitchenRoom() || !state.room) return;
      const pairBtn = e.target.closest('.kc-pair-btn');
      if (pairBtn) {
        const pair = {
          1: pairBtn.dataset.p1 || 'eggplant',
          2: pairBtn.dataset.p2 || 'calf',
        };
        kitchenGame.setAvatars(pair);
        if (state.room.kitchen) state.room.kitchen.avatars = { ...pair };
        sendWS({ type: 'kc_set_avatar', avatars: pair });
        renderRoom();
        return;
      }
      const avBtn = e.target.closest('.kc-av-btn');
      if (avBtn) {
        const color = Number(avBtn.dataset.color) === 2 ? 2 : 1;
        const avatarId = avBtn.dataset.avatar;
        if (!avatarId) return;
        kitchenGame.setAvatar(color, avatarId);
        if (state.room.kitchen) {
          state.room.kitchen.avatars = { ...kitchenGame.avatars };
        }
        sendWS({ type: 'kc_set_avatar', color, avatarId });
        renderRoom();
      }
    });
  }

  if (el.btnFwLayout) {
    el.btnFwLayout.addEventListener('click', () => {
      if (state.kcAvatarPickerOpen) state.kcAvatarPickerOpen = false;
      if (state.kcLevelPickerOpen) state.kcLevelPickerOpen = false;
      setPadEditMode(!state.padEditMode);
    });
  }
  if (el.padScaleSlider) {
    el.padScaleSlider.addEventListener('input', () => {
      updatePadScalePercent(el.padScaleSlider.value);
    });
  }
  if (el.btnPadSmaller) {
    el.btnPadSmaller.addEventListener('click', () => {
      updatePadScalePercent(Math.round(currentPadLayout.scale * 100) - 10);
    });
  }
  if (el.btnPadLarger) {
    el.btnPadLarger.addEventListener('click', () => {
      updatePadScalePercent(Math.round(currentPadLayout.scale * 100) + 10);
    });
  }
  if (el.btnPadReset) {
    el.btnPadReset.addEventListener('click', () => {
      const def = { ...DEFAULT_PAD_LAYOUT };
      applyPadLayoutVars(def);
      savePadLayout(def);
      showToast('按键大小和位置已恢复默认');
    });
  }
  if (el.btnPadDone) {
    el.btnPadDone.addEventListener('click', () => {
      savePadLayout(currentPadLayout);
      setPadEditMode(false);
      showToast('按键布局已保存！');
    });
  }

  if (el.btnFwSidebar) {
    el.btnFwSidebar.addEventListener('click', () => {
      state.sidebarHidden = !state.sidebarHidden;
      try {
        global.localStorage.setItem('gomoku_arcade_hide_sidebar', state.sidebarHidden ? '1' : '0');
      } catch {
        // ignore
      }
      renderRoom();
      requestAnimationFrame(() => resizeActiveBoard());
      setTimeout(() => resizeActiveBoard(), 100);
    });
  }

  // ==================== MINI OVERCOOKED (KITCHEN) CONTROLS ====================
  // Smooth 360-degree virtual joystick with automatic 90deg CW inverse rotation & custom scale support!
  let joyPointerId = null;
  function updateJoystickFromEvent(e) {
    const rect = el.kcJoyBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rawDx = e.clientX - cx;
    const rawDy = e.clientY - cy;
    // Transform screen drag vector into local kitchen space when rotated 90deg CW!
    const lx = state.fwLandscapeRot ? rawDy : rawDx;
    const ly = state.fwLandscapeRot ? -rawDx : rawDy;

    const screenMaxR = Math.max(24, Math.min(rect.width, rect.height) * 0.34);
    const localMaxR = Math.max(20, Math.min(el.kcJoyBase.clientWidth, el.kcJoyBase.clientHeight) * 0.34);
    const dist = Math.hypot(lx, ly);
    const clamped = Math.min(dist, screenMaxR);
    const nx = dist > 3 ? (lx / dist) * (clamped / screenMaxR) : 0;
    const ny = dist > 3 ? (ly / dist) * (clamped / screenMaxR) : 0;

    kitchenGame.setJoystick(nx, ny);
    el.kcJoyKnob.style.transform = `translate(${(nx * localMaxR).toFixed(1)}px, ${(ny * localMaxR).toFixed(1)}px)`;
  }

  function resetJoystick() {
    joyPointerId = null;
    kitchenGame.setJoystick(0, 0);
    el.kcJoyKnob.style.transform = 'translate(0px, 0px)';
  }

  el.kcJoyBase.addEventListener('pointerdown', (e) => {
    if (state.padEditMode) return;
    e.preventDefault();
    sound.unlock();
    joyPointerId = e.pointerId;
    if (el.kcJoyBase.setPointerCapture) {
      try {
        el.kcJoyBase.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    updateJoystickFromEvent(e);
  });

  el.kcJoyBase.addEventListener('pointermove', (e) => {
    if (state.padEditMode || joyPointerId !== e.pointerId) return;
    e.preventDefault();
    updateJoystickFromEvent(e);
  });

  el.kcJoyBase.addEventListener('pointerup', (e) => {
    if (joyPointerId === e.pointerId) resetJoystick();
  });
  el.kcJoyBase.addEventListener('pointercancel', resetJoystick);
  el.kcJoyBase.addEventListener('lostpointercapture', resetJoystick);

  el.btnKcInteract.addEventListener('pointerdown', (e) => {
    if (state.padEditMode) return;
    e.preventDefault();
    sound.unlock();
    el.btnKcInteract.classList.add('pressed');
    kitchenGame.triggerInteract();
    if (state.kcSoloTry) renderKitchenHudOnly();
  });
  el.btnKcInteract.addEventListener('pointerup', () => el.btnKcInteract.classList.remove('pressed'));
  el.btnKcInteract.addEventListener('pointercancel', () => el.btnKcInteract.classList.remove('pressed'));

  el.btnKcWork.addEventListener('pointerdown', (e) => {
    if (state.padEditMode) return;
    e.preventDefault();
    sound.unlock();
    el.btnKcWork.classList.add('pressed');
    kitchenGame.workHolding = true;
    kitchenGame._workRepeatAt = performance.now();
    kitchenGame.triggerWorkOrDash(true);
  });
  const releaseKcWork = () => {
    el.btnKcWork.classList.remove('pressed');
    kitchenGame.workHolding = false;
  };
  el.btnKcWork.addEventListener('pointerup', releaseKcWork);
  el.btnKcWork.addEventListener('pointercancel', releaseKcWork);
  el.btnKcWork.addEventListener('lostpointercapture', releaseKcWork);

  // Periodically refresh contextual work button label ("扔 菜" / "切 菜" / "洗 盘" / "切 / 冲") & solo HUD
  setInterval(() => {
    if (isKitchenRoom() && kitchenGame.active) {
      const hint = kitchenGame.getActionButtonHint();
      if (el.btnKcWork.textContent !== hint.label) {
        el.btnKcWork.textContent = hint.label;
      }
      el.btnKcWork.classList.toggle('kc-throw-ready', Boolean(hint.isThrow));
      if (state.kcSoloTry) {
        renderKitchenHudOnly();
      }
    }
  }, 120);

  global.addEventListener('keydown', (e) => {
    if (!isKitchenRoom() || !kitchenGame.active) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;

    const code = e.code;
    if (code === 'ArrowLeft' || code === 'KeyA') {
      e.preventDefault();
      kitchenGame.setKeyInput('left', true);
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      e.preventDefault();
      kitchenGame.setKeyInput('right', true);
    } else if (code === 'ArrowUp' || code === 'KeyW') {
      e.preventDefault();
      kitchenGame.setKeyInput('up', true);
    } else if (code === 'ArrowDown' || code === 'KeyS') {
      e.preventDefault();
      kitchenGame.setKeyInput('down', true);
    } else if (code === 'Space' || code === 'KeyE') {
      e.preventDefault();
      if (!e.repeat) {
        kitchenGame.triggerInteract();
        if (state.kcSoloTry) renderKitchenHudOnly();
      }
    } else if (code === 'KeyF' || code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyJ') {
      e.preventDefault();
      if (!e.repeat) {
        kitchenGame.workHolding = true;
        kitchenGame._workRepeatAt = performance.now();
        kitchenGame.triggerWorkOrDash(true);
      }
    } else if (code === 'KeyR') {
      e.preventDefault();
      if (state.room && state.room.status === 'waiting' && state.kcSoloTry) {
        kitchenGame.loadLevel(kitchenGame.levelIndex, null, { resetChefs: true });
        renderRoom();
      } else {
        sendWS({ type: 'kc_restart' });
      }
    } else if (code === 'Tab' || code === 'KeyQ') {
      if (state.room && state.room.status === 'waiting' && state.kcSoloTry) {
        e.preventDefault();
        kitchenGame.switchSoloRole();
        renderRoom();
      }
    }
  });

  global.addEventListener('keyup', (e) => {
    if (!isKitchenRoom()) return;
    const code = e.code;
    if (code === 'ArrowLeft' || code === 'KeyA') kitchenGame.setKeyInput('left', false);
    else if (code === 'ArrowRight' || code === 'KeyD') kitchenGame.setKeyInput('right', false);
    else if (code === 'ArrowUp' || code === 'KeyW') kitchenGame.setKeyInput('up', false);
    else if (code === 'ArrowDown' || code === 'KeyS') kitchenGame.setKeyInput('down', false);
    else if (code === 'KeyF' || code === 'ShiftLeft' || code === 'ShiftRight' || code === 'KeyJ') {
      kitchenGame.workHolding = false;
    }
  });

  el.btnKcSoloSwitch.addEventListener('click', () => {
    kitchenGame.switchSoloRole();
    renderRoom();
  });

  el.btnFwSoloTry.addEventListener('click', () => {
    if (isKitchenRoom()) {
      state.kcSoloTry = true;
      syncKitchenFromRoom(true);
      renderRoom();
      showToast('已进入双人萌厨单人试玩，可随时切换乖巧茄子/高地小牛；搭档点链接加入后自动开始双人营业！', 3200);
      return;
    }
    state.fwSoloTry = true;
    syncFirewaterFromRoom(true);
    renderRoom();
    showToast('已进入单人试玩，可随时切换火娃/冰娃；好友点链接进入后自动开始双人闯关！', 3200);
  });

  el.btnFwSoloSwitch.addEventListener('click', () => {
    firewaterGame.switchSoloRole();
    renderRoom();
  });

  function triggerArcadeRestart() {
    if (isKitchenRoom()) {
      if (state.room && state.room.status === 'waiting' && state.kcSoloTry) {
        kitchenGame.loadLevel(kitchenGame.levelIndex, null, { resetChefs: true });
        renderRoom();
      } else {
        sendWS({ type: 'kc_restart' });
      }
      return;
    }
    if (state.room && state.room.status === 'waiting' && state.fwSoloTry) {
      firewaterGame.loadLevel(firewaterGame.levelIndex, null, { resetChars: true });
      renderRoom();
    } else {
      sendWS({ type: 'fw_restart' });
    }
  }

  el.btnFwHudRestart.addEventListener('click', triggerArcadeRestart);

  el.btnFwBgm.addEventListener('click', () => {
    const on = sound.toggleBgm();
    renderRoom();
    showToast(on ? (isKitchenRoom() ? '已开启厨房欢快配乐 🎵' : '已开启神殿背景音乐 🎵') : '已关闭背景音乐');
  });

  el.btnFwLandscape.addEventListener('click', () => {
    if (state.fwLandscapeRot) {
      setFirewaterFullscreen(false);
    } else if (global.innerHeight > global.innerWidth) {
      setFirewaterFullscreen(true, { landscapeRotate: true });
    } else {
      setFirewaterFullscreen(!state.fwFullscreen, { landscapeRotate: false });
    }
  });

  el.btnFwFullscreen.addEventListener('click', () => {
    setFirewaterFullscreen(!state.fwFullscreen, { landscapeRotate: false });
  });

  global.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && state.fwFullscreen) {
      setFirewaterFullscreen(false);
    }
  });

  el.fwHudLevels.addEventListener('click', (e) => {
    const btn = e.target.closest('.fw-mini-lvl');
    if (!btn) return;
    const idx = Number(btn.dataset.level) || 0;

    if (isKitchenRoom()) {
      if (state.room && state.room.status === 'waiting' && state.kcSoloTry) {
        kitchenGame.loadLevel(idx, null, { resetChefs: true });
        if (state.room.kitchen) {
          state.room.kitchen.levelIndex = idx;
          state.room.kitchen.levelName = global.KitchenCore.LEVELS[idx].name;
        }
        renderRoom();
      } else {
        sendWS({ type: 'kc_select_level', levelIndex: idx });
      }
      return;
    }

    const maxUnlocked = getFirewaterMaxUnlocked();
    if (idx > maxUnlocked) {
      showToast(`请先通过第 ${maxUnlocked + 1} 关，才能解锁第 ${idx + 1} 关！`);
      return;
    }

    if (state.room && state.room.status === 'waiting' && state.fwSoloTry) {
      firewaterGame.loadLevel(idx, null, { resetChars: true });
      if (state.room.firewater) {
        state.room.firewater.levelIndex = idx;
        state.room.firewater.levelName = global.FirewaterLevels.LEVELS[idx].name;
      }
      renderRoom();
    } else {
      sendWS({ type: 'fw_select_level', levelIndex: idx });
    }
  });

  el.btnFwRestart.addEventListener('click', triggerArcadeRestart);
  el.btnFwReplay.addEventListener('click', triggerArcadeRestart);

  el.btnFwNext.addEventListener('click', () => {
    if (isKitchenRoom()) {
      const nextIdx = Math.min(global.KitchenCore.LEVELS.length - 1, kitchenGame.levelIndex + 1);
      if (state.room && state.room.status === 'waiting' && state.kcSoloTry) {
        kitchenGame.loadLevel(nextIdx, null, { resetChefs: true });
        if (state.room.kitchen) {
          state.room.kitchen.levelIndex = nextIdx;
          state.room.kitchen.levelName = global.KitchenCore.LEVELS[nextIdx].name;
        }
        renderRoom();
      } else {
        sendWS({ type: 'kc_select_level', levelIndex: nextIdx });
      }
      return;
    }
    const nextIdx = Math.min(global.FirewaterLevels.LEVELS.length - 1, firewaterGame.levelIndex + 1);
    if (state.room && state.room.status === 'waiting' && state.fwSoloTry) {
      firewaterGame.loadLevel(nextIdx, null, { resetChars: true });
      if (state.room.firewater) {
        state.room.firewater.levelIndex = nextIdx;
        state.room.firewater.levelName = global.FirewaterLevels.LEVELS[nextIdx].name;
      }
      renderRoom();
    } else {
      sendWS({ type: 'fw_select_level', levelIndex: nextIdx });
    }
  });

  el.btnFwSwap.addEventListener('click', () => {
    if (isKitchenRoom()) {
      if (state.room && state.room.status === 'waiting' && state.kcSoloTry) {
        kitchenGame.switchSoloRole();
        renderRoom();
      } else {
        sendWS({ type: 'kc_swap_roles' });
      }
      return;
    }
    if (state.room && state.room.status === 'waiting' && state.fwSoloTry) {
      firewaterGame.switchSoloRole();
      renderRoom();
    } else {
      sendWS({ type: 'fw_swap_roles' });
    }
  });

  // ==================== BOOTSTRAP ====================
  async function loadInviteMetadata(roomId) {
    try {
      const res = await fetch(`/api/room/${roomId}`);
      if (!res.ok) return;
      const info = await res.json();
      if (info && info.exists) {
        if (info.gameType === 'xiangqi') {
          el.inviteEntryBadge.textContent = '好友邀请你下中国象棋';
        } else if (info.gameType === 'checkers') {
          el.inviteEntryBadge.textContent =
            info.ruleMode === 'super'
              ? '好友邀请你下中国跳棋（超级远跳）'
              : '好友邀请你下中国跳棋（经典标准跳）';
        } else if (info.gameType === 'firewater') {
          el.inviteEntryBadge.textContent = '搭档邀请你玩森林冰火人';
        } else if (info.gameType === 'kitchen') {
          el.inviteEntryBadge.textContent = '搭档邀请你一起开「双人萌厨」小馆';
        } else {
          el.inviteEntryBadge.textContent =
            info.ruleMode === 'free' ? '好友邀请你下五子棋（无禁手）' : '好友邀请你下五子棋（正规赛事）';
        }
      }
    } catch {
      // ignore metadata fetch failure
    }
  }

  function bootstrap() {
    const params = new URLSearchParams(global.location.search);
    const roomParam = (params.get('room') || '').replace(/\D/g, '').slice(0, 6);

    if (roomParam.length === 6) {
      const existingToken = loadToken(roomParam);
      state.inviteRoomFromUrl = roomParam;
      el.inviteEntryCode.textContent = formatRoomCode(roomParam);
      el.inviteEntryBox.classList.remove('hidden');
      el.lobbyStandardActions.classList.add('hidden');
      loadInviteMetadata(roomParam);

      if (existingToken) {
        let hasSessionTabToken = false;
        try {
          hasSessionTabToken = Boolean(global.sessionStorage.getItem(tokenKey(roomParam)));
        } catch {
          hasSessionTabToken = false;
        }
        if (hasSessionTabToken) {
          state.pendingAction = {
            type: 'join_room',
            roomId: roomParam,
            nickname: getSavedNickname(),
            playerToken: existingToken,
          };
        }
      }
    }

    connectWS();
  }

  bootstrap();
})(window);
