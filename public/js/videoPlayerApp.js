let ytApiPromise = null;

/**
 * Lazily load the YouTube IFrame Player API once and share the promise.
 */
export function ensureYouTubeApi() {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      resolve(window.YT);
    };

    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

/**
 * Parse a user-entered video or audio URL into a structured media descriptor.
 */
export function parseMediaUrl(rawUrl) {
  const input = (rawUrl || '').trim();
  if (!input) return null;

  let normalized = input;
  if (!/^https?:\/\//i.test(normalized) && !normalized.startsWith('blob:')) {
    normalized = `https://${normalized}`;
  }

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  // YouTube (youtube.com, youtu.be, music.youtube.com, shorts, embed)
  if (
    host === 'youtu.be' ||
    host.endsWith('youtube.com') ||
    host.endsWith('youtube-nocookie.com')
  ) {
    let videoId = parsed.searchParams.get('v');
    if (!videoId && host === 'youtu.be') {
      videoId = parsed.pathname.split('/').filter(Boolean)[0];
    }
    if (!videoId) {
      const parts = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'shorts' || p === 'embed' || p === 'live');
      if (markerIdx !== -1 && parts[markerIdx + 1]) {
        videoId = parts[markerIdx + 1];
      }
    }
    if (videoId) {
      return {
        provider: 'youtube',
        videoId,
        url: normalized,
        title: `YouTube · ${videoId}`,
      };
    }
  }

  // Vimeo
  if (host.endsWith('vimeo.com')) {
    const id = parsed.pathname.split('/').filter(Boolean).pop();
    if (id && /^\d+$/.test(id)) {
      return {
        provider: 'vimeo',
        videoId: id,
        url: normalized,
        embedUrl: `https://player.vimeo.com/video/${id}?autoplay=1`,
        title: `Vimeo · ${id}`,
      };
    }
  }

  // Dailymotion
  if (host.endsWith('dailymotion.com') || host === 'dai.ly') {
    const id = parsed.pathname.split('/').filter(Boolean).pop()?.split('_')[0];
    if (id) {
      return {
        provider: 'iframe',
        url: normalized,
        embedUrl: `https://www.dailymotion.com/embed/video/${id}?autoplay=1`,
        title: `Dailymotion · ${id}`,
      };
    }
  }

  // Direct audio/video files or blob URLs
  if (
    normalized.startsWith('blob:') ||
    /\.(mp4|webm|ogg|ogv|mov|m4v|mp3|wav|m4a|aac|flac)(\?|#|$)/i.test(parsed.pathname)
  ) {
    const isAudio = /\.(mp3|wav|m4a|aac|flac)(\?|#|$)/i.test(parsed.pathname);
    return {
      provider: isAudio ? 'audio' : 'video',
      url: normalized,
      title: decodeURIComponent(parsed.pathname.split('/').pop() || 'Direct Media'),
    };
  }

  return {
    provider: 'generic',
    url: normalized,
    title: host.replace(/^www\./, ''),
  };
}

/**
 * Mount a YouTube YT.Player inside a container and optionally wire it to AudioEngine.
 */
export async function mountYouTubePlayer({
  containerEl,
  videoId,
  title,
  audioEngine,
  syncEnabled = true,
  onSyncInterval,
}) {
  containerEl.innerHTML = '<div class="yt-mount-target"></div>';
  const mountNode = containerEl.firstElementChild;
  mountNode.style.width = '100%';
  mountNode.style.height = '100%';

  const YT = await ensureYouTubeApi();
  let syncTimer = null;

  const player = new YT.Player(mountNode, {
    width: '100%',
    height: '100%',
    videoId,
    playerVars: {
      autoplay: 1,
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
    },
    events: {
      onReady: (ev) => {
        if (!syncEnabled) return;
        const data = ev.target.getVideoData?.();
        const resolvedTitle = data?.title || title || `YouTube · ${videoId}`;
        ev.target.setVolume?.(Math.round(audioEngine.volume * 100));

        audioEngine.attachExternalController(resolvedTitle, {
          play: () => ev.target.playVideo(),
          pause: () => ev.target.pauseVideo(),
          setVolume: (v) => ev.target.setVolume(v),
        });

        syncTimer = setInterval(() => {
          try {
            const pState = ev.target.getPlayerState?.();
            const isPlaying = pState === YT.PlayerState.PLAYING;
            const currentTime = ev.target.getCurrentTime?.() || 0;
            const vData = ev.target.getVideoData?.();
            audioEngine.updateExternalSyncState({
              isPlaying,
              currentTime,
              title: vData?.title || resolvedTitle,
            });
          } catch {
            // player unmounted
          }
        }, 120);

        if (onSyncInterval) onSyncInterval(syncTimer);
      },
      onStateChange: (ev) => {
        if (!syncEnabled) return;
        const isPlaying = ev.data === YT.PlayerState.PLAYING;
        const vData = ev.target.getVideoData?.();
        audioEngine.updateExternalSyncState({
          isPlaying,
          currentTime: ev.target.getCurrentTime?.() || 0,
          title: vData?.title || title,
        });
      },
    },
  });

  return () => {
    if (syncTimer) clearInterval(syncTimer);
    try {
      player.destroy();
    } catch {
      // ignore
    }
  };
}

/**
 * Floating Liquid Glass Video Stage window for linked videos and local media drops.
 */
export class VideoPlayerApp {
  constructor(windowEl, windowManager, audioEngine) {
    this.windowEl = windowEl;
    this.windowManager = windowManager;
    this.audioEngine = audioEngine;

    this.stageEl = document.getElementById('video-stage');
    this.titleEl = document.getElementById('video-window-title');
    this.fftChipEl = document.getElementById('video-fft-chip');

    this.cleanupActive = null;
    this.objectUrl = null;

    this.audioEngine.subscribe((snap) => {
      const labels = {
        idle: 'Standby',
        direct: 'Real FFT',
        demo: 'Synth FFT',
        'tab-capture': 'Live Tab FFT',
        'yt-sync': 'Reactive Sync',
      };
      this.fftChipEl.textContent = labels[snap.mode] || 'Standby';
    });
  }

  /**
   * Tear down active player resources before mounting a new source.
   */
  disposeCurrent() {
    if (this.cleanupActive) {
      this.cleanupActive();
      this.cleanupActive = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  /**
   * Load a remote video/audio URL into the floating Video Player window.
   */
  async loadUrl(rawUrl) {
    const parsed = parseMediaUrl(rawUrl);
    if (!parsed) return false;

    this.disposeCurrent();
    this.windowManager.open('video');
    this.titleEl.textContent = parsed.title;

    if (parsed.provider === 'youtube') {
      this.cleanupActive = await mountYouTubePlayer({
        containerEl: this.stageEl,
        videoId: parsed.videoId,
        title: parsed.title,
        audioEngine: this.audioEngine,
        syncEnabled: true,
      });
      return true;
    }

    if (parsed.provider === 'vimeo' || parsed.provider === 'iframe') {
      this.stageEl.innerHTML = `<iframe src="${parsed.embedUrl}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen title="${parsed.title}"></iframe>`;
      this.audioEngine.attachExternalController(parsed.title, {});
      this.audioEngine.updateExternalSyncState({ isPlaying: true, currentTime: 0, title: parsed.title });
      return true;
    }

    // Direct HTML5 <video> or <audio>
    this.mountHtmlMedia(parsed.url, parsed.title, parsed.provider === 'audio');
    return true;
  }

  /**
   * Load a user-uploaded local video or audio file with full real-time Web Audio FFT.
   */
  loadFile(file) {
    if (!file) return;
    this.disposeCurrent();
    this.windowManager.open('video');

    const objUrl = URL.createObjectURL(file);
    this.objectUrl = objUrl;
    this.titleEl.textContent = file.name;
    this.mountHtmlMedia(objUrl, file.name, file.type.startsWith('audio/'));
  }

  /**
   * Mount HTML5 <video> (or <audio>) element and connect it to AudioEngine AnalyserNode.
   */
  mountHtmlMedia(src, title, isAudioOnly = false) {
    this.stageEl.innerHTML = '';
    const media = document.createElement(isAudioOnly ? 'audio' : 'video');
    media.controls = true;
    media.autoplay = true;
    media.playsInline = true;
    media.crossOrigin = 'anonymous';
    media.src = src;

    if (isAudioOnly) {
      media.style.width = '88%';
    }

    media.addEventListener('error', () => {
      // Retry without crossOrigin if remote server rejects CORS
      if (media.crossOrigin) {
        media.removeAttribute('crossorigin');
        media.src = src;
        media.play().catch(() => {});
      }
    });

    this.stageEl.appendChild(media);
    this.audioEngine.attachMediaElement(media, title);
    media.play().catch(() => {});

    this.cleanupActive = () => {
      try {
        media.pause();
        media.removeAttribute('src');
        media.load();
      } catch {
        // ignore
      }
    };
  }
}
