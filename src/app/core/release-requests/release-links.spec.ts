import { artifactLinks, readerPath, releaseLinks } from './release-links';

// Pure rules, so hand-built artifacts (ported from qits-projects-frontend's artifact links spec).

const REPO = 'qits-ci-service';

describe('release links', () => {
  it('opens an image on its page in this app, and its SBOM by its full name (qits-3040)', () => {
    expect(
      artifactLinks({ type: 'docker', name: 'qits/qits-ci', version: '2026.1.1' }, 'qits', REPO),
    ).toEqual([
      {
        label: 'qits/qits-ci',
        path: '/projects/qits/components/qits-ci-service/artifacts/qits/images/qits-ci',
        artifact: { kind: 'image', repo: REPO, store: 'qits', name: 'qits-ci' },
      },
      { label: 'SBOM', app: 'artifacts', path: '/artifacts/sboms/docker/qits/qits-ci/-/2026.1.1' },
    ]);
  });

  it('opens a maven coordinate and an npm package on their pages, and addresses docs', () => {
    expect(artifactLinks({ type: 'maven', name: 'eu.x:y', version: '1' }, 'qits', REPO)[0]).toEqual(
      {
        label: 'eu.x:y',
        path: '/projects/qits/components/qits-ci-service/artifacts/maven/maven-packages/eu.x%3Ay',
        artifact: { kind: 'maven', repo: REPO, store: 'maven', name: 'eu.x:y' },
      },
    );
    expect(artifactLinks({ type: 'npm', name: '@qits/a', version: '1' }, 'qits', REPO)).toEqual([
      {
        label: '@qits/a',
        path: '/projects/qits/components/qits-ci-service/artifacts/npm/packages/%40qits%2Fa',
        artifact: { kind: 'npm', repo: REPO, store: 'npm', name: '@qits/a' },
      },
    ]);
    // No repository to put the page under, no link.
    expect(artifactLinks({ type: 'npm', name: '@qits/a', version: '1' }, 'qits', '')).toEqual([
      { label: '@qits/a' },
    ]);
    expect(artifactLinks({ type: 'docs', name: '@guides/x', version: '2' }, 'qits', REPO)).toEqual([
      { label: '@guides/x', path: '/projects/qits/docs/read/@guides%2Fx/-/2' },
    ]);
    expect(
      artifactLinks({ type: 'userflows', name: '@userflows/x', version: 'abc' }, 'qits', REPO),
    ).toEqual([{ label: '@userflows/x', path: '/projects/qits/docs/read/@userflows%2Fx/-/abc' }]);
    // No version to read, no reader to open.
    expect(artifactLinks({ type: 'docs', name: '@guides/x', version: '' }, 'qits', REPO)).toEqual([
      { label: '@guides/x' },
    ]);
  });

  it('addresses the docs reader with the site as one segment (qits-2337)', () => {
    expect(readerPath('qits', '@apidocs/qits-ci', '2026.1.1')).toBe(
      '/projects/qits/docs/read/@apidocs%2Fqits-ci/-/2026.1.1',
    );
    expect(readerPath('a b', 'storybook', 'v 1')).toBe(
      '/projects/a%20b/docs/read/storybook/-/v%201',
    );
  });

  it('draws a type nothing serves as a name without a link', () => {
    expect(artifactLinks({ type: 'helm', name: 'chart', version: '1' }, 'qits', REPO)).toEqual([
      { label: 'chart' },
    ]);
  });

  it('links the tag, the commit, the deployment only when something deploys, and the adoption', () => {
    const base = { slug: 'qits', repoName: 'qits-ci-service' };
    expect(
      releaseLinks({ ...base, version: '2026.1.1', releasedSha: 'abc', deployable: true }).map(
        (link) => [link.app, link.path],
      ),
    ).toEqual([
      [undefined, '/projects/qits/components/qits-ci-service/code?tag=2026.1.1'],
      [undefined, '/projects/qits/components/qits-ci-service/commits/abc'],
      [undefined, '/projects/qits/deployments/requests/by-release/qits-ci-service/2026.1.1'],
      [undefined, '/projects/qits/components/qits-ci-service/adoption/2026.1.1'],
    ]);
    expect(
      releaseLinks({ ...base, version: '2026.1.1', deployable: false }).map((link) => link.label),
    ).toEqual(['View the tag in Code', 'Adoption of this release']);
    expect(releaseLinks({ ...base, deployable: true })).toEqual([]);
  });

  it('opens the tag and the commit on this app’s Code pages (qits-3051), never another app', () => {
    const [tag, commit] = releaseLinks({
      slug: 'qits',
      repoName: 'qits-ci-service',
      version: '2026.1.1+x',
      releasedSha: 'abc',
      deployable: false,
    });
    expect(tag).toEqual({
      label: 'View the tag in Code',
      path: '/projects/qits/components/qits-ci-service/code?tag=2026.1.1%2Bx',
      tag: { repository: 'qits-ci-service', tag: '2026.1.1+x' },
    });
    expect(commit).toEqual({
      label: 'The released commit',
      path: '/projects/qits/components/qits-ci-service/commits/abc',
      commit: { repository: 'qits-ci-service', sha: 'abc' },
    });
  });

  it('links the deployment requests of the release in this app, each segment encoded', () => {
    const [deployment] = releaseLinks({
      slug: 'qits',
      repoName: 'repo/1',
      version: '2026.1.1+x',
      deployable: true,
    }).filter((link) => link.label === 'The deployment of this release');
    expect(deployment).toEqual({
      label: 'The deployment of this release',
      path: '/projects/qits/deployments/requests/by-release/repo%2F1/2026.1.1%2Bx',
      release: { repository: 'repo/1', version: '2026.1.1+x' },
    });
  });

  it('links the adoption of the release in this app, each segment encoded', () => {
    const [adoption] = releaseLinks({
      slug: 'qits',
      repoName: 'repo/1',
      version: '2026.1.1+x',
      deployable: false,
    }).filter((link) => link.label === 'Adoption of this release');
    expect(adoption).toEqual({
      label: 'Adoption of this release',
      path: '/projects/qits/components/repo%2F1/adoption/2026.1.1%2Bx',
      adoption: { repository: 'repo/1', version: '2026.1.1+x' },
    });
  });
});
