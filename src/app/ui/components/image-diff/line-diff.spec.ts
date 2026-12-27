import { htmlLines, linePatch } from './line-diff';

const lines = (text: string) => text.split('');

/** `patch` applied to `before`: what a right patch makes of it is the other side. */
function applied(before: readonly string[], patch: string): readonly string[] {
  const out: string[] = [];
  let at = 0;
  for (const line of patch.split('\n')) {
    const header = /^@@ -(\d+),(\d+) /.exec(line);
    if (header) {
      const start = +header[1] - (+header[2] ? 1 : 0);
      while (at < start) out.push(before[at++]);
    } else if (line.startsWith('+')) {
      out.push(line.slice(1));
    } else {
      expect(before[at]).toBe(line.slice(1));
      if (line.startsWith(' ')) out.push(before[at]);
      at++;
    }
  }
  return [...out, ...before.slice(at)];
}

describe('linePatch', () => {
  it('is empty for the same lines', () => {
    expect(linePatch(lines('abc'), lines('abc'))).toBe('');
  });

  it('keeps three lines around a change, numbered as git numbers them', () => {
    expect(linePatch(lines('abcdefgh'), lines('abcdXfgh')).split('\n')).toEqual([
      '@@ -2,7 +2,7 @@',
      ...[' b', ' c', ' d', '-e', '+X', ' f', ' g', ' h'],
    ]);
    expect(linePatch([], ['a'])).toBe('@@ -0,0 +1,1 @@\n+a');
  });

  it('leaves out a long unchanged stretch between two changes', () => {
    const patch = linePatch(lines('a12345678b'), lines('A12345678B'));
    expect(patch.split('\n').filter((line) => line.startsWith('@@'))).toEqual([
      '@@ -1,4 +1,4 @@',
      '@@ -7,4 +7,4 @@',
    ]);
  });

  it('turns the one side into the other, whatever changed', () => {
    let seed = 7;
    const random = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
    for (let round = 0; round < 300; round++) {
      const text = () => Array.from({ length: random(30) }, () => 'abc'[random(3)]);
      const [before, after] = [text(), text()];
      const patch = linePatch(before, after);
      expect(patch ? applied(before, patch) : before).toEqual(after);
    }
  });

  it('shows everything replaced when too much changed to compare', () => {
    const side = (name: string) => Array.from({ length: 1500 }, (_, i) => `${name}${i}`);
    const patch = linePatch(side('a'), side('b'));
    expect(applied(side('a'), patch)).toEqual(side('b'));
  });

  it('gives each tag a line', () => {
    expect(htmlLines('<p>a</p><p>b</p>')).toEqual(['<p>a</p>', '<p>b</p>']);
  });
});
