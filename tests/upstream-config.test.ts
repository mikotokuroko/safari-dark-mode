import {describe, expect, it} from 'vitest';
import {getDetectorHint, getDynamicThemeFix} from '../src/content/upstream-config';

const globalFix = getDynamicThemeFix('https://unmatched.example/');

describe('compiled upstream configuration', () => {
  it('applies each fix block once when an exact host also matches a wildcard alias', () => {
    const apex = getDynamicThemeFix('https://wikipedia.org/');
    const subdomain = getDynamicThemeFix('https://en.wikipedia.org/');
    expect(apex).toEqual(subdomain);
    expect(apex.invert.filter((selector) => selector === '#p-logo-text')).toHaveLength(1);
    expect(getDynamicThemeFix('https://notwikipedia.org/')).toEqual(globalFix);
    expect(getDynamicThemeFix('https://constructor/')).toEqual(globalFix);
  });

  it('applies global CSS, then exact CSS, then matching wildcard CSS', () => {
    const fix = getDynamicThemeFix('https://dota2.fandom.com/');
    expect(fix.css.startsWith(globalFix.css)).toBe(true);
    const exactRule = fix.css.indexOf('#right-navigation');
    expect(exactRule).toBeGreaterThan(globalFix.css.length);
    expect(fix.css.indexOf('#mixed-content-footer')).toBeGreaterThan(exactRule);
  });

  it('looks up detector hints at a wildcard apex and on subdomains only', () => {
    const hint = getDetectorHint('https://arxiv.org/');
    expect(hint).toMatchObject({noDarkTheme: true});
    expect(getDetectorHint('https://export.arxiv.org/')).toEqual(hint);
    expect(getDetectorHint('https://notarxiv.org/')).toBeUndefined();
  });

  it('adds Wikimedia’s light preference only to the matching upstream skin hint', () => {
    expect(getDetectorHint('https://en.wikipedia.org/wiki/WebKit')).toMatchObject({
      target: 'html',
      match: ['.skin-theme-clientpref-night'],
      matchLight: ['.skin-theme-clientpref-day'],
    });
    expect(getDetectorHint('https://export.arxiv.org/')?.matchLight).toBeUndefined();
    expect(getDetectorHint('https://notwikipedia.org/')).toBeUndefined();
  });

  it('matches YouTube subdomains for both detector hints and dynamic theme fixes', () => {
    expect(getDetectorHint('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatchObject({
      target: 'html',
      match: ['[dark]'],
    });
    expect(getDynamicThemeFix('https://www.youtube.com/watch?v=dQw4w9WgXcQ').css).toContain(
      '.ytdVolumeControlsNativeSlider',
    );
    expect(getDetectorHint('https://notyoutube.com/')).toBeUndefined();
    expect(getDynamicThemeFix('https://notyoutube.com/')).toEqual(globalFix);
  });

  it('matches path-scoped detector hints without false prefix matches', () => {
    expect(getDetectorHint('https://www.linkedin.com/feed/')).toBeDefined();
    expect(getDetectorHint('https://www.linkedin.com/feedback')).toBeUndefined();
  });

  it('matches host wildcard patterns without matching unrelated domains', () => {
    expect(getDynamicThemeFix('https://www.amazon.com/')).not.toEqual(globalFix);
    expect(getDynamicThemeFix('https://www.amazon.co.uk/')).not.toEqual(globalFix);
    expect(getDynamicThemeFix('https://notamazon.com/')).toEqual(globalFix);
  });
});
