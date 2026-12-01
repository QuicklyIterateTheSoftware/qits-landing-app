import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import type { EventsScope } from '$core/events/project-events';
import { SelectedProject } from '$core/projects/selected-project';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { EventsList } from '$patterns/events/events-list/events-list';

/**
 * A project's domain events (qits-2312), at `/projects/<slug>/events`: the Events list
 * (`app-events-list`, `patterns/events/events-list/`) scoped to the open project: read by its slug
 * (`attr=projectid=<slug>`, which qits-events answers with events naming it by slug or id,
 * qits-2947), live frames naming its slug or its id (epic qits-2909). The list, its
 * filters, its paging, its live frames and its exits are the pattern's; the notifications panel
 * reads the same first page while the project is open (qits-2906). The root's Events page
 * (`/events`) mounts the same list across projects.
 */
@Component({
  selector: 'app-project-events-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EventsList, PageLayoutComponent],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Events">
        <app-events-list [scope]="scope()" />
      </app-page-layout>
    </div>
  `,
})
export class ProjectEventsPage {
  private readonly selected = inject(SelectedProject);

  /** The open project, once it is loaded; nothing is read before. */
  protected readonly scope = computed((): EventsScope | undefined => {
    const project = this.selected.project();
    return project ? { id: project.id, slug: project.slug } : undefined;
  });
}
