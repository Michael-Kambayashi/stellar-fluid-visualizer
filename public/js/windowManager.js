/**
 * Shared macOS-style floating window manager:
 * handles pointer drag, edge/corner resize, z-index focus, minimize, and maximize.
 */
export class WindowManager {
  constructor() {
    this.windows = new Map();
    this.topZ = 25;
    this.listeners = new Set();
  }

  /**
   * Register a floating window element by ID.
   */
  register(id, el) {
    const entry = {
      id,
      el,
      isOpen: !el.classList.contains('is-hidden'),
      isMinimized: false,
      isMaximized: false,
    };
    this.windows.set(id, entry);
    this.wireWindow(entry);
    this.emit();
  }

  /**
   * Subscribe to window open/focus state updates (for Island Bar indicator dots).
   */
  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.getStates());
    return () => this.listeners.delete(listener);
  }

  /**
   * Return map-like snapshot of registered window states.
   */
  getStates() {
    const out = {};
    for (const [id, entry] of this.windows.entries()) {
      out[id] = {
        isOpen: entry.isOpen,
        isMinimized: entry.isMinimized,
        isMaximized: entry.isMaximized,
      };
    }
    return out;
  }

  /**
   * Notify subscribers of state changes.
   */
  emit() {
    const states = this.getStates();
    for (const fn of this.listeners) fn(states);
  }

  /**
   * Bring a window to the front.
   */
  focus(id) {
    const entry = this.windows.get(id);
    if (!entry) return;
    this.topZ += 1;
    entry.el.style.zIndex = String(this.topZ);
  }

  /**
   * Open and focus a window, clamping it inside the current viewport.
   */
  open(id) {
    const entry = this.windows.get(id);
    if (!entry) return;
    entry.isOpen = true;
    entry.isMinimized = false;
    entry.el.classList.remove('is-hidden');
    this.clampPosition(entry.el);
    this.focus(id);
    this.emit();
  }

  /**
   * Close or minimize a window (hiding it without destroying internal playback/state).
   */
  hide(id, minimized = false) {
    const entry = this.windows.get(id);
    if (!entry) return;
    entry.isOpen = false;
    entry.isMinimized = minimized;
    entry.el.classList.add('is-hidden');
    this.emit();
  }

  /**
   * Toggle open/hidden state for a window.
   */
  toggle(id) {
    const entry = this.windows.get(id);
    if (!entry) return;
    if (entry.isOpen) {
      this.hide(id, true);
    } else {
      this.open(id);
    }
  }

  /**
   * Toggle maximized state above the Island Bar.
   */
  toggleMaximize(id) {
    const entry = this.windows.get(id);
    if (!entry) return;
    entry.isMaximized = !entry.isMaximized;
    entry.el.classList.toggle('is-maximized', entry.isMaximized);
    this.focus(id);
    this.emit();
  }

  /**
   * Clamp window coordinates & dimensions within viewport bounds.
   */
  clampPosition(el) {
    if (el.classList.contains('is-maximized')) return;
    const rect = el.getBoundingClientRect();
    const maxW = Math.max(320, window.innerWidth - 24);
    const maxH = Math.max(240, window.innerHeight - 108);

    const w = Math.min(rect.width || el.offsetWidth, maxW);
    const h = Math.min(rect.height || el.offsetHeight, maxH);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - w - 12));
    const top = Math.max(12, Math.min(rect.top, window.innerHeight - h - 96));

    el.style.width = `${Math.round(w)}px`;
    el.style.height = `${Math.round(h)}px`;
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.style.right = 'auto';
  }

  /**
   * Attach pointer drag, resize, focus, and macOS traffic-light handlers.
   */
  wireWindow(entry) {
    const { id, el } = entry;

    el.addEventListener('pointerdown', () => this.focus(id));

    el.querySelectorAll('[data-win-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.dataset.winAction;
        if (action === 'close') this.hide(id, false);
        else if (action === 'minimize') this.hide(id, true);
        else if (action === 'maximize') this.toggleMaximize(id);
      });
    });

    // Pointer Dragging
    const dragHandles = el.querySelectorAll('.window-drag-handle');
    dragHandles.forEach((handle) => {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (e.target.closest('button, input, textarea, select, a, .browser-tab')) return;
        if (entry.isMaximized) return;

        e.preventDefault();
        this.focus(id);
        const rect = el.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const startLeft = rect.left;
        const startTop = rect.top;

        el.style.left = `${startLeft}px`;
        el.style.top = `${startTop}px`;
        el.style.right = 'auto';

        document.body.classList.add('is-dragging-window');
        handle.setPointerCapture(e.pointerId);

        const onMove = (moveEvent) => {
          const nextLeft = Math.max(
            10,
            Math.min(startLeft + (moveEvent.clientX - startX), window.innerWidth - 120)
          );
          const nextTop = Math.max(
            10,
            Math.min(startTop + (moveEvent.clientY - startY), window.innerHeight - 104)
          );
          el.style.left = `${nextLeft}px`;
          el.style.top = `${nextTop}px`;
        };

        const onUp = () => {
          document.body.classList.remove('is-dragging-window');
          handle.removeEventListener('pointermove', onMove);
          handle.removeEventListener('pointerup', onUp);
          handle.removeEventListener('pointercancel', onUp);
        };

        handle.addEventListener('pointermove', onMove);
        handle.addEventListener('pointerup', onUp);
        handle.addEventListener('pointercancel', onUp);
      });
    });

    // Pointer Resizing
    el.querySelectorAll('.window-resize-handle').forEach((rHandle) => {
      rHandle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || entry.isMaximized) return;
        e.preventDefault();
        e.stopPropagation();
        this.focus(id);

        const mode = rHandle.dataset.resize;
        const rect = el.getBoundingClientRect();
        const startX = e.clientX;
        const startY = e.clientY;
        const startW = rect.width;
        const startH = rect.height;

        document.body.classList.add('is-dragging-window');
        rHandle.setPointerCapture(e.pointerId);

        const onMove = (moveEvent) => {
          if (mode === 'se' || mode === 'e') {
            const nextW = Math.max(
              300,
              Math.min(startW + (moveEvent.clientX - startX), window.innerWidth - rect.left - 12)
            );
            el.style.width = `${nextW}px`;
          }
          if (mode === 'se' || mode === 's') {
            const nextH = Math.max(
              220,
              Math.min(startH + (moveEvent.clientY - startY), window.innerHeight - rect.top - 96)
            );
            el.style.height = `${nextH}px`;
          }
        };

        const onUp = () => {
          document.body.classList.remove('is-dragging-window');
          rHandle.removeEventListener('pointermove', onMove);
          rHandle.removeEventListener('pointerup', onUp);
          rHandle.removeEventListener('pointercancel', onUp);
        };

        rHandle.addEventListener('pointermove', onMove);
        rHandle.addEventListener('pointerup', onUp);
        rHandle.addEventListener('pointercancel', onUp);
      });
    });

    window.addEventListener('resize', () => {
      if (entry.isOpen) this.clampPosition(el);
    });
  }
}
