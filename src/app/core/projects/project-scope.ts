import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, linkedSignal, PLATFORM_ID } from '@angular/core';
import { projectOfIdea } from '$core/ideas/idea-ids';
import { projectOfItem } from '$core/work/work-ids';
import type { LoadState } from '$ui/components/spinner/spinner';
import { projectSlugOf, SelectedProject } from './selected-project';

/** The query parameter of `/work` and `/releases` that names a chosen project; repeated for several. */
export const PROJECT_PARAM = 'project';

/**
 * The projects a merged read is of, by their slugs; **empty is all of them**. What reads nothing at
 * all (no page asks, or a slug is unknown) has `undefined` in its place.
 */
export type ProjectSet = readonly string[];

/** `projects` as the query of a door that takes `project` repeated: nothing for all of them. */
export function projectQuery(projects: ProjectSet): { project?: string[] } {
  return projects.length ? { [PROJECT_PARAM]: [...projects] } : {};
}

/** Whether both name the same projects, in the same order. */
export function sameProjects(a: ProjectSet | undefined, b: ProjectSet | undefined): boolean {
  return a === b || (!!a && !!b && a.length === b.length && a.every((slug, i) => slug === b[i]));
}

/** The two sections of the root that show the work and the releases of all projects. */
export type ScopeSection = 'work' | 'releases';

/** Where an address is, as far as it says of which projects its page shows things. */
export type Place =
  /** A page of the open project. */
  | { readonly kind: 'project'; readonly slug: string }
  /** A list of the Work or Releases section, and the projects its query chose. */
  | { readonly kind: 'list'; readonly section: ScopeSection; readonly chosen: ProjectSet }
  /** One item's, request's or build's page; its own project, where its id tells it. */
  | { readonly kind: 'detail'; readonly section: ScopeSection; readonly own: string | undefined }
  | { readonly kind: 'elsewhere' };

/** What a page's address says of its projects ({@link Place}). */
export function placeOf(url: string): Place {
  const slug = projectSlugOf(url);
  if (slug !== undefined) return { kind: 'project', slug };
  const [path, query = ''] = url.split('#')[0].split('?');
  const [section, page, id, sub] = path.split('/').filter(Boolean);
  if (section !== 'work' && section !== 'releases') return { kind: 'elsewhere' };
  if (section === 'work' && page === 'detail') {
    return { kind: 'detail', section, own: projectOfItem(decoded(id)) };
  }
  if (section === 'work' && page === 'ideas' && id === 'detail') {
    return { kind: 'detail', section, own: projectOfIdea(decoded(sub)) };
  }
  if (section === 'releases' && id !== undefined)
    return { kind: 'detail', section, own: undefined };
  const named = new URLSearchParams(query).getAll(PROJECT_PARAM);
  return {
    kind: 'list',
    section,
    chosen: [...new Set(named.map((one) => one.trim()).filter(Boolean))].sort(),
  };
}

function decoded(segment: string | undefined): string | undefined {
  try {
    return segment && decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The projects of a page, and those chosen by the filter that its links keep. */
interface Scope {
  readonly place: Place;
  readonly projects: ProjectSet | undefined;
  readonly chosen: ProjectSet;
}

/**
 * Of which projects the page shows work and releases (qits-5892), told by the address alone:
 *
 * - a list of `/work` or `/releases`: those its repeated `?project=` names, or all;
 * - a page below `/projects/<slug>`: that one;
 * - the page of one item, request or build at the root: what the list it was opened from showed, so
 *   that going back reads nothing again. Without such a list, or when that did not have the item's
 *   project, the item's project (its id names it), or all for a request or a build;
 * - any other page: none, and nothing of it is read.
 *
 * `SelectedWork`, `WrapperClosings`, `AssigneeFilter`, `ProjectReleaseRequests` and the pages of
 * both sections read by {@link asked}, one request each, whatever is chosen. An unknown slug asks for
 * nothing: the list says so ({@link unknown}), and never shows all projects in its place.
 */
@Injectable({ providedIn: 'root' })
export class ProjectScope {
  private readonly selected = inject(SelectedProject);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  private readonly scope = linkedSignal<Place, Scope>({
    source: () => placeOf(this.selected.url()),
    computation: (place, previous) => scopeAt(place, previous?.value),
  });

  /** The projects the page shows, empty for all; undefined where it shows none. */
  readonly projects = computed(() => this.scope().projects, { equal: sameProjects });

  /** What the filter chose, empty for all: links between the pages of both sections keep it. */
  readonly chosen = computed(() => this.scope().chosen, { equal: sameProjects });

  /** The query of such a link; `project` is null where nothing is chosen, which drops it. */
  readonly query = computed((): { readonly project: readonly string[] | null } => {
    const chosen = this.chosen();
    return { project: chosen.length ? chosen : null };
  });

  /** The section the page is in, a list of it or one thing's page; undefined outside both. */
  readonly section = computed((): ScopeSection | undefined => {
    const { place } = this.scope();
    return place.kind === 'list' || place.kind === 'detail' ? place.section : undefined;
  });

  /** Whether the open page is a list of the Work or Releases section. */
  readonly isList = computed(() => this.scope().place.kind === 'list');

  /** Whether a row says which project it is of: unless the page shows exactly one. */
  readonly showsProject = computed(
    () => this.scope().place.kind !== 'project' && this.projects()?.length !== 1,
  );

  /** The slugs asked for that no project has, once the projects are read. */
  readonly unknown = computed((): ProjectSet => {
    if (this.selected.listState() !== 'loaded') return [];
    const known = new Set(this.selected.listed().map((project) => project.slug));
    return (this.projects() ?? []).filter((slug) => !known.has(slug));
  });

  /**
   * The projects to read by, empty for all: in the browser only (the server render has no token), and
   * for named ones only once the list of projects has them all.
   */
  readonly asked = computed(
    (): ProjectSet | undefined => {
      const projects = this.projects();
      if (!this.browser || !projects) return undefined;
      if (!projects.length) return projects;
      return this.selected.listState() === 'loaded' && !this.unknown().length
        ? projects
        : undefined;
    },
    { equal: sameProjects },
  );

  /** What a read by {@link asked} waits for: loaded once it may be made, an error when it never is. */
  readonly state = computed((): LoadState => {
    if (this.asked()) return 'loaded';
    if (!this.projects()?.length) return 'loading';
    return this.selected.listState() === 'error' || this.unknown().length ? 'error' : 'loading';
  });
}

function scopeAt(place: Place, before: Scope | undefined): Scope {
  switch (place.kind) {
    case 'project':
      return { place, projects: [place.slug], chosen: [] };
    case 'list':
      return { place, projects: place.chosen, chosen: place.chosen };
    case 'elsewhere':
      return { place, projects: undefined, chosen: [] };
    case 'detail': {
      const own: ProjectSet = place.own === undefined ? [] : [place.own];
      const from = before?.place.kind;
      if (!before?.projects || (from !== 'list' && from !== 'detail')) {
        return { place, projects: own, chosen: [] };
      }
      const { projects, chosen } = before;
      const has = !projects.length || place.own === undefined || projects.includes(place.own);
      return { place, projects: has ? projects : own, chosen };
    }
  }
}
