import type { DeployedApplication } from '$core/deployments/deployments.consumes';

/** A repository of the open project, as far as a link to its page needs it. */
export interface ProjectRepository {
  readonly name?: string | null;
}

/**
 * Which repository of the open project (`projectSlug`) builds each application, by application name
 * (qits-4269): what a pie slice's application links to. An application names its repository by
 * `repositoryName` and `projectSlug`, both, as another project may have a repository of that name.
 * An application whose repository the project does not hold is left out, so its name stays plain
 * text; so is one that two tiers build from different repositories, as a slice names no tier. Never
 * derived from the names: `qits-ci` is built from `qits-ci-service`, and only the application's row
 * says so.
 */
export function applicationRepositories(
  applications: readonly DeployedApplication[],
  projectSlug: string | undefined,
  repositories: readonly ProjectRepository[],
): ReadonlyMap<string, string> {
  if (!projectSlug) return new Map();
  const held = new Set(repositories.map((repository) => repository.name));
  const found = new Map<string, string>();
  const ambiguous = new Set<string>();
  for (const { name, repositoryName, projectSlug: project } of applications) {
    if (!name || !repositoryName || project !== projectSlug || !held.has(repositoryName)) continue;
    if ((found.get(name) ?? repositoryName) !== repositoryName) ambiguous.add(name);
    found.set(name, repositoryName);
  }
  for (const name of ambiguous) found.delete(name);
  return found;
}
