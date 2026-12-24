import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  signal,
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
import {
  ADMIN_ONLY,
  isForbidden,
  splitTools,
  writeRefusal,
} from '$core/agent-configuration/agent-configuration';
import type { McpCatalogEntry } from '$core/agent-configuration/agent-configuration.consumes';
import {
  DELETE_MCP_ENTRY,
  MCP_CATALOG,
  SAVE_MCP_ENTRY,
} from '$core/agent-configuration/agent-configuration.operations';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** The form's fields: one entry, written whole. */
export interface EntryDraft {
  readonly key: string;
  readonly displayName: string;
  readonly url: string;
  readonly headerName: string;
  readonly credentialKey: string;
  /** Comma- or newline-separated on screen; a list on the wire. */
  readonly allowedTools: string;
}

const BLANK: EntryDraft = {
  key: '',
  displayName: '',
  url: '',
  headerName: '',
  credentialKey: '',
  allowedTools: '',
};

/** The input classes the form's fields share. */
const FIELD =
  'h-8 w-full max-w-md rounded-md border border-line-strong bg-surface px-2 text-sm text-fg disabled:opacity-60';

/**
 * The external MCP server catalog, at `/agent-configuration/mcp-catalog` (qits-3054, from
 * qits-projects-frontend): servers defined once and attached from a surface by key, so a server and
 * its credential are never entered again for each surface.
 *
 * Each entry shows its key, name, URL, the header it presents and the credential key it is read
 * from, its pre-approved tools and the surfaces that attach it; Edit loads it into the form (its
 * key, the address, stays fixed) and Remove asks once ("Confirm remove?"). The form adds or
 * replaces an entry (`SAVE_MCP_ENTRY`); a reserved key (one of the platform's own servers) is
 * explained while it is typed and not sent, since an entry under that name would replace the
 * platform's server. The credential is a reference: its value is set with
 * `qits agent-mcp credentials set` and never shown back.
 *
 * Reads `MCP_CATALOG` in the browser only, and again after each save or removal. A 401 or 403 says
 * the settings are for administrators.
 *
 * Staleness (qits-1270): none. No event announces a catalog edit.
 */
@Component({
  selector: 'app-agent-mcp-catalog-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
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
    <div class="mx-auto max-w-[60rem] px-6 pt-8 pb-12">
      <p class="mt-0 mb-2 text-sm">
        <a class="text-accent underline-offset-2 hover:underline" [qitsExit]="leaving.list"
          >← All session surfaces</a
        >
      </p>
      <app-page-layout title="External MCP servers">
        <p class="mt-0 mb-4 max-w-3xl text-sm text-fg-soft">
          Servers defined once here and attached from a surface by key. A surface holds only the
          key, so a server and its credential are never entered again for each surface.
        </p>

        @if (forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="status"
            data-admin-only
          >
            {{ adminOnly }}
          </p>
        } @else {
          <ui-load-failure
            message="The catalog could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="catalog.reload()"
          />
          <ui-spinner
            [state]="state()"
            class="min-h-32"
            [class.hidden]="state() === 'error'"
            [qitsEntityList]="catalog"
          >
            <ul class="m-0 mb-6 list-none divide-y divide-line-subtle p-0" aria-label="Servers">
              @for (entry of entries(); track entry.key) {
                <li class="py-3" [qitsEntity]="entry" entityKey="key" [attr.data-entry]="entry.key">
                  <div class="flex flex-wrap items-center gap-2">
                    <code class="font-semibold text-fg" [fieldOf]="entry" qitsField="key">{{
                      entry.key
                    }}</code>
                    <span class="text-sm text-fg-soft" [fieldOf]="entry" qitsField="displayName">{{
                      entry.displayName
                    }}</span>
                    <span class="ml-auto flex gap-1">
                      <ui-action-button
                        [action]="editAction(entry)"
                        [fieldOf]="entry"
                        [qitsField]="marks.key"
                      />
                      <ui-action-button
                        [action]="removeAction(entry)"
                        [fieldOf]="entry"
                        [qitsField]="marks.key"
                      />
                    </span>
                  </div>
                  <p class="mt-1 mb-0 text-xs">
                    <code [fieldOf]="entry" qitsField="url">{{ entry.url }}</code>
                  </p>
                  <p
                    class="mt-0.5 mb-0 text-xs text-fg-muted"
                    [fieldOf]="entry"
                    [qitsField]="marks.credential"
                  >
                    @if (entry.headerName) {
                      Presents <code>{{ entry.headerName }}</code> from
                      <code>{{ entry.credentialKey }}</code>
                    } @else {
                      No credential.
                    }
                  </p>
                  @if (entry.allowedTools?.length) {
                    <p
                      class="mt-0.5 mb-0 text-xs text-fg-muted"
                      [fieldOf]="entry"
                      [qitsField]="marks.tools"
                    >
                      Pre-approved: {{ entry.allowedTools?.join(', ') }}
                    </p>
                  }
                  <p
                    class="mt-0.5 mb-0 text-xs text-fg-muted"
                    [fieldOf]="entry"
                    [qitsField]="marks.attachedBy"
                  >
                    @if (entry.attachedBy?.length) {
                      Attached by: {{ entry.attachedBy?.join(', ') }}
                    } @else {
                      Attached by no surface yet.
                    }
                  </p>
                </li>
              } @empty {
                <li uiEmptyText class="py-3 text-sm text-fg-muted" data-none>
                  No external servers yet.
                </li>
              }
            </ul>

            <form
              class="flex flex-col gap-3 rounded-md border border-line bg-surface px-4 py-3"
              aria-labelledby="entry-heading"
              (submit)="$event.preventDefault(); save()"
            >
              <h2 id="entry-heading" class="m-0 text-base font-semibold text-fg">
                {{ editing() ? 'Edit the server' : 'Add a server' }}
              </h2>
              <label class="flex flex-col gap-1 text-sm text-fg">
                Key
                <input
                  class="{{ field }}"
                  type="text"
                  name="key"
                  autocomplete="off"
                  spellcheck="false"
                  [value]="draft().key"
                  [disabled]="editing()"
                  (input)="patch({ key: text($event) })"
                />
                <span
                  class="text-xs text-fg-muted"
                  [fieldOf]="answer()"
                  [qitsField]="marks.reserved"
                >
                  The name the server renders under, and what a surface attaches it by.
                  {{ reservedNote() }}
                </span>
              </label>
              @if (reserved(); as key) {
                <p
                  class="m-0 text-sm text-danger"
                  role="alert"
                  data-reserved
                  [fieldOf]="answer()"
                  [qitsField]="marks.reserved"
                >
                  <code>{{ key }}</code> is one of the platform’s own servers. An entry under that
                  name would replace it, and the session would talk to another server without any
                  sign. Choose another key.
                </p>
              }
              <label class="flex flex-col gap-1 text-sm text-fg">
                Display name
                <input
                  class="{{ field }}"
                  type="text"
                  name="displayName"
                  [value]="draft().displayName"
                  (input)="patch({ displayName: text($event) })"
                />
              </label>
              <label class="flex flex-col gap-1 text-sm text-fg">
                URL
                <input
                  class="{{ field }}"
                  type="text"
                  name="url"
                  placeholder="https://…"
                  autocomplete="off"
                  spellcheck="false"
                  [value]="draft().url"
                  (input)="patch({ url: text($event) })"
                />
                <span class="text-xs text-fg-muted">HTTP or streamable HTTP only; no stdio.</span>
              </label>
              <label class="flex flex-col gap-1 text-sm text-fg">
                Header name
                <input
                  class="{{ field }}"
                  type="text"
                  name="headerName"
                  placeholder="Authorization"
                  autocomplete="off"
                  [value]="draft().headerName"
                  (input)="patch({ headerName: text($event) })"
                />
                <span class="text-xs text-fg-muted">Empty: the server takes no credential.</span>
              </label>
              <label class="flex flex-col gap-1 text-sm text-fg">
                Credential key
                <input
                  class="{{ field }}"
                  type="text"
                  name="credentialKey"
                  placeholder="env.MY_SERVER_TOKEN"
                  autocomplete="off"
                  spellcheck="false"
                  [value]="draft().credentialKey"
                  (input)="patch({ credentialKey: text($event) })"
                />
                <span class="text-xs text-fg-muted">
                  A reference, not the value. Set the value first with
                  <code>qits agent-mcp credentials set --key &lt;KEY&gt;</code> (the value on
                  stdin); remove it with
                  <code>qits agent-mcp credentials delete --key &lt;KEY&gt;</code>. It is never
                  shown back.
                </span>
              </label>
              <label class="flex flex-col gap-1 text-sm text-fg">
                Pre-approved tools
                <input
                  class="{{ field }}"
                  type="text"
                  name="allowedTools"
                  placeholder="one, per, comma"
                  [value]="draft().allowedTools"
                  (input)="patch({ allowedTools: text($event) })"
                />
                <span class="text-xs text-fg-muted">Empty pre-approves nothing.</span>
              </label>
              <div class="flex flex-wrap gap-2">
                <ui-action-button
                  [action]="saveAction()"
                  [fieldOf]="answer()"
                  [qitsField]="marks.reserved"
                />
                @if (editing()) {
                  <ui-action-button [action]="cancelAction" />
                }
              </div>
              @if (refusal(); as refusal) {
                <p class="m-0 text-sm text-danger" role="alert" data-refusal>{{ refusal }}</p>
              }
            </form>
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class AgentMcpCatalogPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly adminOnly = ADMIN_ONLY;
  protected readonly field = FIELD;

  /** The data marks of what the page derives from an entry or the answer (qits-2141). */
  protected readonly marks = {
    key: { derived: ['key'] },
    credential: { derived: ['headerName', 'credentialKey'] },
    tools: { derived: ['allowedTools'] },
    attachedBy: { derived: ['attachedBy'] },
    reserved: { derived: ['reservedKeys'] },
  } as const;

  /** ← All session surfaces: the list. */
  protected readonly leaving = outcomes('leave-agent-mcp-catalog', {
    list: exit('agent-configuration'),
  });

  /** The catalog; in the browser only. */
  protected readonly catalog = qitsResource(MCP_CATALOG, () => (this.browser ? {} : undefined));

  private readonly saving = qitsMutation(SAVE_MCP_ENTRY, { affects: () => [this.catalog] });
  private readonly removing = qitsMutation(DELETE_MCP_ENTRY, { affects: () => [this.catalog] });

  protected readonly draft = signal<EntryDraft>(BLANK);
  /** The form holds an existing entry: its key is fixed. */
  protected readonly editing = signal(false);
  protected readonly busy = signal(false);
  protected readonly refusal = signal<string | null>(null);
  /** The entry whose Remove waits for its second press. */
  protected readonly confirming = signal<string | null>(null);

  protected readonly state = computed((): LoadState => loadState(this.catalog));

  protected readonly forbidden = computed(
    () => this.catalog.status() === 'error' && isForbidden(this.catalog.error()),
  );

  protected readonly answer = computed(
    () =>
      (this.catalog.hasValue() ? this.catalog.value() : undefined) ?? {
        entries: [],
        reservedKeys: [],
      },
  );

  protected readonly entries = computed((): readonly McpCatalogEntry[] => this.answer().entries);

  protected readonly reservedNote = computed(() => {
    const keys = this.answer().reservedKeys;
    if (keys.length === 0) return '';
    return `${keys.join(', ')} ${keys.length === 1 ? 'is' : 'are'} reserved: the platform’s own servers render under ${keys.length === 1 ? 'that name' : 'those names'}.`;
  });

  /** The reserved key being typed, if one is. */
  protected readonly reserved = computed(() => {
    const key = this.draft().key.trim().toLowerCase();
    const reserved = this.answer().reservedKeys.some((name) => name.toLowerCase() === key);
    return key && reserved ? key : null;
  });

  protected readonly saveAction = computed((): Action => ({
    label: this.busy() ? 'Saving…' : this.editing() ? 'Save' : 'Add',
    variant: 'success',
    disabled: this.busy() || !this.draft().key.trim() || this.reserved() !== null,
    callback: () => void this.save(),
  }));

  protected readonly cancelAction: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.reset(),
  };

  protected text(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  protected patch(change: Partial<EntryDraft>): void {
    this.draft.set({ ...this.draft(), ...change });
  }

  protected editAction(entry: McpCatalogEntry): Action {
    return {
      label: 'Edit',
      variant: 'muted',
      disabled: this.busy(),
      callback: () => this.edit(entry),
    };
  }

  protected removeAction(entry: McpCatalogEntry): Action {
    const confirming = this.confirming() === entry.key;
    return {
      label: confirming ? 'Confirm remove?' : 'Remove',
      variant: confirming ? 'danger' : 'muted',
      disabled: this.busy(),
      callback: () =>
        void (confirming ? this.remove(entry.key ?? '') : this.confirming.set(entry.key ?? null)),
    };
  }

  /** Loads an entry into the form; its key becomes fixed. */
  protected edit(entry: McpCatalogEntry): void {
    this.draft.set({
      key: entry.key ?? '',
      displayName: entry.displayName ?? '',
      url: entry.url ?? '',
      headerName: entry.headerName ?? '',
      credentialKey: entry.credentialKey ?? '',
      allowedTools: (entry.allowedTools ?? []).join(', '),
    });
    this.editing.set(true);
    this.refusal.set(null);
    this.confirming.set(null);
  }

  protected reset(): void {
    this.draft.set(BLANK);
    this.editing.set(false);
    this.refusal.set(null);
  }

  /** Adds or replaces the entry in the form, then reads the catalog again. */
  protected async save(): Promise<void> {
    const draft = this.draft();
    const key = draft.key.trim();
    if (!key || this.busy() || this.reserved()) return;
    this.busy.set(true);
    this.refusal.set(null);
    try {
      await this.saving.run({
        path: { key },
        body: {
          displayName: draft.displayName.trim(),
          url: draft.url.trim(),
          headerName: draft.headerName.trim(),
          credentialKey: draft.credentialKey.trim(),
          allowedTools: [...splitTools(draft.allowedTools)],
        },
      });
      this.reset();
    } catch (error) {
      this.refusal.set(writeRefusal(error, 'The entry'));
    } finally {
      this.busy.set(false);
    }
  }

  private async remove(key: string): Promise<void> {
    this.confirming.set(null);
    this.refusal.set(null);
    this.busy.set(true);
    try {
      await this.removing.run({ path: { key } });
    } catch (error) {
      this.refusal.set(writeRefusal(error, `“${key}”`).replace('was not saved', 'was not removed'));
    } finally {
      this.busy.set(false);
    }
  }
}
