import { GlassThemeManager } from './glassTheme.js';
import { ThreeStage } from './threeStage.js';
import { AudioEngine } from './audioEngine.js';
import { WindowManager } from './windowManager.js';
import { NotepadApp } from './notepadApp.js';
import { VideoPlayerApp } from './videoPlayerApp.js';
import { MacBrowserApp } from './macBrowserApp.js';
import { IslandBar } from './islandBar.js';
import { ExperimentalEditor } from './experimentalEditor.js';

/**
 * Application bootstrap: initialize theme, String Theory Three.js WebGL2 stage,
 * audio engine, floating windows, and ultra-minimal frosted Island Bar.
 */
document.addEventListener('DOMContentLoaded', () => {
  const theme = new GlassThemeManager();
  const audioEngine = new AudioEngine();

  const threeCanvas = document.getElementById('three-canvas');
  const threeStage = new ThreeStage(threeCanvas, () => theme.getHue());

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

  const experimentalEditor = new ExperimentalEditor({ threeStage });

  new IslandBar({
    theme,
    audioEngine,
    threeStage,
    windowManager,
    videoPlayer,
    experimentalEditor,
  });

  // Main 60fps animation loop
  let lastTs = performance.now();
  function frame(now) {
    const dtSec = Math.max(0.001, (now - lastTs) / 1000);
    lastTs = now;
    const timeSec = now / 1000;

    const audio = audioEngine.sample(timeSec);
    threeStage.render(timeSec, dtSec, audio);
    experimentalEditor.syncOverlayPositions();

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
});
