import type { DeployedApplication } from '$core/deployments/deployments.consumes';

/** A repository of the open project, as far as a link to its page needs it. */
export interface ProjectRepository {
  readonly id?: string | null;
  readonly name?: string | null;
}

/**
 * Which repository of the open project builds each application, by application name (qits-4269):
 * what a pie slice's application links to. An application names its repository by `repoId`, the
 * repository's id (or its name, on a row from before the ids). An application whose repository the
 * project does not hold is left out, so its name stays plain text. Never derived from the names:
 * `qits-ci` is built from `qits-ci-service`, and only the application's row says so.
 */
export function applicationRepositories(
  applications: readonly DeployedApplication[],
  repositories: readonly ProjectRepository[],
): ReadonlyMap<string, string> {
  const byKey = new Map<string, string>();
  for (const repository of repositories) {
    if (!repository.name) continue;
    if (repository.id) byKey.set(repository.id, repository.name);
    byKey.set(repository.name, repository.name);
  }
  const found = new Map<string, string>();
  for (const application of applications) {
    const repository = application.repoId ? byKey.get(application.repoId) : undefined;
    if (application.name && repository && !found.has(application.name)) {
      found.set(application.name, repository);
    }
  }
  return found;
}
