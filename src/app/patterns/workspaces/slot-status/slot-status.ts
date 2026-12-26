import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { ValueMarks } from '$ui/dom/value-marks';
import { QitsEntity, QitsField } from '@qits/angular';
import { isAdhoc } from '$core/workspaces/adhoc';
import type { SlotDetail } from '$core/workspaces/agents.consumes';
import {
  daemonState,
  nodeAway,
  placementNote,
  relativeSince,
  runtimeLabel,
} from '$core/workspaces/agent-labels';
import { AdhocLead } from '$patterns/workspaces/adhoc-lead/adhoc-lead';
import { AdminMark, ADMIN_AGENT_HINT } from '$ui/components/admin-mark/admin-mark';
import { AgentConfigurationWarning } from '$ui/components/agent-configuration-warning/agent-configuration-warning';
import { Chip, type ChipTone } from '$ui/components/chip/chip';

/** A container state's chip tone. */
const RUNTIME_TONES: Readonly<Record<string, ChipTone>> = {
  RUNNING: 'ok',
  STOPPED: 'neutral',
  PROVISIONING: 'waiting',
  QUEUED: 'waiting',
  FAILED: 'failed',
  UNAVAILABLE: 'failed',
};

/**
 * A slot's status strip (qits-workspaces-frontend's `status-strip`, read only): the container
 * (its state, where it is placed and why, its error, and a warning when it runs without the agent
 * configuration, qits-5154), the daemon (connected since when and its version; or not connected; or
 * no container to hold one), whether it is made for admin agents (qits-5065), how many agents it
 * hosts, and who leads an ad-hoc one (qits-4758). The verbs (start, stop, recreate) come with the
 * writes.
 *
 * No longer shows which runner a slot is placed on (epic qits-1481): qits-workspaces-service drops
 * `workspace.runner`, so `placementNote` says only that a slot waits or is offline, with no name.
 * A later change adds the execution target back from the lease. A workspace placed through
 * nodes-control (qits-5341) names its node instead, and "node away" while nodes-control has heard
 * nothing of that node (its runtime detail, shown beside it, says since when).
 *
 * It marks what it shows (qits-2141): the strip is the slot (`qitsEntity`, by `id`), each value its
 * field or the fields its words are derived from. The agents' count is the page's, not the slot's:
 * it carries the marks the page hands in (`hostedMarks`, qits-2146).
 */
@Component({
  selector: 'app-slot-status',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AdhocLead, AdminMark, AgentConfigurationWarning, Chip, QitsEntity, QitsField],
  host: { class: 'block' },
  template: `
    <dl
      class="m-0 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 rounded-md border border-line px-4 py-3 text-sm"
      aria-label="Status"
      [qitsEntity]="slot()"
      entityKey="id"
    >
      <dt class="font-semibold text-fg-soft">Container</dt>
      <dd class="m-0 flex flex-wrap items-center gap-2 text-fg">
        <ui-chip
          [label]="runtime()"
          [tone]="tone()"
          [fieldOf]="slot()"
          [qitsField]="{ derived: ['runtimeStatus'] }"
        />
        <span
          class="text-fg-muted"
          [fieldOf]="slot()"
          [qitsField]="{
            derived: [
              'placement',
              'home',
              'node',
              'runtimeStatus',
              'runtimeError',
              'queuedAt',
              'adhoc',
            ],
          }"
          data-placement
          >{{ placement() }}</span
        >
        @if (away()) {
          <ui-chip
            label="node away"
            tone="failed"
            [fieldOf]="slot()"
            [qitsField]="{ derived: ['home', 'runtimeError'] }"
            data-node-away
          />
        }
        @if (slot().runtimeError; as fault) {
          <span class="text-danger" role="alert" [fieldOf]="slot()" qitsField="runtimeError">{{
            fault
          }}</span>
        }
        @if (slot().agentConfigurationError; as reason) {
          <ui-agent-configuration-warning
            ><span [fieldOf]="slot()" qitsField="agentConfigurationError">{{
              reason
            }}</span></ui-agent-configuration-warning
          >
        }
      </dd>

      <dt class="font-semibold text-fg-soft">Daemon</dt>
      <dd class="m-0 flex flex-wrap items-center gap-2 text-fg">
        @switch (daemon()) {
          @case ('connected') {
            <span [fieldOf]="slot()" [qitsField]="{ derived: ['daemonConnectedAt'] }"
              >connected {{ daemonSince() }}
              @if (slot().daemonVersion; as version) {
                · version
                <code class="font-mono text-xs" [fieldOf]="slot()" qitsField="daemonVersion">{{
                  version
                }}</code>
              }
            </span>
            @if (slot().daemonOutdated) {
              <ui-chip
                label="outdated"
                tone="waiting"
                [fieldOf]="slot()"
                [qitsField]="{ derived: ['daemonOutdated'] }"
              />
            }
          }
          @case ('gone') {
            <span class="text-danger"
              >Not connected: files, terminals and the agent surface cannot work right now. It
              usually comes back on its own.</span
            >
          }
          @case ('not-running') {
            <span class="text-fg-muted">No container running, so there is no daemon to reach.</span>
          }
        }
      </dd>

      @if (hosted() !== undefined) {
        <dt class="font-semibold text-fg-soft">Agents</dt>
        <dd
          class="m-0 text-fg"
          [attr.data-qits-source]="hostedMarks()?.source"
          [attr.data-qits-item]="hostedMarks()?.item"
          [attr.data-qits-derived]="hostedMarks()?.derived"
        >
          {{ hostedLabel() }}
        </dd>
      }

      @if (adhoc()) {
        <dt class="font-semibold text-fg-soft">Leader</dt>
        <dd class="m-0 text-fg">
          <app-adhoc-lead
            [led]="slot()"
            [fieldOf]="slot()"
            [qitsField]="{ derived: ['adhoc', 'leader', 'host'] }"
          />
        </dd>
      }

      @if (slot().admin) {
        <dt class="font-semibold text-fg-soft">Admin</dt>
        <dd class="m-0 flex flex-wrap items-center gap-2 text-fg">
          <ui-admin-mark [fieldOf]="slot()" [qitsField]="{ derived: ['admin'] }" />
          <span class="text-fg-muted">{{ adminHint }}</span>
        </dd>
      }
    </dl>
  `,
})
export class SlotStatus {
  readonly slot = input.required<SlotDetail>();
  /** How many agents the slot hosts; the row is left out while unknown. */
  readonly hosted = input<number | undefined>(undefined);
  /**
   * The count's data marks (qits-2146): it is the page's read of the slot's agents, counted, which
   * the page marks (`valueMarks`) and the strip sets on the count as is.
   */
  readonly hostedMarks = input<ValueMarks | undefined>(undefined);

  protected readonly adminHint = ADMIN_AGENT_HINT;
  protected readonly runtime = computed(() => runtimeLabel(this.slot().runtimeStatus));
  protected readonly tone = computed(
    (): ChipTone => RUNTIME_TONES[this.slot().runtimeStatus ?? ''] ?? 'neutral',
  );
  protected readonly adhoc = computed(() => isAdhoc(this.slot()));
  protected readonly placement = computed(() => placementNote(this.slot()));
  protected readonly away = computed(() => nodeAway(this.slot()));
  protected readonly daemon = computed(() => daemonState(this.slot()));
  protected readonly daemonSince = computed(() => {
    const at = this.slot().daemonConnectedAt;
    return at ? relativeSince(at) : '';
  });
  protected readonly hostedLabel = computed(() => {
    const count = this.hosted() ?? 0;
    return count === 1 ? '1 agent' : `${count} agents`;
  });
}
