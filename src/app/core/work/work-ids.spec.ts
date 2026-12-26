import { projectOfItem } from './work-ids';

describe('projectOfItem', () => {
  it('is what stands before the number', () => {
    expect(projectOfItem('nodes-32')).toBe('nodes');
    expect(projectOfItem('qits-ci-3')).toBe('qits-ci');
    expect(projectOfItem(' qits-12 ')).toBe('qits');
  });

  it('is none for anything else', () => {
    for (const text of ['', 'nodes', '32', '-32', null, undefined]) {
      expect(projectOfItem(text)).toBeUndefined();
    }
  });
});
