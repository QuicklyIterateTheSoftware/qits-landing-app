import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { NEVER } from 'rxjs';
import { client as deploymentsClient } from '../../../api/deployments/client.gen';
import { provideHeyApiClient as provideDeploymentsClient } from '../../../api/deployments/client/client.gen';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { provideHeyApiClient } from '../../../api/nodes/client/client.gen';
import { deploymentsGoldenMaster, nodesGoldenMaster } from '../../../../testing/golden-masters';
import { FakeLiveStreams } from '../../../../testing/live-release';
import type { ServiceMove as Move } from '$core/deployments/deployments.consumes';
import { ServiceMove } from './service-move';

const MOVED = 'services that were moved';
const CAN_MOVE = 'a service that can move to another node asked for by its name';
const CAN_MOVE_ASKED = 'a service that can move to another node, only asked, asked for by its name';
const KEEPS_DATA = 'a service that keeps data on its node asked for by its name';
const NODES = 'nodes, asked by an admin';
const HEALTHY = 'a healthy service, asked by an admin';
const MOVES = '/deployments/api/moves';
const MOVE = '/deployments/api/applications/contract-app/move?environment=dev';
const OLD = 'old-copy';
const NEW = 'new-copy';
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('ServiceMove', () => {
  let http: HttpTestingController;
  let streams: FakeLiveStreams;
  let fixture: ComponentFixture<ServiceMove>;
  let stepped: number;

  afterEach(() => http.verify());

  const element = () => fixture.nativeElement as HTMLElement;
  const clean = (node: Element | null | undefined) =>
    node?.textContent?.replace(/\s+/g, ' ').trim();
  const text = (selector: string) => clean(element().querySelector(selector));
  const button = (label: string) =>
    [...element().querySelectorAll('button')].find((each) => clean(each) === label);
  const redraw = async () => {
    for (let turn = 0; turn < 4; turn++) {
      await settle();
      fixture.detectChanges();
    }
  };
  const press = async (label: string) => {
    button(label)!.click();
    await redraw();
  };

  async function start(service = OLD) {
    streams = new FakeLiveStreams();
    stepped = 0;
    TestBed.configureTestingModule({
      providers: [
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => NEVER } },
        streams.provider,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideHeyApiClient(nodesClient),
        provideDeploymentsClient(deploymentsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ServiceMove);
    fixture.componentRef.setInput('service', service);
    fixture.componentRef.setInput('name', 'dev-contract-app');
    fixture.componentRef.setInput('application', {
      name: 'contract-app',
      environmentName: 'dev',
      projectSlug: 'qits',
    });
    fixture.componentInstance.stepped.subscribe(() => stepped++);
    await redraw();
    streams.open('project=qits')[0].tell({ kind: 'ready' });
    await redraw();
  }

  /** The recorded move of the service, at another step. */
  const at = (over: Partial<Move>): Move => ({
    ...deploymentsGoldenMaster(MOVED, 'listMoves').moves[0],
    waiting: null,
    ...over,
  });

  async function answerMoves(...moves: Move[]) {
    http.expectOne(MOVES).flush({ moves });
    await redraw();
  }

  /** The services, derived from the recorded one: a copy for each id, all with the service's name. */
  async function answerCopies(copies: Record<string, string>) {
    const [service] = nodesGoldenMaster(HEALTHY, 'listServices');
    // A step that follows at once cancels the read before it.
    const [read] = http.match('/nodes/api/services').filter(({ cancelled }) => !cancelled);
    read.flush(
      Object.entries(copies).map(([id, wanted]) => ({
        ...service,
        id,
        wanted,
        name: 'dev-contract-app',
      })),
    );
    await redraw();
  }

  /** The stream names the application, and the moves are read again. */
  async function tell(...moves: Move[]) {
    streams.open('project=qits')[0].tell({ kind: 'deployments', ids: ['contract-app'] });
    await redraw();
    await answerMoves(...moves);
  }

  /** Opens the choice; the recorded nodes are laptop, platform and spare. */
  async function choose() {
    fixture.componentRef.setInput('choosing', true);
    await redraw();
    http.expectOne('/nodes/api/nodes').flush(nodesGoldenMaster(NODES, 'listNodes'));
    await redraw();
  }

  /** Answers what was asked for `node`. */
  async function answerCheck(node: string, body: object, status = 200) {
    const [asked] = http.match(
      ({ urlWithParams, body: sent }) =>
        urlWithParams === MOVE && (sent as { node: string }).node === node,
    );
    expect(asked.request.body).toEqual({ node, check: true });
    asked.flush(body, { status, statusText: 'x' });
    await redraw();
  }

  const fits = () => deploymentsGoldenMaster(CAN_MOVE_ASKED, 'moveApplication');
  const here = () => ({ ...fits(), step: 'done', reason: 'contract-app is on laptop already.' });
  const keepsData = () => deploymentsGoldenMaster(KEEPS_DATA, 'moveApplication');
  const answerOf = (node: string) => text(`[data-node="${node}"] [data-answer]`);

  it('shows nothing for a service that never moved', async () => {
    await start();
    await answerMoves();
    expect(element().querySelector('section')).toBeNull();
  });

  it('asks for each node, says why one does not fit, and moves after a confirmation', async () => {
    await start();
    await answerMoves();
    await choose();
    expect(answerOf('spare')).toBe('Asking whether it fits…');
    await answerCheck('laptop', here());
    await answerCheck('platform', { message: 'platform has no swarm.' }, 409);
    await answerCheck('spare', fits());
    expect(answerOf('laptop')).toBe('The service runs here now.');
    expect(answerOf('platform')).toBe('platform has no swarm.');
    expect(answerOf('spare')).toBe('The service can move there.');
    expect(element().querySelectorAll('[data-node] button')).toHaveLength(1);

    await press('Move here…');
    http.expectNone(MOVE);
    expect(text('#choose-heading')).toBe('Move dev-contract-app to spare?');
    expect(text('[data-confirm]')).toContain('Both copies run for some minutes');

    await press('Move it');
    const sent = http.expectOne(MOVE);
    expect(sent.request.body).toEqual({ node: 'spare' });
    sent.flush(deploymentsGoldenMaster(CAN_MOVE, 'moveApplication'), {
      status: 202,
      statusText: 'Accepted',
    });
    await redraw();
    expect(text('[data-step="now"]')).toContain('Check that it can run on');
    expect(element().querySelector('[data-choice]')).toBeNull();
    await answerMoves(at({ step: 'starting' }));
    await answerCopies({ [OLD]: 'running' });
    expect(text('[data-step="now"]')).toContain('Start a second copy on workstation');
  });

  it('says once why no node can have the service', async () => {
    await start();
    await answerMoves();
    await choose();
    for (const node of ['laptop', 'platform', 'spare']) await answerCheck(node, keepsData(), 409);
    expect(text('[data-no-node] p:last-child')).toBe(keepsData().message);
    expect(element().querySelector('[data-node]')).toBeNull();
  });

  it('shows why the move itself was refused, and keeps the question', async () => {
    await start();
    await answerMoves();
    await choose();
    await answerCheck('laptop', here());
    await answerCheck('platform', fits());
    await answerCheck('spare', { message: 'x' }, 409);
    await press('Move here…');
    await press('Move it');
    http
      .expectOne(MOVE)
      .flush(
        { message: 'other is being moved; one move at a time.' },
        { status: 409, statusText: 'x' },
      );
    await redraw();
    expect(text('[data-move-refusal]')).toBe('other is being moved; one move at a time.');
    expect(button('Move it')?.disabled).toBe(false);
    await press('Cancel');
    expect(element().querySelector('[data-move-refusal]')).toBeNull();
  });

  it('shows a move somebody else began, follows its steps and leads to the new copy', async () => {
    await start();
    await answerMoves(at({ step: 'testing' }));
    await answerCopies({ [OLD]: 'running', [NEW]: 'running' });
    expect(text('#move-heading')).toBe('Moving from n1 to workstation');
    expect(text('[data-step="now"]')).toContain('Test the new copy');
    expect(text('[data-other-copy]')).toBe('Open the other copy');
    expect(stepped).toBe(0);

    await tell(at({ step: 'done', result: 'moved' }));
    await answerCopies({ [OLD]: 'ended', [NEW]: 'running' });
    expect(stepped).toBe(1);
    expect(text('#move-heading')).toBe('The service moved to workstation');
    expect(text('[data-other-copy]')).toBe('Open the new copy');
    expect(element().querySelector('[data-other-copy]')?.getAttribute('href')).toBe(
      `/nodes/-/services/${NEW}`,
    );
    expect(fixture.componentInstance.movedAway()).toBe(true);
  });

  it('says nothing of the move on the page of the new copy once it is over', async () => {
    await start(NEW);
    await answerMoves(at({ step: 'done', result: 'moved' }));
    await answerCopies({ [OLD]: 'ended', [NEW]: 'running' });
    expect(element().querySelector('section')).toBeNull();
    expect(fixture.componentInstance.movedAway()).toBe(false);
  });

  it('shows the way back, also when it jumps to its last step', async () => {
    await start();
    await answerMoves(at({ step: 'draining', waiting: '2026-01-01T10:02:00Z' }));
    await answerCopies({ [OLD]: 'running', [NEW]: 'running' });
    expect(text('[data-waiting]')).toContain('since 2026-01-01 10:02 UTC');

    await tell(at({ step: 'removing' }));
    await answerCopies({ [OLD]: 'running' });
    expect(text('[data-way-back]')).toContain('The new copy on workstation is being removed.');
    expect(element().querySelector('[data-step]')).toBeNull();
  });

  it('says why a move failed, until the service is changed again', async () => {
    await start();
    const reason =
      'workstation has not answered; nodes-control removes the new copy as soon as workstation answers';
    await answerMoves(at({ step: 'done', result: 'failed', reason }));
    await answerCopies({ [OLD]: 'running' });
    expect(text('#move-heading')).toBe('The move to workstation failed');
    expect(text('[data-move]')).toContain('The service runs on n1 as before.');
    expect(text('[data-reason]')).toBe(reason);

    fixture.componentRef.setInput('requestedAt', '2026-02-01T00:00:00Z');
    await redraw();
    expect(element().querySelector('section')).toBeNull();
  });

  it('reads nothing again for another application', async () => {
    await start();
    await answerMoves();
    streams.open('project=qits')[0].tell({ kind: 'deployments', ids: ['somebody-else'] });
    await redraw();
    http.expectNone(MOVES);
  });
});
