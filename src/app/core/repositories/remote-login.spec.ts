import { githostGoldenMaster } from '../../../testing/golden-masters';
import { needsBackupSignIn, remoteLoginSocketUrl, signInRepository } from './remote-login';
import type { RepositoryEntry, WrapperView } from './repository-records.consumes';

/**
 * qits-githost's rows of a project with a wrapper (qits-3387), none with a backup remote. No githost
 * recording holds a backup that asked for a sign-in, so `contract-old-service` is given one here:
 * a backup remote and a last backup `AUTH_REQUIRED` (the outcome qits-projects records).
 */
const RECORDED = githostGoldenMaster<{ entries: RepositoryEntry[]; wrapper: WrapperView }>(
  'a project with a wrapper repository, asked for by its slug',
  'listProjectRepositoryRecords',
);
const ANSWER = {
  ...RECORDED,
  entries: RECORDED.entries.map((entry): RepositoryEntry =>
    entry.repository?.name === 'contract-old-service'
      ? {
          ...entry,
          repository: {
            ...entry.repository,
            backupUrl: 'https://forge.example.test/contract/contract-old-service.git',
            lastBackup: {
              at: '2026-01-01T00:00:00Z',
              outcome: 'AUTH_REQUIRED',
              detail: null,
              succeededAt: null,
              unsyncedCommits: null,
            },
          },
        }
      : entry,
  ),
};
const AUTH_REQUIRED = ANSWER.entries.find(
  (entry) => entry.repository?.lastBackup?.outcome === 'AUTH_REQUIRED',
)!;

describe('remoteLoginSocketUrl', () => {
  it('is the repository’s remote-login socket on the githost’s origin', () => {
    expect(
      remoteLoginSocketUrl('https://githost.qits.example', { project: 'p', name: 'r 1' }),
    ).toBe('wss://githost.qits.example/githost/api/repositories/r%201/remote-login?project=p');
    expect(remoteLoginSocketUrl('http://localhost:8080/', { project: 'p', name: 'r1' })).toBe(
      'ws://localhost:8080/githost/api/repositories/r1/remote-login?project=p',
    );
  });
});

describe('needsBackupSignIn', () => {
  it('is true when any last backup is AUTH_REQUIRED, and false otherwise', () => {
    expect(needsBackupSignIn(ANSWER.entries)).toBe(true);
    expect(needsBackupSignIn(ANSWER.entries.filter((entry) => entry !== AUTH_REQUIRED))).toBe(
      false,
    );
  });
});

describe('signInRepository', () => {
  it('signs in through the wrapper when it has a backup remote', () => {
    // The recording's wrapper has no backup remote; this one is given one.
    const entries = ANSWER.entries.map((entry) =>
      entry.repository.name === ANSWER.wrapper.repositoryName
        ? { ...entry, repository: { ...entry.repository, backupUrl: 'https://forge/w.git' } }
        : entry,
    );
    expect(signInRepository(entries, ANSWER.wrapper)).toEqual({
      project: 'contract',
      name: 'contract-qits',
    });
  });

  it('falls back to a repository whose backup asked for a sign-in', () => {
    expect(signInRepository(ANSWER.entries, ANSWER.wrapper)).toEqual({
      project: 'contract',
      name: AUTH_REQUIRED.repository.name,
    });
  });

  it('is null when no repository has a backup remote', () => {
    const bare = ANSWER.entries.filter((entry) => !entry.repository?.backupUrl);
    expect(signInRepository(bare, ANSWER.wrapper)).toBeNull();
  });
});
