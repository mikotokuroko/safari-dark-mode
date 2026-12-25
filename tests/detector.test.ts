import {beforeEach, describe, expect, it, vi} from 'vitest';
import {detectNativeDark, observeThemeChanges} from '../src/content/detector';
import {createDebouncedTask} from '../src/shared/debounce';

beforeEach(() => {
  document.documentElement.className = '';
  document.documentElement.removeAttribute('style');
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-mode');
  document.head.innerHTML = '';
  document.body.innerHTML = '';
  document.body.removeAttribute('style');
  document.body.removeAttribute('data-theme');
  Object.defineProperty(document, 'elementFromPoint', {configurable: true, value: undefined});
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn()})),
  });
});

describe('native-theme detector', () => {
  const mediaWikiHint = {
    target: 'html',
    match: ['.skin-theme-clientpref-night'],
    matchLight: ['.skin-theme-clientpref-day'],
    noDarkTheme: false,
    systemTheme: false,
  };

  it('recognizes color-scheme metadata', () => {
    document.head.innerHTML = '<meta name="color-scheme" content="dark light">';
    expect(detectNativeDark(document)).toBe(true);
  });

  it.each([
    [
      'class',
      (): void => {
        document.documentElement.classList.add('dark-theme');
      },
    ],
    [
      'attribute',
      (): void => {
        document.documentElement.setAttribute('data-theme', 'DARK');
      },
    ],
  ])('recognizes a common dark %s', (_name, setup) => {
    setup();
    expect(detectNativeDark(document)).toBe(true);
  });

  it('uses matching detector hints and supports no-dark-theme hints', () => {
    document.documentElement.dataset.mode = 'night';
    expect(
      detectNativeDark(document, {
        target: 'html',
        match: ['[data-mode="night"]'],
        noDarkTheme: false,
        systemTheme: false,
      }),
    ).toBe(true);
    document.documentElement.className = 'dark';
    expect(detectNativeDark(document, {target: 'html', match: [], noDarkTheme: true, systemTheme: false})).toBe(false);
  });

  it('uses a matching light preference without reading computed styles', () => {
    document.documentElement.className = 'skin-theme-clientpref-day';
    const readStyle = vi.spyOn(globalThis, 'getComputedStyle');

    expect(detectNativeDark(document, mediaWikiHint, true)).toBe(false);
    expect(readStyle).not.toHaveBeenCalled();
  });

  it('honors explicit dark signals and inline theme overrides over a light preference', () => {
    document.documentElement.className = 'skin-theme-clientpref-day';
    document.body.dataset.theme = 'dark';
    expect(detectNativeDark(document, mediaWikiHint, true)).toBe(true);

    delete document.body.dataset.theme;
    document.documentElement.style.colorScheme = 'dark';
    expect(detectNativeDark(document, mediaWikiHint, true)).toBe(true);
  });

  it('honors the night preference and falls back to CSS for unrecognized preferences', () => {
    document.documentElement.className = 'skin-theme-clientpref-night';
    expect(detectNativeDark(document, mediaWikiHint, true)).toBe(true);

    document.documentElement.className = 'skin-theme-clientpref-os';
    document.head.innerHTML = '<style>html { color-scheme: dark; }</style>';
    expect(detectNativeDark(document, mediaWikiHint, true)).toBe(true);
  });

  it('samples dark backgrounds with light foregrounds', () => {
    document.body.innerHTML = '<main style="background-color:rgb(12, 14, 16);color:rgb(240, 240, 240)">Dark</main>';
    document.documentElement.style.cssText = 'background-color:rgb(12, 14, 16);color:rgb(240, 240, 240)';
    document.body.style.cssText = document.documentElement.style.cssText;
    expect(detectNativeDark(document)).toBe(true);
  });

  it('ignores extension-owned samples', () => {
    document.body.innerHTML =
      '<main data-safari-dark-mode style="background-color:rgb(0,0,0);color:rgb(255,255,255)">Owned</main>';
    document.documentElement.style.cssText = 'background-color:rgb(255,255,255);color:rgb(0,0,0)';
    expect(detectNativeDark(document)).toBe(false);
  });

  it('ignores the extension preload color scheme', () => {
    document.head.innerHTML =
      '<style data-safari-dark-mode="preload">:root{color-scheme:dark;background:#181a1b}</style>';
    document.documentElement.style.cssText = 'color-scheme:dark;background-color:rgb(24,26,27);color:rgb(232,230,227)';
    document.body.style.cssText = 'background-color:rgb(255,255,255);color:rgb(0,0,0)';
    expect(detectNativeDark(document)).toBe(false);
  });

  it('uses visible viewport samples instead of dark off-screen sections', () => {
    document.body.innerHTML = [
      '<article id="promo" style="background-color:rgb(0,0,0);color:rgb(255,255,255)"></article>',
      '<main id="products" style="background-color:rgb(255,255,255);color:rgb(0,0,0)"></main>',
    ].join('');
    const promo = document.getElementById('promo');
    const products = document.getElementById('products');
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn((x: number) => (x < innerWidth / 2 ? promo : products)),
    });
    expect(detectNativeDark(document)).toBe(false);
  });

  it('recognizes a bare dark attribute even before document.body exists', () => {
    const body = document.body;
    body.remove();
    try {
      document.documentElement.setAttribute('dark', '');
      expect(detectNativeDark(document)).toBe(true);
      document.documentElement.setAttribute('dark', 'false');
      expect(detectNativeDark(document)).toBe(false);
    } finally {
      document.documentElement.removeAttribute('dark');
      document.documentElement.append(body);
    }
  });

  it('resolves transparent sample backgrounds from ancestors and tolerates a small light badge', () => {
    const darkSpans = Array.from(
      {length: 15},
      (_, index) => `<span id="muted-${String(index)}" style="color:rgb(136, 136, 136)">Muted ${String(index)}</span>`,
    ).join('');
    document.body.innerHTML = [
      `<div id="shell" style="background-color:rgb(16, 16, 16)">${darkSpans}</div>`,
      '<span id="badge" style="background-color:rgb(255, 255, 255);color:rgb(0, 0, 0)">New</span>',
    ].join('');
    const badge = document.getElementById('badge');
    const lightBadges = Array.from({length: 8}, (_, index) => {
      const el = document.createElement('span');
      el.id = `badge-${String(index)}`;
      el.style.cssText = 'background-color:rgb(255, 255, 255);color:rgb(0, 0, 0)';
      document.body.append(el);
      return el;
    });
    const mutedEls = Array.from({length: 15}, (_, index) => document.getElementById(`muted-${String(index)}`));
    Object.defineProperty(globalThis, 'innerWidth', {configurable: true, value: 1024});
    Object.defineProperty(globalThis, 'innerHeight', {configurable: true, value: 1024});
    let calls = 0;
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn(() => {
        calls += 1;
        return calls === 1 ? badge : (mutedEls[calls - 2] ?? null);
      }),
    });
    expect(detectNativeDark(document)).toBe(true);

    let splitCalls = 0;
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn(() => {
        const index = Math.floor(splitCalls / 2);
        const element = splitCalls % 2 === 0 ? lightBadges[index] : mutedEls[index];
        splitCalls += 1;
        return element ?? null;
      }),
    });
    expect(detectNativeDark(document)).toBe(false);
  });

  it('disables extension styles while sampling to prevent feedback loops', () => {
    document.head.innerHTML = '<style class="darkreader darkreader--sync">body{background:#111;color:#eee}</style>';
    const sheet = document.styleSheets[0];
    expect(sheet).toBeDefined();
    const observedDisabled: boolean[] = [];
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: vi.fn(() => {
        observedDisabled.push(sheet?.disabled ?? false);
        return document.body;
      }),
    });
    detectNativeDark(document);
    expect(observedDisabled.length).toBeGreaterThan(0);
    expect(observedDisabled.every(Boolean)).toBe(true);
    expect(sheet?.disabled).toBe(false);
  });
});

describe('dynamic reevaluation', () => {
  it('ignores title and unrelated metadata updates while observing theme styles and metadata', async () => {
    const callback = vi.fn();
    const observer = observeThemeChanges(document, callback);
    try {
      document.title = 'Updated title';
      const description = document.createElement('meta');
      description.name = 'description';
      document.head.append(description);
      description.content = 'Updated description';
      await Promise.resolve();
      expect(callback).not.toHaveBeenCalled();

      const style = document.createElement('style');
      document.head.append(style);
      await Promise.resolve();
      expect(callback).toHaveBeenCalledTimes(1);

      style.textContent = 'html { color-scheme: dark; }';
      await Promise.resolve();
      expect(callback).toHaveBeenCalledTimes(2);

      description.name = 'color-scheme';
      description.content = 'dark';
      await Promise.resolve();
      expect(callback).toHaveBeenCalledTimes(3);

      description.name = 'description';
      await Promise.resolve();
      expect(callback).toHaveBeenCalledTimes(4);
    } finally {
      observer.disconnect();
    }
  });

  it('observes bare dark and hint-specific attributes', async () => {
    const callback = vi.fn();
    const observer = observeThemeChanges(document, callback, {
      target: 'html',
      match: ['[data-custom-scheme="dark"]'],
      noDarkTheme: false,
      systemTheme: false,
    });
    try {
      document.documentElement.setAttribute('dark', '');
      await Promise.resolve();
      expect(callback).toHaveBeenCalledTimes(1);

      document.documentElement.setAttribute('data-custom-scheme', 'dark');
      await Promise.resolve();
      expect(callback).toHaveBeenCalledTimes(2);
    } finally {
      document.documentElement.removeAttribute('dark');
      document.documentElement.removeAttribute('data-custom-scheme');
      observer.disconnect();
    }
  });

  it('debounces relevant theme mutations', async () => {
    vi.useFakeTimers();
    const callback = vi.fn();
    const task = createDebouncedTask(callback, 180);
    const observer = observeThemeChanges(document, task.schedule);
    document.documentElement.className = 'dark';
    document.documentElement.className = 'dark-theme';
    await vi.advanceTimersByTimeAsync(179);
    expect(callback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(callback).toHaveBeenCalledOnce();
    observer.disconnect();
    vi.useRealTimers();
  });
});
