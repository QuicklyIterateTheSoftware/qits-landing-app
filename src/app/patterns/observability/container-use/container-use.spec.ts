import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../../api/observability/client.gen';
import { provideHeyApiClient } from '../../../api/observability/client/client.gen';
import { FakeUseStreams } from '../../../../testing/use-stream';
import { ContainerUse } from './container-use';

const GIB = 1024 ** 3;
const settle = () => new Promise((resolve) => setTimeout(resolve));

const figures = (more: object = {}) => ({
  running: 1,
  usageBytes: 3 * GIB,
  workingSetBytes: GIB,
  limitBytes: 4 * GIB,
  workingSetPeakBytes: 2 * GIB,
  oomKills: 0,
  limitHits: 3,
  cpuCores: 0.5,
  diskReadBytes: null,
  diskWriteBytes: null,
  ...more,
});
const container = (id: string, more: object = {}, use: object = {}) => ({
  id,
  name: `box-${id}`,
  node: 'alpha',
  version: '1',
  state: 'running',
  seenAt: '2026-12-30T11:00:05Z',
  use: figures(use),
  ...more,
});

/** What it says of the figures of one owner, on answers written out here (nodes-146). */
describe('ContainerUse', () => {
  let http: HttpTestingController;
  let streams: FakeUseStreams;

  async function show(inputs: object, answer?: object, failure?: { status: number }) {
    streams = new FakeUseStreams();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(client),
        streams.provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ContainerUse);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await settle();
    if (answer || failure) {
      http
        .expectOne((request) => request.url.includes('/observability/api/memory/containers'))
        .flush(answer ?? {}, failure ? { ...failure, statusText: 'No' } : undefined);
      await settle();
      fixture.detectChanges();
    }
    return {
      fixture,
      element: fixture.nativeElement as HTMLElement,
      text: () => (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ').trim(),
    };
  }
  const owner = (use: object, containers: object[]) => ({
    measuredAt: '2026-12-30T11:00:05Z',
    deploymentsOnly: false,
    owners: [{ kind: 'workspace', id: 'ws-7', use: figures(use), versions: [], containers }],
  });
  /** Version 2 with what is given, and what is left of version 1, which was killed twice. */
  const twoVersions = (now: object[], sum?: object) => ({
    measuredAt: '2026-12-30T11:00:05Z',
    owners: [
      {
        kind: 'deployment',
        id: 'shop',
        use: figures({ oomKills: 2 }),
        versions: [
          ...(sum ? [{ version: '2', use: figures(sum) }] : []),
          { version: '1', use: figures({ running: 0, oomKills: 2 }) },
        ],
        containers: [...now, container('old', { state: 'ended' }, { oomKills: 2 })],
      },
    ],
  });
  const rowsOf = (list: Element | null) =>
    [...(list?.querySelectorAll('li') ?? [])].map((row) =>
      [...row.querySelectorAll('span:not(:has(span))')]
        .map((span) => span.textContent?.trim())
        .join(' '),
    );

  it('asks for one owner by kind and id, once', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(client)],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ContainerUse);
    fixture.componentRef.setInput('kind', 'workspace');
    fixture.componentRef.setInput('owned', undefined);
    fixture.detectChanges();
    await settle();
    http.expectNone(() => true);
    fixture.componentRef.setInput('owned', 'ws-7');
    fixture.detectChanges();
    await settle();
    expect(http.expectOne(() => true).request.urlWithParams).toContain(
      '/observability/api/memory/containers?kind=workspace&id=ws-7',
    );
  });

  it('shows use, limit, highest and kills, and says what is not known', async () => {
    const { text, element } = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({ oomKills: 1 }, [container('a')]),
    );
    expect(text()).toContain('Memory 1.00 GiB of 4.00 GiB (25%)');
    expect(text()).toContain('Highest memory 2.00 GiB');
    expect(text()).toContain('Killed for memory once');
    expect(element.classList).toContain('block');
    expect(text()).toContain('Reached its limit 3 times, cached files count too');
    expect(text()).toContain('Processors 0.50');
    expect(text()).toContain('Disk since the start not known');
    expect(element.querySelector('[data-shared]')).toBeNull();
    expect(element.querySelector('ul')).toBeNull();
  });

  it('says that several agents share it, and does not split the figures', async () => {
    const { element } = await show(
      { kind: 'workspace', owned: 'ws-7', agents: 3 },
      owner({}, [container('a')]),
    );
    expect(element.querySelector('[data-shared]')?.textContent).toContain(
      '3 agents share this container. The figures are of all of them together.',
    );
  });

  it('says when and where it was read', async () => {
    const { element } = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({}, [container('a')]),
    );
    expect(element.querySelector('[data-read-at]')?.textContent?.trim()).toBe(
      'Read 30 Dec 2026 11:00:05Z on alpha',
    );
  });

  it('takes the oldest reading of a sum as its time', async () => {
    const { element } = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({ running: 2 }, [
        container('a'),
        container('b', { seenAt: '2026-12-30T10:59:00Z' }),
        container('c', { state: 'ended', seenAt: '2026-12-29T10:59:00Z' }),
      ]),
    );
    expect(element.querySelector('[data-read-at]')?.textContent?.trim()).toBe(
      'Read 30 Dec 2026 10:59:00Z',
    );
  });

  it('shows what each container uses, and folds those that ended', async () => {
    const { element } = await show(
      { kind: 'deployment', owned: 'shop' },
      owner({ running: 2 }, [
        container('a', {}, { diskReadBytes: 0, diskWriteBytes: 2048 }),
        container('b', { node: 'beta' }, { cpuCores: 1, workingSetPeakBytes: 3 * GIB }),
        container('c', { state: 'ended' }, { oomKills: 1 }),
      ]),
    );
    expect(rowsOf(element.querySelector('ul[aria-label="Its containers"]'))).toEqual([
      'box-a alpha · 1 1.00 GiB of 4.00 GiB (25%) highest 2.00 GiB 0.50 processors disk 0 B read, 2.00 KiB written',
      'box-b beta · 1 1.00 GiB of 4.00 GiB (25%) highest 3.00 GiB 1.00 processor disk not known',
    ]);
    const ended = element.querySelector<HTMLDetailsElement>('details[data-ended]')!;
    expect(ended.open).toBe(false);
    expect(ended.querySelector('summary')?.textContent?.trim()).toBe('1 that ended');
    expect(rowsOf(ended)).toEqual(['box-c alpha · 1 ended highest 2.00 GiB killed for memory']);
  });

  it('shows the containers of one version, and the sum of all beside them without red', async () => {
    const { element } = await show(
      { kind: 'deployment', owned: 'shop', version: '2' },
      twoVersions([container('new', { version: '2' })], { workingSetBytes: 0, cpuCores: 0.004 }),
    );
    const whole = element.querySelector('[data-whole]')!;
    const text = (of: Element) => of.textContent?.replace(/\s+/g, ' ').trim();
    expect(text(whole)).toContain('All versions of shop');
    expect(text(whole)).toContain('Killed for memory 2 times');
    expect(whole.querySelector('.text-danger-strong')).toBeNull();
    whole.remove();
    expect(text(element)).toContain('Memory 0 B of 4.00 GiB (0%)');
    expect(text(element)).toContain('Processors less than 0.01');
    expect(text(element)).toContain('Killed for memory never');
    expect(text(element)).not.toContain('box-old');
  });

  it('has no sum beside the only version', async () => {
    const answer = twoVersions([container('new', { version: '2' })], {});
    answer.owners[0].containers.pop();
    const { element } = await show({ kind: 'deployment', owned: 'shop', version: '2' }, answer);
    expect(element.querySelector('[data-whole]')).toBeNull();
  });

  it('says that a version no longer runs, or is not measured yet', async () => {
    const inputs = { kind: 'deployment', owned: 'shop', version: '0' };
    const gone = await show(inputs, twoVersions([]));
    expect(gone.element.querySelector('[data-gone]')?.textContent?.trim()).toBe(
      'This version no longer runs.',
    );
    expect(gone.element.querySelector('[data-whole]')).not.toBeNull();
    TestBed.resetTestingModule();
    const ended = await show({ ...inputs, version: '1' }, twoVersions([]));
    expect(ended.element.querySelector('[data-idle]')?.textContent).toContain(
      'This version no longer runs. These are its last figures.',
    );
    TestBed.resetTestingModule();
    const fresh = await show({ ...inputs, expected: true }, twoVersions([]));
    expect(fresh.element.querySelector('[data-gone]')?.textContent).toContain('Not known yet');
  });

  // As it was live on 2026-12-30: release 2026.1230.122914 of qits-gateway changed nothing that its
  // container runs, so the one of the commit before went on.
  it('says that a release runs on the containers of an earlier version, and shows those', async () => {
    const before = 'a6e830f25fbb0c5d1f0f4c1f5f0f8b7d2c3e4a51';
    const answer = twoVersions([container('kept', { version: before })]);
    answer.owners[0].containers.pop();
    const { element } = await show(
      { kind: 'deployment', owned: 'qits-gateway', version: 'b'.repeat(40), expected: true },
      answer,
    );
    expect(element.querySelector('[data-gone]')?.textContent).toContain(
      'It runs on the containers of an earlier version.',
    );
    const whole = element.querySelector('[data-whole]')!;
    expect(rowsOf(whole.querySelector('ul'))[0]).toContain('box-kept alpha · a6e830f25f');
    expect(whole.textContent).not.toContain(before);
  });

  it('does not take all containers for those of a version whose commit is not known', async () => {
    const { element } = await show(
      { kind: 'deployment', owned: 'shop', version: null, expected: true },
      twoVersions([container('new', { version: '2' })], {}),
    );
    expect(element.querySelector('[data-gone]')?.textContent).toContain('is not known');
    expect(element.querySelectorAll('app-use-figures')).toHaveLength(1);
    expect(element.querySelector('[data-whole] app-use-figures')).not.toBeNull();
  });

  it('does not say that the version of now no longer runs while it starts again', async () => {
    const { element } = await show(
      { kind: 'deployment', owned: 'shop', version: '1', expected: true },
      twoVersions([]),
    );
    const idle = element.querySelector('[data-idle]')?.textContent;
    expect(idle).toContain('None of its containers runs at the moment.');
  });

  it('tells a container that is not heard of from one that ended', async () => {
    const silent = container('b', {
      node: 'beta',
      state: 'silent',
      seenAt: '2026-12-30T10:31:00Z',
    });
    const some = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({ silent: 1 }, [container('a'), silent]),
    );
    expect(some.element.querySelector('[data-silent]')?.textContent?.trim()).toBe(
      '1 container was not heard of since 30 Dec 2026 10:31:00Z, and neither was beta. The sums are without it.',
    );
    expect(rowsOf(some.element)[1]).toContain(
      'not heard of since 30 Dec 2026 10:31:00Z, then 1.00 GiB of',
    );
    TestBed.resetTestingModule();
    const all = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({ running: 0, silent: 1 }, [silent]),
    );
    expect(all.element.querySelector('[data-silent]')?.textContent).toContain('It may still run.');
    expect(all.element.querySelector('[data-idle]')).toBeNull();
    expect(all.text()).toContain('box-b');
  });

  it('says how many containers of a sum have no limit, and which has no processors yet', async () => {
    const { text } = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({ running: 2, limitBytes: null }, [
        container('a'),
        container('b', {}, { limitBytes: null, cpuCores: null }),
      ]),
    );
    expect(text()).toContain('Memory 1.00 GiB, 1 of 2 without a limit');
    expect(text()).toContain('Processors 0.50, and not known yet of box-b');
    TestBed.resetTestingModule();
    const none = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({ limitBytes: null, cpuCores: null }, [
        container('a', {}, { limitBytes: null, cpuCores: null }),
      ]),
    );
    expect(none.text()).toContain('Memory 1.00 GiB, no limit');
    expect(none.text()).toContain('Processors not known yet');
  });

  it('has no use of now when none runs', async () => {
    const { element, text } = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({ running: 0, workingSetBytes: null }, [container('a', { state: 'ended' })]),
    );
    expect(element.querySelector('[data-idle]')?.textContent).toContain(
      'None of its containers runs.',
    );
    expect(element.querySelector('[data-read-at]')).toBeNull();
    expect(text()).not.toContain('Processors');
    expect(text()).toContain('Highest memory 2.00 GiB');
  });

  it('says when nothing of it was measured, and when it could not be read', async () => {
    const inputs = { kind: 'workspace', owned: 'ws-7' };
    const measuredAt = '2026-12-30T11:00:05Z';
    const none = await show(inputs, { measuredAt, owners: [] });
    expect(none.element.querySelector('[data-none]')?.textContent).toContain('Not known');
    TestBed.resetTestingModule();
    const failed = await show(inputs, undefined, { status: 500 });
    expect(failed.element.querySelector('[data-failed]')).not.toBeNull();
  });

  it('is not there while no node measures anything', async () => {
    const { text, element } = await show(
      { kind: 'workspace', owned: 'ws-7' },
      { measuredAt: null, deploymentsOnly: false, owners: [] },
    );
    expect(text()).toBe('');
    expect(element.classList).toContain('hidden');
  });

  it('says that somebody may not see it, and not that nothing was measured', async () => {
    const inputs = { kind: 'workspace', owned: 'ws-7' };
    const forbidden = await show(inputs, undefined, { status: 403 });
    expect(forbidden.text()).toBe('You may not see what it uses.');
    TestBed.resetTestingModule();
    const bound = await show(inputs, {
      measuredAt: '2026-12-30T11:00:05Z',
      deploymentsOnly: true,
      owners: [],
    });
    expect(bound.text()).toBe('You may not see what it uses.');
    TestBed.resetTestingModule();
    const nothing = await show(inputs, { measuredAt: null, deploymentsOnly: true, owners: [] });
    expect(nothing.text()).toBe('');
    TestBed.resetTestingModule();
    const deployment = await show(
      { kind: 'deployment', owned: 'shop' },
      { measuredAt: '2026-12-30T11:00:05Z', deploymentsOnly: true, owners: [] },
    );
    expect(deployment.element.querySelector('[data-none]')).not.toBeNull();
  });

  it('is not there with a qits-observability that does not know the read', async () => {
    const { text, element } = await show({ kind: 'workspace', owned: 'ws-7' }, undefined, {
      status: 404,
    });
    expect(text()).toBe('');
    expect(element.classList).toContain('hidden');
  });

  describe('with the stream of nodes-control (nodes-153)', () => {
    const inputs = { kind: 'workspace', owned: 'ws-7' };
    const row = (containers: object[], use: object = {}) => ({
      ...{ kind: 'workspace', id: 'ws-7', versions: [] },
      use: figures({ workingSetBytes: 2 * GIB, workingSetPeakBytes: 1, ...use }),
      containers,
    });
    const reads = () => http.match((request) => request.url.includes('/memory/containers'));
    const later = '2026-12-30T11:20:00Z';

    it('shows each new figure as it comes, without a new read', async () => {
      const { element, text } = await show(inputs, owner({}, [container('a')]));
      expect(streams.opened[0].asked).toEqual([['workspace/ws-7']]);
      expect(text()).toContain('Read again');
      streams.opened[0].answer(row([container('a', { seenAt: later })]));
      await settle();
      expect(text()).toContain('Memory 2.00 GiB of 4.00 GiB (50%)');
      expect(text()).toContain('Read 30 Dec 2026 11:20:00Z');
      expect(text()).toContain('Highest memory 2.00 GiB');
      expect(element.querySelector('[data-live]')).not.toBeNull();
      expect(text()).not.toContain('Read again');
      streams.opened[0].tell({
        ...{ kind: 'workspace', id: 'ws-7' },
        row: row([container('a')], { workingSetBytes: 3 * GIB, workingSetPeakBytes: 3 * GIB }),
      });
      await settle();
      expect(text()).toContain('Memory 3.00 GiB of 4.00 GiB (75%)');
      expect(text()).toContain('Highest memory 3.00 GiB');
      // nodes-control starts the highest over each minute; the page does not.
      streams.opened[0].answer(row([container('a')]));
      await settle();
      expect(text()).toContain('Memory 2.00 GiB of 4.00 GiB (50%)');
      expect(text()).toContain('Highest memory 3.00 GiB');
      expect(reads()).toHaveLength(0);
    });

    it('is not live with a reading from before the read', async () => {
      const { element, text } = await show(inputs, owner({}, [container('a', { seenAt: later })]));
      streams.opened[0].answer(row([container('a', { seenAt: '2026-12-30T11:19:00Z' })]));
      await settle();
      expect(text()).toContain('Memory 1.00 GiB of 4.00 GiB (25%)');
      expect(element.querySelector('[data-live]')).toBeNull();
      expect(text()).toContain('Read again');
    });

    it('names its section by the heading alone, which takes the focus of the button that goes', async () => {
      const { element } = await show(inputs, owner({}, [container('a')]));
      document.body.append(element);
      const heading = element.querySelector<HTMLElement>('#container-use')!;
      expect(heading.textContent.trim()).toBe('What it uses now');
      [...element.querySelectorAll('button')].at(-1)!.focus();
      streams.opened[0].answer(row([container('a')]));
      await settle();
      expect(element.querySelector('[data-live]')).not.toBeNull();
      expect(heading.textContent.trim()).toBe('What it uses now');
      expect(document.activeElement).toBe(heading);
      element.remove();
    });

    it('leaves the focus where it is when it is not on that button', async () => {
      const { element } = await show(inputs, owner({}, [container('a')]));
      document.body.append(element);
      streams.opened[0].answer(row([container('a')]));
      await settle();
      expect(element.querySelector('[data-live]')).not.toBeNull();
      expect(document.activeElement).toBe(document.body);
      element.remove();
    });

    it('reads again for a container that ended, and shows the read until then', async () => {
      const { text } = await show(inputs, owner({}, [container('a')]));
      vi.useFakeTimers();
      try {
        const pass = async (ms: number) => {
          TestBed.tick();
          await vi.advanceTimersByTimeAsync(ms);
          TestBed.tick();
        };
        streams.opened[0].answer(row([container('b')]));
        await pass(0);
        expect(text()).toContain('Memory 1.00 GiB of 4.00 GiB (25%)');
        expect(reads()).toHaveLength(0);
        await pass(2_000);
        await pass(0);
        const [again] = reads();
        again.flush(owner({}, [container('b'), container('a', { state: 'ended' })]));
        await pass(0);
        expect(text()).toContain('Memory 2.00 GiB of 4.00 GiB (50%)');
        expect(text()).toContain('1 that ended');
        await pass(30_000);
        expect(reads()).toHaveLength(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('reads again when the stream is lost', async () => {
      const { text } = await show(inputs, owner({}, [container('a')]));
      streams.opened[0].answer(row([container('a')]));
      await settle();
      streams.opened[0].fail(400);
      await settle();
      expect(reads()).toHaveLength(1);
      expect(text()).toContain('Read again');
    });

    it('asks the stream for nothing that the caller may not see', async () => {
      await show(inputs, { measuredAt: later, deploymentsOnly: true, owners: [] });
      await new Promise((resolve) => setTimeout(resolve, 2_100));
      expect(streams.opened.every(({ closed }) => closed)).toBe(true);
    });
  });
});
