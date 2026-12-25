import type {CompiledConfig} from '../../scripts/config-compiler.mjs';
import detectorHints from '../vendor/darkreader/detector-hints.config';
import dynamicFixes from '../vendor/darkreader/dynamic-theme-fixes.config';
import type {DetectorHint} from './detector';

type Commands = Readonly<Record<string, string>>;

export interface DynamicThemeFix {
  readonly invert: string[];
  readonly css: string;
  readonly ignoreInlineStyle: string[];
  readonly ignoreImageAnalysis: string[];
  readonly disableStyleSheetsProxy: boolean;
  readonly ignoreCSSUrl: string[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pathMatches(pathAndSearch: string, pathPattern: string): boolean {
  const needsBoundary = /[a-z0-9]$/.test(pathPattern);
  if (pathPattern.includes('*')) {
    const body = pathPattern.split('*').map(escapeRegex).join('.*');
    const suffix = needsBoundary ? '(?:$|[/?#&])' : '';
    return new RegExp(`^${body}${suffix}`).test(pathAndSearch);
  }
  if (!pathAndSearch.startsWith(pathPattern)) {
    return false;
  }
  if (!needsBoundary || pathAndSearch.length === pathPattern.length) {
    return true;
  }
  const next = pathAndSearch[pathPattern.length] ?? '';
  return next === '/' || next === '?' || next === '#' || next === '&';
}

function wildcardMatches(hostname: string, pathAndSearch: string, pattern: string): boolean {
  const isAnchored = pattern.startsWith('^');
  let rest = isAnchored ? pattern.slice(1) : pattern;
  if (rest.startsWith('*.')) {
    rest = rest.slice(2);
  }
  rest = rest.replace(/\/$/, '');
  const slashIndex = rest.indexOf('/');
  const hostPattern = slashIndex === -1 ? rest : rest.slice(0, slashIndex);
  const pathPattern = slashIndex === -1 ? undefined : rest.slice(slashIndex);
  const hostRegexBody = hostPattern.split('*').map(escapeRegex).join('[^.]+');
  const hostRegex = new RegExp(`^${isAnchored ? '' : '(?:.+\\.)?'}${hostRegexBody}$`);
  if (!hostRegex.test(hostname)) {
    return false;
  }
  return pathPattern === undefined || pathMatches(pathAndSearch, pathPattern);
}

function matchingBlockIds(config: CompiledConfig, url: string, includeGlobal: boolean): number[] {
  const parsed = new URL(url);
  const hostname = parsed.hostname.toLowerCase();
  const pathAndSearch = `${parsed.pathname}${parsed.search}`.toLowerCase();
  const matches = new Set<number>(includeGlobal ? config.global : undefined);

  if (Object.hasOwn(config.exact, hostname)) {
    for (const id of config.exact[hostname] ?? []) {
      matches.add(id);
    }
  }

  let suffix: string | undefined = hostname;
  while (suffix !== undefined) {
    if (Object.hasOwn(config.paths, suffix)) {
      for (const [pathPattern, id] of config.paths[suffix] ?? []) {
        if (pathMatches(pathAndSearch, pathPattern)) {
          matches.add(id);
        }
      }
    }
    if (Object.hasOwn(config.domains, suffix)) {
      for (const id of config.domains[suffix] ?? []) {
        matches.add(id);
      }
    }
    const dot = suffix.indexOf('.');
    suffix = dot === -1 ? undefined : suffix.slice(dot + 1);
  }

  for (const [pattern, id] of config.wildcards) {
    if (wildcardMatches(hostname, pathAndSearch, pattern)) {
      matches.add(id);
    }
  }

  return [...matches];
}

function readCommands(config: CompiledConfig, id: number): Commands {
  return JSON.parse(config.blocks[id] ?? '{}') as Commands;
}

function lines(value: string | undefined): string[] {
  return (
    value
      ?.split('\n')
      .map((line) => line.trim())
      .filter(Boolean) ?? []
  );
}

export function getDetectorHint(url: string): DetectorHint | undefined {
  for (const id of matchingBlockIds(detectorHints, url, false)) {
    if (detectorHints.global.includes(id)) {
      continue;
    }
    const commands = readCommands(detectorHints, id);
    const target = commands.TARGET ?? 'html';
    const match = lines(commands.MATCH);
    // Wikimedia's day preference is the light counterpart of the upstream night hint.
    const hasWikimediaPreference = target === 'html' && match.includes('.skin-theme-clientpref-night');
    return {
      target,
      match,
      ...(hasWikimediaPreference ? {matchLight: ['.skin-theme-clientpref-day']} : {}),
      noDarkTheme: 'NO DARK THEME' in commands,
      systemTheme: 'SYSTEM THEME' in commands,
    };
  }
  return undefined;
}

export function getDynamicThemeFixWithKey(url: string): {key: string; fix: DynamicThemeFix} {
  const ids = matchingBlockIds(dynamicFixes, url, true);
  const blocks = ids.map((id) => readCommands(dynamicFixes, id));
  return {
    key: ids.join(','),
    fix: {
      invert: blocks.flatMap((commands) => lines(commands.INVERT)),
      css: blocks
        .map((commands) => commands.CSS ?? '')
        .filter(Boolean)
        .join('\n'),
      ignoreInlineStyle: blocks.flatMap((commands) => lines(commands['IGNORE INLINE STYLE'])),
      ignoreImageAnalysis: blocks.flatMap((commands) => lines(commands['IGNORE IMAGE ANALYSIS'])),
      disableStyleSheetsProxy: false,
      ignoreCSSUrl: blocks.flatMap((commands) => lines(commands['IGNORE CSS URL'])),
    },
  };
}

export function getDynamicThemeFix(url: string): DynamicThemeFix {
  return getDynamicThemeFixWithKey(url).fix;
}
