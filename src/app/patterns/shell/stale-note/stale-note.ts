import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { QitsStaleReads, type QitsStaleRead } from '@qits/angular';
import { describeRefusal } from '$core/release-requests/release-request-model';
import { refusedBy } from '$core/release-requests/release-request-writes';
import { clockSeconds } from '$core/release-requests/stale-read';
import { Toast } from '$ui/components/toast/toast';

/**
 * Says that something on show is out of date (qits-5567): a read made again, after an event or
 * Refresh, failed, and its older answer stays. One toast for all such reads (`QitsStaleReads`, which
 * every `qitsResource` reports to), with the time of the oldest answer, why the first one failed,
 * and Retry, which makes them all again. It goes once they are good. Closing it hides it until
 * another read fails. In the shell, so every page has it and none needs its own; a read whose page
 * says it itself is made with `showsReloadError: true`.
 */
@Component({
  selector: 'app-stale-note',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Toast],
  host: { class: 'contents' },
  template: `
    @if (note(); as message) {
      <ui-toast
        [message]="message"
        [action]="retrying() ? 'Retrying…' : 'Retry'"
        [closable]="true"
        (act)="stale.reload()"
        (closed)="closed.set(reads().length)"
        data-stale-note
      />
    }
  `,
})
export class StaleNote {
  protected readonly stale = inject(QitsStaleReads);
  protected readonly reads = this.stale.all;

  /** How many failed reads the closed toast told of; one more shows it again. */
  protected readonly closed = linkedSignal<number, number>({
    source: () => this.reads().length,
    computation: (now, previous) => Math.min(now, previous?.value ?? 0),
  });

  protected readonly retrying = computed(() => this.reads().some((read) => read.reloading));

  protected readonly note = computed((): string => {
    const closed = this.closed(); // Read first, so that it falls back to 0 once no read is failed.
    const [first] = this.reads();
    if (!first || this.reads().length <= closed) return '';
    const { status, message } = refusedBy(first.error);
    const at = clockSeconds(oldest(this.reads()));
    return (
      `Could not refresh. Some of what you see is ${at ? `as of ${at}` : 'out of date'} ` +
      `(${describeRefusal(status, message)}).`
    );
  });
}

/** When the oldest answer on show was read, in ms. */
function oldest(reads: readonly QitsStaleRead[]): number | undefined {
  const times = reads.flatMap(({ readAt }) => readAt?.getTime() ?? []);
  return times.length ? Math.min(...times) : undefined;
}
