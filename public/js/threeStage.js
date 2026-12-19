import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const SPEC_W = 160;
const HIST_ROWS = 240;
const MAX_ROWS = 220;
const FILAMENT_COLS = 320;
const WIDTH_SPAN = 64;
const MACRO_BLUR_RADIUS = 7;

/**
 * Shared GLSL noise & hue-rotation utilities.
 */
const GLSL_COMMON = /* glsl */ `
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm4(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += amp * noise2D(p);
      p = rot * p * 2.04 + vec2(17.1, 31.7);
      amp *= 0.5;
    }
    return v;
  }

  vec3 rotateHue(vec3 col, float angleRad) {
    const vec3 k = vec3(0.57735026919);
    float cosAngle = cos(angleRad);
    return col * cosAngle + cross(k, col) * sin(angleRad) + k * dot(k, col) * (1.0 - cosAngle);
  }
`;

/**
 * Post-processing chromatic edge dispersion + top/bottom darkness vignette.
 */
const ChromaticVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uDispersion: { value: 0.0022 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uDispersion;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      vec2 offset = centered * (uDispersion * (0.45 + r2 * 3.0));

      float r = texture2D(tDiffuse, vUv + offset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - offset).b;
      vec3 col = vec3(r, g, b);

      float vMask = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
      float hMask = smoothstep(1.3, 0.35, length(centered));
      col *= mix(0.62, 1.0, vMask) * mix(0.75, 1.0, hMask);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

/**
 * Three.js WebGL2 "String Theory" Audio Visualizer.
 * Supports both:
 *  - 'moving': blazing 60fps live equalizer ridge at the distant horizon with frozen terrain
 *    slices peeling off and dimming steeply into dark shadowed slate-teal hills
 *  - 'static': stationary eye-level 0:50–1:02 smoky horizon ribbon with broad general-shape
 *    volumetric diagonal god rays scattered through layered atmospheric fog & dark ink tendrils
 * Pure horizontal string contours (zero vertical Y-axis connector lines).
 */
export class ThreeStage {
  constructor(canvas, getGlassHue) {
    this.canvas = canvas;
    this.getGlassHue = getGlassHue;

    this.cameraMode = 'moving'; // 'moving' | 'static'
    this.waveCount = 160;
    this.reactivity = 1.15;
    this.flowSpeed = 1.0;
    this.lightPower = 1.05;
    this.cameraDrift = 1.0;
    this.syncHue = false;

    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };

    // Conveyor, canyon centerline & static/moving blend state
    this.playElapsed = 0;
    this.flySpeed = 0;
    this.smokeMorph = 1.0;
    this.staticMorph = 0.0;
    this.musicGlow = 0.0;
    this.scrollPos = 0;
    this.writtenRow = 0;
    this.staticWriteAccum = 0;
    this.camCorridorX = 0.5;
    this.lookCorridorX = 0.5;
    this.currentCorridorCenter = 0.5;
    this.currentWaveZ = -25.0;
    this.useExperimentalLayout = false;
    this.experimentalConfig = null;
    this._projVec = new THREE.Vector3();
    this._unprojVec = new THREE.Vector3();
    this.rowCorridorX = new Float32Array(HIST_ROWS).fill(0.5);

    this.initRenderer();
    this.initAudioTexture();
    this.initBacklitSky();
    this.initLiveEqualizer();
    this.initFilaments();
    this.initDarkSmoke();
    this.initPostProcessing();
    this.bindEvents();
  }

  /**
   * Initialize WebGLRenderer, scene, and perspective camera.
   */
  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.setClearColor(0x000102, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000102);

    this.camera = new THREE.PerspectiveCamera(45, this.width / this.height, 0.1, 140);
    this.camera.position.set(0, 2.0, 14.5);
    this.camera.lookAt(0, 0.65, -15.0);
  }

  /**
   * Create frozen history DataTexture (128x240 RGBA) plus live 60fps 128x1 RGBA
   * profile texture storing raw elevation (R), crest glow (G), wide-blurred macro
   * silhouette (B) for general-shape volumetric god rays, and warm accent (A).
   */
  initAudioTexture() {
    this.audioBytes = new Uint8Array(SPEC_W * HIST_ROWS * 4);
    this.audioTexture = new THREE.DataTexture(
      this.audioBytes,
      SPEC_W,
      HIST_ROWS,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.audioTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.audioTexture.wrapT = THREE.RepeatWrapping;
    this.audioTexture.magFilter = THREE.LinearFilter;
    this.audioTexture.minFilter = THREE.LinearFilter;

    // Reusable scratch buffers to avoid per-frame allocations
    this.liveElev = new Float32Array(SPEC_W);
    this.liveGlow = new Float32Array(SPEC_W);
    this.liveWarm = new Float32Array(SPEC_W);
    this.canyonMaskBuf = new Float32Array(SPEC_W);
    this.macroTmp = new Float32Array(SPEC_W);
    this.liveMacroElev = new Float32Array(SPEC_W);

    this.liveProfileBytes = new Uint8Array(SPEC_W * 4);
    this.liveProfileTexture = new THREE.DataTexture(
      this.liveProfileBytes,
      SPEC_W,
      1,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    this.liveProfileTexture.wrapS = THREE.ClampToEdgeWrapping;
    this.liveProfileTexture.wrapT = THREE.ClampToEdgeWrapping;
    this.liveProfileTexture.magFilter = THREE.LinearFilter;
    this.liveProfileTexture.minFilter = THREE.LinearFilter;

    // Seed initial history rows with subtle sculpted dark canyon foothills along left/right flanks
    for (let r = 0; r < HIST_ROWS; r++) {
      this.rowCorridorX[r] = 0.5;
      for (let x = 0; x < SPEC_W; x++) {
        const u = x / (SPEC_W - 1);
        const dc = (u - 0.5) / 0.050;
        const canyonMask = 1.0 - 0.90 * Math.exp(-(dc * dc));
        const ridgeWave = Math.pow(0.5 + 0.5 * Math.sin(r * 0.18 + u * 28.0), 1.6);
        const ripple =
          0.06 +
          0.14 * ridgeWave * Math.sin(u * Math.PI) * canyonMask;
        const secondary =
          0.05 * Math.pow(0.5 + 0.5 * Math.cos(r * 0.11 - u * 42.0), 1.8) * canyonMask;
        const val = Math.max(0.012, Math.min(0.28, (ripple * 0.55 + secondary) * (0.28 + 0.72 * canyonMask)));
        const idx = (r * SPEC_W + x) * 4;
        this.audioBytes[idx] = Math.round(val * 255);
        this.audioBytes[idx + 1] = Math.round(val * 145);
        this.audioBytes[idx + 2] = 0;
        this.audioBytes[idx + 3] = 255;
      }
    }
    this.audioTexture.needsUpdate = true;
    this.liveProfileTexture.needsUpdate = true;
  }

  /**
   * Enable or update a custom quadrant layout from Experimental Mode.
   */
  setExperimentalConfig(config, active = true) {
    if (config && Array.isArray(config.quadrants)) {
      this.experimentalConfig = JSON.parse(JSON.stringify(config));
      this.useExperimentalLayout = Boolean(active);
    } else {
      this.useExperimentalLayout = false;
    }
  }

  /**
   * Project normalized horizon coordinate u (0..1) at z = currentWaveZ to viewport pixel X.
   */
  projectHorizonUToScreenX(u) {
    const worldX = (u - 0.5) * WIDTH_SPAN;
    this._projVec.set(worldX, 0, this.currentWaveZ);
    this._projVec.project(this.camera);
    return (this._projVec.x * 0.5 + 0.5) * this.width;
  }

  /**
   * Convert viewport pixel clientX onto normalized horizon coordinate u (0..1) at z = currentWaveZ.
   */
  screenXToHorizonU(clientX) {
    const ndcX = (clientX / Math.max(1, this.width)) * 2 - 1;
    this._unprojVec.set(ndcX, 0, 0.5).unproject(this.camera);
    const dir = this._unprojVec.sub(this.camera.position);
    const denom = Math.abs(dir.z) < 0.0001 ? -0.0001 : dir.z;
    const t = (this.currentWaveZ - this.camera.position.z) / denom;
    const hitX = this.camera.position.x + dir.x * t;
    const u = hitX / WIDTH_SPAN + 0.5;
    return Math.max(0.01, Math.min(0.99, u));
  }

  /**
   * Export current visualizer tuning parameters and active quadrant layout as plain JSON.
   */
  getExportableSettings() {
    return {
      visualizer: {
        cameraMode: this.cameraMode,
        waveCount: this.waveCount,
        reactivity: Number(this.reactivity.toFixed(2)),
        flowSpeed: Number(this.flowSpeed.toFixed(2)),
        lightPower: Number(this.lightPower.toFixed(2)),
        cameraDrift: Number(this.cameraDrift.toFixed(2)),
        syncHue: this.syncHue,
      },
      layout: this.experimentalConfig ? JSON.parse(JSON.stringify(this.experimentalConfig)) : null,
    };
  }

  /**
   * Compute live 60fps equalizer profile (sharp pointed left synth spire, narrow center
   * canyon gap, jagged right beat/percussion oscillations) plus 2-pass wide Gaussian-like
   * macro silhouette blur for smooth general-shape diagonal god rays.
   */
  computeLiveProfile(timeSec, audio, isStaticMode) {
    if (this.useExperimentalLayout && this.experimentalConfig) {
      this.computeExperimentalProfile(timeSec, audio, isStaticMode);
      return;
    }
    const react = this.reactivity;
    const isPlaying = Boolean(audio.isPlaying);

    // Ultra-subtle idle resting line until music begins illuminating the scene
    const idlePulse = isPlaying ? 0 : 0.02 + 0.01 * Math.sin(timeSec * 0.9);
    const idleBeat = isPlaying ? 0 : 0.015 + 0.008 * Math.sin(timeSec * 1.4 + 0.9);

    const sub = isPlaying ? (audio.subKick || 0) * react : idleBeat;
    const lowMid = isPlaying ? (audio.lowMid || 0) * react : idlePulse * 0.65;
    const mid = isPlaying ? (audio.midVocal || 0) * react : idlePulse * 0.85;
    const high = isPlaying ? (audio.highSynth || 0) * react : idlePulse * 1.05;
    const air = isPlaying ? (audio.airSpark || 0) * react : idleBeat * 0.7;
    const kickHit = isPlaying ? (audio.kickHit || 0) * react : idleBeat * 0.55;
    const snareHit = isPlaying ? (audio.snareHit || 0) * react : idleBeat * 0.35;

    const corridorCenter = isStaticMode
      ? 0.5
      : 0.5 + 0.012 * Math.sin(this.scrollPos * 0.042 + timeSec * 0.08);
    this.currentCorridorCenter = corridorCenter;

    const phase = isStaticMode ? timeSec * 0.52 : this.scrollPos * 0.09 + timeSec * 0.38;

    // 3 distinct left-side musical quadrants: inner high peaks, mid vocal contour, outer warm lows
    const q1Center = corridorCenter - 0.092 + (isStaticMode ? 0.008 : 0.015) * Math.sin(phase * 0.88);
    const q1Shoulder = q1Center + 0.017;
    const q2Center = corridorCenter - 0.188 + (isStaticMode ? 0.010 : 0.018) * Math.cos(phase * 0.68 + 1.1);
    const q2SubCenter = q2Center - 0.032;
    const q3Center = corridorCenter - 0.295 + (isStaticMode ? 0.009 : 0.016) * Math.sin(phase * 0.46 + 2.3);
    const farWingLeft = corridorCenter - 0.395;

    const beatCenter = corridorCenter + 0.105 + (isStaticMode ? 0.011 : 0.018) * Math.cos(phase * 0.92);
    const flankOuterRight = corridorCenter + 0.195;
    const farWingRight = corridorCenter + 0.33;

    const spec = audio.spectrum;
    const wave = audio.waveform;

    const sampleBandSpec = (tNorm, minBin, maxBin) => {
      if (!isPlaying || !spec) return 0;
      const clampedT = Math.max(0, Math.min(1, tNorm));
      const idx = Math.min(127, Math.floor(minBin + clampedT * (maxBin - minBin)));
      return (spec[idx] || 0) * react;
    };

    for (let x = 0; x < SPEC_W; x++) {
      const u = x / (SPEC_W - 1);
      const audioIdx = Math.min(127, Math.floor(u * 128));
      const specVal = isPlaying ? (spec ? spec[audioIdx] || 0 : 0) * react : 0;
      const waveVal = isPlaying ? (wave ? wave[audioIdx] || 0 : 0) : Math.sin(u * 46.0 + timeSec * 1.4) * 0.06;

      // Narrow serene central canyon gap (scaled for WIDTH_SPAN = 64)
      const dc = (u - corridorCenter) / 0.050;
      const canyonMask = 1.0 - 0.90 * Math.exp(-(dc * dc));
      this.canyonMaskBuf[x] = canyonMask;

      // 1A. LEFT QUADRANT 1 (Inner): Sharp high-synth / treble peaks
      const dQ1 = Math.abs(u - q1Center) / (0.021 + Math.min(0.009, high * 0.007));
      const q1Shape = Math.exp(-Math.pow(dQ1 + 0.003, 0.90));
      const dQ1Sh = Math.abs(u - q1Shoulder) / 0.012;
      const q1Sh = Math.exp(-Math.pow(dQ1Sh + 0.003, 1.08)) * 0.24;
      const q1Core = Math.min(1, q1Shape + q1Sh);
      const q1Spec = sampleBandSpec((u - (q1Center - 0.04)) / 0.08, 62, 100);
      const q1Drive = high * 1.38 + air * 0.32 + mid * 0.18 + q1Spec * 0.35;
      const q1Harmonic = 0.78 + 0.22 * Math.sin(u * 78.0 + timeSec * 2.1);
      const q1Peak = q1Core * q1Drive * q1Harmonic;

      // 1B. LEFT QUADRANT 2 (Mid): Sculpted double-crested vocal / overall sound contour
      const dQ2a = Math.abs(u - q2Center) / (0.032 + Math.min(0.012, mid * 0.008));
      const q2Primary = Math.exp(-Math.pow(dQ2a + 0.003, 1.08));
      const dQ2b = Math.abs(u - q2SubCenter) / 0.024;
      const q2Secondary = Math.exp(-Math.pow(dQ2b + 0.003, 1.15)) * 0.58;
      const q2Core = Math.min(1, q2Primary + q2Secondary);
      const q2Spec = sampleBandSpec((u - (q2Center - 0.07)) / 0.14, 24, 58);
      const q2Drive = mid * 1.32 + lowMid * 0.28 + high * 0.20 + q2Spec * 0.45;
      const q2Contour = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(u * 52.0 - timeSec * 1.7 + waveVal * 2.4));
      const q2Vocal = q2Core * q2Drive * q2Contour;

      // 1C. LEFT QUADRANT 3 (Outer): Broad warm lows / bass pad swell
      const dQ3 = Math.abs(u - q3Center) / (0.056 + Math.min(0.018, lowMid * 0.014));
      const q3Env = Math.exp(-Math.pow(dQ3 + 0.003, 1.25));
      const q3Spec = sampleBandSpec((u - (q3Center - 0.10)) / 0.20, 2, 22);
      const q3Drive = lowMid * 1.18 + sub * 0.42 + q3Spec * 0.42;
      const q3Swell = 0.58 + 0.42 * (0.5 + 0.5 * Math.sin(u * 30.0 + timeSec * 0.95 + this.scrollPos * 0.05));
      const q3Core = q3Env * q3Swell;
      const q3Lows = q3Core * q3Drive;

      const dFarL = Math.abs(u - farWingLeft) / 0.088;
      const farSynthWing =
        Math.exp(-Math.pow(dFarL + 0.003, 1.35)) *
        (lowMid * 0.26 + sub * 0.18 + q3Spec * 0.12) *
        (0.45 + 0.55 * Math.sin(u * 38.0 + timeSec * 1.1));

      const leftTotal = q1Peak + q2Vocal + q3Lows + farSynthWing;

      // 2. RIGHT SIDE: Crisp jagged electric multi-crest beat/percussion equalizer spikes
      const db = (u - beatCenter) / (0.075 + Math.min(0.024, sub * 0.015));
      const beatEnv = Math.exp(-(db * db));
      const oscA = Math.abs((((u * 53.0 + timeSec * 1.9 + this.scrollPos * 0.11) % 2.0) + 2.0) % 2.0 - 1.0);
      const oscB = 0.5 + 0.5 * Math.sin(u * 145.0 - timeSec * 5.6 - this.scrollPos * 0.32 + waveVal * 3.0);
      const oscC = Math.abs((((u * 96.0 - timeSec * 2.8) % 2.0) + 2.0) % 2.0 - 1.0);
      const jaggedShape = Math.pow(Math.max(0.001, oscA * 0.44 + oscB * 0.34 + oscC * 0.22), 1.45);
      const beatDrive = sub * 0.72 + kickHit * 0.82 + snareHit * 0.62 + air * 0.48 + specVal * 0.2;
      const beatMountain = beatEnv * beatDrive * (0.14 + jaggedShape * 1.26);

      const dfr = Math.abs(u - flankOuterRight) / 0.048;
      const flankBeat =
        Math.exp(-Math.pow(dfr + 0.002, 1.28)) *
        (sub * 0.36 + snareHit * 0.42 + air * 0.38) *
        (0.32 + oscB * 0.78);

      const dFarR = Math.abs(u - farWingRight) / 0.105;
      const farBeatWing =
        Math.exp(-Math.pow(dFarR + 0.002, 1.35)) *
        (sub * 0.22 + air * 0.18 + snareHit * 0.16) *
        (0.40 + 0.60 * oscB);

      const floorRipple = isStaticMode
        ? 0.005
        : 0.012 + 0.005 * Math.sin(u * 26.0 + timeSec * 0.6);

      const edgeTaper = Math.sin(u * Math.PI);
      const rawElev =
        (floorRipple + (leftTotal + beatMountain + flankBeat + farBeatWing) * canyonMask) *
        Math.pow(Math.max(0, edgeTaper), 0.18);
      const elev = Math.tanh(Math.max(0, rawElev) * 0.90);

      const q1Rim = Math.pow(Math.max(0.001, q1Core), 1.4) * Math.min(1, q1Drive * 0.82);
      const q2Rim = Math.pow(Math.max(0.001, q2Core), 1.45) * Math.min(1, q2Drive * 0.78);
      const q3Rim = Math.pow(Math.max(0.001, q3Core), 1.5) * Math.min(1, q3Drive * 0.65);
      const leftRim = Math.min(1, q1Rim + q2Rim * 0.85 + q3Rim * 0.72);
      const beatRim = Math.pow(Math.max(0.001, jaggedShape), 1.75) * beatEnv * Math.min(1, beatDrive * 0.9);
      const rawGlow = Math.min(1, elev * 0.76 + (leftRim * 0.48 + beatRim * 0.48) * canyonMask);

      const warmAccent = Math.max(
        0,
        Math.min(1, canyonMask * (sub + kickHit - 0.32) * 1.1 * beatEnv * jaggedShape)
      );

      this.liveElev[x] = elev;
      this.liveGlow[x] = rawGlow;
      this.liveWarm[x] = warmAccent;
    }

    // 2-pass wide triangular horizontal blur -> smooth general-shape macro silhouette
    const R = MACRO_BLUR_RADIUS;
    for (let x = 0; x < SPEC_W; x++) {
      let sum = 0;
      let wSum = 0;
      for (let k = -R; k <= R; k++) {
        const sx = Math.max(0, Math.min(SPEC_W - 1, x + k));
        const w = R + 1 - Math.abs(k);
        sum += this.liveElev[sx] * w;
        wSum += w;
      }
      this.macroTmp[x] = sum / wSum;
    }
    for (let x = 0; x < SPEC_W; x++) {
      let sum = 0;
      let wSum = 0;
      for (let k = -R; k <= R; k++) {
        const sx = Math.max(0, Math.min(SPEC_W - 1, x + k));
        const w = R + 1 - Math.abs(k);
        sum += this.macroTmp[sx] * w;
        wSum += w;
      }
      // Preserve the center canyon V-shadow gap so diagonal shafts separate cleanly
      this.liveMacroElev[x] = (sum / wSum) * (0.15 + 0.85 * this.canyonMaskBuf[x]);
    }

    for (let x = 0; x < SPEC_W; x++) {
      const idx = x * 4;
      this.liveProfileBytes[idx] = Math.round(this.liveElev[x] * 255);
      this.liveProfileBytes[idx + 1] = Math.round(this.liveGlow[x] * 255);
      this.liveProfileBytes[idx + 2] = Math.round(Math.min(1, this.liveMacroElev[x] * 2.45) * 255);
      this.liveProfileBytes[idx + 3] = Math.round(this.liveWarm[x] * 255);
    }
    this.liveProfileTexture.needsUpdate = true;
  }

  /**
   * Shared 2-pass triangular horizontal blur producing smooth macro silhouette for god rays.
   */
  uploadLiveProfileBuffer() {
    const R = MACRO_BLUR_RADIUS;
    for (let x = 0; x < SPEC_W; x++) {
      let sum = 0;
      let wSum = 0;
      for (let k = -R; k <= R; k++) {
        const sx = Math.max(0, Math.min(SPEC_W - 1, x + k));
        const w = R + 1 - Math.abs(k);
        sum += this.liveElev[sx] * w;
        wSum += w;
      }
      this.macroTmp[x] = sum / wSum;
    }
    for (let x = 0; x < SPEC_W; x++) {
      let sum = 0;
      let wSum = 0;
      for (let k = -R; k <= R; k++) {
        const sx = Math.max(0, Math.min(SPEC_W - 1, x + k));
        const w = R + 1 - Math.abs(k);
        sum += this.macroTmp[sx] * w;
        wSum += w;
      }
      this.liveMacroElev[x] = (sum / wSum) * (0.15 + 0.85 * this.canyonMaskBuf[x]);
    }

    for (let x = 0; x < SPEC_W; x++) {
      const idx = x * 4;
      this.liveProfileBytes[idx] = Math.round(this.liveElev[x] * 255);
      this.liveProfileBytes[idx + 1] = Math.round(this.liveGlow[x] * 255);
      this.liveProfileBytes[idx + 2] = Math.round(Math.min(1, this.liveMacroElev[x] * 2.45) * 255);
      this.liveProfileBytes[idx + 3] = Math.round(this.liveWarm[x] * 255);
    }
    this.liveProfileTexture.needsUpdate = true;
  }

  /**
   * Compute live 60fps profile from customizable Experimental Mode quadrants.
   */
  computeExperimentalProfile(timeSec, audio, isStaticMode) {
    const react = this.reactivity;
    const isPlaying = Boolean(audio.isPlaying);
    const cfg = this.experimentalConfig;
    const canyonCfg = cfg.canyon || { enabled: true, center: 0.5, width: 0.05, depth: 0.9 };

    const idlePulse = isPlaying ? 0 : 0.025 + 0.012 * Math.sin(timeSec * 0.9);
    const idleBeat = isPlaying ? 0 : 0.02 + 0.01 * Math.sin(timeSec * 1.4 + 0.9);

    const sub = isPlaying ? (audio.subKick || 0) * react : idleBeat;
    const lowMid = isPlaying ? (audio.lowMid || 0) * react : idlePulse * 0.7;
    const mid = isPlaying ? (audio.midVocal || 0) * react : idlePulse * 0.85;
    const high = isPlaying ? (audio.highSynth || 0) * react : idlePulse;
    const air = isPlaying ? (audio.airSpark || 0) * react : idleBeat * 0.75;
    const kickHit = isPlaying ? (audio.kickHit || 0) * react : idleBeat * 0.5;
    const snareHit = isPlaying ? (audio.snareHit || 0) * react : idleBeat * 0.35;
    const energy = isPlaying ? (audio.energy || 0) * react : idlePulse * 0.8;

    const canyonBaseCenter = typeof canyonCfg.center === 'number' ? canyonCfg.center : 0.5;
    const corridorCenter = isStaticMode
      ? canyonBaseCenter
      : canyonBaseCenter + 0.012 * Math.sin(this.scrollPos * 0.042 + timeSec * 0.08);
    this.currentCorridorCenter = corridorCenter;

    const spec = audio.spectrum;
    const wave = audio.waveform;
    const quadrants = cfg.quadrants || [];

    const sampleBandSpec = (tNorm, minBin, maxBin) => {
      if (!isPlaying || !spec) return 0;
      const clampedT = Math.max(0, Math.min(1, tNorm));
      const idx = Math.min(127, Math.floor(minBin + clampedT * (maxBin - minBin)));
      return (spec[idx] || 0) * react;
    };

    const getSourceDrive = (sourceId, localSpec, waveAbs) => {
      switch (sourceId) {
        case 'lowMid':
          return lowMid * 1.18 + sub * 0.32 + localSpec * 0.42;
        case 'midVocal':
          return mid * 1.28 + lowMid * 0.25 + high * 0.18 + localSpec * 0.42;
        case 'highSynth':
          return high * 1.38 + air * 0.3 + mid * 0.18 + localSpec * 0.35;
        case 'subKick':
          return sub * 1.25 + kickHit * 0.45 + localSpec * 0.35;
        case 'airSpark':
          return air * 1.32 + high * 0.32 + localSpec * 0.4;
        case 'kickHit':
          return kickHit * 1.18 + sub * 0.45 + localSpec * 0.25;
        case 'snareHit':
          return snareHit * 1.15 + mid * 0.38 + air * 0.22 + localSpec * 0.25;
        case 'beats':
          return sub * 0.72 + kickHit * 0.82 + snareHit * 0.62 + air * 0.48 + localSpec * 0.2;
        case 'waveform':
          return 0.22 + energy * 0.95 + waveAbs * 0.85 * react;
        case 'overall':
        default:
          return energy * 1.25 + localSpec * 0.58;
      }
    };

    const canyonEnabled = canyonCfg.enabled !== false;
    const canyonW = Math.max(0.01, Number(canyonCfg.width ?? 0.05));
    const canyonDepth = Math.max(0, Math.min(1, Number(canyonCfg.depth ?? 0.9)));

    for (let x = 0; x < SPEC_W; x++) {
      const u = x / (SPEC_W - 1);
      const audioIdx = Math.min(127, Math.floor(u * 128));
      const waveVal = isPlaying ? (wave ? wave[audioIdx] || 0 : 0) : Math.sin(u * 46.0 + timeSec * 1.4) * 0.06;
      const waveAbs = Math.abs(waveVal);

      const dc = (u - corridorCenter) / canyonW;
      const canyonMask = canyonEnabled ? 1.0 - canyonDepth * Math.exp(-(dc * dc)) : 1.0;
      this.canyonMaskBuf[x] = canyonMask;

      let elevSum = 0;
      let rimSum = 0;
      let warmSum = 0;

      for (let i = 0; i < quadrants.length; i++) {
        const q = quadrants[i];
        if (!q || q.enabled === false) continue;

        const startU = Math.min(q.startU, q.endU - 0.02);
        const endU = Math.max(q.endU, startU + 0.02);
        const center = (startU + endU) * 0.5;
        const hw = (endU - startU) * 0.5;
        const d = (u - center) / hw;
        const absD = Math.abs(d);
        if (absD > 1.38) continue;

        // Smooth window keeps each quadrant's wave clearly bounded inside its 2 vertical lines
        const win =
          absD >= 1.35
            ? 0
            : absD <= 0.78
              ? 1
              : 0.5 + 0.5 * Math.cos(((absD - 0.78) / 0.57) * Math.PI);

        const tNorm = (u - startU) / (2 * hw);
        const localSpec = sampleBandSpec(tNorm, q.fftMin ?? 0, q.fftMax ?? 127);
        const drive = getSourceDrive(q.source, localSpec, waveAbs);
        const sharp = Math.max(0.5, Number(q.sharpness ?? 1.15));
        const ripple = Math.max(0, Number(q.ripple ?? 0.5));
        const gain = Math.max(0.1, Number(q.gain ?? 1.15));
        const glowAmt = Math.max(0, Number(q.glow ?? 0.9));

        let shapeVal = 0;
        switch (q.shape) {
          case 'spire': {
            const core = Math.exp(-Math.pow(absD * 1.65 + 0.004, sharp));
            const sh = Math.exp(-Math.pow(Math.abs(d - 0.36) * 2.5 + 0.004, 1.15)) * 0.28;
            const mod = 1.0 - ripple * 0.22 + ripple * 0.22 * (0.5 + 0.5 * Math.sin(u * 82.0 + timeSec * 2.1));
            shapeVal = Math.min(1.15, (core + sh) * mod);
            break;
          }
          case 'double': {
            const pA = Math.exp(-Math.pow(Math.abs(d - 0.26) * 2.15 + 0.004, sharp));
            const pB = Math.exp(-Math.pow(Math.abs(d + 0.30) * 2.4 + 0.004, sharp * 1.05)) * 0.72;
            const mod =
              1.0 -
              ripple * 0.28 +
              ripple * 0.28 * (0.5 + 0.5 * Math.sin(u * 56.0 - timeSec * 1.8 + waveVal * 2.4));
            shapeVal = Math.min(1.15, (pA + pB) * mod);
            break;
          }
          case 'swell': {
            const env = Math.exp(-Math.pow(absD * 1.18 + 0.004, Math.max(0.75, sharp)));
            const mod =
              1.0 -
              ripple * 0.42 +
              ripple * 0.42 * (0.5 + 0.5 * Math.sin(u * 32.0 + timeSec * 0.95 + this.scrollPos * 0.05));
            shapeVal = env * mod;
            break;
          }
          case 'jagged': {
            const env = Math.exp(-(absD * absD * 1.25));
            const oscA = Math.abs((((u * 53.0 + timeSec * 1.9 + this.scrollPos * 0.11) % 2.0) + 2.0) % 2.0 - 1.0);
            const oscB = 0.5 + 0.5 * Math.sin(u * 145.0 - timeSec * 5.6 - this.scrollPos * 0.32 + waveVal * 3.0);
            const oscC = Math.abs((((u * 96.0 - timeSec * 2.8) % 2.0) + 2.0) % 2.0 - 1.0);
            const spike = Math.pow(Math.max(0.001, oscA * 0.44 + oscB * 0.34 + oscC * 0.22), Math.max(0.8, sharp));
            shapeVal = env * (0.14 + (0.4 + ripple * 0.9) * spike);
            break;
          }
          case 'spectrum': {
            const smoothBar = localSpec * (0.65 + 0.35 * Math.pow(Math.max(0.001, 1 - absD * 0.45), sharp * 0.5));
            const shimmer = 1.0 - ripple * 0.22 + ripple * 0.22 * (0.5 + 0.5 * Math.sin(u * 68.0 - timeSec * 2.6));
            shapeVal = Math.max(0.04, smoothBar * 1.15 * shimmer);
            break;
          }
          case 'waveform': {
            const waveEnv = Math.max(0.06, 0.22 + waveAbs * (0.75 + ripple * 0.95));
            const waveRipple = 0.5 + 0.5 * Math.sin(tNorm * Math.PI * (4 + Math.round(ripple * 10)) - timeSec * 4.5 + waveVal * 4.0);
            shapeVal = Math.pow(Math.max(0.001, waveEnv * (0.55 + 0.45 * waveRipple)), sharp * 0.72);
            break;
          }
          default:
            shapeVal = Math.exp(-Math.pow(absD * 1.4, sharp));
        }

        const contrib = shapeVal * win * drive * gain;
        elevSum += contrib;
        rimSum += Math.pow(Math.max(0.001, shapeVal * win), 1.4) * Math.min(1, drive * 0.8) * glowAmt;

        if (q.source === 'beats' || q.source === 'kickHit' || q.source === 'subKick') {
          warmSum += Math.max(0, Math.min(1, (sub + kickHit - 0.32) * 1.05 * shapeVal * win));
        }
      }

      const floorRipple = isStaticMode ? 0.005 : 0.012 + 0.005 * Math.sin(u * 26.0 + timeSec * 0.6);
      const edgeTaper = Math.sin(u * Math.PI);
      const rawElev = (floorRipple + elevSum * canyonMask) * Math.pow(Math.max(0, edgeTaper), 0.18);
      const elev = Math.tanh(Math.max(0, rawElev) * 0.90);

      this.liveElev[x] = elev;
      this.liveGlow[x] = Math.min(1, elev * 0.76 + Math.min(1, rimSum * 0.52) * canyonMask);
      this.liveWarm[x] = Math.min(1, warmSum * canyonMask);
    }

    this.uploadLiveProfileBuffer();
  }

  /**
   * Freeze the current live equalizer profile into one history terrain slice row.
   */
  snapshotLiveToHistoryRow(rowIdx) {
    const rMod = ((rowIdx % HIST_ROWS) + HIST_ROWS) % HIST_ROWS;
    const rowOffset = rMod * SPEC_W * 4;
    this.rowCorridorX[rMod] = this.currentCorridorCenter;

    for (let x = 0; x < SPEC_W; x++) {
      const idx = rowOffset + x * 4;
      this.audioBytes[idx] = Math.round(this.liveElev[x] * 255);
      this.audioBytes[idx + 1] = Math.round(this.liveGlow[x] * 255);
      this.audioBytes[idx + 2] = Math.round(this.liveWarm[x] * 255);
      this.audioBytes[idx + 3] = 255;
    }
    this.audioTexture.needsUpdate = true;
  }

  /**
   * Layer A: Volumetric Atmospheric Fog & Pixel-Aligned General-Shape Diagonal God Rays.
   * Samples the wide-blurred macro silhouette (uLiveProfileTex.b) so shafts reflect ONLY
   * the broad shape of the left spire and right wave mound — zero per-wireframe streaks.
   */
  initBacklitSky() {
    const geo = new THREE.PlaneGeometry(160, 72, 1, 1);
    this.skyUniforms = {
      uTime: { value: 0 },
      uLiveProfileTex: { value: this.liveProfileTexture },
      uCamPos: { value: new THREE.Vector3(0, 2.0, 14.5) },
      uWaveZ: { value: -25.0 },
      uWaveAmp: { value: 5.2 },
      uStaticMorph: { value: 0.0 },
      uSmokeMorph: { value: 1.0 },
      uMusicGlow: { value: 0.0 },
      uLightPower: { value: this.lightPower },
      uEnergy: { value: 0.0 },
      uHueShift: { value: 0 },
      uSyncHue: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      transparent: false,
      depthWrite: false,
      depthTest: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPos.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform sampler2D uLiveProfileTex;
        uniform vec3 uCamPos;
        uniform float uWaveZ;
        uniform float uWaveAmp;
        uniform float uStaticMorph;
        uniform float uSmokeMorph;
        uniform float uMusicGlow;
        uniform float uLightPower;
        uniform float uEnergy;
        uniform float uHueShift;
        uniform float uSyncHue;
        varying vec3 vWorldPos;

        ${GLSL_COMMON}

        void main() {
          // Exact ray-plane projection onto the live wave plane z = uWaveZ
          vec3 ray = vWorldPos - uCamPos;
          float denom = ray.z + (abs(ray.z) < 0.0001 ? -0.0001 : 0.0);
          float tPlane = (uWaveZ - uCamPos.z) / denom;
          vec3 hit = uCamPos + ray * tPlane;
          float uWave = hit.x / 64.0 + 0.5;
          float hWave = hit.y / max(0.5, uWaveAmp);

          // Multi-octave domain-warped animated volumetric fog
          vec2 fogUv = vec2(uWave * 5.2, hWave * 1.65);
          vec2 curl = vec2(
            fbm4(fogUv * 1.15 + vec2(uTime * 0.032, 2.3)),
            fbm4(fogUv * 1.15 + vec2(5.7, -uTime * 0.025))
          );
          float fogTex = fbm4(fogUv * 1.45 + curl * 0.9 - vec2(uTime * 0.03, 0.0));

          float dStatic = (hWave - 0.18) * 0.62;
          float fogBandStatic = exp(-(dStatic * dStatic));
          float dMoving = (hWave - 0.04) * 1.85;
          float fogBandMoving = exp(-(dMoving * dMoving));
          float fogBand = mix(fogBandMoving, fogBandStatic, max(uStaticMorph, uSmokeMorph * 0.72));

          // 16-tap world-space ~33-50 deg diagonal general-shape god-ray fan from macro silhouette
          float aspectScale = max(0.5, uWaveAmp) / 64.0;
          float hAbove = max(0.0, hWave + 0.05);
          float leftRay = 0.0;
          float rightRay = 0.0;
          for (int i = 0; i < 16; i++) {
            float frac = (float(i) + 0.5) / 16.0;
            float slope = mix(0.85, 1.55, frac) * aspectScale;
            float weight = exp(-hAbove * (0.34 + frac * 0.22)) / 16.0;

            float uL = uWave + hAbove * slope;
            float inL = smoothstep(0.02, 0.07, uL) * smoothstep(0.495, 0.46, uL);
            float macroL = texture2D(uLiveProfileTex, vec2(clamp(uL, 0.0, 1.0), 0.5)).b;
            leftRay += smoothstep(0.04, 0.55, macroL) * inL * weight;

            float uR = uWave - hAbove * slope;
            float inR = smoothstep(0.505, 0.54, uR) * smoothstep(0.98, 0.93, uR);
            float macroR = texture2D(uLiveProfileTex, vec2(clamp(uR, 0.0, 1.0), 0.5)).b;
            rightRay += smoothstep(0.04, 0.55, macroR) * inR * weight;
          }
          float aboveMask = smoothstep(-0.22, 0.16, hWave) * smoothstep(3.1, 1.05, hWave);
          float godRays = (leftRay + rightRay) * aboveMask;

          // Immediate soft backlit crest halo + downward scattered fog glow (safe d*d, zero NaN)
          float uClamp = clamp(uWave, 0.0, 1.0);
          float localMacro = texture2D(uLiveProfileTex, vec2(uClamp, 0.5)).b *
            smoothstep(0.0, 0.03, uWave) * smoothstep(1.0, 0.97, uWave);
          float dCrest = (hWave - localMacro * 0.28) * 2.2;
          float crestHalo = localMacro * exp(-(dCrest * dCrest));
          float underFogGlow = localMacro * smoothstep(0.10, -0.05, hWave) * exp(-max(0.0, -hWave) * 1.45) * 0.52;

          // Almost pitch black when idle; subtle deep atmospheric mist ONLY once music illuminates the scene
          float staticPresence = max(uStaticMorph, uSmokeMorph * 0.65);
          float ambientMist = fogBand * (0.09 + 0.20 * fogTex) * mix(0.16, 0.58, staticPresence) * uMusicGlow;
          float energyLift = 0.68 + uEnergy * 0.55;
          float litShafts =
            (godRays * mix(0.68, 1.32, uStaticMorph) +
             crestHalo * mix(0.42, 0.58, uStaticMorph) +
             underFogGlow * mix(0.18, 0.44, uStaticMorph)) *
            (0.58 + 0.58 * fogTex) * uLightPower * energyLift * uMusicGlow;

          vec3 bgVoid = vec3(0.001, 0.0025, 0.004);
          vec3 fogSlate = vec3(0.08, 0.22, 0.31);
          vec3 shaftIce = vec3(0.42, 0.68, 0.82);
          vec3 shaftColor = mix(fogSlate, shaftIce, clamp(litShafts * 0.72, 0.0, 1.0));

          if (uSyncHue > 0.5) {
            fogSlate = rotateHue(fogSlate, uHueShift);
            shaftColor = rotateHue(shaftColor, uHueShift);
          }

          vec3 col = bgVoid + fogSlate * ambientMist + shaftColor * litShafts * mix(0.46, 0.66, staticPresence);

          float vertVig = smoothstep(3.0, 1.25, abs(hWave));
          col = mix(bgVoid, col, 0.12 + 0.88 * vertVig);

          // Hue-preserving soft-knee shoulder below bloom threshold (0.78)
          float maxC = max(col.r, max(col.g, col.b));
          float targetMax = 0.62 * (maxC / (maxC + 0.42));
          col *= (maxC > 0.0001) ? (targetMax / maxC) : 1.0;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.skyMesh = new THREE.Mesh(geo, mat);
    this.skyMesh.position.set(0, 0, -26.5);
    this.skyMesh.renderOrder = 0;
    this.scene.add(this.skyMesh);
  }

  /**
   * Layer B: Dedicated blazing 60fps live equalizer crest at the horizon / front.
   * Pure horizontal lines (core + ultra-tight ±0.022 companion glow lines, ZERO vertical lines).
   */
  initLiveEqualizer() {
    const cols = FILAMENT_COLS;
    const passes = [0.0, 1.0, -1.0, 2.2, -2.2];
    const vertCount = passes.length * cols;

    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const passAttrs = new Float32Array(vertCount);
    const indices = [];

    for (let p = 0; p < passes.length; p++) {
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        const idx = p * cols + c;

        positions[idx * 3] = (u - 0.5) * WIDTH_SPAN;
        positions[idx * 3 + 1] = 0;
        positions[idx * 3 + 2] = 0;

        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = 0.5;
        passAttrs[idx] = passes[p];
      }
      for (let c = 0; c < cols - 1; c++) {
        const idx = p * cols + c;
        indices.push(idx, idx + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aUv', new THREE.BufferAttribute(uvs, 2));
    geo.setAttribute('aPass', new THREE.BufferAttribute(passAttrs, 1));
    geo.setIndex(indices);

    this.liveEqualizerUniforms = {
      uLiveProfileTex: { value: this.liveProfileTexture },
      uStaticMorph: { value: 0.0 },
      uMusicGlow: { value: 0.0 },
      uWaveZ: { value: -25.0 },
      uWaveAmp: { value: 5.2 },
      uHueShift: { value: 0 },
      uSyncHue: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.liveEqualizerUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec2 aUv;
        attribute float aPass;

        uniform sampler2D uLiveProfileTex;
        uniform float uWaveZ;
        uniform float uWaveAmp;

        varying float vElev;
        varying float vGlow;
        varying float vWarm;
        varying float vPass;
        varying float vEdge;

        void main() {
          float u = aUv.x;
          vec4 sampleData = texture2D(uLiveProfileTex, vec2(u, 0.5));
          float elev = sampleData.r;
          float glow = sampleData.g;
          float warm = sampleData.a;

          float edgeFade = smoothstep(0.0, 0.015, u) * smoothstep(1.0, 0.985, u);
          vec3 pos = position;
          pos.y = elev * uWaveAmp * edgeFade + aPass * 0.026;
          pos.z = uWaveZ;

          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);

          vElev = elev;
          vGlow = glow;
          vWarm = warm;
          vPass = aPass;
          vEdge = edgeFade;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uMusicGlow;
        uniform float uHueShift;
        uniform float uSyncHue;

        varying float vElev;
        varying float vGlow;
        varying float vWarm;
        varying float vPass;
        varying float vEdge;

        ${GLSL_COMMON}

        void main() {
          float crestMix = clamp(vElev * 1.15 + vGlow * 0.55, 0.0, 1.0);
          vec3 col;
          float alpha;

          if (abs(vPass) < 0.5) {
            // Blazing razor-crisp core equalizer line triggering silky bloom aura
            vec3 baseLine = vec3(0.78, 1.12, 1.28);
            vec3 hotWhite = vec3(1.65, 1.92, 2.20);
            col = mix(baseLine, hotWhite, smoothstep(0.05, 0.65, crestMix));
            col = mix(col, vec3(1.75, 1.48, 1.12), vWarm * 0.08);
            alpha = mix(0.92, 1.0, smoothstep(0.04, 0.4, crestMix)) * vEdge;
          } else if (abs(vPass) < 1.5) {
            // Tight luminous inner ice-cyan halo
            col = vec3(0.65, 1.05, 1.25);
            alpha = (0.28 + 0.42 * vElev) * vEdge;
          } else {
            // Soft outer cyan halo
            col = vec3(0.32, 0.72, 0.90);
            alpha = (0.12 + 0.24 * vElev) * vEdge;
          }

          if (uSyncHue > 0.5) {
            col = rotateHue(col, uHueShift);
          }

          col *= mix(0.45, 1.0, uMusicGlow);
          alpha *= mix(0.28, 1.0, uMusicGlow);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.liveEqualizerMesh = new THREE.LineSegments(geo, mat);
    this.liveEqualizerMesh.renderOrder = 2;
    this.scene.add(this.liveEqualizerMesh);
  }

  /**
   * Layer C: Pure Horizontal Frozen String Theory Contours (NO vertical Y-axis lines).
   * In Moving mode: dims steeply away from the blazing horizon into dark shadowed slate-teal hills.
   * In Static mode: limits visibility to ~10-14 crisp nested echo strands behind the live equalizer.
   */
  initFilaments() {
    const rows = MAX_ROWS;
    const cols = FILAMENT_COLS;

    const vertCount = rows * cols;
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const rowAttrs = new Float32Array(vertCount);
    const indices = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const u = c / (cols - 1);
        const idx = r * cols + c;

        positions[idx * 3] = (u - 0.5) * WIDTH_SPAN;
        positions[idx * 3 + 1] = 0;
        positions[idx * 3 + 2] = 0;

        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = r / (rows - 1);
        rowAttrs[idx] = r;
      }
    }

    // Horizontal contour segments ONLY (r = 0 far horizon -> r = rows-1 near camera)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const idx = r * cols + c;
        indices.push(idx, idx + 1);
      }
    }

    const baseGeo = new THREE.BufferGeometry();
    baseGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    baseGeo.setAttribute('aUv', new THREE.BufferAttribute(uvs, 2));
    baseGeo.setAttribute('aRow', new THREE.BufferAttribute(rowAttrs, 1));
    baseGeo.setIndex(indices);

    this.filamentUniforms = {
      uAudioTex: { value: this.audioTexture },
      uHeadRow: { value: 0 },
      uSubRow: { value: 0 },
      uRows: { value: this.waveCount },
      uHistRows: { value: HIST_ROWS },
      uTime: { value: 0 },
      uSmokeMorph: { value: 1.0 },
      uStaticMorph: { value: 0.0 },
      uMusicGlow: { value: 0.0 },
      uWaveAmp: { value: 5.2 },
      uHueShift: { value: 0 },
      uSyncHue: { value: 0 },
    };

    const vertexShader = /* glsl */ `
      attribute vec2 aUv;
      attribute float aRow;

      uniform sampler2D uAudioTex;
      uniform float uHeadRow;
      uniform float uSubRow;
      uniform float uRows;
      uniform float uHistRows;
      uniform float uTime;
      uniform float uSmokeMorph;
      uniform float uStaticMorph;
      uniform float uWaveAmp;

      varying float vElev;
      varying float vGlow;
      varying float vWarm;
      varying float vCont;
      varying float vRow;
      varying float vDist;
      varying float vEdge;

      ${GLSL_COMMON}

      void main() {
        vec3 pos = position;
        float u = aUv.x;

        float rowCont = (aRow + uSubRow) / max(1.0, uRows - 1.0);
        // Moving sweeps from horizon z=-25 toward camera z=+13.5; Static stacks delicate echoes behind z=-12.7
        float movingZ = -25.0 + rowCont * 38.5;
        float staticZ = -12.7 - aRow * 0.28;
        pos.z = mix(movingZ, staticZ, uStaticMorph);

        float histStep = mix(aRow, aRow * 0.72, uStaticMorph);
        float histV = fract((uHeadRow - histStep + 0.5) / uHistRows);
        vec3 baked = texture2D(uAudioTex, vec2(u, histV)).rgb;
        float elev = baked.r;
        float glow = baked.g;
        float warm = baked.b;

        float wispMotion =
          (fbm4(vec2(u * 5.0 + uTime * 0.16, rowCont * 4.0 - uTime * 0.12)) - 0.5) *
          uSmokeMorph * (1.0 - smoothstep(0.18, 0.72, glow));
        pos.y += wispMotion * 0.35;
        pos.x += wispMotion * 0.55;

        float edgeFade = smoothstep(0.0, 0.015, u) * smoothstep(1.0, 0.985, u);
        pos.y += elev * uWaveAmp * edgeFade;

        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPos;

        vElev = elev;
        vGlow = glow;
        vWarm = warm;
        vCont = rowCont;
        vRow = aRow;
        vDist = -mvPos.z;
        vEdge = edgeFade;
      }
    `;

    const fragmentShader = /* glsl */ `
      uniform float uStaticMorph;
      uniform float uMusicGlow;
      uniform float uHueShift;
      uniform float uSyncHue;

      varying float vElev;
      varying float vGlow;
      varying float vWarm;
      varying float vCont;
      varying float vRow;
      varying float vDist;
      varying float vEdge;

      ${GLSL_COMMON}

      void main() {
        // Moving mode: bright only at the horizon, clearly readable shadowed slate-teal hills to bottom edge
        float horizDecay = exp(-vCont * 6.5);
        float hillDecay = exp(-vCont * 0.72);
        float ridgeMask = smoothstep(0.05, 0.70, vElev);

        vec3 deepTrough = vec3(0.035, 0.095, 0.13);
        vec3 dimSlate = vec3(0.22, 0.44, 0.54);
        vec3 nearMuted = vec3(0.19, 0.29, 0.30);
        vec3 horizonIce = vec3(0.76, 1.02, 1.18);

        vec3 frozenCol = mix(deepTrough, dimSlate, ridgeMask * (0.45 + 0.55 * hillDecay));
        frozenCol = mix(frozenCol, nearMuted, smoothstep(0.60, 0.96, vCont) * ridgeMask * 0.42);
        frozenCol = mix(
          frozenCol,
          horizonIce,
          horizDecay * (0.30 + 0.70 * clamp(vElev * 1.15 + vGlow * 0.45, 0.0, 1.0))
        );
        // Keep non-horizon rows safely below bloom threshold (0.78)
        float nonHorizonCap = mix(0.72, 1.35, horizDecay);
        frozenCol = min(frozenCol, vec3(nonHorizonCap));

        float nearFade = smoothstep(1.0, 0.93, vCont);
        float distFade = smoothstep(0.6, 2.4, vDist);
        float movingAlpha =
          ((0.18 + 0.50 * ridgeMask) * (0.55 + 0.45 * hillDecay) + horizDecay * (0.28 + 0.44 * ridgeMask)) *
          nearFade * distFade;

        // Static mode: crisp nested echo strands below bloom threshold
        float staticRowMask = exp(-vRow * 0.19) * (1.0 - smoothstep(14.0, 22.0, vRow));
        vec3 staticCol = mix(
          vec3(0.12, 0.30, 0.40),
          vec3(0.50, 0.78, 0.92),
          smoothstep(0.04, 0.65, vElev + vGlow * 0.35)
        );
        float staticAlpha = (0.24 + 0.70 * smoothstep(0.03, 0.62, vElev)) * staticRowMask;

        vec3 col = mix(frozenCol, staticCol, uStaticMorph);
        float alpha = mix(movingAlpha, staticAlpha, uStaticMorph) * vEdge;

        if (uSyncHue > 0.5) {
          col = rotateHue(col, uHueShift);
        }

        alpha *= mix(0.18, 1.0, uMusicGlow);
        gl_FragColor = vec4(col, alpha);
      }
    `;

    const mat = new THREE.ShaderMaterial({
      uniforms: this.filamentUniforms,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.NormalBlending,
      vertexShader,
      fragmentShader,
    });

    this.filamentMesh = new THREE.LineSegments(baseGeo, mat);
    this.filamentMesh.renderOrder = 3;
    this.scene.add(this.filamentMesh);

    this.setWaveCount(this.waveCount);
  }

  /**
   * Adjust active visible horizontal wave strings (24..220).
   */
  setWaveCount(count) {
    const clamped = Math.max(24, Math.min(MAX_ROWS, Math.round(count)));
    this.waveCount = clamped;
    if (this.filamentUniforms) {
      this.filamentUniforms.uRows.value = clamped;
    }
    if (this.filamentMesh) {
      this.filamentMesh.geometry.setDrawRange(0, clamped * (FILAMENT_COLS - 1) * 2);
    }
  }

  /**
   * Layer D: 14 Delicate Swirling Dark Ink Smoke Ribbons confined to the horizon & lower flanks
   * so they carve dramatic ink wisps without blocking the upper diagonal god rays.
   */
  initDarkSmoke() {
    this.smokeGroup = new THREE.Group();
    const count = 14;
    const planeGeo = new THREE.PlaneGeometry(24, 9.2);

    this.darkSmokeSprites = [];
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const uniforms = {
        uTime: { value: 0 },
        uSeed: { value: i * 2.13 },
        uOpacity: { value: 0.46 },
      };

      const mat = new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.NormalBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uSeed;
          uniform float uOpacity;
          varying vec2 vUv;

          ${GLSL_COMMON}

          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float radial = smoothstep(0.96, 0.2, length(p));
            float boxFade =
              smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x) *
              smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
            // Clear upper sky so dark ink wisps never occlude the diagonal god rays
            float topClear = smoothstep(0.96, 0.52, vUv.y);
            vec2 curlShift = vec2(
              fbm4(vUv * 2.6 + vec2(uTime * 0.048, uSeed)),
              fbm4(vUv * 2.6 + vec2(uSeed + 4.1, -uTime * 0.036))
            );
            float n = fbm4(vUv * 3.8 + curlShift * 1.6 - vec2(uTime * 0.045, 0.0));
            float vein = 1.0 - smoothstep(0.02, 0.14, abs(n - 0.48));
            float cloud = smoothstep(0.36, 0.78, n) * 0.72;
            float wisp = clamp(vein * 0.52 + cloud * 0.42, 0.0, 1.0) * radial * boxFade * topClear;
            vec3 inkDark = vec3(0.001, 0.003, 0.005);
            gl_FragColor = vec4(inkDark, wisp * uOpacity);
          }
        `,
      });

      const mesh = new THREE.Mesh(planeGeo, mat);
      const baseX = (u - 0.5) * 58;
      const isForegroundSkirt = i % 3 === 0;
      const baseY = isForegroundSkirt ? -1.75 + (i % 3) * 0.35 : -0.35 + ((i % 2) - 0.5) * 0.9;
      const baseZ = isForegroundSkirt ? -11.5 + (i % 4) * 1.2 : -18.5 + (i % 5) * 1.1;
      mesh.position.set(baseX, baseY, baseZ);
      mesh.renderOrder = isForegroundSkirt ? 4 : 1;
      this.smokeGroup.add(mesh);
      this.darkSmokeSprites.push({
        mesh,
        uniforms,
        baseX,
        baseY,
        baseZ,
        phase: i * 0.85,
        isForegroundSkirt,
      });
    }

    this.scene.add(this.smokeGroup);
  }

  /**
   * Setup EffectComposer: RenderPass -> UnrealBloomPass -> ChromaticVignettePass.
   * Bloom threshold 0.78 isolates glow strictly to the blazing live equalizer crest.
   */
  initPostProcessing() {
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      this.lightPower * 0.42,
      0.62,
      0.78
    );
    this.chromaticPass = new ShaderPass(ChromaticVignetteShader);

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.chromaticPass);
  }

  /**
   * Bind resize and pointer parallax listeners.
   */
  bindEvents() {
    window.addEventListener('resize', () => this.resize());
    window.addEventListener(
      'pointermove',
      (e) => {
        if (!this.width || !this.height) return;
        this.pointer.tx = (e.clientX / this.width - 0.5) * 2;
        this.pointer.ty = (e.clientY / this.height - 0.5) * 2;
      },
      { passive: true }
    );
  }

  /**
   * Resize WebGL renderer and EffectComposer cleanly.
   */
  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(this.width, this.height);
    this.bloomPass.setSize(this.width, this.height);
  }

  /**
   * Switch between 'moving' (fly-over) and 'static' (0:50–1:02 fixed horizon).
   */
  setCameraMode(mode) {
    const nextMode = mode === 'static' ? 'static' : 'moving';
    if (nextMode !== this.cameraMode) {
      this.cameraMode = nextMode;
      this.scrollPos = this.writtenRow;
      this.staticWriteAccum = 0;
    }
  }

  /**
   * Update visual tuning parameters from the UI controls.
   */
  setParams({ reactivity, flowSpeed, bloom, cameraDrift, waveCount, syncHue }) {
    if (typeof reactivity === 'number') this.reactivity = reactivity;
    if (typeof flowSpeed === 'number') this.flowSpeed = flowSpeed;
    if (typeof bloom === 'number') {
      this.lightPower = bloom;
      this.bloomPass.strength = bloom * 0.42;
    }
    if (typeof cameraDrift === 'number') this.cameraDrift = cameraDrift;
    if (typeof waveCount === 'number') this.setWaveCount(waveCount);
    if (typeof syncHue === 'boolean') this.syncHue = syncHue;
  }

  /**
   * Render one frame for either 'moving' (progressive fly-over) or 'static' (0:50–1:02).
   */
  render(timeSec, dtSec, audio) {
    const dt = Math.min(dtSec, 0.05);
    const isStatic = this.cameraMode === 'static';

    // Smoothly blend geometry & atmospheric fog between Moving and Static modes
    this.staticMorph += ((isStatic ? 1.0 : 0.0) - this.staticMorph) * Math.min(1, dt * 3.2);

    // Always compute the live 60fps equalizer profile and wide-blurred macro silhouette
    this.computeLiveProfile(timeSec, audio, isStatic);

    let targetSpeed = 0;
    let targetSmoke = 0.95;

    if (isStatic) {
      targetSpeed = 0;
      targetSmoke = 0.92;
      this.staticWriteAccum += dt * 12.0 * this.flowSpeed;
      while (this.staticWriteAccum >= 1.0) {
        this.staticWriteAccum -= 1.0;
        this.writtenRow += 1;
        this.snapshotLiveToHistoryRow(this.writtenRow);
      }
      this.scrollPos = this.writtenRow;
    } else if (audio.isPlaying) {
      this.playElapsed += dt;
      // 0.0s–1.2s brief smoky horizon intro; 1.2s–6.5s smooth flight acceleration
      const rampT = Math.max(0, Math.min(1, (this.playElapsed - 1.2) / 5.3));
      const easedRamp = rampT * rampT * (3 - 2 * rampT);
      targetSpeed = easedRamp * 1.65;
      targetSmoke = 0.92 - 0.76 * easedRamp;
    } else {
      this.playElapsed = Math.max(0, this.playElapsed - dt * 2.5);
    }

    this.flySpeed += (targetSpeed - this.flySpeed) * Math.min(1, dt * 2.0);
    this.smokeMorph += (targetSmoke - this.smokeMorph) * Math.min(1, dt * 1.8);

    if (!isStatic) {
      if (this.scrollPos < this.writtenRow) {
        this.scrollPos = this.writtenRow;
      }
      this.scrollPos += dt * (this.waveCount * 0.165) * this.flowSpeed * this.flySpeed;
      while (Math.floor(this.scrollPos) > this.writtenRow) {
        this.writtenRow += 1;
        this.snapshotLiveToHistoryRow(this.writtenRow);
      }
      // During the initial stationary intro before slices peel off, keep only the single head row synced
      if (this.flySpeed < 0.06) {
        this.snapshotLiveToHistoryRow(this.writtenRow);
      }
    }

    const headMod = ((this.writtenRow % HIST_ROWS) + HIST_ROWS) % HIST_ROWS;
    const subRow = isStatic ? 0 : this.scrollPos - Math.floor(this.scrollPos);

    // Smoothly transition sky god rays & scene luminance on when music starts
    const targetMusicGlow = audio.isPlaying ? 1.0 : 0.0;
    const glowRate = audio.isPlaying ? 1.6 : 1.1;
    this.musicGlow += (targetMusicGlow - this.musicGlow) * Math.min(1, dt * glowRate);

    // Camera framing: locked eye-level in Static mode; rock-steady straight-ahead fly-over in Moving mode
    if (isStatic) {
      this.camCorridorX += (0.5 - this.camCorridorX) * Math.min(1, dt * 4.0);
      this.lookCorridorX += (0.5 - this.lookCorridorX) * Math.min(1, dt * 4.0);
      this.camera.position.set(0, 0.35, 14.2);
      this.camera.lookAt(0, 0.35, -12.5);
    } else {
      const fgRowOffset = Math.round(this.waveCount * 0.72);
      const fgRow = (((this.writtenRow - fgRowOffset) % HIST_ROWS) + HIST_ROWS) % HIST_ROWS;
      this.camCorridorX += (this.rowCorridorX[fgRow] - this.camCorridorX) * Math.min(1, dt * 2.0);

      const pitchMix = Math.min(1, this.flySpeed / 0.85);
      const drift = this.cameraDrift;
      const baseY = 2.0 + pitchMix * 2.15;
      const baseZ = 14.5 - pitchMix * 1.5;
      const lookY = 0.65 + pitchMix * 0.25;
      const camX = (this.camCorridorX - 0.5) * WIDTH_SPAN * 0.42 * drift;

      // Parallel straight-ahead gaze: zero roll, zero vertical bob, zero mouse-induced wobble on horizon
      this.camera.position.set(camX, baseY, baseZ);
      this.camera.lookAt(camX, lookY, -25.0);
    }

    // Shared wave plane & amplitude values
    const t = timeSec * this.flowSpeed;
    const glassHue = this.getGlassHue ? this.getGlassHue() : 192;
    const hueRad = ((glassHue - 192) * Math.PI) / 180;
    const syncFlag = this.syncHue ? 1.0 : 0.0;
    const waveZ = -25.0 + (-12.5 - -25.0) * this.staticMorph;
    const waveAmp = 5.2 + (4.4 - 5.2) * this.staticMorph;
    this.currentWaveZ = waveZ;

    // Update fixed sky fog & general-shape god-ray plane
    this.skyUniforms.uTime.value = t;
    this.skyUniforms.uCamPos.value.copy(this.camera.position);
    this.skyUniforms.uWaveZ.value = waveZ;
    this.skyUniforms.uWaveAmp.value = waveAmp;
    this.skyUniforms.uStaticMorph.value = this.staticMorph;
    this.skyUniforms.uSmokeMorph.value = this.smokeMorph;
    this.skyUniforms.uMusicGlow.value = this.musicGlow;
    this.skyUniforms.uLightPower.value = this.lightPower;
    this.skyUniforms.uEnergy.value = audio.energy || 0;
    this.skyUniforms.uHueShift.value = hueRad;
    this.skyUniforms.uSyncHue.value = syncFlag;

    // Update blazing live equalizer line
    this.liveEqualizerUniforms.uStaticMorph.value = this.staticMorph;
    this.liveEqualizerUniforms.uMusicGlow.value = this.musicGlow;
    this.liveEqualizerUniforms.uWaveZ.value = waveZ;
    this.liveEqualizerUniforms.uWaveAmp.value = waveAmp;
    this.liveEqualizerUniforms.uHueShift.value = hueRad;
    this.liveEqualizerUniforms.uSyncHue.value = syncFlag;

    // Update frozen terrain & static echo contours
    this.filamentUniforms.uHeadRow.value = headMod;
    this.filamentUniforms.uSubRow.value = subRow;
    this.filamentUniforms.uTime.value = t;
    this.filamentUniforms.uSmokeMorph.value = this.smokeMorph;
    this.filamentUniforms.uStaticMorph.value = this.staticMorph;
    this.filamentUniforms.uMusicGlow.value = this.musicGlow;
    this.filamentUniforms.uWaveAmp.value = waveAmp;
    this.filamentUniforms.uHueShift.value = hueRad;
    this.filamentUniforms.uSyncHue.value = syncFlag;

    // Update upright dark ink tendrils (delicate horizon/lower-band wisps that never block upper god rays)
    const movingIntroSmoke = 0.18 + 0.28 * this.smokeMorph;
    const smokeOpacity = (movingIntroSmoke + (0.64 - movingIntroSmoke) * this.staticMorph) * (0.25 + 0.75 * this.musicGlow);
    for (let i = 0; i < this.darkSmokeSprites.length; i++) {
      const s = this.darkSmokeSprites[i];
      s.uniforms.uTime.value = t;
      s.uniforms.uOpacity.value = s.isForegroundSkirt ? smokeOpacity * 0.90 : smokeOpacity;
      s.mesh.position.x = s.baseX + Math.sin(t * 0.14 + s.phase) * 2.2;
      s.mesh.position.y = s.baseY + Math.cos(t * 0.18 + s.phase) * 0.42;
    }

    // Post-processing bloom strictly highlights the live equalizer crest
    this.bloomPass.strength = this.lightPower * (0.42 + (audio.energy || 0) * 0.14 * this.reactivity);
    this.chromaticPass.uniforms.uDispersion.value =
      0.002 + (audio.beat || 0) * 0.0024 * this.reactivity;

    this.composer.render(dt);
  }
}
