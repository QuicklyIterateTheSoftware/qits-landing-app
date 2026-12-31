import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { QitsEntity, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import { followChanged, readSettled } from '$core/events/live-changes';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import { nodesRefusal, READ_FORBIDDEN, readForbidden } from '$core/nodes/nodes-refusals';
import { BACKUP_READ, BACKUP_STORE_PUT, RESTORE_TEST_PUT } from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

/** Chip tone for the backup store container state. */
function backupStateTone(state: string): 'ok' | 'waiting' | 'failed' | 'neutral' {
  if (state === 'running') return 'ok';
  if (state === 'pending') return 'waiting';
  if (state === 'error' || state === 'stopped') return 'failed';
  return 'neutral';
}

/**
 * Backup store host (`:443` mTLS) and off-host restore-test controls for an ordinary node on
 * `/nodes/:node` (qits-6063). Hidden on `public-endpoint` nodes by `NodePage`.
 *
 * Reads `GET /nodes/api/backup` for live backup host state (canonical URL, storage path,
 * certificate expiry, problem, reported timestamp) and restore-test readiness, and writes via
 * `PUT /nodes/api/nodes/{node}/backup-store` and `PUT /nodes/api/nodes/{node}/restore-test`.
 */
@Component({
  selector: 'app-node-backup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, Chip, LoadFailure, QitsEntity, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="backup-heading" data-node-backup-section>
      <h2
        id="backup-heading"
        class="m-0 mb-2 flex flex-wrap items-center gap-2 text-base font-semibold"
      >
        Backup
        @if (thisBackupHost(); as host) {
          <span [qitsEntity]="host" entityKey="target" [entitySource]="read">
            <ui-chip
              [label]="'backup store: ' + host.state"
              [tone]="stateTone(host.state)"
              [fieldOf]="host"
              [qitsField]="{ derived: ['state'] }"
              data-backup-store-chip
            />
          </span>
        } @else if (backupStore()) {
          <ui-chip label="backup store" tone="ok" data-backup-store-chip />
        }
        @if (restoreTest()) {
          <ui-chip label="restore test" tone="ok" data-restore-test-chip />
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
          message="The backup configuration could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="reload()"
        />
        <ui-spinner [state]="state()" class="min-h-12" [class.hidden]="state() === 'error'">
          <div class="grid gap-5">
            <div class="grid gap-2" data-backup-store-block>
              <div>
                <h3 class="m-0 text-sm font-semibold">Backup store (:443)</h3>
                <p class="mt-0 mb-0 text-xs text-fg-muted">
                  Managed :443 mTLS backup store host. At most one ordinary Docker node may host it.
                </p>
              </div>

              @if (thisBackupHost(); as host) {
                <div
                  [qitsEntity]="host"
                  entityKey="target"
                  [entitySource]="read"
                  class="grid gap-2"
                >
                  <dl class="m-0 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
                    <dt class="text-fg-muted">State</dt>
                    <dd class="m-0">
                      <ui-chip
                        [label]="host.state"
                        [tone]="stateTone(host.state)"
                        [fieldOf]="host"
                        [qitsField]="{ derived: ['state'] }"
                        data-backup-host-state
                      />
                    </dd>

                    <dt class="text-fg-muted">URL</dt>
                    <dd
                      class="m-0 font-mono break-all"
                      [fieldOf]="host"
                      qitsField="url"
                      data-backup-host-url
                    >
                      {{ host.url }}
                    </dd>

                    <dt class="text-fg-muted">Storage path</dt>
                    <dd
                      class="m-0 font-mono break-all"
                      [fieldOf]="host"
                      qitsField="path"
                      data-backup-host-path
                    >
                      {{ host.path }}
                    </dd>

                    <dt class="text-fg-muted">Certificate expires</dt>
                    <dd
                      class="m-0"
                      [fieldOf]="host"
                      [qitsField]="{ derived: ['certNotAfter'] }"
                      data-backup-host-cert
                    >
                      {{ host.certNotAfter ? minute(host.certNotAfter) : 'Pending issuance' }}
                    </dd>

                    <dt class="text-fg-muted">Last reported</dt>
                    <dd
                      class="m-0"
                      [fieldOf]="host"
                      [qitsField]="{ derived: ['reportedAt'] }"
                      data-backup-host-reported
                    >
                      {{ host.reportedAt ? minute(host.reportedAt) : 'Not reported yet' }}
                    </dd>
                  </dl>

                  @if (host.problem; as problem) {
                    <p
                      class="m-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger"
                      role="status"
                      [fieldOf]="host"
                      qitsField="problem"
                      data-backup-host-problem
                    >
                      {{ problem }}
                    </p>
                  }
                </div>
              } @else if (otherBackupHost(); as other) {
                <p
                  class="m-0 text-sm text-fg-soft"
                  [qitsEntity]="other"
                  entityKey="target"
                  [entitySource]="read"
                  [fieldOf]="other"
                  [qitsField]="{ derived: ['target', 'url'] }"
                  data-backup-other-host
                >
                  Hosted on <span class="font-semibold">{{ other.target }}</span> (<span
                    class="font-mono break-all"
                    >{{ other.url }}</span
                  >). Disable it there before moving the backup store here.
                </p>
              } @else {
                <p class="m-0 text-sm text-fg-muted" data-backup-store-inactive>
                  Not hosting the backup store.
                </p>
              }

              <div class="flex flex-wrap items-center gap-3">
                <ui-action-button [action]="backupStoreAction()" />
                @if (!backupStore() && !dockerReady()) {
                  <span class="text-xs text-fg-muted" data-backup-store-no-docker>
                    Requires Docker on this node.
                  </span>
                }
              </div>

              @if (storeRefusal(); as text) {
                <p class="m-0 text-sm text-danger" role="alert" data-backup-store-refusal>
                  {{ text }}
                </p>
              }
            </div>

            <div class="grid gap-2" data-restore-test-block>
              <div>
                <h3 class="m-0 text-sm font-semibold">Restore test</h3>
                <p class="mt-0 mb-0 text-xs text-fg-muted">
                  Eligible to run off-host restore tests using Docker (Swarm is not required).
                </p>
              </div>

              @if (restoreTestEntry(); as entry) {
                <div
                  [qitsEntity]="entry"
                  entityKey="target"
                  [entitySource]="read"
                  class="flex flex-wrap items-center gap-2 text-sm text-fg-soft"
                  data-restore-test-status
                >
                  <ui-chip label="eligible" tone="ok" />
                  <ui-chip
                    [label]="entry.online ? 'online' : 'offline'"
                    [tone]="entry.online ? 'ok' : 'waiting'"
                    [fieldOf]="entry"
                    [qitsField]="{ derived: ['online'] }"
                  />
                  <ui-chip
                    [label]="entry.dockerReady ? 'Docker ready' : 'Docker not ready'"
                    [tone]="entry.dockerReady ? 'ok' : 'waiting'"
                    [fieldOf]="entry"
                    [qitsField]="{ derived: ['dockerReady'] }"
                  />
                </div>
              } @else if (restoreTest()) {
                <div class="flex flex-wrap items-center gap-2 text-sm text-fg-soft">
                  <ui-chip label="eligible" tone="ok" />
                </div>
              } @else {
                <p class="m-0 text-sm text-fg-muted" data-restore-test-inactive>
                  Not enabled for off-host restore tests.
                </p>
              }

              <div class="flex flex-wrap items-center gap-3">
                <ui-action-button [action]="restoreTestAction()" />
                @if (!restoreTest() && !dockerReady()) {
                  <span class="text-xs text-fg-muted" data-restore-test-no-docker>
                    Requires Docker on this node.
                  </span>
                }
              </div>

              @if (restoreRefusal(); as text) {
                <p class="m-0 text-sm text-danger" role="alert" data-restore-test-refusal>
                  {{ text }}
                </p>
              }
            </div>
          </div>
        </ui-spinner>
      }
    </section>
  `,
})
export class NodeBackup {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followNodes();

  /** The node's name. */
  readonly node = input.required<string>();
  /** Whether this node is configured as the backup store host. */
  readonly backupStore = input.required<boolean>();
  /** Whether this node is eligible for off-host restore tests. */
  readonly restoreTest = input.required<boolean>();
  /** Whether Docker answered at the node's last report. */
  readonly dockerReady = input.required<boolean>();
  /** Emitted after a role change succeeds so the node detail page reloads. */
  readonly changed = output<void>();

  protected readonly read = qitsResource(
    readSettled(BACKUP_READ, this.live),
    () => (this.browser && this.node() ? {} : undefined),
    { refreshOn: nodesRefresh(this.live) },
  );
  protected readonly config = computed(() =>
    this.read.hasValue() ? this.read.value() : undefined,
  );
  protected readonly state = computed(() => loadState(this.read));
  protected readonly forbidden = computed(() => readForbidden(this.read));

  protected readonly thisBackupHost = computed(() => {
    const host = this.config()?.backupHost;
    return host && host.target === this.node() ? host : null;
  });
  protected readonly otherBackupHost = computed(() => {
    const host = this.config()?.backupHost;
    return host && host.target !== this.node() ? host : null;
  });
  protected readonly restoreTestEntry = computed(() => {
    const entries = this.config()?.restoreTestNodes ?? [];
    return entries.find((entry) => entry.target === this.node()) ?? null;
  });

  protected readonly readForbiddenText = READ_FORBIDDEN;
  protected readonly minute = utcMinute;
  protected readonly stateTone = backupStateTone;

  private readonly puttingStore = qitsMutation(BACKUP_STORE_PUT);
  private readonly puttingRestore = qitsMutation(RESTORE_TEST_PUT);

  private readonly storeBusy = signal(false);
  private readonly restoreBusy = signal(false);
  protected readonly storeRefusal = signal<string | null>(null);
  protected readonly restoreRefusal = signal<string | null>(null);

  protected readonly backupStoreAction = computed((): Action => {
    const enabled = this.backupStore();
    return {
      label: this.storeBusy()
        ? enabled
          ? 'Disabling…'
          : 'Enabling…'
        : enabled
          ? 'Disable backup store'
          : 'Enable backup store',
      variant: 'muted',
      disabled: this.storeBusy() || (!enabled && !this.dockerReady()),
      callback: () => void this.toggleBackupStore(!enabled),
    };
  });

  protected readonly restoreTestAction = computed((): Action => {
    const enabled = this.restoreTest();
    return {
      label: this.restoreBusy()
        ? enabled
          ? 'Disabling…'
          : 'Enabling…'
        : enabled
          ? 'Disable restore test'
          : 'Enable restore test',
      variant: 'muted',
      disabled: this.restoreBusy() || (!enabled && !this.dockerReady()),
      callback: () => void this.toggleRestoreTest(!enabled),
    };
  });

  constructor() {
    followChanged(this.live, this.read);
  }

  reload(): void {
    this.read.reload();
  }

  private async toggleBackupStore(enabled: boolean): Promise<void> {
    this.storeBusy.set(true);
    this.storeRefusal.set(null);
    try {
      await this.puttingStore.run({ path: { node: this.node() }, body: { enabled } });
      this.read.reload();
      this.changed.emit();
    } catch (error) {
      this.storeRefusal.set(nodesRefusal(error));
    } finally {
      this.storeBusy.set(false);
    }
  }

  private async toggleRestoreTest(enabled: boolean): Promise<void> {
    this.restoreBusy.set(true);
    this.restoreRefusal.set(null);
    try {
      await this.puttingRestore.run({ path: { node: this.node() }, body: { enabled } });
      this.read.reload();
      this.changed.emit();
    } catch (error) {
      this.restoreRefusal.set(nodesRefusal(error));
    } finally {
      this.restoreBusy.set(false);
    }
  }
}
