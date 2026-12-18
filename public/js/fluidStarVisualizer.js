/**
 * Fluid Star Cluster Audio Graphic Visualizer.
 * Simulates ~3,400 crisp jewelled micro-stars flowing like liquid water
 * driven by shallow-water waves, curl turbulence, pointer ripples, and FFT bands.
 */
export class FluidStarVisualizer {
  constructor(canvas, getGlassHue) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getGlassHue = getGlassHue;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.formation = 'stream'; // 'stream' | 'vortex' | 'aurora'
    this.reactivity = 1.15;
    this.flowSpeed = 1.0;
    this.twinkleIntensity = 1.2;
    this.syncHue = false;

    this.particles = [];
    this.ripples = [];
    this.pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };

    this.sprites = this.createSprites();
    this.bindEvents();
    this.resize();
  }

  /**
   * Pre-render 3 crisp offscreen star & diffraction needle sprites.
   */
  createSprites() {
    // 1. Tight pinpoint star core + delicate exponential halo (prevents clumping)
    const core = document.createElement('canvas');
    core.width = 48;
    core.height = 48;
    const cCtx = core.getContext('2d');
    const cGrad = cCtx.createRadialGradient(24, 24, 0, 24, 24, 24);
    cGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    cGrad.addColorStop(0.08, 'rgba(242, 246, 255, 0.92)');
    cGrad.addColorStop(0.24, 'rgba(195, 210, 255, 0.28)');
    cGrad.addColorStop(0.55, 'rgba(160, 175, 235, 0.05)');
    cGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    cCtx.fillStyle = cGrad;
    cCtx.fillRect(0, 0, 48, 48);

    // 2. Razor-thin 4-point diffraction cross-starburst (+)
    const flare4 = document.createElement('canvas');
    flare4.width = 96;
    flare4.height = 96;
    const f4Ctx = flare4.getContext('2d');
    f4Ctx.translate(48, 48);

    const hGrad = f4Ctx.createLinearGradient(-46, 0, 46, 0);
    hGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    hGrad.addColorStop(0.38, 'rgba(232, 240, 255, 0.32)');
    hGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
    hGrad.addColorStop(0.62, 'rgba(232, 240, 255, 0.32)');
    hGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    f4Ctx.fillStyle = hGrad;
    f4Ctx.beginPath();
    f4Ctx.ellipse(0, 0, 46, 1.1, 0, 0, Math.PI * 2);
    f4Ctx.fill();

    const vGrad = f4Ctx.createLinearGradient(0, -46, 0, 46);
    vGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
    vGrad.addColorStop(0.38, 'rgba(232, 240, 255, 0.32)');
    vGrad.addColorStop(0.5, 'rgba(255, 255, 255, 1)');
    vGrad.addColorStop(0.62, 'rgba(232, 240, 255, 0.32)');
    vGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    f4Ctx.fillStyle = vGrad;
    f4Ctx.beginPath();
    f4Ctx.ellipse(0, 0, 1.1, 46, 0, 0, Math.PI * 2);
    f4Ctx.fill();

    const centerGlow = f4Ctx.createRadialGradient(0, 0, 0, 0, 0, 12);
    centerGlow.addColorStop(0, 'rgba(255, 255, 255, 1)');
    centerGlow.addColorStop(0.35, 'rgba(222, 232, 255, 0.45)');
    centerGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    f4Ctx.fillStyle = centerGlow;
    f4Ctx.beginPath();
    f4Ctx.arc(0, 0, 12, 0, Math.PI * 2);
    f4Ctx.fill();

    // 3. 8-point sparkle burst for treble audio peaks
    const flare8 = document.createElement('canvas');
    flare8.width = 96;
    flare8.height = 96;
    const f8Ctx = flare8.getContext('2d');
    f8Ctx.drawImage(flare4, 0, 0);
    f8Ctx.save();
    f8Ctx.translate(48, 48);
    f8Ctx.rotate(Math.PI / 4);
    f8Ctx.scale(0.58, 0.58);
    f8Ctx.drawImage(flare4, -48, -48);
    f8Ctx.restore();

    return { core, flare4, flare8 };
  }

  /**
   * Bind canvas resize and interactive fluid water ripple pointer events.
   */
  bindEvents() {
    window.addEventListener('resize', () => this.resize());

    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.target !== this.canvas && e.target !== document.body) {
          this.pointer.active = false;
          return;
        }
        const vx = e.clientX - this.pointer.x;
        const vy = e.clientY - this.pointer.y;
        this.pointer.x = e.clientX;
        this.pointer.y = e.clientY;
        this.pointer.vx = Number.isFinite(vx) ? vx : 0;
        this.pointer.vy = Number.isFinite(vy) ? vy : 0;
        this.pointer.active = true;
      },
      { passive: true }
    );

    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.target !== this.canvas) return;
        this.ripples.push({
          x: e.clientX,
          y: e.clientY,
          radius: 8,
          strength: 1.4,
          age: 0,
        });
      },
      { passive: true }
    );
  }

  /**
   * Resize visualizer canvas and reinitialize particle anchors.
   */
  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.initParticles();
  }

  /**
   * Generate ~3,400 delicate micro-star particles distributed along an organic cluster.
   */
  initParticles() {
    const count = Math.min(3600, Math.max(2200, Math.floor((this.width * this.height) / 360)));
    const next = [];

    for (let i = 0; i < count; i++) {
      const u = i / count;
      const spread = (Math.random() + Math.random() - 1) * 0.5;
      const bandIndex = i % 3;
      const isHeroStar = i % 24 === 0;
      const isDroplet = i % 11 === 0;

      const x = this.width * (0.1 + u * 0.8);
      const y = this.height * 0.45 + spread * this.height * 0.14;

      next.push({
        u,
        spread,
        bandIndex,
        x,
        y,
        vx: 0,
        vy: 0,
        baseSize: isHeroStar ? 2.1 + Math.random() * 1.8 : 0.75 + Math.pow(Math.random(), 2.2) * 1.5,
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleSpeed: 1.4 + Math.random() * 3.8,
        flareThreshold: isHeroStar ? 0.48 : 0.88 + Math.random() * 0.11,
        isHeroStar,
        isDroplet,
        tintMix: Math.random(),
        bandBucket: Math.floor(u * 63),
      });
    }

    this.particles = next;
  }

  /**
   * Smooth 2D trigonometric pseudo curl field for continuous liquid motion.
   */
  fluidCurl(nx, ny, t) {
    const a = Math.sin(nx * 4.2 + t * 0.85) * Math.cos(ny * 3.8 - t * 0.65);
    const b = Math.cos(nx * 3.1 - t * 0.55) * Math.sin(ny * 4.6 + t * 0.72);
    return {
      dx: a - b * 0.7,
      dy: Math.sin(nx * 5.3 - t * 1.1) * 0.65 + Math.cos(ny * 4.1 + t * 0.9) * 0.55,
    };
  }

  /**
   * Compute fluid target anchor (x, y) for each star based on active formation & audio state.
   */
  computeTarget(p, t, audio) {
    const w = this.width;
    const h = this.height;
    const react = this.reactivity;
    const spec = audio.spectrum ? audio.spectrum[p.bandBucket] || 0 : 0;
    const bassLift = audio.bass * react;
    const midSwirl = audio.mid * react;

    if (this.formation === 'vortex') {
      const centerX = w * 0.5;
      const centerY = h * 0.46;
      const armAngle = p.u * Math.PI * 4.5 + p.bandIndex * ((Math.PI * 2) / 3) + t * 0.35;
      const maxR = Math.min(w, h) * (0.31 + bassLift * 0.08);
      const radius = (0.06 + p.u * 0.94) * maxR + p.spread * 48 * (1 + spec * 1.2);
      const wave = Math.sin(p.u * 14 - t * 2.4) * (12 + midSwirl * 32);

      return {
        tx: centerX + Math.cos(armAngle) * (radius + wave),
        ty: centerY + Math.sin(armAngle) * (radius + wave) * 0.62,
        density: 0.75 + spec * 0.7,
      };
    }

    if (this.formation === 'aurora') {
      const span = w * 0.84;
      const startX = w * 0.08;
      const tx = startX + p.u * span;
      const ribbonOffset = (p.bandIndex - 1) * 58;
      const waveA = Math.sin(p.u * 7.5 - t * 1.3 + p.bandIndex * 1.4) * (42 + bassLift * 74);
      const waveB = Math.cos(p.u * 13.0 + t * 1.85) * (18 + midSwirl * 44);
      const thickness = (18 + spec * 68) * p.spread;
      const ty = h * 0.45 + ribbonOffset + waveA + waveB + thickness;

      return { tx, ty, density: 0.8 + spec * 0.8 };
    }

    // Default 'stream': organic liquid cluster matching fluid star-cloud reference
    const span = w * 0.78;
    const startX = w * 0.11;
    const edgeTaper = Math.sin(p.u * Math.PI);
    const tx = startX + p.u * span + Math.sin(t * 0.7 + p.u * 5) * 14;

    const swell1 = Math.sin(p.u * 6.2 - t * 1.35) * (36 + bassLift * 78);
    const swell2 = Math.sin(p.u * 11.4 + t * 1.9 + p.bandIndex) * (20 + midSwirl * 48);
    const crestLift = -Math.pow(Math.max(0, spec), 1.25) * 56 * react * edgeTaper;

    const filamentWidth = (18 + edgeTaper * 96) * (0.68 + spec * 1.15 * react);
    const ribbonShift = (p.bandIndex - 1) * 22 * Math.cos(p.u * 5.0 - t * 0.9);
    const dropletLift = p.isDroplet ? -audio.beat * 42 * react * (0.5 + Math.abs(p.spread)) : 0;

    const ty =
      h * 0.45 +
      swell1 * edgeTaper +
      swell2 * (0.4 + edgeTaper * 0.6) +
      p.spread * filamentWidth +
      ribbonShift +
      crestLift +
      dropletLift;

    return { tx, ty, density: 0.7 + edgeTaper * 0.4 + spec * 0.7 };
  }

  /**
   * Update physics & render the crisp twinkling fluid star cluster.
   */
  render(timeSec, dtSec, audio) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const dt = Math.min(dtSec, 0.04);
    const t = timeSec * this.flowSpeed;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      r.radius += 260 * dt;
      r.strength *= Math.pow(0.28, dt);
      if (r.age > 1.8 || r.strength < 0.03) {
        this.ripples.splice(i, 1);
      }
    }

    // Subtle localized cosmic haze behind the cluster
    const glassHue = this.getGlassHue ? this.getGlassHue() : 220;
    const glowHue = this.syncHue ? glassHue : 258;
    const nebulaAlpha = 0.045 + audio.energy * 0.085 * this.reactivity;
    const clusterGlow = ctx.createRadialGradient(
      w * 0.5,
      h * 0.45,
      10,
      w * 0.5,
      h * 0.45,
      w * 0.38
    );
    clusterGlow.addColorStop(0, `hsla(${glowHue}, 65%, 56%, ${nebulaAlpha.toFixed(3)})`);
    clusterGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = clusterGlow;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'lighter';

    const damping = Math.pow(0.018, dt);
    const stiffness = 6.2 + audio.energy * 4.5 * this.reactivity;
    const pointerActive = this.pointer.active;
    const pRadius = 115;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      const { tx, ty, density } = this.computeTarget(p, t, audio);
      const curl = this.fluidCurl(p.x / w, p.y / h, t);
      const swirlAmp = (24 + audio.mid * 85 * this.reactivity) * this.flowSpeed;

      p.vx += ((tx - p.x) * stiffness + curl.dx * swirlAmp) * dt;
      p.vy += ((ty - p.y) * stiffness + curl.dy * swirlAmp) * dt;

      if (pointerActive) {
        const dx = p.x - this.pointer.x;
        const dy = p.y - this.pointer.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < pRadius * pRadius && distSq > 1) {
          const dist = Math.sqrt(distSq);
          const falloff = 1 - dist / pRadius;
          const push = falloff * 520 * dt;
          p.vx += (dx / dist) * push + this.pointer.vx * falloff * 0.35;
          p.vy += (dy / dist) * push + this.pointer.vy * falloff * 0.35;
        }
      }

      for (let rIdx = 0; rIdx < this.ripples.length; rIdx++) {
        const r = this.ripples[rIdx];
        const dx = p.x - r.x;
        const dy = p.y - r.y;
        const dist = Math.hypot(dx, dy);
        const band = Math.abs(dist - r.radius);
        if (band < 48 && dist > 1) {
          const impulse = (1 - band / 48) * r.strength * 920 * dt;
          p.vx += (dx / dist) * impulse;
          p.vy += (dy / dist) * impulse;
        }
      }

      p.vx *= damping;
      p.vy *= damping;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Crisp micro-star alpha capped at 0.22–0.65 so overlapping filaments stay delicate
      const twinkleWave =
        0.5 + 0.5 * Math.sin(timeSec * p.twinkleSpeed + p.twinklePhase + audio.treble * 2.4);
      const specEnergy = audio.spectrum ? audio.spectrum[p.bandBucket] || 0 : 0;
      const alpha = Math.min(
        0.65,
        Math.max(
          0.22,
          (0.22 + twinkleWave * 0.36 * this.twinkleIntensity) *
            (0.7 + density * 0.25 + specEnergy * 0.45 * this.reactivity)
        )
      );

      ctx.globalAlpha = alpha;

      const coreScale = p.baseSize * (1.85 + audio.energy * 0.75 * this.reactivity);
      ctx.drawImage(
        this.sprites.core,
        p.x - coreScale * 0.5,
        p.y - coreScale * 0.5,
        coreScale,
        coreScale
      );

      if (this.syncHue && p.tintMix > 0.6) {
        ctx.fillStyle = `hsla(${glassHue}, 90%, 72%, ${(0.18 * alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.baseSize * 1.4, 0, Math.PI * 2);
        ctx.fill();
      }

      const flareScore = twinkleWave + audio.treble * 0.45 * this.reactivity + audio.beat * 0.3;
      if (flareScore > p.flareThreshold) {
        const flareSize =
          p.baseSize * (7.2 + flareScore * 5.0 * this.twinkleIntensity) * (p.isHeroStar ? 1.5 : 1);
        const sprite =
          p.isHeroStar && audio.treble > 0.38 ? this.sprites.flare8 : this.sprites.flare4;
        ctx.globalAlpha = Math.min(0.85, alpha * 1.25);
        ctx.drawImage(
          sprite,
          p.x - flareSize * 0.5,
          p.y - flareSize * 0.5,
          flareSize,
          flareSize
        );
      }
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}
