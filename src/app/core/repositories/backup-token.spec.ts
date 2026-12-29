import {
  backupOrganisation,
  backupSecretCommand,
  backupSecretKey,
  backupSecretName,
  backupTokenNeeded,
  backupTokenUrl,
  githubOrganisation,
} from './backup-token';
import type { RepositoryEntry } from './repository-records.consumes';

type LastBackup = NonNullable<NonNullable<RepositoryEntry['repository']>['lastBackup']>;

function entry(
  id: string,
  backupUrl: string | null,
  lastBackup: Partial<LastBackup> | null = null,
): RepositoryEntry {
  return { repository: { id, name: id, backupUrl, lastBackup } } as RepositoryEntry;
}

const WRAPPER = entry('w', 'https://github.com/QuicklyIterateTheSoftware/qits-qits.git');

describe('backupTokenNeeded', () => {
  it('is true when a backup was refused for want of credentials', () => {
    expect(backupTokenNeeded([WRAPPER, entry('a', '../a.git', { outcome: 'AUTH_REQUIRED' })])).toBe(
      true,
    );
  });

  it('is true when the egress has no secret for the route', () => {
    const missing = {
      outcome: 'FAILED' as const,
      detail: "fatal: unable to access 'https://…': The requested URL returned error: 502",
    };
    expect(backupTokenNeeded([entry('a', '../a.git', missing)])).toBe(true);
  });

  it('is false for other outcomes, no backup yet, or no backup remote', () => {
    expect(backupTokenNeeded([WRAPPER])).toBe(false);
    expect(backupTokenNeeded([entry('a', '../a.git', { outcome: 'SUCCEEDED' })])).toBe(false);
    expect(backupTokenNeeded([entry('a', '../a.git', { outcome: 'UNREACHABLE' })])).toBe(false);
    expect(
      backupTokenNeeded([
        entry('a', '../a.git', { outcome: 'FAILED', detail: 'non-fast-forward' }),
      ]),
    ).toBe(false);
    expect(backupTokenNeeded([entry('a', null, { outcome: 'AUTH_REQUIRED' })])).toBe(false);
  });
});

describe('backupOrganisation', () => {
  it('is the GitHub organisation of the wrapper’s backup url', () => {
    const other = entry('o', 'https://github.com/someone-else/x.git');
    expect(backupOrganisation([other, WRAPPER], { repositoryName: 'w' })).toBe(
      'QuicklyIterateTheSoftware',
    );
  });

  it('falls back to any absolute github.com backup url', () => {
    expect(
      backupOrganisation([entry('w', null), entry('a', 'https://github.com/acme/a.git')], {
        repositoryName: 'w',
      }),
    ).toBe('acme');
  });

  it('is null when no backup url is on github.com', () => {
    expect(
      backupOrganisation([entry('a', '../a.git'), entry('b', 'https://forge.test/x/b.git')], {
        repositoryName: 'a',
      }),
    ).toBeNull();
    expect(githubOrganisation('http://github.com/acme/a.git')).toBeNull();
    expect(githubOrganisation('not a url')).toBeNull();
  });
});

describe('backupTokenUrl', () => {
  it('prefills the fine-grained token form for the organisation and project', () => {
    expect(backupTokenUrl('QuicklyIterateTheSoftware', 'qits')).toBe(
      'https://github.com/settings/personal-access-tokens/new' +
        '?name=qits-backup-QuicklyIterateTheSoftware' +
        '&description=qits-egress+backup+git+push+and+archive+twin+rename+for+project+qits' +
        '&target_name=QuicklyIterateTheSoftware' +
        '&contents=write&administration=write&expires_in=365',
    );
  });

  it('carries each field as GitHub reads it back', () => {
    const params = new URL(backupTokenUrl('acme', 'my-project')).searchParams;
    expect(params.get('name')).toBe('qits-backup-acme');
    expect(params.get('description')).toBe(
      'qits-egress backup git push and archive twin rename for project my-project',
    );
    expect(params.get('target_name')).toBe('acme');
    expect(params.get('contents')).toBe('write');
    expect(params.get('administration')).toBe('write');
  });
});

describe('backupSecretCommand', () => {
  it('names the project-namespaced egress secret and single-statement command (qits-5777)', () => {
    expect(backupSecretName('my-project')).toBe('PROJECT_MY_PROJECT_GITHUB_BACKUP');
    expect(backupSecretKey('my-project')).toBe(
      'QITS_EGRESS_SECRET_PROJECT_MY_PROJECT_GITHUB_BACKUP',
    );
    expect(backupSecretCommand('qits')).toBe(
      'qits egress secrets set GITHUB_BACKUP --project qits',
    );
    expect(backupSecretCommand('qits', 'staging')).toBe(
      'qits egress secrets set GITHUB_BACKUP --project qits --environment staging',
    );
  });
});
