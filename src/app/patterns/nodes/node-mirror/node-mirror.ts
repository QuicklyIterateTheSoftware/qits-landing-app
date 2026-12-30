import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import type { MirrorManager, MirrorPart } from '../../../api/nodes';
import { pollRead } from '$core/events/poll-while';
import {
  hasOpenReset,
  isMirrorSwitching,
  MIRROR_PARTS,
  mirrorAdminSignal,
  mirrorStateTone,
} from '$core/nodes/node-mirror';
import { NODE_RESOURCES_POLL_MS } from '$core/nodes/node-resources';
import { followChanged, readSettled } from '$core/events/live-changes';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { nodesRefusal, READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import {
  DELETE_MIRROR_RESET,
  NODE_MIRROR_PUT,
  NODE_MIRROR_READ,
  NODE_MIRROR_RESET,
} from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

/**
 * The mirror of one node, for its page (`/nodes/:node`, qits-5792, nodes-control contract §23):
 * who runs it (`agent` or `runner`), whether it serves and which parts are ready, the three
 * addresses containers on the node reach it at, any replacement wait, failed image or error, and
 * open resets.
 *
 * Administrators (`qits:admin`, `qits:admin-agent`, `qits:desk-admin`, decoded from the access
 * token's `groups` claim) can switch between runner and agent (with an inline confirmation warning
 * that running steps finish first and that it can take about 2 hours), reset git, packages or
 * images while the agent runs it, and cancel an open reset. Viewers without an admin role see the
 * state without any action buttons.
 *
 * Staleness (qits-1270): refreshed when nodes-control's live stream (`followNodes`) names nodes, and
 * without it on `NODES_EVENTS`; after every write, on page Refresh, and via `pollRead` (`pollWhile`)
 * while visible.
 */
@Component({
  selector: 'app-node-mirror',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, Chip, LoadFailure, QitsEntity, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="mirror-heading" data-node-mirror-section>
      <h2
        id="mirror-heading"
        class="m-0 mb-2 flex flex-wrap items-center gap-2 text-base font-semibold"
      >
        Mirror
        @if (mirror(); as shown) {
          <span
            class="inline-flex flex-wrap items-center gap-2"
            [qitsEntity]="shown.node"
            entityKey="target"
            [entitySource]="read"
          >
            @if (shown.reported; as reported) {
              <ui-chip
                [label]="servingChipLabel(shown.serves, reported.state)"
                [tone]="stateTone(shown.serves, reported.state)"
                [fieldOf]="shown"
                [qitsField]="{ derived: ['serves', 'reported.state'] }"
                data-mirror-state
              />
              @if (switching(shown)) {
                <ui-chip
                  [label]="'switching to ' + shown.manager"
                  tone="waiting"
                  [fieldOf]="shown"
                  [qitsField]="{ derived: ['manager', 'reported.manager'] }"
                  data-mirror-switching
                />
              }
            } @else {
              <ui-chip
                label="not reported"
                tone="neutral"
                [fieldOf]="shown"
                [qitsField]="{ derived: ['reported'] }"
                data-mirror-state
              />
            }
          </span>
        }
      </h2>

      @if (forbidden()) {
        <p
          class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
          role="alert"
        >
          {{ readForbiddenText }}
        </p>
      } @else {
        <ui-load-failure
          message="The mirror could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="reload()"
        />
        <ui-spinner [state]="state()" class="min-h-12" [class.hidden]="state() === 'error'">
          @if (mirror(); as shown) {
            <div
              [qitsEntity]="shown.node"
              entityKey="target"
              [entitySource]="read"
              class="grid gap-4"
            >
              @if (!shown.reported) {
                <p
                  class="m-0 max-w-[45rem] text-sm text-fg-soft"
                  [fieldOf]="shown"
                  [qitsField]="{ derived: ['reported'] }"
                  data-mirror-unreported
                >
                  The agent of this node has not reported its mirror yet. It may be from before
                  nodes-18, or the node has no Docker.
                </p>
              }

              <dl class="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
                <dt class="text-fg-muted">Manager</dt>
                <dd
                  class="m-0"
                  [fieldOf]="shown"
                  [qitsField]="{ derived: ['manager', 'reported.manager', 'switchedAt'] }"
                  data-mirror-manager
                >
                  @if (shown.reported; as reported) {
                    @if (switching(shown)) {
                      <span>{{ reported.manager }} → {{ shown.manager }}</span>
                      <span class="text-fg-muted"> (switch pending)</span>
                    } @else {
                      <span>{{ reported.manager }}</span>
                    }
                  } @else {
                    <span>{{ shown.manager }}</span>
                  }
                  @if (shown.switchedAt; as at) {
                    <span class="text-fg-muted"> · switched {{ minute(at) }}</span>
                  }
                </dd>

                <dt class="text-fg-muted">Image</dt>
                <dd
                  class="m-0 break-all"
                  [fieldOf]="shown"
                  [qitsField]="{ derived: ['image', 'version', 'reported.image'] }"
                  data-mirror-image
                >
                  <span class="font-mono">{{ shown.reported?.image ?? shown.image }}</span>
                  @if (shown.version; as pin) {
                    <span class="text-fg-muted"> (pinned to {{ pin }})</span>
                  }
                  @if (shown.reported?.image && shown.reported?.image !== shown.image) {
                    <span class="block text-xs text-fg-muted">
                      Configured: <span class="font-mono">{{ shown.image }}</span>
                    </span>
                  }
                </dd>

                @if (shown.reported; as reported) {
                  <dt class="text-fg-muted">Serving</dt>
                  <dd
                    class="m-0 flex flex-wrap items-center gap-2"
                    [fieldOf]="shown"
                    [qitsField]="{
                      derived: [
                        'serves',
                        'reported.state',
                        'reported.serves.git',
                        'reported.serves.packages',
                        'reported.serves.images',
                      ],
                    }"
                    data-mirror-serving
                  >
                    <span>{{ shown.serves ? 'serves' : reported.state }}</span>
                    @for (part of parts; track part) {
                      <ui-chip
                        [label]="part + ': ' + (reported.serves[part] ? 'ready' : 'not ready')"
                        [tone]="reported.serves[part] ? 'ok' : 'waiting'"
                        [attr.data-mirror-part]="part"
                      />
                    }
                  </dd>

                  <dt class="text-fg-muted">Git address</dt>
                  <dd
                    class="m-0 font-mono break-all"
                    [fieldOf]="shown"
                    [qitsField]="{ derived: ['reported.addresses.git'] }"
                    data-mirror-address="git"
                  >
                    {{ reported.addresses?.git ?? '–' }}
                  </dd>

                  <dt class="text-fg-muted">Packages address</dt>
                  <dd
                    class="m-0 font-mono break-all"
                    [fieldOf]="shown"
                    [qitsField]="{ derived: ['reported.addresses.packages'] }"
                    data-mirror-address="packages"
                  >
                    {{ reported.addresses?.packages ?? '–' }}
                  </dd>

                  <dt class="text-fg-muted">Images address</dt>
                  <dd
                    class="m-0 font-mono break-all"
                    [fieldOf]="shown"
                    [qitsField]="{ derived: ['reported.addresses.images'] }"
                    data-mirror-address="images"
                  >
                    {{ reported.addresses?.images ?? '–' }}
                  </dd>
                }
              </dl>

              @if (shown.reported?.replacement; as replacement) {
                <div
                  class="rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                  role="status"
                  [fieldOf]="shown"
                  [qitsField]="{
                    derived: [
                      'reported.replacement.waits',
                      'reported.replacement.since',
                      'reported.replacement.until',
                      'reported.replacement.image',
                    ],
                  }"
                  data-mirror-replacement
                >
                  <p class="m-0 font-medium">{{ replacement.waits }}</p>
                  <p class="mt-1 mb-0 text-xs">
                    Waiting since {{ minute(replacement.since) }}
                    @if (replacement.until; as until) {
                      · deadline {{ minute(until) }}
                    }
                    · target image <span class="font-mono">{{ replacement.image }}</span>
                  </p>
                </div>
              }

              @if (shown.reported?.problem; as problem) {
                <p
                  class="m-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger"
                  role="status"
                  [fieldOf]="shown"
                  [qitsField]="{ derived: ['reported.problem'] }"
                  data-mirror-problem
                >
                  {{ problem }}
                </p>
              }

              @if (shown.reported?.failed; as failed) {
                <div
                  class="rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger"
                  role="status"
                  [fieldOf]="shown"
                  [qitsField]="{
                    derived: [
                      'reported.failed.image',
                      'reported.failed.why',
                      'reported.failed.until',
                    ],
                  }"
                  data-mirror-failed
                >
                  <p class="m-0 font-medium">
                    Image <span class="font-mono">{{ failed.image }}</span> failed and the previous
                    one was restored: {{ failed.why }}
                  </p>
                  <p class="mt-1 mb-0 text-xs">
                    Not tried again before {{ minute(failed.until) }}.
                  </p>
                </div>
              }

              @if (shown.reported?.resetWaits; as waits) {
                <p
                  class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                  role="status"
                  [fieldOf]="shown"
                  [qitsField]="{ derived: ['reported.resetWaits'] }"
                  data-mirror-reset-waits
                >
                  Reset waiting: {{ waits }}
                </p>
              }

              @if (openParts(shown).length > 0) {
                <div
                  class="text-sm text-fg-soft"
                  [fieldOf]="shown"
                  [qitsField]="{
                    derived: [
                      'resets.git',
                      'resets.packages',
                      'resets.images',
                      'reported.resets.git',
                      'reported.resets.packages',
                      'reported.resets.images',
                    ],
                  }"
                  data-mirror-open-resets
                >
                  Open resets:
                  @for (part of openParts(shown); track part) {
                    <ui-chip class="ml-1" [label]="part + ' reset open'" tone="waiting" />
                  }
                </div>
              }

              @if (isAdmin()) {
                <div class="grid gap-3" data-mirror-actions>
                  @if (switchTarget(shown); as target) {
                    @if (confirmingSwitch()) {
                      <div
                        class="max-w-[45rem] rounded-md border border-warning-line bg-warning-soft px-4 py-3 text-sm text-fg"
                        role="alertdialog"
                        aria-labelledby="mirror-switch-heading"
                        aria-describedby="mirror-switch-text"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['manager', 'reported'] }"
                        data-mirror-switch-confirm
                      >
                        <h3 id="mirror-switch-heading" class="mt-0 mb-1 text-sm font-semibold">
                          Switch mirror to {{ target }}
                        </h3>
                        <p id="mirror-switch-text" class="mt-0 mb-3">
                          Running release steps finish first, and the mirror’s data is kept. The
                          switch can take about 2 hours.
                        </p>
                        <div class="flex flex-wrap gap-2">
                          <ui-action-button [action]="confirmSwitchAction(target)" />
                          <ui-action-button [action]="cancelSwitchAction" />
                        </div>
                      </div>
                    } @else {
                      <div
                        class="flex flex-wrap gap-2"
                        [fieldOf]="shown"
                        [qitsField]="{ derived: ['manager', 'reported'] }"
                      >
                        <ui-action-button [action]="askSwitchAction(target)" />
                      </div>
                    }
                  }

                  @if (shown.manager === 'agent') {
                    <div class="grid gap-2" data-mirror-resets>
                      <div class="flex flex-wrap items-center gap-2">
                        @for (part of parts; track part) {
                          @if (isResetOpen(shown, part)) {
                            <ui-action-button [action]="cancelResetAction(part)" />
                          } @else {
                            <ui-action-button [action]="askResetAction(part)" />
                          }
                        }
                      </div>

                      @if (confirmingReset(); as part) {
                        <div
                          class="max-w-[45rem] rounded-md border border-warning-line bg-warning-soft px-4 py-3 text-sm text-fg"
                          role="alertdialog"
                          aria-labelledby="mirror-reset-heading"
                          aria-describedby="mirror-reset-text"
                          data-mirror-reset-confirm
                        >
                          <h3 id="mirror-reset-heading" class="mt-0 mb-1 text-sm font-semibold">
                            Reset {{ part }} mirror
                          </h3>
                          <p id="mirror-reset-text" class="mt-0 mb-3">
                            The {{ part }} part is emptied and refilled from the platform. Releases
                            on this node are slower for a while, and the reset waits up to an hour
                            for running steps to finish.
                          </p>
                          <div class="flex flex-wrap gap-2">
                            <ui-action-button [action]="confirmResetAction(part)" />
                            <ui-action-button [action]="cancelResetConfirmAction" />
                          </div>
                        </div>
                      }
                    </div>
                  }

                  @if (refusal(); as text) {
                    <p class="m-0 text-sm text-danger" role="alert" data-mirror-refusal>
                      {{ text }}
                    </p>
                  }
                </div>
              }
            </div>
          }
        </ui-spinner>
      }
    </section>
  `,
})
export class NodeMirror {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followNodes();

  /** The node's name. */
  readonly node = input.required<string>();

  protected readonly read = qitsResource(
    readSettled(NODE_MIRROR_READ, this.live),
    () => (this.browser && this.node() ? { path: { node: this.node() } } : undefined),
    { refreshOn: nodesRefresh(this.live) },
  );
  protected readonly mirror = computed(() =>
    this.read.hasValue() ? this.read.value() : undefined,
  );
  protected readonly state = computed(() => loadState(this.read));
  protected readonly forbidden = computed(() => readForbidden(this.read));
  protected readonly isAdmin = mirrorAdminSignal();

  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly parts = MIRROR_PARTS;
  protected readonly minute = utcMinute;
  protected readonly switching = isMirrorSwitching;
  protected readonly stateTone = mirrorStateTone;
  protected readonly isResetOpen = hasOpenReset;

  private readonly switchingMirror = qitsMutation(NODE_MIRROR_PUT);
  private readonly resettingPart = qitsMutation(NODE_MIRROR_RESET);
  private readonly cancellingReset = qitsMutation(DELETE_MIRROR_RESET);

  protected readonly confirmingSwitch = signal(false);
  protected readonly confirmingReset = signal<MirrorPart | null>(null);
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);

  protected readonly cancelSwitchAction: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.confirmingSwitch.set(false),
  };

  protected readonly cancelResetConfirmAction: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.confirmingReset.set(null),
  };

  constructor() {
    followChanged(this.live, this.read);
    pollRead([this.read], NODE_RESOURCES_POLL_MS);
  }

  reload(): void {
    this.read.reload();
  }

  protected servingChipLabel(serves: boolean, reportedState: string): string {
    if (serves) return 'serves';
    return reportedState === 'serves' ? 'not serving' : reportedState;
  }

  protected openParts(shown: Parameters<typeof hasOpenReset>[0]): readonly MirrorPart[] {
    return MIRROR_PARTS.filter((part) => hasOpenReset(shown, part));
  }

  protected switchTarget(shown: {
    manager: MirrorManager;
    reported: object | null;
  }): MirrorManager | null {
    if (shown.manager === 'runner' && shown.reported !== null) return 'agent';
    if (shown.manager === 'agent') return 'runner';
    return null;
  }

  protected askSwitchAction(target: MirrorManager): Action {
    return {
      label: `Switch to ${target}…`,
      variant: 'muted',
      disabled: this.busy(),
      callback: () => {
        this.refusal.set(null);
        this.confirmingReset.set(null);
        this.confirmingSwitch.set(true);
      },
    };
  }

  protected confirmSwitchAction(target: MirrorManager): Action {
    return {
      label: this.busy() ? 'Switching…' : `Switch to ${target}`,
      variant: 'success',
      disabled: this.busy(),
      callback: () => void this.switchTo(target),
    };
  }

  protected askResetAction(part: MirrorPart): Action {
    return {
      label: `Reset ${part}…`,
      variant: 'muted',
      disabled: this.busy(),
      callback: () => {
        this.refusal.set(null);
        this.confirmingSwitch.set(false);
        this.confirmingReset.set(part);
      },
    };
  }

  protected confirmResetAction(part: MirrorPart): Action {
    return {
      label: this.busy() ? 'Resetting…' : `Reset ${part}`,
      variant: 'danger',
      disabled: this.busy(),
      callback: () => void this.resetPart(part),
    };
  }

  protected cancelResetAction(part: MirrorPart): Action {
    return {
      label: `Cancel ${part} reset`,
      variant: 'muted',
      disabled: this.busy(),
      callback: () => void this.cancelReset(part),
    };
  }

  private async switchTo(manager: MirrorManager): Promise<void> {
    this.busy.set(true);
    this.refusal.set(null);
    try {
      await this.switchingMirror.run({ path: { node: this.node() }, body: { manager } });
      this.confirmingSwitch.set(false);
      this.reload();
    } catch (error) {
      this.refusal.set(nodesRefusal(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async resetPart(part: MirrorPart): Promise<void> {
    this.busy.set(true);
    this.refusal.set(null);
    try {
      await this.resettingPart.run({ path: { node: this.node() }, body: { part } });
      this.confirmingReset.set(null);
      this.reload();
    } catch (error) {
      this.refusal.set(nodesRefusal(error));
    } finally {
      this.busy.set(false);
    }
  }

  private async cancelReset(part: MirrorPart): Promise<void> {
    this.busy.set(true);
    this.refusal.set(null);
    try {
      await this.cancellingReset.run({ path: { node: this.node(), part } });
      this.reload();
    } catch (error) {
      this.refusal.set(nodesRefusal(error));
    } finally {
      this.busy.set(false);
    }
  }
}
