# Stellar Fluid — String Theory Audio Graphic Visualizer

A real-time Three.js WebGL2 audio visualizer inspired by *String Theory*, paired with a minimal frosted glass Island Bar, a draggable Liquid Glass Notepad, and a Simulated macOS Browser.

> **Visualization Breakdown PDF:** See [`docs/VISUALIZATION_GUIDE.pdf`](docs/VISUALIZATION_GUIDE.pdf) for an annotated spatial diagram, exact Web Audio FFT frequency bands, live screenshots of every mode, and the 5-layer WebGL2 rendering pipeline.

## Visualizer Architecture (`String Theory`)

The visualizer renders pure horizontal contour strings (zero vertical Y-axis connector lines) spanning edge-to-edge across widescreen viewports (`WIDTH_SPAN = 64`, `160 × 240` frozen history buffer):

- **Left Side — 3 Independently Reactive Musical Quadrants**
  - **Inner (`Q1`) — High-Synth & Treble Peaks:** Sharp concave-sided spire driven by `highSynth` (1.7–6.0 kHz), `airSpark`, `midVocal`, and high FFT bins (`spec[62..100]`).
  - **Mid (`Q2`) — Vocals & Sound Contours:** Sculpted double-crested ridge driven by `midVocal` (420 Hz–1.7 kHz), `lowMid`, live time-domain `waveform`, and mid FFT bins (`spec[24..58]`).
  - **Outer (`Q3`) — Warm Lows & Pad Swells:** Broad rolling swell continuing off the far-left wing, driven by `lowMid` (140–420 Hz), `subKick`, and low FFT bins (`spec[2..22]`).
- **Center — Smooth Canyon Corridor:** Calm low valley path separating the left melodic/sound quadrants from right-side beats and framing a dark V-gap between the diagonal light shafts.
- **Right Side — Beats, Kicks & Percussion:** Crisp jagged multi-harmonic spikes and outer wing crests driven by `kickHit` and `snareHit` onset transients, `subKick` (0–140 Hz), and `airSpark` (6.0–15.0 kHz).
- **Camera Modes**
  - **Moving:** Blazing 60fps live horizon equalizer ridge while frozen terrain slices peel off and dim steeply into dark shadowed slate-teal hills beneath a level, rock-steady horizon (zero roll, bob, or mouse wobble).
  - **Static:** Locked eye-level horizon showing ~6–10 crisp nested echo contours behind the live crest, visible slate-cyan fog, curling dark ink wisps, and broad diagonal general-shape god rays.
- **Dark-Void Illumination:** The background rests near pitch black (`#000102`) when idle and smoothly illuminates with volumetric atmospheric fog and macro-silhouette diagonal god rays once music plays.
- **Controls (`Visualizer` tab):** `Camera Mode` (`Moving` / `Static`), `Waves` (`24–220`), `Reactivity`, `Speed`, `Light / Rays`, `Camera Drift`, and `Sync accent with Glass Hue`.

## Audio & Video Linking

- Play direct `.mp4` / `.webm` / `.mp3` links, upload local media files, capture live browser tab audio (`getDisplayMedia`) for real-time FFT, link YouTube/Vimeo embeds, or play built-in Web Audio real-FFT synth tracks (*Nebula Drift* & *Starlight Pulse*).

## Frosted Glass UI & Floating Workspace Apps

- **Minimalist Island Bar:** Bottom-middle frosted dock containing only **Notepad**, **Browser**, and the tabbed popup submenu (`Visualizer`, `Audio`, `Glass`) with *Frosted Clear*, *Liquid Glass*, *Fluid Caustic*, and *Obsidian* variants plus **Frost / Clarity**, **Hue**, and **Tint** sliders.
- **Liquid Glass Notepad:** Draggable, resizable window with multi-note tabs, font sizing, copy, `.txt` export, and `localStorage` persistence.
- **Simulated macOS Browser:** Draggable, resizable browser with YouTube search, web search, inline YouTube playback synced to the visualizer, and Reader View fallback.

## Running Locally

Requires **Node.js 22+**.

```sh
npm install
npm start
```

Then open **`http://localhost:4173`**.
