import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DiffViewer, diffLines, shownNewLines, type DiffRange } from './diff-viewer';

const TWO_HUNKS = [
  'diff --git a/x b/x',
  '--- a/x',
  '+++ b/x',
  '@@ -1,3 +1,4 @@',
  ' one',
  '-two',
  '+TWO',
  '+two and a half',
  ' three',
  '@@ -10,2 +11,2 @@ section',
  ' ten',
  '-eleven',
  '+ELEVEN',
  '',
].join('\n');

/** Each line as `kind old new hunk`, `.` where it has none. */
const summary = (patch: string) =>
  diffLines(patch).map(({ kind, oldLine, newLine, hunk }) =>
    [kind, oldLine ?? '.', newLine ?? '.', hunk ?? '.'].join(' '),
  );

describe('diff lines', () => {
  it('numbers the lines of every hunk', () => {
    expect(summary(TWO_HUNKS)).toEqual([
      'meta . . .',
      'meta . . .',
      'meta . . .',
      'hunk . . 0',
      'context 1 1 0',
      'del 2 . 0',
      'add . 2 0',
      'add . 3 0',
      'context 3 4 0',
      'hunk . . 1',
      'context 10 11 1',
      'del 11 . 1',
      'add . 12 1',
    ]);
  });

  it('judges a line inside a hunk by its first character only', () => {
    expect(
      summary('--- a/x.sql\n+++ b/x.sql\n@@ -4,2 +4,2 @@\n--- drop the old index\n+++ counter\n\n'),
    ).toEqual([
      'meta . . .',
      'meta . . .',
      'hunk . . 0',
      'del 4 . 0',
      'add . 4 0',
      'context 5 5 0',
    ]);
  });

  it('reads a missing count as 1, and gives "No newline" lines no number', () => {
    const none = '\\ No newline at end of file';
    expect(summary(`@@ -7 +7 @@\n-a\n${none}\n+b\n${none}\n`)).toEqual([
      'hunk . . 0',
      'del 7 . 0',
      'meta . . 0',
      'add . 7 0',
      'meta . . .',
    ]);
  });

  it('numbers a new file on the new side and a deleted one on the old', () => {
    expect(summary('new file mode 100644\n@@ -0,0 +1,3 @@\n+a\n+b\n+c')).toEqual([
      'meta . . .',
      'hunk . . 0',
      'add . 1 0',
      'add . 2 0',
      'add . 3 0',
    ]);
    expect(summary('deleted file mode 100644\n@@ -1,2 +0,0 @@\n-a\n-b')).toEqual([
      'meta . . .',
      'hunk . . 0',
      'del 1 . 0',
      'del 2 . 0',
    ]);
  });

  it('ends a hunk whose counts are too large at the next header', () => {
    expect(summary('@@ -1,9 +1,9 @@\n a\n@@ -20 +20 @@\n b\ndiff --git a b')).toEqual([
      'hunk . . 0',
      'context 1 1 0',
      'hunk . . 1',
      'context 20 20 1',
      'meta . . .',
    ]);
  });

  it('tells the lines of a patch without hunk headers apart, without numbers', () => {
    expect(
      summary('+++ b/x\n--- a/x\n+new\n-old\ndiff --git a b\n\\ No newline\n same').map(
        (line) => line.split(' ')[0],
      ),
    ).toEqual(['meta', 'meta', 'add', 'del', 'meta', 'meta', 'context']);
    expect(shownNewLines('+new\n same').size).toBe(0);
  });

  it('drops the empty line a trailing newline leaves, and reads an empty patch as none', () => {
    expect(diffLines('+a\n b\n').map((line) => line.text)).toEqual(['+a', ' b']);
    expect(diffLines('')).toEqual([]);
  });

  it('says which new-side lines the diff contains', () => {
    expect([...shownNewLines(TWO_HUNKS)]).toEqual([1, 2, 3, 4, 11, 12]);
    expect(shownNewLines('').size).toBe(0);
  });
});

@Component({
  imports: [DiffViewer],
  template: `
    <ui-diff-viewer
      path="x"
      [patch]="patch()"
      [selectable]="selectable()"
      [selection]="selection()"
      [marked]="marked()"
      [below]="note"
      [belowLines]="belowLines()"
      (selectionChange)="selection.set($event)"
    />
    <ng-template #note let-line>note under {{ line }}</ng-template>
  `,
})
class Host {
  readonly patch = signal(TWO_HUNKS);
  readonly selectable = signal(true);
  readonly selection = signal<DiffRange | null>(null);
  readonly marked = signal<DiffRange | null>(null);
  readonly belowLines = signal<ReadonlySet<number>>(new Set());
}

describe('DiffViewer', () => {
  function shown(set: (host: Host) => void = () => undefined) {
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    set(host);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const buttons = () => [...element.querySelectorAll('button')];
    const press = (line: number) => {
      buttons()
        .find((button) => button.getAttribute('aria-label') === `Comment on line ${line}`)!
        .click();
      fixture.detectChanges();
      return host.selection();
    };
    return { host, element, buttons, press };
  }

  const texts = (element: HTMLElement, selector: string) =>
    [...element.querySelectorAll(selector)].map((cell) => cell.textContent.trim());

  it('shows both numbers beside each line, outside the copied text', () => {
    const { element, buttons } = shown((host) => host.selectable.set(false));
    expect(texts(element, '[data-old-line]').join()).toBe(',,,,1,2,,,3,,10,11,');
    expect(texts(element, '[data-new-line]').join()).toBe(',,,,1,,2,3,4,,11,,12');
    expect(element.querySelector('[data-old-line]')?.closest('.select-none')).not.toBeNull();
    expect(texts(element, '[data-code]')[5]).toBe('-two');
    expect(buttons()).toEqual([]);
  });

  it('colours a line by its kind, and a chosen one as chosen', () => {
    const { element } = shown((host) => host.selection.set({ start: 3, end: 3 }));
    const row = (at: number) => element.querySelectorAll('li > div')[at].classList;
    expect(row(3)).toContain('bg-accent-soft');
    expect(row(5)).toContain('bg-danger-soft');
    expect(row(6)).toContain('bg-success-soft');
    expect(row(7)).toContain('bg-warning-soft');
  });

  it('marks the range pointed at without choosing it, its first line able to take the focus', () => {
    const { element, buttons, press } = shown((host) => host.marked.set({ start: 2, end: 3 }));
    const marked = [...element.querySelectorAll('li > .bg-warning-soft')];
    expect(marked.map((row) => row.querySelector('[data-code]')?.textContent)).toEqual([
      '+TWO',
      '+two and a half',
    ]);
    const first = element.querySelectorAll('[data-marked]');
    expect([first.length, first[0].getAttribute('tabindex')]).toEqual([1, '-1']);
    expect(buttons().some((button) => button.getAttribute('aria-pressed') === 'true')).toBe(false);
    expect(press(4)).toEqual({ start: 4, end: 4 });
  });

  it('has no gutter for a patch without hunk headers', () => {
    const { element, buttons } = shown((host) => host.patch.set('+new\n same'));
    expect(element.querySelector('[data-old-line]')).toBeNull();
    expect(texts(element, 'li')).toEqual(['+new', 'same']);
    expect(buttons()).toEqual([]);
  });

  it('has a button on added and context lines only', () => {
    const { buttons } = shown();
    expect(buttons().map((button) => button.getAttribute('aria-label'))).toEqual(
      [1, 2, 3, 4, 11, 12].map((line) => `Comment on line ${line}`),
    );
    expect(buttons().every((button) => button.type === 'button')).toBe(true);
  });

  it('chooses a line, extends the range both ways and shrinks it to a line inside', () => {
    const { press, buttons } = shown();
    expect(press(2)).toEqual({ start: 2, end: 2 });
    expect(press(4)).toEqual({ start: 2, end: 4 });
    expect(press(1)).toEqual({ start: 1, end: 4 });
    expect(press(3)).toEqual({ start: 1, end: 3 });
    expect(buttons().map((button) => button.getAttribute('aria-pressed'))).toEqual([
      'true',
      'true',
      'true',
      'false',
      'false',
      'false',
    ]);
    expect(press(1)).toEqual({ start: 1, end: 1 });
  });

  it('starts a new range in another hunk, or when the chosen one is not in the diff', () => {
    const { host, press } = shown((h) => h.selection.set({ start: 1, end: 3 }));
    expect(press(12)).toEqual({ start: 12, end: 12 });
    expect(press(11)).toEqual({ start: 11, end: 12 });
    host.selection.set({ start: 90, end: 95 });
    expect(press(2)).toEqual({ start: 2, end: 2 });
  });

  it('draws the template under the lines asked for', () => {
    const { element } = shown((host) => host.belowLines.set(new Set([3, 12, 99])));
    expect(texts(element, '[data-below]')).toEqual(['note under 3', 'note under 12']);
    expect(
      element.querySelector('[data-below]')?.closest('li')?.querySelector('[data-code]')
        ?.textContent,
    ).toBe('+two and a half');
  });
});
