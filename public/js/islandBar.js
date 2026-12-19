/**
 * Ultra-Minimal Bottom-Middle Frosted Island Bar & Tabbed Submenu Controller.
 */
export class IslandBar {
  constructor({
    theme,
    audioEngine,
    threeStage,
    windowManager,
    videoPlayer,
    experimentalEditor,
  }) {
    this.theme = theme;
    this.audioEngine = audioEngine;
    this.threeStage = threeStage;
    this.windowManager = windowManager;
    this.videoPlayer = videoPlayer;
    this.experimentalEditor = experimentalEditor;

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
   * Wire String Theory Visualizer tab controls.
   */
  bindVisualizerTab() {
    const driftRow = document.getElementById('viz-drift-row');

    document.querySelectorAll('[data-camera-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.cameraMode;
        document.querySelectorAll('[data-camera-mode]').forEach((b) => {
          b.classList.toggle('is-selected', b === btn);
        });
        if (driftRow) {
          driftRow.style.display = mode === 'static' ? 'none' : '';
        }
        this.threeStage.setCameraMode(mode);
      });
    });

    const wavesSlider = document.getElementById('viz-waves-slider');
    const wavesVal = document.getElementById('viz-waves-val');
    wavesSlider.addEventListener('input', () => {
      wavesVal.textContent = wavesSlider.value;
      this.threeStage.setParams({ waveCount: Number(wavesSlider.value) });
    });

    const reactSlider = document.getElementById('viz-reactivity-slider');
    const reactVal = document.getElementById('viz-reactivity-val');
    reactSlider.addEventListener('input', () => {
      reactVal.textContent = `${reactSlider.value}%`;
      this.threeStage.setParams({ reactivity: Number(reactSlider.value) / 100 });
    });

    const flowSlider = document.getElementById('viz-flow-slider');
    const flowVal = document.getElementById('viz-flow-val');
    flowSlider.addEventListener('input', () => {
      flowVal.textContent = `${flowSlider.value}%`;
      this.threeStage.setParams({ flowSpeed: Number(flowSlider.value) / 100 });
    });

    const bloomSlider = document.getElementById('viz-bloom-slider');
    const bloomVal = document.getElementById('viz-bloom-val');
    bloomSlider.addEventListener('input', () => {
      bloomVal.textContent = `${bloomSlider.value}%`;
      this.threeStage.setParams({ bloom: Number(bloomSlider.value) / 100 });
    });

    const driftSlider = document.getElementById('viz-drift-slider');
    const driftVal = document.getElementById('viz-drift-val');
    driftSlider.addEventListener('input', () => {
      driftVal.textContent = `${driftSlider.value}%`;
      this.threeStage.setParams({ cameraDrift: Number(driftSlider.value) / 100 });
    });

    document.getElementById('viz-sync-hue-toggle').addEventListener('change', (e) => {
      this.threeStage.setParams({ syncHue: e.target.checked });
    });

    const expBtn = document.getElementById('viz-experimental-btn');
    if (expBtn && this.experimentalEditor) {
      expBtn.addEventListener('click', () => {
        const willOpen = !this.experimentalEditor.isOpen;
        this.experimentalEditor.setOpen(willOpen);
        if (willOpen) {
          this.setSubmenuOpen(false);
        }
      });
      this.experimentalEditor.subscribe((isOpen) => {
        expBtn.classList.toggle('is-selected', isOpen);
        expBtn.setAttribute('aria-pressed', String(isOpen));
      });
    }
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
      this.trackLabel.textContent = snap.mode === 'idle' ? 'Ambient Void' : snap.title;
      this.submenuAudioDot.classList.toggle('is-live', snap.isPlaying);

      const capBtn = document.getElementById('capture-tab-audio-btn');
      if (capBtn) {
        capBtn.classList.toggle('is-active', snap.hasTabCapture);
        capBtn.textContent = snap.hasTabCapture ? 'Stop Tab FFT' : 'Live Tab Audio FFT';
      }
    });
  }
}
