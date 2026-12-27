import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject } from '@angular/core';
import { AssigneeFilter } from '$core/work/assignee-filter';
import { SelectedWork } from '$core/work/selected-work';
import { Spinner } from '$ui/components/spinner/spinner';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { WorkList } from '$patterns/work/work-list/work-list';

/**
 * A project's finished work, at `/projects/<slug>/work/archive`: everything in a final state (Done
 * or Dropped), nested as on the board, in the same groups the backlog uses. The one work page that
 * reads the closed items (`SelectedWork.wantClosed`, the whole list, qits-5108), while it shows.
 */
@Component({
  selector: 'app-work-archive-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PageLayoutComponent, Spinner, WorkList],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-6 pb-12">
      <app-page-layout title="Archive">
        <ui-spinner [state]="work.state()" class="min-h-48">
          <app-work-list [tree]="archived()" view="archive" />
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class WorkArchivePage {
  protected readonly work = inject(SelectedWork);
  private readonly filter = inject(AssigneeFilter);

  protected readonly archived = computed(() => this.filter.graph().tree('archive'));

  constructor() {
    // The open project's work is read once a page wants it (`SelectedWork`, qits-2146); the
    // Archive's holds the closed items, which only the whole list has (qits-5108).
    this.work.wantClosed(inject(DestroyRef));
  }
}
