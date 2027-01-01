import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SelectedProject } from '$core/projects/selected-project';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { client as githostClient } from '../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../api/githost/client/client.gen';
import { client as workspacesClient } from '../../../api/workspaces/client.gen';
import { resourceStub } from '../../../../testing/resource-stub';
import { testWorkLink } from '../../../../testing/work-link';
import { qitsLinkWorkIds, QitsWorkRefs } from './work-refs';

const IDEA = 'idea:0192f3a4-1b2c-7d3e-8f40-5a6b7c8d9e0f';

const listOf = (...slugs: string[]) => ({
  entries: slugs.map((slug) => ({ project: { slug, name: slug } })),
});

@Component({
  imports: [QitsWorkRefs],
  template: `<div [qitsWorkRefs]="'qits'" [qitsWorkRefsHtml]="html" [innerHTML]="html"></div>`,
})
class Rendered {
  readonly html = '<p>nodes-4 after qits-1, not other-2</p>';
}

describe('qitsLinkWorkIds', () => {
  let projects: ReturnType<typeof resourceStub<ReturnType<typeof listOf>>>;

  beforeEach(() => {
    projects = resourceStub(listOf('qits', 'nodes'));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(githostClient),
        provideHeyApiClient(workspacesClient),
        testWorkLink,
        provideQitsWorkBriefs(async () => []),
        { provide: SelectedProject, useValue: { projects } },
      ],
    });
  });

  function link(html: string, project?: string) {
    const root = document.createElement('div');
    root.innerHTML = html;
    const undo = qitsLinkWorkIds(root, project, TestBed.inject(Injector));
    const drawn = (selector: string) =>
      [...root.querySelectorAll(selector)].map((element) => element.textContent?.trim());
    return { root, undo, drawn };
  }

  const PROSE = `<p>See qits-1, nodes-3, ${IDEA}, nodes-i-7, x-i-7, <b>@desk</b> and @ops; UTF-8.</p>`;

  it('draws every kind, and undo puts the very text back', () => {
    const { root, undo, drawn } = link(PROSE, 'qits');
    expect(drawn('qits-work-ref')).toEqual(['qits-1', 'nodes-3']);
    expect(drawn('qits-text-ref a')).toEqual([IDEA, 'nodes-i-7', '@desk']);
    expect(drawn('qits-text-ref .font-semibold')).toEqual(['@ops']);
    undo();
    expect(root.innerHTML).toBe(PROSE);
    // One text node each side of the <b>, as before.
    expect(root.querySelector('p')!.childNodes).toHaveLength(3);
    undo();
    expect(root.innerHTML).toBe(PROSE);
  });

  it('draws only work ids in code, and nothing in a link', () => {
    const { drawn } = link(
      `<p><code>qits-1 nodes-i-7 @desk</code> <a href="#x">qits-3 nodes-i-4 @desk</a></p>` +
        `<pre><code><span>qits-5 ${IDEA} @ops</span></code></pre><pre>qits-6 @desk</pre>`,
      'qits',
    );
    expect(drawn('qits-work-ref')).toEqual(['qits-1', 'qits-5', 'qits-6']);
    expect(drawn('qits-text-ref')).toEqual([]);
  });

  it('leaves everything alone without a project', () => {
    const { root } = link(PROSE);
    expect(root.innerHTML).toBe(PROSE);
  });

  it('draws a text again when the project list arrives (qits-5272)', () => {
    projects.set(undefined);
    const fixture = TestBed.createComponent(Rendered);
    const element = fixture.nativeElement as HTMLElement;
    const drawn = () => {
      fixture.detectChanges();
      return [...element.querySelectorAll('qits-work-ref')].map((ref) => ref.textContent?.trim());
    };
    expect(drawn()).toEqual(['qits-1']);
    projects.set(listOf('nodes'));
    expect(drawn()).toEqual(['nodes-4', 'qits-1']);
    expect(element.textContent).toBe('nodes-4 after qits-1, not other-2');
  });

  it('mounts <app-workspace-ref> for prose ws-<digits> only, leaves code/links untouched, and restores on undo (qits-6106)', async () => {
    const http = TestBed.inject(HttpTestingController);
    const html = '<p>Open ws-812, not <code>ws-812</code> or <a href="#x">ws-812</a>.</p>';
    const first = link(html, 'qits');
    first.undo();
    await new Promise((resolve) => setTimeout(resolve));
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [{ agentId: 'a-1', workspaceRowId: 812 }],
    });
    await new Promise((resolve) => setTimeout(resolve));

    const { root, undo, drawn } = link(html, 'qits');
    expect(drawn('app-workspace-ref button')).toEqual(['ws-812']);
    expect(root.querySelector('code app-workspace-ref')).toBeNull();
    expect(root.querySelector('a app-workspace-ref')).toBeNull();
    undo();
    expect(root.innerHTML).toBe(html);
    http.verify();
  });

  it('draws release requests as <qits-rr-ref> outside code and links, and restores text on undo', async () => {
    const http = TestBed.inject(HttpTestingController);
    const html =
      '<p>Ship qlaka-rr-32, skip <code>qlaka-rr-32</code> and <a href="#x">qlaka-rr-32</a>.</p>';
    const first = link(html, 'qits');
    await new Promise((resolve) => setTimeout(resolve));
    http.expectOne('/githost/api/repository-records').flush({
      repositories: [
        { projectSlug: 'qits', name: 'qits-landing-app', shortSlug: 'qlaka', names: [] },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve));
    first.undo();

    const { root, undo, drawn } = link(html, 'qits');
    expect(drawn('qits-rr-ref')).toEqual(['qlaka-rr-32']);
    expect(root.querySelector('code qits-rr-ref')).toBeNull();
    expect(root.querySelector('a qits-rr-ref')).toBeNull();
    // Rendering <qits-rr-ref> makes zero eager release-request fetches.
    http.verify();
    undo();
    expect(root.innerHTML).toBe(html);
  });

  it('mounts <app-agent-name [lazy]="true"> for prose active agents only, skips code/links, fires zero eager agent fetches, and restores on undo (qits-6103)', async () => {
    const http = TestBed.inject(HttpTestingController);
    const html =
      '<p>Ask adhoc-amber-newt or worker-40, not <code>worker-40</code> or <a href="#x">adhoc-amber-newt</a>.</p>';
    const first = link(html, 'qits');
    first.undo();
    await new Promise((resolve) => setTimeout(resolve));
    http.expectOne('/workspaces/api/agents?state=ACTIVE').flush({
      agents: [
        { agentId: 'a-2', name: 'adhoc-amber-newt', workspaceRowId: 813 },
        { agentId: 'a-40', name: 'worker-40', workspaceRowId: 814 },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve));

    const { root, undo, drawn } = link(html, 'qits');
    expect(drawn('app-agent-name button')).toEqual(['adhoc-amber-newt', 'worker-40']);
    expect(root.querySelector('code app-agent-name')).toBeNull();
    expect(root.querySelector('a app-agent-name')).toBeNull();
    http.verify();
    undo();
    expect(root.innerHTML).toBe(html);
  });
});
