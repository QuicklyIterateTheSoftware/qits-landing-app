import type { ReportTest } from './test-report.consumes';
import {
  aroundLine,
  goCandidates,
  goModule,
  goPath,
  scriptPath,
  testPlace,
  type TestPlace,
} from './test-code';

const test = (over: Partial<ReportTest>): ReportTest => ({
  suite: 'example.test/x/clock',
  name: 'TestTick',
  file: '',
  message: 'Failed',
  stack: '',
  output: '',
  ...over,
});

describe('the place a test failed at', () => {
  // As vitest writes it: the assertion library's frames, then the spec's own, then what ran it.
  const spec = 'src/app/clock.spec.ts';
  it.each([
    [
      'its first frame',
      { stack: `Error: x\n ❯ show src/app/clock.ts:3:4\n ❯ ${spec}:10:26\n ❯ ${spec}:40:1` },
      10,
    ],
    [
      'a coloured frame',
      { stack: `\u001b[36m \u001b[2m❯\u001b[22m ${spec}:\u001b[2m12:5\u001b[22m` },
      12,
    ],
    ['an absolute frame', { stack: `at Object.<anonymous> (/w/web/${spec}:7:9)` }, 7],
    ['its message', { message: `thrown at ${spec}:8` }, 8],
    ['its file', { suite: 'Clock', file: `./${spec}`, stack: `at ${spec}:5:1` }, 5],
  ])('reads a script test’s from %s', (_, over, line) => {
    expect(testPlace(test({ suite: spec, ...over }))).toEqual({ file: spec, line });
  });

  it('names none for a script test without a frame in its own file', () => {
    expect(testPlace(test({ suite: spec, stack: ' ❯ src/app/clock.ts:3:4' }))).toBeUndefined();
    expect(testPlace(test({ suite: spec, stack: ` ❯ other-${spec}:3:4` }))).toBeUndefined();
  });

  const go = (output: string) => testPlace(test({ output }));

  it('reads a Go test’s from the last line it reported at', () => {
    expect(
      go(
        '=== RUN   TestTick\n    clock_test.go:12: started\n    clock_test.go:19: too late\n' +
          '        zone_test.go:3: quoted by the message\n--- FAIL: TestTick (1.25s)',
      ),
    ).toEqual({ file: 'clock_test.go', line: 19, goPackage: 'example.test/x/clock' });
  });

  it('reads a panic’s from its first frame in a test file', () => {
    expect(
      go(
        '    clock_test.go:12: started\npanic: boom\n\ngoroutine 7 [running]:\n' +
          'example.test/x/clock.Tick(...)\n\t/w/clock/clock.go:4\n' +
          'example.test/x/clock.TestTick(0xc0)\n\t/w/clock/clock_test.go:21 +0x1d\n' +
          'testing.tRunner(0xc0)\n\t/usr/local/go/src/testing/testing.go:1934 +0xea',
      )?.line,
    ).toBe(21);
  });

  it('names none for a timeout, a build that failed, or a helper’s line', () => {
    expect(
      go('panic: test timed out after 1m\n\ngoroutine 9:\n\t/w/clock/zone_test.go:21 +0x1d'),
    ).toBeUndefined();
    expect(go('FAIL\texample.test/x/clock [build failed]')).toBeUndefined();
    expect(go('    helper.go:12: wrong')).toBeUndefined();
  });
});

describe('its file in the tree', () => {
  it('finds a script’s from the root or below one directory, and none among several', () => {
    const file = 'src/a.spec.ts';
    expect(scriptPath(['src/a.ts', file], file)).toBe(file);
    expect(scriptPath([`web/${file}`, 'web/other-src/a.spec.ts'], file)).toBe(`web/${file}`);
    expect(scriptPath([file, `web/${file}`], file)).toBeUndefined();
    expect(scriptPath(['src/b.spec.ts'], file)).toBeUndefined();
  });

  const place: TestPlace = {
    file: 'api_test.go',
    line: 3,
    goPackage: 'example.test/x/internal/api',
  };
  /** The path found, each `go.mod` declaring what `modules` says. */
  const found = (paths: string[], modules: Record<string, string>) =>
    goPath(goCandidates(paths, place), place.goPackage!, new Map(Object.entries(modules)));

  it('finds a Go test’s by the module above it, in a subdirectory too', () => {
    expect(
      found(['go.mod', 'internal/api/api_test.go', 'internal/other/api_test.go', 'api_test.go'], {
        'go.mod': 'example.test/x',
      }),
    ).toBe('internal/api/api_test.go');
    expect(
      found(['a/go.mod', 'a/internal/api/api_test.go', 'b/go.mod', 'b/internal/api/api_test.go'], {
        'a/go.mod': 'example.test/other',
        'b/go.mod': 'example.test/x',
      }),
    ).toBe('b/internal/api/api_test.go');
    expect(
      found(['tools/go.mod', 'tools/api_test.go'], {
        'tools/go.mod': 'example.test/x/internal/api',
      }),
    ).toBe('tools/api_test.go');
  });

  it('finds none without a module that says so', () => {
    const paths = ['go.mod', 'internal/api/api_test.go'];
    expect(found(paths, { 'go.mod': 'example.test/y' })).toBeUndefined();
    expect(found(paths, {})).toBeUndefined();
    expect(goCandidates(['internal/api/api_test.go'], place)).toEqual([]);
  });

  it('reads the module a go.mod declares', () => {
    expect(goModule('// a comment\nmodule example.test/x // here\n\ngo 1.27\n')).toBe(
      'example.test/x',
    );
    expect(goModule('module "example.test/x"')).toBe('example.test/x');
    expect(goModule(null)).toBeUndefined();
  });

  it('shows the lines around the place, and none past the file’s end', () => {
    const lines = Array.from({ length: 30 }, (_, i) => ({ number: i + 1 }));
    const shown = aroundLine(lines, 20).map(({ number }) => number);
    expect([shown[0], shown.at(-1)]).toEqual([8, 26]);
    expect(aroundLine(lines, 31)).toEqual([]);
  });
});
