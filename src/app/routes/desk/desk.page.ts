import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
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
  qitsResource,
} from '@qits/angular';
import { DELIVERY_DESK_PROJECT } from '$core/desk/delivery-desk';
import type { DeskTriggerEvent, DeskTriggerMessage } from '$core/desk/desk-triggers.consumes';
import { DESK_TRIGGER_MESSAGES } from '$core/desk/desk.operations';
import { AllOpenIssues } from '$core/work/all-open-issues';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { commentAnchor } from '$core/work/comment-anchor';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { AgentDialog } from '$patterns/agents/agent-dialog/agent-dialog';
import { DeskConversation } from '$patterns/desk/desk-conversation/desk-conversation';
import { OpenIssues } from '$patterns/desk/open-issues/open-issues';
import type { Action } from '$ui/components/action-button/action';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** A whole ref of this shape is a release request's (`<repository>-rr-<n>`). */
const RELEASE_REQUEST_REF = /^\S+-rr-\d+$/;

/** A trigger message's state, as a chip's tone. */
function stateTone(state: string | undefined): ChipTone {
  switch (state) {
    case 'DELIVERED':
      return 'ok';
    case 'QUEUED':
    case 'OWED':
      return 'waiting';
    case 'FAILED':
      return 'failed';
    default:
      return 'neutral';
  }
}

/** `instant`, allowing the generated client's `| null`, as `utcMinute` formats it. */
function when(instant: string | null | undefined): string {
  return utcMinute(instant ?? undefined);
}

/**
 * The Desk page, at `/desk`, of no project (qits-5417): the desk itself, what it runs and the
 * change to a new one (`DeskConversation`, qits-5859), the open issues of all projects
 * (`OpenIssues`, qits-1819), then every message the platform's one delivery desk
 * (`DELIVERY_DESK_PROJECT`) was sent by its desk triggers (epic qits-1604), newest `openedAt` first —
 * qits-projects answers them in that order already.
 *
 * Each row shows the window's state (OPEN, OWED, DELIVERED, QUEUED or FAILED), when it opened and,
 * once closed, when; while it is not yet accepted (`acceptedAt` null — OWED or FAILED) how many
 * deliveries were tried and the last one's refusal, when the service gave one. Below that, the
 * lines it collected: each event's source, the item it names, its label and its cause. The item
 * links into the project the line names (`projectSlug`), through the declared exits of
 * `open-desk-line` (`app.routes.ts` has both routes): to the release request's page for a ref
 * without white space that ends in `-rr-<n>`, to the work item's page for a ref that is exactly
 * `<projectSlug>-<number>`. Any other ref (a UUID, `target <name>`, `branch <name>`) is plain text,
 * and an empty one is not shown. A line that names a comment (a
 * `desk-mentioned` one carries `commentId`, qits-1660) links to that comment on the work item page
 * (`#comment-<commentId>`), so a person can read exactly what the desk was told about. The exact text sent to the desk is
 * in a collapsible `<details>`, hidden while the window is still OPEN: it collects while the desk
 * works, and `message` is null until it is sent.
 *
 * The messages come from the page's own `qitsResource` over `DESK_TRIGGER_MESSAGES` (qits-2146),
 * read in the browser only, once per visit. A read that fails says so, with Retry. Marks
 * (qits-2141): the list is that read, each window a message by its id, each line an event of it.
 *
 * The header's one action, Agent (qits-2495), opens `app-agent-dialog` for the delivery
 * desk's named agent (`desk`): its state and its live terminal, typed into directly, the desk started if it is
 * not running. It has no page context to insert.
 *
 * Staleness (qits-1270): none yet for the messages. No domain event marks a window opening, closing or being
 * delivered — a gap the "Live domain events" section of `AGENTS.md` lists others like — so Retry
 * is the only way to read this page again today.
 */
@Component({
  selector: 'app-desk-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AgentDialog,
    Chip,
    DeskConversation,
    LoadFailure,
    OpenIssues,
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
      <app-page-layout title="Desk" [actions]="headerActions">
        <app-desk-conversation class="mb-8" />
        <app-open-issues [read]="openIssues.resource" />
        <h2 class="mt-0 mb-2 text-base font-semibold text-fg">Messages to the delivery desk</h2>
        <p class="mt-0 mb-4 text-sm text-fg-soft">What its desk triggers told it, newest first.</p>
        <ui-load-failure
          message="The desk trigger messages could not be read."
          [class.hidden]="state() !== 'error'"
          (retry)="retry()"
        />
        <ui-spinner [state]="state()" class="min-h-48" [class.hidden]="state() === 'error'">
          <ul class="m-0 flex list-none flex-col gap-2 p-0" [qitsEntityList]="read">
            @for (message of messages(); track message.id) {
              <li
                class="rounded-md border border-line bg-surface px-3 py-2"
                [qitsEntity]="message"
                entityKey="id"
              >
                <div class="flex flex-wrap items-baseline gap-2">
                  <ui-chip
                    [label]="label(message)"
                    [tone]="tone(message)"
                    [fieldOf]="message"
                    [qitsField]="{ derived: ['state'] }"
                  />
                  <span
                    class="text-xs whitespace-nowrap text-fg-muted"
                    [fieldOf]="message"
                    [qitsField]="{ derived: ['openedAt'] }"
                    >{{ when(message.openedAt) }}</span
                  >
                  <span
                    class="text-xs whitespace-nowrap text-fg-muted"
                    [class.hidden]="!message.closedAt"
                    [fieldOf]="message"
                    [qitsField]="{ derived: ['closedAt'] }"
                    >– {{ when(message.closedAt) }}</span
                  >
                  <span
                    class="text-xs whitespace-nowrap text-fg-muted"
                    [class.hidden]="accepted(message)"
                    [fieldOf]="message"
                    [qitsField]="{ derived: ['attempts'] }"
                  >
                    {{ message.attempts ?? 0 }} attempt{{ message.attempts === 1 ? '' : 's' }}
                    <span
                      [class.hidden]="!message.lastDetail"
                      [fieldOf]="message"
                      [qitsField]="{ derived: ['lastStatus', 'lastDetail'] }"
                      >— {{ message.lastStatus }} {{ message.lastDetail }}</span
                    >
                  </span>
                </div>
                <ul class="mt-2 flex list-none flex-col gap-1 p-0 text-sm text-fg-soft">
                  @for (event of message.events ?? []; track eventKey(event)) {
                    <li
                      class="flex flex-wrap items-baseline gap-1.5"
                      [qitsEntity]="event"
                      entityKey="eventId"
                    >
                      <span
                        class="text-xs font-semibold text-fg-muted"
                        [fieldOf]="event"
                        qitsField="source"
                        >{{ event.source }}</span
                      >
                      @let kind = linked(event);
                      @if (kind === 'releaseRequest') {
                        <a
                          class="font-mono text-accent no-underline hover:underline"
                          [qitsExit]="opening.releaseRequest"
                          [exitParams]="{
                            slug: event.projectSlug ?? '',
                            requestId: event.itemRef ?? '',
                          }"
                          [fieldOf]="event"
                          qitsField="itemRef"
                          >{{ event.itemRef }}</a
                        >
                      } @else if (kind === 'workItem') {
                        <a
                          class="font-mono text-accent no-underline hover:underline"
                          [qitsExit]="opening.workItem"
                          [exitParams]="{ slug: event.projectSlug ?? '', id: event.itemRef ?? '' }"
                          [exitFragment]="fragment(event)"
                          [fieldOf]="event"
                          qitsField="itemRef"
                          >{{ event.itemRef }}</a
                        >
                      } @else {
                        <span
                          class="font-mono"
                          [class.hidden]="!event.itemRef"
                          [fieldOf]="event"
                          qitsField="itemRef"
                          >{{ event.itemRef }}</span
                        >
                      }
                      <span
                        [class.hidden]="!event.label"
                        [fieldOf]="event"
                        [qitsField]="{ derived: ['label'] }"
                        >({{ event.label }})</span
                      >
                      <span
                        class="text-xs text-fg-muted"
                        [class.hidden]="!event.cause"
                        [fieldOf]="event"
                        qitsField="cause"
                        >{{ event.cause }}</span
                      >
                    </li>
                  }
                </ul>
                <details class="mt-2" [class.hidden]="!message.message">
                  <summary class="cursor-pointer text-xs text-fg-muted">Message</summary>
                  <pre
                    class="mt-1 max-h-64 overflow-auto rounded bg-surface-inverse p-2 text-xs whitespace-pre-wrap text-fg-on-inverse"
                    [fieldOf]="message"
                    qitsField="message"
                    >{{ message.message }}</pre>
                </details>
              </li>
            }
          </ul>
          <p
            class="m-0 px-3 py-8 text-center text-sm text-fg-muted"
            [class]="state() === 'loaded' && messages().length === 0 ? 'block' : 'hidden'"
          >
            No desk trigger messages yet.
          </p>
        </ui-spinner>
      </app-page-layout>
      @if (agentOpen()) {
        <app-agent-dialog
          [projectId]="deskProject"
          agent="desk"
          title="Front desk agent"
          (closed)="agentOpen.set(false)"
        />
      }
    </div>
  `,
})
export class DeskPage {
  /** The open issues of all projects, as the desk icon counts them (qits-5417). */
  protected readonly openIssues = inject(AllOpenIssues);

  constructor() {
    this.openIssues.follow(inject(DestroyRef));
  }

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly when = when;

  /**
   * Where a line's item leads (`open-desk-line`, epic qits-2000), one exit per kind, chosen in the
   * template: a release request's page (`releaseRequest`) or a work item's (`workItem`), at the
   * comment the line came from when it names one.
   */
  protected readonly opening = outcomes('open-desk-line', {
    releaseRequest: exit('projects/:slug/releases/requests/:requestId'),
    workItem: exit('projects/:slug/work/detail/:id'),
  });

  /** Whether the desk agent's dialog is open (qits-2495). */
  protected readonly agentOpen = signal(false);

  /** The project of the agent dialog's desk. */
  protected readonly deskProject = DELIVERY_DESK_PROJECT;

  /**
   * The header's one action (qits-2495): Agent opens the front desk's dialog
   * (`open-desk-agent`), which starts the desk if it is not running.
   */
  protected readonly headerActions: readonly Action[] = [
    {
      label: 'Agent',
      variant: 'muted',
      details: {
        title: 'The front desk agent',
        items: ['Its terminal, live: type to it directly', 'Started if it is not running'],
      },
      callback: () => this.agentOpen.set(true),
    },
  ];

  /** The delivery desk's trigger messages, in the browser only (the server has no session). */
  protected readonly read = qitsResource(DESK_TRIGGER_MESSAGES, () =>
    this.browser ? { path: { projectId: DELIVERY_DESK_PROJECT } } : undefined,
  );

  protected readonly messages = computed(() =>
    this.read.hasValue() ? (this.read.value()?.messages ?? []) : [],
  );

  protected readonly state = computed((): LoadState => loadState(this.read));

  protected label(message: DeskTriggerMessage): string {
    return (message.state ?? '').toLowerCase();
  }

  protected tone(message: DeskTriggerMessage): ChipTone {
    return stateTone(message.state);
  }

  /** Whether the desk's daemon has already taken the message (DELIVERED or QUEUED). */
  protected accepted(message: DeskTriggerMessage): boolean {
    return !!message.acceptedAt;
  }

  protected eventKey(event: DeskTriggerEvent): string {
    return event.eventId ?? `${event.source ?? ''}:${event.itemRef ?? ''}`;
  }

  /** Which page an event's `itemRef` opens, none when the template shows it as plain text. */
  protected linked(event: DeskTriggerEvent): 'releaseRequest' | 'workItem' | undefined {
    const { itemRef: ref, projectSlug: slug } = event;
    if (!ref || !slug) return undefined;
    if (RELEASE_REQUEST_REF.test(ref)) return 'releaseRequest';
    const isItem = ref.startsWith(`${slug}-`) && /^\d+$/.test(ref.slice(slug.length + 1));
    return isItem ? 'workItem' : undefined;
  }

  /** The fragment of the link: the comment the line came from, when it names one (qits-1660). */
  protected fragment(event: DeskTriggerEvent): string | undefined {
    return event.commentId ? commentAnchor(event.commentId) : undefined;
  }

  /** Reads the list again after a failed read. */
  protected retry(): void {
    this.read.reload();
  }
}
