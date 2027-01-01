'use strict';

(function attachSound(global) {
  const STORAGE_KEY = 'gomoku_sound_enabled';
  const BGM_STORAGE_KEY = 'gomoku_bgm_enabled';

  class SoundEffects {
    constructor() {
      const saved = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
      const savedBgm = global.localStorage ? global.localStorage.getItem(BGM_STORAGE_KEY) : null;
      this.enabled = saved === null ? true : saved === '1';
      this.bgmEnabled = savedBgm === null ? true : savedBgm === '1';
      this.ctx = null;

      this._bgmActive = false;
      this._bgmTimer = null;
      this._bgmStep = 0;
    }

    unlock() {
      if (!this.enabled && !this.bgmEnabled) return;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this._bgmActive && this.enabled && this.bgmEnabled && !this._bgmTimer) {
        this._startBgmLoop();
      }
    }

    toggle() {
      this.enabled = !this.enabled;
      try {
        global.localStorage.setItem(STORAGE_KEY, this.enabled ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (this.enabled) {
        this.unlock();
        this.playNotice();
        if (this._bgmActive && this.bgmEnabled) {
          this._startBgmLoop();
        }
      } else {
        this._stopBgmTimer();
      }
      return this.enabled;
    }

    toggleBgm() {
      this.bgmEnabled = !this.bgmEnabled;
      try {
        global.localStorage.setItem(BGM_STORAGE_KEY, this.bgmEnabled ? '1' : '0');
      } catch {
        // ignore
      }
      if (this.bgmEnabled && this.enabled && this._bgmActive) {
        this.unlock();
        this._startBgmLoop();
      } else {
        this._stopBgmTimer();
      }
      return this.bgmEnabled;
    }

    startTempleBgm() {
      this._bgmActive = true;
      if (this.enabled && this.bgmEnabled) {
        this._startBgmLoop();
      }
    }

    stopTempleBgm() {
      this._bgmActive = false;
      this._stopBgmTimer();
    }

    pauseTempleBgmForVisibility() {
      this._stopBgmTimer();
    }

    resumeTempleBgmForVisibility() {
      if (this._bgmActive && this.enabled && this.bgmEnabled) {
        this._startBgmLoop();
      }
    }

    _stopBgmTimer() {
      if (this._bgmTimer) {
        clearInterval(this._bgmTimer);
        this._bgmTimer = null;
      }
    }

    _startBgmLoop() {
      if (this._bgmTimer) return;
      // 32-step mystical Forest Temple marimba & bass loop in D minor pentatonic/Dorian
      const melody = [
        293.66, 0, 349.23, 440.0, 523.25, 0, 440.0, 392.0,
        349.23, 0, 329.63, 293.66, 440.0, 0, 392.0, 0,
        293.66, 0, 349.23, 440.0, 587.33, 0, 523.25, 440.0,
        392.0, 0, 349.23, 329.63, 293.66, 0, 0, 0,
      ];
      const bass = [
        146.83, 0, 0, 0, 0, 0, 0, 0,
        130.81, 0, 0, 0, 0, 0, 0, 0,
        116.54, 0, 0, 0, 0, 0, 0, 0,
        110.0,  0, 0, 0, 146.83, 0, 0, 0,
      ];

      this._bgmTimer = setInterval(() => {
        if (!this._bgmActive || !this.enabled || !this.bgmEnabled) {
          this._stopBgmTimer();
          return;
        }
        if (document.visibilityState === 'hidden') return;
        const ctx = this._ensureContext();
        if (!ctx || ctx.state !== 'running') return;

        const step = this._bgmStep % melody.length;
        this._bgmStep = (this._bgmStep + 1) % melody.length;
        const now = ctx.currentTime;

        // Warm marimba pluck
        const note = melody[step];
        if (note > 0) {
          const osc = ctx.createOscillator();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(note, now);

          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(1400, now);

          gain.gain.setValueAtTime(0.0008, now);
          gain.gain.linearRampToValueAtTime(0.055, now + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);

          osc.connect(filter);
          filter.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now);
          osc.stop(now + 0.3);
        }

        // Soft warm temple bass pad
        const bNote = bass[step];
        if (bNote > 0) {
          const bOsc = ctx.createOscillator();
          const bGain = ctx.createGain();
          bOsc.type = 'sine';
          bOsc.frequency.setValueAtTime(bNote, now);

          bGain.gain.setValueAtTime(0.0008, now);
          bGain.gain.linearRampToValueAtTime(0.045, now + 0.08);
          bGain.gain.exponentialRampToValueAtTime(0.0008, now + 1.15);

          bOsc.connect(bGain);
          bGain.connect(ctx.destination);
          bOsc.start(now);
          bOsc.stop(now + 1.2);
        }

        // Gentle wooden hand-drum pulse on beats
        if (step % 4 === 0) {
          const pOsc = ctx.createOscillator();
          const pGain = ctx.createGain();
          pOsc.type = 'sine';
          pOsc.frequency.setValueAtTime(step % 8 === 0 ? 115 : 155, now);
          pOsc.frequency.exponentialRampToValueAtTime(52, now + 0.07);

          pGain.gain.setValueAtTime(0.0008, now);
          pGain.gain.linearRampToValueAtTime(0.028, now + 0.006);
          pGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.08);

          pOsc.connect(pGain);
          pGain.connect(ctx.destination);
          pOsc.start(now);
          pOsc.stop(now + 0.09);
        }
      }, 240);
    }

    _ensureContext() {
      if (!this.enabled) return null;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    // Tactile wood-on-stone placement sound
    playStone(isSelf = true) {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;

      // Woody click body
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'triangle';
      const baseFreq = isSelf ? 240 : 210;
      osc.frequency.setValueAtTime(baseFreq * 1.4, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + 0.055);

      oscGain.gain.setValueAtTime(0.001, now);
      oscGain.gain.linearRampToValueAtTime(0.24, now + 0.004);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

      osc.connect(oscGain);
      oscGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);

      // Crisp stone transient tap
      const bufferSize = Math.floor(ctx.sampleRate * 0.025);
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
      }

      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = isSelf ? 1900 : 1650;
      filter.Q.value = 1.6;

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.26, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noise.start(now);
    }

    // Heavier wooden capture thump for Chinese Chess
    playCapture() {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(68, now + 0.09);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);

      this.playStone(true);
    }

    // Dramatic double-strike chime for "将军!"
    playCheck() {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      [740, 587.33].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + idx * 0.1;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.18, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.26);
      });
    }

    // Gentle pentatonic win/loss chime
    playWin(isVictory = true) {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const notes = isVictory ? [523.25, 659.25, 783.99, 1046.5] : [440, 392, 329.63];
      const now = ctx.currentTime;

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = now + idx * 0.095;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.14, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.34);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.36);
      });
    }

    // Crisp glass-marble hop sound for Chinese Checkers (ascending pitch for multi-hop chains!)
    playHop(hopCount = 1) {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const count = Math.max(1, Math.min(6, hopCount));
      const now = ctx.currentTime;
      const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

      for (let i = 0; i < count; i++) {
        const start = now + i * 0.13;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const base = scale[i % scale.length];
        osc.frequency.setValueAtTime(base * 0.85, start);
        osc.frequency.exponentialRampToValueAtTime(base * 1.15, start + 0.06);

        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.15, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.13);
      }
    }

    playJump() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.1);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
    }

    playGem() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [880, 1174.66].forEach((freq, idx) => {
        const start = now + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.13, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.18);
      });
    }

    playLever() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.09);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    playSplashDeath() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.24);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.28);
    }

    // Heroic celebratory fanfare for Firewater level clear
    playLevelClear() {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
      notes.forEach((freq, idx) => {
        const start = now + idx * 0.085;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === notes.length - 1 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, start);

        const dur = idx === notes.length - 1 ? 0.58 : 0.24;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.16, start + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      });
    }

    // Soft notification ping for undo/rematch/join
    playNotice() {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.1, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    }
  }

  global.SoundEffects = SoundEffects;
})(window);
