import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { QitsEntity, QitsField, type QitsResourceRef } from '@qits/angular';
import type { PublicPath } from '$core/deployments/deployments.consumes';
import {
  countOf,
  PATH_TONES,
  pathBox,
  pathSentence,
  pathState,
  rateOf,
} from '$core/deployments/public-edge';
import { formatInstant, formatRelativeTime } from '$core/release-requests/release-request-model';
import { Chip } from '$ui/components/chip/chip';

/**
 * One public path on the Public page (qits-5261): its URL, whether the edge serves it and since
 * when, whose it is and what it was asked. `known` is false while the edge's state is not known:
 * then the row says so and never that the path is down.
 */
@Component({
  selector: 'li[app-public-path]',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, QitsEntity, QitsField],
  host: {
    class: 'block min-w-0 rounded-md border bg-surface px-3 py-3 text-sm',
    '[class]': 'box()',
    '[attr.data-public-path]': 'path().url',
    '[attr.data-state]': 'state()',
  },
  template: `
    @let shown = path();
    <div class="contents" [qitsEntity]="shown" entityKey="url" [entitySource]="source()">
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
          [qitsField]="{ derived: ['live', 'difference', 'refused', 'expected', 'onDemand'] }"
        />
      </p>
      <p
        class="mt-1 mb-0 max-w-[60rem] break-words text-fg-soft"
        data-sentence
        [fieldOf]="shown"
        [qitsField]="{
          derived: [
            'live',
            'liveSince',
            'difference',
            'differenceSince',
            'refused',
            'expected',
            'onDemand',
          ],
        }"
      >
        {{ sentence() }}
      </p>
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
    </div>
  `,
})
export class PublicPathRow {
  readonly path = input.required<PublicPath>();
  /** Whether the edge's own state is known now. */
  readonly known = input.required<boolean>();
  /** The read the path is from, for its data marks. */
  readonly source = input.required<Pick<QitsResourceRef<unknown>, 'operation'>>();

  protected readonly tones = PATH_TONES;
  protected readonly count = countOf;
  protected readonly rate = rateOf;
  protected readonly instant = formatInstant;

  protected readonly state = computed(() => pathState(this.path(), this.known()));
  protected readonly sentence = computed(() => pathSentence(this.path(), this.known()));
  protected readonly box = computed(() => pathBox(this.state()));
  protected readonly lastRequest = computed(() => {
    const { lastRequestAt, requests } = this.path();
    if (lastRequestAt) return formatRelativeTime(lastRequestAt);
    return requests === 0 ? 'none' : '–';
  });
}
