import { payloadField, type WithPayload } from '$core/events/refresh-on';

/**
 * A repository as people name it (qits-4946): its project's slug and its name. A name is unique
 * only within its project, so the two always go together.
 */
export interface RepositoryRef {
  readonly project: string;
  readonly name: string;
}

/** A repository row of qits-githost, as far as it names the repository. */
export interface NamedRow {
  readonly id?: string;
  readonly name?: string | null;
  readonly projectSlug?: string | null;
}

/** The repository `name` of the project `project`; undefined while either is not known. */
export const repositoryRef = (
  project: string | null | undefined,
  name: string | null | undefined,
): RepositoryRef | undefined => (project && name ? { project, name } : undefined);

/** The repository `row` names; undefined for a row without a name, or without its project's slug. */
export const refOf = (row: NamedRow | null | undefined): RepositoryRef | undefined =>
  repositoryRef(row?.projectSlug, row?.name);

/** `ref` as the key of a map: `qits/qits-ci-service`. A slug holds no slash, so no two are alike. */
export const repositoryKey = (ref: RepositoryRef): string => `${ref.project}/${ref.name}`;

/**
 * A repository to ask qits-githost for: by its project and name, or by its id where the answer it
 * comes from says nothing else (a release request's pin into a sibling, `SubmoduleChangesDto`).
 */
export type AskedRepository = RepositoryRef | string;

/** An {@link AskedRepository} as one string: `qits/qits-ci-service`, or the id. */
export const askedKey = (repository: AskedRepository): string =>
  typeof repository === 'string' ? repository : repositoryKey(repository);

/**
 * Whether both name the same repository: the `equal` of a computed one, so that reading the
 * repositories again, which makes a new object of the same names, asks for nothing again.
 */
export const sameRepository = (
  a: AskedRepository | null | undefined,
  b: AskedRepository | null | undefined,
): boolean => a === b || (!!a && !!b && askedKey(a) === askedKey(b));

/** How qits-githost takes it: the name as `{repoId}` with the project's slug as `?project=`. */
export const githostAddress = (
  repository: AskedRepository,
): { path: { repoId: string }; query: { project?: string } } =>
  typeof repository === 'string'
    ? { path: { repoId: repository }, query: {} }
    : { path: { repoId: repository.name }, query: { project: repository.project } };

/**
 * Whether `event`, one of qits-githost's (`SCMPublishCommit`, `SCMPublishTag`), is about the
 * repository `row`: by its `projectId` (the project's slug) and `repoName` together, or by its
 * `repoId`. The id stays for a push to the storage address, whose event names neither, and for one
 * to a former name of the repository; an event never matches by the name alone.
 */
export function namesRepository(event: WithPayload, row: NamedRow | null | undefined): boolean {
  if (!row) return false;
  const ref = refOf(row);
  if (
    ref &&
    payloadField(event, 'repoName') === ref.name &&
    payloadField(event, 'projectId') === ref.project
  ) {
    return true;
  }
  return !!row.id && payloadField(event, 'repoId') === row.id;
}
