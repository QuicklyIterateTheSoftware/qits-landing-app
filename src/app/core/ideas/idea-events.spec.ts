import { aboutIdeasIn, aboutProjectIdeas } from './idea-events';

describe('aboutProjectIdeas', () => {
  const project = 'qits';
  const idea = (projectId: string) => ({
    name: 'IdeaUpdated',
    payload: JSON.stringify({ ideaId: 'i1', projectId }),
  });

  it('takes an idea event naming the project by its slug, or by a UUID that may be it', () => {
    expect(aboutProjectIdeas(idea(project), project)).toBe(true);
    expect(aboutProjectIdeas(idea('00000000-0000-4000-8000-000000000002'), project)).toBe(true);
  });

  it('ignores another project, and takes nothing without a project', () => {
    expect(aboutProjectIdeas(idea('other'), project)).toBe(false);
    expect(aboutProjectIdeas(idea(project), undefined)).toBe(false);
  });
});

describe('aboutIdeasIn', () => {
  const idea = (projectId: string) => ({
    name: 'IdeaUpdated',
    payload: JSON.stringify({ ideaId: 'i1', projectId }),
  });

  it('takes any project when empty (all projects), named projects or UUIDs for a subset, and nothing for undefined', () => {
    expect(aboutIdeasIn(idea('other'), [])).toBe(true);
    expect(aboutIdeasIn(idea('qits'), ['nodes', 'qits'])).toBe(true);
    expect(aboutIdeasIn(idea('00000000-0000-4000-8000-000000000002'), ['nodes', 'qits'])).toBe(
      true,
    );
    expect(aboutIdeasIn(idea('other'), ['nodes', 'qits'])).toBe(false);
    expect(aboutIdeasIn(idea('qits'), undefined)).toBe(false);
  });
});
