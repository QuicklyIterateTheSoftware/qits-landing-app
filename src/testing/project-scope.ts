import { signal, type ValueProvider } from '@angular/core';
import { ProjectScope, type ProjectSet } from '$core/projects/project-scope';

/**
 * A page of `projects` (none for all) with no address, for a spec that renders or injects a part of
 * one outside the router: every read by `ProjectScope` is asked for at once, for those projects.
 */
export function testProjectScope(projects: ProjectSet = []): ValueProvider {
  const scope: Pick<
    ProjectScope,
    | 'projects'
    | 'chosen'
    | 'query'
    | 'section'
    | 'isList'
    | 'showsProject'
    | 'unknown'
    | 'asked'
    | 'state'
  > = {
    projects: signal(projects),
    chosen: signal(projects),
    query: signal({ project: projects.length ? projects : null }),
    section: signal('work'),
    isList: signal(true),
    showsProject: signal(projects.length !== 1),
    unknown: signal([]),
    asked: signal(projects),
    state: signal('loaded'),
  };
  return { provide: ProjectScope, useValue: scope };
}
