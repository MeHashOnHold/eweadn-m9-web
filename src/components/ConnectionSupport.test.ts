import { describe, expect, it } from 'vitest';
import {
  buildUsbCReportUrl,
  DEFAULT_GITHUB_REPOSITORY,
  detectBrowserSummary,
  parseRepositoryUrl,
} from './ConnectionSupport';

describe('ConnectionSupport GitHub link helpers', () => {
  it('defaults to the upstream repository and accepts valid fork overrides', () => {
    expect(parseRepositoryUrl(undefined)).toBe(`https://github.com/${DEFAULT_GITHUB_REPOSITORY}`);
    expect(parseRepositoryUrl('')).toBe(`https://github.com/${DEFAULT_GITHUB_REPOSITORY}`);
    expect(parseRepositoryUrl('  octocat/eweadn-m9-fork  ')).toBe(
      'https://github.com/octocat/eweadn-m9-fork'
    );
  });

  it('rejects malformed slugs and path traversal segments', () => {
    expect(parseRepositoryUrl('javascript:alert(1)')).toBe(
      `https://github.com/${DEFAULT_GITHUB_REPOSITORY}`
    );
    expect(parseRepositoryUrl('owner/..')).toBe(`https://github.com/${DEFAULT_GITHUB_REPOSITORY}`);
    expect(parseRepositoryUrl('./repo')).toBe(`https://github.com/${DEFAULT_GITHUB_REPOSITORY}`);
    expect(parseRepositoryUrl('https://github.com/a/b')).toBe(
      `https://github.com/${DEFAULT_GITHUB_REPOSITORY}`
    );
  });

  it('summarizes browser and WebHID availability cleanly', () => {
    const edgeUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/134.0.0.0 Safari/537.36 Edg/134.0.0.0';
    const chromeUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/133.0.0.0 Safari/537.36';
    const firefoxUa =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:136.0) Gecko/20100101 Firefox/136.0';
    const safariUa =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.3 Safari/605.1.15';

    expect(detectBrowserSummary(edgeUa, true)).toBe('Edge 134 · WebHID available');
    expect(detectBrowserSummary(chromeUa, true)).toBe('Chrome 133 · WebHID available');
    expect(detectBrowserSummary(firefoxUa, false)).toBe('Firefox 136 · WebHID unavailable');
    expect(detectBrowserSummary(safariUa, false)).toBe('Safari 18 · WebHID unavailable');
    expect(detectBrowserSummary('', false)).toBe('Unknown browser · WebHID unavailable');
  });

  it('builds a prefilled USB-C GitHub Issue Form URL', () => {
    const url = buildUsbCReportUrl(
      'https://github.com/MeHashOnHold/eweadn-m9-web',
      'Chrome 134 · WebHID available'
    );
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe(
      'https://github.com/MeHashOnHold/eweadn-m9-web/issues/new'
    );
    expect(parsed.searchParams.get('template')).toBe('usb-c-report.yml');
    expect(parsed.searchParams.get('browser')).toBe('Chrome 134 · WebHID available');
  });
});
