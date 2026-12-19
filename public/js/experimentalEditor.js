const STORAGE_KEY = 'stellar-fluid-experimental-layout-v1';
const MIN_QUAD_WIDTH = 0.03;
const MIN_U = 0.02;
const MAX_U = 0.98;
const MAX_QUADRANTS = 12;

export const AUDIO_SOURCES = [
  { id: 'lowMid', label: 'Low-Mid / Pads (140–420 Hz)', short: 'Low-Mid', defaultFft: [2, 22], defaultShape: 'swell' },
  { id: 'midVocal', label: 'Vocals / Mids (420 Hz–1.7 kHz)', short: 'Vocals', defaultFft: [24, 58], defaultShape: 'double' },
  { id: 'highSynth', label: 'High Synth / Melody (1.7–6.0 kHz)', short: 'High Synth', defaultFft: [62, 100], defaultShape: 'spire' },
  { id: 'subKick', label: 'Sub Bass (0–140 Hz)', short: 'Sub Bass', defaultFft: [0, 12], defaultShape: 'swell' },
  { id: 'airSpark', label: 'Air / Hi-Hats (6.0–15.0 kHz)', short: 'Air', defaultFft: [92, 127], defaultShape: 'jagged' },
  { id: 'kickHit', label: 'Kick Transient (Beat Hit)', short: 'Kick Hit', defaultFft: [0, 18], defaultShape: 'spire' },
  { id: 'snareHit', label: 'Snare Transient (Snap)', short: 'Snare', defaultFft: [18, 64], defaultShape: 'jagged' },
  { id: 'beats', label: 'Combined Beats & Percussion', short: 'Beats', defaultFft: [0, 127], defaultShape: 'jagged' },
  { id: 'overall', label: 'Overall Energy + FFT', short: 'Overall', defaultFft: [0, 127], defaultShape: 'spectrum' },
  { id: 'waveform', label: 'Raw Waveform (PCM)', short: 'Waveform', defaultFft: [0, 127], defaultShape: 'waveform' },
];

export const WAVE_SHAPES = [
  { id: 'spire', label: 'Sharp Spire' },
  { id: 'double', label: 'Double Ridge' },
  { id: 'swell', label: 'Rolling Swell' },
  { id: 'jagged', label: 'Jagged Electric' },
  { id: 'spectrum', label: 'Direct FFT Spectrum' },
  { id: 'waveform', label: 'Live Waveform' },
];

export const DEFAULT_EXPERIMENTAL_CONFIG = {
  version: 1,
  canyon: {
    enabled: true,
    center: 0.5,
    width: 0.050,
    depth: 0.90,
  },
  quadrants: [
    {
      id: 'q-lows',
      name: 'Warm Lows',
      source: 'lowMid',
      shape: 'swell',
      startU: 0.12,
      endU: 0.27,
      gain: 1.18,
      sharpness: 1.25,
      ripple: 0.42,
      glow: 0.72,
      fftMin: 2,
      fftMax: 22,
      enabled: true,
    },
    {
      id: 'q-vocals',
      name: 'Vocals / Mid',
      source: 'midVocal',
      shape: 'double',
      startU: 0.25,
      endU: 0.37,
      gain: 1.32,
      sharpness: 1.08,
      ripple: 0.50,
      glow: 0.85,
      fftMin: 24,
      fftMax: 58,
      enabled: true,
    },
    {
      id: 'q-highs',
      name: 'High Synth',
      source: 'highSynth',
      shape: 'spire',
      startU: 0.36,
      endU: 0.45,
      gain: 1.38,
      sharpness: 0.90,
      ripple: 0.25,
      glow: 1.0,
      fftMin: 62,
      fftMax: 100,
      enabled: true,
    },
    {
      id: 'q-beats',
      name: 'Beats / Kicks',
      source: 'beats',
      shape: 'jagged',
      startU: 0.54,
      endU: 0.78,
      gain: 1.25,
      sharpness: 1.45,
      ripple: 1.0,
      glow: 1.0,
      fftMin: 0,
      fftMax: 127,
      enabled: true,
    },
  ],
};

function cloneConfig(cfg) {
  return JSON.parse(JSON.stringify(cfg));
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round3(v) {
  return Math.round(v * 1000) / 1000;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function getSourceMeta(sourceId) {
  return AUDIO_SOURCES.find((s) => s.id === sourceId) || AUDIO_SOURCES[0];
}

function sanitizeConfig(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.quadrants) || raw.quadrants.length === 0) {
    return null;
  }
  const sourceIds = new Set(AUDIO_SOURCES.map((s) => s.id));
  const shapeIds = new Set(WAVE_SHAPES.map((s) => s.id));

  const canyonRaw = raw.canyon || {};
  const canyon = {
    enabled: canyonRaw.enabled !== false,
    center: clamp(Number(canyonRaw.center ?? 0.5), 0.15, 0.85),
    width: clamp(Number(canyonRaw.width ?? 0.05), 0.01, 0.12),
    depth: clamp(Number(canyonRaw.depth ?? 0.9), 0.0, 1.0),
  };

  const quadrants = raw.quadrants.slice(0, MAX_QUADRANTS).map((q, idx) => {
    const source = sourceIds.has(q.source) ? q.source : 'overall';
    const meta = getSourceMeta(source);
    const shape = shapeIds.has(q.shape) ? q.shape : meta.defaultShape;
    let startU = clamp(Number(q.startU ?? 0.2), MIN_U, MAX_U - MIN_QUAD_WIDTH);
    let endU = clamp(Number(q.endU ?? startU + 0.14), startU + MIN_QUAD_WIDTH, MAX_U);
    if (endU - startU < MIN_QUAD_WIDTH) {
      endU = clamp(startU + MIN_QUAD_WIDTH, MIN_U + MIN_QUAD_WIDTH, MAX_U);
      startU = clamp(endU - MIN_QUAD_WIDTH, MIN_U, MAX_U - MIN_QUAD_WIDTH);
    }
    const fftMin = clamp(Math.round(Number(q.fftMin ?? meta.defaultFft[0])), 0, 126);
    const fftMax = clamp(Math.round(Number(q.fftMax ?? meta.defaultFft[1])), fftMin + 1, 127);

    return {
      id: typeof q.id === 'string' && q.id.trim() ? q.id.trim() : `q-${idx + 1}`,
      name: typeof q.name === 'string' && q.name.trim() ? q.name.trim().slice(0, 28) : meta.short,
      source,
      shape,
      startU: round3(startU),
      endU: round3(endU),
      gain: round2(clamp(Number(q.gain ?? 1.2), 0.1, 2.5)),
      sharpness: round2(clamp(Number(q.sharpness ?? 1.15), 0.5, 2.2)),
      ripple: round2(clamp(Number(q.ripple ?? 0.5), 0.0, 1.5)),
      glow: round2(clamp(Number(q.glow ?? 0.9), 0.0, 1.5)),
      fftMin,
      fftMax,
      enabled: q.enabled !== false,
    };
  });

  return { version: 1, canyon, quadrants };
}

/**
 * Interactive Quadrant Studio (Experimental Mode).
 * Lets users drag 2 vertical boundary lines per quadrant, add/remove multiple
 * measured song signals, save layouts to localStorage, and extract exact JSON presets.
 */
export class ExperimentalEditor {
  constructor({ threeStage }) {
    this.threeStage = threeStage;
    this.isOpen = false;
    this.showGuides = true;
    this.listeners = new Set();
    this.liveTimer = null;
    this.statusTimer = null;
    this.guideNodeMap = new Map();
    this.lastPosCache = new Map();
    this.nextIdNum = 1;

    this.overlay = document.getElementById('quadrant-overlay');
    this.panel = document.getElementById('experimental-panel');
    this.panelHandle = document.getElementById('exp-panel-drag-handle');
    this.liveRegion = document.getElementById('experimental-live-region');
    this.exportDialog = document.getElementById('experimental-export-dialog');
    this.exportTextarea = document.getElementById('exp-export-json');
    this.exportStatus = document.getElementById('exp-export-status');
    this.chipList = document.getElementById('exp-quadrant-chips');
    this.statusBadge = document.getElementById('exp-status-text');

    this.inputs = {
      name: document.getElementById('exp-q-name'),
      source: document.getElementById('exp-q-source'),
      shape: document.getElementById('exp-q-shape'),
      startU: document.getElementById('exp-q-start'),
      endU: document.getElementById('exp-q-end'),
      gain: document.getElementById('exp-q-gain'),
      sharpness: document.getElementById('exp-q-sharpness'),
      ripple: document.getElementById('exp-q-ripple'),
      glow: document.getElementById('exp-q-glow'),
      enabled: document.getElementById('exp-q-enabled'),
      canyonEnabled: document.getElementById('exp-canyon-enabled'),
      canyonWidth: document.getElementById('exp-canyon-width'),
    };

    this.vals = {
      startU: document.getElementById('exp-q-start-val'),
      endU: document.getElementById('exp-q-end-val'),
      gain: document.getElementById('exp-q-gain-val'),
      sharpness: document.getElementById('exp-q-sharpness-val'),
      ripple: document.getElementById('exp-q-ripple-val'),
      glow: document.getElementById('exp-q-glow-val'),
      canyonWidth: document.getElementById('exp-canyon-width-val'),
    };

    this.buttons = {
      close: document.getElementById('exp-close-btn'),
      add: document.getElementById('exp-add-btn'),
      dup: document.getElementById('exp-dup-btn'),
      del: document.getElementById('exp-del-btn'),
      guides: document.getElementById('exp-guides-btn'),
      save: document.getElementById('exp-save-btn'),
      reset: document.getElementById('exp-reset-btn'),
      export: document.getElementById('exp-export-btn'),
      copyJson: document.getElementById('exp-copy-json-btn'),
      downloadJson: document.getElementById('exp-download-json-btn'),
      applyJson: document.getElementById('exp-apply-json-btn'),
    };

    this.loadInitialConfig();
    this.populateSelectOptions();
    this.bindPanelControls();
    this.bindPanelDrag();
    this.bindExportDialog();
    this.bindResizeClamp();
    this.renderChips();
    this.renderInspector();
    this.rebuildOverlay();
  }

  loadInitialConfig() {
    let saved = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = sanitizeConfig(JSON.parse(raw));
    } catch {
      saved = null;
    }

    if (saved) {
      this.config = saved;
      this.hasSavedCustom = true;
      this.threeStage.setExperimentalConfig(this.config, true);
    } else {
      this.config = cloneConfig(DEFAULT_EXPERIMENTAL_CONFIG);
      this.hasSavedCustom = false;
      this.threeStage.setExperimentalConfig(this.config, false);
    }
    this.selectedId = this.config.quadrants[0]?.id || null;
  }

  populateSelectOptions() {
    this.inputs.source.innerHTML = '';
    for (const s of AUDIO_SOURCES) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      this.inputs.source.appendChild(opt);
    }

    this.inputs.shape.innerHTML = '';
    for (const sh of WAVE_SHAPES) {
      const opt = document.createElement('option');
      opt.value = sh.id;
      opt.textContent = sh.label;
      this.inputs.shape.appendChild(opt);
    }
  }

  subscribe(fn) {
    this.listeners.add(fn);
    fn(this.isOpen);
    return () => this.listeners.delete(fn);
  }

  emit() {
    for (const fn of this.listeners) fn(this.isOpen);
  }

  announce(msg) {
    if (!this.liveRegion) return;
    this.liveRegion.textContent = msg;
    clearTimeout(this.liveTimer);
    this.liveTimer = setTimeout(() => {
      if (this.liveRegion) this.liveRegion.textContent = '';
    }, 1000);
  }

  flashStatus(text) {
    if (!this.statusBadge) return;
    this.statusBadge.textContent = text;
    this.statusBadge.classList.add('is-visible');
    clearTimeout(this.statusTimer);
    this.statusTimer = setTimeout(() => {
      if (this.statusBadge) this.statusBadge.classList.remove('is-visible');
    }, 1800);
  }

  toggle() {
    this.setOpen(!this.isOpen);
  }

  setOpen(open) {
    this.isOpen = Boolean(open);
    this.panel.classList.toggle('is-hidden', !this.isOpen);
    this.overlay.classList.toggle('is-hidden', !(this.isOpen && this.showGuides));

    if (this.isOpen) {
      this.threeStage.setExperimentalConfig(this.config, true);
      this.ensurePanelInViewport();
      this.lastPosCache.clear();
      this.syncOverlayPositions(true);
    } else if (!this.hasSavedCustom) {
      // Keep unsaved preview active during editing? Actually restore only on Reset so user can close panel & admire live tweaks
      this.threeStage.setExperimentalConfig(this.config, true);
    }
    this.emit();
  }

  getSelected() {
    return this.config.quadrants.find((q) => q.id === this.selectedId) || this.config.quadrants[0] || null;
  }

  pushConfigToStage() {
    this.threeStage.setExperimentalConfig(this.config, true);
  }

  bindPanelControls() {
    this.buttons.close.addEventListener('click', () => this.setOpen(false));

    this.buttons.guides.addEventListener('click', () => {
      this.showGuides = !this.showGuides;
      this.buttons.guides.classList.toggle('is-selected', this.showGuides);
      this.buttons.guides.setAttribute('aria-pressed', String(this.showGuides));
      this.overlay.classList.toggle('is-hidden', !(this.isOpen && this.showGuides));
      if (this.showGuides) {
        this.lastPosCache.clear();
        this.syncOverlayPositions(true);
      }
    });

    this.buttons.add.addEventListener('click', () => this.addQuadrant());
    this.buttons.dup.addEventListener('click', () => this.duplicateSelected());
    this.buttons.del.addEventListener('click', () => this.deleteSelected());
    this.buttons.save.addEventListener('click', () => this.saveLayout());
    this.buttons.reset.addEventListener('click', () => this.resetLayout());
    this.buttons.export.addEventListener('click', () => this.openExportDialog());

    // Selected quadrant inputs
    this.inputs.name.addEventListener('input', () => {
      const q = this.getSelected();
      if (!q) return;
      q.name = this.inputs.name.value.slice(0, 28) || 'Quadrant';
      this.updateChipAndOverlayLabel(q);
      this.pushConfigToStage();
    });

    this.inputs.source.addEventListener('change', () => {
      const q = this.getSelected();
      if (!q) return;
      q.source = this.inputs.source.value;
      const meta = getSourceMeta(q.source);
      q.fftMin = meta.defaultFft[0];
      q.fftMax = meta.defaultFft[1];
      this.updateChipAndOverlayLabel(q);
      this.pushConfigToStage();
    });

    this.inputs.shape.addEventListener('change', () => {
      const q = this.getSelected();
      if (!q) return;
      q.shape = this.inputs.shape.value;
      this.pushConfigToStage();
    });

    this.inputs.startU.addEventListener('input', () => {
      const q = this.getSelected();
      if (!q) return;
      const v = Number(this.inputs.startU.value) / 100;
      q.startU = round3(clamp(v, MIN_U, q.endU - MIN_QUAD_WIDTH));
      this.inputs.startU.value = String(Math.round(q.startU * 100));
      this.vals.startU.textContent = `${Math.round(q.startU * 100)}%`;
      this.pushConfigToStage();
      this.syncOverlayPositions(true);
    });

    this.inputs.endU.addEventListener('input', () => {
      const q = this.getSelected();
      if (!q) return;
      const v = Number(this.inputs.endU.value) / 100;
      q.endU = round3(clamp(v, q.startU + MIN_QUAD_WIDTH, MAX_U));
      this.inputs.endU.value = String(Math.round(q.endU * 100));
      this.vals.endU.textContent = `${Math.round(q.endU * 100)}%`;
      this.pushConfigToStage();
      this.syncOverlayPositions(true);
    });

    const bindNumericSlider = (key, scale = 1, fmt = (v) => v.toFixed(2)) => {
      this.inputs[key].addEventListener('input', () => {
        const q = this.getSelected();
        if (!q) return;
        const val = round2(Number(this.inputs[key].value) / scale);
        q[key] = val;
        this.vals[key].textContent = fmt(val);
        this.pushConfigToStage();
      });
    };

    bindNumericSlider('gain', 100, (v) => v.toFixed(2));
    bindNumericSlider('sharpness', 100, (v) => v.toFixed(2));
    bindNumericSlider('ripple', 100, (v) => v.toFixed(2));
    bindNumericSlider('glow', 100, (v) => v.toFixed(2));

    this.inputs.enabled.addEventListener('change', () => {
      const q = this.getSelected();
      if (!q) return;
      q.enabled = this.inputs.enabled.checked;
      const node = this.guideNodeMap.get(q.id);
      if (node) node.el.classList.toggle('is-disabled', !q.enabled);
      this.renderChips();
      this.pushConfigToStage();
    });

    this.inputs.canyonEnabled.addEventListener('change', () => {
      this.config.canyon.enabled = this.inputs.canyonEnabled.checked;
      this.pushConfigToStage();
    });

    this.inputs.canyonWidth.addEventListener('input', () => {
      const w = round3(Number(this.inputs.canyonWidth.value) / 1000);
      this.config.canyon.width = w;
      this.vals.canyonWidth.textContent = `${(w * 100).toFixed(1)}%`;
      this.pushConfigToStage();
    });
  }

  bindPanelDrag() {
    let offsetX = 0;
    let offsetY = 0;

    const moveTo = (left, top) => {
      const maxLeft = Math.max(0, window.innerWidth - this.panel.offsetWidth);
      const maxTop = Math.max(0, window.innerHeight - this.panel.offsetHeight);
      this.panel.style.left = `${clamp(left, 0, maxLeft)}px`;
      this.panel.style.top = `${clamp(top, 0, maxTop)}px`;
      this.panel.style.right = 'auto';
    };

    this.panelHandle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const rect = this.panel.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      this.panelHandle.setPointerCapture(e.pointerId);
    });

    this.panelHandle.addEventListener('pointermove', (e) => {
      if (!this.panelHandle.hasPointerCapture(e.pointerId)) return;
      this.panelHandle.classList.add('dragging');
      moveTo(e.clientX - offsetX, e.clientY - offsetY);
    });

    this.panelHandle.addEventListener('lostpointercapture', () => {
      this.panelHandle.classList.remove('dragging');
    });

    this.panelHandle.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 32 : 15;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      const rect = this.panel.getBoundingClientRect();
      let left = rect.left;
      let top = rect.top;
      if (e.key === 'ArrowLeft') left -= step;
      if (e.key === 'ArrowRight') left += step;
      if (e.key === 'ArrowUp') top -= step;
      if (e.key === 'ArrowDown') top += step;
      moveTo(left, top);
      this.announce(`Quadrant Studio panel moved ${e.key.replace('Arrow', '').toLowerCase()}`);
    });
  }

  ensurePanelInViewport() {
    if (!this.panel.style.left) return;
    const rect = this.panel.getBoundingClientRect();
    const maxLeft = Math.max(0, window.innerWidth - this.panel.offsetWidth);
    const maxTop = Math.max(0, window.innerHeight - this.panel.offsetHeight);
    this.panel.style.left = `${clamp(rect.left, 0, maxLeft)}px`;
    this.panel.style.top = `${clamp(rect.top, 0, maxTop)}px`;
  }

  bindResizeClamp() {
    window.addEventListener('resize', () => {
      if (this.isOpen) {
        this.ensurePanelInViewport();
        this.lastPosCache.clear();
        this.syncOverlayPositions(true);
      }
    });
  }

  bindExportDialog() {
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = this.exportDialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      this.exportDialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      this.exportDialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) this.exportDialog.close();
      });
    }

    this.exportDialog.addEventListener('close', () => {
      this.exportDialog.returnValue = '';
    });

    this.buttons.copyJson.addEventListener('click', async () => {
      const text = this.exportTextarea.value;
      try {
        await navigator.clipboard.writeText(text);
        this.setExportStatus('Copied JSON to clipboard');
      } catch {
        this.exportTextarea.select();
        this.setExportStatus('Selected JSON — press Ctrl+C');
      }
    });

    this.buttons.downloadJson.addEventListener('click', () => {
      const blob = new Blob([this.exportTextarea.value], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'stellar-fluid-preset.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.setExportStatus('Downloaded stellar-fluid-preset.json');
    });

    this.buttons.applyJson.addEventListener('click', () => {
      try {
        const parsed = JSON.parse(this.exportTextarea.value);
        const layout = parsed.layout || parsed;
        const clean = sanitizeConfig(layout);
        if (!clean) {
          this.setExportStatus('Invalid layout JSON — need a quadrants array');
          return;
        }
        this.config = clean;
        this.selectedId = this.config.quadrants[0]?.id || null;
        if (parsed.visualizer && typeof parsed.visualizer === 'object') {
          const v = parsed.visualizer;
          if (v.cameraMode === 'moving' || v.cameraMode === 'static') {
            this.threeStage.setCameraMode(v.cameraMode);
          }
          this.threeStage.setParams({
            waveCount: typeof v.waveCount === 'number' ? v.waveCount : undefined,
            reactivity: typeof v.reactivity === 'number' ? v.reactivity : undefined,
            flowSpeed: typeof v.flowSpeed === 'number' ? v.flowSpeed : undefined,
            bloom: typeof v.lightPower === 'number' ? v.lightPower : undefined,
            cameraDrift: typeof v.cameraDrift === 'number' ? v.cameraDrift : undefined,
            syncHue: typeof v.syncHue === 'boolean' ? v.syncHue : undefined,
          });
        }
        this.pushConfigToStage();
        this.renderChips();
        this.renderInspector();
        this.rebuildOverlay();
        this.setExportStatus('Applied imported JSON settings');
      } catch {
        this.setExportStatus('Could not parse JSON — check syntax');
      }
    });
  }

  setExportStatus(msg) {
    if (!this.exportStatus) return;
    this.exportStatus.textContent = msg;
  }

  openExportDialog() {
    this.threeStage.setExperimentalConfig(this.config, true);
    const data = this.threeStage.getExportableSettings();
    this.exportTextarea.value = JSON.stringify(data, null, 2);
    this.setExportStatus('');
    this.exportDialog.showModal();
  }

  addQuadrant() {
    if (this.config.quadrants.length >= MAX_QUADRANTS) {
      this.flashStatus(`Max ${MAX_QUADRANTS} quadrants`);
      return;
    }
    const used = new Set(this.config.quadrants.map((q) => q.source));
    const pick = AUDIO_SOURCES.find((s) => !used.has(s.id)) || AUDIO_SOURCES[this.config.quadrants.length % AUDIO_SOURCES.length];
    const width = 0.12;
    const offset = ((this.config.quadrants.length * 0.09) % 0.62) + 0.08;
    const startU = round3(clamp(offset, MIN_U, MAX_U - width));
    const endU = round3(clamp(startU + width, startU + MIN_QUAD_WIDTH, MAX_U));

    const q = {
      id: `q-custom-${Date.now()}-${this.nextIdNum++}`,
      name: pick.short,
      source: pick.id,
      shape: pick.defaultShape,
      startU,
      endU,
      gain: 1.05,
      sharpness: 1.15,
      ripple: 0.48,
      glow: 0.85,
      fftMin: pick.defaultFft[0],
      fftMax: pick.defaultFft[1],
      enabled: true,
    };

    this.config.quadrants.push(q);
    this.selectedId = q.id;
    this.pushConfigToStage();
    this.renderChips();
    this.renderInspector();
    this.rebuildOverlay();
    this.flashStatus(`Added ${q.name}`);
  }

  duplicateSelected() {
    const src = this.getSelected();
    if (!src || this.config.quadrants.length >= MAX_QUADRANTS) return;
    const width = src.endU - src.startU;
    const startU = round3(clamp(src.startU + 0.05, MIN_U, MAX_U - width));
    const endU = round3(clamp(startU + width, startU + MIN_QUAD_WIDTH, MAX_U));
    const copy = {
      ...src,
      id: `q-copy-${Date.now()}-${this.nextIdNum++}`,
      name: `${src.name} 2`.slice(0, 28),
      startU,
      endU,
    };
    this.config.quadrants.push(copy);
    this.selectedId = copy.id;
    this.pushConfigToStage();
    this.renderChips();
    this.renderInspector();
    this.rebuildOverlay();
    this.flashStatus(`Duplicated ${src.name}`);
  }

  deleteSelected() {
    if (this.config.quadrants.length <= 1) return;
    const idx = this.config.quadrants.findIndex((q) => q.id === this.selectedId);
    if (idx === -1) return;
    const [removed] = this.config.quadrants.splice(idx, 1);
    this.selectedId = this.config.quadrants[Math.max(0, idx - 1)].id;
    this.pushConfigToStage();
    this.renderChips();
    this.renderInspector();
    this.rebuildOverlay();
    this.flashStatus(`Removed ${removed.name}`);
  }

  saveLayout() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.config));
      this.hasSavedCustom = true;
      this.pushConfigToStage();
      this.flashStatus('Saved locally');
    } catch {
      this.flashStatus('Save failed');
    }
  }

  resetLayout() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    this.hasSavedCustom = false;
    this.config = cloneConfig(DEFAULT_EXPERIMENTAL_CONFIG);
    this.selectedId = this.config.quadrants[0]?.id || null;
    this.threeStage.setExperimentalConfig(this.config, false);
    this.renderChips();
    this.renderInspector();
    this.rebuildOverlay();
    this.flashStatus('Reset to default');
  }

  selectQuadrant(id) {
    if (this.selectedId === id) return;
    this.selectedId = id;
    this.renderChips();
    this.renderInspector();
    for (const [qId, node] of this.guideNodeMap) {
      node.el.classList.toggle('is-selected', qId === id);
    }
  }

  renderChips() {
    this.chipList.innerHTML = '';
    for (const q of this.config.quadrants) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'exp-chip';
      if (q.id === this.selectedId) btn.classList.add('is-selected');
      if (!q.enabled) btn.classList.add('is-muted');
      btn.textContent = q.name;
      btn.title = getSourceMeta(q.source).label;
      btn.addEventListener('click', () => this.selectQuadrant(q.id));
      this.chipList.appendChild(btn);
    }
    this.buttons.del.disabled = this.config.quadrants.length <= 1;
    this.buttons.add.disabled = this.config.quadrants.length >= MAX_QUADRANTS;
  }

  renderInspector() {
    const q = this.getSelected();
    if (!q) return;

    this.inputs.name.value = q.name;
    this.inputs.source.value = q.source;
    this.inputs.shape.value = q.shape;

    this.inputs.startU.value = String(Math.round(q.startU * 100));
    this.vals.startU.textContent = `${Math.round(q.startU * 100)}%`;

    this.inputs.endU.value = String(Math.round(q.endU * 100));
    this.vals.endU.textContent = `${Math.round(q.endU * 100)}%`;

    this.inputs.gain.value = String(Math.round(q.gain * 100));
    this.vals.gain.textContent = q.gain.toFixed(2);

    this.inputs.sharpness.value = String(Math.round(q.sharpness * 100));
    this.vals.sharpness.textContent = q.sharpness.toFixed(2);

    this.inputs.ripple.value = String(Math.round(q.ripple * 100));
    this.vals.ripple.textContent = q.ripple.toFixed(2);

    this.inputs.glow.value = String(Math.round(q.glow * 100));
    this.vals.glow.textContent = q.glow.toFixed(2);

    this.inputs.enabled.checked = q.enabled;

    this.inputs.canyonEnabled.checked = this.config.canyon.enabled;
    this.inputs.canyonWidth.value = String(Math.round(this.config.canyon.width * 1000));
    this.vals.canyonWidth.textContent = `${(this.config.canyon.width * 100).toFixed(1)}%`;
  }

  updateChipAndOverlayLabel(q) {
    this.renderChips();
    const node = this.guideNodeMap.get(q.id);
    if (node) {
      node.labelEl.textContent = q.name;
      node.metaEl.textContent = getSourceMeta(q.source).short;
    }
  }

  rebuildOverlay() {
    this.overlay.innerHTML = '';
    this.guideNodeMap.clear();
    this.lastPosCache.clear();

    this.config.quadrants.forEach((q, idx) => {
      const el = document.createElement('div');
      el.className = 'quadrant-guide';
      if (q.id === this.selectedId) el.classList.add('is-selected');
      if (!q.enabled) el.classList.add('is-disabled');
      el.dataset.quadrantId = q.id;
      el.style.setProperty('--q-row', String(idx % 3));

      const band = document.createElement('div');
      band.className = 'quadrant-band';

      const leftLine = document.createElement('button');
      leftLine.type = 'button';
      leftLine.className = 'quadrant-vline is-left';
      leftLine.dataset.handle = 'left';
      leftLine.setAttribute('aria-label', `${q.name} left boundary line. Use Left and Right arrow keys to resize.`);
      leftLine.innerHTML = '<span class="quadrant-vline-grip" aria-hidden="true"></span>';

      const rightLine = document.createElement('button');
      rightLine.type = 'button';
      rightLine.className = 'quadrant-vline is-right';
      rightLine.dataset.handle = 'right';
      rightLine.setAttribute('aria-label', `${q.name} right boundary line. Use Left and Right arrow keys to resize.`);
      rightLine.innerHTML = '<span class="quadrant-vline-grip" aria-hidden="true"></span>';

      const pill = document.createElement('button');
      pill.type = 'button';
      pill.className = 'quadrant-move-pill';
      pill.dataset.handle = 'move';
      pill.setAttribute('aria-label', `Move ${q.name} quadrant horizontally. Use Left and Right arrow keys to shift.`);

      const labelEl = document.createElement('span');
      labelEl.className = 'quadrant-pill-name';
      labelEl.textContent = q.name;

      const metaEl = document.createElement('span');
      metaEl.className = 'quadrant-pill-meta';
      metaEl.textContent = getSourceMeta(q.source).short;

      pill.append(labelEl, metaEl);
      el.append(band, leftLine, rightLine, pill);

      this.attachHandleInteraction(q, leftLine, 'left');
      this.attachHandleInteraction(q, rightLine, 'right');
      this.attachHandleInteraction(q, pill, 'move');

      this.overlay.appendChild(el);
      this.guideNodeMap.set(q.id, { el, labelEl, metaEl });
    });

    this.syncOverlayPositions(true);
  }

  attachHandleInteraction(quadrant, handleEl, kind) {
    let startPointerU = 0;
    let initStartU = 0;
    let initEndU = 0;

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.selectQuadrant(quadrant.id);
      startPointerU = this.threeStage.screenXToHorizonU(e.clientX);
      initStartU = quadrant.startU;
      initEndU = quadrant.endU;
      handleEl.setPointerCapture(e.pointerId);
    });

    handleEl.addEventListener('pointermove', (e) => {
      if (!handleEl.hasPointerCapture(e.pointerId)) return;
      handleEl.classList.add('dragging');
      const curU = this.threeStage.screenXToHorizonU(e.clientX);
      const deltaU = curU - startPointerU;

      if (kind === 'left') {
        quadrant.startU = round3(clamp(initStartU + deltaU, MIN_U, quadrant.endU - MIN_QUAD_WIDTH));
      } else if (kind === 'right') {
        quadrant.endU = round3(clamp(initEndU + deltaU, quadrant.startU + MIN_QUAD_WIDTH, MAX_U));
      } else {
        const width = initEndU - initStartU;
        const nextStart = clamp(initStartU + deltaU, MIN_U, MAX_U - width);
        quadrant.startU = round3(nextStart);
        quadrant.endU = round3(nextStart + width);
      }

      this.pushConfigToStage();
      this.syncOverlayPositions(true);
      if (this.selectedId === quadrant.id) {
        this.inputs.startU.value = String(Math.round(quadrant.startU * 100));
        this.vals.startU.textContent = `${Math.round(quadrant.startU * 100)}%`;
        this.inputs.endU.value = String(Math.round(quadrant.endU * 100));
        this.vals.endU.textContent = `${Math.round(quadrant.endU * 100)}%`;
      }
    });

    handleEl.addEventListener('lostpointercapture', () => {
      handleEl.classList.remove('dragging');
    });

    handleEl.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      this.selectQuadrant(quadrant.id);
      const step = (e.shiftKey ? 0.02 : 0.005) * (e.key === 'ArrowRight' ? 1 : -1);

      if (kind === 'left') {
        quadrant.startU = round3(clamp(quadrant.startU + step, MIN_U, quadrant.endU - MIN_QUAD_WIDTH));
        this.announce(`${quadrant.name} left edge adjusted`);
      } else if (kind === 'right') {
        quadrant.endU = round3(clamp(quadrant.endU + step, quadrant.startU + MIN_QUAD_WIDTH, MAX_U));
        this.announce(`${quadrant.name} right edge adjusted`);
      } else {
        const width = quadrant.endU - quadrant.startU;
        const nextStart = clamp(quadrant.startU + step, MIN_U, MAX_U - width);
        quadrant.startU = round3(nextStart);
        quadrant.endU = round3(nextStart + width);
        this.announce(`${quadrant.name} shifted ${e.key === 'ArrowRight' ? 'right' : 'left'}`);
      }

      this.pushConfigToStage();
      this.renderInspector();
      this.syncOverlayPositions(true);
    });
  }

  syncOverlayPositions(force = false) {
    if (!this.isOpen || !this.showGuides) return;

    for (const q of this.config.quadrants) {
      const node = this.guideNodeMap.get(q.id);
      if (!node) continue;

      const leftPx = Math.round(this.threeStage.projectHorizonUToScreenX(q.startU));
      const rightPx = Math.round(this.threeStage.projectHorizonUToScreenX(q.endU));
      const widthPx = Math.max(18, rightPx - leftPx);

      const prev = this.lastPosCache.get(q.id);
      if (!force && prev && prev.leftPx === leftPx && prev.widthPx === widthPx) {
        continue;
      }
      this.lastPosCache.set(q.id, { leftPx, widthPx });
      node.el.style.left = `${leftPx}px`;
      node.el.style.width = `${widthPx}px`;
    }
  }
}
