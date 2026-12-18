import { GlassThemeManager } from './glassTheme.js';
import { GalaxyBackground } from './galaxyBackground.js';
import { FluidStarVisualizer } from './fluidStarVisualizer.js';
import { FluxWaveVisualizer } from './fluxWaveVisualizer.js';
import { AudioEngine } from './audioEngine.js';
import { WindowManager } from './windowManager.js';
import { NotepadApp } from './notepadApp.js';
import { VideoPlayerApp } from './videoPlayerApp.js';
import { MacBrowserApp } from './macBrowserApp.js';
import { IslandBar } from './islandBar.js';

/**
 * Application bootstrap: initialize theme, photographic galaxy background,
 * dual visualizers (Fluid Stars + 3D Flux Waves), audio engine, floating windows,
 * and ultra-minimal frosted Island Bar.
 */
document.addEventListener('DOMContentLoaded', () => {
  const theme = new GlassThemeManager();
  const audioEngine = new AudioEngine();

  const vizCanvas = document.getElementById('visualizer-canvas');
  const galaxyBg = new GalaxyBackground(document.getElementById('galaxy-bg-canvas'));
  const starVisualizer = new FluidStarVisualizer(vizCanvas, () => theme.getHue());
  const fluxVisualizer = new FluxWaveVisualizer(vizCanvas, () => theme.getHue());

  let activeVisualizerMode = 'stars'; // 'stars' | 'flux'

  window.addEventListener('resize', () => {
    fluxVisualizer.resize();
  });

  const windowManager = new WindowManager();
  windowManager.register('notepad', document.getElementById('notepad-window'));
  windowManager.register('browser', document.getElementById('browser-window'));
  windowManager.register('video', document.getElementById('video-window'));

  new NotepadApp(document.getElementById('notepad-window'), windowManager);
  const videoPlayer = new VideoPlayerApp(
    document.getElementById('video-window'),
    windowManager,
    audioEngine
  );
  new MacBrowserApp(document.getElementById('browser-window'), windowManager, audioEngine);

  new IslandBar({
    theme,
    audioEngine,
    starVisualizer,
    fluxVisualizer,
    windowManager,
    videoPlayer,
    onVisualizerModeChange: (mode) => {
      activeVisualizerMode = mode;
    },
  });

  // Main 60fps animation loop
  let lastTs = performance.now();
  function frame(now) {
    const dtSec = Math.max(0.001, (now - lastTs) / 1000);
    lastTs = now;
    const timeSec = now / 1000;

    const audio = audioEngine.sample(timeSec);
    galaxyBg.render(timeSec, audio.energy);

    if (activeVisualizerMode === 'flux') {
      fluxVisualizer.render(timeSec, dtSec, audio);
    } else {
      starVisualizer.render(timeSec, dtSec, audio);
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
});
