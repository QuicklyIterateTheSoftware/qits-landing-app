import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import type { StoredRepositories } from '$core/code/code.consumes';
import { STORED_REPOSITORIES } from '$core/code/code.operations';
import { PLATFORM_REPOSITORIES } from '$core/code/history.operations';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The repositories the git host stores that no project names any more, at
 * `/projects/<slug>/setup/orphaned-repositories` (qits-3051, the root page of
 * qits-githost-frontend), reached from Setup. Orphans are a fact of the whole git host, not of the
 * open project: the page is under Setup because that is where a project's repository admin lives.
 * A row shows the storage id, which is no address and cannot be cloned, and whether its default
 * branch is protected. Cleaning one up is qits-projects' work; this page only shows them.
 *
 * One the git host cannot read (`unreadable`, qits-4766) is marked "Damaged", with a warning that it
 * is no leftover to delete: its files may still hold work.
 *
 * Reads, in the browser only: every stored repository (qits-githost's `STORED_REPOSITORIES`) and
 * every repository the platform names (`PLATFORM_REPOSITORIES`, the githost's copy of qits-projects'
 * rows since qits-3387); an orphan is a stored id the second does not hold. The copy follows
 * qits-projects' rows with up to a minute of lag, so a repository created in that minute can show
 * as orphaned until Refresh.
 *
 * Staleness (qits-1270): no event says a repository was stored or forgotten; Refresh reads both
 * again.
 */
@Component({
  selector: 'app-orphaned-repositories-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[60rem] px-6 pt-8 pb-12">
      <app-page-layout title="Orphaned repositories" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          Repositories the git host stores that no project names any more. Nothing links to them,
          backs them up or cleans them up. The storage id is no address and cannot be cloned.
        </p>
        <ui-load-failure
          message="The stored repositories could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="refresh()"
        />
        <ui-spinner
          [state]="state()"
          class="min-h-32"
          [class.hidden]="state() === 'error'"
          [qitsEntityList]="stored"
        >
          <p
            class="mt-0 mb-3 text-sm text-fg-soft"
            [qitsEntityList]="catalogue"
            [fieldOf]="storedAnswer()"
            [qitsField]="marks.count"
            data-lede
          >
            {{ lede() }}
          </p>
          <div class="overflow-x-auto rounded-md border border-line">
            <table
              class="w-full border-collapse text-left text-sm"
              aria-label="Orphaned repositories"
            >
              <thead class="bg-surface-muted text-xs text-fg-muted">
                <tr>
                  <th class="px-3 py-1.5 font-semibold">Storage id</th>
                  <th class="px-3 py-1.5 font-semibold">Default branch</th>
                </tr>
              </thead>
              <tbody>
                @for (repository of orphans(); track repository.id) {
                  <tr class="border-t border-line-subtle" [qitsEntity]="repository" entityKey="id">
                    <td
                      class="px-3 py-1.5 font-mono text-xs break-all"
                      [fieldOf]="repository"
                      qitsField="id"
                    >
                      {{ repository.id }}
                      @if (repository.unreadable) {
                        <div
                          class="mt-1 font-sans break-normal"
                          [fieldOf]="repository"
                          [qitsField]="marks.unreadable"
                          data-damaged
                        >
                          <ui-chip label="Damaged" tone="failed" />
                          <span class="ml-1 text-danger">
                            The git host cannot read this repository. Do not delete it as a
                            leftover: it may still hold work.
                          </span>
                        </div>
                      }
                    </td>
                    <td
                      class="px-3 py-1.5 text-fg-soft"
                      [fieldOf]="repository"
                      [qitsField]="marks.protect"
                    >
                      {{ repository.protectDefaultBranch ? 'protected' : 'not protected' }}
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td
                      uiEmptyText
                      colspan="2"
                      class="px-3 py-8 text-center text-fg-muted"
                      data-none
                    >
                      No orphaned repositories: the platform names everything the git host stores.
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class OrphanedRepositoriesPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The data marks of what the page computes from its reads (qits-2141). */
  protected readonly marks = {
    count: { derived: ['repositories'] },
    protect: { derived: ['protectDefaultBranch'] },
    unreadable: { derived: ['unreadable'] },
  } as const;

  /** Every repository the git host stores. */
  protected readonly stored = qitsResource(STORED_REPOSITORIES, () =>
    this.browser ? {} : undefined,
  );

  /** Every repository the platform names. */
  protected readonly catalogue = qitsResource(PLATFORM_REPOSITORIES, () =>
    this.browser ? {} : undefined,
  );

  protected readonly storedAnswer = computed(
    (): Partial<StoredRepositories> =>
      (this.stored.hasValue() ? this.stored.value() : undefined) ?? {},
  );

  /** The stored repositories no project names. */
  protected readonly orphans = computed(() => {
    const named = new Set(
      ((this.catalogue.hasValue() ? this.catalogue.value() : undefined)?.repositories ?? []).map(
        (repository) => repository.id,
      ),
    );
    return (this.storedAnswer().repositories ?? []).filter(
      (repository) => !named.has(repository.id),
    );
  });

  protected readonly lede = computed(() => {
    const stored = this.storedAnswer().repositories?.length ?? 0;
    const orphaned = this.orphans().length;
    const damaged = this.orphans().filter((repository) => repository.unreadable).length;
    const lede = `${stored} ${stored === 1 ? 'repository' : 'repositories'} stored, ${
      orphaned === 0 ? 'none' : orphaned
    } of them orphaned.`;
    return damaged
      ? `${lede} ${damaged} of the orphaned ${damaged === 1 ? 'is' : 'are'} damaged.`
      : lede;
  });

  /** Both reads: an error in either, else loading until both are read. */
  protected readonly state = computed((): LoadState => {
    const stored = loadState(this.stored);
    const catalogue = loadState(this.catalogue);
    if (stored === 'error' || catalogue === 'error') return 'error';
    return stored === 'loaded' && catalogue === 'loaded' ? 'loaded' : 'loading';
  });

  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.refresh() },
  ];

  protected refresh(): void {
    this.stored.reload();
    this.catalogue.reload();
  }
}
