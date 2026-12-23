import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import {
  aboutPreparerOf,
  PREPARER_EVENTS,
  PREPARER_PURPOSE,
  preparerCommand,
  preparerLast,
  preparerMemory,
  preparerState,
  preparerWithoutStep,
} from '$core/release/preparers';
import type { ReleasePreparer } from '$core/release/preparers.consumes';
import { RELEASE_PREPARERS } from '$core/release/preparers.operations';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { ticking } from '$core/time/clock';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * A target's release preparer (qits-4253, `section[app-target-preparer]`), inside its card's
 * Leases: what it is in a sentence, its lease's state and since when, why it waits (the service's
 * words), its memory, and the steps that run or wait there (Now) and the last that ended (Last).
 * The card draws it while Leases are open, so `RELEASE_PREPARERS` is read when they open. The
 * answer holds every target's preparer; the block keeps its own target's (two for a moment, while
 * one replaces the other). A preparer that holds memory without a step says so and is never idle:
 * a release image's push runs there without being a step.
 *
 * A failed read says so, with Retry, and leaves the card's leases as they are. No preparer is a
 * sentence; while the target holds a preparer's lease (`leased`) that the answer lacks (qits-release
 * keeps qits-system's reading 5 s), it says that instead.
 *
 * **A preparer whose target is gone is shown nowhere in this app**, on purpose: it has no card, it
 * is a leftover lease that holds nothing, and finding it would cost the page a read before anyone
 * opens Leases. `qits targets leases` lists it, and qits-system is where it is ended.
 *
 * Staleness (qits-1270): `TargetLeaseChanged` and `ReleaseRequestStepChanged` (either spelling)
 * naming the target → the preparers, debounced 1 s. No polling: only the clock moves (`ticking`),
 * while a step runs there.
 */
@Component({
  selector: 'section[app-target-preparer]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, EmptyText, LoadFailure, QitsEntity, QitsEntityList, QitsField, Spinner],
  host: {
    class: 'flex flex-col gap-1 text-sm',
    '[attr.aria-label]': "name() + ' preparer'",
  },
  template: `
    @if (preparers.status() === 'error') {
      <h3 class="m-0 text-sm font-semibold text-fg">Preparer</h3>
      <ui-load-failure
        message="This target’s preparer could not be read."
        (retry)="preparers.reload()"
      />
    } @else {
      <ui-spinner [state]="state()" class="min-h-8">
        <div class="flex flex-col gap-3" [qitsEntityList]="preparers">
          @for (preparer of own(); track preparer.leaseId) {
            <div
              class="flex flex-col gap-1"
              [qitsEntity]="preparer"
              entityKey="leaseId"
              data-preparer
            >
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="m-0 text-sm font-semibold text-fg">Preparer</h3>
                <ui-chip
                  [label]="stateOf(preparer.state).label"
                  [tone]="stateOf(preparer.state).tone"
                  [fieldOf]="preparer"
                  [qitsField]="marks.state"
                />
                @if (preparer.startedAt) {
                  <span
                    class="text-xs text-fg-soft"
                    [fieldOf]="preparer"
                    [qitsField]="marks.startedAt"
                    >since {{ instant(preparer.startedAt) }}</span
                  >
                }
              </div>
              <p class="m-0 text-fg-soft">{{ purpose }}</p>
              @if (preparer.detail) {
                <p
                  class="m-0 wrap-anywhere text-fg-soft"
                  [fieldOf]="preparer"
                  qitsField="detail"
                  data-detail
                >
                  {{ preparer.detail }}
                </p>
              }
              <dl class="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
                <dt class="font-semibold text-fg">Memory</dt>
                <dd
                  class="m-0 wrap-anywhere"
                  [fieldOf]="preparer"
                  [qitsField]="marks.memory"
                  data-memory
                >
                  {{ memory(preparer) }}
                </dd>
                <dt class="font-semibold text-fg">Now</dt>
                <dd class="m-0 wrap-anywhere" [fieldOf]="preparer" [qitsField]="marks.now" data-now>
                  @if (preparer.commands?.length) {
                    <ul class="m-0 flex list-none flex-col gap-0.5 p-0">
                      @for (command of preparer.commands; track command.stepId) {
                        <li>{{ said(command, now()) }}</li>
                      }
                    </ul>
                  } @else {
                    {{ withoutStep(preparer) }}
                  }
                </dd>
                <dt class="font-semibold text-fg">Last</dt>
                <dd
                  class="m-0 wrap-anywhere"
                  [fieldOf]="preparer"
                  [qitsField]="marks.last"
                  data-last
                >
                  {{ last(preparer) }}
                </dd>
              </dl>
            </div>
          } @empty {
            <div uiEmptyText>
              <h3 class="m-0 text-sm font-semibold text-fg">Preparer</h3>
              <p class="m-0 text-fg-soft" data-none>
                {{
                  leased()
                    ? 'qits-release does not report this target’s preparer yet.'
                    : 'This target has no preparer.'
                }}
              </p>
            </div>
          }
        </div>
      </ui-spinner>
    }
  `,
})
export class TargetPreparer {
  /** The target whose preparer it shows. */
  readonly targetId = input.required<string>();
  /** The target's name, for the section's label. */
  readonly name = input.required<string>();
  /** Whether the target's leases hold a preparer's. */
  readonly leased = input(false);

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Every target's preparer; read again after this target's lease or a step there changed. */
  protected readonly preparers = qitsResource(
    RELEASE_PREPARERS,
    () => (this.browser && this.targetId() ? {} : undefined),
    {
      refreshOn: {
        names: PREPARER_EVENTS,
        when: (event) => aboutPreparerOf(event, this.targetId()),
        debounceMs: 1_000,
      },
    },
  );

  /** This target's own. */
  protected readonly own = computed((): readonly ReleasePreparer[] =>
    ((this.preparers.hasValue() ? this.preparers.value()?.preparers : undefined) ?? []).filter(
      (preparer) => preparer.targetId === this.targetId(),
    ),
  );

  protected readonly state = computed(() => loadState(this.preparers));

  /** The time a running step's seconds are counted to. */
  protected readonly now = ticking(() =>
    this.own().some((preparer) =>
      preparer.commands?.some((command) => command.state === 'RUNNING'),
    ),
  );

  protected readonly purpose = PREPARER_PURPOSE;
  protected readonly instant = formatInstant;
  protected readonly stateOf = preparerState;
  protected readonly memory = preparerMemory;
  protected readonly said = preparerCommand;
  protected readonly withoutStep = preparerWithoutStep;
  protected readonly last = (preparer: ReleasePreparer) => preparerLast(preparer);
  protected readonly marks = MARKS;
}

/** What the block derives from a preparer rather than shows as is. */
const MARKS = {
  state: { derived: ['state'] },
  startedAt: { derived: ['startedAt'] },
  memory: { derived: ['memoryHeldMb', 'memoryAskedMb', 'memoryLimitMb', 'state', 'commands'] },
  now: { derived: ['commands', 'memoryHeldMb', 'memoryAskedMb'] },
  last: { derived: ['lastCommand'] },
} as const;
