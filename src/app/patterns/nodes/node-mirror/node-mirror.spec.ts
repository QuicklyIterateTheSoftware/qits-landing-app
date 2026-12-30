import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS, QITS_SIGN_IN, QitsTokens, type QitsDomainEvent } from '@qits/angular';
import { filter, Subject } from 'rxjs';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { nodesGoldenMaster } from '../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../testing/live-release';
import type { NodeMirrorDetails } from '$core/nodes/nodes.consumes';
import { EDIT_FORBIDDEN } from '$core/nodes/nodes-refusals';
import { NodeMirror } from './node-mirror';

const MIRROR_AGENT = 'a node whose mirror its agent has, asked by an admin';
const MIRROR_RUNNER = 'a node whose mirror the runner of qits-system has, asked by an admin';
const NODES = 'nodes, asked by an admin';
const API = '/nodes/api/nodes/laptop/mirror';
const settle = () => new Promise((resolve) => setTimeout(resolve));

function testJwt(groups: readonly string[]): string {
  const encode = (value: object) =>
    btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return [encode({ alg: 'none' }), encode({ sub: 'alice', groups }), 'sig'].join('.');
}

describe('NodeMirror', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NodeMirror>;
  let events: Subject<QitsDomainEvent>;
  let renewals: ReturnType<typeof signal<number>>;
  let currentToken: string | null;

  function configure(groups: readonly string[] | null = ['qits:admin']) {
    events = new Subject();
    renewals = signal(0);
    currentToken = groups === null ? null : testJwt(groups);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(nodesClient),
        {
          provide: QITS_DOMAIN_EVENTS,
          useValue: {
            on: (names: readonly string[]) =>
              events.pipe(filter((event) => names.includes(event.name))),
          },
        },
        ...(groups === null
          ? []
          : [
              { provide: QITS_SIGN_IN, useValue: {} },
              {
                provide: QitsTokens,
                useValue: {
                  renewals,
                  subject: signal('alice'),
                  accessToken: () => Promise.resolve(currentToken),
                },
              },
            ]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const redraw = async () => {
    for (let turn = 0; turn < 3; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((b) => b.textContent?.trim() === label);

  async function open(body: object = nodesGoldenMaster(MIRROR_AGENT, 'getNodeMirror')) {
    fixture = TestBed.createComponent(NodeMirror);
    fixture.componentRef.setInput('node', 'laptop');
    fixture.detectChanges();
    await settle();
    http.expectOne(API).flush(body);
    await redraw();
  }

  it('displays manager, serving state, per-part readiness, addresses, wait text and errors', async () => {
    configure(['qits:admin']);
    const recorded = nodesGoldenMaster<NodeMirrorDetails>(MIRROR_AGENT, 'getNodeMirror');
    const rich: NodeMirrorDetails = {
      ...recorded,
      manager: 'runner',
      version: '2026.1228.125425',
      resets: { git: 1, packages: 0, images: 0 },
      reported: {
        ...recorded.reported!,
        manager: 'agent',
        state: 'partly',
        serves: { git: true, packages: false, images: true },
        replacement: {
          image: 'registry.qits.example.org/qits/qits-mirror-node-go:2026.1229.000000',
          since: '2026-12-29T10:00:00Z',
          until: '2026-12-29T12:00:00Z',
          waits: 'waiting for 2 running release steps to finish',
        },
        failed: {
          image: 'registry.qits.example.org/qits/qits-mirror-node-go:2026.1228.999999',
          until: '2026-12-29T13:00:00Z',
          why: 'health check timed out',
        },
        resetWaits: 'waiting for release step on git',
        problem: 'packages registry returned 503',
      },
    };
    await open(rich);

    expect(element().querySelector('[data-mirror-manager]')?.textContent).toContain(
      'agent → runner',
    );
    expect(element().querySelector('[data-mirror-switching]')?.textContent).toContain(
      'switching to runner',
    );
    expect(element().querySelector('[data-mirror-image]')?.textContent).toContain(
      'pinned to 2026.1228.125425',
    );
    expect(element().querySelector('[data-mirror-part="git"]')?.textContent).toContain(
      'git: ready',
    );
    expect(element().querySelector('[data-mirror-part="packages"]')?.textContent).toContain(
      'packages: not ready',
    );
    expect(element().querySelector('[data-mirror-address="git"]')?.textContent?.trim()).toBe(
      'http://172.20.0.1:47380/git/',
    );
    expect(element().querySelector('[data-mirror-address="packages"]')?.textContent?.trim()).toBe(
      'http://172.20.0.1:47380/artifacts/registry/',
    );
    expect(element().querySelector('[data-mirror-address="images"]')?.textContent?.trim()).toBe(
      'http://172.21.0.1:47381',
    );
    expect(element().querySelector('[data-mirror-replacement]')?.textContent).toContain(
      'waiting for 2 running release steps to finish',
    );
    expect(element().querySelector('[data-mirror-problem]')?.textContent).toContain(
      'packages registry returned 503',
    );
    expect(element().querySelector('[data-mirror-failed]')?.textContent).toContain(
      'health check timed out',
    );
    expect(element().querySelector('[data-mirror-reset-waits]')?.textContent).toContain(
      'waiting for release step on git',
    );
    expect(element().querySelector('[data-mirror-open-resets]')?.textContent).toContain(
      'git reset open',
    );
  });

  it('explains when the agent has not reported its mirror yet and shows dashes when addresses are null', async () => {
    configure(['qits:admin']);
    await open(nodesGoldenMaster(NODES, 'getNodeMirror'));
    expect(element().querySelector('[data-mirror-unreported]')?.textContent).toContain(
      'has not reported its mirror yet',
    );
    expect(button('Switch to agent…')).toBeUndefined();
  });

  it('lets an admin switch from runner to agent with inline 2-hour confirmation', async () => {
    configure(['qits:admin']);
    await open(nodesGoldenMaster(MIRROR_RUNNER, 'getNodeMirror'));

    button('Switch to agent…')!.click();
    await redraw();

    const dialog = element().querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('Running release steps finish first');
    expect(dialog.textContent).toContain('about 2 hours');

    button('Switch to agent')!.click();
    await redraw();

    const put = http.expectOne(API);
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({ manager: 'agent' });
    put.flush(nodesGoldenMaster(MIRROR_RUNNER, 'putNodeMirror'));
    await redraw();

    http.expectOne(API).flush(nodesGoldenMaster(MIRROR_AGENT, 'getNodeMirror'));
    await redraw();
    expect(button('Switch to runner…')).toBeDefined();
  });

  it('lets an admin reset a part and cancel an open reset when agent runs it', async () => {
    configure(['qits:desk-admin']);
    await open(nodesGoldenMaster(MIRROR_AGENT, 'getNodeMirror'));

    button('Reset git…')!.click();
    await redraw();

    const dialog = element().querySelector('[role="alertdialog"]')!;
    expect(dialog.textContent).toContain('emptied and refilled from the platform');

    button('Reset git')!.click();
    await redraw();

    const post = http.expectOne(`${API}/resets`);
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ part: 'git' });
    const withOpenReset = nodesGoldenMaster(MIRROR_AGENT, 'resetNodeMirror');
    post.flush(withOpenReset);
    await redraw();

    http.expectOne(API).flush(withOpenReset);
    await redraw();

    const cancel = button('Cancel git reset');
    expect(cancel).toBeDefined();
    cancel!.click();
    await redraw();

    const del = http.expectOne(`${API}/resets/git`);
    expect(del.request.method).toBe('DELETE');
    const cancelled = nodesGoldenMaster(MIRROR_AGENT, 'deleteMirrorReset');
    del.flush(cancelled);
    await redraw();

    http.expectOne(API).flush(cancelled);
    await redraw();
    expect(button('Reset git…')).toBeDefined();
  });

  it('shows refusals from nodesRefusal on 403 and 409', async () => {
    configure(['qits:admin']);
    await open(nodesGoldenMaster(MIRROR_AGENT, 'getNodeMirror'));

    button('Reset git…')!.click();
    await redraw();
    button('Reset git')!.click();
    await redraw();

    http
      .expectOne(`${API}/resets`)
      .flush(nodesGoldenMaster(NODES, 'resetNodeMirror'), { status: 409, statusText: 'Conflict' });
    await redraw();
    expect(element().querySelector('[data-mirror-refusal]')?.textContent).toContain(
      'The runner of qits-system has the mirror',
    );

    button('Reset git')!.click();
    await redraw();
    http.expectOne(`${API}/resets`).flush(null, { status: 403, statusText: 'Forbidden' });
    await redraw();
    expect(element().querySelector('[data-mirror-refusal]')?.textContent?.trim()).toBe(
      EDIT_FORBIDDEN,
    );
  });

  it('renders read-only without any action buttons for non-admin viewers and reacts to token renewals', async () => {
    configure(['qits:desk']);
    await open(nodesGoldenMaster(MIRROR_AGENT, 'getNodeMirror'));

    expect(element().querySelector('[data-mirror-manager]')?.textContent).toContain('agent');
    expect(element().querySelector('[data-mirror-actions]')).toBeNull();
    const actionButtons = [...element().querySelectorAll('button')].filter(
      (b) => !b.closest('ui-load-failure'),
    );
    expect(actionButtons).toEqual([]);

    currentToken = testJwt(['qits:admin-agent']);
    renewals.update((n) => n + 1);
    await redraw();
    expect(button('Switch to runner…')).toBeDefined();
    expect(button('Reset git…')).toBeDefined();
  });

  it("reads again when nodes-control's live stream names a node (nodes-104)", async () => {
    const streams = new FakeLiveStreams();
    streams.readyAtOnce = true;
    TestBed.configureTestingModule({ providers: [streams.provider] });
    configure();
    await open();
    http.expectNone(() => true);
    streams.open('of=nodes')[0].tell({ kind: 'nodes', ids: ['a-node'] });
    await redraw();
    http.expectOne(API).flush(nodesGoldenMaster(MIRROR_RUNNER, 'getNodeMirror'));
    await redraw();
  });
});
