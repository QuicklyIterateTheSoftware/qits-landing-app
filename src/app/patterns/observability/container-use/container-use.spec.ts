import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { client } from '../../../api/observability/client.gen';
import { provideHeyApiClient } from '../../../api/observability/client/client.gen';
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
  running: true,
  use: figures(use),
  ...more,
});

/** What it says of the figures of one owner, on answers written out here (nodes-146). */
describe('ContainerUse', () => {
  let http: HttpTestingController;

  async function show(inputs: object, answer?: object, failure?: { status: number }) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideHeyApiClient(client)],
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
    owners: [{ kind: 'workspace', id: 'ws-7', use: figures(use), containers }],
  });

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

  it('lists several containers, each with its node and version', async () => {
    const { element } = await show(
      { kind: 'deployment', owned: 'shop' },
      owner({ running: 1, limitBytes: null }, [
        container('a'),
        container('b', { running: false, node: 'beta' }, { oomKills: 1 }),
      ]),
    );
    const rows = [...element.querySelectorAll('li')].map((row) =>
      [...row.querySelectorAll('span')].map((span) => span.textContent?.trim()),
    );
    expect(rows).toEqual([
      ['box-a', 'alpha · 1', '1.00 GiB of 4.00 GiB (25%)'],
      ['box-b', 'beta · 1', 'ended, highest 2.00 GiB', 'killed for memory'],
    ]);
    expect(element.textContent).toContain('1.00 GiB, no limit');
  });

  it('has no use of now when none runs', async () => {
    const { element, text } = await show(
      { kind: 'workspace', owned: 'ws-7' },
      owner({ running: 0, workingSetBytes: null }, [container('a', { running: false })]),
    );
    expect(element.querySelector('[data-idle]')).not.toBeNull();
    expect(text()).not.toContain('Processors');
    expect(text()).toContain('Highest memory 2.00 GiB');
  });

  it('says when nothing was measured, and when it could not be read', async () => {
    const none = await show({ kind: 'workspace', owned: 'ws-7' }, { owners: [] });
    // As with a node whose agent does not measure yet.
    expect(none.element.querySelector('[data-none]')?.textContent).toContain('Not known');
    TestBed.resetTestingModule();
    const failed = await show({ kind: 'workspace', owned: 'ws-7' }, undefined, { status: 500 });
    expect(failed.element.querySelector('[data-failed]')).not.toBeNull();
  });

  it('is not there with a qits-observability that does not know the read', async () => {
    const { text, element } = await show({ kind: 'workspace', owned: 'ws-7' }, undefined, {
      status: 404,
    });
    expect(text()).toBe('');
    expect(element.classList).toContain('hidden');
  });
});
