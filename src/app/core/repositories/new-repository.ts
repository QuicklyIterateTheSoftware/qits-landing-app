import { QitsApiError } from '@qits/angular';
import type { CreateProjectRepository } from '../../api/githost';

/** How a repository is added: born blank on the git host, or attached from a clone url. */
export type CreateMode = 'blank' | 'attach';

/** An archetype a project's component can have, with the name a person reads. */
export interface RepositoryType {
  readonly archetype: CreatableArchetype;
  readonly label: string;
}

/**
 * The types a new repository can be: the component archetypes. PROJECT, SERVICE_TEMPLATE, FORK
 * and AGENT_CONFIG are not components of a project, so the githost refuses them.
 */
export const REPOSITORY_TYPES: readonly RepositoryType[] = [
  { archetype: 'SERVICE', label: 'Service' },
  { archetype: 'DAEMON', label: 'Daemon' },
  { archetype: 'LIBRARY', label: 'Library' },
  { archetype: 'APP', label: 'App' },
  { archetype: 'FRONTEND', label: 'Frontend' },
  { archetype: 'CLI', label: 'Command line tool' },
  { archetype: 'IMAGE', label: 'Image' },
];

/** `components`: the layout's own first segment, so never a component. */
const COMPONENTS = 'components';

/** A name the git host can serve: letters, digits, dots, dashes and underscores; no `.git`. */
export function isGitSafeName(name: string): boolean {
  return /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(name) && !name.endsWith('.git');
}

/** Whether `component` can be a wrapper directory (an empty one is "let the project decide"). */
export function isComponentName(component: string): boolean {
  return isGitSafeName(component) && component !== COMPONENTS;
}

/** The last path segment of a clone url, without `.git`: the name the repository gets. */
export function basename(url: string): string {
  return (
    url
      .trim()
      .replace(/\.git$/, '')
      .split(/[/:]/)
      .filter((part) => part.length > 0)
      .pop() ?? ''
  );
}

/** The archetypes the githost creates: every one but PROJECT, the wrapper's. */
export type CreatableArchetype = NonNullable<CreateProjectRepository['archetype']>;

/** What the form holds. */
export interface NewRepository {
  readonly mode: CreateMode;
  readonly archetype: CreatableArchetype | '';
  readonly name: string;
  readonly url: string;
  readonly component: string;
}

/** The name the repository will have: the typed one, or the clone url's basename. */
export function nameOf(form: NewRepository): string {
  return form.mode === 'blank' ? form.name.trim() : basename(form.url);
}

/**
 * Where the wrapper will mount it, as `.gitmodules` will spell it. A stated component decides it;
 * without one the project decides, `components/<name>/<name>` in the component layout.
 */
export function wrapperPreview(form: NewRepository): string {
  const name = nameOf(form) || '<name>';
  const component = form.component.trim();
  return `${COMPONENTS}/${component || name}/${name}`;
}

/**
 * Why attaching cannot be sent: the githost, the writer of repositories since qits-3388, creates
 * blank repositories only, and qits-projects' attach from a clone url went with its route
 * (qits-3841).
 */
export const ATTACH_UNOFFERED =
  'The git host creates blank repositories only: attaching a clone url is not offered.';

/** Why the form cannot be sent yet, or null when it can. */
export function formProblem(form: NewRepository): string | null {
  if (!form.archetype) return 'Pick a type.';
  if (form.mode === 'blank') {
    if (!form.name.trim()) return 'Type a name.';
    if (!isGitSafeName(form.name.trim())) return 'That name cannot be a git host repository.';
  } else {
    return ATTACH_UNOFFERED;
  }
  const component = form.component.trim();
  if (component && !isComponentName(component)) return 'That component cannot be a directory.';
  return null;
}

/**
 * The create's params: the blank repository's name and archetype, and a component only when one
 * is stated. The githost takes the project's id or slug as `project`.
 */
export function createRepositoryParams(project: string, form: NewRepository) {
  const component = form.component.trim();
  return {
    path: { project },
    body: {
      name: form.name.trim(),
      archetype: form.archetype as CreatableArchetype,
      ...(component ? { component } : {}),
    },
  };
}

/** Why a create was refused, for a person: the service's `detail`, else by status. */
export function createRefusal(error: unknown): string {
  if (error instanceof QitsApiError) {
    const message = (error.error as { detail?: unknown } | undefined)?.detail;
    if (typeof message === 'string' && message.trim()) return message.trim();
    if (error.status === 401 || error.status === 403) {
      return 'Your session may not add repositories to this project.';
    }
    return `The repository was not added: the service answered ${error.status}.`;
  }
  return 'The repository was not added: the service could not be reached.';
}
