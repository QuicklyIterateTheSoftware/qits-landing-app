import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import { exit, outcomes, QitsEntity, QitsExit, QitsField, qitsResource } from '@qits/angular';
import { ADMIN_ONLY, isForbidden } from '$core/agent-configuration/agent-configuration';
import type { SurfaceEntry } from '$core/agent-configuration/agent-configuration.consumes';
import {
  AGENT_CAPABILITIES,
  AGENT_SURFACES,
} from '$core/agent-configuration/agent-configuration.operations';
import { harnessDisplayName } from '$core/agent-configuration/harness-choices';
import { surfaceName } from '$core/agent-configuration/surface-names';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

type BuiltInAttachment = NonNullable<SurfaceEntry['mcpServers']>[number];

/** The narrowing flags of an attached built-in server, in display order. */
const NARROWING = [
  { key: 'narrowProject', label: 'Narrow to the project' },
  { key: 'narrowRepository', label: 'Narrow to the repository' },
  { key: 'narrowWorkspace', label: 'Narrow to the workspace' },
  { key: 'readOnly', label: 'Read-only (agentReadOnly=true)' },
] as const;

/**
 * One session surface, inspected read-only, at `/agent-configuration/surfaces/<surface>`
 * (qits-3054, made code-only and read-only in qits-6154): the harness, model and effort, remote
 * control, the MCP servers it may call, disabled plugins, the prompts, the permission mode and
 * activity tracking.
 *
 * Reads in the browser only: the surface list (`AGENT_SURFACES`, the one this page is about found
 * by its key) and harness capabilities (`AGENT_CAPABILITIES`, for backend display names). A 401 or
 * 403 says the settings are for administrators; an unknown key says so.
 *
 * Staleness (qits-1270): none. Surface configurations are defined in code; the page reads once per
 * visit.
 */
@Component({
  selector: 'app-agent-surface-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadFailure, PageLayoutComponent, QitsEntity, QitsExit, QitsField, Spinner],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[60rem] px-6 pt-8 pb-12">
      <p class="mt-0 mb-2 text-sm">
        <a class="text-accent underline-offset-2 hover:underline" [qitsExit]="leaving.list"
          >← All session surfaces</a
        >
      </p>
      <app-page-layout [title]="name().title">
        <p class="mt-0 mb-1 flex flex-wrap items-center gap-2 text-sm">
          <code class="text-xs text-fg-muted" data-surface-key>{{ surface() }}</code>
        </p>
        <p class="mt-0 mb-1 max-w-3xl text-sm text-fg-soft">{{ name().where }}</p>
        <p class="mt-0 mb-2 max-w-3xl text-xs text-fg-muted">
          Surface configuration is defined in code and read-only here.
        </p>
        <p class="mt-0 mb-4 flex flex-wrap gap-4 text-sm">
          <a
            class="text-accent underline-offset-2 hover:underline"
            [qitsExit]="skills.open"
            [exitParams]="{ surface: surface() }"
            >Skills and subagents</a
          >
          <a class="text-accent underline-offset-2 hover:underline" [qitsExit]="catalogLink.open"
            >External MCP servers</a
          >
        </p>

        @if (forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="status"
            data-admin-only
          >
            {{ adminOnly }}
          </p>
        } @else if (unknown()) {
          <p class="m-0 text-sm text-fg-soft" role="status" data-unknown-surface>
            This platform has no surface called “{{ surface() }}”.
          </p>
        } @else {
          <ui-load-failure
            message="This surface could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="surfaces.reload()"
          />
          <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
            @if (configuration(); as entry) {
              <div
                class="flex flex-col gap-6"
                [qitsEntity]="entry"
                entityKey="surface"
                [entitySource]="surfaces"
              >
                <section aria-labelledby="harness-heading" class="flex flex-col gap-3">
                  <h2 id="harness-heading" class="m-0 text-base font-semibold text-fg">Harness</h2>
                  <dl class="m-0 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
                    <div>
                      <dt class="text-xs font-medium text-fg-muted">Harness</dt>
                      <dd
                        class="m-0 mt-0.5 text-fg"
                        data-field="harness"
                        [fieldOf]="entry"
                        [qitsField]="marks.harness"
                      >
                        {{ harnessLabel(entry) }}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-xs font-medium text-fg-muted">Model</dt>
                      <dd
                        class="m-0 mt-0.5 text-fg"
                        data-field="model"
                        [fieldOf]="entry"
                        [qitsField]="marks.model"
                      >
                        {{ entry.model?.trim() || 'the harness’s own default' }}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-xs font-medium text-fg-muted">Effort</dt>
                      <dd
                        class="m-0 mt-0.5 text-fg"
                        data-field="effort"
                        [fieldOf]="entry"
                        [qitsField]="marks.effort"
                      >
                        {{ entry.effort?.trim() || 'the harness’s own default' }}
                      </dd>
                    </div>
                  </dl>
                </section>

                <section aria-labelledby="remote-heading" class="flex flex-col gap-1">
                  <h2 id="remote-heading" class="m-0 text-base font-semibold text-fg">
                    Remote control
                  </h2>
                  <p
                    class="m-0 text-sm text-fg"
                    data-field="remoteControl"
                    [fieldOf]="entry"
                    [qitsField]="marks.remoteControlEnabled"
                  >
                    {{ entry.remoteControl ? 'Enabled' : 'Disabled' }}
                  </p>
                  <p
                    class="m-0 text-xs text-fg-muted"
                    [fieldOf]="entry"
                    [qitsField]="marks.remoteControl"
                  >
                    {{ remoteControlHint(entry) }}
                  </p>
                </section>

                <section aria-labelledby="mcp-heading" class="flex flex-col gap-2">
                  <h2 id="mcp-heading" class="m-0 text-base font-semibold text-fg">MCP servers</h2>
                  <p class="m-0 text-xs text-fg-muted">
                    The attached set is the whole set: sessions run with
                    <code>--strict-mcp-config</code>, so a server not attached here cannot be
                    reached.
                  </p>
                  @for (server of entry.mcpServers ?? []; track server.server) {
                    <div
                      class="rounded-md border border-line px-3 py-2"
                      [attr.data-server]="server.server"
                    >
                      <p class="m-0 text-sm font-medium text-fg">
                        <code [fieldOf]="entry" [qitsField]="marks.servers">{{
                          server.server
                        }}</code>
                      </p>
                      <p
                        class="mt-1 mb-0 text-xs text-fg-soft"
                        [fieldOf]="entry"
                        [qitsField]="marks.servers"
                      >
                        {{ narrowingSummary(server) }}
                      </p>
                      @if ((server.allowedTools ?? []).length > 0) {
                        <p
                          class="mt-1 mb-0 text-xs text-fg-muted"
                          [fieldOf]="entry"
                          [qitsField]="marks.servers"
                        >
                          Pre-approved: {{ (server.allowedTools ?? []).join(', ') }}.
                        </p>
                      }
                    </div>
                  } @empty {
                    <p
                      class="m-0 text-xs text-fg-muted"
                      data-no-builtin
                      [fieldOf]="entry"
                      [qitsField]="marks.servers"
                    >
                      No built-in MCP servers attached.
                    </p>
                  }
                  <h3 class="mt-2 mb-0 text-sm font-semibold text-fg">External servers</h3>
                  @if ((entry.externalMcpServers ?? []).length > 0) {
                    <ul
                      class="m-0 list-none space-y-1 p-0"
                      data-external-servers
                      [fieldOf]="entry"
                      [qitsField]="marks.external"
                    >
                      @for (server of entry.externalMcpServers ?? []; track server.key) {
                        <li class="text-sm text-fg">
                          <code>{{ server.key }}</code>
                          @if (server.displayName) {
                            <span class="ml-2 text-fg-soft">{{ server.displayName }}</span>
                          }
                        </li>
                      }
                    </ul>
                  } @else {
                    <p
                      class="m-0 text-xs text-fg-muted"
                      data-no-external
                      [fieldOf]="entry"
                      [qitsField]="marks.external"
                    >
                      No external MCP servers attached.
                    </p>
                  }
                </section>

                <section aria-labelledby="plugins-heading" class="flex flex-col gap-2">
                  <h2 id="plugins-heading" class="m-0 text-base font-semibold text-fg">
                    Disabled plugins
                  </h2>
                  @if ((entry.disabledPlugins ?? []).length > 0) {
                    <ul
                      class="m-0 list-none space-y-1 p-0"
                      data-disabled-plugins
                      [fieldOf]="entry"
                      qitsField="disabledPlugins"
                    >
                      @for (plugin of entry.disabledPlugins ?? []; track plugin) {
                        <li class="text-sm text-fg">
                          <code>{{ plugin }}</code>
                        </li>
                      }
                    </ul>
                  } @else {
                    <p
                      class="m-0 text-xs text-fg-muted"
                      data-no-disabled-plugins
                      [fieldOf]="entry"
                      qitsField="disabledPlugins"
                    >
                      None.
                    </p>
                  }
                </section>

                <section aria-labelledby="prompts-heading" class="flex flex-col gap-3">
                  <h2 id="prompts-heading" class="m-0 text-base font-semibold text-fg">Prompts</h2>
                  <div class="flex flex-col gap-1">
                    <h3 class="m-0 text-sm font-medium text-fg">System prompt</h3>
                    @if (entry.systemPrompt) {
                      <pre
                        class="m-0 max-h-96 overflow-auto rounded-md border border-line bg-surface-muted p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-fg"
                        data-field="systemPrompt"
                        [fieldOf]="entry"
                        qitsField="systemPrompt"
                        >{{ entry.systemPrompt }}</pre>
                    } @else {
                      <p
                        class="m-0 text-xs text-fg-muted"
                        data-field="systemPrompt"
                        [fieldOf]="entry"
                        qitsField="systemPrompt"
                      >
                        None (uses the harness’s own system prompt only).
                      </p>
                    }
                  </div>
                  <div class="flex flex-col gap-1">
                    <h3 class="m-0 text-sm font-medium text-fg">Initial prompt</h3>
                    @if (entry.initialPrompt) {
                      <pre
                        class="m-0 max-h-64 overflow-auto rounded-md border border-line bg-surface-muted p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap text-fg"
                        data-field="initialPrompt"
                        [fieldOf]="entry"
                        qitsField="initialPrompt"
                        >{{ entry.initialPrompt }}</pre>
                    } @else {
                      <p
                        class="m-0 text-xs text-fg-muted"
                        data-field="initialPrompt"
                        [fieldOf]="entry"
                        qitsField="initialPrompt"
                      >
                        None.
                      </p>
                    }
                  </div>
                </section>

                <section aria-labelledby="permissions-heading" class="flex flex-col gap-2">
                  <h2 id="permissions-heading" class="m-0 text-base font-semibold text-fg">
                    Permissions
                  </h2>
                  <dl class="m-0 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt class="text-xs font-medium text-fg-muted">Permission mode</dt>
                      <dd
                        class="m-0 mt-0.5 text-fg"
                        data-field="permissionMode"
                        [fieldOf]="entry"
                        [qitsField]="marks.permissionMode"
                      >
                        {{
                          entry.permissionMode === 'PROMPT'
                            ? 'Ask before acting'
                            : 'Skip permissions'
                        }}
                      </dd>
                    </div>
                    <div>
                      <dt class="text-xs font-medium text-fg-muted">Activity tracking</dt>
                      <dd
                        class="m-0 mt-0.5 text-fg"
                        data-field="activityTracking"
                        [fieldOf]="entry"
                        [qitsField]="marks.activityTracking"
                      >
                        {{ entry.activityTracking ? 'Enabled' : 'Disabled' }}
                      </dd>
                    </div>
                  </dl>
                  @if (entry.permissionMode === 'PROMPT') {
                    <p
                      class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                      role="status"
                      data-prompting
                    >
                      The agent will ask before acting. A session nobody watches stops at its first
                      tool call and waits, and an unattended run from this surface will not finish
                      on its own.
                    </p>
                  }
                  <p class="m-0 text-xs text-fg-muted">
                    Turn-boundary hooks fill the activity badge. The session-start hook that records
                    lineage is added either way.
                  </p>
                </section>
              </div>
            }
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class AgentSurfacePage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly adminOnly = ADMIN_ONLY;

  /** The data marks of what the page derives from the surface (qits-2141). */
  protected readonly marks = {
    harness: { derived: ['harness'] },
    model: { derived: ['model'] },
    effort: { derived: ['effort'] },
    remoteControlEnabled: { derived: ['remoteControl'] },
    remoteControl: { derived: ['harness'] },
    servers: { derived: ['mcpServers'] },
    external: { derived: ['externalMcpServers'] },
    permissionMode: { derived: ['permissionMode'] },
    activityTracking: { derived: ['activityTracking'] },
  } as const;

  /** ← All session surfaces: the list. */
  protected readonly leaving = outcomes('leave-agent-surface', {
    list: exit('agent-configuration'),
  });

  /** Skills and subagents: the surface's reserved page. */
  protected readonly skills = outcomes('open-agent-surface-skills', {
    open: exit('agent-configuration/surfaces/:surface/skills'),
  });

  /** External MCP servers: the catalog, where external servers are defined. */
  protected readonly catalogLink = outcomes('open-agent-surface-catalog', {
    open: exit('agent-configuration/mcp-catalog'),
  });

  /** The surface this page is about, from the address. */
  protected readonly surface = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('surface') ?? '')),
    { initialValue: '' },
  );

  protected readonly name = computed(() => surfaceName(this.surface()));

  /** Every surface: this page's is found in it by key. */
  protected readonly surfaces = qitsResource(AGENT_SURFACES, () => (this.browser ? {} : undefined));
  /** What the harnesses reported, used to resolve backend harness display names. */
  protected readonly capabilities = qitsResource(AGENT_CAPABILITIES, () =>
    this.browser ? {} : undefined,
  );

  protected readonly state = computed((): LoadState => loadState(this.surfaces));

  protected readonly forbidden = computed(
    () => this.surfaces.status() === 'error' && isForbidden(this.surfaces.error()),
  );

  private readonly list = computed(() =>
    this.surfaces.hasValue() ? this.surfaces.value() : undefined,
  );

  /** This page's surface, once the list is read. */
  protected readonly configuration = computed((): SurfaceEntry | undefined =>
    this.list()?.surfaces?.find((entry) => entry.surface === this.surface()),
  );

  /** The list is read and holds no surface by this key. */
  protected readonly unknown = computed(() => this.list() !== undefined && !this.configuration());

  protected harnessLabel(entry: SurfaceEntry): string {
    return harnessDisplayName(
      this.capabilities.hasValue() ? this.capabilities.value() : undefined,
      entry.harness ?? 'CLAUDE',
    );
  }

  /** Where a session is reached from, and whether it has a name there, differ by harness. */
  protected remoteControlHint(entry: SurfaceEntry): string {
    switch ((entry.harness ?? 'CLAUDE').trim().toUpperCase()) {
      case 'CLAUDE':
        return 'Sessions started here can be reached from claude.ai, named after the surface and the epic or workspace they run in.';
      case 'AGY':
        return 'Sessions started here can be reached from Antigravity’s Remote Control on the web or a phone.';
      default:
        return `${this.harnessLabel(entry)} does not use this: only Claude Code and Antigravity have remote control.`;
    }
  }

  /** Active narrowing flags for a built-in MCP server attachment. */
  protected narrowingSummary(server: BuiltInAttachment): string {
    const flags = NARROWING.filter(({ key }) => server[key] === true).map(({ label }) => label);
    return flags.length > 0 ? flags.join(' · ') : 'No narrowing flags';
  }
}
