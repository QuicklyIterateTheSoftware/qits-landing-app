import type { Provider } from '@angular/core';
import { USE_SOURCE, type UseSource, type UseSubject } from '$core/nodes/use-source';
import { FakeLiveSource } from './live-release';

/** A stand-in for one connection to nodes-control's stream of use (nodes-153). */
export class FakeUseSource extends FakeLiveSource implements UseSource {
  /** Each list it was asked for, as `kind/id`. */
  readonly asked: (readonly string[])[] = [];
  private list = 0;

  ask(subjects: readonly UseSubject[], list: number): void {
    this.asked.push(subjects.map(({ kind, id }) => `${kind}/${id}`));
    this.list = list;
  }

  /** Tells the rows, then that the newest list is complete. */
  answer(...rows: readonly { kind: string; id: string }[]): void {
    this.tell(...rows.map((row) => ({ kind: row.kind, id: row.id, row })), {
      kind: 'ready',
      list: this.list,
    });
  }
}

/** Every connection a spec's app opened to it, in order. */
export class FakeUseStreams {
  readonly opened: FakeUseSource[] = [];
  readonly provider: Provider = {
    provide: USE_SOURCE,
    useValue: (url: string) => {
      const source = new FakeUseSource(url);
      this.opened.push(source);
      return source;
    },
  };
}
