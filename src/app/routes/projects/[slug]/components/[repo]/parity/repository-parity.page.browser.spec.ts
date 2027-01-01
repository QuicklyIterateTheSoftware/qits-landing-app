import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import { goldenMaster } from '../../../../../../../testing/browser/golden-master';
import {
  openRoute,
  provideAppRoute,
  type OpenedRoute,
} from '../../../../../../../testing/browser/app-route';
import { shootShellMenus } from '../../../../../../../testing/browser/shell-menus';

/**
 * Screenshots of a repository's Feature parity page inside the shell (`openRoute`, qits-3721), at
 * `contract-suite-app` of qits-release-service's "a project whose mirrored apps released parity
 * reports" (2 unmatched, 1 ignored; `getMemoryReport` with its add ticket qits-900). Add is
 * answered with the same state's recording (201, qits-901), Ignore with it (201, csc-rr-2) or with
 * a 403 and no body ("a parity entry an agent asks to ignore"). The ticket that introduced an entry
 * opens its work item, an ignore's request opens that request (`open-parity-work`); the sidebar's
 * Feature parity is current here.
 */
const REPORTS = 'a project whose mirrored apps released parity reports';
const REPO = 'contract-suite-app';

describe('RepositoryParityPage (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute(), workLink] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    await page.viewport(800, 600);
  });

  /** The page, its parity answered with the recording (or `status`, no body). */
  async function render(status = 200) {
    await page.viewport(1140, 900);
    const opened = await openRoute(
      (project) => `/projects/${project.slug}/components/${REPO}/parity`,
    );
    const read = http.expectOne(`/release/api/projects/${opened.project.slug}/parity`);
    if (status === 200) read.flush(await goldenMaster(REPORTS, 'getProjectParity', 'qits-release'));
    else read.flush(null, { status, statusText: 'Error' });
    await opened.settled();
    return { opened, view: page.elementLocator(opened.page) };
  }

  async function leftFor(opened: OpenedRoute) {
    for (let round = 0, quiet = 0; round < 20 && quiet < 2; round++) {
      await opened.idle();
      const pending = http.match(() => true).filter((request) => !request.cancelled);
      for (const request of pending) request.flush(null, { status: 404, statusText: 'Not Found' });
      quiet = pending.length ? 0 : quiet + 1;
    }
  }

  const reached = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);
  const sidebar = () => page.getByRole('navigation', { name: 'qits' });
  const entry = (operationId: string) =>
    page.elementLocator(document.body).getByRole('listitem').filter({ hasText: operationId });

  it.each(['parity', 'shell menus'])(
    'lists the repository’s entries with who added them and their actions (%s)',
    async (picture) => {
      const { opened, view } = await render();
      await expect.element(view.getByText('2 unmatched')).toBeVisible();
      await expect.element(view.getByRole('button', { name: 'qits-900' })).toBeVisible();
      await expect
        .element(view.getByText('the qits CLI has no command for the daemon versions yet'))
        .toBeVisible();
      await expect
        .element(sidebar().getByRole('link', { name: 'Feature parity' }))
        .toHaveAttribute('aria-current', 'page');
      if (picture === 'parity') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('parity', { kind: 'DATA' });
      }
      if (picture === 'shell menus') {
        await shootShellMenus(opened, 'parity');
      }
    },
  );

  it('says there is no report for a failed read', async () => {
    const { opened, view } = await render(500);
    await expect.element(view.getByRole('button', { name: 'Retry' })).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('failed', { kind: 'ERROR' });
  });

  it('file-parity-ticket filed: Add files a ticket and shows it', async () => {
    const { opened } = await render();
    await userEvent.click(entry('listReleaseRequestThreads').getByRole('button', { name: 'Add' }));
    await opened.idle();
    http
      .expectOne(`/release/api/projects/${opened.project.slug}/parity/tickets`)
      .flush(await goldenMaster(REPORTS, 'fileParityTicket', 'qits-release'), {
        status: 201,
        statusText: 'Created',
      });
    await opened.settled();
    await expect.element(entry('listReleaseRequestThreads').getByText('qits-901')).toBeVisible();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('ticket-filed', { kind: 'DATA' });
    expect(reached()).toContain('file-parity-ticket:filed');
  });

  it('file-parity-ticket refused: a refused ticket says why', async () => {
    const { opened, view } = await render();
    await userEvent.click(entry('getMemoryReport').getByRole('button', { name: 'Remove' }));
    await opened.idle();
    http
      .expectOne(`/release/api/projects/${opened.project.slug}/parity/tickets`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    await expect.element(view.getByRole('status')).toMatchTextContent('of this project');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('ticket-refused', { kind: 'ERROR' });
    expect(reached()).toContain('file-parity-ticket:refused');
  });

  it.each(['asking-ignore', 'ignore-cancelled'])(
    'ask-ignore-parity-entry: Ignore asks for a reason; Cancel closes it (%s)',
    async (picture) => {
      const { opened } = await render();
      await userEvent.click(entry('getMemoryReport').getByRole('button', { name: 'Ignore…' }));
      await expect.element(entry('getMemoryReport').getByRole('textbox')).toBeVisible();
      if (picture === 'asking-ignore') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('asking-ignore', { kind: 'DATA' });
      }
      await userEvent.click(entry('getMemoryReport').getByRole('button', { name: 'Cancel' }));
      await opened.settled();
      if (picture === 'ignore-cancelled') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('ignore-cancelled', { kind: 'DATA' });
      }
      expect(reached()).toEqual([
        'ask-ignore-parity-entry:opened',
        'ask-ignore-parity-entry:cancelled',
      ]);
    },
  );

  it.each(['ignore-reason', 'ignore-requested'])(
    'ignore-parity-entry requested: the confirmed Ignore names the request shipping it (%s)',
    async (picture) => {
      const { opened } = await render();
      await userEvent.click(entry('getMemoryReport').getByRole('button', { name: 'Ignore…' }));
      await userEvent.fill(
        entry('getMemoryReport').getByRole('textbox'),
        'the qits CLI shows no memory report yet',
      );
      if (picture === 'ignore-reason') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('ignore-reason', { kind: 'DATA' });
      }
      await userEvent.click(entry('getMemoryReport').getByRole('button', { name: 'Ignore' }));
      await opened.idle();
      http
        .expectOne(`/release/api/projects/${opened.project.slug}/parity/ignores`)
        .flush(await goldenMaster(REPORTS, 'ignoreParityEntry', 'qits-release'), {
          status: 201,
          statusText: 'Created',
        });
      await opened.settled();
      await expect.element(entry('getMemoryReport').getByText('csc-rr-2')).toBeVisible();
      if (picture === 'ignore-requested') {
        await expect
          .element(page.elementLocator(opened.frame))
          .toMatchScreenshot('ignore-requested', { kind: 'DATA' });
      }
      expect(reached()).toContain('ignore-parity-entry:requested');
      await userEvent.click(entry('getMemoryReport').getByRole('link', { name: 'csc-rr-2' }));
      await leftFor(opened);
      expect(TestBed.inject(Router).url).toBe(`/releases/requests/csc-rr-2`);
      expect(reached()).toContain('open-parity-work:request');
    },
  );

  it('ignore-parity-entry refused: a 403 says admins only and takes Ignore away', async () => {
    const { opened, view } = await render();
    await userEvent.click(entry('getMemoryReport').getByRole('button', { name: 'Ignore…' }));
    await userEvent.fill(entry('getMemoryReport').getByRole('textbox'), 'not needed');
    await userEvent.click(entry('getMemoryReport').getByRole('button', { name: 'Ignore' }));
    await opened.idle();
    http
      .expectOne(`/release/api/projects/${opened.project.slug}/parity/ignores`)
      .flush(null, { status: 403, statusText: 'Forbidden' });
    await opened.settled();
    await expect.element(view.getByRole('status')).toMatchTextContent('qits:admin');
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('ignore-refused', { kind: 'ERROR' });
    await expect.element(view.getByRole('button', { name: 'Ignore…' })).not.toBeInTheDocument();
    expect(reached()).toContain('ignore-parity-entry:refused');
  });

  it('open-work-ref opened: an entry’s ticket opens its work item', async () => {
    const { opened, view } = await render();
    await view.getByRole('button', { name: 'qits-3830' }).click();
    await commands.parkPointer();
    await expect
      .element(page.elementLocator(opened.frame))
      .toMatchScreenshot('work-item-popover-open', {
        kind: 'DATA',
        viewports: ['DESKTOP'],
        reason: 'work-ref popover layout is covered in work-ref.browser.spec.ts',
      });
    await view.getByRole('tooltip').getByRole('link', { name: 'qits-3830' }).click();
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(`/work/detail/qits-3830`);
    expect(reached()).toEqual(['open-work-ref:opened']);
  });

  it('open-sidebar-repository-page parity: the sidebar’s Feature parity opens it', async () => {
    const { opened } = await render();
    await userEvent.click(sidebar().getByRole('link', { name: 'Feature parity', exact: true }));
    await leftFor(opened);
    expect(TestBed.inject(Router).url).toBe(
      `/projects/${opened.project.slug}/components/${REPO}/parity`,
    );
  });
});
