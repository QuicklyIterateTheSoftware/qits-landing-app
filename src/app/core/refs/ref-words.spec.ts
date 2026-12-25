import { refWords } from './ref-words';

const words = (text: string, rendered = false) =>
  refWords(text, { rendered }).map(({ kind, text: word, place }) => [
    kind,
    word,
    typeof place === 'object' ? `of ${place.owner}` : place,
  ]);

describe('refWords', () => {
  it('finds the references of the scanner and every other word with a hyphen, in order', () => {
    expect(
      words('Move ws-proof to qits-landing-app (qits-12), @desk; nodes and x_a-b not.'),
    ).toEqual([
      ['word', 'ws-proof', 'alone'],
      ['word', 'qits-landing-app', 'alone'],
      ['work-item', 'qits-12', 'alone'],
      ['mention', '@desk', 'alone'],
    ]);
  });

  it('knows a word after its project from one inside an address, a path or a file name', () => {
    const word = 'qits-landing-app';
    expect(words(`qits/${word}, "${word}": ${word}.`)).toEqual([
      ['word', word, 'of qits'],
      ['word', word, 'alone'],
      ['word', word, 'alone'],
    ]);
    for (const text of [
      `https://qits.example.test/qits/${word}`,
      `/projects/${word}`,
      `components/qits/${word}`,
      `${word}/src`,
      `qits/${word}/src`,
      `${word}.json`,
      `dev.${word}`,
      `@${word}/ui`,
    ]) {
      const [, , place] = words(text).find((found) => found[1] === word) ?? [];
      expect(place ?? 'inside', text).toBe('inside');
    }
  });

  it('skips code, unless the text is rendered', () => {
    expect(words('`ws-proof` a-b')).toEqual([['word', 'a-b', 'alone']]);
    expect(words('`ws-proof`', true)).toEqual([['word', 'ws-proof', 'alone']]);
  });

  // A scan that starts over for each word would run into the test's time limit here.
  it('finds the right words in a very long text without a space', () => {
    const long = 'x'.repeat(100_000);
    expect(words(`${long}/ws-proof ws-proof`)).toEqual([
      ['word', 'ws-proof', `of ${long}`],
      ['word', 'ws-proof', 'alone'],
    ]);
    expect(words(`https://${long}/ws-proof ws-proof`).map((word) => word[2])).toEqual([
      'inside',
      'alone',
    ]);
    const path = 'a-b/'.repeat(25_000);
    const inPath = words(`${path}c-d c-d`);
    expect(inPath).toHaveLength(25_002);
    expect(inPath.slice(0, -1).every(([, , place]) => place === 'inside')).toBe(true);
    expect(inPath.at(-1)).toEqual(['word', 'c-d', 'alone']);
    const list = words('a-b,qits-1,'.repeat(9_000));
    expect(list).toHaveLength(18_000);
    expect(list.every(([kind, word]) => (kind === 'word' ? 'a-b' : 'qits-1') === word)).toBe(true);
  });
});
