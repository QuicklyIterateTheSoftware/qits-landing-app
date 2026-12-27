import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
// @ts-expect-error -- the rule is plain JavaScript, for eslint.config.mjs
import rule from '../../scripts/eslint/failed-read-says-so.mjs';

/** What the rule reports of `code`. */
function reported(code: string) {
  return new Linter()
    .verify(
      code,
      [
        {
          files: ['**/*.ts'],
          languageOptions: { parser: tseslint.parser as never },
          plugins: { app: { rules: { it: rule } } },
          rules: { 'app/it': 'error' },
        },
      ],
      'a.ts',
    )
    .map(({ messageId, fatal }) => (fatal ? 'fatal' : messageId));
}

describe('failed-read-says-so', () => {
  it('reports a read left out of the note that nothing else tells of', () => {
    const read = 'const r = qitsResource(A, () => ({}), { showsReloadError: true });';
    expect(reported(read)).toEqual(['unsaid']);
    expect(reported(`${read} const e = r.reloadError();`)).toEqual([]);
    expect(reported(`${read} const e = readFailed(r);`)).toEqual([]);
    expect(reported('const r = qitsResource(A, () => ({}));')).toEqual([]);
  });

  it('reports a direct read that drops its error', () => {
    const direct = (taken: string) =>
      `async function f() { const ${taken} = await SOME_THING.fetch({}); }`;
    expect(reported(direct('{ data }'))).toEqual(['dropped']);
    expect(reported(direct('{ data, error }'))).toEqual([]);
    expect(reported(direct('answer'))).toEqual([]);
  });
});
