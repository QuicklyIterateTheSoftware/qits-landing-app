import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { provideQitsWorkBriefs, type QitsWorkBrief } from '$core/work/work-briefs';
import { commands, page, userEvent } from 'vitest/browser';
import { workLink } from '$core/work/work-briefs';
import { SelectedProject } from '$core/projects/selected-project';
import { client as githostClient } from '../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../api/githost/client/client.gen';
import { client as nodesClient } from '../../../api/nodes/client.gen';
import { client as releaseClient } from '../../../api/release/client.gen';
import { client as togglesClient } from '../../../api/toggles/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { releaseRequestAnswer } from '../../../../testing/browser/release-requests';
import { resourceStub } from '../../../../testing/resource-stub';
import { Markdown } from './markdown';

/** Every part the app's Markdown uses, inline (a dumb component: synthetic input). */
const TEXT = `## A heading
A paragraph with **bold**, *emphasis*, \`code\` and [a link](https://example.test).

### A smaller heading
- a list
- of items

1. an ordered
2. list

> A quote.

\`\`\`
GET /billing/api/invoices/export?format=csv
\`\`\`

| Invoice | Total |
|---|---|
| 2026-0412 | 1.01 |
`;

@Component({
  imports: [Markdown],
  host: { class: 'block w-[40rem] p-4' },
  template: `<ui-markdown [text]="text" />`,
})
class Host {
  readonly text = TEXT;
}

/** A long inline-code path, long enough to overflow a narrow column unbroken. */
const LONG_PATH =
  'src/app/layout/shell/__screenshots__/shell.layout.browser.spec.ts/menu-agents-phone-chromium-linux.png';
/** A long fenced command: must keep no-wrap and scroll inside `pre`, not widen the page. */
const LONG_COMMAND =
  'qits release-request --project qits approve --request qits-landing-app-rr-175 --sha 5c547ca984a5b448d5be1c82203006a87fa917c3';

/** A paragraph, a code block and a table, each with content wide enough to overflow 342px. */
const NARROW_TEXT = `See \`${LONG_PATH}\` for the baseline.

\`\`\`
${LONG_COMMAND}
\`\`\`

| Repository | File | Issue |
|---|---|---|
| qits-landing-app | src/app/ui/components/markdown/markdown.ts | inline code widening the whole document |
`;

@Component({
  imports: [Markdown],
  host: { class: 'block w-[342px] p-4' },
  template: `<ui-markdown [text]="text" />`,
})
class NarrowHost {
  readonly text = NARROW_TEXT;
}

describe('Markdown (screenshots)', () => {
  it('draws every part', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const element = page.elementLocator(fixture.nativeElement);
    await expect.element(element.getByRole('table')).toBeVisible();
    await expect.element(element).toMatchScreenshot('every-part', { kind: 'DATA' });
  });

  // qits-1913: a long inline-code path and a wide table used to push the whole page sideways on a
  // phone. The container itself must stay inside its column; a code block and a table may scroll,
  // but only inside their own box.
  it('keeps every part inside a narrow column', async () => {
    const fixture = TestBed.createComponent(NarrowHost);
    fixture.detectChanges();
    const element = page.elementLocator(fixture.nativeElement);
    await expect.element(element.getByRole('table')).toBeVisible();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);

    const pre = host.querySelector('pre') as HTMLElement;
    expect(pre.scrollWidth).toBeGreaterThan(pre.clientWidth);
    const table = host.querySelector('table') as HTMLElement;
    expect(table.scrollWidth).toBeGreaterThan(table.clientWidth);

    const code = host.querySelector('p code') as HTMLElement;
    expect(code.getBoundingClientRect().right).toBeLessThanOrEqual(
      host.getBoundingClientRect().right,
    );

    await expect.element(element).toMatchScreenshot('narrow', { kind: 'DATA' });
  });
});

/** The briefs door's recording: a ticket and an epic of the project `contract-00000001`. */
const BRIEFS = 'a project with work to brief';
/** An hour and a half after the recorded `updatedAt`, so the brief reads "1h ago" on every run. */
const NOW = new Date('2026-01-01T01:30:00Z');

/**
 * A work item's text naming the recorded ticket, as a ticket's description or a comment renders it
 * (`workProject`, qits-1898): once in prose, once in a code span, once as a link's text.
 */
@Component({
  imports: [Markdown],
  host: { class: 'block h-72 w-[40rem] p-4' },
  template: `
    <ui-markdown [text]="text" [workProject]="project" />
    <p id="outside" class="m-0 mt-24 text-sm">Somewhere else on the page</p>
  `,
})
class WorkText {
  project = '';
  text = '';
}

/** Where a reference's link leads: a work item's page, or another reference's, as a stub. */
@Component({ template: '' })
class PageStub {}

const IDEA_ID = '0192f3a4-1b2c-7d3e-8f40-5a6b7c8d9e0f';
/**
 * The references that are no work item, each with the outcome and the page it leads to
 * (`<project>`: the text's own).
 */
const TEXT_REFS = [
  { text: `idea:${IDEA_ID}`, outcome: 'idea', page: `/work/ideas/detail/${IDEA_ID}` },
  { text: '@desk', outcome: 'desk', page: '/desk' },
  {
    text: 'qits-ci-service',
    outcome: 'repository',
    page: '/projects/qits/components/qits-ci-service',
  },
  { text: 'ws-proof', outcome: 'machine', page: '/nodes/ws-proof' },
  { text: 'desk-dark-mode', outcome: 'toggle', page: '/toggles/desk-dark-mode' },
] as const;

/** The lists the references are looked up in (a dumb component: synthetic input), by address. */
const LISTS: Record<string, object> = {
  '/githost/api/repository-records': {
    repositories: [
      {
        projectSlug: 'qits',
        name: 'qits-ci-service',
        shortSlug: 'qcs',
        names: ['qits-ci-service'],
      },
    ],
  },
  '/workspaces/api/agents': {
    agents: [
      { agentId: 'a1', name: 'adhoc-amber-newt', projectSlug: 'qits', workspaceRowId: 812 },
      { agentId: 'a2', name: 'worker-40', projectSlug: 'qits', workspaceRowId: 813 },
    ],
  },
  '/nodes/api/nodes': [{ target: 'ws-proof' }],
  '/toggles/api/toggles': [{ slug: 'desk-dark-mode' }],
};

describe('Markdown with work references (browser)', () => {
  let ticket: QitsWorkBrief;
  let epic: QitsWorkBrief;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const recorded = await goldenMaster(BRIEFS, 'listProjectWorkBriefs');
    const briefs: readonly QitsWorkBrief[] = recorded.briefs;
    [ticket, epic] = briefs;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'work/detail/:id', component: PageStub },
          { path: 'releases/requests/:requestId', component: PageStub },
          { path: 'work/ideas/detail/:ideaId', component: PageStub },
          { path: 'desk', component: PageStub },
          { path: 'projects/:slug/components/:repo', component: PageStub },
          { path: 'workspaces/:slotId', component: PageStub },
          { path: 'agents/:agentId', component: PageStub },
          { path: 'nodes/:node', component: PageStub },
          { path: 'toggles/:slug', component: PageStub },
          { path: 'agent-configuration', component: PageStub },
          { path: 'work/orphaned', component: PageStub },
          { path: 'system/egress/secrets', component: PageStub },
        ]),
        // The app's own link (`open-work-ref:opened`, qits-2042), so the panel's link is its exit.
        workLink,
        // The project list, which the shell reads, and the lists `RefKinds` reads (qits-5272).
        {
          provide: SelectedProject,
          useValue: {
            projects: resourceStub({ entries: [{ project: { slug: 'qits', name: 'qits' } }] }),
          },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(nodesClient),
        provideHeyApiClient(releaseClient),
        provideHeyApiClient(togglesClient),
        provideHeyApiClient(workspacesClient),
        // The briefs as qits-projects recorded them, without the HTTP read `workBriefSource` makes.
        provideQitsWorkBriefs(async (_project, ids) =>
          briefs.filter((brief) => ids.includes(brief.qualifiedId)),
        ),
      ],
    });
    history.replaceState(null, '', location.pathname + location.search);
  });

  afterEach(async () => {
    await commands.touch('cancel', 0, 0);
    await commands.parkPointer();
    vi.useRealTimers();
    history.replaceState(null, '', location.pathname + location.search);
  });

  async function render(text: string) {
    const fixture = TestBed.createComponent(WorkText);
    fixture.componentInstance.project = ticket.qualifiedId.replace(/-\d+$/, '');
    fixture.componentInstance.text = text;
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    // The id as drawn in the text, the reference's trigger: the panel's own link comes after it.
    const refOf = (qualifiedId: string) => view.getByText(qualifiedId, { exact: true }).first();
    // The brief's title is in the panel only; the panel is in the accessibility tree only open.
    const panel = view.getByText(ticket.title);
    const tap = async (element: Element) => {
      const rect = element.getBoundingClientRect();
      const at = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      await commands.touch('down', at.x, at.y);
      await commands.touch('up', at.x, at.y);
    };
    return { fixture, view, refOf, panel, tap };
  }

  /** A ticket's description: the ticket in prose, below a heading. */
  const description = () =>
    `## Why\nThe release request lists ${ticket.qualifiedId} without its status, so a reader ` +
    `opens it to know whether it is done.`;

  it("opens a description's brief on hover: the id, its status, when it changed, its title", async () => {
    const { view, refOf, panel } = await render(description());
    const ref = refOf(ticket.qualifiedId);
    await expect.element(ref).toHaveClass('qits-work-ref');
    await expect.element(panel).not.toBeInTheDocument();
    await userEvent.hover(ref);
    await expect.element(panel).toBeVisible();
    const tooltip = view.getByRole('tooltip');
    await expect.element(tooltip.getByRole('link', { name: ticket.qualifiedId })).toBeVisible();
    const status = ticket.status.toLowerCase().replace(/_/g, ' ');
    await expect
      .element(tooltip)
      .toHaveTextContent(`${ticket.qualifiedId}${status}1h ago${ticket.title}`);
    await expect.element(view).toMatchScreenshot('work-text-ref-open', { kind: 'DATA' });
  });

  it("on a finger, a tap opens a comment's brief without following anything", async () => {
    const { refOf, panel, tap } = await render(
      `Same cause as ${ticket.qualifiedId}. Reproduced twice.`,
    );
    const ref = refOf(ticket.qualifiedId);
    await expect.element(ref).toHaveClass('qits-work-ref');
    const before = location.href;
    await tap(ref.element());
    await expect.element(panel).toBeVisible();
    expect(location.href).toBe(before);

    // A second tap closes it, and follows nothing either; a tap outside closes it too.
    await tap(ref.element());
    await expect.element(panel).not.toBeInTheDocument();
    await tap(ref.element());
    await expect.element(panel).toBeVisible();
    await tap(document.querySelector('#outside')!);
    await expect.element(panel).not.toBeInTheDocument();
    expect(location.href).toBe(before);
  });

  it('draws an id in a code span as a reference, and leaves a link that link', async () => {
    const { view, refOf } = await render(
      `Folded with \`${epic.qualifiedId}\`; see [${ticket.qualifiedId}](https://example.test/t).`,
    );
    const ref = refOf(epic.qualifiedId);
    await expect.element(ref).toHaveClass('qits-work-ref');
    expect(ref.element().closest('code')).not.toBeNull();
    await userEvent.hover(ref);
    await expect.element(view.getByText(epic.title)).toBeVisible();
    const link = view.getByRole('link', { name: ticket.qualifiedId, exact: true }).first();
    await expect.element(link).toHaveAttribute('href', 'https://example.test/t');
    expect(link.element().querySelector('qits-work-ref')).toBeNull();
  });

  it("opens the item's page from the brief's link (open-work-ref:opened)", async () => {
    const { view, refOf, panel } = await render(description());
    const project = ticket.qualifiedId.replace(/-\d+$/, '');
    await userEvent.hover(refOf(ticket.qualifiedId));
    await expect.element(panel).toBeVisible();
    const link = view.getByRole('tooltip').getByRole('link', { name: ticket.qualifiedId });
    await expect.element(link).toHaveAttribute('href', `/work/detail/${ticket.qualifiedId}`);
    await expect.element(link).toHaveAttribute('data-qits-outcome', 'open-work-ref:opened');
    await userEvent.click(link);
    await expect.poll(() => outcomeRecords().map((r) => r.outcome)).toEqual(['opened']);
    expect(TestBed.inject(Router).url).toBe(`/work/detail/${ticket.qualifiedId}`);
  });

  /**
   * A comment with every kind of reference, and two again in code, where they stay text. The idea is
   * on a line of its own: a link that wraps does not count as shown to the outcome check.
   */
  const everyKind = () =>
    `${ticket.qualifiedId} and qits-9 are held by qits-ci-service-rr-12, from qits-i-12, not ` +
    `other-i-12.\n\nidea:${IDEA_ID}\n\n` +
    `@desk decides, @first.last knows why. In code: \`qits-ci-service-rr-12 @desk\`.\n\n` +
    `In qits-ci-service, ws-812 of adhoc-amber-newt ran on ws-proof.\n\n` +
    `The toggle desk-dark-mode is on, as in the up-to-date docs.`;

  /** `render(everyKind())`, with the lists it asks for answered. */
  async function renderEveryKind() {
    const drawn = await render(everyKind());
    const http = TestBed.inject(HttpTestingController);
    for (const [url, body] of Object.entries(LISTS)) {
      await expect
        .poll(() =>
          http.match((read) => read.url.split('?')[0] === url).map((read) => read.flush(body)),
        )
        .toHaveLength(1);
    }
    return drawn;
  }

  it('draws every kind of reference: links, and a mention emphasised', async () => {
    const { view, refOf } = await renderEveryKind();
    await expect.element(refOf(ticket.qualifiedId)).toHaveClass('qits-work-ref');
    // Another project's work item and idea, each into its own project.
    expect(refOf('qits-9').element().closest('qits-work-ref')).not.toBeNull();
    const idea = view.getByRole('link', { name: 'qits-i-12', exact: true });
    await expect.element(idea).toHaveAttribute('href', '/work/ideas/detail/qits-i-12');
    // Release request IDs render as interactive <qits-rr-ref> popover triggers outside code only.
    const rrButtons = view.getByRole('button', { name: 'qits-ci-service-rr-12', exact: true });
    await expect.element(rrButtons).toBeVisible();
    expect(rrButtons.elements()).toHaveLength(1);
    for (const { text } of TEXT_REFS) {
      await expect.element(view.getByRole('link', { name: text, exact: true })).toBeVisible();
    }
    // Workspace and active agent ids render as interactive popover trigger buttons, while ws-proof stays a link.
    await expect
      .element(view.getByRole('button', { name: 'ws-812', exact: true }))
      .toHaveAttribute('aria-expanded', 'false');
    await expect
      .element(view.getByRole('button', { name: 'adhoc-amber-newt', exact: true }))
      .toHaveAttribute('aria-expanded', 'false');
    // What names nothing stays text.
    expect(view.getByRole('link', { name: 'other-i-12', exact: true }).elements()).toEqual([]);
    await expect
      .element(view.getByText('@first.last', { exact: true }))
      .toHaveClass('font-semibold');
    await expect.element(view).toMatchScreenshot('text-refs', { kind: 'DATA' });
  });

  it('opens the workspace popover of ws-812 and navigates via open-text-ref:workspace', async () => {
    const { view } = await renderEveryKind();
    const http = TestBed.inject(HttpTestingController);
    const trigger = view.getByRole('button', { name: 'ws-812', exact: true });
    await userEvent.click(trigger);
    http
      .expectOne('/workspaces/api/workspaces/812')
      .flush(
        await goldenMaster('a workspace slot hosting agents', 'getWorkspace', 'qits-workspaces'),
      );
    const region = view.getByRole('region', { name: 'Workspace ws-contract' });
    await expect.element(region).toBeVisible();
    const link = region.getByRole('link', { name: 'ws-contract', exact: true });
    await expect.element(link).toHaveAttribute('href', '/workspaces/812');
    await expect.element(link).toHaveAttribute('data-qits-outcome', 'open-text-ref:workspace');
    await expect.element(view).toMatchScreenshot('workspace-text-ref-open', { kind: 'DATA' });
    await userEvent.click(link);
    await expect.poll(() => outcomeRecords().map((r) => r.outcome)).toEqual(['workspace']);
    expect(TestBed.inject(Router).url).toBe('/workspaces/812');
  });

  it('opens the agent popover of adhoc-amber-newt and navigates via open-text-ref:agent (qits-6103)', async () => {
    const { fixture, view } = await renderEveryKind();
    const http = TestBed.inject(HttpTestingController);
    const trigger = view.getByRole('button', { name: 'adhoc-amber-newt', exact: true });
    await userEvent.click(trigger);
    const detail = await goldenMaster(
      'an adhoc agent that resolves its work before its removal',
      'getAgent',
      'qits-workspaces',
    );
    await expect
      .poll(() => http.match('/workspaces/api/agents/a1').map((call) => call.flush(detail)))
      .toHaveLength(1);
    fixture.detectChanges();
    const label = detail.displayName || detail.name || 'adhoc-amber-newt';
    const card = view.getByRole('group', { name: label, exact: true });
    await expect.element(card).toBeVisible();
    const link = card.getByRole('link', { name: label, exact: true });
    await expect.element(link).toHaveAttribute('href', '/agents/a1');
    await expect.element(link).toHaveAttribute('data-qits-outcome', 'open-text-ref:agent');
    await expect.element(view).toMatchScreenshot('agent-text-ref-open', { kind: 'DATA' });
    await userEvent.click(link);
    await expect.poll(() => outcomeRecords().map((r) => r.outcome)).toEqual(['agent']);
    expect(TestBed.inject(Router).url).toBe('/agents/a1');
  });

  it('opens the agent popover of an inline worker-<n> reference with zero eager fetches (qits-6103)', async () => {
    const { fixture, view } = await render('Assigned to worker-40 for implementation.');
    const http = TestBed.inject(HttpTestingController);
    await expect
      .poll(() =>
        http
          .match((read) => read.url.split('?')[0] === '/workspaces/api/agents')
          .map((read) => read.flush(LISTS['/workspaces/api/agents'])),
      )
      .toHaveLength(1);
    const trigger = view.getByRole('button', { name: 'worker-40', exact: true });
    await expect.element(trigger).toBeVisible();
    http.expectNone('/workspaces/api/agents/a2');
    await userEvent.click(trigger);
    const detail = await goldenMaster('a running standing agent', 'getAgent', 'qits-workspaces');
    await expect
      .poll(() => http.match('/workspaces/api/agents/a2').map((call) => call.flush(detail)))
      .toHaveLength(1);
    fixture.detectChanges();
    const card = view.getByRole('group', { name: 'developer', exact: true });
    await expect.element(card).toBeVisible();
    await expect
      .element(card.getByRole('link', { name: 'developer', exact: true }))
      .toHaveAttribute('href', '/agents/a2');
  });

  it('opens a release request reference popover and navigates via its link (open-text-ref:releaseRequest)', async () => {
    const { fixture, view } = await renderEveryKind();
    const recorded = await releaseRequestAnswer('awaitingApproval');
    const http = TestBed.inject(HttpTestingController);
    const trigger = view.getByRole('button', { name: 'qits-ci-service-rr-12', exact: true });
    await userEvent.click(trigger);
    await expect.element(view.getByRole('tooltip')).toBeVisible();
    await expect
      .poll(() =>
        http
          .match('/release/api/release-requests/qits-ci-service-rr-12')
          .map((call) => call.flush(recorded)),
      )
      .toHaveLength(1);
    fixture.detectChanges();
    const tooltip = view.getByRole('tooltip');
    await expect.element(tooltip).toMatchTextContent('awaiting approval');
    await expect.element(view).toMatchScreenshot('rr-text-ref-open', { kind: 'DATA' });

    const link = tooltip.getByRole('link', { name: 'qits-ci-service-rr-12', exact: true });
    await expect.element(link).toHaveAttribute('href', '/releases/requests/qits-ci-service-rr-12');
    await expect.element(link).toHaveAttribute('data-qits-outcome', 'open-text-ref:releaseRequest');
    await userEvent.click(link);
    await expect.poll(() => outcomeRecords().map((r) => r.outcome)).toEqual(['releaseRequest']);
    expect(TestBed.inject(Router).url).toBe('/releases/requests/qits-ci-service-rr-12');
  });

  for (const { text, outcome, page: path } of TEXT_REFS) {
    it(`opens the page of ${text} (open-text-ref:${outcome})`, async () => {
      const { view } = await renderEveryKind();
      const url = path.replace('<project>', ticket.qualifiedId.replace(/-\d+$/, ''));
      const link = view.getByRole('link', { name: text, exact: true });
      await expect.element(link).toHaveAttribute('href', url);
      await expect.element(link).toHaveAttribute('data-qits-outcome', `open-text-ref:${outcome}`);
      await userEvent.click(link);
      await expect.poll(() => outcomeRecords().map((r) => r.outcome)).toEqual([outcome]);
      expect(TestBed.inject(Router).url).toBe(url);
    });
  }

  it('navigates relative and same-origin Markdown links via the router, keeping query and fragment, alongside code and work-ref popovers (qits-6042)', async () => {
    const origin = location.origin;
    const { fixture, view, refOf, panel } = await render(
      `Open [Agent configuration](/agent-configuration), [Orphaned work](/work/orphaned?project=qits), ` +
        `[Egress secrets](/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP), or ` +
        `${origin}/work/orphaned?project=nodes#top, or run \`qits workspaces sign-in --harness claude --renew\` ` +
        `(see ${ticket.qualifiedId}).`,
    );
    const router = TestBed.inject(Router);

    expect((fixture.nativeElement as HTMLElement).querySelector('code')?.textContent).toBe(
      'qits workspaces sign-in --harness claude --renew',
    );

    const ref = refOf(ticket.qualifiedId);
    await expect.element(ref).toHaveClass('qits-work-ref');
    await userEvent.hover(ref);
    await expect.element(panel).toBeVisible();
    await commands.parkPointer();

    await userEvent.click(view.getByRole('link', { name: 'Agent configuration', exact: true }));
    await expect.poll(() => router.url).toBe('/agent-configuration');

    await userEvent.click(view.getByRole('link', { name: 'Orphaned work', exact: true }));
    await expect.poll(() => router.url).toBe('/work/orphaned?project=qits');

    await userEvent.click(view.getByRole('link', { name: 'Egress secrets', exact: true }));
    await expect.poll(() => router.url).toBe('/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP');

    await userEvent.click(
      view.getByRole('link', { name: `${origin}/work/orphaned?project=nodes#top`, exact: true }),
    );
    await expect.poll(() => router.url).toBe('/work/orphaned?project=nodes#top');
  });
});
