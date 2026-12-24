import type { RepositoryEntry, WrapperView } from './repository-records.consumes';
import { githostAddress, refOf, type RepositoryRef } from './repository-ref';
import { wrapperEntry } from './wrapper-commits';

/**
 * The githost's sign-in terminal for a repository's backup remote, `WS
 * /githost/api/repositories/{repoId}/remote-login`, on the githost's origin
 * (`wss://githost.<domain>/…`; `ws:` when that origin is `http:`), for the repository by its name
 * and its project's slug (`?project=`, qits-4946). It was qits-projects' until the
 * githost became the keeper of backups (qits-3386, qits-3841). It is outside the githost's OpenAPI
 * document and its recordings, so no pact binds it. Opening it spawns the
 * interactive `git push` that fills the platform's shared credential store, or re-attaches to the
 * live one and replays its scrollback; closing only detaches. The wire is `TerminalSocket`'s.
 */
export function remoteLoginSocketUrl(origin: string, repository: RepositoryRef): string {
  const base = origin.replace(/\/+$/, '').replace(/^http(s?):/, 'ws$1:');
  const { path, query } = { ...githostAddress(repository), query: { project: repository.project } };
  const at = `${base}/githost/api/repositories/${encodeURIComponent(path.repoId)}/remote-login`;
  return `${at}?${new URLSearchParams(query)}`;
}

/** Whether any repository's last backup was refused for want of credentials. */
export function needsBackupSignIn(entries: readonly RepositoryEntry[]): boolean {
  return entries.some((entry) => entry.repository?.lastBackup?.outcome === 'AUTH_REQUIRED');
}

/**
 * The repository the sign-in pushes through, or null when none can.
 *
 * The credential store is shared, so what a sign-in authenticates is the host, not the repository:
 * one sign-in clears every repository's `AUTH_REQUIRED`. The project repository (the wrapper) goes
 * first, as in qits-projects-frontend, being the one repository every project has. The server
 * refuses a repository without a backup remote, so a wrapper without one gives way to the first
 * repository whose backup asked for a sign-in, then to any with a backup remote.
 */
export function signInRepository(
  entries: readonly RepositoryEntry[],
  catalog: Pick<WrapperView, 'repositoryName'> | null | undefined,
): RepositoryRef | null {
  const twinned = entries.filter((entry) => entry.repository?.backupUrl && refOf(entry.repository));
  const pick =
    wrapperEntry(twinned, catalog) ??
    twinned.find((entry) => entry.repository?.lastBackup?.outcome === 'AUTH_REQUIRED') ??
    twinned[0];
  return refOf(pick?.repository) ?? null;
}
