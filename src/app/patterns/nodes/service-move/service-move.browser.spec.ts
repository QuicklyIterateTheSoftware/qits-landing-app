import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { page, userEvent } from 'vitest/browser';
import { provideAppRoute } from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { FakeLiveStreams } from '../../../../testing/live-release';
import { ServiceMove } from './service-move';

const DEPLOYMENTS = 'qits-deployments';
const NODES = 'nodes-control';
const MOVED = 'services that were moved';
const CAN_MOVE = 'a service that can move to another node asked for by its name';
const CAN_MOVE_ASKED = 'a service that can move to another node, only asked, asked for by its name';
const KEEPS_DATA = 'a service that keeps data on its node asked for by its name';
const THREE_NODES = 'nodes, asked by an admin';
const NO_SERVICES = 'a swarm without services, asked by an admin';
const MOVES = '/deployments/api/moves';
const WIDTHS = [
  ['wide', 800],
  ['phone', 390],
] as const;

/**
 * Moving a service to another node (qits-5941), wide and on a phone. The recorded moves are those of
 * services that nodes-control's recordings do not name, so the service is an input here, as it is for
 * `app-service-links`. The page's own spec has it on the page, and the way to the new copy.
 */
describe('ServiceMove (screenshots)', () => {
  let http: HttpTestingController;
  let element: HTMLElement;
  let redraw: () => void;

  beforeEach(() => {
    const streams = new FakeLiveStreams();
    streams.exist = false;
    TestBed.configureTestingModule({ providers: [provideAppRoute(), streams.provider] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** Answers the next request to `path`, or the one `when` picks. */
  async function answer(
    path: string,
    body: object,
    status = 200,
    when: (sent: { node?: string }) => boolean = () => true,
  ) {
    await vi.waitFor(() => {
      const [asked] = http
        .match(({ url, body: sent }) => url.split('?')[0] === path && when(sent ?? {}))
        .filter(({ cancelled }) => !cancelled);
      expect(asked).toBeDefined();
      asked.flush(body, { status, statusText: 'x' });
    });
    redraw();
  }

  async function open(name: string, choosing: boolean, width: number) {
    await page.viewport(width, 844);
    const fixture = TestBed.createComponent(ServiceMove);
    fixture.componentRef.setInput('service', 'the-old-copy');
    fixture.componentRef.setInput('name', name);
    fixture.componentRef.setInput('application', {
      name: 'contract-app',
      environmentName: 'dev',
      projectSlug: 'qits',
    });
    fixture.componentRef.setInput('choosing', choosing);
    element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'display: block; width: min(48rem, 100vw); padding: 1rem';
    redraw = () => fixture.detectChanges();
    redraw();
    await answer(MOVES, await goldenMaster(MOVED, 'listMoves', DEPLOYMENTS));
    return page.elementLocator(element);
  }

  const MOVE = '/deployments/api/applications/contract-app/move';
  const NODE_NAMES = ['laptop', 'platform', 'spare'];

  /** The nodes, and the deployer's recorded answer for each. */
  async function answerNodes(refused: readonly string[]) {
    await answer('/nodes/api/nodes', await goldenMaster(THREE_NODES, 'listNodes', NODES));
    for (const node of NODE_NAMES) {
      const no = refused.includes(node);
      await answer(
        MOVE,
        await goldenMaster(no ? KEEPS_DATA : CAN_MOVE_ASKED, 'moveApplication', DEPLOYMENTS),
        no ? 409 : 200,
        (sent) => sent.node === node,
      );
    }
  }

  const fitsTheWidth = () => {
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
    expect(element.scrollWidth).toBeLessThanOrEqual(element.clientWidth);
  };

  it.each(WIDTHS)('moves to a node that fits, after a confirmation (%s)', async (size, width) => {
    // A service with no recorded move.
    const view = await open('dev-contract-new', true, width);
    await answerNodes(['laptop', 'platform']);
    await expect.element(view.getByText('The service can move there.')).toBeVisible();
    fitsTheWidth();
    await expect.element(view).toMatchScreenshot(`nodes-${size}`, { kind: 'DATA' });
    await userEvent.click(view.getByRole('button', { name: 'Move here…' }));
    redraw();
    await expect
      .element(view.getByRole('heading', { name: 'Move dev-contract-new to spare?' }))
      .toBeVisible();
    fitsTheWidth();
    await expect.element(view).toMatchScreenshot(`confirm-${size}`, { kind: 'DATA' });
    await userEvent.click(view.getByRole('button', { name: 'Move it' }));
    await answer(MOVE, await goldenMaster(CAN_MOVE, 'moveApplication', DEPLOYMENTS), 202);
    await answer(MOVES, await goldenMaster(MOVED, 'listMoves', DEPLOYMENTS));
    await vi.waitFor(() => {
      redraw();
      expect(element.querySelector('[data-choice]')).toBeNull();
    });
  });

  it.each(WIDTHS)('says why no node can have the service (%s)', async (size, width) => {
    const view = await open('dev-contract-new', true, width);
    await answerNodes(NODE_NAMES);
    await expect.element(view.getByText(/so it stays there\./)).toBeVisible();
    fitsTheWidth();
    await expect.element(view).toMatchScreenshot(`no-node-${size}`, { kind: 'DATA' });
  });

  it.each(WIDTHS)(
    'shows the steps of a move to who opens the page later (%s)',
    async (size, width) => {
      const view = await open('dev-contract-app', false, width);
      await answer('/nodes/api/services', await goldenMaster(NO_SERVICES, 'listServices', NODES));
      await expect
        .element(view.getByRole('heading', { name: 'Moving from n1 to workstation' }))
        .toBeVisible();
      await expect.element(view.getByText(/It has waited for an answer/)).toBeVisible();
      fitsTheWidth();
      await expect.element(view).toMatchScreenshot(`moving-${size}`, { kind: 'DATA' });
    },
  );

  it.each(WIDTHS)('says why a move failed (%s)', async (size, width) => {
    const view = await open('dev-contract-failed', false, width);
    await answer('/nodes/api/services', await goldenMaster(NO_SERVICES, 'listServices', NODES));
    await expect.element(view.getByText(/it answered 502/)).toBeVisible();
    fitsTheWidth();
    await expect.element(view).toMatchScreenshot(`failed-${size}`, { kind: 'DATA' });
  });

  it.each(WIDTHS)('says where the service went (%s)', async (size, width) => {
    const view = await open('dev-contract-moved', false, width);
    await answer('/nodes/api/services', await goldenMaster(NO_SERVICES, 'listServices', NODES));
    await expect
      .element(view.getByRole('heading', { name: 'The service moved to workstation' }))
      .toBeVisible();
    fitsTheWidth();
    await expect.element(view).toMatchScreenshot(`moved-${size}`, { kind: 'DATA' });
  });
});
