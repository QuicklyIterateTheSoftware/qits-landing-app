import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import { EDIT_FORBIDDEN, TERMINAL_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeContainers } from './node-containers';

/**
 * nodes-control recorded the containers of a known node only as asked with `consumer` too
 * (`?consumer=qits-workspaces&node=laptop`); the list asks by `node` alone, which answers the same
 * rows. A stopped row is the recorded running one with the stopped container's state.
 */
const RUNNING = 'a running container, asked by an admin';
const STOPPED = 'a stopped container, asked by an admin';
const FULL = 'a stopped container on a node without free memory, asked by an admin';
const API = '/nodes/api';
const ID = '00000000-0000-4000-8000-000000000001';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('NodeContainers', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeContainers>;

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const text = (selector: string) =>
    element().querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const press = async (label: string) => {
    const found = [...element().querySelectorAll('button')].find(
      (each) => each.textContent?.trim() === label,
    );
    if (!found) throw new Error(`no button ${label}`);
    found.click();
    await redraw();
  };
  const running = () => nodesGoldenMaster<Record<string, unknown>[]>(RUNNING, 'listContainers');
  const stopped = () => {
    const [row] = running();
    const { state, wanted, exitCode } = nodesGoldenMaster<Record<string, unknown>>(
      STOPPED,
      'getContainer',
    );
    return [{ ...row, state, wanted, exitCode }];
  };

  /** Answers the open read of the list. */
  async function list(rows: object) {
    const read = http.expectOne((request) => request.url.includes(`${API}/containers`));
    expect(read.request.urlWithParams).toContain('node=laptop');
    expect(read.request.method).toBe('GET');
    read.flush(rows);
    await redraw();
  }

  async function open(rows: object = running()) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', children: [] }]),
        provideHeyApiClient(nodesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NodeContainers);
    fixture.componentRef.setInput('node', 'laptop');
    fixture.detectChanges();
    await redraw();
    await list(rows);
  }

  it('shows each container’s consumer, state, health and memory', async () => {
    await open();
    const row = text(`[data-container="${ID}"]`);
    expect(row).toContain('qits-workspacesworkspace 17registry.example.org/workspace:1');
    expect(text('[data-state]')).toBe('running');
    expect(text('[data-health]')).toBe('healthy');
    expect(text('[data-ended]')).toBe('–');
    expect(text('[data-memory]')).toBe('512 MiB of 2048 MiB');
    expect(row).toContain('2026-01-01 00:00 UTC');
  });

  it('says so when no consumer has a container there', async () => {
    await open([]);
    expect(element().textContent).toContain('No consumer has a container on this node.');
  });

  it('stops a running one, and reads the list again', async () => {
    await open();
    const verbs = [...element().querySelectorAll('[data-container] button')];
    expect(verbs.map((b) => b.textContent?.trim())).toEqual([
      'bash',
      'sh',
      'Stop',
      'Give up…',
      'Inspect',
    ]);
    await press('Stop');
    const stop = http.expectOne(`${API}/containers/${ID}/stop`);
    expect(stop.request.method).toBe('POST');
    stop.flush(nodesGoldenMaster(RUNNING, 'stopContainer'));
    await redraw();
    await list(stopped());
    expect(text('[data-state]')).toBe('stopped');
  });

  it('says that no node has the memory when a start is refused', async () => {
    await open(stopped());
    await press('Start');
    const refused = nodesGoldenMaster<{ message: string }>(FULL, 'startContainer');
    http
      .expectOne(`${API}/containers/${ID}/start`)
      .flush(refused, { status: 409, statusText: 'Conflict' });
    await redraw();
    await list(stopped());
    expect(text('[data-container-refusal]')).toBe(
      'No space available: 2048 MiB were asked for, and the most that a fitting node has free is 1024 MiB',
    );
  });

  it('gives one up only once asked, and names the roles when refused', async () => {
    await open();
    await press('Give up…');
    expect(text(`[data-container="${ID}"] + [data-confirm] [role="status"]`)).toBe(
      'Ends it for good; its volumes stay a week as orphans.',
    );
    await press('Keep it');
    expect(element().textContent).not.toContain('Ends it for good');
    await press('Give up…');
    await press('Give it up');
    const giving = http.expectOne(`${API}/containers/${ID}`);
    expect(giving.request.method).toBe('DELETE');
    giving.flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    await list(running());
    expect(text('[data-container-refusal]')).toBe(EDIT_FORBIDDEN);
  });

  it('opens the inspect document on demand, and closes it again', async () => {
    await open();
    await press('Inspect');
    http.expectOne(`${API}/containers/${ID}`).flush(nodesGoldenMaster(RUNNING, 'getContainer'));
    await redraw();
    const shown = text('[data-inspect] pre');
    expect(shown).toContain('"Status": "running"');
    expect(shown).toContain('"TOKEN=***"');
    expect(element().querySelector('[data-inspect] details')?.hasAttribute('open')).toBe(true);
    await press('Close');
    expect(element().querySelector('[data-inspect]')).toBeNull();
  });

  it('renders <app-workspace-ref> for qits-workspaces containers whose reference is ws-<digits> (qits-6106)', async () => {
    const [base] = running();
    await open([
      { ...base, id: 'c-ws', consumer: 'qits-workspaces', reference: 'ws-1000178' },
      { ...base, id: 'c-other', consumer: 'qits-deployments', reference: 'ws-1000178' },
      { ...base, id: 'c-node', consumer: 'qits-workspaces', reference: 'ws-proof' },
    ]);
    const wsButton = element().querySelector<HTMLButtonElement>(
      '[data-container="c-ws"] app-workspace-ref button',
    );
    expect(wsButton?.textContent?.trim()).toBe('ws-1000178');
    expect(
      element()
        .querySelector('[data-container="c-ws"] app-workspace-ref')
        ?.getAttribute('data-qits-field'),
    ).toBe('reference');
    expect(element().querySelector('[data-container="c-other"] app-workspace-ref')).toBeNull();
    expect(element().querySelector('[data-container="c-node"] app-workspace-ref')).toBeNull();
  });

  it('opens a bash/sh terminal in a running container and shows refusals inline', async () => {
    await open();
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await press('bash');
    const post = http.expectOne(`${API}/nodes/laptop/terminals`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ kind: 'EXEC', container: ID, shell: 'bash' });
    post.flush(nodesGoldenMaster('a node ready for a terminal, asked by an admin', 'openTerminal'));
    await redraw();
    expect(go).toHaveBeenCalledOnce();

    await press('sh');
    http
      .expectOne(`${API}/nodes/laptop/terminals`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(text('[data-container-refusal]')).toBe(TERMINAL_FORBIDDEN);
  });
});
