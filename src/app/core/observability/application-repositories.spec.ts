import { applicationRepositories } from './application-repositories';

/** An application's row as qits-deployments answers it: names, its repository's project beside it. */
const application = (
  name: string,
  repositoryName: string | null,
  environmentName = 'dev',
  projectSlug: string | null = 'qits',
) => ({ name, repositoryName, projectSlug, environmentName });

describe('applicationRepositories', () => {
  const repositories = [
    { name: 'qits-ci-service' },
    { name: 'qits-projects-goservice' },
    { name: null },
  ];

  it('finds the repository each application is built from, by name', () => {
    const found = applicationRepositories(
      [
        application('qits-ci', 'qits-ci-service'),
        application('qits-ci', 'qits-ci-service', 'staging'),
        application('qits-projects', 'qits-projects-goservice'),
      ],
      'qits',
      repositories,
    );
    expect([...found.entries()]).toEqual([
      ['qits-ci', 'qits-ci-service'],
      ['qits-projects', 'qits-projects-goservice'],
    ]);
  });

  it('never takes a repository of the same name in another project', () => {
    const elsewhere = application('their-ci', 'qits-ci-service', 'dev', 'other');
    expect(applicationRepositories([elsewhere], 'qits', repositories).size).toBe(0);
    expect(applicationRepositories([elsewhere], undefined, repositories).size).toBe(0);
  });

  it('leaves out an application two tiers build from different repositories', () => {
    const found = applicationRepositories(
      [
        application('qits-ci', 'qits-ci-service', 'dev'),
        application('qits-ci', 'qits-projects-goservice', 'staging'),
        application('qits-ci', 'qits-ci-service', 'prod'),
      ],
      'qits',
      repositories,
    );
    expect(found.size).toBe(0);
  });

  it('leaves out an application whose repository the project does not hold, or that names none', () => {
    const found = applicationRepositories(
      [
        application('elsewhere', 'another-service'),
        application('undeployed', null, 'dev', null),
        application('projectless', 'qits-ci-service', 'dev', null),
      ],
      'qits',
      repositories,
    );
    expect(found.size).toBe(0);
  });
});
