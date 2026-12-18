/**
 * Faithful 3D Flux-Time Wave Visualizer.
 * Renders a receding 3D cosmic topography of purple/blue stippled wave slices,
 * an electric-white leading signal with downward flux valleys, a vertical
 * photon beam + anamorphic star flare at the deepest trough, and a FLUX/TIME axis.
 */
export class FluxWaveVisualizer {
  constructor(canvas, getGlassHue) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getGlassHue = getGlassHue;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.reactivity = 1.15;
    this.flowSpeed = 1.0;
    this.twinkleIntensity = 1.2;
    this.syncHue = false;

    this.sliceCount = 44;
    this.sampleCount = 200;
    this.history = [];
    this.sampleTimer = 0;
    this.troughs = [
      { pos: 0.145, width: 0.036, depth: 0.88, speed: 0.11, phase: 0.2 },
      { pos: 0.505, width: 0.038, depth: 0.72, speed: -0.08, phase: 1.7 },
      { pos: 0.84, width: 0.034, depth: 0.82, speed: 0.09, phase: 3.1 },
    ];

    this.resize();
    this.seedHistory();
  }

  /**
   * Resize canvas dimensions cleanly.
   */
  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
  }

  /**
   * Pre-fill the 44-slice history ring buffer so the 3D terrain looks rich immediately.
   */
  seedHistory() {
    this.history = [];
    const idleAudio = {
      bass: 0.12,
      mid: 0.14,
      treble: 0.1,
      energy: 0.12,
      beat: 0.05,
      spectrum: new Float32Array(64).fill(0.12),
    };
    for (let s = this.sliceCount - 1; s >= 0; s--) {
      this.history.push(this.generateSlice(-s * 0.06, idleAudio));
    }
  }

  /**
   * Generate one 200-sample horizontal slice (values represent downward flux dip >= 0).
   */
  generateSlice(t, audio) {
    const N = this.sampleCount;
    const arr = new Float32Array(N);
    const react = this.reactivity;
    const spec = audio.spectrum || [];

    const bassBoost = audio.bass * 0.85 * react;
    const midBoost = audio.mid * 0.7 * react;
    const jitterAmp = (0.018 + audio.treble * 0.085 * react) * (0.65 + this.twinkleIntensity * 0.35);

    // Update trough center offsets gently
    const centers = this.troughs.map((tr, idx) => {
      const drift = Math.sin(t * tr.speed + tr.phase) * 0.045;
      const specIdx = Math.min(63, Math.floor((tr.pos + drift) * 63));
      const specMod = (spec[specIdx] || 0) * 0.45 * react;
      const amp =
        tr.depth *
        (0.62 + bassBoost * (idx === 0 ? 0.65 : 0.48) + midBoost * 0.35 + specMod);
      return {
        c: tr.pos + drift,
        w: tr.width * (1 + bassBoost * 0.25),
        amp: Math.min(1.55, amp),
      };
    });

    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      let dip = 0;

      // Smooth super-Gaussian U-shaped downward flux valleys
      for (let k = 0; k < centers.length; k++) {
        const { c, w, amp } = centers[k];
        const dist = (u - c) / w;
        const valley = Math.exp(-Math.pow(Math.abs(dist), 2.8));
        dip += valley * amp;
      }

      // Subtle intermediate spectrum modulation
      const specBin = spec[Math.min(63, Math.floor(u * 63))] || 0;
      const ripple = Math.sin(u * 26 - t * 2.4) * (0.015 + specBin * 0.05 * react);

      // Electric micro-noise along the waveform
      const noise =
        (Math.sin(i * 1.9 + t * 19.3) * 0.5 +
          Math.cos(i * 3.7 - t * 13.7) * 0.35 +
          Math.sin(i * 7.1 + t * 29.1) * 0.15) *
        jitterAmp;

      arr[i] = dip + ripple + noise;
    }

    return arr;
  }

  /**
   * Render one frame of the 3D Flux-Time Wave Visualizer.
   */
  render(timeSec, dtSec, audio) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const dt = Math.min(dtSec, 0.04);
    const t = timeSec * this.flowSpeed;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Push a fresh slice into the receding 3D waterfall buffer ~30 times/sec
    this.sampleTimer += dt * this.flowSpeed;
    if (this.sampleTimer >= 0.032) {
      this.sampleTimer = 0;
      this.history.unshift(this.generateSlice(t, audio));
      if (this.history.length > this.sliceCount) {
        this.history.pop();
      }
    }

    const glassHue = this.getGlassHue ? this.getGlassHue() : 265;
    const hueShift = this.syncHue ? glassHue - 265 : 0;

    // Subtle deep violet/magenta background aura behind the terrain
    const aura = ctx.createRadialGradient(w * 0.5, h * 0.44, 10, w * 0.5, h * 0.44, w * 0.48);
    aura.addColorStop(
      0,
      `hsla(${(276 + hueShift + 360) % 360}, 70%, 34%, ${(0.11 + audio.energy * 0.12).toFixed(3)})`
    );
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, w, h);

    const baseFrontY = h * 0.55;
    const terrainHeight = h * 0.25;
    const maxDipPx = Math.min(h * 0.155, 138);
    const N = this.sampleCount;

    // Helper to project (sliceIdx, sampleIdx, val) into 2D screen coordinates
    const project = (sIdx, i, val) => {
      const depth = sIdx / (this.sliceCount - 1); // 0 = front, 1 = far
      const u = i / (N - 1);
      const scaleX = 1.04 - depth * 0.26;
      const x = w * 0.5 + (u - 0.5) * w * scaleX;
      const baselineY = baseFrontY - Math.pow(depth, 0.9) * terrainHeight;
      const dipScale = 1 - depth * 0.52;
      const y = baselineY + val * maxDipPx * dipScale;
      return { x, y, depth };
    };

    ctx.globalCompositeOperation = 'lighter';

    // Draw receding slices back-to-front (skip sIdx === 0 for hero pass)
    for (let sIdx = this.history.length - 1; sIdx >= 1; sIdx--) {
      const slice = this.history[sIdx];
      const depth = sIdx / (this.sliceCount - 1);

      // Depth color ramp: far magenta-plum -> mid cosmic violet -> near periwinkle blue
      const baseHue = depth > 0.65 ? 312 - (1 - depth) * 90 : 232 + depth * 68;
      const hue = (baseHue + hueShift + 360) % 360;
      const sat = 74 + (1 - depth) * 16;
      const light = 44 + (1 - depth) * 30;
      const lineAlpha = 0.08 + Math.pow(1 - depth, 1.7) * 0.44;

      // Topographic contour trace
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        const pt = project(sIdx, i, slice[i]);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.strokeStyle = `hsla(${hue.toFixed(0)}, ${sat.toFixed(0)}%, ${light.toFixed(0)}%, ${lineAlpha.toFixed(3)})`;
      ctx.lineWidth = 0.9 + (1 - depth) * 0.65;
      ctx.stroke();

      // Delicate stippled dust points & vertical valley curtain dots
      for (let i = 0; i < N; i += 2) {
        const val = slice[i];
        const pt = project(sIdx, i, val);
        const dotAlpha = (0.12 + (1 - depth) * 0.36) * (val > 0.25 ? 1.25 : 0.8);
        ctx.fillStyle = `hsla(${hue.toFixed(0)}, 88%, ${Math.min(92, light + 18).toFixed(0)}%, ${Math.min(0.7, dotAlpha).toFixed(3)})`;
        ctx.fillRect(pt.x - 0.7, pt.y - 0.7, 1.4, 1.4);

        // Subtle vertical dotted grid ribs inside deep valleys
        if (val > 0.24 && i % 4 === 0 && sIdx % 2 === 0) {
          const basePt = project(sIdx, i, 0);
          const steps = 4;
          for (let g = 1; g < steps; g++) {
            const gy = basePt.y + ((pt.y - basePt.y) * g) / steps;
            ctx.fillStyle = `hsla(${hue.toFixed(0)}, 82%, 70%, ${(0.12 * (1 - depth)).toFixed(3)})`;
            ctx.fillRect(pt.x - 0.5, gy - 0.5, 1, 1);
          }
        }
      }
    }

    // Leading Front Waveform (slice 0) + find deepest trough for Photon Beam
    const front = this.history[0];
    if (front) {
      let maxDipVal = -Infinity;
      let troughPt = { x: w * 0.145, y: baseFrontY };

      const frontPts = new Array(N);
      for (let i = 0; i < N; i++) {
        const pt = project(0, i, front[i]);
        frontPts[i] = pt;
        if (front[i] > maxDipVal) {
          maxDipVal = front[i];
          troughPt = pt;
        }
      }

      // Pass 1: Wide soft violet-blue outer bloom
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        if (i === 0) ctx.moveTo(frontPts[i].x, frontPts[i].y);
        else ctx.lineTo(frontPts[i].x, frontPts[i].y);
      }
      const frontHue = (242 + hueShift + 360) % 360;
      ctx.strokeStyle = `hsla(${frontHue}, 90%, 72%, 0.35)`;
      ctx.lineWidth = 7.5;
      ctx.stroke();

      // Pass 2: Medium cool-white glow
      ctx.strokeStyle = 'rgba(225, 236, 255, 0.72)';
      ctx.lineWidth = 3.2;
      ctx.stroke();

      // Pass 3: Razor-crisp pure-white electric signal curve
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Signature Trough Photon Beam & Anamorphic Star Flare
      const pulse = 0.86 + audio.bass * 0.45 * this.reactivity + audio.beat * 0.35;
      const beamLen = 58 * pulse;
      const orbY = troughPt.y + beamLen;
      const beamHue = (276 + hueShift + 360) % 360;

      // Vertical glowing photon beam
      const beamGrad = ctx.createLinearGradient(troughPt.x, troughPt.y, troughPt.x, orbY);
      beamGrad.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      beamGrad.addColorStop(0.5, `hsla(${beamHue}, 95%, 78%, 0.85)`);
      beamGrad.addColorStop(1, `hsla(${beamHue}, 95%, 68%, 0.95)`);

      ctx.strokeStyle = `hsla(${beamHue}, 95%, 70%, 0.42)`;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(troughPt.x, troughPt.y);
      ctx.lineTo(troughPt.x, orbY);
      ctx.stroke();

      ctx.strokeStyle = beamGrad;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(troughPt.x, troughPt.y);
      ctx.lineTo(troughPt.x, orbY);
      ctx.stroke();

      // Horizontal anamorphic lens flare streak (~140px) at trough bottom
      const flareHalf = 74 * pulse;
      const streakGrad = ctx.createLinearGradient(
        troughPt.x - flareHalf,
        troughPt.y,
        troughPt.x + flareHalf,
        troughPt.y
      );
      streakGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      streakGrad.addColorStop(0.32, `hsla(${beamHue}, 90%, 76%, 0.38)`);
      streakGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
      streakGrad.addColorStop(0.68, `hsla(${beamHue}, 90%, 76%, 0.38)`);
      streakGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = streakGrad;
      ctx.beginPath();
      ctx.ellipse(troughPt.x, troughPt.y, flareHalf, 1.35, 0, 0, Math.PI * 2);
      ctx.fill();

      // Luminous core star at trough bottom
      const coreGlow = ctx.createRadialGradient(troughPt.x, troughPt.y, 0, troughPt.x, troughPt.y, 20 * pulse);
      coreGlow.addColorStop(0, 'rgba(255, 255, 255, 1)');
      coreGlow.addColorStop(0.24, `hsla(${beamHue}, 95%, 80%, 0.72)`);
      coreGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = coreGlow;
      ctx.beginPath();
      ctx.arc(troughPt.x, troughPt.y, 20 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Radiant glowing violet-white orb at bottom of beam
      const orbGlow = ctx.createRadialGradient(troughPt.x, orbY, 0, troughPt.x, orbY, 24 * pulse);
      orbGlow.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      orbGlow.addColorStop(0.22, `hsla(${beamHue}, 95%, 70%, 0.85)`);
      orbGlow.addColorStop(0.55, `hsla(${beamHue}, 90%, 56%, 0.28)`);
      orbGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = orbGlow;
      ctx.beginPath();
      ctx.arc(troughPt.x, orbY, 24 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalCompositeOperation = 'source-over';

    // Minimalist Scientific Axis Footer positioned cleanly above the Island Bar
    const axisY = h - 108;
    const axisLeft = Math.max(34, w * 0.036);
    const axisRight = Math.min(w - 34, w * 0.964);
    const axisSpan = axisRight - axisLeft;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(axisLeft, axisY);
    ctx.lineTo(axisRight, axisY);

    const minorTicks = 48;
    for (let i = 0; i <= minorTicks; i++) {
      const tx = axisLeft + (axisSpan * i) / minorTicks;
      const isMajor = i % 6 === 0;
      const tickH = isMajor ? 7 : 3.5;
      ctx.moveTo(tx, axisY);
      ctx.lineTo(tx, axisY - tickH);
    }
    ctx.stroke();

    ctx.fillStyle = 'rgba(195, 210, 245, 0.62)';
    ctx.font = '600 10.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText('F L U X', axisLeft, axisY + 9);

    ctx.textAlign = 'right';
    ctx.fillText('T I M E', axisRight, axisY + 9);
  }
}
