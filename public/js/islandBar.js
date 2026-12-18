/**
 * Ultra-Minimal Bottom-Middle Frosted Island Bar & Tabbed Submenu Controller.
 */
export class IslandBar {
  constructor({
    theme,
    audioEngine,
    starVisualizer,
    fluxVisualizer,
    windowManager,
    videoPlayer,
    onVisualizerModeChange,
  }) {
    this.theme = theme;
    this.audioEngine = audioEngine;
    this.starVisualizer = starVisualizer;
    this.fluxVisualizer = fluxVisualizer;
    this.windowManager = windowManager;
    this.videoPlayer = videoPlayer;
    this.onVisualizerModeChange = onVisualizerModeChange;

    this.submenuBtn = document.getElementById('island-submenu-btn');
    this.submenuPopover = document.getElementById('submenu-popover');
    this.submenuAudioDot = document.getElementById('submenu-audio-dot');

    this.playBtn = document.getElementById('submenu-play-btn');
    this.playSvg = document.getElementById('submenu-play-svg');
    this.trackLabel = document.getElementById('submenu-track-label');

    this.frostSlider = document.getElementById('studio-frost-slider');
    this.frostVal = document.getElementById('studio-frost-val');
    this.hueSlider = document.getElementById('studio-hue-slider');
    this.hueVal = document.getElementById('studio-hue-val');
    this.tintSlider = document.getElementById('studio-tint-slider');
    this.tintVal = document.getElementById('studio-tint-val');

    this.bindSubmenu();
    this.bindVisualizerTab();
    this.bindAudioTab();
    this.bindGlassTab();
    this.bindDockLaunchers();
    this.subscribeAudioState();
  }

  /**
   * Toggle the single tabbed popup submenu and handle outside/Escape dismissal.
   */
  bindSubmenu() {
    this.submenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.submenuPopover.classList.contains('is-hidden');
      this.setSubmenuOpen(willOpen);
    });

    document.getElementById('submenu-close-btn').addEventListener('click', () => {
      this.setSubmenuOpen(false);
    });

    document.addEventListener('pointerdown', (e) => {
      if (this.submenuPopover.classList.contains('is-hidden')) return;
      if (e.target.closest('#island-popovers') || e.target.closest('#island-submenu-btn')) return;
      this.setSubmenuOpen(false);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !this.submenuPopover.classList.contains('is-hidden')) {
        this.setSubmenuOpen(false);
      }
    });

    // Switch between Visualizer | Audio | Glass tabs
    document.querySelectorAll('[data-submenu-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.dataset.submenuTab;
        document.querySelectorAll('[data-submenu-tab]').forEach((b) => {
          const active = b.dataset.submenuTab === target;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });
        document.querySelectorAll('[data-submenu-panel]').forEach((panel) => {
          panel.classList.toggle('is-hidden', panel.dataset.submenuPanel !== target);
        });
      });
    });
  }

  /**
   * Open or close the popup submenu.
   */
  setSubmenuOpen(open) {
    this.submenuPopover.classList.toggle('is-hidden', !open);
    this.submenuBtn.classList.toggle('is-active', open);
    this.submenuBtn.setAttribute('aria-expanded', String(open));
  }

  /**
   * Wire Visualizer tab controls (Fluid Stars vs Flux Waves + shared tuning).
   */
  bindVisualizerTab() {
    const formationSection = document.getElementById('star-formation-section');

    document.querySelectorAll('[data-viz-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.vizMode;
        document.querySelectorAll('[data-viz-mode]').forEach((b) => {
          b.classList.toggle('is-selected', b === btn);
        });
        formationSection.style.display = mode === 'stars' ? '' : 'none';
        if (this.onVisualizerModeChange) {
          this.onVisualizerModeChange(mode);
        }
      });
    });

    document.querySelectorAll('#formation-grid [data-formation]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.starVisualizer.formation = btn.dataset.formation;
        document.querySelectorAll('#formation-grid [data-formation]').forEach((b) => {
          b.classList.toggle('is-selected', b === btn);
        });
      });
    });

    const reactSlider = document.getElementById('viz-reactivity-slider');
    const reactVal = document.getElementById('viz-reactivity-val');
    reactSlider.addEventListener('input', () => {
      reactVal.textContent = `${reactSlider.value}%`;
      const v = Number(reactSlider.value) / 100;
      this.starVisualizer.reactivity = v;
      this.fluxVisualizer.reactivity = v;
    });

    const flowSlider = document.getElementById('viz-flow-slider');
    const flowVal = document.getElementById('viz-flow-val');
    flowSlider.addEventListener('input', () => {
      flowVal.textContent = `${flowSlider.value}%`;
      const v = Number(flowSlider.value) / 100;
      this.starVisualizer.flowSpeed = v;
      this.fluxVisualizer.flowSpeed = v;
    });

    const twinkleSlider = document.getElementById('viz-twinkle-slider');
    const twinkleVal = document.getElementById('viz-twinkle-val');
    twinkleSlider.addEventListener('input', () => {
      twinkleVal.textContent = `${twinkleSlider.value}%`;
      const v = Number(twinkleSlider.value) / 100;
      this.starVisualizer.twinkleIntensity = v;
      this.fluxVisualizer.twinkleIntensity = v;
    });

    document.getElementById('viz-sync-hue-toggle').addEventListener('change', (e) => {
      const checked = e.target.checked;
      this.starVisualizer.syncHue = checked;
      this.fluxVisualizer.syncHue = checked;
    });
  }

  /**
   * Wire Audio tab controls (Play/Pause, URL linker, upload, tab capture, synths, volume).
   */
  bindAudioTab() {
    this.playBtn.addEventListener('click', () => {
      this.audioEngine.togglePlay();
    });

    document.getElementById('media-link-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('media-url-input');
      const ok = await this.videoPlayer.loadUrl(input.value);
      if (ok) {
        this.setSubmenuOpen(false);
      }
    });

    document.getElementById('media-file-input').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (file) {
        this.videoPlayer.loadFile(file);
        this.setSubmenuOpen(false);
      }
    });

    document.getElementById('capture-tab-audio-btn').addEventListener('click', async () => {
      try {
        if (this.audioEngine.captureStream) {
          this.audioEngine.stopTabCapture();
        } else {
          await this.audioEngine.startTabCapture();
          this.setSubmenuOpen(false);
        }
      } catch (err) {
        alert(err.message || 'Tab audio capture was cancelled.');
      }
    });

    document.getElementById('show-video-stage-btn').addEventListener('click', () => {
      this.windowManager.open('video');
      this.setSubmenuOpen(false);
    });

    document.querySelectorAll('[data-demo-track]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.audioEngine.playDemo(btn.dataset.demoTrack);
      });
    });

    const volSlider = document.getElementById('media-volume-slider');
    const volVal = document.getElementById('media-volume-val');
    volSlider.addEventListener('input', () => {
      const pct = Number(volSlider.value);
      volVal.textContent = `${pct}%`;
      this.audioEngine.setVolume(pct / 100);
    });
  }

  /**
   * Wire Glass tab controls (Variants, Frost/Clarity, Hue, Tint).
   */
  bindGlassTab() {
    this.frostSlider.addEventListener('input', (e) => {
      this.theme.update({ frost: Number(e.target.value) });
    });

    this.hueSlider.addEventListener('input', (e) => {
      this.theme.update({ hue: Number(e.target.value) });
    });

    document.querySelectorAll('[data-hue-preset]').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.theme.update({ hue: Number(chip.dataset.huePreset) });
      });
    });

    this.tintSlider.addEventListener('input', (e) => {
      this.theme.update({ tint: Number(e.target.value) });
    });

    document.querySelectorAll('#glass-variant-grid [data-variant]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.theme.update({ variant: btn.dataset.variant });
      });
    });

    this.theme.subscribe((state) => {
      this.frostSlider.value = String(state.frost);
      this.frostVal.textContent = `${state.frost}%`;
      this.hueSlider.value = String(state.hue);
      this.hueVal.textContent = `${state.hue}°`;
      this.tintSlider.value = String(state.tint);
      this.tintVal.textContent = `${state.tint}%`;

      document.querySelectorAll('#glass-variant-grid [data-variant]').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.variant === state.variant);
      });
    });
  }

  /**
   * Wire Notepad and Browser dock launchers on the Island Bar.
   */
  bindDockLaunchers() {
    document.querySelectorAll('[data-toggle-window]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setSubmenuOpen(false);
        this.windowManager.toggle(btn.dataset.toggleWindow);
      });
    });

    this.windowManager.subscribe((states) => {
      document.querySelectorAll('[data-toggle-window]').forEach((btn) => {
        const winId = btn.dataset.toggleWindow;
        const isOpen = Boolean(states[winId]?.isOpen);
        btn.classList.toggle('is-open', isOpen);
        btn.classList.toggle('is-active', isOpen);
        btn.setAttribute('aria-pressed', String(isOpen));
      });
    });
  }

  /**
   * Sync Play/Pause SVG icon and active audio dot with AudioEngine.
   */
  subscribeAudioState() {
    this.audioEngine.subscribe((snap) => {
      this.playSvg.innerHTML = snap.isPlaying
        ? '<rect x="6" y="4" width="4" height="16" rx="1" /><rect x="14" y="4" width="4" height="16" rx="1" />'
        : '<polygon points="7,4 20,12 7,20" />';
      this.trackLabel.textContent = snap.mode === 'idle' ? 'Ambient Starlight' : snap.title;
      this.submenuAudioDot.classList.toggle('is-live', snap.isPlaying);

      const capBtn = document.getElementById('capture-tab-audio-btn');
      if (capBtn) {
        capBtn.classList.toggle('is-active', snap.hasTabCapture);
        capBtn.textContent = snap.hasTabCapture ? 'Stop Tab FFT' : 'Live Tab Audio FFT';
      }
    });
  }
}
