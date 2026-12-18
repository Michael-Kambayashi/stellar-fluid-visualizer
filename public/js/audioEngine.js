/**
 * Unified Web Audio Engine supporting:
 * 1. Real FFT via AnalyserNode on direct/local <video>/<audio> elements
 * 2. Real FFT via built-in Cosmic Synth procedural tracks ('nebula' | 'pulse')
 * 3. Real FFT via Live Browser Tab Audio Capture (getDisplayMedia)
 * 4. Harmonic Reactive Sync driven by embedded YouTube / Vimeo player state
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.masterGain = null;
    this.freqData = null;

    this.mode = 'idle'; // 'idle' | 'direct' | 'demo' | 'tab-capture' | 'yt-sync'
    this.title = 'Ambient Starlight';
    this.isPlaying = false;
    this.volume = 0.8;

    this.mediaEl = null;
    this.mediaSource = null;
    this.mediaSourceMap = new WeakMap();

    this.captureStream = null;
    this.captureSource = null;

    this.demoTimer = null;
    this.demoTrack = null;
    this.demoNodes = [];

    this.externalController = null;
    this.syncState = { isPlaying: false, currentTime: 0, volume: 0.8 };

    this.spectrum = new Float32Array(64);
    this.smoothBass = 0;
    this.smoothMid = 0;
    this.smoothTreble = 0;
    this.prevBass = 0;
    this.beatLevel = 0;

    this.listeners = new Set();
  }

  /**
   * Subscribe to track/state changes.
   */
  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => this.listeners.delete(listener);
  }

  /**
   * Notify subscribers of audio mode/title/playback changes.
   */
  emit() {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) fn(snap);
  }

  /**
   * Return current playback metadata snapshot.
   */
  getSnapshot() {
    return {
      mode: this.mode,
      title: this.title,
      isPlaying: this.isPlaying,
      volume: this.volume,
      hasTabCapture: Boolean(this.captureStream),
    };
  }

  /**
   * Lazily initialize or resume the Web Audio AudioContext & AnalyserNode.
   */
  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      this.analyser.smoothingTimeConstant = 0.78;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /**
   * Set output volume (0..1) across Web Audio and active media/embed players.
   */
  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
    if (this.mediaEl) {
      this.mediaEl.volume = this.volume;
    }
    if (this.externalController?.setVolume) {
      this.externalController.setVolume(Math.round(this.volume * 100));
    }
    this.emit();
  }

  /**
   * Stop built-in synth demo oscillators & intervals.
   */
  stopDemo() {
    if (this.demoTimer) {
      clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
    for (const node of this.demoNodes) {
      try {
        if (typeof node.stop === 'function') node.stop();
        node.disconnect();
      } catch {
        // ignore already stopped nodes
      }
    }
    this.demoNodes = [];
    this.demoTrack = null;
  }

  /**
   * Stop tab audio capture stream.
   */
  stopTabCapture() {
    if (this.captureSource) {
      try {
        this.captureSource.disconnect();
      } catch {
        // ignore
      }
      this.captureSource = null;
    }
    if (this.captureStream) {
      for (const track of this.captureStream.getTracks()) {
        track.stop();
      }
      this.captureStream = null;
    }
    if (this.mode === 'tab-capture') {
      this.mode = this.externalController ? 'yt-sync' : 'idle';
      this.emit();
    }
  }

  /**
   * Connect a direct <video> or <audio> element to the real AnalyserNode.
   */
  attachMediaElement(mediaEl, title = 'Linked Media') {
    this.stopDemo();
    this.externalController = null;
    this.mediaEl = mediaEl;
    this.title = title;

    try {
      this.ensureContext();
      let source = this.mediaSourceMap.get(mediaEl);
      if (!source) {
        source = this.ctx.createMediaElementSource(mediaEl);
        this.mediaSourceMap.set(mediaEl, source);
      }
      if (this.mediaSource && this.mediaSource !== source) {
        try {
          this.mediaSource.disconnect();
        } catch {
          // ignore
        }
      }
      this.mediaSource = source;
      this.mediaSource.connect(this.analyser);
      this.mode = 'direct';
    } catch {
      // Remote media without CORS still plays cleanly via harmonic sync
      this.mode = 'yt-sync';
    }

    mediaEl.volume = this.volume;
    mediaEl.onplay = () => {
      this.ensureContext();
      this.isPlaying = true;
      this.emit();
    };
    mediaEl.onpause = () => {
      this.isPlaying = false;
      this.emit();
    };
    mediaEl.onended = () => {
      this.isPlaying = false;
      this.emit();
    };

    this.isPlaying = !mediaEl.paused;
    this.emit();
  }

  /**
   * Register an external embedded video controller (e.g. YouTube YT.Player).
   */
  attachExternalController(title, controller) {
    this.stopDemo();
    if (this.mediaEl) {
      try {
        this.mediaEl.pause();
      } catch {
        // ignore
      }
      this.mediaEl = null;
    }
    this.externalController = controller;
    this.title = title || 'Embedded Video';
    if (!this.captureStream) {
      this.mode = 'yt-sync';
    }
    this.emit();
  }

  /**
   * Update live playback state reported by an embedded player (YT.Player).
   */
  updateExternalSyncState(state) {
    Object.assign(this.syncState, state);
    if (typeof state.isPlaying === 'boolean') {
      this.isPlaying = state.isPlaying;
    }
    if (state.title) {
      this.title = state.title;
    }
    this.emit();
  }

  /**
   * Start one of the two built-in procedural Web Audio Cosmic Synths with real FFT.
   */
  playDemo(trackId = 'nebula') {
    this.stopDemo();
    if (this.mediaEl) {
      try {
        this.mediaEl.pause();
      } catch {
        // ignore
      }
    }
    this.externalController = null;
    this.ensureContext();

    this.demoTrack = trackId;
    this.mode = 'demo';
    this.isPlaying = true;
    this.title = trackId === 'pulse' ? 'Starlight Pulse (Synth)' : 'Nebula Drift (Synth)';

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Warm sub-pad drone routed into AnalyserNode
    const droneFreqs = trackId === 'pulse' ? [65.41, 98.0, 130.81] : [55.0, 82.41, 110.0, 164.81];
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(trackId === 'pulse' ? 780 : 520, now);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.16, now);
    padFilter.connect(padGain);
    padGain.connect(this.analyser);
    this.demoNodes.push(padFilter, padGain);

    for (let i = 0; i < droneFreqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(droneFreqs[i], now);
      osc.detune.setValueAtTime((i - 1.5) * 7, now);
      osc.connect(padFilter);
      osc.start(now);
      this.demoNodes.push(osc);
    }

    // Rhythmic arpeggio + sub-kick pulse
    const scale =
      trackId === 'pulse'
        ? [130.81, 196.0, 233.08, 261.63, 311.13, 392.0, 311.13, 261.63]
        : [110.0, 164.81, 196.0, 220.0, 261.63, 329.63, 261.63, 196.0];
    let step = 0;
    const stepMs = trackId === 'pulse' ? 210 : 340;

    const triggerStep = () => {
      if (!this.ctx || !this.isPlaying || this.mode !== 'demo') return;
      const t = this.ctx.currentTime;

      // Kick pulse every 2 or 4 steps
      if (step % (trackId === 'pulse' ? 2 : 4) === 0) {
        const kick = this.ctx.createOscillator();
        const kGain = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(trackId === 'pulse' ? 128 : 96, t);
        kick.frequency.exponentialRampToValueAtTime(34, t + 0.24);
        kGain.gain.setValueAtTime(trackId === 'pulse' ? 0.42 : 0.3, t);
        kGain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        kick.connect(kGain);
        kGain.connect(this.analyser);
        kick.start(t);
        kick.stop(t + 0.3);
      }

      // Shimmer bell note
      const noteFreq = scale[step % scale.length] * (step % 16 >= 12 ? 2 : 1);
      const bell = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      bell.type = trackId === 'pulse' ? 'triangle' : 'sine';
      bell.frequency.setValueAtTime(noteFreq, t);
      bGain.gain.setValueAtTime(0.001, t);
      bGain.gain.linearRampToValueAtTime(0.14, t + 0.03);
      bGain.gain.exponentialRampToValueAtTime(0.001, t + (trackId === 'pulse' ? 0.38 : 0.65));
      bell.connect(bGain);
      bGain.connect(this.analyser);
      bell.start(t);
      bell.stop(t + 0.7);

      // Gentle filter sweep
      padFilter.frequency.setTargetAtTime(
        (trackId === 'pulse' ? 680 : 420) + Math.sin(step * 0.4) * 260,
        t,
        0.15
      );

      step++;
    };

    triggerStep();
    this.demoTimer = setInterval(triggerStep, stepMs);
    this.emit();
  }

  /**
   * Capture live browser tab audio via getDisplayMedia for exact real-time YouTube FFT.
   */
  async startTabCapture() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Live Tab Audio Capture is not supported in this browser.');
    }

    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });

    const audioTracks = stream.getAudioTracks();
    if (!audioTracks.length) {
      for (const t of stream.getTracks()) t.stop();
      throw new Error('No audio track was shared. Select a browser tab and enable "Share tab audio".');
    }

    this.stopTabCapture();
    this.stopDemo();
    this.ensureContext();

    this.captureStream = stream;
    // Route captured audio into AnalyserNode ONLY (not masterGain) to avoid echo
    this.captureSource = this.ctx.createMediaStreamSource(new MediaStream(audioTracks));
    this.captureSource.connect(this.analyser);

    this.mode = 'tab-capture';
    this.isPlaying = true;
    this.title = 'Live Tab Audio FFT';

    audioTracks[0].addEventListener('ended', () => {
      this.stopTabCapture();
    });

    this.emit();
  }

  /**
   * Toggle play/pause across whichever source is currently active.
   */
  togglePlay() {
    if (this.mode === 'direct' && this.mediaEl) {
      if (this.mediaEl.paused) {
        this.mediaEl.play().catch(() => {});
      } else {
        this.mediaEl.pause();
      }
      return;
    }

    if (this.mode === 'demo') {
      if (this.isPlaying) {
        this.stopDemo();
        this.isPlaying = false;
        this.emit();
      } else {
        this.playDemo(this.demoTrack || 'nebula');
      }
      return;
    }

    if (this.externalController) {
      if (this.isPlaying) {
        this.externalController.pause?.();
      } else {
        this.externalController.play?.();
      }
      return;
    }

    // Idle state: start Cosmic Synth Nebula Drift on first play press
    this.playDemo('nebula');
  }

  /**
   * Sample normalized audio bands & 64-bin spectrum every animation frame.
   */
  sample(timeSec) {
    const useAnalyser =
      this.analyser &&
      this.freqData &&
      (this.mode === 'direct' || this.mode === 'demo' || this.mode === 'tab-capture');

    let rawBass = 0;
    let rawMid = 0;
    let rawTreble = 0;

    if (useAnalyser) {
      this.analyser.getByteFrequencyData(this.freqData);
      const binCount = this.freqData.length;
      const binsPerBand = Math.max(1, Math.floor(binCount / 64));

      for (let i = 0; i < 64; i++) {
        let sum = 0;
        const start = i * binsPerBand;
        for (let j = 0; j < binsPerBand && start + j < binCount; j++) {
          sum += this.freqData[start + j];
        }
        const val = sum / (binsPerBand * 255);
        this.spectrum[i] += (val - this.spectrum[i]) * 0.42;
      }

      for (let i = 0; i < 8; i++) rawBass += this.spectrum[i];
      rawBass /= 8;
      for (let i = 8; i < 28; i++) rawMid += this.spectrum[i];
      rawMid /= 20;
      for (let i = 28; i < 56; i++) rawTreble += this.spectrum[i];
      rawTreble /= 28;
    } else if (this.mode === 'yt-sync' && this.isPlaying) {
      // Dynamic harmonic fluid motion synced with embedded YouTube/Vimeo playback
      const pt = this.syncState.currentTime || timeSec;
      const tempoPulse = Math.pow(0.5 + 0.5 * Math.sin(pt * 4.2), 2.4);
      const subWave = 0.5 + 0.5 * Math.sin(pt * 1.45);
      for (let i = 0; i < 64; i++) {
        const u = i / 63;
        const harmonic =
          0.32 +
          0.35 * Math.sin(u * 9.0 - pt * 3.1) * subWave +
          0.25 * Math.cos(u * 17.0 + pt * 4.6) +
          (u < 0.25 ? tempoPulse * 0.42 : 0);
        const clamped = Math.max(0.06, Math.min(1, harmonic * (0.65 + this.volume * 0.45)));
        this.spectrum[i] += (clamped - this.spectrum[i]) * 0.26;
      }
      rawBass = 0.34 + tempoPulse * 0.52;
      rawMid = 0.28 + subWave * 0.38;
      rawTreble = 0.22 + (0.5 + 0.5 * Math.sin(pt * 6.4)) * 0.36;
    } else {
      // Calm gentle cosmic starlight breathing when idle/paused
      for (let i = 0; i < 64; i++) {
        const idleVal = 0.06 + 0.05 * Math.sin(timeSec * 1.1 + i * 0.22);
        this.spectrum[i] += (idleVal - this.spectrum[i]) * 0.08;
      }
      rawBass = 0.06;
      rawMid = 0.07;
      rawTreble = 0.05;
    }

    this.smoothBass += (rawBass - this.smoothBass) * 0.28;
    this.smoothMid += (rawMid - this.smoothMid) * 0.25;
    this.smoothTreble += (rawTreble - this.smoothTreble) * 0.28;

    const deltaBass = this.smoothBass - this.prevBass;
    this.prevBass = this.smoothBass;
    if (deltaBass > 0.045) {
      this.beatLevel = Math.min(1, this.beatLevel + deltaBass * 5.2);
    }
    this.beatLevel *= 0.88;

    const energy = this.smoothBass * 0.46 + this.smoothMid * 0.34 + this.smoothTreble * 0.2;

    return {
      bass: this.smoothBass,
      mid: this.smoothMid,
      treble: this.smoothTreble,
      energy,
      beat: this.beatLevel,
      spectrum: this.spectrum,
      isPlaying: this.isPlaying,
      mode: this.mode,
      title: this.title,
    };
  }
}
