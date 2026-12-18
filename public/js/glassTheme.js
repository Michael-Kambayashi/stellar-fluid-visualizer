const STORAGE_KEY = 'stellar_glass_theme_v2';

const DEFAULT_THEME = {
  variant: 'frosted',
  frost: 52,
  hue: 220,
  tint: 8,
};

/**
 * Global Frosted & Liquid Glass theme controller.
 * Manages glass variant, frost/clarity, hue, and tint intensity.
 */
export class GlassThemeManager {
  constructor() {
    this.state = this.loadState();
    this.listeners = new Set();
    this.apply();
  }

  /**
   * Load persisted theme settings safely.
   */
  loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_THEME };
      const parsed = JSON.parse(raw);
      return {
        variant: ['frosted', 'liquid', 'fluid', 'obsidian'].includes(parsed.variant)
          ? parsed.variant
          : DEFAULT_THEME.variant,
        frost: Number.isFinite(Number(parsed.frost)) ? Number(parsed.frost) : DEFAULT_THEME.frost,
        hue: Number.isFinite(Number(parsed.hue)) ? Number(parsed.hue) : DEFAULT_THEME.hue,
        tint: Number.isFinite(Number(parsed.tint)) ? Number(parsed.tint) : DEFAULT_THEME.tint,
      };
    } catch {
      return { ...DEFAULT_THEME };
    }
  }

  /**
   * Persist current theme state to localStorage.
   */
  saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // ignore storage quota errors
    }
  }

  /**
   * Apply current theme tokens to <html>.
   */
  apply() {
    const root = document.documentElement;
    root.dataset.glassVariant = this.state.variant;
    root.style.setProperty('--glass-frost', String(this.state.frost));
    root.style.setProperty('--glass-hue', String(this.state.hue));
    root.style.setProperty('--glass-tint', String(this.state.tint));
  }

  /**
   * Update one or more theme properties and notify subscribers.
   */
  update(patch) {
    this.state = { ...this.state, ...patch };
    this.apply();
    this.saveState();
    for (const fn of this.listeners) fn(this.state);
  }

  /**
   * Subscribe to theme changes.
   */
  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  /**
   * Return the active glass hue (0..360).
   */
  getHue() {
    return this.state.hue;
  }
}
