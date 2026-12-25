const DARK_ATTRIBUTE_VALUES = new Set(['dark', 'night', 'black']);
const THEME_ATTRIBUTES = [
  'dark',
  'data-theme',
  'data-color-mode',
  'data-color-scheme',
  'data-color-theme',
  'data-bs-theme',
  'data-scheme',
  'data-darkmode',
  'theme',
  'theme-mode',
  'color-mode',
];
const HEAD_THEME_ELEMENTS = 'style, link, base, meta[name="color-scheme"]';

export interface DetectorHint {
  readonly target: string;
  readonly match: readonly string[];
  readonly matchLight?: readonly string[];
  readonly noDarkTheme: boolean;
  readonly systemTheme: boolean;
}

function parseRgb(color: string): readonly [number, number, number, number] | undefined {
  const match = color.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)(?:\D+(\d*(?:\.\d+)?))?\s*\)$/i,
  );
  if (match === null) {
    return undefined;
  }
  return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
}

function lightness(color: readonly [number, number, number, number]): number {
  const linear = color.slice(0, 3).map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0);
}

function explicitDarkSignal(documentValue: Document, systemDark?: boolean): boolean {
  const meta = documentValue.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  const content = meta?.content.toLowerCase().trim() ?? '';
  if (
    content === 'dark' ||
    (content.includes('dark') && (systemDark ?? matchMedia('(prefers-color-scheme: dark)').matches))
  ) {
    return true;
  }
  const body = documentValue.body as HTMLElement | null;
  const targets = body === null ? [documentValue.documentElement] : [documentValue.documentElement, body];
  for (const element of targets) {
    if (
      [...element.classList].some((name) => /^(dark|dark-mode|dark-theme|theme-dark|night)$/.test(name.toLowerCase()))
    ) {
      return true;
    }
    if (element.hasAttribute('dark') && element.getAttribute('dark')?.toLowerCase().trim() !== 'false') {
      return true;
    }
    for (const attribute of THEME_ATTRIBUTES) {
      if (attribute === 'dark') {
        continue;
      }
      const value = element.getAttribute(attribute)?.toLowerCase().trim();
      if (value !== undefined && DARK_ATTRIBUTE_VALUES.has(value)) {
        return true;
      }
    }
  }
  return false;
}

function computedDarkSignal(documentValue: Document): boolean {
  const rootStyle = getComputedStyle(documentValue.documentElement);
  const preloadActive = documentValue.querySelector('[data-safari-dark-mode="preload"]') !== null;
  return (!preloadActive && rootStyle.colorScheme === 'dark') || rootStyle.filter.includes('invert(1)');
}

function hintMatches(documentValue: Document, hint: DetectorHint, systemDark?: boolean): boolean | undefined {
  if (hint.noDarkTheme) {
    return false;
  }
  if (hint.systemTheme && (systemDark ?? matchMedia('(prefers-color-scheme: dark)').matches)) {
    return true;
  }
  const target = documentValue.querySelector(hint.target);
  if (target === null) {
    return undefined;
  }
  if (hint.match.some((selector) => target.matches(selector))) {
    return true;
  }
  const body = documentValue.body as HTMLElement | null;
  if (
    hint.matchLight?.some((selector) => target.matches(selector)) &&
    !documentValue.documentElement.hasAttribute('style') &&
    body?.hasAttribute('style') !== true
  ) {
    return explicitDarkSignal(documentValue, systemDark);
  }
  return undefined;
}

function withExtensionStylesDisabled<T>(documentValue: Document, task: () => T): T {
  const elements = documentValue.querySelectorAll<HTMLStyleElement | HTMLLinkElement>(
    'style[class*="darkreader"], link[class*="darkreader"], style[data-safari-dark-mode]',
  );
  const elementSheets = Array.from(elements)
    .map((element) => element.sheet)
    .filter((sheet): sheet is CSSStyleSheet => sheet !== null);
  const adoptedStyleSheets = (documentValue as {adoptedStyleSheets?: CSSStyleSheet[]}).adoptedStyleSheets;
  const adoptedSheets = Array.from(adoptedStyleSheets ?? []).filter((sheet) => {
    try {
      const rule = sheet.cssRules.item(0);
      return rule instanceof CSSStyleRule && rule.selectorText.startsWith('#__darkreader');
    } catch {
      return false;
    }
  });
  const sheets = [...new Set([...elementSheets, ...adoptedSheets])];
  const states = sheets.map((sheet) => sheet.disabled);
  sheets.forEach((sheet) => {
    sheet.disabled = true;
  });
  try {
    return task();
  } finally {
    sheets.forEach((sheet, index) => {
      sheet.disabled = states[index] ?? false;
    });
  }
}

function getVisibleSamples(documentValue: Document): readonly Element[] {
  if (typeof documentValue.elementFromPoint !== 'function' || documentValue.defaultView === null) {
    return [documentValue.documentElement, documentValue.body];
  }
  const width = Math.max(1, documentValue.defaultView.innerWidth);
  const height = Math.max(1, documentValue.defaultView.innerHeight);
  const columns = Math.min(4, Math.max(1, Math.ceil(width / 256)));
  const rows = Math.min(4, Math.max(1, Math.ceil(height / 256)));
  const samples = new Set<Element>();
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const element = documentValue.elementFromPoint(((column + 0.5) * width) / columns, ((row + 0.5) * height) / rows);
      if (element !== null && element.tagName !== 'IMG') {
        samples.add(element);
      }
    }
  }
  return samples.size === 0 ? [documentValue.documentElement, documentValue.body] : [...samples];
}

function resolveEffectiveBackground(element: Element): readonly [number, number, number, number] | undefined {
  let current: Element | null = element;
  while (current !== null) {
    if (current.closest('[data-safari-dark-mode], [class*="darkreader"]') !== null) {
      return undefined;
    }
    const background = parseRgb(getComputedStyle(current).backgroundColor);
    if (background !== undefined && background[3] >= 0.5) {
      return background;
    }
    current = current.parentElement;
  }
  return undefined;
}

function detectFromVisibleColors(documentValue: Document): boolean {
  if ((documentValue.body as HTMLElement | null) === null) {
    return false;
  }
  let darkSamples = 0;
  let lightSamples = 0;
  for (const element of getVisibleSamples(documentValue)) {
    if (element.closest('[data-safari-dark-mode], [class*="darkreader"]') !== null) {
      continue;
    }
    const background = resolveEffectiveBackground(element);
    const foreground = parseRgb(getComputedStyle(element).color);
    if (background !== undefined) {
      const backgroundLightness = lightness(background);
      if (backgroundLightness > 0.55) {
        lightSamples += 1;
      } else if (backgroundLightness < 0.25 && (foreground === undefined || lightness(foreground) > 0.15)) {
        darkSamples += 1;
      }
    } else if (foreground !== undefined) {
      if (lightness(foreground) < 0.4) {
        lightSamples += 1;
      } else {
        darkSamples += 1;
      }
    }
  }
  return darkSamples > 0 && darkSamples >= 3 * lightSamples;
}

export function detectNativeDark(documentValue: Document, hint?: DetectorHint, systemDark?: boolean): boolean {
  if (hint !== undefined) {
    const result = hintMatches(documentValue, hint, systemDark);
    if (result !== undefined) {
      return result;
    }
  }
  if (explicitDarkSignal(documentValue, systemDark)) {
    return true;
  }
  return withExtensionStylesDisabled(
    documentValue,
    () => computedDarkSignal(documentValue) || detectFromVisibleColors(documentValue),
  );
}

function hintAttributes(hint?: DetectorHint): readonly string[] {
  const attributes = new Set<string>(['class', 'style', ...THEME_ATTRIBUTES]);
  for (const selector of [...(hint?.match ?? []), ...(hint?.matchLight ?? [])]) {
    for (const match of selector.matchAll(/\[([a-zA-Z0-9_-]+)/g)) {
      if (match[1] !== undefined) {
        attributes.add(match[1]);
      }
    }
  }
  return [...attributes];
}

export function observeThemeChanges(
  documentValue: Document,
  callback: () => void,
  hint?: DetectorHint,
): MutationObserver {
  const attributeFilter = hintAttributes(hint);
  const customTargetSelector =
    hint?.target !== undefined &&
    hint.target !== 'html' &&
    hint.target !== 'body' &&
    !hint.target.startsWith('link')
      ? hint.target
      : undefined;
  const isExtensionOwned = (node: Node): boolean => {
    const element = node instanceof Element ? node : node.parentElement;
    return (element?.closest('[data-safari-dark-mode], .darkreader, [class^="darkreader--"]') ?? null) !== null;
  };
  let observedBody: HTMLElement | null = null;
  let observedHead: HTMLHeadElement | null = null;
  let observedHintTarget: Element | null = null;

  const isThemeNode = (node: Node): boolean =>
    node instanceof Element && (node.matches(HEAD_THEME_ELEMENTS) || node.querySelector(HEAD_THEME_ELEMENTS) !== null);

  const observer = new MutationObserver((mutations) => {
    attachSecondaryTargets();
    const relevant = mutations.some((mutation) => {
      if (isExtensionOwned(mutation.target)) {
        return false;
      }
      const target = mutation.target;
      const inHead = observedHead?.contains(target) === true;
      if (mutation.type === 'attributes') {
        return (
          !inHead ||
          (target instanceof Element &&
            (target.matches(HEAD_THEME_ELEMENTS) ||
              (target.tagName === 'META' && mutation.attributeName === 'name' && mutation.oldValue === 'color-scheme')))
        );
      }
      if (inHead && target instanceof Element && target.matches('style')) {
        return true;
      }
      return [...mutation.addedNodes, ...mutation.removedNodes].some(
        (node) => !isExtensionOwned(node) && (!inHead || isThemeNode(node)),
      );
    });
    if (relevant) {
      callback();
    }
  });

  const attachSecondaryTargets = (): void => {
    const body = documentValue.body as HTMLElement | null;
    if (body !== null && body !== observedBody) {
      observedBody = body;
      observer.observe(observedBody, {
        attributes: true,
        attributeFilter: [...attributeFilter],
      });
    }
    const head = documentValue.head as HTMLHeadElement | null;
    if (head !== null && head !== observedHead) {
      observedHead = head;
      observer.observe(observedHead, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeOldValue: true,
        attributeFilter: ['content', 'name', 'href', 'rel', 'media', 'disabled'],
      });
    }
    if (customTargetSelector !== undefined) {
      const target = documentValue.querySelector(customTargetSelector);
      if (target !== null && target !== observedHintTarget && target !== observedBody && target !== observedHead) {
        observedHintTarget = target;
        observer.observe(observedHintTarget, {
          attributes: true,
          attributeFilter: [...attributeFilter],
        });
      }
    }
  };

  observer.observe(documentValue.documentElement, {
    childList: true,
    attributes: true,
    attributeFilter: [...attributeFilter],
  });
  attachSecondaryTargets();
  return observer;
}
