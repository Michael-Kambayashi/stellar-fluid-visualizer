const STORAGE_KEY = 'stellar_notepad_v1';

/**
 * Minimalist Frosted Glass Notepad with titlebar inline title,
 * dropdown multi-note switcher, auto-save, font sizing, and .txt export.
 */
export class NotepadApp {
  constructor(windowEl, windowManager) {
    this.windowEl = windowEl;
    this.windowManager = windowManager;

    this.tabsEl = document.getElementById('notepad-tabs');
    this.titleInput = document.getElementById('notepad-title-input');
    this.textarea = document.getElementById('notepad-textarea');
    this.statsEl = document.getElementById('notepad-stats');
    this.savedEl = document.getElementById('notepad-saved-state');
    this.moreBtn = document.getElementById('notepad-more-btn');
    this.dropdownEl = document.getElementById('notepad-dropdown');

    this.state = this.loadState();
    this.bindEvents();
    this.render();
  }

  /**
   * Load persisted notes or create a default welcome note.
   */
  loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.notes) && parsed.notes.length > 0) {
          return {
            notes: parsed.notes,
            activeId: parsed.activeId || parsed.notes[0].id,
            fontSize: Number(parsed.fontSize) || 14,
          };
        }
      }
    } catch {
      // ignore malformed storage
    }

    const initialId = `note_${Date.now()}`;
    return {
      notes: [
        {
          id: initialId,
          title: 'Cosmic Notes',
          content: '',
        },
      ],
      activeId: initialId,
      fontSize: 14,
    };
  }

  /**
   * Persist notes to localStorage.
   */
  saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      this.savedEl.textContent = 'Saved';
    } catch {
      this.savedEl.textContent = 'Local';
    }
  }

  /**
   * Return currently active note object.
   */
  getActiveNote() {
    return (
      this.state.notes.find((n) => n.id === this.state.activeId) || this.state.notes[0]
    );
  }

  /**
   * Close the notes options dropdown.
   */
  closeDropdown() {
    this.dropdownEl.classList.add('is-hidden');
    this.moreBtn.setAttribute('aria-expanded', 'false');
  }

  /**
   * Bind UI buttons, dropdown menu, and editor input events.
   */
  bindEvents() {
    document.getElementById('notepad-new-btn').addEventListener('click', () => {
      const id = `note_${Date.now()}`;
      this.state.notes.push({
        id,
        title: `Note ${this.state.notes.length + 1}`,
        content: '',
      });
      this.state.activeId = id;
      this.saveState();
      this.render();
      this.closeDropdown();
      this.textarea.focus();
    });

    this.moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = this.dropdownEl.classList.contains('is-hidden');
      this.dropdownEl.classList.toggle('is-hidden', !willOpen);
      this.moreBtn.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('pointerdown', (e) => {
      if (!e.target.closest('.notepad-menu-anchor')) {
        this.closeDropdown();
      }
    });

    this.titleInput.addEventListener('input', () => {
      const note = this.getActiveNote();
      note.title = this.titleInput.value || 'Untitled Note';
      this.saveState();
      this.renderTabs();
    });

    this.textarea.addEventListener('input', () => {
      const note = this.getActiveNote();
      note.content = this.textarea.value;
      this.updateStats(note.content);
      this.saveState();
    });

    document.getElementById('notepad-font-inc').addEventListener('click', () => {
      this.state.fontSize = Math.min(22, this.state.fontSize + 1);
      this.textarea.style.fontSize = `${this.state.fontSize}px`;
      this.saveState();
    });

    document.getElementById('notepad-font-dec').addEventListener('click', () => {
      this.state.fontSize = Math.max(12, this.state.fontSize - 1);
      this.textarea.style.fontSize = `${this.state.fontSize}px`;
      this.saveState();
    });

    document.getElementById('notepad-copy-btn').addEventListener('click', async () => {
      const note = this.getActiveNote();
      try {
        await navigator.clipboard.writeText(note.content);
        this.savedEl.textContent = 'Copied';
        setTimeout(() => (this.savedEl.textContent = 'Saved'), 1500);
      } catch {
        this.textarea.select();
      }
      this.closeDropdown();
    });

    document.getElementById('notepad-export-btn').addEventListener('click', () => {
      const note = this.getActiveNote();
      const blob = new Blob([note.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(note.title || 'note').replace(/[^a-z0-9_-]+/gi, '_')}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      this.closeDropdown();
    });

    document.getElementById('notepad-delete-btn').addEventListener('click', () => {
      if (this.state.notes.length <= 1) {
        this.state.notes[0].content = '';
        this.state.notes[0].title = 'Untitled Note';
      } else {
        this.state.notes = this.state.notes.filter((n) => n.id !== this.state.activeId);
        this.state.activeId = this.state.notes[0].id;
      }
      this.saveState();
      this.render();
      this.closeDropdown();
    });
  }

  /**
   * Update word count readout.
   */
  updateStats(text) {
    const trimmed = text.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    this.statsEl.textContent = `${words} word${words === 1 ? '' : 's'}`;
  }

  /**
   * Render note switcher items inside dropdown.
   */
  renderTabs() {
    this.tabsEl.innerHTML = '';
    for (const note of this.state.notes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `notepad-tab${note.id === this.state.activeId ? ' is-active' : ''}`;
      btn.textContent = note.title || 'Untitled Note';
      btn.addEventListener('click', () => {
        this.state.activeId = note.id;
        this.saveState();
        this.render();
        this.closeDropdown();
      });
      this.tabsEl.appendChild(btn);
    }
  }

  /**
   * Render full notepad UI for active note.
   */
  render() {
    const note = this.getActiveNote();
    this.renderTabs();
    this.titleInput.value = note.title;
    this.textarea.value = note.content;
    this.textarea.style.fontSize = `${this.state.fontSize}px`;
    this.updateStats(note.content);
  }
}
