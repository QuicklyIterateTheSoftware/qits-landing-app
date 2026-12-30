import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  output,
  PLATFORM_ID,
  signal,
  untracked,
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
import type { DeployedApplication } from '$core/deployments/deployments.consumes';
import { followDeployments } from '$core/deployments/deployments-live';
import { MOVE_SERVICE, SERVICE_MOVES } from '$core/deployments/deployments.operations';
import {
  isMoving,
  isNews,
  moveOf,
  moveRefusal,
  moveSteps,
  nodeAnswer,
  sameRefusal,
  thrownMoveRefusal,
  wayBack,
  type NodeAnswer,
} from '$core/deployments/service-moves';
import { followChanged, readSettled } from '$core/events/live-changes';
import { isAway } from '$core/events/live-subjects';
import { pollRead } from '$core/events/poll-while';
import { DEPLOYMENTS } from '$core/nodes/node-services';
import { SERVICE_EVENTS } from '$core/nodes/nodes-events';
import { NODE_NAMES, SERVICE_NAMES } from '$core/nodes/nodes.operations';
import { SERVICES_BUSY_POLL_MS } from '$core/nodes/poll-services';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner } from '$ui/components/spinner/spinner';

/** The derived marks of the values. */
const marks = {
  steps: { derived: ['step', 'from', 'to'] },
  nodes: { derived: ['from', 'to'] },
  outcome: { derived: ['result', 'from', 'to'] },
  waiting: { derived: ['waiting'] },
  link: { derived: ['step'] },
  answer: { derived: ['target'] },
} as const;

/**
 * Moving a service of qits-deployments to another node (qits-5941), for its page
 * (`/nodes/-/services/:service`): the choice, the move as it happens, and what became of it. It draws
 * nothing while there is none of them.
 *
 * The page opens the choice (`choosing`), for whoever may move a service (`MOVE_ROLES`). It lists the
 * nodes and asks the deployer for each one whether the service could move there (`check`, which changes
 * nothing): a node that does not fit shows the deployer's reason, one reason for all nodes is said once.
 * A node that fits is confirmed first, with what will happen.
 *
 * A move is the service's newest in `SERVICE_MOVES`, so everybody who opens the page sees it, whoever
 * began it: its steps, its way back, and why it failed, until the service is changed again. Both copies
 * have the service's name and an id of their own, and so a page of their own: on the page of a copy that
 * is not to run any more the end is the link to the other one (`SERVICE_NAMES`).
 *
 * Staleness (qits-1270): the live stream of the project's deployments names the application at each step
 * (`followDeployments`) → the moves; without the stream `SERVICE_EVENTS`, and every 5 s while the
 * service moves, as no event tells of a step. A new step reads the copies again, and tells the page
 * (`stepped`).
 */
@Component({
  selector: 'app-service-move',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    EmptyText,
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    @if (shown(); as move) {
      <section
        class="mb-6 rounded-md border border-line bg-surface-muted px-4 py-3 text-sm"
        aria-labelledby="move-heading"
        [qitsEntity]="move"
        entityKey="id"
        [entitySource]="moves"
        [attr.data-move]="move.step"
      >
        @if (moving()) {
          <h2
            id="move-heading"
            class="m-0 text-base font-semibold wrap-anywhere"
            [fieldOf]="move"
            [qitsField]="marks.nodes"
          >
            Moving from {{ move.from }} to {{ move.to }}
          </h2>
          @if (back(); as doing) {
            <p
              class="mt-2 mb-0 wrap-anywhere text-warning-strong"
              role="status"
              [fieldOf]="move"
              [qitsField]="marks.steps"
              data-way-back
            >
              The move did not work, so it goes back. {{ doing }} The old copy on
              {{ move.from }} runs on.
            </p>
          } @else {
            <p class="mt-1 mb-0 text-fg-soft">
              This takes some minutes. The service can be used all the time.
            </p>
            <ol
              class="mt-2 mb-0 grid list-none gap-1 p-0"
              aria-label="Steps of the move"
              [fieldOf]="move"
              [qitsField]="marks.steps"
            >
              @for (line of steps(); track line.label) {
                <li
                  class="flex gap-2"
                  [class.font-semibold]="line.state === 'now'"
                  [class.text-fg-muted]="line.state === 'next'"
                  [attr.aria-current]="line.state === 'now' ? 'step' : null"
                  [attr.data-step]="line.state"
                >
                  <span class="w-4 flex-none text-center" aria-hidden="true">{{
                    line.state === 'done' ? '✓' : line.state === 'now' ? '▸' : '·'
                  }}</span>
                  <span class="min-w-0 wrap-anywhere"
                    >{{ line.label
                    }}<span class="sr-only">{{
                      line.state === 'done' ? ' (done)' : line.state === 'now' ? ' (now)' : ''
                    }}</span></span
                  >
                </li>
              }
            </ol>
          }
          @if (move.waiting) {
            <p
              class="mt-2 mb-0 text-warning-strong"
              role="status"
              [fieldOf]="move"
              [qitsField]="marks.waiting"
              data-waiting
            >
              It has waited for an answer since {{ minute(move.waiting) }}, and asks again by
              itself.
            </p>
          }
        } @else if (move.result === 'failed') {
          <h2
            id="move-heading"
            class="m-0 text-base font-semibold wrap-anywhere text-danger"
            [fieldOf]="move"
            [qitsField]="marks.outcome"
          >
            The move to {{ move.to }} failed
          </h2>
          <p class="mt-1 mb-0 wrap-anywhere" [fieldOf]="move" [qitsField]="marks.nodes">
            The service runs on {{ move.from }} as before.
          </p>
        } @else {
          <h2
            id="move-heading"
            class="m-0 text-base font-semibold wrap-anywhere"
            [fieldOf]="move"
            [qitsField]="marks.outcome"
          >
            The service moved to {{ move.to }}
          </h2>
          <p class="mt-1 mb-0 wrap-anywhere" [fieldOf]="move" [qitsField]="marks.nodes">
            This is the page of the old copy on {{ move.from }}.
            @if (!other()) {
              The new copy is in the list of all services.
            }
          </p>
        }
        @if (move.reason) {
          <p class="mt-2 mb-0 wrap-anywhere" [fieldOf]="move" qitsField="reason" data-reason>
            {{ move.reason }}
          </p>
        }
        @if (other(); as copy) {
          <p class="mt-2 mb-0">
            <a
              class="font-semibold text-accent"
              [qitsExit]="opening.copy"
              [exitParams]="{ service: copy }"
              [fieldOf]="move"
              [qitsField]="marks.link"
              data-other-copy
              >{{ moving() ? 'Open the other copy' : 'Open the new copy' }}</a
            >
          </p>
        }
      </section>
    }
    <ui-load-failure
      message="Whether the service moves could not be read."
      [class.hidden]="moves.status() !== 'error'"
      (retry)="moves.reload()"
    />
    @if (choosing() && !moving()) {
      <section
        class="mb-6 rounded-md border border-line px-4 py-3 text-sm"
        aria-labelledby="choose-heading"
        data-choice
      >
        @if (target(); as to) {
          <div
            role="alertdialog"
            aria-labelledby="choose-heading"
            aria-describedby="confirm-text"
            data-confirm
          >
            <h2 id="choose-heading" class="m-0 text-base font-semibold wrap-anywhere">
              Move {{ name() }} to {{ to }}?
            </h2>
            <div id="confirm-text">
              <ul class="mt-2 mb-0 max-w-[45rem] list-disc space-y-1 pl-5">
                <li>
                  A second copy starts on {{ to }}. Both copies run for some minutes, so the service
                  can be used all the time.
                </li>
                <li>Once the new copy answers, callers are sent to it, and the old copy ends.</li>
                <li>
                  If anything fails before that, the old copy stays and the new one is removed.
                </li>
                <li>Until it is over, new releases of this service wait.</li>
              </ul>
            </div>
            <div class="mt-3 flex flex-wrap gap-2">
              <ui-action-button [action]="confirmAction()" />
              <ui-action-button [action]="cancelAction" />
            </div>
          </div>
        } @else {
          <h2 id="choose-heading" class="m-0 text-base font-semibold wrap-anywhere">
            Move {{ name() }} to another node
          </h2>
          <ui-load-failure
            message="The nodes could not be read."
            [class.hidden]="nodesState() !== 'error'"
            (retry)="nodes.reload()"
          />
          <ui-spinner
            [state]="nodesState()"
            class="min-h-12"
            [class.hidden]="nodesState() === 'error'"
          >
            @if (forAll(); as why) {
              <div role="status" data-no-node>
                <p class="mt-2 mb-0">It cannot move to any node now:</p>
                <p class="mt-1 mb-0 wrap-anywhere">{{ why }}</p>
              </div>
            } @else {
              <ul
                class="mt-2 mb-0 grid list-none gap-0 p-0"
                aria-label="Nodes"
                [qitsEntityList]="nodes"
              >
                @for (node of targets(); track node.target) {
                  <li
                    class="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line-subtle py-2"
                    [qitsEntity]="node"
                    entityKey="target"
                    [attr.data-node]="node.target"
                  >
                    <div class="min-w-0 flex-1 basis-56">
                      <span
                        class="font-semibold wrap-anywhere"
                        [fieldOf]="node"
                        qitsField="target"
                        >{{ node.target }}</span
                      >
                      <p
                        class="m-0 wrap-anywhere text-fg-soft"
                        [fieldOf]="node"
                        [qitsField]="marks.answer"
                        data-answer
                      >
                        {{ said(node.target) }}
                      </p>
                    </div>
                    @if (fits(node.target)) {
                      <ui-action-button
                        [action]="moveAction(node.target)"
                        [fieldOf]="node"
                        [qitsField]="marks.answer"
                      />
                    }
                  </li>
                } @empty {
                  <li uiEmptyText class="text-fg-muted">There is no node.</li>
                }
              </ul>
            }
          </ui-spinner>
          <div class="mt-3 flex flex-wrap gap-2">
            <ui-action-button [action]="askAgainAction()" />
            <ui-action-button [action]="closeAction" />
          </div>
        }
        @if (refusal(); as text) {
          <p class="mt-2 mb-0 wrap-anywhere text-danger" role="alert" data-move-refusal>
            {{ text }}
          </p>
        }
      </section>
    }
  `,
})
export class ServiceMove {
  /** The id of the copy whose page this is. */
  readonly service = input.required<string>();
  /** The service's name in Docker, which both copies have. */
  readonly name = input.required<string>();
  /** The application it runs, as qits-deployments knows it. */
  readonly application =
    input.required<Pick<DeployedApplication, 'name' | 'environmentName' | 'projectSlug'>>();
  /** When the service was changed last: a move that failed before that is no news any more. */
  readonly requestedAt = input<string>();
  /** Whether the nodes to choose from are open. */
  readonly choosing = model(false);
  /** The move came to another step, which changes the service. */
  readonly stepped = output();

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followDeployments(() => this.application().projectSlug ?? undefined);

  protected readonly opening = outcomes('open-other-service-copy', {
    copy: exit('nodes/-/services/:service'),
  });

  protected readonly moves = qitsResource(
    readSettled(SERVICE_MOVES, () => this.live()),
    () => (this.browser ? {} : undefined),
    { refreshOn: { names: SERVICE_EVENTS, when: () => isAway(this.live()), debounceMs: 1_000 } },
  );
  /** The newest move of this service. */
  private readonly newest = computed(() =>
    this.moves.hasValue() ? moveOf(this.name(), this.moves.value()?.moves ?? []) : undefined,
  );
  /** Whether it is moving now. */
  readonly moving = computed(() => {
    const move = this.newest();
    return !!move && isMoving(move);
  });

  /** The services by name: the other copy is one of them, for as long as it is to run. */
  private readonly copies = qitsResource(
    SERVICE_NAMES,
    () => (this.browser && this.newest() ? {} : undefined),
    { showsReloadError: true },
  );
  private readonly running = computed(() =>
    this.copies.hasValue() && !this.copies.reloadError()
      ? (this.copies.value() ?? []).filter(
          ({ consumer, name, wanted }) =>
            consumer === DEPLOYMENTS && name === this.name() && wanted === 'running',
        )
      : [],
  );
  /** The id of the other copy. */
  protected readonly other = computed(
    () => this.running().find(({ id }) => id !== this.service())?.id,
  );
  /** Whether the service moved away from the copy whose page this is. */
  readonly movedAway = computed(
    () =>
      this.newest()?.result === 'moved' &&
      this.copies.hasValue() &&
      !this.running().some(({ id }) => id === this.service()),
  );

  /** The move, while it is worth a word on this page. */
  protected readonly shown = computed(() => {
    const move = this.newest();
    if (!move) return undefined;
    const said =
      this.moving() ||
      (move.result === 'failed' ? isNews(move, this.requestedAt()) : this.movedAway());
    return said ? move : undefined;
  });
  protected readonly steps = computed(() => {
    const move = this.shown();
    return move ? moveSteps(move) : [];
  });
  protected readonly back = computed(() => {
    const move = this.shown();
    return move ? wayBack(move) : null;
  });

  protected readonly nodes = qitsResource(NODE_NAMES, () =>
    this.browser && this.choosing() ? {} : undefined,
  );
  protected readonly nodesState = computed(() => loadState(this.nodes));
  protected readonly targets = computed(() =>
    this.nodes.hasValue() ? (this.nodes.value() ?? []) : [],
  );
  /** What the deployer said of each node, by its name; nothing while it is asked. */
  private readonly answers = signal<ReadonlyMap<string, NodeAnswer>>(new Map());
  private asked = 0;
  /** How many nodes the deployer has not answered for. */
  private readonly unanswered = signal(0);
  protected readonly forAll = computed(() =>
    this.unanswered() ? null : sameRefusal([...this.answers().values()]),
  );

  /** The node to confirm. */
  protected readonly target = linkedSignal<boolean, string | null>({
    source: this.choosing,
    computation: () => null,
  });
  private readonly mutation = qitsMutation(MOVE_SERVICE);
  private readonly busy = signal(false);
  protected readonly refusal = linkedSignal<boolean, string | null>({
    source: this.choosing,
    computation: () => null,
  });

  protected readonly marks = marks;
  protected readonly minute = utcMinute;

  protected readonly confirmAction = computed((): Action => ({
    label: this.busy() ? 'Starting…' : 'Move it',
    variant: 'success',
    disabled: this.busy(),
    callback: () => void this.start(),
  }));
  protected readonly cancelAction: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.choose(null),
  };
  protected readonly askAgainAction = computed((): Action => ({
    label: 'Ask again',
    variant: 'muted',
    disabled: this.unanswered() > 0,
    callback: () => this.ask(),
  }));
  protected readonly closeAction: Action = {
    label: 'Close',
    variant: 'muted',
    callback: () => this.choosing.set(false),
  };

  constructor() {
    followChanged(this.live, this.moves, (names) => names.includes(this.application().name ?? ''));
    pollRead([this.moves], SERVICES_BUSY_POLL_MS, () => this.moving() && isAway(this.live()));

    effect(() => {
      if (this.choosing() && this.targets().length) untracked(() => this.ask());
    });

    let before: string | undefined;
    effect(() => {
      const move = this.newest();
      const now = move && `${move.id} ${move.step}`;
      const moved = before !== undefined && now !== before;
      if (this.moves.hasValue()) before = now ?? '';
      if (moved) {
        untracked(() => {
          this.copies.reload();
          this.stepped.emit();
        });
      }
    });
  }

  protected said(node: string): string {
    const answer = this.answers().get(node);
    if (!answer) return 'Asking whether it fits…';
    switch (answer.kind) {
      case 'fits':
        return 'The service can move there.';
      case 'here':
        return 'The service runs here now.';
      default:
        return answer.why;
    }
  }

  protected fits(node: string): boolean {
    return this.answers().get(node)?.kind === 'fits';
  }

  protected moveAction(node: string): Action {
    return { label: 'Move here…', variant: 'muted', callback: () => this.choose(node) };
  }

  /** What a move of the service to `node` is asked with. */
  private request(node: string, check?: true) {
    const { name, environmentName } = this.application();
    return {
      path: { applicationId: name ?? '' },
      query: { environment: environmentName ?? '' },
      body: check ? { node, check } : { node },
    };
  }

  /** Asks the deployer for every node whether the service could move there. */
  private ask(): void {
    const round = ++this.asked;
    const targets = this.targets();
    this.answers.set(new Map());
    this.unanswered.set(targets.length);
    for (const { target } of targets) {
      void this.check(target).then((answer) => {
        if (round !== this.asked) return;
        this.answers.update((answers) => new Map(answers).set(target, answer));
        this.unanswered.update((count) => count - 1);
      });
    }
  }

  private async check(node: string): Promise<NodeAnswer> {
    try {
      const { data, error, response } = await MOVE_SERVICE.fetch(this.request(node, true));
      return data
        ? nodeAnswer(data)
        : {
            kind: 'refused',
            why: moveRefusal(
              response?.status,
              (error as { message?: string } | undefined)?.message,
            ),
          };
    } catch (error) {
      return { kind: 'refused', why: thrownMoveRefusal(error) };
    }
  }

  private choose(node: string | null): void {
    this.refusal.set(null);
    this.target.set(node);
  }

  private async start(): Promise<void> {
    const node = this.target();
    if (!node || this.busy()) return;
    this.refusal.set(null);
    this.busy.set(true);
    try {
      const begun = await this.mutation.run(this.request(node));
      if (begun?.id) {
        // The answer is the move's first step: shown at once, then read again.
        const move = { ...begun, id: begun.id };
        this.moves.update((list) => ({ moves: [move, ...(list?.moves ?? [])] }));
        this.choosing.set(false);
      } else {
        this.refusal.set(begun?.reason ?? null);
      }
      this.moves.reload();
    } catch (error) {
      this.refusal.set(thrownMoveRefusal(error));
    } finally {
      this.busy.set(false);
    }
  }
}
