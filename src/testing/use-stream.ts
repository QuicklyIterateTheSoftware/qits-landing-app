import type { Provider } from '@angular/core';
import type { LiveFrame } from '$core/events/live-stream';
import { USE_SOURCE, type UseSource, type UseSubject } from '$core/nodes/use-source';
import { FakeLiveSource } from './live-release';

/** A stand-in for one connection to nodes-control's stream of use (nodes-153). */
export class FakeUseSource extends FakeLiveSource implements UseSource {
  /** Each list it was asked for, as `kind/id`. */
  readonly asked: (readonly string[])[] = [];
  private list = 0;
  private wanted: ReadonlySet<string> = new Set();
  /** What the client has, as nodes-control keeps it for each connection. */
  private readonly has = new Map<string, string>();

  ask(subjects: readonly UseSubject[], list: number): void {
    const keys = subjects.map(({ kind, id }) => `${kind}/${id}`);
    this.asked.push(keys);
    this.wanted = new Set(keys);
    this.list = list;
  }

  /**
   * Answers the newest list as nodes-control does, whose present state is `rows`: those that the client
   * does not have as they are, the end of what it had and does not get any more, then `ready`.
   */
  answer(...rows: readonly { kind: string; id: string }[]): void {
    const present = new Map(rows.map((row) => [`${row.kind}/${row.id}`, row]));
    const news = rows.filter(
      (row) =>
        this.wants(`${row.kind}/${row.id}`) &&
        this.has.get(`${row.kind}/${row.id}`) !== JSON.stringify(row),
    );
    const over = [...this.has.keys()].filter((key) => !this.wants(key) || !present.has(key));
    this.tell(
      ...news.map((row) => ({ kind: row.kind, id: row.id, row })),
      ...over.map((key) => {
        const at = key.indexOf('/');
        return { kind: key.slice(0, at), id: key.slice(at + 1), gone: true };
      }),
      { kind: 'ready', list: this.list },
    );
  }

  /** A refusal is of kind `refused`, and its id is the subject's `kind/id`. */
  private wants(key: string): boolean {
    return this.wanted.has(key.replace(/^refused\//, ''));
  }

  override tell(...frames: readonly LiveFrame[]): void {
    for (const { kind, id, row, gone } of frames) {
      if (gone) this.has.delete(`${kind}/${id}`);
      else if (row) this.has.set(`${kind}/${id}`, JSON.stringify(row));
    }
    super.tell(...frames);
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
