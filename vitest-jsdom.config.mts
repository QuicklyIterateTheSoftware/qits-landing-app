import { setTimeout as pause } from 'node:timers/promises';
import { defineConfig } from 'vitest/config';

/**
 * The jsdom unit tests' (`ng test`, `pnpm test`) Vitest configuration, merged by the Angular builder
 * (`runnerConfig` of angular.json's `test` target). The release steps `build and test` and
 * `run golden-recordings-npm` both run `pnpm test`, so what is set here holds for both.
 *
 * `maxWorkers: 3` (qits-3211, qits-5647): without it Vitest forks about one jsdom worker per core, so
 * the run's memory grows with the host's core count. A worker runs many spec files and keeps what they
 * loaded. A heap cap for the workers is deliberately not used: it would only turn the kernel's kill
 * into a heap error. `VITEST_MAX_WORKERS`, which the workspace image sets, wins over this.
 *
 * The `test` script does raise the heap of the Angular compiler, a worker thread of the main process:
 * it needs over 2 GB, more than Node gives it by default. The test workers do not take that limit over.
 *
 * The browser screenshot tests (`test-browser`) have their own `vitest-browser.config.ts`.
 */
await compilerMemoryReleased();

export default defineConfig({
  test: {
    maxWorkers: 3,
  },
});

/**
 * Waits until the memory of the Angular compiler is given back (qits-5647). The builder ends the
 * compiler before it loads this file, but the process keeps its memory for 8 more seconds (measured
 * with Node 24), and the test workers would start on top of it: with 24 spec files that was the peak.
 * Only after a large build, so a run of a few spec files starts at once; and never longer than 12 s.
 */
async function compilerMemoryReleased(): Promise<void> {
  const residentMb = () => Math.round(process.memoryUsage.rss() / 2 ** 20);
  const before = residentMb();
  if (before < 2000) return;
  const start = Date.now();
  while (residentMb() > before * 0.7 && Date.now() - start < 12_000) await pause(250);
  console.log(
    `memory after the build: ${before} MB, ${residentMb()} MB after ${Date.now() - start} ms`,
  );
}
