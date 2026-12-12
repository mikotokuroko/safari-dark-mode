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

function matchingBlockIds(config: CompiledConfig, hostname: string, includeGlobal: boolean): Set<number> {
  const matches = new Set(includeGlobal ? config.global : undefined);
  if (Object.hasOwn(config.exact, hostname)) {
    for (const id of config.exact[hostname] ?? []) {
      matches.add(id);
    }
  }

  const wildcardIds: number[] = [];
  let suffix: string | undefined = hostname;
  while (suffix !== undefined) {
    if (Object.hasOwn(config.wildcards, suffix)) {
      wildcardIds.push(...(config.wildcards[suffix] ?? []));
    }
    const dot = suffix.indexOf('.');
    suffix = dot === -1 ? undefined : suffix.slice(dot + 1);
  }
  // IDs follow source order, even when a host matches several wildcard suffixes.
  for (const id of wildcardIds.sort((first, second) => first - second)) {
    matches.add(id);
  }
  return matches;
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
  const hostname = new URL(url).hostname.toLowerCase();
  for (const id of matchingBlockIds(detectorHints, hostname, false)) {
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

export function getDynamicThemeFix(url: string): DynamicThemeFix {
  const hostname = new URL(url).hostname.toLowerCase();
  const blocks = Array.from(matchingBlockIds(dynamicFixes, hostname, true), (id) => readCommands(dynamicFixes, id));
  return {
    invert: blocks.flatMap((commands) => lines(commands.INVERT)),
    css: blocks
      .map((commands) => commands.CSS ?? '')
      .filter(Boolean)
      .join('\n'),
    ignoreInlineStyle: blocks.flatMap((commands) => lines(commands['IGNORE INLINE STYLE'])),
    ignoreImageAnalysis: blocks.flatMap((commands) => lines(commands['IGNORE IMAGE ANALYSIS'])),
    disableStyleSheetsProxy: false,
    ignoreCSSUrl: blocks.flatMap((commands) => lines(commands['IGNORE CSS URL'])),
  };
}
