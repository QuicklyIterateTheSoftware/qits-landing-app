import { isPlatformBrowser } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
} from '@qits/angular';
import { deleteAtLabel, orphanKey, orphanSize } from '$core/nodes/node-containers';
import { nodesRefusal, READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import type { OrphanEntry } from '$core/nodes/nodes.consumes';
import { ORPHAN_LIST, ORPHAN_REMOVE } from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** The derived marks of the table's cells. */
const marks = {
  size: { derived: ['sizeBytes'] },
  since: { derived: ['since'] },
  deleteAt: { derived: ['deleteAt'] },
  state: { derived: ['state'] },
} as const;

/**
 * The orphans of every node, at `/nodes/-/orphans` (qits-5341; `-` is no node's name): the containers
 * and volumes with a label of the network that nobody has a placement for (nodes-control's contract
 * §14.7). Each with its node (linking its page), kind, name, size (volumes, once measured), the
 * consumer that had it last, since when, when it goes by itself (`never` for one that nobody is known
 * to have given up, for example after the control service lost its database) and its state. Remove
 * takes it now, for ever, with everything in it: asked first, an administrator's (qits:admin,
 * qits:admin-agent, qits:desk-admin); a refusal says which roles it needs (`nodesRefusal`).
 *
 * Staleness (qits-1270): nodes-control announces no orphan, nor its removal: Refresh and a Remove read
 * the list again; nothing polls.
 */
@Component({
  selector: 'app-node-orphans-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout title="Orphans" [actions]="actions">
        <p class="mt-0 mb-4 max-w-[48rem] text-sm text-fg-soft">
          Containers and volumes on the nodes that nobody has a placement for any more. The volume
          of a container that was given up is removed by itself a week later. One that nobody is
          known to have given up stays until somebody removes it.
        </p>
        @if (forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          <ui-load-failure
            message="The orphans could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="reload()"
          />
          <ui-spinner [state]="state()" class="min-h-16" [class.hidden]="state() === 'error'">
            @if (refusal(); as text) {
              <p class="mt-0 mb-2 text-sm text-danger" role="alert" data-orphan-refusal>
                {{ text }}
              </p>
            }
            @if (rows().length) {
              <!-- The size container: 100cqw below is its visible width, however far the table scrolls. -->
              <div class="@container relative overflow-x-auto">
                <table class="w-full border-collapse text-left text-sm" aria-label="Orphans">
                  <thead>
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th class="py-1.5 pr-3 font-semibold">Node</th>
                      <th class="py-1.5 pr-3 font-semibold">Kind</th>
                      <th class="py-1.5 pr-3 font-semibold">Name</th>
                      <th class="py-1.5 pr-3 font-semibold">Size</th>
                      <th class="py-1.5 pr-3 font-semibold">Last consumer</th>
                      <th class="py-1.5 pr-3 font-semibold">Since</th>
                      <th class="py-1.5 pr-3 font-semibold">Removed by itself</th>
                      <th class="py-1.5 pr-3 font-semibold">State</th>
                      <th class="py-1.5 font-semibold"><span class="sr-only">Remove</span></th>
                    </tr>
                  </thead>
                  <tbody [qitsEntityList]="list">
                    @for (row of rows(); track key(row)) {
                      <tr
                        class="border-b border-line-subtle align-top"
                        [qitsEntity]="row"
                        entityKey="id"
                        [attr.data-orphan]="key(row)"
                      >
                        <td class="py-1.5 pr-3">
                          <a
                            class="text-accent"
                            [qitsExit]="leaving.node"
                            [exitParams]="{ node: row.node.target }"
                            [fieldOf]="row"
                            qitsField="node.target"
                            >{{ row.node.target }}</a
                          >
                        </td>
                        <td class="py-1.5 pr-3" [fieldOf]="row" qitsField="kind">
                          {{ row.kind }}
                        </td>
                        <td
                          class="py-1.5 pr-3 font-mono text-xs break-all"
                          [fieldOf]="row"
                          qitsField="name"
                        >
                          {{ row.name }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap"
                          [fieldOf]="row"
                          [qitsField]="marks.size"
                        >
                          {{ size(row) }}
                        </td>
                        <td class="py-1.5 pr-3" [fieldOf]="row" qitsField="consumer">
                          {{ row.consumer ?? '–' }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap"
                          [fieldOf]="row"
                          [qitsField]="marks.since"
                        >
                          {{ minute(row.since) }}
                        </td>
                        <td
                          class="py-1.5 pr-3 whitespace-nowrap"
                          [fieldOf]="row"
                          [qitsField]="marks.deleteAt"
                          data-delete-at
                        >
                          {{ deleteAt(row) }}
                        </td>
                        <td class="py-1.5 pr-3">
                          <ui-chip
                            [label]="row.state"
                            [tone]="row.state === 'removing' ? 'waiting' : 'neutral'"
                            [fieldOf]="row"
                            [qitsField]="marks.state"
                          />
                        </td>
                        <td class="py-1.5 whitespace-nowrap">
                          @if (row.state !== 'removing') {
                            <button
                              type="button"
                              [class]="button"
                              [attr.aria-label]="'Remove ' + row.kind + ' ' + row.name"
                              [attr.aria-expanded]="confirming() === key(row)"
                              (click)="ask(row)"
                            >
                              Remove…
                            </button>
                          }
                        </td>
                      </tr>
                      @if (confirming() === key(row)) {
                        <tr class="border-b border-line-subtle" data-confirm>
                          <td colspan="9" class="p-0">
                            <div #question class="sticky left-0 w-[100cqw] py-1.5 text-right">
                              <span class="mr-2 text-xs text-danger" role="status"
                                >Everything in it is lost for ever.</span
                              >
                              <button
                                type="button"
                                [class]="dangerButton"
                                [disabled]="busy()"
                                (click)="remove(row)"
                              >
                                {{ busy() ? 'Removing…' : 'Remove it' }}
                              </button>
                              <button type="button" [class]="button" (click)="confirming.set(null)">
                                Keep it
                              </button>
                            </div>
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [qitsEntityList]="list">
                No node has an orphan.
              </p>
            }
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class NodeOrphansPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly leaving = outcomes('leave-node-orphans', { node: exit('nodes/:node') });

  protected readonly marks = marks;
  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly button =
    'mr-1 cursor-pointer rounded-md border border-line bg-surface px-2 py-0.5 text-xs font-semibold text-fg-soft hover:bg-surface-muted disabled:cursor-default disabled:opacity-60 aria-expanded:bg-accent-soft aria-expanded:text-fg';
  protected readonly dangerButton =
    'mr-1 cursor-pointer rounded-md border border-danger-line bg-danger-soft px-2 py-0.5 text-xs font-semibold text-danger hover:bg-surface-muted disabled:cursor-default disabled:opacity-60';

  protected readonly list = qitsResource(ORPHAN_LIST, () => (this.browser ? {} : undefined));
  protected readonly rows = computed(
    (): readonly OrphanEntry[] => (this.list.hasValue() ? this.list.value() : undefined) ?? [],
  );
  protected readonly state = computed(() => loadState(this.list));
  protected readonly forbidden = computed(() => readForbidden(this.list));

  protected readonly confirming = signal<string | null>(null);
  /** The open confirmation. It opens below its row, so the page scrolls to it when it is not seen. */
  private readonly question = viewChild<ElementRef<HTMLElement>>('question');
  private readonly showQuestion = afterRenderEffect(() =>
    this.question()?.nativeElement.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }),
  );
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);
  private readonly removal = qitsMutation(ORPHAN_REMOVE);

  protected readonly key = orphanKey;
  protected readonly size = orphanSize;
  protected readonly deleteAt = deleteAtLabel;
  protected readonly minute = utcMinute;

  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.reload() },
  ];

  protected reload(): void {
    this.list.reload();
  }

  protected ask(row: OrphanEntry): void {
    this.refusal.set(null);
    this.confirming.set(orphanKey(row));
  }

  protected async remove(row: OrphanEntry): Promise<void> {
    this.busy.set(true);
    try {
      await this.removal.run({ path: { node: row.node.target, kind: row.kind, id: row.id } });
    } catch (error) {
      this.refusal.set(nodesRefusal(error));
    } finally {
      this.busy.set(false);
      this.confirming.set(null);
    }
    this.reload();
  }
}
