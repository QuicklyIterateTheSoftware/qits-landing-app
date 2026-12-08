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

  it('calls dot segments and escaped slashes ambiguous, but not an npm scoped name', () => {
    expect(ambiguous('/a/./b')).toBe(true);
    expect(ambiguous('/a/%2E%2e/b')).toBe(true);
    expect(ambiguous('/a%2fb')).toBe(true);
    expect(ambiguous('/a\\b')).toBe(true);
    expect(ambiguous('/@qits%2fangular')).toBe(false);
    expect(ambiguous('/projects/qits')).toBe(false);
  });
});
