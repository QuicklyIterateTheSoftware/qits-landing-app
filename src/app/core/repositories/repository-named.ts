import type { RepositoryEntry } from './repository-records.consumes';

/** The repository of `entries` (the project's, as qits-githost lists them) named `name`. */
export function repositoryNamed(
  entries: readonly RepositoryEntry[],
  name: string,
): NonNullable<RepositoryEntry['repository']> | undefined {
  return (
    entries.find((entry) => !!name && entry.repository?.name === name)?.repository ?? undefined
  );
}
