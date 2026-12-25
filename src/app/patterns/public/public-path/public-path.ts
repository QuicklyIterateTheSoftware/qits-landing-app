import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { QitsEntity, QitsField, qitsMutation, type QitsResourceRef } from '@qits/angular';
import type { AnsweredEndpoint, PublicPath } from '$core/deployments/deployments.consumes';
import { APPROVE_ENDPOINT, REFUSE_ENDPOINT } from '$core/deployments/deployments.operations';
import {
  countOf,
  endpointRefusal,
  PATH_TONES,
  pathBox,
  pathSentence,
  pathState,
  refusedByPerson,
  rateOf,
} from '$core/deployments/public-edge';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';

/**
 * One public path on the Public page (qits-5261): its URL, whether the edge serves it and since
 * when, whose it is and what it was asked. `known` is false while the edge's state is not known:
 * then the row says so and never that the path is down.
 *
 * A path its application does not have for another reason than a person's refusal has neither button.
 *
 * Refuse closes the path to everyone outside, so it asks in words first; Open again takes that back.
 * The app does not know the viewer's roles: both are offered, and a 403 says who may. `changed` is
 * emitted after each write, for the page to read again. What the answer adds (another path serves
 * this one all the same, or why it is not public yet) stays on the row.
 */
@Component({
  selector: 'li[app-public-path]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, Chip, QitsEntity, QitsField],
  host: {
    class: 'block min-w-0 rounded-md border bg-surface px-3 py-3 text-sm',
    '[class]': 'box()',
    '[attr.data-public-path]': 'path().url',
    '[attr.data-state]': 'state()',
  },
  template: `
    @let shown = path();
    <div class="contents" [qitsEntity]="shown" entityKey="url" [entitySource]="source()">
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div class="min-w-0 flex-1 basis-64">
          <p class="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <a
              class="min-w-0 font-semibold break-all text-accent no-underline hover:underline"
              [href]="shown.url"
              target="_blank"
              rel="noopener noreferrer"
              [fieldOf]="shown"
              qitsField="url"
              >{{ shown.url }}</a
            >
            <ui-chip
              [label]="state()"
              [tone]="tones[state()]"
              [fieldOf]="shown"
              [qitsField]="{ derived: ['live', 'difference', 'refused'] }"
            />
          </p>
          <p
            class="mt-1 mb-0 max-w-[60rem] break-words text-fg-soft"
            data-sentence
            [fieldOf]="shown"
            [qitsField]="{
              derived: ['live', 'liveSince', 'difference', 'differenceSince', 'refusedBy'],
            }"
          >
            {{ sentence() }}
          </p>
        </div>
        @if (shown.endpointId && (!shown.refused || byPerson()) && !asking()) {
          <ui-action-button
            [action]="shown.refused ? reopen() : ask()"
            [fieldOf]="shown"
            [qitsField]="{ derived: ['refused', 'refusedBy', 'endpointId'] }"
          />
        }
      </div>
      <dl class="mt-2 mb-0 grid grid-cols-2 gap-x-4 gap-y-2 lg:grid-cols-5">
        <div class="min-w-0">
          <dt class="text-xs text-fg-muted">Project</dt>
          <dd class="m-0 break-words" [fieldOf]="shown" qitsField="project">
            {{ shown.project || '–' }}
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-fg-muted">Service</dt>
          <dd class="m-0 break-words" [fieldOf]="shown" qitsField="application">
            {{ shown.application || '–' }}
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-fg-muted">Last request</dt>
          <dd
            class="m-0 break-words"
            [title]="instant(shown.lastRequestAt)"
            [fieldOf]="shown"
            [qitsField]="{ derived: ['lastRequestAt', 'requests'] }"
          >
            {{ lastRequest() }}
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-xs text-fg-muted">Requests per second</dt>
          <dd
            class="m-0 tabular-nums"
            title="Over the last 5 minutes"
            [fieldOf]="shown"
            [qitsField]="{ derived: ['requestsPerSecond'] }"
          >
            {{ rate(shown.requestsPerSecond) }}
          </dd>
        </div>
        <div class="col-span-2 min-w-0 lg:col-span-1">
          <dt class="text-xs text-fg-muted">Requests since the edge started</dt>
          <dd class="m-0 tabular-nums" [fieldOf]="shown" [qitsField]="{ derived: ['requests'] }">
            {{ count(shown.requests) }}
          </dd>
        </div>
      </dl>

      @if (asking()) {
        <div
          class="mt-3 max-w-[45rem] rounded-md border border-danger-line bg-danger-soft px-4 py-3 text-fg"
          role="alertdialog"
          [attr.aria-label]="'Refuse ' + shown.url"
          aria-describedby="refuse-text"
        >
          <p id="refuse-text" class="mt-0 mb-3 break-words">
            Nobody outside the platform reaches
            <span class="break-all" [fieldOf]="shown" qitsField="url">{{ shown.url }}</span> any
            more, within seconds and after every later release, until a person opens it again. The
            service itself keeps running, and another one may take the path.
          </p>
          <div class="flex flex-wrap gap-2">
            <ui-action-button
              [action]="refuse()"
              [fieldOf]="shown"
              [qitsField]="{ derived: ['path'] }"
            />
            <ui-action-button [action]="keep()" />
          </div>
        </div>
      }
    </div>
    @if (answer(); as text) {
      <p class="mt-2 mb-0 break-words text-fg-soft" role="status">{{ text }}</p>
    }
    @if (refusal(); as text) {
      <p class="mt-2 mb-0 break-words text-danger-strong" role="alert">{{ text }}</p>
    }
  `,
})
export class PublicPathRow {
  readonly path = input.required<PublicPath>();
  /** Whether the edge's own state is known now. */
  readonly known = input.required<boolean>();
  /** The read the path is from, for its data marks. */
  readonly source = input.required<Pick<QitsResourceRef<unknown>, 'operation'>>();
  /** The path was refused or opened again, or that failed: the page's data may be another now. */
  readonly changed = output<void>();

  protected readonly tones = PATH_TONES;
  protected readonly count = countOf;
  protected readonly rate = rateOf;
  protected readonly instant = formatInstant;

  protected readonly state = computed(() => pathState(this.path(), this.known()));
  protected readonly byPerson = computed(() => refusedByPerson(this.path()));
  protected readonly sentence = computed(() => pathSentence(this.path(), this.known()));
  protected readonly box = computed(() => pathBox(this.state()));
  protected readonly lastRequest = computed(() => {
    const { lastRequestAt, requests } = this.path();
    if (lastRequestAt) return formatRelativeTime(lastRequestAt);
    return requests === 0 ? 'none' : '–';
  });

  private readonly refusing = qitsMutation(REFUSE_ENDPOINT);
  private readonly approving = qitsMutation(APPROVE_ENDPOINT);

  /** Whether Refuse waits for its confirmation, and whether a write is under way. */
  protected readonly asking = signal(false);
  private readonly pending = signal(false);
  protected readonly answer = signal<string | null>(null);
  protected readonly refusal = signal<string | null>(null);

  protected readonly ask = computed((): Action => ({
    label: 'Refuse…',
    variant: 'muted',
    callback: () => {
      this.answer.set(null);
      this.refusal.set(null);
      this.asking.set(true);
    },
  }));
  protected readonly keep = computed((): Action => ({
    label: 'Keep it open',
    variant: 'muted',
    disabled: this.pending(),
    callback: () => this.asking.set(false),
  }));
  protected readonly refuse = computed((): Action => ({
    label: this.pending() ? 'Refusing…' : `Refuse ${this.path().path}`,
    variant: 'danger',
    disabled: this.pending(),
    callback: () =>
      void this.write(
        (id) => this.refusing.run({ path: { id } }),
        () => 'Refused. The edge drops the path within seconds.',
      ),
  }));
  protected readonly reopen = computed((): Action => ({
    label: this.pending() ? 'Opening…' : 'Open again',
    variant: 'muted',
    disabled: this.pending(),
    callback: () =>
      void this.write(
        (id) => this.approving.run({ path: { id } }),
        ({ refused }) =>
          refused
            ? `No longer refused, but not public yet: ${refused}`
            : 'Opened again. The edge serves the path within seconds, once its service is connected.',
      ),
  }));

  private async write(
    run: (id: string) => Promise<AnsweredEndpoint | undefined>,
    say: (endpoint: AnsweredEndpoint) => string,
  ): Promise<void> {
    const id = this.path().endpointId;
    if (!id || this.pending()) return;
    this.answer.set(null);
    this.refusal.set(null);
    this.pending.set(true);
    try {
      const endpoint = await run(id);
      const note = endpoint?.note ? ` ${endpoint.note}` : '';
      this.answer.set(say(endpoint ?? { refused: null, note: null }) + note);
    } catch (error) {
      this.refusal.set(endpointRefusal(error));
    } finally {
      this.asking.set(false);
      this.pending.set(false);
      this.changed.emit();
    }
  }
}
