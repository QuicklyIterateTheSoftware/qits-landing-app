import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { QITS_SIGN_IN, QitsBearerFetch } from '@qits/angular';
import { SelectedProject } from '$core/projects/selected-project';
import { provideQitsWorkBriefs, type QitsWorkBrief } from '$core/work/work-briefs';
import { Markdown } from './markdown';
import { resourceStub } from '../../../../testing/resource-stub';
import { testWorkLink } from '../../../../testing/work-link';

@Component({
  imports: [Markdown],
  template: `<ui-markdown [text]="text()" [resolveUrl]="resolve" [workProject]="project()" />`,
})
class Host {
  readonly text = signal('');
  readonly project = signal<string | undefined>(undefined);
  readonly resolve = (url: string) => (url.startsWith('/') ? `https://example.test${url}` : url);
}

/** Renders `text` and waits for the parser. */
async function rendered(text: string, project?: string) {
  return (await renderedFixture(text, project)).nativeElement as HTMLElement;
}

async function renderedFixture(text: string, project?: string) {
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.text.set(text);
  fixture.componentInstance.project.set(project);
  fixture.detectChanges();
  await fixture.whenStable();
  // The parser loads on first use; let the import settle.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

describe('Markdown', () => {
  it('renders headings, lists, emphasis, code and tables', async () => {
    const element = await rendered(
      '## Why\n- **one**\n- two\n\n```\ncode\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n',
    );
    expect(element.querySelector('h2')?.textContent).toBe('Why');
    expect([...element.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['one', 'two']);
    expect(element.querySelector('strong')?.textContent).toBe('one');
    expect(element.querySelector('pre code')?.textContent).toContain('code');
    expect(element.querySelectorAll('td')).toHaveLength(2);
  });

  it('rewrites image addresses with resolveUrl', async () => {
    const element = await rendered('![Flow](/epics/e/dossier-assets/a/content)');
    const img = element.querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://example.test/epics/e/dossier-assets/a/content');
    expect(img?.getAttribute('alt')).toBe('Flow');
  });

  it('strips scripts, event handlers and javascript: links', async () => {
    const element = await rendered(
      'Hi <script>alert(1)</script><img src="x" onerror="alert(2)"> [link](javascript:alert(3))',
    );
    expect(element.querySelector('script')).toBeNull();
    expect(element.querySelector('img')?.getAttribute('onerror')).toBeNull();
    // Angular's sanitiser prefixes an unsafe URL, so the browser never runs it.
    expect(element.querySelector('a')?.getAttribute('href')).toMatch(/^unsafe:/);
  });

  it('renders nothing for empty text', async () => {
    const element = await rendered('');
    expect(element.textContent?.trim()).toBe('');
  });

  describe('with work ids (qits-1898)', () => {
    const TEXT = 'Follows qits-12, see `qits-14` and [qits-15](https://example.test/x).';
    const source = vi.fn(
      async (_project: string, ids: readonly string[]): Promise<QitsWorkBrief[]> =>
        ids.map((id) => ({
          id,
          qualifiedId: id,
          archetype: '',
          status: 'REFINED',
          title: `The title of ${id}`,
          updatedAt: '2026-01-01T00:00:00Z',
        })),
    );

    beforeEach(() => {
      source.mockClear();
      TestBed.configureTestingModule({
        providers: [
          testWorkLink,
          provideQitsWorkBriefs(source),
          {
            provide: SelectedProject,
            useValue: {
              projects: resourceStub({ entries: [{ project: { slug: 'nodes', name: 'Nodes' } }] }),
            },
          },
        ],
      });
    });

    const container = (element: HTMLElement) => element.querySelectorAll('div')[0];

    it('without workProject, leaves the HTML exactly as rendered and asks for no brief', async () => {
      const element = await rendered(TEXT);
      expect(container(element).innerHTML).toBe(
        '<p>Follows qits-12, see <code>qits-14</code> and ' +
          '<a href="https://example.test/x">qits-15</a>.</p>\n',
      );
      expect(element.querySelector('qits-work-ref')).toBeNull();
      expect(source).not.toHaveBeenCalled();
    });

    it("with workProject, draws the project's ids as references, in code too, not in a link", async () => {
      const element = await rendered(TEXT, 'qits');
      const refs = [...element.querySelectorAll('qits-work-ref')];
      expect(refs.map((ref) => ref.querySelector('.qits-work-ref')?.textContent?.trim())).toEqual([
        'qits-12',
        'qits-14',
      ]);
      expect(refs[1].parentElement?.tagName).toBe('CODE');
      expect(element.querySelector('a[href="https://example.test/x"]')?.textContent).toBe(
        'qits-15',
      );
      expect(source.mock.calls).toEqual([['qits', ['qits-12', 'qits-14']]]);
    });

    it('leaves an id of no project as text', async () => {
      const element = await rendered(TEXT, 'billing');
      expect(element.querySelector('qits-work-ref')).toBeNull();
    });

    it("draws another project's id as a reference into that project (qits-5272)", async () => {
      await rendered('nodes-4 and other-5, after `nodes-6`', 'qits');
      expect(source.mock.calls).toEqual([['nodes', ['nodes-4', 'nodes-6']]]);
    });

    it('links the other references outside code, and restores the text without a project', async () => {
      const text =
        'Ask @desk about nodes-i-1 and qits-i-12, not @ops.\n\n`@desk nodes-i-2 qits-i-13`\n\n```\n@desk nodes-i-3\n```\n\n[nodes-i-4](https://example.test/x)';
      const fixture = await renderedFixture(text, 'qits');
      const element = fixture.nativeElement as HTMLElement;
      const refs = [...element.querySelectorAll('qits-text-ref')];
      expect(refs.map((ref) => ref.textContent?.trim())).toEqual([
        '@desk',
        'nodes-i-1',
        'qits-i-12',
        '@ops',
      ]);
      expect(refs.map((ref) => ref.querySelector('a')?.getAttribute('href'))).toEqual([
        '/projects/qits/desk',
        '/projects/nodes/ideas/detail/nodes-i-1',
        '/projects/qits/ideas/detail/qits-i-12',
        undefined,
      ]);
      expect(source).not.toHaveBeenCalled();

      fixture.componentInstance.project.set(undefined);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(element.querySelector('qits-text-ref')).toBeNull();
      expect(container(element).querySelector('p')?.innerHTML).toBe(
        'Ask @desk about nodes-i-1 and qits-i-12, not @ops.',
      );
    });
  });

  describe('with the bearer sign-in', () => {
    const fetchObjectUrl = vi.fn(async (url: string) => `blob:${url}`);
    const revoke = vi.fn();
    const original = URL.revokeObjectURL;

    beforeEach(() => {
      fetchObjectUrl.mockClear();
      revoke.mockClear();
      URL.revokeObjectURL = revoke;
      TestBed.configureTestingModule({
        providers: [
          { provide: QitsBearerFetch, useValue: { fetchObjectUrl } },
          {
            provide: QITS_SIGN_IN,
            useValue: { clientId: 'c', platformDomain: 'example.test', idpOrigin: '' },
          },
        ],
      });
    });

    afterEach(() => (URL.revokeObjectURL = original));

    it('fetches a platform image with the bearer, shows its object URL and revokes it at the end', async () => {
      const fixture = await renderedFixture(
        '![Flow](/epics/e/dossier-assets/a/content) ![Again](/epics/e/dossier-assets/a/content)',
      );
      await fixture.whenStable();
      fixture.detectChanges();
      const url = 'https://example.test/epics/e/dossier-assets/a/content';
      expect(fetchObjectUrl.mock.calls).toEqual([[url]]);
      const images = [...(fixture.nativeElement as HTMLElement).querySelectorAll('img')];
      expect(images.map((img) => img.getAttribute('src'))).toEqual([`blob:${url}`, `blob:${url}`]);
      fixture.destroy();
      expect(revoke).toHaveBeenCalledWith(`blob:${url}`);
    });

    it('leaves an image elsewhere as it is', async () => {
      const element = await rendered('![Elsewhere](https://images.example.org/a.png)');
      expect(fetchObjectUrl).not.toHaveBeenCalled();
      expect(element.querySelector('img')?.getAttribute('src')).toBe(
        'https://images.example.org/a.png',
      );
    });
  });
});
