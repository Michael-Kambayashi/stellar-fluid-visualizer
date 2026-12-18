/**
 * Photographic Milky Way galaxy background renderer with silky pointer parallax
 * and ultra-fine pinpoint twinkling stars (zero muddy radial gradient blobs).
 */
export class GalaxyBackground {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.bgImage = new Image();
    this.bgLoaded = false;
    this.bgImage.onload = () => {
      this.bgLoaded = true;
    };
    this.bgImage.src = '/assets/galaxy-bg.jpg';

    this.twinkleStars = [];
    this.pointer = { x: 0, y: 0, targetX: 0, targetY: 0 };

    this.bindEvents();
    this.resize();
  }

  /**
   * Bind resize and subtle pointer parallax listeners.
   */
  bindEvents() {
    window.addEventListener('resize', () => this.resize());
    window.addEventListener(
      'pointermove',
      (e) => {
        if (!this.width || !this.height) return;
        this.pointer.targetX = (e.clientX / this.width - 0.5) * 2;
        this.pointer.targetY = (e.clientY / this.height - 0.5) * 2;
      },
      { passive: true }
    );
  }

  /**
   * Deterministic pseudo-random helper for consistent overlay star placement.
   */
  seededRandom(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  /**
   * Resize canvas and generate ~240 ultra-fine pinpoint overlay shimmer stars.
   */
  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);

    const rand = this.seededRandom(9421);
    const colors = ['235, 244, 255', '255, 255, 255', '210, 226, 255', '255, 238, 220'];
    this.twinkleStars = [];

    for (let i = 0; i < 240; i++) {
      this.twinkleStars.push({
        x: rand() * this.width,
        y: rand() * this.height,
        size: 0.6 + rand() * 0.8,
        baseAlpha: 0.16 + rand() * 0.45,
        speed: 0.7 + rand() * 2.4,
        phase: rand() * Math.PI * 2,
        depth: 0.35 + rand() * 0.65,
        rgb: colors[Math.floor(rand() * colors.length)],
      });
    }
  }

  /**
   * Render one frame of the photographic Milky Way sky + fine pinpoint shimmer.
   */
  render(timeSec, audioEnergy = 0) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    this.pointer.x += (this.pointer.targetX - this.pointer.x) * 0.04;
    this.pointer.y += (this.pointer.targetY - this.pointer.y) * 0.04;
    const px = this.pointer.x * 10;
    const py = this.pointer.y * 10;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#02040a';
    ctx.fillRect(0, 0, w, h);

    if (this.bgLoaded && this.bgImage.naturalWidth > 0) {
      const overscan = 24;
      const targetW = w + overscan * 2;
      const targetH = h + overscan * 2;
      const scale = Math.max(
        targetW / this.bgImage.naturalWidth,
        targetH / this.bgImage.naturalHeight
      );
      const drawW = this.bgImage.naturalWidth * scale;
      const drawH = this.bgImage.naturalHeight * scale;
      const drawX = (w - drawW) * 0.5 - px;
      const drawY = (h - drawH) * 0.5 - py;

      ctx.drawImage(this.bgImage, drawX, drawY, drawW, drawH);
    }

    // Ultra-fine razor-sharp pinpoint twinkling stars
    for (let i = 0; i < this.twinkleStars.length; i++) {
      const s = this.twinkleStars[i];
      const twinkle = 0.55 + 0.45 * Math.sin(timeSec * s.speed + s.phase);
      const alpha = Math.min(0.9, s.baseAlpha * twinkle * (1 + audioEnergy * 0.14));
      const sx = s.x - px * s.depth;
      const sy = s.y - py * s.depth;

      ctx.fillStyle = `rgba(${s.rgb}, ${alpha.toFixed(3)})`;
      ctx.fillRect(sx, sy, s.size, s.size);
    }
  }
}
