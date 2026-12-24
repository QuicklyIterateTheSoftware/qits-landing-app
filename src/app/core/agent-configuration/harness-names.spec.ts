import { harnessName } from './harness-names';

describe('harnessName (qits-5160)', () => {
  it.each([
    ['CLAUDE', 'Claude Code'],
    ['KIMI', 'Kimi Code'],
    ['AGY', 'Antigravity'],
    ['agy', 'Antigravity'],
    ['', 'Claude Code'],
    [undefined, 'Claude Code'],
    [null, 'Claude Code'],
    ['CODEX', 'CODEX'],
  ])('names %j %s', (harness, name) => {
    expect(harnessName(harness)).toBe(name);
  });
});
