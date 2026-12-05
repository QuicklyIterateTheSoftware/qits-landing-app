import { aboutProjectIdeas } from './idea-events';

describe('aboutProjectIdeas', () => {
  const project = { id: '00000000-0000-4000-8000-000000000001', slug: 'qits' };
  const idea = (projectId: string) => ({
    name: 'IdeaUpdated',
    payload: JSON.stringify({ ideaId: 'i1', projectId }),
  });

  it('takes an idea event naming the project by its id or its slug (qits-3083)', () => {
    expect(aboutProjectIdeas(idea(project.id), project)).toBe(true);
    expect(aboutProjectIdeas(idea('qits'), project)).toBe(true);
  });

  it('ignores another project, and takes nothing without a project', () => {
    expect(aboutProjectIdeas(idea('other'), project)).toBe(false);
    expect(aboutProjectIdeas(idea('00000000-0000-4000-8000-000000000002'), project)).toBe(false);
    expect(aboutProjectIdeas(idea(project.id), undefined)).toBe(false);
  });
});
