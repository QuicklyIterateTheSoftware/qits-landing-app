import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  PLATFORM_ID,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { map } from 'rxjs';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
} from '@qits/angular';
import {
  ADMIN_ONLY,
  isForbidden,
  TEMPLATE_NAMES,
  writeRefusal,
} from '$core/agent-configuration/agent-configuration';
import type {
  McpCatalogEntry,
  SurfaceEntry,
} from '$core/agent-configuration/agent-configuration.consumes';
import {
  AGENT_CAPABILITIES,
  AGENT_SURFACES,
  MCP_CATALOG,
  UPDATE_SURFACE,
} from '$core/agent-configuration/agent-configuration.operations';
import {
  choicesFor,
  effortOptions,
  effortToStore,
  harnessDisplayName,
  harnessOptionsFor,
} from '$core/agent-configuration/harness-choices';
import { surfaceName } from '$core/agent-configuration/surface-names';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** One built-in MCP server as the form holds it: attached or not, and how narrow. */
export interface AttachmentDraft {
  readonly attached: boolean;
  readonly narrowProject: boolean;
  readonly narrowRepository: boolean;
  readonly narrowWorkspace: boolean;
  readonly readOnly: boolean;
  /** The shipped pre-approved tools, shown and never edited. */
  readonly allowedTools: readonly string[];
}

/** The narrowing checkboxes of an attached built-in server, in order. */
const NARROWING = [
  { key: 'narrowProject', label: 'Narrow to the project' },
  { key: 'narrowRepository', label: 'Narrow to the repository' },
  { key: 'narrowWorkspace', label: 'Narrow to the workspace' },
  { key: 'readOnly', label: 'Read-only (agentReadOnly=true)' },
] as const;

type Narrowing = (typeof NARROWING)[number]['key'];

/** The input classes the form's fields share. */
const FIELD =
  'w-full rounded-md border border-line-strong bg-surface px-2 text-sm text-fg disabled:opacity-60';

/**
 * One session surface, edited, at `/agent-configuration/surfaces/<surface>` (qits-3054, from
 * qits-projects-frontend): the harness, model and effort, remote control, the MCP servers it may
 * call, the prompts, the permission mode and activity tracking. Save replaces the whole surface
 * (`UPDATE_SURFACE`, a PUT of everything) and reads the list again.
 *
 * The model and effort controls follow the harness (`choicesFor`, from `AGENT_CAPABILITIES`):
 * Claude Code lists effort levels and no models, so the model field takes any text with the
 * aliases offered; Antigravity lists its models and effort levels (none to max); Kimi Code has no
 * effort setting, so no effort control is drawn. A failed
 * capability or catalog read leaves the form usable: the catalog falls back to the servers the
 * surface already attaches, so a save cannot drop them silently.
 *
 * Reads in the browser only: the surface list (`AGENT_SURFACES`, the one this page is about found
 * by its key), the capabilities and the MCP catalog. A 401 or 403 says the settings are for
 * administrators; an unknown key says so.
 *
 * Staleness (qits-1270): none. No event announces a surface edit; the page reads once per visit
 * and again after its own save.
 */
@Component({
  selector: 'app-agent-surface-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsExit,
    QitsField,
    Spinner,
  ],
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
          @if (configuration(); as entry) {
            <ui-chip
              [label]="entry.shipped ? 'Shipped default' : 'Edited'"
              [tone]="entry.shipped ? 'neutral' : 'ok'"
              [qitsEntity]="entry"
              entityKey="surface"
              [entitySource]="surfaces"
              [fieldOf]="entry"
              [qitsField]="marks.shipped"
            />
          }
        </p>
        <p class="mt-0 mb-2 max-w-3xl text-sm text-fg-soft">{{ name().where }}</p>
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
              <form
                class="flex flex-col gap-6"
                [qitsEntity]="entry"
                entityKey="surface"
                [entitySource]="surfaces"
                (submit)="$event.preventDefault(); save()"
              >
                <section aria-labelledby="harness-heading" class="flex flex-col gap-3">
                  <h2 id="harness-heading" class="m-0 text-base font-semibold text-fg">Harness</h2>
                  <label class="flex flex-col gap-1 text-sm text-fg">
                    Harness
                    <select
                      class="h-8 max-w-xs {{ field }}"
                      name="harness"
                      [value]="harness()"
                      [fieldOf]="entry"
                      qitsField="harness"
                      (change)="harness.set(text($event))"
                    >
                      @for (option of harnessOptions(); track option.harness) {
                        <option
                          [value]="option.harness"
                          [selected]="harness() === option.harness"
                          [fieldOf]="capabilityAnswer()"
                          [qitsField]="marks.provenance"
                        >
                          {{ option.label }}
                        </option>
                      }
                    </select>
                  </label>
                  <label class="flex flex-col gap-1 text-sm text-fg">
                    Model
                    <input
                      class="h-8 max-w-md {{ field }}"
                      type="text"
                      name="model"
                      list="agent-model-options"
                      placeholder="the harness’s own default"
                      autocomplete="off"
                      spellcheck="false"
                      [value]="model()"
                      [fieldOf]="entry"
                      qitsField="model"
                      (input)="model.set(text($event))"
                    />
                    <datalist id="agent-model-options">
                      @for (option of choices().models; track option) {
                        <option [value]="option"></option>
                      }
                    </datalist>
                    <span class="text-xs text-fg-muted" data-model-hint>
                      @if (choices().modelsAreAliases) {
                        This harness cannot list its models, so these are shipped aliases. A full
                        model id can be typed here and is passed through as written.
                      } @else {
                        Reported by the harness. A value outside the list is still passed through as
                        written.
                      }
                      @if (choices().provenance; as note) {
                        <span [fieldOf]="capabilityAnswer()" [qitsField]="marks.provenance">{{
                          note
                        }}</span>
                      }
                    </span>
                  </label>
                  @if (choices().effortApplies) {
                    <label class="flex flex-col gap-1 text-sm text-fg">
                      Effort
                      <select
                        class="h-8 max-w-xs {{ field }}"
                        name="effort"
                        [value]="effort()"
                        [fieldOf]="entry"
                        qitsField="effort"
                        (change)="effort.set(text($event))"
                      >
                        <option value="" [selected]="effort() === ''">
                          the harness’s own default
                        </option>
                        @for (level of effortChoices(); track level) {
                          <option [value]="level" [selected]="effort() === level">
                            {{ level }}
                          </option>
                        }
                      </select>
                      <span class="text-xs text-fg-muted">Empty sends no --effort.</span>
                    </label>
                  } @else {
                    <p
                      class="m-0 text-xs text-fg-muted"
                      data-no-effort
                      [fieldOf]="capabilityAnswer()"
                      [qitsField]="marks.provenance"
                    >
                      {{ selectedHarnessLabel() }} has no effort setting. Saving this surface as
                      {{ selectedHarnessLabel() }} clears any effort it held.
                    </p>
                  }
                </section>

                <section aria-labelledby="remote-heading" class="flex flex-col gap-1">
                  <h2 id="remote-heading" class="m-0 text-base font-semibold text-fg">
                    Remote control
                  </h2>
                  <label class="flex items-center gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      name="remoteControl"
                      [checked]="remoteControl()"
                      [fieldOf]="entry"
                      qitsField="remoteControl"
                      (change)="remoteControl.set(checked($event))"
                    />
                    Enable remote control for sessions started here
                  </label>
                  <p
                    class="m-0 text-xs text-fg-muted"
                    [fieldOf]="entry"
                    [qitsField]="marks.remoteControl"
                  >
                    {{ remoteControlHint() }}
                  </p>
                </section>

                <section aria-labelledby="mcp-heading" class="flex flex-col gap-2">
                  <h2 id="mcp-heading" class="m-0 text-base font-semibold text-fg">MCP servers</h2>
                  <p class="m-0 text-xs text-fg-muted">
                    The attached set is the whole set: sessions run with
                    <code>--strict-mcp-config</code>, so a server not attached here cannot be
                    reached.
                  </p>
                  @for (server of builtIns(); track server.name) {
                    <div
                      class="rounded-md border border-line px-3 py-2"
                      [attr.data-server]="server.name"
                    >
                      <label class="flex items-center gap-2 text-sm text-fg">
                        <input
                          type="checkbox"
                          [checked]="server.draft.attached"
                          [fieldOf]="entry"
                          [qitsField]="marks.servers"
                          (change)="attach(server.name, checked($event))"
                        />
                        <code [fieldOf]="listAnswer()" [qitsField]="marks.builtIn">{{
                          server.name
                        }}</code>
                      </label>
                      @if (server.draft.attached) {
                        <div class="mt-1 ml-6 flex flex-col gap-1">
                          @for (option of narrowing; track option.key) {
                            <label class="flex items-center gap-2 text-sm text-fg-soft">
                              <input
                                type="checkbox"
                                [checked]="server.draft[option.key]"
                                [fieldOf]="entry"
                                [qitsField]="marks.servers"
                                (change)="narrow(server.name, option.key, checked($event))"
                              />
                              {{ option.label }}
                            </label>
                          }
                          @if (server.draft.allowedTools.length > 0) {
                            <p
                              class="m-0 text-xs text-fg-muted"
                              [fieldOf]="entry"
                              [qitsField]="marks.servers"
                            >
                              Pre-approved: {{ server.draft.allowedTools.join(', ') }}. Shipped with
                              the platform, not edited here.
                            </p>
                          }
                        </div>
                      }
                    </div>
                  }
                  <h3 class="mt-2 mb-0 text-sm font-semibold text-fg">External servers</h3>
                  @for (option of externalOptions(); track option.key) {
                    <label class="flex items-center gap-2 text-sm text-fg">
                      <input
                        type="checkbox"
                        [checked]="externalKeys().includes(option.key ?? '')"
                        [fieldOf]="entry"
                        [qitsField]="marks.external"
                        (change)="toggleExternal(option.key ?? '', checked($event))"
                      />
                      <code [fieldOf]="option" qitsField="key">{{ option.key }}</code>
                      @if (option.displayName) {
                        <span class="text-fg-soft" [fieldOf]="option" qitsField="displayName">{{
                          option.displayName
                        }}</span>
                      }
                    </label>
                  } @empty {
                    <p class="m-0 text-xs text-fg-muted" data-no-external>
                      Nothing in the catalog yet.
                    </p>
                  }
                  <p class="m-0 text-xs text-fg-muted">
                    External servers are defined once in the catalog (External MCP servers, above)
                    and attached here by key.
                  </p>
                </section>

                <section aria-labelledby="prompts-heading" class="flex flex-col gap-3">
                  <h2 id="prompts-heading" class="m-0 text-base font-semibold text-fg">Prompts</h2>
                  <label class="flex flex-col gap-1 text-sm text-fg">
                    System prompt
                    <textarea
                      class="min-h-40 p-2 {{ field }}"
                      name="systemPrompt"
                      [value]="systemPrompt()"
                      [fieldOf]="entry"
                      qitsField="systemPrompt"
                      (input)="systemPrompt.set(text($event))"
                    ></textarea>
                    <span class="text-xs text-fg-muted">
                      Appended to the harness’s own. Empty is a value, not an absence.
                    </span>
                  </label>
                  <label class="flex flex-col gap-1 text-sm text-fg">
                    Initial prompt
                    <textarea
                      class="min-h-28 p-2 {{ field }}"
                      name="initialPrompt"
                      [value]="initialPrompt()"
                      [fieldOf]="entry"
                      qitsField="initialPrompt"
                      (input)="initialPrompt.set(text($event))"
                    ></textarea>
                    <span class="text-xs text-fg-muted">
                      The session’s own first turn. Empty sends none. These names, in double braces,
                      are filled in from what the container knows:
                      @for (placeholder of templateNames; track placeholder) {
                        <code class="mr-1">{{ placeholder }}</code>
                      }
                      A name nothing answers is left as written.
                    </span>
                  </label>
                </section>

                <section aria-labelledby="permissions-heading" class="flex flex-col gap-2">
                  <h2 id="permissions-heading" class="m-0 text-base font-semibold text-fg">
                    Permissions
                  </h2>
                  <label class="flex flex-col gap-1 text-sm text-fg">
                    Permission mode
                    <select
                      class="h-8 max-w-xs {{ field }}"
                      name="permissionMode"
                      [value]="permissionMode()"
                      [fieldOf]="entry"
                      qitsField="permissionMode"
                      (change)="permissionMode.set(text($event))"
                    >
                      <option
                        value="SKIP_PERMISSIONS"
                        [selected]="permissionMode() === 'SKIP_PERMISSIONS'"
                      >
                        Skip permissions
                      </option>
                      <option value="PROMPT" [selected]="permissionMode() === 'PROMPT'">
                        Ask before acting
                      </option>
                    </select>
                  </label>
                  @if (permissionMode() === 'PROMPT') {
                    <p
                      class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                      role="status"
                      data-prompting
                    >
                      The agent will start asking. Every session on this platform has run
                      auto-approved until now: a session nobody watches stops at its first tool call
                      and waits, and an unattended run from this surface will not finish on its own.
                    </p>
                  }
                  <label class="flex items-center gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      name="activityTracking"
                      [checked]="activityTracking()"
                      [fieldOf]="entry"
                      qitsField="activityTracking"
                      (change)="activityTracking.set(checked($event))"
                    />
                    Activity tracking: add the turn-boundary hooks for sessions started here
                  </label>
                  <p class="m-0 text-xs text-fg-muted">
                    They fill the activity badge. The session-start hook that records lineage is
                    added either way.
                  </p>
                </section>

                <div class="flex flex-wrap items-center gap-3">
                  <ui-action-button [action]="saveAction()" />
                  @if (saved()) {
                    <span class="text-sm text-fg-soft" role="status" data-saved>Saved.</span>
                  }
                </div>
                @if (refusal(); as refusal) {
                  <p class="m-0 text-sm text-danger" role="alert" data-refusal>{{ refusal }}</p>
                }
              </form>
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
  protected readonly field = FIELD;
  protected readonly narrowing = NARROWING;
  /** The placeholders as typed, braces and all (a template cannot show a literal `{{…}}`). */
  protected readonly templateNames = TEMPLATE_NAMES.map((name) => `{{${name}}}`);

  /** The data marks of what the form derives from the surface (qits-2141). */
  protected readonly marks = {
    shipped: { derived: ['shipped'] },
    remoteControl: { derived: ['harness'] },
    servers: { derived: ['mcpServers'] },
    external: { derived: ['externalMcpServers'] },
    provenance: {
      derived: ['harnesses'],
    },
    builtIn: { derived: ['builtInServers'] },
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
  /** What the harnesses reported; a failure leaves the controls taking any text. */
  protected readonly capabilities = qitsResource(AGENT_CAPABILITIES, () =>
    this.browser ? {} : undefined,
  );
  /** The external MCP servers to offer; a failure falls back to the surface's own. */
  protected readonly catalog = qitsResource(MCP_CATALOG, () => (this.browser ? {} : undefined));

  /** Saves the surface, then reads the list again. */
  private readonly saving = qitsMutation(UPDATE_SURFACE, { affects: () => [this.surfaces] });

  protected readonly state = computed((): LoadState => loadState(this.surfaces));

  protected readonly forbidden = computed(
    () => this.surfaces.status() === 'error' && isForbidden(this.surfaces.error()),
  );

  private readonly list = computed(() =>
    this.surfaces.hasValue() ? this.surfaces.value() : undefined,
  );

  /** The list's answer, for the marks of what the page derives from it. */
  protected readonly listAnswer = computed(
    () => this.list() ?? { surfaces: [], builtInServers: [] },
  );

  /** The capabilities' answer, for the marks of what the page derives from it. */
  protected readonly capabilityAnswer = computed(
    () =>
      (this.capabilities.hasValue() ? this.capabilities.value() : undefined) ?? { harnesses: [] },
  );

  /** This page's surface, once the list is read. */
  protected readonly configuration = computed((): SurfaceEntry | undefined =>
    this.list()?.surfaces?.find((entry) => entry.surface === this.surface()),
  );

  /** The list is read and holds no surface by this key. */
  protected readonly unknown = computed(() => this.list() !== undefined && !this.configuration());

  protected readonly harnessOptions = computed(() =>
    harnessOptionsFor(
      this.capabilities.hasValue() ? this.capabilities.value() : undefined,
      this.harness(),
    ),
  );

  protected readonly selectedHarnessLabel = computed(() =>
    harnessDisplayName(
      this.capabilities.hasValue() ? this.capabilities.value() : undefined,
      this.harness(),
    ),
  );

  // The draft.
  protected readonly harness = signal('CLAUDE');

  /** Where a session is reached from, and whether it has a name there, differ by harness. */
  protected readonly remoteControlHint = computed(() => {
    switch (this.harness().trim().toUpperCase()) {
      case 'CLAUDE':
        return 'Sessions started here can be reached from claude.ai, named after the surface and the epic or workspace they run in.';
      case 'AGY':
        return 'Sessions started here can be reached from Antigravity’s Remote Control on the web or a phone.';
      default:
        return `${this.selectedHarnessLabel()} does not use this: only Claude Code and Antigravity have remote control.`;
    }
  });
  protected readonly model = signal('');
  protected readonly effort = signal('');
  protected readonly remoteControl = signal(false);
  protected readonly permissionMode = signal('SKIP_PERMISSIONS');
  protected readonly activityTracking = signal(true);
  protected readonly systemPrompt = signal('');
  protected readonly initialPrompt = signal('');
  protected readonly attachments = signal<Readonly<Record<string, AttachmentDraft>>>({});
  protected readonly externalKeys = signal<readonly string[]>([]);

  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly refusal = signal<string | null>(null);

  protected readonly choices = computed(() =>
    choicesFor(
      this.capabilities.hasValue() ? this.capabilities.value() : undefined,
      this.harness(),
      this.model(),
    ),
  );

  protected readonly effortChoices = computed(() => effortOptions(this.choices(), this.effort()));

  /** The built-in servers, in the order the store names them, with their drafts. */
  protected readonly builtIns = computed(() =>
    (this.list()?.builtInServers ?? []).map((name) => ({
      name,
      draft: this.attachments()[name] ?? draftFor(undefined),
    })),
  );

  /**
   * The external servers to offer: the catalog when it was read, else what the surface attaches,
   * so a catalog outage cannot make a save drop them.
   */
  protected readonly externalOptions = computed(
    (): readonly Pick<McpCatalogEntry, 'key' | 'displayName'>[] => {
      if (this.catalog.hasValue()) return this.catalog.value()?.entries ?? [];
      return this.configuration()?.externalMcpServers ?? [];
    },
  );

  protected readonly saveAction = computed((): Action => ({
    label: this.busy() ? 'Saving…' : 'Save',
    variant: 'success',
    disabled: this.busy(),
    callback: () => void this.save(),
  }));

  constructor() {
    // The draft follows what the store answered: on the first read, on a surface hop and after a
    // save (its read again).
    effect(() => {
      const entry = this.configuration();
      const servers = this.list()?.builtInServers ?? [];
      if (entry) untracked(() => this.fill(entry, servers));
    });
  }

  protected text(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement).value;
  }

  protected checked(event: Event): boolean {
    return (event.target as HTMLInputElement).checked;
  }

  protected attach(server: string, attached: boolean): void {
    this.patch(server, { attached });
  }

  protected narrow(server: string, key: Narrowing, value: boolean): void {
    this.patch(server, { [key]: value });
  }

  protected toggleExternal(key: string, attached: boolean): void {
    const keys = new Set(this.externalKeys());
    if (attached) keys.add(key);
    else keys.delete(key);
    this.externalKeys.set([...keys]);
    this.saved.set(false);
  }

  /** Sends the whole surface; the answer is read again through the list. */
  protected async save(): Promise<void> {
    const surface = this.surface();
    if (!surface || this.busy()) return;
    this.busy.set(true);
    this.saved.set(false);
    this.refusal.set(null);
    try {
      await this.saving.run({ path: { surface }, body: this.request() });
      this.saved.set(true);
    } catch (error) {
      this.refusal.set(
        writeRefusal(error, 'This surface', 'qits:admin, qits:admin-agent or qits:desk-admin'),
      );
    } finally {
      this.busy.set(false);
    }
  }

  private request() {
    const drafts = this.attachments();
    return {
      harness: this.harness(),
      model: this.model().trim(),
      // A harness with no effort setting stores none: its page shows no control for it.
      effort: effortToStore(this.choices(), this.effort().trim()),
      remoteControl: this.remoteControl(),
      permissionMode: this.permissionMode(),
      activityTracking: this.activityTracking(),
      systemPrompt: this.systemPrompt(),
      initialPrompt: this.initialPrompt(),
      mcpServers: Object.keys(drafts)
        .filter((server) => drafts[server].attached)
        .map((server) => ({
          server,
          narrowProject: drafts[server].narrowProject,
          narrowRepository: drafts[server].narrowRepository,
          narrowWorkspace: drafts[server].narrowWorkspace,
          readOnly: drafts[server].readOnly,
        })),
      externalMcpServers: [...this.externalKeys()],
    };
  }

  private patch(server: string, change: Partial<AttachmentDraft>): void {
    const current = this.attachments()[server];
    if (!current) return;
    this.attachments.set({ ...this.attachments(), [server]: { ...current, ...change } });
    this.saved.set(false);
  }

  /** Points every control at what the store answered. */
  private fill(entry: SurfaceEntry, servers: readonly string[]): void {
    this.harness.set(entry.harness ?? 'CLAUDE');
    this.model.set(entry.model ?? '');
    this.effort.set(entry.effort ?? '');
    this.remoteControl.set(entry.remoteControl ?? false);
    this.permissionMode.set(entry.permissionMode ?? 'SKIP_PERMISSIONS');
    this.activityTracking.set(entry.activityTracking ?? true);
    this.systemPrompt.set(entry.systemPrompt ?? '');
    this.initialPrompt.set(entry.initialPrompt ?? '');
    this.externalKeys.set(
      (entry.externalMcpServers ?? []).map((server) => server.key ?? '').filter(Boolean),
    );
    const drafts: Record<string, AttachmentDraft> = {};
    for (const server of servers) {
      drafts[server] = draftFor(entry.mcpServers?.find((attached) => attached.server === server));
    }
    this.attachments.set(drafts);
  }
}

/** One server's draft, from its attachment or from none. */
function draftFor(
  attachment: NonNullable<SurfaceEntry['mcpServers']>[number] | undefined,
): AttachmentDraft {
  return {
    attached: attachment !== undefined,
    narrowProject: attachment?.narrowProject ?? false,
    narrowRepository: attachment?.narrowRepository ?? false,
    narrowWorkspace: attachment?.narrowWorkspace ?? false,
    readOnly: attachment?.readOnly ?? false,
    allowedTools: attachment?.allowedTools ?? [],
  };
}
