import { HASHED_CACHE_CONTROL, staticCacheControl, UNHASHED_CACHE_CONTROL } from './cache-control';

describe('staticCacheControl', () => {
  it('keeps a hashed build file for a year, immutable', () => {
    for (const file of [
      '/app/browser/main-27RQ6CZN.js',
      '/app/browser/chunk-_7j_UNgl.js',
      '/app/browser/chunk-4X0k6_XU.js',
      '/app/browser/styles-XIBIC2CI.css',
      '/app/browser/media/inter-ABCDEFGH.woff2',
    ]) {
      expect(staticCacheControl(file)).toBe(HASHED_CACHE_CONTROL);
    }
    expect(HASHED_CACHE_CONTROL).toBe('private, max-age=31536000, immutable');
  });

  it('asks again for every file whose name outlives a release', () => {
    for (const file of [
      'sw.js',
      'ngsw-worker.js',
      'ngsw.json',
      'safety-worker.js',
      'index.csr.html',
      'swagger-ui.css',
      'favicon.ico',
      'apple-touch-icon.png',
      'worker-basic.min.js',
    ]) {
      expect(staticCacheControl(`/app/browser/${file}`)).toBe(UNHASHED_CACHE_CONTROL);
    }
    expect(UNHASHED_CACHE_CONTROL).toBe('no-cache');
  });
});
