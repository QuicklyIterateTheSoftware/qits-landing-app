import { applicationRepositories } from './application-repositories';

describe('applicationRepositories', () => {
  const repositories = [
    { id: 'r1', name: 'qits-ci-service' },
    { id: 'r2', name: 'qits-projects-goservice' },
    { id: 'r3', name: null },
    { id: null, name: 'qits-old-service' },
  ];

  it('finds the repository each application is built from, by id or by an old name', () => {
    const found = applicationRepositories(
      [
        { id: 'a1', name: 'qits-ci', repoId: 'r1', environmentId: 'e' },
        { id: 'a2', name: 'qits-ci', repoId: 'r2', environmentId: 'e2' },
        { id: 'a3', name: 'qits-projects', repoId: 'r2', environmentId: 'e' },
        { id: 'a4', name: 'qits-old', repoId: 'qits-old-service', environmentId: 'e' },
      ],
      repositories,
    );
    expect([...found.entries()]).toEqual([
      ['qits-ci', 'qits-ci-service'],
      ['qits-projects', 'qits-projects-goservice'],
      ['qits-old', 'qits-old-service'],
    ]);
  });

  it('leaves out an application whose repository the project does not hold', () => {
    const found = applicationRepositories(
      [
        { id: 'a1', name: 'elsewhere', repoId: 'r9', environmentId: 'e' },
        { id: 'a2', name: 'nameless', repoId: 'r3', environmentId: 'e' },
        { id: 'a3', name: 'unbuilt', environmentId: 'e' },
        { id: 'a4', repoId: 'r1', environmentId: 'e' },
      ],
      repositories,
    );
    expect(found.size).toBe(0);
  });
});
