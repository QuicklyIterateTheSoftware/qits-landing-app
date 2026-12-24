import { payloadField, type WithPayload } from '$core/events/refresh-on';
import { namesRepository, type NamedRow } from './repository-ref';

/**
 * What `movesWrapper` reads of a project's repositories: which one is the wrapper, and its main
 * branch. A read of `PROJECT_REPOSITORIES` or of `LIST_PROJECT_WRAPPER` holds it.
 */
export interface WrapperBranches {
  readonly entries?: readonly {
    readonly repository?: NamedRow & { readonly mainBranch?: string | null };
  }[];
  readonly wrapper?: { readonly repositoryName?: string | null } | null;
}

/**
 * The wrapper's own entry among `entries`, one project's repositories: the one with the name the
 * wrapper's catalog gives it (`wrapper.repositoryName`, qits-4946). Within one project a name is
 * one repository's.
 */
export function wrapperEntry<
  T extends { readonly repository?: { readonly name?: string | null } | null },
>(
  entries: readonly T[] | undefined,
  wrapper: { readonly repositoryName?: string | null } | null | undefined,
): T | undefined {
  const name = wrapper?.repositoryName;
  return name ? entries?.find((entry) => entry.repository?.name === name) : undefined;
}

/**
 * Whether `event` (a `SCMPublishCommit`) is a commit to the main branch of the wrapper
 * `repositories` names (`namesRepository`; `main` when its entry names none).
 *
 * Staleness (qits-1270): the wrapper's `.gitmodules` on main is what places a repository in the
 * tree (`wrapper.entries`, `declared`), and qits-projects commits there when it creates or adopts
 * one, so that commit is the one event that moves a project's list of repositories. The list is
 * the githost's (qits-3387), which follows qits-projects' rows within a minute until qits-3388, so
 * a list that follows this event reads once more after that lag (`rereadAfterFollowLag`). Gaps:
 * qits-projects emits no repository-created, -renamed or -deleted event (a repository created
 * without a wrapper commit shows only on the next load), and none for a backup's outcome
 * (`lastBackup`) or a changed `mainBranch`/`backupUrl`.
 */
export function movesWrapper(
  event: WithPayload,
  repositories: WrapperBranches | undefined,
): boolean {
  const wrapper = wrapperEntry(repositories?.entries, repositories?.wrapper)?.repository;
  if (!namesRepository(event, wrapper)) return false;
  return payloadField(event, 'branch') === (wrapper?.mainBranch || 'main');
}
