import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
// @ts-expect-error -- an ESLint rule, plain JavaScript without types.
import rule from '../../scripts/eslint/empty-text-waits.mjs';

/** The lines the lint rule `app/empty-text-waits` reports, trimmed, for a component. */
function reported(template: string, members = ''): string[] {
  const code = [
    '@Component({ template: `',
    template,
    '` })',
    `class Page { rows = qitsResource(ROWS); ${members} }`,
  ].join('\n');
  const messages = new Linter().verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser: tseslint.parser as Linter.Parser },
        plugins: { app: { rules: { 'empty-text-waits': rule } } },
        rules: { 'app/empty-text-waits': 'error' },
      },
    ],
    'page.ts',
  );
  expect(messages.filter((message) => message.fatal)).toEqual([]);
  return messages.map((message) => code.split('\n')[message.line - 1].trim());
}

const inSpinner = (content: string) => `<ui-spinner [state]="state()">\n${content}\n</ui-spinner>`;

describe('the lint rule app/empty-text-waits', () => {
  it.each([
    ['@if on an empty list', '@if (rows().length === 0) {\n<p>None</p>\n}'],
    ['its negated form', '@if (!rows().length) {\n<p>None</p>\n}'],
    ['a class binding', `<p [class]="rows().length === 0 ? 'block' : 'hidden'">\nNone</p>`],
    ['a hidden binding', '<p [class.hidden]="rows().length > 0">\nNone</p>'],
    ['a state that is only not an error', `@if (state() !== 'error' && !rows().length) {\nNone\n}`],
  ])('reports %s', (_name, content) => {
    expect(reported(inSpinner(content))).toEqual([content.split('\n')[0]]);
  });

  it('reports @empty and the @else of a list with entries', () => {
    expect(reported(inSpinner('@for (row of rows(); track row) {\n}\n@empty {\nNone\n}'))).toEqual([
      '@empty {',
    ]);
    expect(reported(inSpinner('@if (rows().length) {\n<ul></ul>\n}\n@else {\nNone\n}'))).toEqual([
      '@else {',
    ]);
  });

  it('reports a computed that only asks whether a list is empty', () => {
    const content = inSpinner('@if (none()) {\nNone\n}');
    expect(reported(content, 'none = computed(() => this.all().length === 0);')).toHaveLength(1);
    expect(
      reported(
        content,
        "none = computed(() => this.state() === 'loaded' && this.all().length === 0);",
      ),
    ).toEqual([]);
  });

  it('reports a list without a spinner, where only a state of its own will do', () => {
    expect(reported('@if (!rows().length) {\n<p uiEmptyText>None</p>\n}')).toHaveLength(1);
    expect(reported('@if (!rows().length) {\n<p [uiEmptyText]="state()">None</p>\n}')).toEqual([]);
  });

  it('reports a second list whose spinner is inside an entity that is there', () => {
    const inner = inSpinner('@for (t of tasks(); track t) {} @empty {\nNone\n}');
    expect(reported(`@if (node(); as node) {\n${inner}\n}`)).toHaveLength(1);
  });

  it.each([
    ['uiEmptyText in the spinner', '@if (!rows().length) {<p uiEmptyText>None</p>}'],
    ['a condition on the state', `@if (state() === 'loaded' && rows().length === 0) {None}`],
    ['the state around it', `@if (state() === 'loaded') {@if (!rows().length) {None}}`],
    [
      'a binding on the state',
      `<p [class.hidden]="state() !== 'loaded' || rows().length">None</p>`,
    ],
    [
      'an entity that is there',
      '@if (node(); as node) {@for (l of node.labels; track l) {} @empty {None}}',
    ],
    ['a row of a list', '@for (row of rows(); track row) {@if (!row.tags.length) {None}}'],
    ['a filter over entries', '@if (all().length > 0) {@if (rows().length === 0) {No match}}'],
    ['content that is not text', '@if (!rows().length) {<ui-skeleton />} @else {<ul></ul>}'],
    ['a list with entries', '@if (rows().length) {Some}'],
  ])('allows %s', (_name, content) => {
    expect(reported(inSpinner(content))).toEqual([]);
  });
});
