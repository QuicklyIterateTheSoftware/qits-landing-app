import { PAGE_PREFIXES } from './config';
import { ambiguous, canonical, matches } from './paths';

describe('paths', () => {
  it('opens only a canonical spelling of an open path', () => {
    expect(matches('/landing/health', ['/landing/health'])).toBe(true);
    for (const spelling of ['//landing/health', '/%6Canding/health', '/x/../landing/health']) {
      expect(canonical(spelling)).toBe(false);
      expect(matches(spelling, ['/landing/health'])).toBe(false);
    }
  });

  it('matches a /prefix/* entry for the prefix and below, on a segment boundary', () => {
    expect(matches('/', ['/*'])).toBe(true);
    expect(matches('/api/otel/v1/traces', ['/api/*'])).toBe(true);
    expect(matches('/api', ['/api/*'])).toBe(true);
    expect(matches('/apix', ['/api/*'])).toBe(false);
  });

  it('calls dot segments, backslashes and escaped slashes ambiguous', () => {
    expect(ambiguous('/a/./b')).toBe(true);
    expect(ambiguous('/a/%2E%2e/b')).toBe(true);
    expect(ambiguous('/a%2fb')).toBe(true);
    expect(ambiguous('/a\\b')).toBe(true);
    expect(ambiguous('/projects/qits')).toBe(false);
  });

  it('allows an escaped slash below a page prefix only', () => {
    expect(ambiguous('/projects/p/docs/read/@changelog%2Fr', PAGE_PREFIXES)).toBe(false);
    expect(ambiguous('/artifacts/repositories/npm/packages/@qits%2fangular', PAGE_PREFIXES)).toBe(
      false,
    );
    for (const path of [
      '/@qits%2fangular',
      '/projects%2Fx',
      '/landing%2Fhealth',
      '/api%2Fotel%2Fv1%2Ftraces',
    ]) {
      expect(ambiguous(path, PAGE_PREFIXES)).toBe(true);
    }
  });

  it('refuses dot segments and backslashes below a page prefix too', () => {
    for (const path of [
      '/projects/..%2Flanding/health',
      '/projects/a%2F%2e%2e%2Fb',
      '/projects/a%5cb',
      '/projects/a\\b',
    ]) {
      expect(ambiguous(path, PAGE_PREFIXES)).toBe(true);
    }
  });

  it('matches an escaped slash as a slash below a page prefix only', () => {
    const path = '/projects/p/docs/read/@changelog%2Fr';
    expect(matches(path, ['/*'], PAGE_PREFIXES)).toBe(true);
    expect(matches(path, ['/*'])).toBe(false);
    expect(matches('/projects/%2Fx', ['/*'], PAGE_PREFIXES)).toBe(false);
    expect(matches('/landing%2Fhealth', ['/*'], PAGE_PREFIXES)).toBe(false);
    expect(canonical(path)).toBe(false);
  });
});
