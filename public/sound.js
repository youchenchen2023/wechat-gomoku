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
      this._bgmTrack = 'temple'; // 'temple' | 'kitchen'
      this._bgmTimer = null;
      this._bgmStep = 0;
      this._bgmLoopCount = 0;
      this._bgmNextTime = 0;
      this._bgmBus = null;
      this._buses = null;
      this._noiseBuffer = null;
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
      const changed = this._bgmTrack !== 'temple';
      this._bgmTrack = 'temple';
      this._bgmActive = true;
      if (changed) {
        this._stopBgmTimer();
        this._bgmStep = 0;
        this._bgmLoopCount = 0;
      }
      if (this.enabled && this.bgmEnabled) {
        this._startBgmLoop();
      }
    }

    startKitchenBgm() {
      const changed = this._bgmTrack !== 'kitchen';
      this._bgmTrack = 'kitchen';
      this._bgmActive = true;
      if (changed) {
        this._stopBgmTimer();
        this._bgmStep = 0;
        this._bgmLoopCount = 0;
      }
      if (this.enabled && this.bgmEnabled) {
        this._startBgmLoop();
      }
    }

    stopTempleBgm() {
      this._bgmActive = false;
      this._stopBgmTimer();
      this._bgmStep = 0;
      this._bgmLoopCount = 0;
    }

    stopKitchenBgm() {
      this.stopTempleBgm();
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
      if (this._bgmBus && this.ctx) {
        const now = this.ctx.currentTime;
        try {
          this._bgmBus.gain.cancelScheduledValues(now);
          this._bgmBus.gain.setValueAtTime(Math.max(0.0001, this._bgmBus.gain.value), now);
          this._bgmBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
        } catch {
          this._bgmBus.gain.value = 0.0001;
        }
      }
    }

    _getNoiseBuffer(ctx) {
      if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
        return this._noiseBuffer;
      }
      const len = Math.floor(ctx.sampleRate * 0.35);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this._noiseBuffer = buf;
      return buf;
    }

    _ensureBgmBus(ctx) {
      if (this._bgmBus) return this._bgmBus;

      const master = ctx.createGain();
      master.gain.value = 0.0001;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.18;

      // Gentle master high-shelf polish for warm wooden acoustic tone
      const warmth = ctx.createBiquadFilter();
      warmth.type = 'lowpass';
      warmth.frequency.value = 6800;

      // Dry bus
      const dry = ctx.createGain();
      dry.gain.value = 0.78;

      // Lush stereo forest-temple convolver reverb (synthesized 2.1s warm impulse)
      const convolver = ctx.createConvolver();
      const irLen = Math.floor(ctx.sampleRate * 2.1);
      const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const chData = irBuf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          const t = i / irLen;
          // Smooth pre-delay fade in + natural warm stone hall decay
          const env = i < ctx.sampleRate * 0.018
            ? i / (ctx.sampleRate * 0.018)
            : Math.pow(1 - t, 2.75);
          const white = Math.random() * 2 - 1;
          lp = lp * 0.62 + white * 0.38;
          chData[i] = lp * env * 0.55;
        }
      }
      convolver.buffer = irBuf;

      const reverbSend = ctx.createGain();
      reverbSend.gain.value = 0.42;
      const reverbFilter = ctx.createBiquadFilter();
      reverbFilter.type = 'lowpass';
      reverbFilter.frequency.value = 2600;

      // Subtle dotted-8th stereo echo for dreamy harp/flute tails
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = 0.39;
      const delayFb = ctx.createGain();
      delayFb.gain.value = 0.24;
      const delayFilter = ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 1850;
      const delayWet = ctx.createGain();
      delayWet.gain.value = 0.22;

      const delaySend = ctx.createGain();
      delaySend.gain.value = 1.0;

      dry.connect(warmth);
      reverbSend.connect(convolver);
      convolver.connect(reverbFilter);
      reverbFilter.connect(warmth);

      delaySend.connect(delay);
      delay.connect(delayFilter);
      delayFilter.connect(delayFb);
      delayFb.connect(delay);
      delayFilter.connect(delayWet);
      delayWet.connect(warmth);

      warmth.connect(compressor);
      compressor.connect(master);
      master.connect(ctx.destination);

      this._bgmBus = master;

      const makeChannel = (reverbAmt, delayAmt, pan = 0) => {
        const input = ctx.createGain();
        let out = input;
        if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
          const panner = ctx.createStereoPanner();
          panner.pan.value = pan;
          input.connect(panner);
          out = panner;
        }
        out.connect(dry);
        if (reverbAmt > 0) {
          const r = ctx.createGain();
          r.gain.value = reverbAmt;
          out.connect(r);
          r.connect(reverbSend);
        }
        if (delayAmt > 0) {
          const d = ctx.createGain();
          d.gain.value = delayAmt;
          out.connect(d);
          d.connect(delaySend);
        }
        return input;
      };

      this._buses = {
        harpL: makeChannel(0.52, 0.32, -0.22),
        harpR: makeChannel(0.52, 0.32, 0.22),
        flute: makeChannel(0.68, 0.36, 0.06),
        breath: makeChannel(0.4, 0.0, 0.06),
        pad: makeChannel(0.76, 0.0, 0),
        bass: makeChannel(0.16, 0.0, 0),
        bell: makeChannel(0.72, 0.45, 0.26),
        percLow: makeChannel(0.2, 0.0, -0.18),
        percHigh: makeChannel(0.2, 0.0, 0.22),
        shaker: makeChannel(0.18, 0.0, -0.24),
      };
      return master;
    }

    // 1. Dreamy Celtic Harp / Wooden Kalimba pluck
    _playHarp(ctx, freq, time, vol = 0.068, pan = 0) {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      const overtoneGain = ctx.createGain();

      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, time);
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, time);

      overtoneGain.gain.setValueAtTime(0.32, time);
      overtoneGain.gain.exponentialRampToValueAtTime(0.01, time + 0.16);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(4200, freq * 5.2), time);
      filter.frequency.exponentialRampToValueAtTime(Math.max(700, freq * 1.9), time + 0.55);
      filter.Q.value = 0.8;

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(vol, time + 0.009);
      env.gain.exponentialRampToValueAtTime(vol * 0.34, time + 0.14);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 0.82);

      osc1.connect(filter);
      osc2.connect(overtoneGain);
      overtoneGain.connect(filter);
      filter.connect(env);
      env.connect(pan < 0 ? this._buses.harpL : this._buses.harpR);

      osc1.start(time);
      osc2.start(time);
      osc1.stop(time + 0.86);
      osc2.stop(time + 0.86);
    }

    // 2. Breathy Bamboo Flute / Forest Ocarina with natural delayed vibrato
    _playFlute(ctx, freq, time, durSec, vol = 0.072) {
      const osc = ctx.createOscillator();
      const oscSoft = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      const softGain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 0.992, time);
      osc.frequency.exponentialRampToValueAtTime(freq, time + 0.038);

      oscSoft.type = 'triangle';
      oscSoft.frequency.setValueAtTime(freq, time);
      softGain.gain.value = 0.24;

      // Natural vibrato blooming smoothly on held notes
      lfo.type = 'sine';
      lfo.frequency.value = 5.2;
      lfoDepth.gain.setValueAtTime(0.0, time);
      lfoDepth.gain.linearRampToValueAtTime(freq * 0.0075, time + Math.min(0.24, durSec * 0.55));
      lfo.connect(lfoDepth);
      lfoDepth.connect(osc.frequency);
      lfoDepth.connect(oscSoft.frequency);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, time);

      const attack = Math.min(0.065, durSec * 0.22);
      const release = Math.min(0.22, durSec * 0.32);
      const holdEnd = Math.max(time + attack + 0.02, time + durSec - release * 0.45);
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(vol, time + attack);
      env.gain.linearRampToValueAtTime(vol * 0.82, holdEnd);
      env.gain.exponentialRampToValueAtTime(0.0001, time + durSec + 0.14);

      osc.connect(filter);
      oscSoft.connect(softGain);
      softGain.connect(filter);
      filter.connect(env);
      env.connect(this._buses.flute);

      // Subtle airy breath transient on flute onset
      const breath = ctx.createBufferSource();
      breath.buffer = this._getNoiseBuffer(ctx);
      const bFilter = ctx.createBiquadFilter();
      bFilter.type = 'bandpass';
      bFilter.frequency.value = Math.min(3400, freq * 2.4);
      bFilter.Q.value = 3.2;
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.0001, time);
      bGain.gain.linearRampToValueAtTime(vol * 0.16, time + 0.025);
      bGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);
      breath.connect(bFilter);
      bFilter.connect(bGain);
      bGain.connect(this._buses.breath);

      const stopAt = time + durSec + 0.18;
      osc.start(time);
      oscSoft.start(time);
      lfo.start(time);
      breath.start(time);
      osc.stop(stopAt);
      oscSoft.stop(stopAt);
      lfo.stop(stopAt);
      breath.stop(time + 0.11);
    }

    // 3. Lush Warm Forest String / Choir Pad Chord
    _playPadChord(ctx, freqs, time, durSec, vol = 0.022) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(720, time);
      filter.frequency.linearRampToValueAtTime(1180, time + durSec * 0.45);
      filter.frequency.linearRampToValueAtTime(680, time + durSec);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(vol, time + Math.min(0.55, durSec * 0.3));
      env.gain.linearRampToValueAtTime(vol * 0.78, time + durSec * 0.75);
      env.gain.exponentialRampToValueAtTime(0.0001, time + durSec + 0.45);

      filter.connect(env);
      env.connect(this._buses.pad);

      const stopAt = time + durSec + 0.5;
      freqs.forEach((f, idx) => {
        const oscA = ctx.createOscillator();
        const oscB = ctx.createOscillator();
        oscA.type = idx === 0 ? 'sine' : 'triangle';
        oscB.type = 'sine';
        oscA.frequency.setValueAtTime(f * 0.997, time);
        oscB.frequency.setValueAtTime(f * 1.003, time);
        oscA.connect(filter);
        oscB.connect(filter);
        oscA.start(time);
        oscB.start(time);
        oscA.stop(stopAt);
        oscB.stop(stopAt);
      });
    }

    // 4. Warm Acoustic Plucked Bass
    _playBass(ctx, freq, time, durSec = 0.75, vol = 0.075) {
      const osc = ctx.createOscillator();
      const sub = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      const subGain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, time);
      sub.type = 'sine';
      sub.frequency.setValueAtTime(freq, time);
      subGain.gain.value = 0.7;

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, time);
      filter.frequency.exponentialRampToValueAtTime(190, time + 0.32);

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(vol, time + 0.014);
      env.gain.exponentialRampToValueAtTime(vol * 0.45, time + 0.2);
      env.gain.exponentialRampToValueAtTime(0.0001, time + durSec);

      osc.connect(filter);
      sub.connect(subGain);
      subGain.connect(filter);
      filter.connect(env);
      env.connect(this._buses.bass);

      osc.start(time);
      sub.start(time);
      osc.stop(time + durSec + 0.04);
      sub.stop(time + durSec + 0.04);
    }

    // 5. Shimmering Celesta Bell accent (adds sparkle on second pass / climaxes)
    _playBell(ctx, freq, time, vol = 0.032) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, time);

      env.gain.setValueAtTime(0.0001, time);
      env.gain.linearRampToValueAtTime(vol, time + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, time + 1.05);

      osc.connect(env);
      env.connect(this._buses.bell);
      osc.start(time);
      osc.stop(time + 1.1);
    }

    // 6. Soft Organic Forest Hand-Drum & Bamboo Shaker
    _playPerc(ctx, kind, time) {
      if (kind === 'bongoLow' || kind === 'bongoHigh') {
        const osc = ctx.createOscillator();
        const env = ctx.createGain();
        const isLow = kind === 'bongoLow';
        osc.type = 'sine';
        osc.frequency.setValueAtTime(isLow ? 132 : 210, time);
        osc.frequency.exponentialRampToValueAtTime(isLow ? 58 : 112, time + 0.075);

        env.gain.setValueAtTime(0.0001, time);
        env.gain.linearRampToValueAtTime(isLow ? 0.036 : 0.022, time + 0.005);
        env.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);

        osc.connect(env);
        env.connect(isLow ? this._buses.percLow : this._buses.percHigh);
        osc.start(time);
        osc.stop(time + 0.12);
      } else if (kind === 'shaker') {
        const src = ctx.createBufferSource();
        src.buffer = this._getNoiseBuffer(ctx);
        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.value = 5400;
        hp.Q.value = 1.8;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, time);
        env.gain.linearRampToValueAtTime(0.011, time + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0001, time + 0.048);

        src.connect(hp);
        hp.connect(env);
        env.connect(this._buses.shaker);
        src.start(time);
        src.stop(time + 0.055);
      }
    }

    _scheduleBgmStep(ctx, step, time, stepDur, loopCount) {
      // 8-bar (64 eighth-note steps) Studio-Ghibli-inspired Forest Temple suite in D minor / D Dorian
      // Bar chords: Dm9 -> Cadd9 -> Bbmaj7 -> Am7(sus4) -> Fmaj7 -> Cadd9 -> Gm9 -> Am7 -> Dm9
      const N = {
        F2: 87.31, G2: 98.00, A2: 110.00, Bb2: 116.54, C3: 130.81, D3: 146.83, E3: 164.81,
        F3: 174.61, G3: 196.00, A3: 220.00, Bb3: 233.08, C4: 261.63, D4: 293.66, E4: 329.63,
        F4: 349.23, G4: 392.00, A4: 440.00, Bb4: 466.16, C5: 523.25, D5: 587.33, E5: 659.25,
        F5: 698.46, G5: 783.99, A5: 880.00,
      };

      const bar = Math.floor(step / 8);
      const beatInBar = step % 8;

      // Lush Pad Chords (change cleanly every bar; split bar 8 into Am7 -> Dm9 home resolve)
      const pads = {
        0:  { notes: [N.D3, N.F3, N.A3, N.E4], dur: 8 },
        8:  { notes: [N.C3, N.G3, N.D4, N.E4], dur: 8 },
        16: { notes: [N.Bb2, N.F3, N.A3, N.D4], dur: 8 },
        24: { notes: [N.A2, N.E3, N.G3, N.D4], dur: 8 },
        32: { notes: [N.F3, N.A3, N.C4, N.E4], dur: 8 },
        40: { notes: [N.C3, N.G3, N.D4, N.E4], dur: 8 },
        48: { notes: [N.G2, N.D3, N.F3, N.A3], dur: 8 },
        56: { notes: [N.A2, N.E3, N.G3, N.C4], dur: 4 },
        60: { notes: [N.D3, N.A3, N.E4, N.F4], dur: 4 },
      };
      if (pads[step]) {
        this._playPadChord(ctx, pads[step].notes, time, pads[step].dur * stepDur, 0.02);
      }

      // Flowing Harp / Kalimba Arpeggio (gentle stereo alternating sweep)
      const arp = [
        // Bar 1: Dm9
        N.D4, N.A4, N.E5, N.F5, N.E5, N.A4, N.F4, N.A4,
        // Bar 2: Cadd9
        N.C4, N.G4, N.D5, N.E5, N.D5, N.G4, N.E4, N.G4,
        // Bar 3: Bbmaj7
        N.Bb3, N.F4, N.A4, N.D5, N.A4, N.F4, N.D4, N.F4,
        // Bar 4: Am7sus
        N.A3, N.E4, N.G4, N.D5, N.C5, N.A4, N.G4, N.E4,
        // Bar 5: Fmaj7
        N.F4, N.C5, N.E5, N.A5, N.E5, N.C5, N.A4, N.C5,
        // Bar 6: Cadd9
        N.C4, N.G4, N.D5, N.E5, N.G5, N.E5, N.D5, N.G4,
        // Bar 7: Gm9
        N.G3, N.D4, N.F4, N.A4, N.D5, N.A4, N.F4, N.D4,
        // Bar 8: Am7 -> Dm9
        N.A3, N.E4, N.G4, N.C5, N.D4, N.A4, N.E5, N.F5,
      ];
      const arpNote = arp[step];
      if (arpNote) {
        const arpVol = beatInBar === 0 ? 0.068 : (beatInBar === 4 ? 0.056 : 0.044);
        const arpPan = ((beatInBar % 4) - 1.5) * 0.16;
        this._playHarp(ctx, arpNote, time, arpVol, arpPan);
      }

      // Singable Forest Ocarina / Bamboo Flute Lead Melody (step -> [freq, durSteps])
      const melodyA = {
        // Section A (curious & enchanting)
        0:  [N.A4, 1.8], 2:  [N.F4, 0.95], 3:  [N.G4, 0.95], 4:  [N.A4, 1.9], 6:  [N.C5, 1.9],
        8:  [N.G4, 1.9], 10: [N.E4, 0.95], 11: [N.G4, 0.95], 12: [N.A4, 2.7], 15: [N.G4, 0.95],
        16: [N.F4, 1.8], 18: [N.D4, 0.95], 19: [N.F4, 0.95], 20: [N.A4, 1.9], 22: [N.G4, 0.95], 23: [N.F4, 0.95],
        24: [N.E4, 2.7], 27: [N.G4, 0.95], 28: [N.A4, 1.9], 30: [N.C5, 1.9],
        // Section B (soaring sunlit adventure chorus)
        32: [N.D5, 1.8], 34: [N.C5, 0.95], 35: [N.A4, 0.95], 36: [N.C5, 1.9], 38: [N.F5, 1.9],
        40: [N.E5, 1.9], 42: [N.D5, 0.95], 43: [N.C5, 0.95], 44: [N.G4, 2.7], 47: [N.A4, 0.95],
        48: [N.Bb4, 1.8], 50: [N.A4, 0.95], 51: [N.G4, 0.95], 52: [N.F4, 1.9], 54: [N.G4, 0.95], 55: [N.A4, 0.95],
        56: [N.E4, 1.9], 58: [N.G4, 0.95], 59: [N.E4, 0.95], 60: [N.D4, 3.6],
      };

      const mel = melodyA[step];
      if (mel) {
        const [mFreq, mSteps] = mel;
        // On alternating loops, lift Section B's delicate shimmer with celesta harmony
        this._playFlute(ctx, mFreq, time, mSteps * stepDur, bar >= 4 ? 0.072 : 0.064);
        if (loopCount % 2 === 1 && bar >= 4 && (beatInBar === 0 || beatInBar === 4)) {
          this._playBell(ctx, mFreq * 2 <= 1600 ? mFreq * 2 : mFreq, time + 0.015, 0.026);
        }
      }

      // Warm Plucked Bass (root on beat 1, gentle syncopated fifth/pickup on beat 4)
      const bassMap = {
        0:  [N.D3, 1.1],  6:  [N.A2, 0.55],
        8:  [N.C3, 1.1],  14: [N.G2, 0.55],
        16: [N.Bb2, 1.1], 22: [N.F2, 0.55],
        24: [N.A2, 1.1],  28: [N.E3, 0.85],
        32: [N.F2, 1.1],  38: [N.C3, 0.55],
        40: [N.C3, 1.1],  46: [N.G2, 0.55],
        48: [N.G2, 1.1],  54: [N.D3, 0.55],
        56: [N.A2, 0.95], 60: [N.D3, 1.15],
      };
      if (bassMap[step]) {
        this._playBass(ctx, bassMap[step][0], time, bassMap[step][1], 0.078);
      }

      // Gentle Organic Groove (hand-drum + soft bamboo shaker)
      if (beatInBar === 0) {
        this._playPerc(ctx, 'bongoLow', time);
      } else if (beatInBar === 3 || beatInBar === 6) {
        this._playPerc(ctx, 'bongoHigh', time);
      }
      if (beatInBar === 2 || beatInBar === 4 || beatInBar === 7) {
        this._playPerc(ctx, 'shaker', time);
      }
    }

    // Cheerful Parisian Bistro / Cozy Kitchen Jazz-Marimba 8-bar loop (C Major -> Am7 -> Fmaj7 -> G7!)
    _scheduleKitchenBgmStep(ctx, step, time, stepDur, loopCount) {
      const N = {
        G2: 98.00, A2: 110.00, B2: 123.47, C3: 130.81, D3: 146.83, E3: 164.81, F3: 174.61, G3: 196.00,
        A3: 220.00, B3: 246.94, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.00,
        A4: 440.00, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.00,
      };
      const bar = Math.floor(step / 8);
      const beat = step % 8;

      // Bouncy upbeat walking/pizzicato bass
      const bassSteps = {
        0: N.C3, 4: N.G2, 6: N.A2,
        8: N.A2, 12: N.E3, 14: N.G2,
        16: N.F3, 20: N.C3, 22: N.D3,
        24: N.G2, 28: N.D3, 30: N.B2,
        32: N.E3, 36: N.B2, 38: N.A2,
        40: N.A2, 44: N.E3, 46: N.G2,
        48: N.F3, 52: N.D3, 54: N.G2,
        56: N.G2, 60: N.C3, 62: N.G2,
      };
      if (bassSteps[step]) {
        this._playBass(ctx, bassSteps[step], time, 0.38, 0.082);
      }

      // Crisp off-beat accordion/guitar comping chord chops (beats 2 and 6)
      const compChords = [
        [N.E4, N.G4, N.C5], // Bar 1: C
        [N.E4, N.G4, N.C5], // Bar 2: Am7
        [N.F4, N.A4, N.C5], // Bar 3: F
        [N.F4, N.G4, N.B4], // Bar 4: G7
        [N.E4, N.G4, N.B4], // Bar 5: Em7
        [N.E4, N.A4, N.C5], // Bar 6: Am
        [N.F4, N.A4, N.D5], // Bar 7: Dm7
        [N.F4, N.G4, N.B4], // Bar 8: G7 -> C
      ];
      if (beat === 2 || beat === 6) {
        for (const cf of compChords[bar]) {
          this._playHarp(ctx, cf, time, 0.032, beat === 2 ? -0.22 : 0.22);
        }
      }

      // Playful whistling/marimba kitchen melody
      const mel = {
        // Section A: Sunny bistro prep!
        0:  [N.E5, 0.9], 1:  [N.G5, 0.9], 2:  [N.E5, 0.9], 4:  [N.C5, 1.4], 6:  [N.D5, 0.9], 7:  [N.E5, 0.9],
        8:  [N.C5, 1.4], 10: [N.A4, 0.9], 12: [N.E5, 1.4], 14: [N.D5, 0.9], 15: [N.C5, 0.9],
        16: [N.A4, 0.9], 17: [N.C5, 0.9], 18: [N.F5, 1.4], 20: [N.E5, 0.9], 22: [N.D5, 0.9], 23: [N.C5, 0.9],
        24: [N.D5, 2.2], 28: [N.G4, 0.9], 30: [N.B4, 0.9], 31: [N.D5, 0.9],
        // Section B: Hurry, orders are flying!
        32: [N.G5, 1.3], 34: [N.E5, 0.9], 35: [N.D5, 0.9], 36: [N.E5, 1.4], 38: [N.G5, 1.4],
        40: [N.A5, 1.4], 42: [N.G5, 0.9], 43: [N.E5, 0.9], 44: [N.C5, 1.8], 46: [N.D5, 0.9], 47: [N.E5, 0.9],
        48: [N.F5, 1.4], 50: [N.E5, 0.9], 51: [N.D5, 0.9], 52: [N.C5, 1.4], 54: [N.A4, 0.9], 55: [N.D5, 0.9],
        56: [N.B4, 1.4], 58: [N.D5, 0.9], 59: [N.G5, 0.9], 60: [N.C5, 2.8],
      };
      if (mel[step]) {
        const [f, d] = mel[step];
        this._playHarp(ctx, f, time, 0.064, (beat % 2 === 0) ? -0.1 : 0.1);
        if (loopCount % 2 === 1 && bar >= 4) {
          this._playFlute(ctx, f, time, d * stepDur, 0.044);
        }
      }

      // Light bistro woodblock & brush shaker groove
      if (beat === 0 || beat === 4) {
        this._playPerc(ctx, 'bongoLow', time);
      } else if (beat === 2 || beat === 6) {
        this._playPerc(ctx, 'bongoHigh', time);
      }
      if (beat % 2 === 1) {
        this._playPerc(ctx, 'shaker', time);
      }
    }

    _startBgmLoop() {
      if (this._bgmTimer) return;
      const ctx = this._ensureContext();
      if (!ctx) return;

      const bus = this._ensureBgmBus(ctx);
      const fadeStart = ctx.currentTime;
      try {
        bus.gain.cancelScheduledValues(fadeStart);
        bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), fadeStart);
        bus.gain.linearRampToValueAtTime(0.92, fadeStart + 0.55);
      } catch {
        bus.gain.value = 0.92;
      }

      const STEP_DUR = this._bgmTrack === 'kitchen' ? 0.242 : 0.268;
      this._bgmNextTime = ctx.currentTime + 0.06;

      this._bgmTimer = setInterval(() => {
        if (!this._bgmActive || !this.enabled || !this.bgmEnabled) {
          this._stopBgmTimer();
          return;
        }
        if (document.visibilityState === 'hidden') return;
        const activeCtx = this._ensureContext();
        if (!activeCtx || activeCtx.state !== 'running') return;

        // Recover gracefully if tab paused or lagged behind
        if (this._bgmNextTime < activeCtx.currentTime - 0.25) {
          this._bgmNextTime = activeCtx.currentTime + 0.05;
        }

        // Sample-accurate 140ms lookahead scheduler (zero timer jitter!)
        while (this._bgmNextTime < activeCtx.currentTime + 0.14) {
          if (this._bgmTrack === 'kitchen') {
            this._scheduleKitchenBgmStep(activeCtx, this._bgmStep, this._bgmNextTime, STEP_DUR, this._bgmLoopCount);
          } else {
            this._scheduleBgmStep(activeCtx, this._bgmStep, this._bgmNextTime, STEP_DUR, this._bgmLoopCount);
          }
          this._bgmNextTime += STEP_DUR;
          this._bgmStep += 1;
          if (this._bgmStep >= 64) {
            this._bgmStep = 0;
            this._bgmLoopCount += 1;
          }
        }
      }, 40);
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
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(510, now + 0.085);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    // Playful bouncy spring pad launch
    playSpring() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();
      const ovGain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(640, now + 0.17);

      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(420, now);
      overtone.frequency.exponentialRampToValueAtTime(1180, now + 0.16);
      ovGain.gain.value = 0.25;

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

      osc.connect(gain);
      overtone.connect(ovGain);
      ovGain.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      overtone.start(now);
      osc.stop(now + 0.26);
      overtone.stop(now + 0.26);
    }

    // Magical crystalline rune portal warp
    playPortal() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [587.33, 880.0, 1174.66, 1567.98].forEach((freq, idx) => {
        const start = now + idx * 0.036;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.12, start + 0.18);
        gain.gain.setValueAtTime(0.0008, start);
        gain.gain.linearRampToValueAtTime(0.085, start + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.26);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.28);
      });
    }

    // Soft temple breeze whoosh when riding upward wind fan
    playWindPulse() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this._getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(620, now);
      bp.frequency.exponentialRampToValueAtTime(1250, now + 0.24);
      bp.Q.value = 2.4;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0008, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.07);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.28);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.3);
    }

    // Sparkling crystalline temple gem chime (D-minor harmonic triad)
    playGem() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [587.33, 880.0, 1174.66].forEach((freq, idx) => {
        const start = now + idx * 0.045;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = idx === 2 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.11, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.26);
      });
    }

    // Warm wooden/stone lever latch click
    playLever() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.085);
      filter.type = 'lowpass';
      filter.frequency.value = 650;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.007);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    }

    // Soft steam-splash + gentle descending sigh
    playSplashDeath() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(349.23, now);
      osc.frequency.exponentialRampToValueAtTime(146.83, now + 0.26);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.1, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);

      const hiss = ctx.createBufferSource();
      hiss.buffer = this._getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, now);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.22);
      bp.Q.value = 1.2;
      const hGain = ctx.createGain();
      hGain.gain.setValueAtTime(0.001, now);
      hGain.gain.linearRampToValueAtTime(0.12, now + 0.012);
      hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      hiss.connect(bp);
      bp.connect(hGain);
      hGain.connect(ctx.destination);
      hiss.start(now);
      hiss.stop(now + 0.25);
    }

    // Radiant D-major victory harp glissando + chord bloom for Firewater level clear
    playLevelClear() {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime;
      const arpNotes = [293.66, 369.99, 440.0, 587.33, 739.99, 880.0, 1174.66];
      arpNotes.forEach((freq, idx) => {
        const start = now + idx * 0.068;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = idx >= 4 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        filter.type = 'lowpass';
        filter.frequency.value = 3200;

        const dur = idx === arpNotes.length - 1 ? 0.95 : 0.42;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(idx === arpNotes.length - 1 ? 0.14 : 0.11, start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.04);
      });

      // Warm sustained triumph chord underneath
      [293.66, 440.0, 587.33, 739.99].forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + 0.34);
        gain.gain.setValueAtTime(0.0001, now + 0.34);
        gain.gain.linearRampToValueAtTime(0.045, now + 0.5);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + 0.34);
        osc.stop(now + 1.5);
      });
    }

    // ==================== MINI OVERCOOKED KITCHEN SFX ====================
    playChop() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(115, now + 0.045);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    }

    playPickup() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(660, now + 0.06);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.1, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    }

    playDrop() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.055);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    }

    playSizzle() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this._getNoiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3200;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      src.connect(hp);
      hp.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.25);
    }

    // Classic brass counter service bell DING + happy chord!
    playServeBell() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [1318.51, 2637.02].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(idx === 0 ? 0.16 : 0.06, now + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.58);
      });
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const start = now + 0.07 + idx * 0.045;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.08, start + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.26);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.28);
      });
    }

    playDash() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this._getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(900, now);
      bp.frequency.exponentialRampToValueAtTime(2200, now + 0.11);
      bp.Q.value = 1.6;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.09, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.14);
    }

    // Playful parabolic arc whoosh-pop for throwing ingredients!
    playThrow() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.11);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.11, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    }

    playBurnWarn() {
      const ctx = this._ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      [880, 880].forEach((freq, idx) => {
        const start = now + idx * 0.11;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.09, start + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.08);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.09);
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
