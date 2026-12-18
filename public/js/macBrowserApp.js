import { mountYouTubePlayer, parseMediaUrl } from './videoPlayerApp.js';

/**
 * Escape untrusted HTML strings before rendering inside template markup.
 */
function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const QUICK_LINKS = [
  { label: 'Space Ambient', action: { type: 'yt-search', query: 'space ambient music deep cosmos' } },
  { label: 'Lofi Beats', action: { type: 'yt-search', query: 'lofi hip hop beats to relax' } },
  { label: 'Synthwave Mix', action: { type: 'yt-search', query: 'chill synthwave music mix' } },
  { label: 'Milky Way', action: { type: 'url', url: 'https://en.wikipedia.org/wiki/Milky_Way' } },
];

/**
 * Minimalist Simulated macOS Glass Browser with single-bar top chrome,
 * conditional multi-tab strip, YouTube search + inline playback, and Reader View.
 */
export class MacBrowserApp {
  constructor(windowEl, windowManager, audioEngine) {
    this.windowEl = windowEl;
    this.windowManager = windowManager;
    this.audioEngine = audioEngine;

    this.tabsRowEl = document.getElementById('browser-tabs-row');
    this.tabsEl = document.getElementById('browser-tabs');
    this.viewportEl = document.getElementById('browser-viewport');
    this.omniboxEl = document.getElementById('browser-omnibox');
    this.syncToggleBtn = document.getElementById('browser-sync-toggle');
    this.tabAudioBtn = document.getElementById('browser-tab-audio-btn');

    this.syncEnabled = true;
    this.searchMode = 'youtube'; // 'youtube' | 'web' | 'url'
    this.cleanupMount = null;

    this.tabs = [];
    this.activeTabId = null;

    this.bindChromeEvents();
    this.createTab();
  }

  /**
   * Create a new browser tab initialized at the Start Page.
   */
  createTab(initialEntry = { type: 'home', title: 'New Tab', displayUrl: 'stellar://start' }) {
    const id = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const tab = {
      id,
      history: [initialEntry],
      historyIndex: 0,
    };
    this.tabs.push(tab);
    this.activeTabId = id;
    this.render();
    return tab;
  }

  /**
   * Return the active tab object.
   */
  getActiveTab() {
    return this.tabs.find((t) => t.id === this.activeTabId) || this.tabs[0];
  }

  /**
   * Return the current history entry of the active tab.
   */
  getCurrentEntry() {
    const tab = this.getActiveTab();
    return tab.history[tab.historyIndex];
  }

  /**
   * Push a new navigation entry onto the active tab's history stack.
   */
  pushEntry(entry) {
    const tab = this.getActiveTab();
    tab.history = tab.history.slice(0, tab.historyIndex + 1);
    tab.history.push(entry);
    tab.historyIndex = tab.history.length - 1;
    this.render();
  }

  /**
   * Bind browser chrome controls.
   */
  bindChromeEvents() {
    document.getElementById('browser-new-tab-btn').addEventListener('click', () => {
      this.createTab();
    });

    document.getElementById('browser-home-btn').addEventListener('click', () => {
      this.pushEntry({ type: 'home', title: 'New Tab', displayUrl: 'stellar://start' });
    });

    document.getElementById('browser-back-btn').addEventListener('click', () => {
      const tab = this.getActiveTab();
      if (tab.historyIndex > 0) {
        tab.historyIndex -= 1;
        this.render();
      }
    });

    document.getElementById('browser-fwd-btn').addEventListener('click', () => {
      const tab = this.getActiveTab();
      if (tab.historyIndex < tab.history.length - 1) {
        tab.historyIndex += 1;
        this.render();
      }
    });

    document.getElementById('browser-omnibox-form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.handleQueryOrUrl(this.omniboxEl.value);
    });

    this.syncToggleBtn.addEventListener('click', () => {
      this.syncEnabled = !this.syncEnabled;
      this.syncToggleBtn.classList.toggle('is-active', this.syncEnabled);
      this.syncToggleBtn.setAttribute('aria-pressed', String(this.syncEnabled));
    });

    this.tabAudioBtn.addEventListener('click', async () => {
      try {
        if (this.audioEngine.captureStream) {
          this.audioEngine.stopTabCapture();
          this.tabAudioBtn.classList.remove('is-active');
        } else {
          await this.audioEngine.startTabCapture();
          this.tabAudioBtn.classList.add('is-active');
        }
      } catch (err) {
        this.showInlineToast(err.message || 'Tab audio capture cancelled.');
      }
    });
  }

  /**
   * Decide whether omnibox input is a URL, YouTube search, or Web search.
   */
  handleQueryOrUrl(rawInput, forcedMode = null) {
    const q = (rawInput || '').trim();
    if (!q) return;

    if (q.toLowerCase().startsWith('yt ')) {
      this.runYouTubeSearch(q.slice(3).trim());
      return;
    }
    if (q.toLowerCase().startsWith('web ')) {
      this.runWebSearch(q.slice(4).trim());
      return;
    }

    const looksLikeUrl =
      /^https?:\/\//i.test(q) ||
      (!q.includes(' ') && /\.[a-z]{2,}(?:\/|$|\?)/i.test(q));

    if (forcedMode === 'url' || looksLikeUrl) {
      const url = /^https?:\/\//i.test(q) ? q : `https://${q}`;
      this.navigateToUrl(url);
      return;
    }

    if (forcedMode === 'web') {
      this.runWebSearch(q);
      return;
    }

    if (forcedMode === 'youtube' || this.searchMode === 'youtube') {
      this.runYouTubeSearch(q);
      return;
    }

    this.runWebSearch(q);
  }

  /**
   * Execute YouTube search via local server endpoint.
   */
  async runYouTubeSearch(query) {
    if (!query) return;
    this.pushEntry({
      type: 'loading',
      title: `YouTube: ${query}`,
      displayUrl: `youtube://search?q=${encodeURIComponent(query)}`,
    });

    try {
      const res = await fetch(`/api/yt-search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      const entry = this.getCurrentEntry();
      if (entry.type !== 'loading') return;

      Object.assign(entry, {
        type: 'yt-results',
        query,
        results: data.results || [],
        blocked: Boolean(data.blocked),
        error: data.error || '',
        title: `YouTube: ${query}`,
      });
      this.render();
    } catch (err) {
      const entry = this.getCurrentEntry();
      Object.assign(entry, {
        type: 'yt-results',
        query,
        results: [],
        error: err.message,
      });
      this.render();
    }
  }

  /**
   * Execute Web search via local server endpoint.
   */
  async runWebSearch(query) {
    if (!query) return;
    this.pushEntry({
      type: 'loading',
      title: `Search: ${query}`,
      displayUrl: `search://web?q=${encodeURIComponent(query)}`,
    });

    try {
      const res = await fetch(`/api/web-search?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      const entry = this.getCurrentEntry();
      if (entry.type !== 'loading') return;

      Object.assign(entry, {
        type: 'web-results',
        query,
        source: data.source || 'web',
        results: data.results || [],
        error: data.error || '',
      });
      this.render();
    } catch (err) {
      const entry = this.getCurrentEntry();
      Object.assign(entry, {
        type: 'web-results',
        query,
        results: [],
        error: err.message,
      });
      this.render();
    }
  }

  /**
   * Navigate to an HTTP/HTTPS URL, embedding media directly or checking iframe/reader view.
   */
  async navigateToUrl(rawUrl, customTitle = '') {
    const parsed = parseMediaUrl(rawUrl);
    if (!parsed) return;

    if (parsed.provider === 'youtube') {
      this.pushEntry({
        type: 'yt-watch',
        videoId: parsed.videoId,
        title: customTitle || parsed.title,
        displayUrl: parsed.url,
        externalUrl: parsed.url,
      });
      return;
    }

    if (parsed.provider === 'vimeo' || parsed.provider === 'iframe') {
      this.pushEntry({
        type: 'embed-iframe',
        embedUrl: parsed.embedUrl,
        title: customTitle || parsed.title,
        displayUrl: parsed.url,
        externalUrl: parsed.url,
      });
      return;
    }

    if (parsed.provider === 'video' || parsed.provider === 'audio') {
      this.pushEntry({
        type: 'html-media',
        mediaUrl: parsed.url,
        isAudio: parsed.provider === 'audio',
        title: customTitle || parsed.title,
        displayUrl: parsed.url,
        externalUrl: parsed.url,
      });
      return;
    }

    this.pushEntry({
      type: 'loading',
      title: parsed.title || parsed.url,
      displayUrl: parsed.url,
      externalUrl: parsed.url,
    });

    try {
      const res = await fetch(`/api/page-preview?url=${encodeURIComponent(parsed.url)}`);
      const data = await res.json();
      const entry = this.getCurrentEntry();
      if (entry.type !== 'loading') return;

      if (data.embeddable) {
        Object.assign(entry, {
          type: 'web-iframe',
          url: data.url || parsed.url,
          title: data.title || parsed.title,
          displayUrl: data.url || parsed.url,
          externalUrl: data.url || parsed.url,
        });
      } else {
        Object.assign(entry, {
          type: 'reader',
          url: data.url || parsed.url,
          title: data.title || parsed.title,
          description: data.description || '',
          paragraphs: data.paragraphs || [],
          links: data.links || [],
          error: data.error || '',
          displayUrl: data.url || parsed.url,
          externalUrl: data.url || parsed.url,
        });
      }
      this.render();
    } catch (err) {
      const entry = this.getCurrentEntry();
      Object.assign(entry, {
        type: 'reader',
        url: parsed.url,
        title: parsed.title,
        paragraphs: [],
        links: [],
        error: err.message,
      });
      this.render();
    }
  }

  /**
   * Show temporary non-blocking notice banner inside the browser viewport.
   */
  showInlineToast(msg) {
    const toast = document.createElement('div');
    toast.className = 'reader-notice';
    toast.style.margin = '12px';
    toast.textContent = msg;
    this.viewportEl.prepend(toast);
    setTimeout(() => toast.remove(), 4200);
  }

  /**
   * Render tab strip (when >1 tab) and current viewport view.
   */
  async render() {
    if (this.cleanupMount) {
      this.cleanupMount();
      this.cleanupMount = null;
    }

    this.renderTabs();
    const entry = this.getCurrentEntry();
    this.omniboxEl.value = entry.displayUrl === 'stellar://start' ? '' : entry.displayUrl || '';

    if (entry.type === 'home') {
      this.renderStartPage();
      return;
    }

    if (entry.type === 'loading') {
      this.viewportEl.innerHTML = `
        <div class="browser-results-wrap">
          <p class="reader-paragraph">Loading ${escapeHtml(entry.displayUrl)}...</p>
        </div>
      `;
      return;
    }

    if (entry.type === 'yt-results') {
      this.renderYouTubeResults(entry);
      return;
    }

    if (entry.type === 'web-results') {
      this.renderWebResults(entry);
      return;
    }

    if (entry.type === 'yt-watch') {
      await this.renderYouTubeWatch(entry);
      return;
    }

    if (entry.type === 'embed-iframe') {
      this.viewportEl.innerHTML = `
        <div class="browser-media-stage">
          <iframe class="browser-media-frame" src="${escapeHtml(entry.embedUrl)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen title="${escapeHtml(entry.title)}"></iframe>
        </div>
      `;
      if (this.syncEnabled) {
        this.audioEngine.attachExternalController(entry.title, {});
        this.audioEngine.updateExternalSyncState({ isPlaying: true, currentTime: 0, title: entry.title });
      }
      return;
    }

    if (entry.type === 'html-media') {
      this.renderHtmlMedia(entry);
      return;
    }

    if (entry.type === 'web-iframe') {
      this.viewportEl.innerHTML = `
        <iframe
          class="browser-iframe"
          src="${escapeHtml(entry.url)}"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          title="${escapeHtml(entry.title)}"
        ></iframe>
      `;
      return;
    }

    if (entry.type === 'reader') {
      this.renderReaderView(entry);
    }
  }

  /**
   * Render browser tab pills only when more than 1 tab exists.
   */
  renderTabs() {
    this.tabsRowEl.classList.toggle('is-hidden', this.tabs.length <= 1);
    this.tabsEl.innerHTML = '';

    for (const tab of this.tabs) {
      const current = tab.history[tab.historyIndex];
      const isActive = tab.id === this.activeTabId;

      const tabEl = document.createElement('div');
      tabEl.className = `browser-tab${isActive ? ' is-active' : ''}`;
      tabEl.setAttribute('role', 'tab');
      tabEl.setAttribute('aria-selected', String(isActive));

      const titleSpan = document.createElement('span');
      titleSpan.className = 'browser-tab-title';
      titleSpan.textContent = current?.title || 'New Tab';
      tabEl.appendChild(titleSpan);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'browser-tab-close';
      closeBtn.setAttribute('aria-label', 'Close tab');
      closeBtn.innerHTML = '&times;';
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.tabs = this.tabs.filter((t) => t.id !== tab.id);
        if (this.activeTabId === tab.id) {
          this.activeTabId = this.tabs[this.tabs.length - 1].id;
        }
        this.render();
      });
      tabEl.appendChild(closeBtn);

      tabEl.addEventListener('click', () => {
        this.activeTabId = tab.id;
        this.render();
      });

      this.tabsEl.appendChild(tabEl);
    }
  }

  /**
   * Render spacious Image-2 inspired minimalist Start Page inside browser tab.
   */
  renderStartPage() {
    const placeholders = {
      youtube: 'Search YouTube music or videos...',
      web: 'Search the web...',
      url: 'Enter URL (e.g. wikipedia.org)',
    };

    this.viewportEl.innerHTML = `
      <div class="browser-start-page">
        <div class="start-topbar">
          <button type="button" class="start-mode-link ${this.searchMode === 'youtube' ? 'is-selected' : ''}" data-start-mode="youtube">YouTube</button>
          <button type="button" class="start-mode-link ${this.searchMode === 'web' ? 'is-selected' : ''}" data-start-mode="web">Web</button>
          <button type="button" class="start-mode-link ${this.searchMode === 'url' ? 'is-selected' : ''}" data-start-mode="url">URL</button>
        </div>

        <div class="start-center-block">
          <h2 class="start-title">
            Glass Browser
            <strong>search &amp; listen.</strong>
          </h2>

          <form id="start-search-form" class="start-search-form">
            <input
              type="text"
              id="start-search-input"
              class="start-search-input"
              placeholder="${placeholders[this.searchMode]}"
            />
            <button type="submit" class="minimal-icon-btn" aria-label="Search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
            </button>
          </form>

          <div class="start-quick-row" id="start-quick-row"></div>
        </div>

        <div></div>
      </div>
    `;

    this.viewportEl.querySelectorAll('[data-start-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.searchMode = btn.dataset.startMode;
        this.renderStartPage();
      });
    });

    document.getElementById('start-search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('start-search-input').value;
      this.handleQueryOrUrl(val, this.searchMode);
    });

    const quickRow = document.getElementById('start-quick-row');
    for (const item of QUICK_LINKS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'start-quick-link';
      btn.textContent = item.label;
      btn.addEventListener('click', () => {
        if (item.action.type === 'yt-search') this.runYouTubeSearch(item.action.query);
        else if (item.action.type === 'web-search') this.runWebSearch(item.action.query);
        else this.navigateToUrl(item.action.url, item.label);
      });
      quickRow.appendChild(btn);
    }
  }

  /**
   * Render YouTube video search result grid.
   */
  renderYouTubeResults(entry) {
    const emptyMsg = entry.blocked
      ? 'YouTube search requested verification from this host. Paste any YouTube URL directly in the address bar above to watch & visualize.'
      : entry.error
        ? `Search unavailable (${escapeHtml(entry.error)}). Paste a YouTube URL in the address bar above.`
        : 'No YouTube videos found for this query.';

    this.viewportEl.innerHTML = `
      <div class="browser-results-wrap">
        <div class="results-header">
          <h3 class="results-title">YouTube: "${escapeHtml(entry.query)}"</h3>
          <button type="button" class="glass-pill-btn" id="yt-switch-web-btn">Search Web</button>
        </div>
        ${
          entry.results.length
            ? '<div class="yt-results-grid" id="yt-results-grid"></div>'
            : `<p class="reader-paragraph">${emptyMsg}</p>`
        }
      </div>
    `;

    document.getElementById('yt-switch-web-btn').addEventListener('click', () => {
      this.runWebSearch(entry.query);
    });

    const grid = document.getElementById('yt-results-grid');
    if (!grid) return;

    for (const item of entry.results) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'yt-card';
      card.innerHTML = `
        <div class="yt-thumb-wrap">
          <img src="${escapeHtml(item.thumbnail)}" alt="" loading="lazy" />
          <span class="yt-duration">${escapeHtml(item.duration || 'VIDEO')}</span>
        </div>
        <div class="yt-meta">
          <span class="yt-video-title">${escapeHtml(item.title)}</span>
          <span class="yt-channel">${escapeHtml(item.channel)}${item.views ? ` · ${escapeHtml(item.views)}` : ''}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        this.pushEntry({
          type: 'yt-watch',
          videoId: item.videoId,
          title: item.title,
          displayUrl: `https://www.youtube.com/watch?v=${item.videoId}`,
          externalUrl: `https://www.youtube.com/watch?v=${item.videoId}`,
        });
      });
      grid.appendChild(card);
    }
  }

  /**
   * Render embedded YouTube player inside the browser tab and sync to AudioEngine.
   */
  async renderYouTubeWatch(entry) {
    this.viewportEl.innerHTML = `
      <div class="browser-media-stage">
        <div class="browser-media-frame" id="browser-yt-container"></div>
        <div class="browser-media-banner">
          <span>${escapeHtml(entry.title)}</span>
          <a class="minimal-icon-btn" href="${escapeHtml(entry.externalUrl)}" target="_blank" rel="noopener noreferrer" title="Open on YouTube" aria-label="Open on YouTube">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M7 17L17 7M7 7h10v10" />
            </svg>
          </a>
        </div>
      </div>
    `;

    const containerEl = document.getElementById('browser-yt-container');
    this.cleanupMount = await mountYouTubePlayer({
      containerEl,
      videoId: entry.videoId,
      title: entry.title,
      audioEngine: this.audioEngine,
      syncEnabled: this.syncEnabled,
    });
  }

  /**
   * Render direct HTML5 <video>/<audio> inside browser tab with real FFT.
   */
  renderHtmlMedia(entry) {
    this.viewportEl.innerHTML = `
      <div class="browser-media-stage">
        <div class="browser-media-frame" id="browser-html-media" style="display:flex;align-items:center;justify-content:center;"></div>
      </div>
    `;
    const mount = document.getElementById('browser-html-media');
    const media = document.createElement(entry.isAudio ? 'audio' : 'video');
    media.controls = true;
    media.autoplay = true;
    media.playsInline = true;
    media.crossOrigin = 'anonymous';
    media.src = entry.mediaUrl;
    media.style.width = '100%';
    media.style.height = entry.isAudio ? 'auto' : '100%';

    media.addEventListener('error', () => {
      if (media.crossOrigin) {
        media.removeAttribute('crossorigin');
        media.src = entry.mediaUrl;
        media.play().catch(() => {});
      }
    });

    mount.appendChild(media);
    if (this.syncEnabled) {
      this.audioEngine.attachMediaElement(media, entry.title);
    }
    media.play().catch(() => {});

    this.cleanupMount = () => {
      try {
        media.pause();
        media.removeAttribute('src');
        media.load();
      } catch {
        // ignore
      }
    };
  }

  /**
   * Render Web search results list.
   */
  renderWebResults(entry) {
    this.viewportEl.innerHTML = `
      <div class="browser-results-wrap">
        <div class="results-header">
          <h3 class="results-title">Web: "${escapeHtml(entry.query)}"</h3>
          <button type="button" class="glass-pill-btn" id="web-switch-yt-btn">Search YouTube</button>
        </div>
        <div class="web-results-list" id="web-results-list"></div>
      </div>
    `;

    document.getElementById('web-switch-yt-btn').addEventListener('click', () => {
      this.runYouTubeSearch(entry.query);
    });

    const list = document.getElementById('web-results-list');
    if (!entry.results.length) {
      list.innerHTML = `<p class="reader-paragraph">No results returned${entry.error ? ` (${escapeHtml(entry.error)})` : ''}.</p>`;
      return;
    }

    for (const item of entry.results) {
      const card = document.createElement('div');
      card.className = 'web-result-card';
      card.innerHTML = `
        <span class="web-result-domain">${escapeHtml(item.domain)}</span>
        <button type="button" class="web-result-link">${escapeHtml(item.title)}</button>
        <p class="web-result-snippet">${escapeHtml(item.snippet)}</p>
      `;
      card.querySelector('.web-result-link').addEventListener('click', () => {
        this.navigateToUrl(item.url, item.title);
      });
      list.appendChild(card);
    }
  }

  /**
   * Render Frosted Glass Reader View when a site disallows iframe embedding.
   */
  renderReaderView(entry) {
    const paragraphsHtml = (entry.paragraphs || [])
      .map((p) => `<p class="reader-paragraph">${escapeHtml(p)}</p>`)
      .join('');

    this.viewportEl.innerHTML = `
      <article class="reader-view">
        <div class="reader-notice">
          <span>Reader View (site blocks iframe embedding)</span>
          <a class="glass-pill-btn" href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">
            Open Original
          </a>
        </div>
        <h2>${escapeHtml(entry.title || entry.url)}</h2>
        ${entry.description ? `<p class="reader-paragraph"><strong>${escapeHtml(entry.description)}</strong></p>` : ''}
        ${paragraphsHtml || `<p class="reader-paragraph">${escapeHtml(entry.error || 'No readable article paragraphs detected on this page.')}</p>`}
        <div class="reader-links" id="reader-links"></div>
      </article>
    `;

    const linksWrap = document.getElementById('reader-links');
    for (const link of entry.links || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'glass-pill-btn';
      btn.textContent = link.label;
      btn.addEventListener('click', () => this.navigateToUrl(link.url, link.label));
      linksWrap.appendChild(btn);
    }
  }
}
