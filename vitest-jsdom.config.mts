import { defineConfig } from 'vitest/config';

/**
 * The jsdom unit tests' (`ng test`, `pnpm test`) Vitest configuration, merged by the Angular builder
 * (`runnerConfig` of angular.json's `test` target).
 *
 * `maxWorkers: 4` (qits-3211): without it Vitest forks about one jsdom worker per core, so the run's
 * memory grows with the host's core count. On a 12-core host the run, next to a JVM, was OOM-killed
 * at an agent lease's memory cap. Four workers keep the peak bounded wherever it runs. A heap cap
 * (`NODE_OPTIONS=--max-old-space-size`) is deliberately not used: it is per process and would only
 * turn the kernel's kill into a heap error.
 *
 * The `test` script does raise the heap of the Angular compiler, which runs in the main process: it
 * needs over 2 GB, more than Node gives it by default. The workers do not take that limit over.
 *
 * The browser screenshot tests (`test-browser`) have their own `vitest-browser.config.ts`.
 */
export default defineConfig({
  test: {
    maxWorkers: 4,
  },
});
