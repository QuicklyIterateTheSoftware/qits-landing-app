import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { refreshOn } from '$core/events/refresh-on';
import { projectQuery, ProjectScope } from '$core/projects/project-scope';
import { SelectedProject } from '$core/projects/selected-project';
import { loadState } from '$core/resources/load-state';
import { owedReload } from '$core/resources/owed-reload';
import {
  changesOrphanedWork,
  ORPHANED_WORK_EVENTS,
  orphanedWorkFailure,
} from '$core/work/orphaned-work';
import { ORPHANED_WORK } from '$core/work/orphaned-work.operations';
import { formatWorkStatus } from '$core/work/work-statuses';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { ProjectTag } from '$patterns/projects/project-tag/project-tag';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { Tag } from '$ui/components/tag/tag';

/**
 * The Orphaned tab, at `/work/orphaned` (qits-5036): the work of the chosen
 * projects, or of all, that is assigned to a user or an agent that no longer exists and is not verified or closed yet, the newest
 * change first. qits-projects' issue about it links here, so the address must stay. Each item says
 * its status, its old holder, its last change and, once the platform has seen it, since when the
 * holder is gone. Its title opens its page (`open-orphaned-item` `open`), where the holder is
 * changed.
 *
 * When qits-projects cannot tell (a 503), its message shows, never "none". A failed read again
 * keeps the items under the message.
 *
 * Staleness (qits-1270): `ORPHANED_WORK_EVENTS` (an item of theirs moved, assigned or created;
 * an agent or a user gone) → the list, debounced 1 s. No event says that the platform has now seen
 * a holder gone, or that an item was renamed: those show on the next read.
 */
@Component({
  selector: 'app-work-orphaned-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    LoadFailure,
    PageLayoutComponent,
    ProjectTag,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
    Tag,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-6 pb-12">
      <app-page-layout title="Orphaned">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          Work assigned to a user or an agent that no longer exists, and not verified or closed yet.
          Open an item to change who holds it.
        </p>
        <ui-load-failure
          class="mb-4"
          [message]="failure()"
          [class.hidden]="!failure()"
          (retry)="retry()"
        />
        <ui-spinner
          [state]="state()"
          class="min-h-48"
          [class.hidden]="state() === 'error'"
          [qitsEntityList]="orphans"
        >
          <ul
            class="m-0 list-none flex-col gap-2 p-0"
            [class]="items().length ? 'flex' : 'hidden'"
            aria-label="Orphaned work"
          >
            @for (item of items(); track item.qualifiedId) {
              <li
                class="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-md border border-line bg-surface p-3 text-sm"
                [qitsEntity]="item"
                entityKey="qualifiedId"
              >
                <a
                  class="min-w-56 flex-1 text-fg no-underline wrap-anywhere hover:underline"
                  [qitsExit]="opening.open"
                  [exitParams]="{ id: item.qualifiedId ?? '' }"
                >
                  <span
                    class="mr-1 font-mono text-xs text-fg-muted"
                    [fieldOf]="item"
                    qitsField="qualifiedId"
                    >{{ item.qualifiedId }}</span
                  >&ngsp;<span class="font-medium" [fieldOf]="item" qitsField="title">{{
                    item.title
                  }}</span>
                </a>
                <app-project-tag
                  [fieldOf]="item"
                  qitsField="projectSlug"
                  [slug]="item.projectSlug"
                />
                <dl class="m-0 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-xs text-fg-soft">
                  <div>
                    <dt class="sr-only">Status</dt>
                    <dd class="m-0">
                      <ui-tag
                        [fieldOf]="item"
                        [qitsField]="marks.status"
                        [label]="statusOf(item.status, item.blocked)"
                      />
                    </dd>
                  </div>
                  <div class="flex gap-1">
                    <dt>Old holder</dt>
                    <dd class="m-0 text-fg wrap-anywhere" [fieldOf]="item" qitsField="assignee">
                      {{ item.assignee }}
                    </dd>
                  </div>
                  <div class="flex gap-1">
                    <dt>Last change</dt>
                    <dd class="m-0 text-fg" [fieldOf]="item" [qitsField]="marks.updatedAt">
                      {{ item.updatedAt | date: 'd MMM y, HH:mm' : 'UTC' }}
                    </dd>
                  </div>
                  @if (item.holderGoneSince) {
                    <div class="flex gap-1">
                      <dt>Gone since</dt>
                      <dd class="m-0 text-fg" [fieldOf]="item" [qitsField]="marks.goneSince">
                        {{ item.holderGoneSince | date: 'd MMM y, HH:mm' : 'UTC' }}
                      </dd>
                    </div>
                  }
                </dl>
              </li>
            }
          </ul>
          <p class="m-0 text-sm text-fg-muted" [class.hidden]="!none()">
            No orphaned work: everybody who holds work here still exists.
          </p>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class WorkOrphanedPage {
  private readonly selected = inject(SelectedProject);
  private readonly scope = inject(ProjectScope);

  protected readonly opening = outcomes('open-orphaned-item', {
    open: exit('work/detail/:id'),
  });

  /** The data marks of what the page computes from its read (qits-2141). */
  protected readonly marks = {
    status: { derived: ['status', 'blocked'] },
    updatedAt: { derived: ['updatedAt'] },
    goneSince: { derived: ['holderGoneSince'] },
  } as const;

  /** The orphaned work of the projects the page is of, in one read. */
  protected readonly orphans = qitsResource(
    ORPHANED_WORK,
    () => {
      const projects = this.scope.asked();
      return projects && { query: projectQuery(projects) };
    },
    { showsReloadError: true },
  );

  /** Reads it again; a read on its way gets one more after it. */
  private readonly reload = owedReload(this.orphans);

  protected readonly items = computed(() =>
    this.orphans.hasValue() ? (this.orphans.value()?.entities ?? []) : [],
  );

  /** Loading until the projects are known and their orphaned work answered; an error if either failed. */
  protected readonly state = computed((): LoadState => {
    const scope = this.scope.state();
    return scope === 'loaded' ? loadState(this.orphans) : scope;
  });

  /** Why the last read failed, the first or a later one; empty when it did not. */
  protected readonly failure = computed(() => {
    const error = this.state() === 'error' ? this.orphans.error() : this.orphans.reloadError();
    return this.state() === 'error' || error !== undefined ? orphanedWorkFailure(error) : '';
  });

  /** An answer said that nothing is orphaned, and no later read failed. */
  protected readonly none = computed(
    () => this.state() === 'loaded' && !this.items().length && !this.failure(),
  );

  constructor() {
    refreshOn({
      names: ORPHANED_WORK_EVENTS,
      when: (event) => changesOrphanedWork(event, this.scope.asked()),
      refresh: () => this.reload(),
    });
  }

  /** Reads again what failed: the project list, which the page waits for, or the orphaned work. */
  protected retry(): void {
    if (this.selected.listState() === 'error') this.selected.projects.reload();
    else this.reload();
  }

  /** A status as words, with `(blocked)` when blocked: `READY_FOR_DEV` is "ready for dev". */
  protected statusOf(status: string | null | undefined, blocked?: boolean | null): string {
    return formatWorkStatus(status, blocked, { words: true });
  }
}
