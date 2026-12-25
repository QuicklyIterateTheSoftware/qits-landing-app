import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { QitsEntity, QitsField, qitsMutation } from '@qits/angular';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import {
  canSetDeployHold,
  describeRefusal,
  formatInstant,
  formatRelativeTime,
} from '$core/release-requests/release-request-model';
import { SET_DEPLOY_HOLD } from '$core/release-requests/release-request.operations';
import {
  addressOf,
  changeOutcome,
  deployHoldParams,
} from '$core/release-requests/release-request-writes';
import { AgentName } from '$patterns/agents/agent-name/agent-name';

/**
 * Whether a release is deployed by hand rather than by itself (qits-2268), and the switch for it
 * (ported from qits-projects-frontend's `release-deploy-hold.ts`, qits-3087). The switch is taken
 * only before the request releases (every open state, `canSetDeployHold`); in
 * any other state it shows what was asked, disabled. An optional reason (qits-2806) is typed beside
 * the switch while it can be taken, sent with it, and read back after the byline ("switched on by
 * dana.weber 2 hours ago — <reason>"). Nothing shows for an answer without `deployHold` (an older
 * qits-projects, which has no door for it).
 *
 * It is sent through `qitsMutation(SET_DEPLOY_HOLD)` (`deployHoldParams`): the answered request
 * takes the shown one's place (`OPEN_RELEASE_REQUEST`). A refusal is said below, the box goes back
 * to what the service holds, and the reason is kept.
 */
@Component({
  selector: 'app-release-deploy-hold',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AgentName, QitsEntity, QitsField],
  host: { class: 'block', '[class.hidden]': '!offered()' },
  template: `
    <section
      class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line bg-surface px-3 py-2 text-sm"
      aria-label="Deploy hold"
      [qitsEntity]="request()"
      entityKey="qualifiedId"
    >
      <label class="flex items-center gap-2 text-fg" [title]="title()">
        <input
          type="checkbox"
          [checked]="!!request().deployHold"
          [disabled]="!settable() || busy()"
          [fieldOf]="request()"
          [qitsField]="{ derived: ['deployHold', 'state'] }"
          (change)="toggle($event)"
        />
        Manual deployment
      </label>
      @if (settable()) {
        <input
          class="h-8 min-w-48 flex-1 rounded-md border border-line-strong px-2 text-sm"
          type="text"
          placeholder="Reason (optional)"
          aria-label="Reason for switching the deploy hold"
          [value]="reason()"
          [disabled]="busy()"
          (input)="typed($event)"
        />
      }
      @if (request().deployHoldBy; as by) {
        <span
          class="text-xs break-words text-fg-muted"
          data-deploy-hold-byline
          [attr.title]="instant(request().deployHoldAt)"
          [fieldOf]="request()"
          [qitsField]="{
            derived: [
              'deployHold',
              'deployHoldBy',
              'deployHoldByAgentId',
              'deployHoldAt',
              'deployHoldReason',
            ],
          }"
          >switched {{ request().deployHold ? 'on' : 'off' }} by
          <app-agent-name
            [name]="by"
            [agentId]="request().deployHoldByAgentId"
            [project]="request().projectSlug"
          />{{ since() }}</span
        >
      }
      @if (failure(); as failure) {
        <p class="m-0 w-full text-sm text-danger" role="alert">
          Could not switch the deploy hold — {{ failure }}.
        </p>
      }
    </section>
  `,
})
export class ReleaseDeployHold {
  private readonly open = inject(OPEN_RELEASE_REQUEST, { optional: true });
  private readonly setting = qitsMutation(SET_DEPLOY_HOLD);

  readonly request = input.required<ReleaseRequest>();

  /** Whether the answer says anything about the hold: an older qits-projects has no door for it. */
  protected readonly offered = computed(() => typeof this.request().deployHold === 'boolean');

  protected readonly settable = computed(() => canSetDeployHold(this.request()));

  protected readonly title = computed(() =>
    this.settable()
      ? 'The release is published, but deploys only when an agent, the desk or a person starts it, to coordinate it with other work. It is not a review.'
      : 'The hold is read when the request releases, so it can only be switched before then',
  );

  /** When the hold was last switched, and why. */
  protected readonly since = computed(() => holdSince(this.request()));

  protected readonly busy = signal(false);
  protected readonly failure = signal<string | null>(null);
  /** The reason to send with the next switch; cleared once a switch is taken. */
  protected readonly reason = signal('');

  protected typed(event: Event): void {
    this.reason.set((event.target as HTMLInputElement).value);
  }

  protected instant(iso: string | null | undefined): string {
    return formatInstant(iso);
  }

  /** Sends the switch with the reason; on a refusal the box shows what the service still holds. */
  protected async toggle(event: Event): Promise<void> {
    const box = event.target as HTMLInputElement;
    const request = this.request();
    this.busy.set(true);
    this.failure.set(null);
    const outcome = await changeOutcome(
      this.setting,
      deployHoldParams(addressOf(request), box.checked, this.reason()),
    );
    this.busy.set(false);
    if (!outcome.request) {
      box.checked = !!request.deployHold;
      this.failure.set(describeRefusal(outcome.status, outcome.message));
      return;
    }
    this.reason.set('');
    this.open?.put(outcome.request);
  }
}

/** ` 2 hours ago — <reason>`: what follows the name of who switched the hold. */
export function holdSince(
  request: Pick<ReleaseRequest, 'deployHoldAt' | 'deployHoldReason'>,
): string {
  const when = request.deployHoldAt ? ` ${formatRelativeTime(request.deployHoldAt)}` : '';
  const why = request.deployHoldReason?.trim() ? ` — ${request.deployHoldReason.trim()}` : '';
  return `${when}${why}`;
}
