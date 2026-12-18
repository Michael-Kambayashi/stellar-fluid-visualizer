# Stellar Fluid — Galaxy Audio Graphic Visualizer

A zero-dependency web app featuring a photorealistic Milky Way background, dual audio-reactive visualizers, a minimal frosted glass Island Bar, a draggable Liquid Glass Notepad, and a Simulated macOS Browser.

## Features

- **Dual Audio Visualizers**
  - **Fluid Stars**: ~3,400 twinkling micro-stars driven by shallow-water waves, curl turbulence, pointer ripples, and diffraction starburst flares across *Stream*, *Vortex*, and *Aurora* formations.
  - **Flux Waves**: 44-slice 3D receding topographic waveform with downward flux valleys, a glowing trough photon beam + anamorphic flare, and a `FLUX / TIME` axis.
- **Audio & Video Linking**
  - Play YouTube, Vimeo, Dailymotion, or direct `.mp4` / `.webm` / `.mp3` links, upload local media files, capture live browser tab audio (`getDisplayMedia`) for real-time FFT, or use built-in Web Audio synth tracks (*Nebula Drift* & *Starlight Pulse*).
- **Frosted & Liquid Glass UI**
  - Minimalist bottom-middle Island Bar with a tabbed popup submenu (`Visualizer`, `Audio`, `Glass`) offering *Frosted Clear*, *Liquid Glass*, *Fluid Caustic*, and *Obsidian* variants plus **Frost / Clarity**, **Hue**, and **Tint** sliders.
- **Floating Workspace Apps**
  - **Liquid Notepad**: Draggable, resizable frosted window with multi-note tabs, font sizing, copy, `.txt` export, and `localStorage` persistence.
  - **Simulated macOS Browser**: Draggable, resizable browser with YouTube search, web search, inline YouTube playback synced to the visualizer, and Reader View fallback.

## Running Locally

Requires **Node.js 22+** (no `npm install` needed).

```sh
npm start
```

Then open **`http://localhost:4173`**.
