import { plainText } from '$core/release/ansi';
import type { ReportTest } from './test-report.consumes';

/**
 * Where a failed test's code is (qits-5226): the file and line its texts name, and that file in the
 * repository's tree. A place is only ever one that is certain; otherwise there is none.
 */

/** The file and line a test's texts name. */
export interface TestPlace {
  readonly file: string;
  readonly line: number;
  /** The import path of a Go test's package: the file is a name in its directory. */
  readonly goPackage?: string;
}

const SCRIPT = /\.[cm]?[jt]sx?$/;

/**
 * The place `test` failed at, as its texts say it.
 *
 * - A script test's file is its `file`, else its `suite` when that is a file; the place is the first
 *   frame in it, of the stack or else the message.
 * - A Go test's `suite` is an import path, and what it logs and fails with goes to its output as
 *   `    clock_test.go:12: …`: the last such line. After a panic it is the first frame in a test
 *   file; a timeout's stacks are of any test, so they name none.
 */
export function testPlace(test: ReportTest): TestPlace | undefined {
  const stack = plainText(test.stack);
  const message = plainText(test.message);
  const script = [test.file, test.suite].find((file) => !!file && SCRIPT.test(file));
  if (script) {
    const file = script.replace(/^\.\//, '');
    const name = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const frame = new RegExp(`(?:^|[\\s(/])${name}:(\\d+)(?!\\d)`);
    const line = frame.exec(stack)?.[1] ?? frame.exec(message)?.[1];
    return line ? { file, line: Number(line) } : undefined;
  }
  const goPackage = test.suite;
  if (!goPackage) return undefined;
  const text = [stack, message, plainText(test.output)].join('\n');
  const panic = text.search(/^panic: /m);
  const found =
    panic < 0
      ? [...text.matchAll(/^ {4}([\w.-]+_test\.go):(\d+): /gm)].at(-1)
      : /^panic: test timed out/m.test(text)
        ? undefined
        : /\/([\w.-]+_test\.go):(\d+) \+0x/.exec(text.slice(panic));
  return found ? { file: found[1], line: Number(found[2]), goPackage } : undefined;
}

/** The one path of `paths` that is `file`, from the root or below a module's directory. */
export function scriptPath(paths: readonly string[], file: string): string | undefined {
  const found = paths.filter((path) => path === file || path.endsWith(`/${file}`));
  return found.length === 1 ? found[0] : undefined;
}

/** A path that may be a Go test's file: certain once its module, declared in `goMod`, is read. */
export interface GoCandidate {
  readonly path: string;
  readonly goMod: string;
  /** The import path of its package below the module's: `/internal/api`, or `''`. */
  readonly below: string;
}

/** How many modules are read to find one Go test's file. */
const MAX_MODULES = 8;

const directory = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** The paths `place` may be: files of its name in a module, in a directory its package may be. */
export function goCandidates(paths: readonly string[], place: TestPlace): readonly GoCandidate[] {
  const all = new Set(paths);
  const found = paths.flatMap((path): GoCandidate[] => {
    if (path !== place.file && !path.endsWith(`/${place.file}`)) return [];
    for (let module = directory(path); ; module = directory(module)) {
      const goMod = module ? `${module}/go.mod` : 'go.mod';
      if (all.has(goMod)) {
        const below = directory(path)
          .slice(module.length)
          .replace(/^\/?(?=.)/, '/');
        return place.goPackage?.endsWith(below) ? [{ path, goMod, below }] : [];
      }
      if (!module) return [];
    }
  });
  return new Set(found.map(({ goMod }) => goMod)).size > MAX_MODULES ? [] : found;
}

/** The module a `go.mod` declares. */
export const goModule = (content: string | null | undefined): string | undefined =>
  /^module\s+"?([^\s"]+)/m.exec(content ?? '')?.[1];

/** The one candidate that is in the package `goPackage`, by the modules `modules` declare. */
export function goPath(
  candidates: readonly GoCandidate[],
  goPackage: string,
  modules: ReadonlyMap<string, string | undefined>,
): string | undefined {
  const found = candidates.filter(({ goMod, below }) => {
    const module = modules.get(goMod);
    return !!module && module + below === goPackage;
  });
  return found.length === 1 ? found[0].path : undefined;
}

/** The lines shown around `line`: a few before it, where the test began, and some after. */
export function aroundLine<Line extends { readonly number: number }>(
  lines: readonly Line[],
  line: number,
): readonly Line[] {
  return line < 1 || line > lines.length
    ? []
    : lines.filter(({ number }) => number >= line - 12 && number <= line + 6);
}
