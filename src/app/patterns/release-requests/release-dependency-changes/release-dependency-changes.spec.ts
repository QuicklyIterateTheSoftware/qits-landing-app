import { Component, input } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { qitsResource } from '@qits/angular';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { RELEASE_DEPENDENCY_CHANGES } from '$core/release-requests/changes.operations';
import type { ReleaseDependencyChanges } from '$core/release-requests/changes.consumes';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { ReleaseDependencyChangesView } from './release-dependency-changes';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/**
 * The dependency changes of one manifest (qits-2913), on qits-release's golden master "a release
 * request carrying a dependency bump": `package.json` moves `@qits/ui-components`, of which it
 * records no upstream.
 */
const STATE = 'a release request carrying a dependency bump';
const OP = 'listReleaseRequestDependencyChanges';
const { params } = releaseGoldenMasters.operation(STATE, OP);
const URL = `/release/api/repositories/${params['repoId']}/release-requests/${params['requestId']}/dependency-changes`;
const recorded = () => releaseGoldenMasters.body<ReleaseDependencyChanges>(STATE, OP);

/** The recording, its dependency released by a repository of the platform, two versions apart. */
const upstream = (): ReleaseDependencyChanges => ({
  ...recorded(),
  dependencies: recorded().dependencies.map((dependency) => ({
    ...dependency,
    upstreamRepository: 'qits-ui-components',
    versions: ['2026.1205.80000', '2026.1209.120000'],
  })),
});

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
    path: { repoId: params['repoId'], requestId: params['requestId'] },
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
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(path: string, answer = recorded()) {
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

  it('shows a moved dependency, its upstream and the versions in between, as text', async () => {
    const { element } = await render('package.json', upstream());
    const dependencies = element.querySelectorAll('[data-dependency]');
    expect(dependencies.length).toBe(1);
    expect(text(dependencies[0].querySelector('p'))).toBe(
      '@qits/ui-components 2026.1201.90000 → 2026.1209.120000 from qits-ui-components',
    );
    expect([...element.querySelectorAll('[data-release]')].map(text)).toEqual([
      '2026.1205.80000',
      '2026.1209.120000',
    ]);
    expect(element.querySelector('a')).toBeNull();
    expect(element.textContent).not.toContain('tickets');
  });

  it('shows a dependency without an upstream with its two versions only', async () => {
    const { element } = await render('package.json');
    const dependencies = element.querySelectorAll('[data-dependency]');
    expect(dependencies.length).toBe(1);
    expect(text(dependencies[0])).toBe('@qits/ui-components 2026.1201.90000 → 2026.1209.120000');
    expect(element.querySelector('[data-release]')).toBeNull();
  });

  it('asks for the text diff', async () => {
    const { fixture, element } = await render('package.json');
    const button = [...element.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Show the text diff',
    )!;
    button.click();
    expect(fixture.componentInstance.diffAsked).toBe(1);
  });
});
