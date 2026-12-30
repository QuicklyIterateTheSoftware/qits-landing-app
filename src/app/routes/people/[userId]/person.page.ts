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
  type Signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import { map } from 'rxjs';
import { People } from '$core/idp/people';
import { PERSON_RELEASE_REQUESTS, PERSON_WORK } from '$core/idp/person.operations';
import {
  affectsAnyReleaseRequests,
  RELEASE_REQUEST_EVENTS,
} from '$core/projects/release-request-events';
import { requestStateLabel, requestTone } from '$core/projects/release-request-states';
import { loadState } from '$core/resources/load-state';
import { relativeSince } from '$core/workspaces/agent-labels';
import {
  AGENT_WORK_EVENTS,
  orderedWork,
  OVERVIEW_CHUNK,
  requestNote,
} from '$core/workspaces/agent-overview';
import type { AgentReleaseRequest } from '$core/workspaces/agent-overview.consumes';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';
import { Tag } from '$ui/components/tag/tag';

/**
 * A person's page, at `/people/:userId`: mirrors an agent's Overview tab with the work assigned to
 * the person across every project (`PERSON_WORK`) and the release requests they take part in across
 * every project (`PERSON_RELEASE_REQUESTS`). The heading shows the person's username (`People`,
 * never "you"), with their qits-idp subject UUID beside it when resolved.
 *
 * Staleness (qits-1270): `AGENT_WORK_EVENTS` of any project → the work; `RELEASE_REQUEST_EVENTS`
 * of any project (`affectsAnyReleaseRequests`) → the release requests; both the resources' own
 * `refreshOn`, debounced.
 */
@Component({
  selector: 'app-person-page',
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
    Tag,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout [title]="heading()">
        @if (username()) {
          <p class="mt-0 mb-6 font-mono text-xs text-fg-muted">{{ userId() }}</p>
        }
        <div class="flex flex-col gap-8">
          <section aria-labelledby="person-work">
            <h2 id="person-work" class="m-0 mb-2 text-base font-semibold text-fg">Work</h2>
            <ui-load-failure
              message="The work of this person could not be read."
              [class.hidden]="workState() !== 'error'"
              (retry)="work.reload()"
            />
            <ui-spinner
              [state]="workState()"
              class="min-h-8"
              [class.hidden]="workState() === 'error'"
              [qitsEntityList]="work"
            >
              <ul class="m-0 list-none p-0" aria-label="Work of this person">
                @for (item of shownWork(); track item.qualifiedId) {
                  <li
                    class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 text-sm"
                    [qitsEntity]="item"
                    entityKey="qualifiedId"
                  >
                    <a
                      class="min-w-56 flex-1 text-fg no-underline wrap-anywhere hover:underline"
                      [qitsExit]="openingItem.open"
                      [exitParams]="{ id: item.qualifiedId ?? '' }"
                    >
                      <span
                        class="mr-1 font-mono text-xs text-fg-muted"
                        [fieldOf]="item"
                        qitsField="qualifiedId"
                        >{{ item.qualifiedId }}</span
                      >&ngsp;<span [fieldOf]="item" qitsField="title">{{ item.title }}</span>
                    </a>
                    @if (item.blocked) {
                      <ui-chip
                        label="blocked"
                        tone="waiting"
                        [fieldOf]="item"
                        [qitsField]="{ derived: ['blocked'] }"
                      />
                    }
                    <ui-tag
                      [label]="words(item.status)"
                      [fieldOf]="item"
                      [qitsField]="{ derived: ['status'] }"
                    />
                  </li>
                }
              </ul>
              <button
                type="button"
                class="mt-3 rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg hover:bg-surface-muted"
                [class.hidden]="items().length <= shownWork().length"
                (click)="moreWork()"
              >
                Show more work
              </button>
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="items().length">
                No work is assigned to this person.
              </p>
            </ui-spinner>
          </section>

          <section aria-labelledby="person-requests">
            <h2 id="person-requests" class="m-0 mb-2 text-base font-semibold text-fg">
              Release requests
            </h2>
            <ui-load-failure
              message="The release requests of this person could not be read."
              [class.hidden]="requestsState() !== 'error'"
              (retry)="requests.reload()"
            />
            <ui-spinner
              [state]="requestsState()"
              class="min-h-8"
              [class.hidden]="requestsState() === 'error'"
              [qitsEntityList]="requests"
            >
              <ul class="m-0 list-none p-0" aria-label="Release requests of this person">
                @for (request of shownRequests(); track request.qualifiedId) {
                  <li
                    class="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line py-2 text-sm text-fg-soft"
                    [qitsEntity]="request"
                    entityKey="qualifiedId"
                  >
                    @if (request.projectSlug) {
                      <a
                        class="font-mono text-xs text-fg no-underline hover:underline"
                        [qitsExit]="openingRequest.open"
                        [exitParams]="{ requestId: request.qualifiedId ?? '' }"
                        [fieldOf]="request"
                        qitsField="qualifiedId"
                        >{{ request.qualifiedId }}</a
                      >
                    } @else {
                      <span
                        class="font-mono text-xs text-fg"
                        [fieldOf]="request"
                        qitsField="qualifiedId"
                        >{{ request.qualifiedId }}</span
                      >
                    }
                    <span class="text-fg" [fieldOf]="request" qitsField="repoName">{{
                      request.repoName
                    }}</span>
                    <span
                      class="min-w-40 flex-1 wrap-anywhere"
                      [fieldOf]="request"
                      [qitsField]="{ derived: ['state', 'detail', 'version'] }"
                      >{{ note(request) }}</span
                    >
                    @if (request.updatedAt; as at) {
                      <span
                        class="text-xs"
                        [fieldOf]="request"
                        [qitsField]="{ derived: ['updatedAt'] }"
                        >{{ since(at) }}</span
                      >
                    }
                    <ui-chip
                      [label]="stateLabel(request.state)"
                      [tone]="stateTone(request.state)"
                      [fieldOf]="request"
                      [qitsField]="{ derived: ['state'] }"
                    />
                  </li>
                }
              </ul>
              <button
                type="button"
                class="mt-3 rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-fg hover:bg-surface-muted"
                [class.hidden]="taken().length <= shownRequests().length"
                (click)="moreRequests()"
              >
                Show more release requests
              </button>
              <p uiEmptyText class="m-0 text-sm text-fg-muted" [class.hidden]="taken().length">
                This person takes part in no release request.
              </p>
            </ui-spinner>
          </section>
        </div>
      </app-page-layout>
    </div>
  `,
})
export class PersonPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly route = inject(ActivatedRoute);
  private readonly people = inject(People);

  protected readonly openingItem = outcomes('open-person-assigned-item', {
    open: exit('work/detail/:id'),
  });

  protected readonly openingRequest = outcomes('open-person-release-request', {
    open: exit('releases/requests/:requestId'),
  });

  /** The person's qits-idp subject UUID in the URL. */
  protected readonly userId = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('userId') ?? '')),
    { initialValue: '' },
  );

  constructor() {
    effect(() => {
      if (this.userId()) this.people.wantUsernames();
    });
  }

  protected readonly username = computed(() => this.people.username(this.userId()));
  protected readonly heading = computed(() => this.username() || this.userId() || 'Person');

  /** How many requests show. */
  private readonly requestsLimit = signal(OVERVIEW_CHUNK);

  protected readonly work = qitsResource(
    PERSON_WORK,
    () => {
      const assigneeId = this.userId();
      return this.browser && assigneeId ? { query: { assigneeId } } : undefined;
    },
    { refreshOn: { names: AGENT_WORK_EVENTS } },
  );

  protected readonly requests = qitsResource(
    PERSON_RELEASE_REQUESTS,
    () => {
      const participant = this.userId();
      return this.browser && participant
        ? { query: { state: 'all' as const, participant, limit: this.requestsLimit() + 1 } }
        : undefined;
    },
    {
      refreshOn: {
        names: RELEASE_REQUEST_EVENTS,
        when: (event) => affectsAnyReleaseRequests(event, this.taken()),
      },
    },
  );

  protected readonly items = computed(() =>
    orderedWork(this.work.hasValue() ? (this.work.value()?.entities ?? []) : []),
  );

  /** What was answered last: a longer list keeps the shown rows until it is read. */
  protected readonly taken: Signal<readonly AgentReleaseRequest[]> = linkedSignal<
    { readonly userId: string; readonly read: readonly AgentReleaseRequest[] | null },
    readonly AgentReleaseRequest[]
  >({
    source: () => ({
      userId: this.userId(),
      read: this.requests.hasValue() ? (this.requests.value()?.requests ?? []) : null,
    }),
    computation: ({ userId, read }, previous) =>
      read ?? (previous && previous.source.userId === userId ? previous.value : []),
  });

  protected readonly workState = computed(() => loadState(this.work));
  protected readonly requestsState = computed(() => loadState(this.requests));

  private readonly workLimit = signal(OVERVIEW_CHUNK);
  protected readonly shownWork = computed(() => this.items().slice(0, this.workLimit()));
  protected readonly shownRequests = computed(() => this.taken().slice(0, this.requestsLimit()));

  protected moreWork(): void {
    this.workLimit.update((limit) => limit + OVERVIEW_CHUNK);
  }

  protected moreRequests(): void {
    this.requestsLimit.update((limit) => limit + OVERVIEW_CHUNK);
  }

  protected readonly note = requestNote;
  protected readonly stateLabel = requestStateLabel;
  protected readonly stateTone = requestTone;
  protected readonly since = (at: string) => relativeSince(at);
  protected readonly words = requestStateLabel;
}
