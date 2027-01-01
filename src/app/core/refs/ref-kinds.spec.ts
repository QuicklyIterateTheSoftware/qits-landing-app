import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, input, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SelectedProject } from '$core/projects/selected-project';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { QitsCommitMessage } from '$ui/components/work-refs/commit-message';
import { client as githostClient } from '../../api/githost/client.gen';
import { provideHeyApiClient } from '../../api/githost/client/client.gen';
import { client as nodesClient } from '../../api/nodes/client.gen';
import { client as togglesClient } from '../../api/toggles/client.gen';
import { client as workspacesClient } from '../../api/workspaces/client.gen';
import { resourceStub } from '../../../testing/resource-stub';
import { testWorkLink } from '../../../testing/work-link';

const REPOSITORIES = '/githost/api/repository-records';
const AGENTS = '/workspaces/api/agents';
const NODES = '/nodes/api/nodes';
const TOGGLES = '/toggles/api/toggles';

const repository = (
  projectSlug: string,
  name: string,
  shortSlug: string | null = null,
  names = [name],
) => ({ projectSlug, name, shortSlug, names });

const LISTS = {
  [REPOSITORIES]: {
    repositories: [
      repository('qits', 'qits-landing-app', 'qlana'),
      repository('qits', 'qits-idp-frontend', null, [
        'qits-idp-platform-frontend',
        'qits-idp-frontend',
      ]),
      repository('qits', 'archived_qits-old-service'),
      repository('nodes', 'nodes-agent-daemon', 'nagen'),
      repository('qits', 'shared-lib'),
      repository('nodes', 'shared-lib'),
      repository('public', 'twice-lib'),
      repository('nodes', 'twice-lib'),
    ],
  },
  [AGENTS]: {
    agents: [
      { agentId: 'a-1', entityId: 'nodes-4', workspaceRowId: 812 },
      {
        agentId: 'a-2',
        name: 'adhoc-amber-newt',
        entityId: null,
        projectSlug: 'public',
        workspaceRowId: 813,
      },
      {
        agentId: 'a-4',
        name: 'worker-40',
        entityId: null,
        projectSlug: 'qits',
        workspaceRowId: 814,
      },
      { agentId: 'a-3', entityId: null, workspaceRowId: null },
    ],
  },
  [NODES]: [{ target: 'ws-proof' }, { target: 'ubuntu-16gb-fsn1-1' }, { target: 'workstation' }],
  [TOGGLES]: [{ slug: 'desk-dark-mode' }],
};
type ListUrl = keyof typeof LISTS;

@Component({
  imports: [QitsCommitMessage],
  template: `<qits-commit-message [message]="message()" [project]="project()" />`,
})
class Text {
  readonly message = input('');
  readonly project = input('qits');
}

/**
 * What the text draws: a link as `text → address`, a work item as `text → work item`, a release
 * request popover trigger as `text → release request`, a workspace popover trigger as
 * `text → workspace`, and an agent popover trigger as `text → agent`.
 */
function refsOf(element: HTMLElement): string[] {
  return [
    ...element.querySelectorAll<HTMLElement>(
      'qits-work-ref, qits-rr-ref, app-workspace-ref button, app-agent-name button, qits-text-ref a',
    ),
  ].map((ref) => {
    const label = ref.textContent?.trim() ?? '';
    if (ref.tagName === 'QITS-WORK-REF') return `${label} → work item`;
    if (ref.tagName === 'QITS-RR-REF') return `${label} → release request`;
    if (ref.tagName === 'BUTTON') {
      return ref.closest('app-agent-name') ? `${label} → agent` : `${label} → workspace`;
    }
    return `${label} → ${ref.getAttribute('href')}`;
  });
}

/** The project list with `slugs`. */
const listOf = (...slugs: string[]) => ({
  entries: slugs.map((slug) => ({ project: { slug, name: slug } })),
});

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('RefKinds', () => {
  let http: HttpTestingController;
  /** The briefs asked for, by project. */
  let asked: [string, readonly string[]][];
  let projects: ReturnType<typeof resourceStub<ReturnType<typeof listOf>>>;

  beforeEach(() => {
    asked = [];
    projects = resourceStub(listOf('qits', 'nodes', 'public'));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        ...[githostClient, nodesClient, togglesClient, workspacesClient].map((client) =>
          provideHeyApiClient(client as typeof githostClient),
        ),
        { provide: SelectedProject, useValue: { projects } },
        testWorkLink,
        provideQitsWorkBriefs(async (project, ids) => {
          asked.push([project, ids]);
          return [];
        }),
      ],
    });
  });

  afterEach(() => http.verify());

  async function render(message: string, project = 'qits') {
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Text);
    fixture.componentRef.setInput('message', message);
    fixture.componentRef.setInput('project', project);
    // A list goes out one turn after the text that asks for it is drawn.
    const draw = async () => {
      for (let turn = 0; turn < 3; turn++) {
        fixture.detectChanges();
        await settle();
      }
      fixture.detectChanges();
    };
    await draw();
    const element = fixture.nativeElement as HTMLElement;
    return { element, draw, refs: () => refsOf(element) };
  }

  /** Answers the reads that went out, and says which they were. */
  function answer(): string[] {
    const reads = http.match(() => true);
    for (const read of reads) read.flush(LISTS[read.request.url.split('?')[0] as ListUrl]);
    return reads.map((read) => read.request.urlWithParams);
  }

  describe('a work item and an idea, by the projects', () => {
    const TITLE = 'Schedule two bugs of project nodes: nodes-4 and nodes-5';

    it("links an item of another project there, and asks that project's briefs", async () => {
      const { element, refs } = await render(`${TITLE}, as qits-1`);
      expect(refs()).toEqual(['nodes-4 → work item', 'nodes-5 → work item', 'qits-1 → work item']);
      expect(asked).toEqual([
        ['nodes', ['nodes-4', 'nodes-5']],
        ['qits', ['qits-1']],
      ]);
      expect(element.textContent).toBe(`${TITLE}, as qits-1`);
    });

    it('links an idea of another project there', async () => {
      const { refs } = await render('From nodes-i-3 and qits-i-4, not other-i-5');
      expect(refs()).toEqual([
        'nodes-i-3 → /work/ideas/detail/nodes-i-3',
        'qits-i-4 → /work/ideas/detail/qits-i-4',
      ]);
    });

    it('leaves any other prefix as text, without a request', async () => {
      const { refs } = await render('UTF-8, sha-256, other-4 and QITS-5');
      expect(refs()).toEqual([]);
      expect(asked).toEqual([]);
    });

    it("knows the text's own project without the list, and the others when it arrives", async () => {
      projects.set(undefined);
      const { draw, refs } = await render('nodes-4 after qits-1 and qits-i-2');
      const own = ['qits-1 → work item', 'qits-i-2 → /work/ideas/detail/qits-i-2'];
      expect(refs()).toEqual(own);
      expect(asked).toEqual([['qits', ['qits-1']]]);
      projects.set(listOf('nodes'));
      await draw();
      expect(refs()).toEqual(['nodes-4 → work item', ...own]);
      expect(asked).toEqual([
        ['qits', ['qits-1']],
        ['nodes', ['nodes-4']],
      ]);
    });
  });

  /** Each kind that has a list of its own: what is in it, and what only looks like it. */
  const KINDS: Record<
    string,
    { list: ListUrl; read: string; text: string; links: string[]; unknown: string }
  > = {
    'a release request': {
      list: REPOSITORIES,
      read: REPOSITORIES,
      // By short slug, by an old name, by an archived repository's name, of another project.
      text: 'qlana-rr-1, qits-idp-platform-frontend-rr-2, qits-old-service-rr-3, nagen-rr-4',
      links: [
        'qlana-rr-1 → release request',
        'qits-idp-platform-frontend-rr-2 → release request',
        'qits-old-service-rr-3 → release request',
        'nagen-rr-4 → release request',
      ],
      unknown:
        'gone-rr-1 or QLANA-rr-1 or https://qits.example/releases/requests/qlana-rr-1 or /releases/requests/qlana-rr-1 or foo/qlana-rr-1/bar',
    },
    'a repository': {
      list: REPOSITORIES,
      read: REPOSITORIES,
      // Its old name leads to the current one; one named by two projects is the text's own.
      text: 'qits-landing-app, qits/qits-landing-app, qits-idp-platform-frontend, nodes-agent-daemon, shared-lib, nodes/shared-lib',
      links: [
        'qits-landing-app → /projects/qits/components/qits-landing-app',
        'qits-landing-app → /projects/qits/components/qits-landing-app',
        'qits-idp-platform-frontend → /projects/qits/components/qits-idp-frontend',
        'nodes-agent-daemon → /projects/nodes/components/nodes-agent-daemon',
        'shared-lib → /projects/qits/components/shared-lib',
        'shared-lib → /projects/nodes/components/shared-lib',
      ],
      unknown:
        'twice-lib, gone-service, nodes/qits-landing-app, qits-old-service, qits-landing-app/src',
    },
    'a workspace': {
      list: AGENTS,
      read: `${AGENTS}?state=ACTIVE`,
      text: 'ws-812 and ws-813',
      links: ['ws-812 → workspace', 'ws-813 → workspace'],
      unknown: 'ws-1',
    },
    'an active agent (ad-hoc or worker)': {
      list: AGENTS,
      read: `${AGENTS}?state=ACTIVE`,
      text: 'adhoc-amber-newt, @adhoc-amber-newt, worker-40, @worker-40',
      links: [
        'adhoc-amber-newt → agent',
        '@adhoc-amber-newt → agent',
        'worker-40 → agent',
        '@worker-40 → agent',
      ],
      unknown: 'adhoc-green-newt and worker-99',
    },
    'a machine': {
      list: NODES,
      read: NODES,
      text: 'ws-proof and ubuntu-16gb-fsn1-1',
      links: ['ws-proof → /nodes/ws-proof', 'ubuntu-16gb-fsn1-1 → /nodes/ubuntu-16gb-fsn1-1'],
      unknown: 'ws-gone',
    },
    'a toggle': {
      list: TOGGLES,
      read: TOGGLES,
      text: 'The toggle desk-dark-mode is on',
      links: ['desk-dark-mode → /toggles/desk-dark-mode'],
      unknown: 'the toggle desk-light-mode',
    },
  };

  for (const [kind, { list, read, text, links, unknown }] of Object.entries(KINDS)) {
    describe(kind, () => {
      it('is text until its list arrives, then a link, for one read', async () => {
        const { element, draw, refs } = await render(text);
        expect(refs()).toEqual([]);
        expect(answer()).toEqual([read]);
        await draw();
        expect(refs()).toEqual(links);
        expect(element.textContent).toBe(text);
        // A second text asks nothing more.
        const second = await render(text);
        expect(second.refs()).toEqual(links);
      });

      it('stays text when nothing has that name', async () => {
        const { element, draw, refs } = await render(unknown);
        expect(answer()).toEqual([read]);
        await draw();
        expect(refs()).toEqual([]);
        expect(element.textContent).toBe(unknown);
      });

      it('stays text when the list fails', async () => {
        const { element, draw, refs } = await render(text);
        http
          .expectOne((request) => request.url.startsWith(list))
          .flush(null, { status: 403, statusText: 'Forbidden' });
        await draw();
        expect(refs()).toEqual([]);
        expect(element.textContent).toBe(text);
      });
    });
  }

  it('reads no list for ordinary prose, and links none of it', async () => {
    const { refs } = await render(
      'A long-running, well-known follow-up: re-read the up-to-date UTF-8 text on the ' +
        'workstation of public nodes, over IPv6 or java-21, in qits; see src/app-config.ts and ' +
        'https://example.test/a-b/ws-proof. The read-only e-mail is by A-Person.',
    );
    expect(refs()).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('excludes ws-<digits> inside URLs, paths, code spans, and ws-0 (qits-6106)', async () => {
    const { element, draw, refs } = await render(
      'Check https://example.test/ws-812, foo/ws-812, `ws-812`, ws-0, and WS-812.',
    );
    expect(answer()).toEqual([`${AGENTS}?state=ACTIVE`]);
    await draw();
    expect(refs()).toEqual(['WS-812 → workspace']);
    expect(element.querySelectorAll('app-workspace-ref button')).toHaveLength(1);
  });

  it('takes a toggle for one only where the text speaks of toggles', async () => {
    const { refs } = await render('desk-dark-mode is on');
    expect(refs()).toEqual([]);
  });

  it('leads @desk to the Desk', async () => {
    const { refs } = await render('ask @desk, not @ops');
    expect(refs()).toEqual(['@desk → /desk']);
  });

  it('reads nothing on the server', async () => {
    TestBed.overrideProvider(PLATFORM_ID, { useValue: 'server' });
    const { refs } = await render('qlana-rr-1 on ws-proof');
    expect(refs()).toEqual([]);
  });
});
