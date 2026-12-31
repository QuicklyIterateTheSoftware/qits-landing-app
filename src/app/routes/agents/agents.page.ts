import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  PLATFORM_ID,
} from '@angular/core';
import {
  exit,
  itemMark,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
  sourceMark,
} from '@qits/angular';
import { loadState } from '$core/resources/load-state';
import { ActiveAgents } from '$core/workspaces/active-agents';
import { placementNote, runtimeLabel } from '$core/workspaces/agent-labels';
import { ACTIVE_AGENTS, ACTIVE_SLOTS } from '$core/workspaces/agents.operations';
import { SLOT_EVENTS, WORKSPACE_REFRESH_DEBOUNCE_MS } from '$core/workspaces/workspace-events';
import { WorkspacePreviews } from '$core/workspaces/workspace-previews';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { AgentStatus } from '$patterns/agents/agent-status/agent-status';
import { AdhocLead } from '$patterns/workspaces/adhoc-lead/adhoc-lead';
import { AgentRow } from '$patterns/workspaces/agent-row/agent-row';
import { WorkspaceRef } from '$patterns/workspaces/workspace-ref/workspace-ref';
import { AdminMark } from '$ui/components/admin-mark/admin-mark';
import { Chip } from '$ui/components/chip/chip';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The Agents page, at `/agents` (epic qits-1681; of all projects since qits-5418). First the ACTIVE
 * agents — each a link to the agent's page (`agents/<agent id>`) — with how each runs, what each
 * waits on and, when one needs a person, why and what to do (`app-agent-status`). Then, under a
 * "Workspaces" heading, the slots, the workspaces agents run in — each a link to the slot's page
 * (`workspaces/<slot id>`, the declared exit `open-agents-slot` `slot`, epic qits-2000) —
 * with its project, container state, placement and how many ACTIVE agents it hosts. An ad-hoc agent
 * and its workspace (qits-4758) are marked with who leads them and on which machine
 * (`app-adhoc-lead`). Beside that heading, Targets opens the System section's Targets page
 * (`system/targets`, the declared exit `open-system-targets` `open`, qits-2351), where the execution
 * targets slots are placed on are managed.
 *
 * The agents are the app's one read of them (`ActiveAgents`, which the agents menu shows too), the
 * slots the page's own `qitsResource` (`ACTIVE_SLOTS`, qits-2143). In the browser only: the server
 * render has no session to send. A failed read again keeps what the page shows (`reloadError`); a
 * failed first read is the spinner's error.
 *
 * What it shows carries the data marks (qits-2141; the agents, which a root service holds, as plain
 * `data-qits-*` attributes): each list its resource (`qitsEntityList`),
 * each row its record (`qitsEntity`: an agent by `agentId`, a slot by `id`), each value its field
 * or the fields it is derived from (`qitsField`); `qits/data-through-fields` holds the template to
 * them. A slot's agent count joins the agents to the slot, which no mark can say: it is marked
 * derived from the slot's `id` alone.
 *
 * Staleness (qits-1270): the agents as `ActiveAgents` follows them, `SLOT_EVENTS` → the
 * slots, each of any project, through the app's one stream, debounced 1 s
 * (`WORKSPACE_REFRESH_DEBOUNCE_MS`). Not announced: a slot's runtime leaving RUNNING.
 */
@Component({
  selector: 'app-agents-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AdhocLead,
    AdminMark,
    AgentRow,
    AgentStatus,
    Chip,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
    WorkspaceRef,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Agents">
        <p class="m-0 mb-6 max-w-[48rem] text-sm text-fg-soft">
          An agent works on one ticket or epic in its own worktree of its project's wrapper.
          Workspaces are the slots agents run in; the platform makes and removes them as agents need
          them.
        </p>
        <div class="flex flex-col gap-8">
          <section class="flex flex-col gap-3" aria-labelledby="active-agents">
            <h2 id="active-agents" class="m-0 text-base font-semibold text-fg">Active agents</h2>
            <ui-spinner [state]="agentsState()" class="min-h-16">
              <p
                class="m-0 text-sm text-fg-muted"
                [class.hidden]="agentsState() !== 'loaded' || agents().length"
              >
                No active agents.
              </p>
              <ul
                class="m-0 flex list-none flex-col gap-2 p-0"
                [attr.data-qits-source]="agentsSource"
              >
                @for (agent of agents(); track agent.agentId) {
                  <li [attr.data-qits-item]="agentMark(agent.agentId)">
                    <app-agent-row [agent]="agent">
                      <app-agent-status [agent]="agent" />
                    </app-agent-row>
                  </li>
                }
              </ul>
            </ui-spinner>
          </section>

          <section class="flex flex-col gap-3" aria-labelledby="active-workspaces">
            <div class="flex flex-wrap items-baseline gap-3">
              <h2 id="active-workspaces" class="m-0 text-base font-semibold text-fg">Workspaces</h2>
              <a class="text-sm text-accent" [qitsExit]="targets.open">Targets</a>
            </div>
            <ui-spinner [state]="state()" class="min-h-16">
              <p
                class="m-0 text-sm text-fg-muted"
                [class.hidden]="state() !== 'loaded' || slotRows().length"
              >
                No workspaces right now.
              </p>
              <ul class="m-0 flex list-none flex-col gap-2 p-0" [qitsEntityList]="slots">
                @for (slot of slotRows(); track slot.id) {
                  <li [qitsEntity]="slot" entityKey="id">
                    <div
                      class="flex flex-wrap items-center gap-3 rounded-md border border-line px-4 py-2.5 text-sm text-fg"
                    >
                      <app-workspace-ref
                        class="font-semibold"
                        [slotId]="slot.id"
                        [label]="slot.workspaceId"
                        [slot]="slot"
                        [link]="{ exit: opening.slot, params: { slotId: slot.id ?? '' } }"
                        [fieldOf]="slot"
                        qitsField="workspaceId"
                      />
                      @if (slot.projectSlug; as project) {
                        <span class="text-fg-soft" [fieldOf]="slot" qitsField="projectSlug">{{
                          project
                        }}</span>
                      }
                      <ui-chip
                        [label]="runtime(slot.runtimeStatus)"
                        [fieldOf]="slot"
                        [qitsField]="{ derived: ['runtimeStatus'] }"
                      />
                      <span
                        class="text-fg-soft"
                        [fieldOf]="slot"
                        [qitsField]="{
                          derived: ['placement', 'runtimeStatus', 'queuedAt', 'adhoc'],
                        }"
                        >{{ placement(slot) }}</span
                      >
                      @if (slot.admin) {
                        <ui-admin-mark [fieldOf]="slot" [qitsField]="{ derived: ['admin'] }" />
                      }
                      <app-adhoc-lead
                        [led]="slot"
                        [fieldOf]="slot"
                        [qitsField]="{ derived: ['adhoc', 'leader', 'host'] }"
                      />
                      <span
                        class="ml-auto text-fg-soft"
                        [fieldOf]="slot"
                        [qitsField]="{ derived: ['id'] }"
                        >{{ hosted(slot.id) }}</span
                      >
                    </div>
                  </li>
                }
              </ul>
            </ui-spinner>
          </section>
        </div>
      </app-page-layout>
    </div>
  `,
})
export class AgentsPage {
  /** No read in the server render: it has no session to send. */
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly active = inject(ActiveAgents);
  private readonly previews = inject(WorkspacePreviews);

  /** A slot's row opens the slot's page (epic qits-2000). */
  protected readonly opening = outcomes('open-agents-slot', {
    slot: exit('workspaces/:slotId'),
  });

  /** The Targets page, where the slots' execution targets are managed (qits-2351). */
  protected readonly targets = outcomes('open-system-targets', { open: exit('system/targets') });

  /** The ACTIVE agents, with their waits and attention. */
  protected readonly agents = this.active.agents;
  protected readonly agentsSource = sourceMark(ACTIVE_AGENTS);
  protected readonly agentMark = (agentId: string | undefined) => itemMark('agentId', agentId);

  /** The ACTIVE slots. */
  protected readonly slots = qitsResource(ACTIVE_SLOTS, () => (this.browser ? {} : undefined), {
    refreshOn: { names: SLOT_EVENTS, debounceMs: WORKSPACE_REFRESH_DEBOUNCE_MS },
  });

  /** The slots' rows: each entry's slot. */
  protected readonly slotRows = computed(() =>
    this.slots.hasValue()
      ? (this.slots.value()?.entries ?? []).flatMap((entry) =>
          entry.workspace ? [entry.workspace] : [],
        )
      : [],
  );

  protected readonly agentsState = computed((): LoadState => loadState(this.active.resource));

  /** The slots' read; how many agents each hosts shows once the agents are known. */
  protected readonly state = computed((): LoadState => loadState(this.slots));

  constructor() {
    effect(() => {
      const rows = this.slotRows();
      if (rows.length) this.previews.seed(rows);
    });
  }

  protected runtime(status: string | undefined): string {
    return runtimeLabel(status);
  }

  protected placement(slot: Parameters<typeof placementNote>[0]): string {
    return placementNote(slot);
  }

  /** How many ACTIVE agents the slot hosts; nothing while they are not known. */
  protected hosted(id: number | undefined): string {
    if (this.agentsState() !== 'loaded') return '';
    const count = this.agents().filter((a) => a.workspaceRowId === id).length;
    return count === 1 ? '1 active agent' : `${count} active agents`;
  }
}
