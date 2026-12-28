// Runs before the browser screenshot tests (`pnpm run test:browser`), after check-renderer.mjs.
//
// The baselines (reference screenshots, UI freezes) are gitignored files; git holds only their
// references under `.baselines/` (qits-3013). A compare run needs the files, so this runs
// `qits artifacts baselines pull`, which downloads every referenced file not already there.
//
// - With UPDATE_SNAPSHOT=all (an update run, such as the platform's generator): do nothing. It
//   needs no files: a screenshot is matched by the hash in its reference and every freeze is written
//   anew (qits-3418), so CI never downloads a baseline.
// - With QITS_BASELINES_PULL=0: do nothing. The opt-out for offline runs; the baselines already in
//   the working tree are compared as they are.
// - When `qits` is missing or its CLI has no `artifacts baselines` (older than qits-3013): refuse and
//   name `pnpm run baselines:pull` and `qits update`.
// - Otherwise exit with the pull's own code.
import { spawnSync } from 'node:child_process';

if (process.env.UPDATE_SNAPSHOT === 'all' || process.env.QITS_BASELINES_PULL === '0') {
  process.exit(0);
}

const fail = (message) => {
  console.error(`test:browser: ${message}`);
  process.exit(1);
};
const needsCli =
  'The baselines come from the blob store through a `qits` CLI that has `artifacts baselines` ' +
  '(run `qits update`), then `pnpm run baselines:pull`. Offline, set QITS_BASELINES_PULL=0.';

const result = spawnSync('qits', ['artifacts', 'baselines', 'pull'], {
  stdio: ['inherit', 'inherit', 'pipe'],
  encoding: 'utf8',
});
if (result.stderr) process.stderr.write(result.stderr);

if (result.error?.code === 'ENOENT') {
  fail(`\`qits\` is not on PATH. ${needsCli}`);
}
if (result.error) {
  fail(`could not run \`qits artifacts baselines pull\`: ${result.error.message}`);
}
if (result.status !== 0 && /unknown|usage:|unmatched/i.test(result.stderr ?? '')) {
  fail(`this \`qits\` CLI does not know \`artifacts baselines\`. ${needsCli}`);
}
process.exit(result.status ?? 1);
