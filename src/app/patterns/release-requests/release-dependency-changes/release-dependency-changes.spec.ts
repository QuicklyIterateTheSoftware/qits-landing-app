import { Component, input } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { qitsResource } from '@qits/angular';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { RELEASE_DEPENDENCY_CHANGES } from '$core/release-requests/changes.operations';
import { goldenMaster, projectsGoldenMasters } from '../../../../testing/golden-masters';
import { ReleaseDependencyChangesView } from './release-dependency-changes';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/**
 * The dependency changes of one manifest (qits-2913), on qits-projects' golden master "a release
 * request whose fold carries a dependency bump": `service/pom.xml` moves `contract-javalib` across
 * two upstream releases (the first naming a ticket of a known project, the second a ticket of a
 * retired one: no title, no project), and the root `pom.xml` moves the external Quarkus BOM.
 */
const STATE = 'a release request whose fold carries a dependency bump';
const OP = 'listReleaseRequestDependencyChanges';
const { params } = projectsGoldenMasters.operation(STATE, OP);
const URL = `/projects/api/repositories/${params['repositoryId']}/release-requests/${params['requestId']}/dependency-changes`;

/** The tab's side: the read, and the view of the manifest at `path`. */
@Component({
  imports: [ReleaseDependencyChangesView],
  template: `<app-release-dependency-changes
    [read]="read"
    [path]="path()"
    (showDiff)="diffAsked = diffAsked + 1"
  />`,
})
class Tab {
  readonly path = input.required<string>();
  diffAsked = 0;
  readonly read = qitsResource(RELEASE_DEPENDENCY_CHANGES, () => ({
    path: { repoId: params['repositoryId'], requestId: params['requestId'] },
  }));
}

describe('ReleaseDependencyChangesView', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(path: string, answer: object = goldenMaster(STATE, OP)) {
    const fixture = TestBed.createComponent(Tab);
    fixture.componentRef.setInput('path', path);
    fixture.detectChanges();
    TestBed.tick();
    await settle();
    http.expectOne(URL).flush(answer);
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    return { fixture, element };
  }

  /**
   * The words of `node`, one space between its text nodes: the template drops the whitespace
   * between elements, which only the layout's gaps separate.
   */
  function text(node: Element | null | undefined): string {
    if (!node) return '';
    const words: string[] = [];
    const walker = node.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let at = walker.nextNode(); at; at = walker.nextNode()) {
      const word = at.textContent?.replace(/\s+/g, ' ').trim();
      if (word) words.push(word);
    }
    return words.join(' ');
  }

  it('shows a moved dependency, its upstream and each release in between', async () => {
    const { element } = await render('service/pom.xml');
    const dependencies = element.querySelectorAll('[data-dependency]');
    expect(dependencies.length).toBe(1);
    expect(text(dependencies[0].querySelector('p'))).toBe(
      'eu.wohlben.qits:contract-javalib 2026.101.90000 → 2026.101.95000 from contract-javalib',
    );
    const releases = [...element.querySelectorAll('[data-release]')];
    expect(releases.map((release) => release.querySelector('span')?.textContent?.trim())).toEqual([
      '2026.101.93000',
      '2026.101.95000',
    ]);
  });

  it('links each release request and ticket into its project', async () => {
    const { element } = await render('service/pom.xml');
    const [first] = element.querySelectorAll('[data-release]');
    const links = [...first.querySelectorAll('a')];
    expect(links.map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([
      [
        'contract-javalib-rr-4',
        '/projects/contract-00000001/releases/requests/contract-javalib-rr-4',
      ],
      ['contract-00000001-1', '/projects/contract-00000001/work/detail/contract-00000001-1'],
    ]);
    expect(links.map((a) => a.getAttribute('data-qits-outcome'))).toEqual([
      'open-dependency-release-request:request',
      'open-dependency-ticket:ticket',
    ]);
    expect(text(first.querySelector('[data-ticket]'))).toBe(
      'contract-00000001-1 Round totals half to even',
    );
  });

  it('shows a ticket of no known project as text, without a title', async () => {
    const { element } = await render('service/pom.xml');
    const second = element.querySelectorAll('[data-release]')[1];
    const ticket = second.querySelector('[data-ticket]')!;
    expect(ticket.querySelector('a')).toBeNull();
    expect(text(ticket)).toBe('retired-7');
  });

  it('shows a release request of no known project as text', async () => {
    // The recording, its first release's request in no project qits-projects knows.
    const answer = goldenMaster(STATE, OP);
    answer.dependencies[0].versions[0].releaseRequestProjectSlug = null;
    const { element } = await render('service/pom.xml', answer);
    const first = element.querySelectorAll('[data-release]')[0];
    expect(first.querySelectorAll('a').length).toBe(1);
    expect(first.querySelector('a')?.textContent?.trim()).toBe('contract-00000001-1');
    expect(first.textContent).toContain('contract-javalib-rr-4');
  });

  it('says so when a release’s tickets could not be read', async () => {
    // The recording, its first release's changelog unread.
    const answer = goldenMaster(STATE, OP);
    answer.dependencies[0].versions[0].ticketsRead = false;
    answer.dependencies[0].versions[0].tickets = [];
    const { element } = await render('service/pom.xml', answer);
    const first = element.querySelectorAll('[data-release]')[0];
    expect(first.textContent).toContain('tickets could not be read');
    expect(first.querySelector('[data-ticket]')).toBeNull();
  });

  it('shows an external dependency with its two versions only', async () => {
    const { element } = await render('pom.xml');
    const dependencies = element.querySelectorAll('[data-dependency]');
    expect(dependencies.length).toBe(1);
    expect(text(dependencies[0])).toBe('io.quarkus.platform:quarkus-bom 3.40.0 → 3.40.1');
    expect(element.querySelector('[data-release]')).toBeNull();
    expect(element.querySelector('a')).toBeNull();
  });

  it('asks for the text diff', async () => {
    const { fixture, element } = await render('pom.xml');
    const button = [...element.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Show the text diff',
    )!;
    button.click();
    expect(fixture.componentInstance.diffAsked).toBe(1);
  });
});
