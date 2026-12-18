/**
 * Unified Web Audio Engine supporting 5 separated musical frequency stems,
 * onset transients (kickHit, snareHit), real time-domain waveform, and 128-bin spectrum.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.masterGain = null;
    this.freqData = null;
    this.timeData = null;
    this.noiseBuffer = null;

    this.mode = 'idle'; // 'idle' | 'direct' | 'demo' | 'tab-capture' | 'yt-sync'
    this.title = 'Ambient Void';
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

    this.spectrum = new Float32Array(128);
    this.waveform = new Float32Array(128);

    // 5 separated stems + transient detectors
    this.stems = {
      subKick: 0,
      lowMid: 0,
      midVocal: 0,
      highSynth: 0,
      airSpark: 0,
    };
    this.prevSub = 0;
    this.prevMid = 0;
    this.kickHit = 0;
    this.snareHit = 0;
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
   * Lazily initialize or resume Web Audio AudioContext, AnalyserNode, and noise buffer.
   */
  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.62;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Uint8Array(this.analyser.fftSize);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Reusable 1s white noise buffer for synth snares & hi-hats
      const len = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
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
   * Trigger a crisp filtered-noise percussion burst (snare or hi-hat) into AnalyserNode.
   */
  triggerNoiseHit(type = 'snare') {
    if (!this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    if (type === 'snare') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1450, t);
      filter.Q.setValueAtTime(1.1, t);
      gain.gain.setValueAtTime(0.32, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
    } else {
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(6800, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    }

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.analyser);
    src.start(t);
    src.stop(t + 0.22);
  }

  /**
   * Start one of the two built-in multi-stem Web Audio Cosmic Synths with real FFT.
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

    // Subtle atmospheric sub-pad
    const padFreqs = trackId === 'pulse' ? [65.41, 130.81] : [55.0, 110.0, 164.81];
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.setValueAtTime(trackId === 'pulse' ? 420 : 320, now);

    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.1, now);
    padFilter.connect(padGain);
    padGain.connect(this.analyser);
    this.demoNodes.push(padFilter, padGain);

    for (let i = 0; i < padFreqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(padFreqs[i], now);
      osc.connect(padFilter);
      osc.start(now);
      this.demoNodes.push(osc);
    }

    const scale =
      trackId === 'pulse'
        ? [261.63, 392.0, 523.25, 622.25, 783.99, 622.25, 523.25, 392.0]
        : [220.0, 329.63, 440.0, 523.25, 659.25, 523.25, 392.0, 329.63];
    let step = 0;
    const stepMs = trackId === 'pulse' ? 175 : 260;

    const triggerStep = () => {
      if (!this.ctx || !this.isPlaying || this.mode !== 'demo') return;
      const t = this.ctx.currentTime;
      const barPos = step % 16;

      // Phrase breathing: brief quiet drop on barPos 14-15 every 2nd bar so valleys go dark
      const inBreak = step % 32 >= 28;

      // 1. Punchy sub-kick on distinct syncopated beats
      const isKick =
        !inBreak &&
        (barPos === 0 ||
          barPos === 6 ||
          barPos === 8 ||
          (trackId === 'pulse' && barPos === 11));
      if (isKick) {
        const kick = this.ctx.createOscillator();
        const kGain = this.ctx.createGain();
        kick.type = 'sine';
        kick.frequency.setValueAtTime(118, t);
        kick.frequency.exponentialRampToValueAtTime(32, t + 0.24);
        kGain.gain.setValueAtTime(0.58, t);
        kGain.gain.exponentialRampToValueAtTime(0.001, t + 0.29);
        kick.connect(kGain);
        kGain.connect(this.analyser);
        kick.start(t);
        kick.stop(t + 0.31);
      }

      // 2. Crisp mid-band snare transient
      if (!inBreak && (barPos === 4 || barPos === 12)) {
        this.triggerNoiseHit('snare');
      }

      // 3. High air sparkle hi-hat
      if (barPos % 2 === 1 && !inBreak) {
        this.triggerNoiseHit('hat');
      }

      // 4. High-frequency harmonic synth phrase (leaves resting gaps)
      if (!inBreak && (barPos % 3 === 0 || barPos === 7 || barPos === 14)) {
        const noteFreq = scale[(step + (barPos === 14 ? 3 : 0)) % scale.length];
        const lead = this.ctx.createOscillator();
        const lGain = this.ctx.createGain();
        lead.type = trackId === 'pulse' ? 'sawtooth' : 'triangle';
        lead.frequency.setValueAtTime(noteFreq * (barPos >= 8 ? 2 : 1), t);
        lGain.gain.setValueAtTime(0.001, t);
        lGain.gain.linearRampToValueAtTime(0.14, t + 0.015);
        lGain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        lead.connect(lGain);
        lGain.connect(this.analyser);
        lead.start(t);
        lead.stop(t + 0.36);
      }

      padFilter.frequency.setTargetAtTime(
        inBreak ? 160 : 320 + Math.sin(step * 0.35) * 180,
        t,
        0.12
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

    this.playDemo('pulse');
  }

  /**
   * Helper: average frequency bin range normalized 0..1.
   */
  avgBins(arr, startBin, endBin) {
    let sum = 0;
    const count = Math.max(1, endBin - startBin + 1);
    for (let i = startBin; i <= endBin && i < arr.length; i++) {
      sum += arr[i];
    }
    return sum / (count * 255);
  }

  /**
   * Sample 5 separated frequency stems, onset transients, 128-bin spectrum,
   * and 128-sample time-domain waveform every animation frame.
   */
  sample(timeSec) {
    const useAnalyser =
      this.analyser &&
      this.freqData &&
      this.timeData &&
      (this.mode === 'direct' || this.mode === 'demo' || this.mode === 'tab-capture');

    let rawSub = 0;
    let rawLowMid = 0;
    let rawMid = 0;
    let rawHigh = 0;
    let rawAir = 0;

    if (useAnalyser) {
      this.analyser.getByteFrequencyData(this.freqData);
      this.analyser.getByteTimeDomainData(this.timeData);

      // 128-bin logarithmic-ish spectrum mapping
      const maxBin = this.freqData.length - 1;
      for (let i = 0; i < 128; i++) {
        const u = i / 127;
        const bin = Math.min(maxBin, Math.floor(Math.pow(u, 1.65) * (maxBin * 0.72)));
        const val = this.freqData[bin] / 255;
        this.spectrum[i] += (val - this.spectrum[i]) * 0.5;
      }

      // 128-sample time-domain waveform (-1..1)
      const step = Math.max(1, Math.floor(this.timeData.length / 128));
      for (let i = 0; i < 128; i++) {
        const sampleVal = (this.timeData[i * step] - 128) / 128;
        this.waveform[i] += (sampleVal - this.waveform[i]) * 0.55;
      }

      // SampleRate ~48kHz, fftSize 1024 => ~46.8 Hz/bin
      rawSub = this.avgBins(this.freqData, 0, 2);
      rawLowMid = this.avgBins(this.freqData, 3, 8);
      rawMid = this.avgBins(this.freqData, 9, 36);
      rawHigh = this.avgBins(this.freqData, 37, 128);
      rawAir = this.avgBins(this.freqData, 129, 320);
    } else if (this.mode === 'yt-sync' && this.isPlaying) {
      // Multi-stem expressive phrasing synced to live embedded video time
      const pt = this.syncState.currentTime || timeSec;
      const bar = Math.floor(pt * 2) % 16;
      const phrase = 0.55 + 0.45 * Math.sin(pt * 0.45);
      const kickEnv = Math.pow(Math.max(0, Math.sin(pt * 3.14159)), 6);
      const snareEnv = bar % 4 === 2 ? Math.pow(Math.max(0, Math.sin(pt * 6.283)), 5) : 0.06;
      const melodyEnv = Math.max(0, Math.sin(pt * 1.9 + 0.7)) * phrase;
      const airEnv = Math.pow(0.5 + 0.5 * Math.sin(pt * 9.4), 3) * phrase;

      rawSub = kickEnv * 0.86 * (0.6 + this.volume * 0.4);
      rawLowMid = (0.14 + 0.32 * Math.sin(pt * 1.2) ** 2) * phrase;
      rawMid = (0.18 + snareEnv * 0.72 + melodyEnv * 0.35) * (0.6 + this.volume * 0.4);
      rawHigh = (0.12 + melodyEnv * 0.68) * (0.6 + this.volume * 0.4);
      rawAir = airEnv * 0.64;

      for (let i = 0; i < 128; i++) {
        const u = i / 127;
        const leftPeak = Math.exp(-Math.pow((u - 0.24) / 0.09, 2)) * rawSub;
        const midPeak = Math.exp(-Math.pow((u - 0.5) / 0.11, 2)) * rawMid;
        const rightPeak = Math.exp(-Math.pow((u - 0.76) / 0.12, 2)) * (rawHigh + rawAir * 0.6);
        const val = Math.min(1, leftPeak + midPeak + rightPeak);
        this.spectrum[i] += (val - this.spectrum[i]) * 0.35;

        const wave =
          Math.sin(u * 28.0 - pt * 12.0) * rawHigh * 0.6 +
          Math.cos(u * 54.0 + pt * 18.0) * rawAir * 0.45;
        this.waveform[i] += (wave - this.waveform[i]) * 0.4;
      }
    } else {
      // Quiet dark calm breathing when idle/paused
      for (let i = 0; i < 128; i++) {
        const u = i / 127;
        const subtle =
          0.04 +
          0.03 * Math.sin(timeSec * 0.7 + u * 6.0) * Math.exp(-Math.pow((u - 0.5) * 2.2, 2));
        this.spectrum[i] += (subtle - this.spectrum[i]) * 0.08;
        this.waveform[i] *= 0.88;
      }
      rawSub = 0.04;
      rawLowMid = 0.05;
      rawMid = 0.04;
      rawHigh = 0.03;
      rawAir = 0.02;
    }

    // Fast-attack, musical-decay envelope followers per stem
    const env = (cur, target) =>
      target > cur ? cur + (target - cur) * 0.62 : cur + (target - cur) * 0.14;

    this.stems.subKick = env(this.stems.subKick, rawSub);
    this.stems.lowMid = env(this.stems.lowMid, rawLowMid);
    this.stems.midVocal = env(this.stems.midVocal, rawMid);
    this.stems.highSynth = env(this.stems.highSynth, rawHigh);
    this.stems.airSpark = env(this.stems.airSpark, rawAir);

    // Distinct kick & snare transient impulses
    const dSub = this.stems.subKick - this.prevSub;
    this.prevSub = this.stems.subKick;
    if (dSub > 0.035) this.kickHit = Math.min(1.2, this.kickHit + dSub * 6.5);
    this.kickHit *= 0.84;

    const dMid = this.stems.midVocal - this.prevMid;
    this.prevMid = this.stems.midVocal;
    if (dMid > 0.03) this.snareHit = Math.min(1.2, this.snareHit + dMid * 6.0);
    this.snareHit *= 0.82;

    this.beatLevel = Math.max(this.kickHit, this.snareHit * 0.85);

    const bass = this.stems.subKick * 0.65 + this.stems.lowMid * 0.35;
    const mid = this.stems.midVocal;
    const treble = this.stems.highSynth * 0.6 + this.stems.airSpark * 0.4;
    const energy = bass * 0.44 + mid * 0.32 + treble * 0.24;

    return {
      subKick: this.stems.subKick,
      lowMid: this.stems.lowMid,
      midVocal: this.stems.midVocal,
      highSynth: this.stems.highSynth,
      airSpark: this.stems.airSpark,
      kickHit: this.kickHit,
      snareHit: this.snareHit,
      bass,
      mid,
      treble,
      energy,
      beat: this.beatLevel,
      spectrum: this.spectrum,
      waveform: this.waveform,
      isPlaying: this.isPlaying,
      mode: this.mode,
      title: this.title,
    };
  }
}
