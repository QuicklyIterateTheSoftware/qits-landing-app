import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  linkedSignal,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
} from '@qits/angular';
import { map } from 'rxjs';
import { LIFETIME, LIFETIMES, MEMORY, memoryOf } from '$core/nodes/node-settings';
import { followChanged, readSettled } from '$core/events/live-changes';
import { followNodes, nodesRefresh } from '$core/nodes/nodes-live';
import {
  nodesRefusal,
  outsideUnavailable,
  READ_FORBIDDEN,
  readForbidden,
} from '$core/nodes/nodes-refusals';
import type { JoinTokenAnswer } from '$core/nodes/nodes.consumes';
import { JOIN_TOKEN_CREATE, NODE_LIST } from '$core/nodes/nodes.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { TakeBackInvite } from '$patterns/nodes/take-back-invite/take-back-invite';
import { CopyText } from '$patterns/workspaces/copy-text/copy-text';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner } from '$ui/components/spinner/spinner';

const FIELD =
  'h-9 w-full min-w-0 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg';

/**
 * Adding a node, at `/nodes/-/add` (qits-5015; `-` is no node's name): choose a target, how long the
 * invite is valid and the agent's memory limit, then copy the one line that nodes-control answers and
 * run it on the machine.
 *
 * The line carries the join token and is shown once. It is this page's state alone: never stored, never
 * in a URL, a log or a data mark, and gone with Done or on leaving. The app never composes it.
 *
 * The targets are nodes-control's own list, which has every target of qits-system. `?target=` names
 * the one a node's page came from.
 *
 * Staleness (qits-1270): nodes-control's live stream (`followNodes`), and `NODES_EVENTS` without it,
 * read the targets again.
 */
@Component({
  selector: 'app-node-add-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    CopyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsExit,
    QitsField,
    Spinner,
    TakeBackInvite,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[48rem] px-4 pt-6 pb-12 md:px-6 md:pt-8">
      <app-page-layout title="Add a node">
        @if (made(); as invite) {
          <div class="grid gap-5" data-made>
            <p class="m-0 text-sm text-fg-soft">
              <strong class="text-fg">{{ invite.node.target }}</strong> can join once, until
              {{ minute(invite.expiresAt) }}.
            </p>
            <section aria-labelledby="line-heading">
              <h2 id="line-heading" class="m-0 mb-1 text-base font-semibold">
                Run this on the machine
              </h2>
              <p class="mt-0 mb-2 text-sm text-fg-soft">
                It installs the agent on Linux and joins the network. It needs root.
              </p>
              <p
                class="mt-0 mb-2 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                role="note"
              >
                The line carries the token, so give it to nobody else. It is shown only now and
                stored nowhere. If it is lost, make another invite: that ends this one.
              </p>
              <app-copy-text [text]="invite.line" label="Copy" data-join-line />
            </section>
            <div class="flex flex-wrap items-start gap-2">
              <ui-action-button [action]="done" />
              <app-take-back-invite [node]="invite.node.target" (taken)="takenBack(invite)" />
            </div>
          </div>
        } @else if (forbidden()) {
          <p
            class="m-0 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="alert"
          >
            {{ readForbiddenText }}
          </p>
        } @else {
          @if (back(); as node) {
            <p class="mt-0 mb-4 text-sm text-fg-soft" role="status">
              The invite of {{ node }} is taken back.
            </p>
          }
          <ui-load-failure
            message="The targets could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="nodes.reload()"
          />
          <ui-spinner [state]="state()" class="min-h-16" [class.hidden]="state() === 'error'">
            <form class="grid gap-4" (submit)="$event.preventDefault(); invite()">
              <p class="m-0 text-sm text-fg-soft">
                A node is a target of the platform that joined the private network. The invite works
                once, for the chosen target. A new one ends an unused one before it.
              </p>
              <label class="grid gap-1 text-sm text-fg-soft">
                Target
                <select [class]="field" name="target" (change)="target.set(value($event))">
                  <option value="" [selected]="target() === ''">Choose a target</option>
                  @for (node of targets(); track node.target) {
                    <option
                      [value]="node.target"
                      [selected]="node.target === target()"
                      [qitsEntity]="node"
                      entityKey="target"
                      [entitySource]="nodes"
                      [fieldOf]="node"
                      [qitsField]="{ derived: ['target', 'joinedAt'] }"
                    >
                      {{ node.target }}{{ node.joinedAt ? ' (joined)' : '' }}
                    </option>
                  }
                </select>
              </label>
              @if (rejoining()) {
                <p class="m-0 text-sm text-warning-strong" data-rejoin>
                  This target is a node already. When a machine joins with the new invite, it takes
                  the place of the one there now, which loses its connection.
                </p>
              }
              <div class="grid gap-1">
                <label class="flex items-start gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    name="outside"
                    class="mt-0.5 size-4 shrink-0 accent-success"
                    [checked]="outside()"
                    [attr.aria-describedby]="outsideRefusal() ? 'outside-refusal' : null"
                    (change)="setOutside($event)"
                  />
                  This machine is outside: it has no way to the private network
                </label>
                @if (outsideRefusal(); as text) {
                  <p id="outside-refusal" class="m-0 pl-6 text-sm text-danger" role="alert">
                    {{ text }}
                  </p>
                }
              </div>
              <div class="grid gap-4 sm:grid-cols-2">
                <label class="grid gap-1 text-sm text-fg-soft">
                  The invite is valid for
                  <select [class]="field" name="lifetime" (change)="lifetime.set(+value($event))">
                    @for (choice of lifetimes; track choice.minutes) {
                      <option [value]="choice.minutes" [selected]="choice.minutes === lifetime()">
                        {{ choice.label }}
                      </option>
                    }
                  </select>
                </label>
                <label class="grid gap-1 text-sm text-fg-soft">
                  Memory limit of the agent, in MB
                  <input
                    [class]="field"
                    name="memory"
                    type="text"
                    inputmode="numeric"
                    autocomplete="off"
                    [value]="memory()"
                    (input)="memory.set(value($event))"
                  />
                </label>
              </div>
              <p class="m-0 text-xs text-fg-muted">
                {{ limits.min }} to {{ limits.max }} MB. It can be changed later on the node’s page.
              </p>
              @if (refusal(); as text) {
                <p class="m-0 text-sm text-danger" role="alert">{{ text }}</p>
              }
              <div class="flex flex-wrap items-center gap-3">
                <ui-action-button [action]="inviting()" />
                <a class="text-sm text-accent" [qitsExit]="leaving.overview"
                  >Back to the overview</a
                >
              </div>
            </form>
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class NodeAddPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly live = followNodes();

  protected readonly leaving = outcomes('leave-add-node', { overview: exit('nodes') });

  protected readonly field = FIELD;
  protected readonly lifetimes = LIFETIMES;
  protected readonly limits = MEMORY;
  protected readonly minute = utcMinute;
  protected readonly value = (event: Event) =>
    (event.target as HTMLInputElement | HTMLSelectElement).value;

  protected readonly nodes = qitsResource(
    readSettled(NODE_LIST, this.live),
    () => (this.browser ? {} : undefined),
    {
      refreshOn: nodesRefresh(this.live),
    },
  );
  protected readonly state = computed(() => loadState(this.nodes));
  protected readonly forbidden = computed(() => readForbidden(this.nodes));
  protected readonly readForbiddenText = READ_FORBIDDEN;

  /** Every target, those that have not joined first. */
  protected readonly targets = computed(() =>
    [...(this.nodes.hasValue() ? (this.nodes.value() ?? []) : [])].sort(
      (a, b) => Number(!!a.joinedAt) - Number(!!b.joinedAt),
    ),
  );

  private readonly asked = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.get('target') ?? '')),
    { initialValue: '' },
  );
  /** The chosen target: the one the address names, once it is listed. A read again keeps the choice. */
  protected readonly target = linkedSignal<{ asked: string; listed: readonly string[] }, string>({
    source: () => ({ asked: this.asked(), listed: this.targets().map(({ target }) => target) }),
    computation: ({ asked, listed }, previous) => {
      const chosen = previous?.source.asked === asked && previous.value ? previous.value : asked;
      return listed.includes(chosen) ? chosen : '';
    },
  });
  protected readonly rejoining = computed(
    () => !!this.targets().find(({ target }) => target === this.target())?.joinedAt,
  );
  protected readonly lifetime = signal<number>(LIFETIME);
  protected readonly memory = signal(String(MEMORY.standard));

  private readonly creating = qitsMutation(JOIN_TOKEN_CREATE);
  private readonly pending = signal(false);
  protected readonly refusal = signal<string | null>(null);
  /** Whether the machine has no way to the private network, so its line uses the public address. */
  protected readonly outside = signal(false);
  /** Why no machine outside can join now, in the service's words. */
  protected readonly outsideRefusal = signal<string | null>(null);
  /** The invite just made, whose line carries its token, until Done or leaving the page. */
  protected readonly made = signal<JoinTokenAnswer | null>(null);
  /** The node whose invite was just taken back. */
  protected readonly back = signal<string | null>(null);

  protected readonly inviting = computed((): Action => ({
    label: this.pending() ? 'Making the invite…' : 'Make the invite',
    variant: 'success',
    disabled: this.pending(),
    callback: () => void this.invite(),
  }));
  protected readonly done: Action = {
    label: 'Done',
    variant: 'success',
    callback: () => {
      this.made.set(null);
      void this.leaving.overview.go();
    },
    outcomes: [this.leaving.overview],
  };

  constructor() {
    followChanged(this.live, this.nodes);
    inject(DestroyRef).onDestroy(() => this.made.set(null));
  }

  protected setOutside(event: Event): void {
    this.outside.set((event.target as HTMLInputElement).checked);
    this.outsideRefusal.set(null);
  }

  protected takenBack(invite: JoinTokenAnswer): void {
    this.made.set(null);
    this.back.set(invite.node.target);
    this.nodes.reload();
  }

  protected async invite(): Promise<void> {
    if (this.pending()) return;
    if (!this.target()) {
      this.refusal.set('Choose a target first.');
      return;
    }
    const memoryLimitMb = memoryOf(this.memory());
    if (memoryLimitMb === null) {
      this.refusal.set(`The memory limit is a number of MB from ${MEMORY.min} to ${MEMORY.max}.`);
      return;
    }
    this.refusal.set(null);
    this.outsideRefusal.set(null);
    this.back.set(null);
    this.pending.set(true);
    try {
      const made = await this.creating.run({
        body: {
          target: this.target(),
          ttlMinutes: this.lifetime(),
          memoryLimitMb,
          ...(this.outside() ? { outside: true } : {}),
        },
      });
      if (made?.line) this.made.set(made);
      else this.refusal.set('The control service of the nodes answered no line to run.');
    } catch (error) {
      (outsideUnavailable(error) ? this.outsideRefusal : this.refusal).set(nodesRefusal(error));
    } finally {
      this.pending.set(false);
    }
  }
}
