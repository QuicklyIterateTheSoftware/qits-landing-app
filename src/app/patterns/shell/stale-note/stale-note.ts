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
        (closed)="close()"
        data-stale-note
      />
    }
  `,
})
export class StaleNote {
  protected readonly stale = inject(QitsStaleReads);
  protected readonly reads = this.stale.all;

  /** The failed reads the closed toast told of, while they are failed; any other shows it again. */
  private readonly closed = linkedSignal<readonly string[], readonly string[]>({
    source: () => this.reads().map(keyOf),
    computation: (failed, previous) => previous?.value.filter((key) => failed.includes(key)) ?? [],
  });

  protected readonly retrying = computed(() => this.reads().some((read) => read.reloading));

  protected readonly note = computed((): string => {
    const closed = this.closed(); // Always read, so that it forgets a read once that is good.
    const [first] = this.reads();
    if (!first || this.reads().every((read) => closed.includes(keyOf(read)))) return '';
    const { status, message } = refusedBy(first.error);
    const at = moment(oldest(this.reads()));
    return (
      `Could not refresh. Some of what you see is ${at ? `as of ${at}` : 'out of date'} ` +
      `(${describeRefusal(status, message)}).`
    );
  });

  protected close(): void {
    this.closed.set(this.reads().map(keyOf));
  }
}

/** One failed read, however often it fails: what it reads and when it last could. */
function keyOf({ operation, readAt }: QitsStaleRead): string {
  return `${operation.provider}#${operation.operationId}@${readAt?.getTime() ?? ''}`;
}

/** `10:00:09 UTC`, with the day before it when that is not today. */
function moment(ms: number | undefined): string {
  const time = clockSeconds(ms);
  if (ms === undefined || !time) return '';
  const day = new Date(ms).toISOString().slice(0, 10);
  return day === new Date().toISOString().slice(0, 10) ? time : `${day} ${time}`;
}

/** When the oldest answer on show was read, in ms. */
function oldest(reads: readonly QitsStaleRead[]): number | undefined {
  const times = reads.flatMap(({ readAt }) => readAt?.getTime() ?? []);
  return times.length ? Math.min(...times) : undefined;
}
