import { ChangeDetectionStrategy, Component } from '@angular/core';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { EventsList } from '$patterns/events/events-list/events-list';

/**
 * The platform's domain events across every project (qits-2906), at `/events`: the Events list
 * (`app-events-list`) with no project's scope, so with no `attr=projectid`. The owner's ruling: what
 * sits under a project's navigation is that project's, and events across projects belong to the
 * root navigation only, so the sidebar shows this page's entry (Events, `open-sidebar-events`)
 * while no project is open. The filters, paging and live frames are the list's; its rows link
 * nothing, since an event does not say which project's slug it is under.
 */
@Component({
  selector: 'app-events-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [EventsList, PageLayoutComponent],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Events">
        <app-events-list [scope]="null" />
      </app-page-layout>
    </div>
  `,
})
export class EventsPage {}
