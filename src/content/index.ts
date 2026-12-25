import type {PageState, PageStatus, SettingsChangedMessage, SettingsV1} from '../shared/contracts';
import {createDebouncedTask} from '../shared/debounce';
import {decidePolicy} from '../shared/policy';
import {SETTINGS_STORAGE_KEY, validateSettings} from '../shared/settings';
import {detectNativeDark, observeThemeChanges} from './detector';
import type {DetectorHint} from './detector';
import {disableEngine, enableEngine} from './engine';
import {getDetectorHint} from './upstream-config';
import {sendRuntimeMessage, storageGet} from '../shared/webextension';

const PRELOAD_ID = 'safari-dark-mode-preload';
const hostname = location.hostname.toLowerCase();
const systemColorScheme = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : undefined;
let settings: SettingsV1 | undefined;
let status: PageStatus | undefined;
let detectorHint: DetectorHint | null | undefined;
let detectorHintHref = '';
let themeObserver: MutationObserver | undefined;
let observedHint: DetectorHint | undefined;

function installPreload(): void {
  if (document.getElementById(PRELOAD_ID) !== null) {
    return;
  }
  const style = document.createElement('style');
  style.id = PRELOAD_ID;
  style.dataset.safariDarkMode = 'preload';
  style.textContent = ':root{background:#181a1b!important;color-scheme:dark}';
  const head = document.head as HTMLHeadElement | null;
  (head ?? document.documentElement).append(style);
}

function removePreload(): void {
  document.getElementById(PRELOAD_ID)?.remove();
}

function readPageState(): PageState | undefined {
  return status === undefined ? undefined : {hostname, status};
}

function isSystemDark(): boolean {
  return systemColorScheme?.matches ?? true;
}

function getPageDetectorHint(): DetectorHint | undefined {
  if (detectorHint === undefined || detectorHintHref !== location.href) {
    detectorHintHref = location.href;
    detectorHint = getDetectorHint(location.href) ?? null;
  }
  return detectorHint ?? undefined;
}

function syncThemeObserver(shouldObserve: boolean, hint?: DetectorHint): void {
  if (shouldObserve) {
    if (themeObserver !== undefined && observedHint !== hint) {
      themeObserver.disconnect();
      themeObserver = undefined;
    }
    if (themeObserver === undefined) {
      observedHint = hint;
      themeObserver = observeThemeChanges(document, debouncedReevaluation.schedule, hint);
    }
  } else if (themeObserver !== undefined) {
    themeObserver.disconnect();
    themeObserver = undefined;
    observedHint = undefined;
  }
}

function reevaluate(current: SettingsV1): void {
  if (!/^https?:$/.test(location.protocol)) {
    syncThemeObserver(false);
    disableEngine();
    removePreload();
    status = 'unsupported';
    return;
  }
  const mode = current.siteModes[hostname] ?? 'auto';
  const systemDark = isSystemDark();
  const autoDark = current.enabled && mode === 'auto' && systemDark;
  const hint = autoDark ? getPageDetectorHint() : undefined;
  const shouldDetectNative = autoDark && hint?.noDarkTheme !== true;
  syncThemeObserver(shouldDetectNative, hint);
  const nativeDark = shouldDetectNative && detectNativeDark(document, hint, systemDark);
  const decision = decidePolicy(current, hostname, nativeDark, systemDark);
  if (decision.apply) {
    enableEngine(current, location.href);
  } else {
    disableEngine();
  }
  removePreload();
  status = decision.status;
}

const debouncedReevaluation = createDebouncedTask(() => {
  if (settings !== undefined) {
    reevaluate(settings);
  }
}, 180);

function applySettings(next: SettingsV1): void {
  const previous = settings;
  if (
    previous?.enabled === next.enabled &&
    previous.siteModes[hostname] === next.siteModes[hostname] &&
    previous.brightness === next.brightness &&
    previous.contrast === next.contrast &&
    previous.sepia === next.sepia
  ) {
    return;
  }
  reevaluate(next);
  settings = next;
  debouncedReevaluation.cancel();
}

function watchChanges(): void {
  const scheduleIfAutomatic = (): void => {
    if (settings?.enabled === true && (settings.siteModes[hostname] ?? 'auto') === 'auto') {
      debouncedReevaluation.schedule();
    }
  };
  for (const method of ['pushState', 'replaceState'] as const) {
    const original: (...args: Parameters<History[typeof method]>) => void = history[method].bind(history);
    history[method] = function (...args: Parameters<History[typeof method]>): void {
      original(...args);
      scheduleIfAutomatic();
    } as History[typeof method];
  }
  addEventListener('pageshow', scheduleIfAutomatic);
  document.addEventListener('DOMContentLoaded', scheduleIfAutomatic, {once: true});
  addEventListener('popstate', scheduleIfAutomatic);
  addEventListener('hashchange', scheduleIfAutomatic);
  systemColorScheme?.addEventListener('change', scheduleIfAutomatic);
}

async function loadInitialSettings(): Promise<SettingsV1> {
  const storage = chrome.storage as typeof chrome.storage | undefined;
  if (storage?.local !== undefined) {
    const stored = await storageGet(SETTINGS_STORAGE_KEY);
    if (SETTINGS_STORAGE_KEY in stored) {
      return validateSettings(stored[SETTINGS_STORAGE_KEY]);
    }
  }
  return validateSettings(await sendRuntimeMessage({type: 'get-settings'}));
}

async function initialize(): Promise<void> {
  try {
    const stored = await loadInitialSettings();
    if (settings === undefined) {
      applySettings(stored);
    }
    watchChanges();
  } catch {
    removePreload();
    status ??= 'access-unavailable';
  }
}

if (isSystemDark()) {
  installPreload();
}
void initialize();

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse): boolean => {
  if (typeof message === 'object' && message !== null && 'type' in message) {
    if (message.type === 'settings-changed') {
      applySettings(validateSettings((message as Partial<SettingsChangedMessage>).settings));
      sendResponse(readPageState());
    } else if (message.type === 'read-page-state') {
      sendResponse(readPageState());
    }
  }
  return false;
});

(chrome.storage as typeof chrome.storage | undefined)?.onChanged.addListener((changes, areaName): void => {
  const entry = changes[SETTINGS_STORAGE_KEY];
  if (areaName === 'local' && entry?.newValue !== undefined) {
    applySettings(validateSettings(entry.newValue));
  }
});
