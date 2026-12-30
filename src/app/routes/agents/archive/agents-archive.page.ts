import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  PLATFORM_ID,
  signal,
  untracked,
  type Signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { debounceTime, distinctUntilChanged, startWith, Subject } from 'rxjs';
import type { AgentHarness, AgentKind } from '../../../api/workspaces';
import { PROJECT_LIST } from '$core/projects/projects.operations';
import { loadState } from '$core/resources/load-state';
import { projectOfItem } from '$core/work/work-ids';
import { agentTitle, nameBesideTitle, relativeSince } from '$core/workspaces/agent-labels';
import { projectOfAgent } from '$core/workspaces/agent-lists';
import type { ArchivedAgent } from '$core/workspaces/agents.consumes';
import { ARCHIVED_AGENTS } from '$core/workspaces/agents.operations';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** How many archived agents each page fetches. */
export const ARCHIVE_PAGE_SIZE = 50;

/** How long search typing waits before querying qits-workspaces. */
export const ARCHIVE_SEARCH_DEBOUNCE_MS = 300;

const KIND_OPTIONS: readonly { readonly value: AgentKind; readonly label: string }[] = [
  { value: 'WORK', label: 'Work' },
  { value: 'WORKER', label: 'Worker' },
  { value: 'ADHOC', label: 'Ad-hoc' },
  { value: 'STANDING', label: 'Standing' },
  { value: 'PROJECT', label: 'Project' },
];

const HARNESS_OPTIONS: readonly { readonly value: AgentHarness; readonly label: string }[] = [
  { value: 'CLAUDE', label: 'Claude' },
  { value: 'AGY', label: 'AGY' },
];

const KIND_LABELS: Readonly<Record<string, string>> = {
  WORK: 'work',
  WORKER: 'worker',
  ADHOC: 'ad-hoc',
  STANDING: 'standing',
  PROJECT: 'project',
};

/**
 * Older (`REMOVED` and `OBSOLETE`) agents across all projects, at `/agents/archive` (qits-6022):
 * newest-first, filterable by project, kind, harness and free-text search, and paginated via
 * `limit`/`offset` with a "Show more" button driven by `hasMore`.
 *
 * Each row links to `/agents/:agentId` so a person can inspect the agent's Overview (work items,
 * release requests, pushed branches) and archived Chat transcripts.
 */
@Component({
  selector: 'app-agents-archive-page',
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
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Agents archive">
        <p class="m-0 mb-6 max-w-[48rem] text-sm text-fg-soft">
          Older removed and obsolete agents across all projects, ordered newest-first. Open an agent
          to inspect its work items, release requests, pushed branches and archived transcripts.
        </p>

        <div
          class="mb-6 flex flex-wrap items-center gap-3"
          role="search"
          aria-label="Filter archive"
        >
          <select
            aria-label="Project"
            class="rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-fg"
            [qitsEntityList]="projectsRead"
            [value]="project()"
            (change)="onProjectChange($event)"
          >
            <option value="">All projects</option>
            @for (p of projectOptions(); track p.slug) {
              <option
                [value]="p.slug"
                [qitsEntity]="p"
                entityKey="slug"
                [fieldOf]="p"
                [qitsField]="{ derived: ['name', 'slug'] }"
              >
                {{ p.name || p.slug }}
              </option>
            }
          </select>

          <select
            aria-label="Kind"
            class="rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-fg"
            [value]="kind()"
            (change)="onKindChange($event)"
          >
            <option value="">All kinds</option>
            @for (option of kinds; track option.value) {
              <option [value]="option.value">{{ option.label }}</option>
            }
          </select>

          <select
            aria-label="Harness"
            class="rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-fg"
            [value]="harness()"
            (change)="onHarnessChange($event)"
          >
            <option value="">All harnesses</option>
            @for (option of harnesses; track option.value) {
              <option [value]="option.value">{{ option.label }}</option>
            }
          </select>

          <input
            type="search"
            aria-label="Search archived agents"
            placeholder="Search by name, item, branch, or id…"
            class="min-w-56 flex-1 rounded-md border border-line bg-surface px-3 py-1.5 text-sm text-fg placeholder:text-fg-muted"
            [value]="searchInput()"
            (input)="onSearchInput($event)"
          />
        </div>

        <ui-load-failure
          message="Archived agents could not be read."
          [class.hidden]="listState() !== 'error'"
          (retry)="read.reload()"
        />

        <ui-spinner
          [state]="listState()"
          class="min-h-16"
          [class.hidden]="listState() === 'error'"
          [qitsEntityList]="read"
        >
          <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label="Archived agents">
            @for (agent of agents(); track agent.agentId ?? $index) {
              <li [qitsEntity]="agent" entityKey="agentId">
                <a
                  class="flex flex-col gap-1 rounded-md border border-line px-4 py-2.5 text-sm text-fg no-underline transition-shadow duration-150 hover:shadow-md"
                  [qitsExit]="opening.open"
                  [exitParams]="{ agentId: agent.agentId ?? '' }"
                >
                  <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span
                      class="font-semibold text-accent"
                      [fieldOf]="agent"
                      [qitsField]="{
                        derived: ['sessionName', 'entityId', 'displayName', 'name', 'agentId'],
                      }"
                      >{{ titleOf(agent) }}</span
                    >
                    @if (agent.entityTitle; as entityTitle) {
                      <span class="min-w-0 text-fg" [fieldOf]="agent" qitsField="entityTitle">{{
                        entityTitle
                      }}</span>
                    }
                    @if (ownNameOf(agent); as ownName) {
                      <span
                        class="text-fg-soft"
                        [fieldOf]="agent"
                        [qitsField]="{ derived: ['sessionName', 'displayName', 'name'] }"
                        >{{ ownName }}</span
                      >
                    }
                    @if (projectOf(agent); as proj) {
                      <span
                        class="text-fg-soft"
                        [fieldOf]="agent"
                        [qitsField]="{
                          derived: ['entityId', 'projectSlug', 'repositoryProjectSlug'],
                        }"
                        >{{ proj }}</span
                      >
                    }
                  </div>
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-fg-soft">
                    <ui-chip
                      [label]="(agent.state ?? 'unknown').toLowerCase()"
                      tone="neutral"
                      [fieldOf]="agent"
                      [qitsField]="{ derived: ['state'] }"
                    />
                    @if (kindLabel(agent.kind); as kindText) {
                      <span [fieldOf]="agent" [qitsField]="{ derived: ['kind'] }">{{
                        kindText
                      }}</span>
                    }
                    @if (agent.harness; as h) {
                      <span aria-hidden="true">·</span>
                      <span [fieldOf]="agent" [qitsField]="{ derived: ['harness'] }">{{
                        h.toLowerCase()
                      }}</span>
                    }
                    @if (endedTime(agent); as when) {
                      <span aria-hidden="true">·</span>
                      <span
                        [fieldOf]="agent"
                        [qitsField]="{
                          derived: ['removedAt', 'obsoleteAt', 'lastActivityAt', 'createdAt'],
                        }"
                        >{{ when }}</span
                      >
                    }
                    @if (branchCount(agent); as count) {
                      <span aria-hidden="true">·</span>
                      <span [fieldOf]="agent" [qitsField]="{ derived: ['branches'] }">{{
                        count === 1 ? '1 branch' : count + ' branches'
                      }}</span>
                    }
                  </div>
                </a>
              </li>
            }
          </ul>

          <button
            type="button"
            class="mt-4 rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg hover:bg-surface-muted disabled:opacity-50"
            [class.hidden]="!hasMore()"
            [disabled]="loadingMore()"
            (click)="showMore()"
          >
            Show more
          </button>

          <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="agents().length">
            No archived agents match these filters.
          </p>
        </ui-spinner>
      </app-page-layout>
    </div>
  `,
})
export class AgentsArchivePage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly kinds = KIND_OPTIONS;
  protected readonly harnesses = HARNESS_OPTIONS;

  protected readonly opening = outcomes('open-archived-agent', {
    open: exit('agents/:agentId'),
  });

  protected readonly project = signal('');
  protected readonly kind = signal<AgentKind | ''>('');
  protected readonly harness = signal<AgentHarness | ''>('');
  protected readonly searchInput = signal('');

  private readonly searchSubject = new Subject<string>();
  protected readonly searchQuery = toSignal(
    this.searchSubject.pipe(
      debounceTime(ARCHIVE_SEARCH_DEBOUNCE_MS),
      distinctUntilChanged(),
      startWith(''),
    ),
    { initialValue: '' },
  );

  private readonly offset = signal(0);

  protected readonly projectsRead = qitsResource(PROJECT_LIST, () =>
    this.browser ? {} : undefined,
  );

  protected readonly projectOptions = computed(() => {
    const entries = this.projectsRead.hasValue() ? (this.projectsRead.value()?.entries ?? []) : [];
    const list = entries.flatMap((entry) => (entry.project ? [entry.project] : []));
    return [...list].sort((a, b) => (a.name ?? a.slug ?? '').localeCompare(b.name ?? b.slug ?? ''));
  });

  private readonly filterKey = computed(() =>
    JSON.stringify([this.project(), this.kind(), this.harness(), this.searchQuery().trim()]),
  );

  protected readonly read = qitsResource(ARCHIVED_AGENTS, () => {
    if (!this.browser) return undefined;
    const projectId = this.project() || undefined;
    const kind = this.kind() || undefined;
    const harness = this.harness() || undefined;
    const q = this.searchQuery().trim() || undefined;
    return {
      query: {
        state: 'ARCHIVED' as const,
        limit: ARCHIVE_PAGE_SIZE,
        offset: this.offset(),
        ...(projectId ? { projectId } : {}),
        ...(kind ? { kind } : {}),
        ...(harness ? { harness } : {}),
        ...(q ? { q } : {}),
      },
    };
  });

  protected readonly agents: Signal<readonly ArchivedAgent[]> = linkedSignal<
    {
      readonly key: string;
      readonly offset: number;
      readonly page: readonly ArchivedAgent[] | null;
    },
    readonly ArchivedAgent[]
  >({
    source: () => ({
      key: this.filterKey(),
      offset: this.offset(),
      page: this.read.hasValue() ? (this.read.value()?.agents ?? []) : null,
    }),
    computation: ({ key, offset, page }, previous) => {
      if (page === null) {
        return previous && previous.source.key === key ? previous.value : [];
      }
      if (offset === 0 || !previous || previous.source.key !== key) return page;
      const seen = new Set(previous.value.map((a) => a.agentId));
      return [...previous.value, ...page.filter((a) => !seen.has(a.agentId))];
    },
  });

  protected readonly hasMore = computed(() =>
    this.read.hasValue() ? Boolean(this.read.value()?.hasMore) : false,
  );

  protected readonly loadingMore = computed(() => this.offset() > 0 && this.read.isLoading());

  protected readonly listState = computed((): LoadState => {
    if (this.offset() > 0 && this.read.isLoading()) return 'loaded';
    return loadState(this.read);
  });

  constructor() {
    // Reset pagination whenever any filter changes.
    effect(() => {
      this.filterKey();
      untracked(() => {
        this.offset.set(0);
      });
    });
  }

  protected onProjectChange(event: Event): void {
    this.project.set((event.target as HTMLSelectElement).value);
  }

  protected onKindChange(event: Event): void {
    this.kind.set((event.target as HTMLSelectElement).value as AgentKind | '');
  }

  protected onHarnessChange(event: Event): void {
    this.harness.set((event.target as HTMLSelectElement).value as AgentHarness | '');
  }

  protected onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchInput.set(value);
    this.searchSubject.next(value);
  }

  protected showMore(): void {
    this.offset.set(this.agents().length);
  }

  protected titleOf(agent: ArchivedAgent): string {
    return agentTitle(agent);
  }

  protected ownNameOf(agent: ArchivedAgent): string | undefined {
    return nameBesideTitle(agent);
  }

  protected projectOf(agent: ArchivedAgent): string | undefined {
    return projectOfItem(agent.entityId) ?? projectOfAgent(agent);
  }

  protected kindLabel(kind: string | null | undefined): string | null {
    if (!kind) return null;
    return KIND_LABELS[kind] ?? kind.toLowerCase();
  }

  protected endedTime(agent: ArchivedAgent): string | null {
    const iso = agent.removedAt ?? agent.obsoleteAt ?? agent.lastActivityAt ?? agent.createdAt;
    return iso ? relativeSince(iso) : null;
  }

  protected branchCount(agent: ArchivedAgent): number {
    return agent.branches?.length ?? 0;
  }
}
