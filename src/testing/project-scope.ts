import { computed, isSignal, signal, type Signal, type ValueProvider } from '@angular/core';
import { ProjectScope, type ProjectSet } from '$core/projects/project-scope';

/**
 * A page of `projects` (none for all) with no address, for a spec that renders or injects a part of
 * one outside the router: every read by `ProjectScope` is asked for at once, for those projects. A
 * signal changes the page's projects as a navigation would; undefined in it is a page that shows none.
 */
export function testProjectScope(
  projects: ProjectSet | Signal<ProjectSet | undefined> = [],
): ValueProvider {
  const shown = isSignal(projects) ? projects : signal<ProjectSet | undefined>(projects);
  const scope: { readonly [K in keyof ProjectScope]: ProjectScope[K] } = {
    projects: shown,
    chosen: computed(() => shown() ?? []),
    query: computed(() => ({ project: shown()?.length ? shown()! : null })),
    section: signal('work'),
    isList: signal(true),
    showsProject: computed(() => shown()?.length !== 1),
    unknown: signal([]),
    asked: shown,
    state: computed(() => (shown() ? 'loaded' : 'loading')),
  };
  return { provide: ProjectScope, useValue: scope };
}
