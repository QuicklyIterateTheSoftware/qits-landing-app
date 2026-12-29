import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { SelectedProject } from '$core/projects/selected-project';
import { ProjectNotFoundPage } from '../../../routes/projects/[slug]/project-not-found.page';
import { NewWorkItem } from '$patterns/work/new-work-item/new-work-item';
import { ProjectFilter } from './project-filter';

@Component({
  imports: [ProjectFilter, NewWorkItem],
  template: `<app-project-filter /><app-new-work-item />`,
})
class Head {}

/** The filter and the create button of a list's head, which both follow the address alone. */
describe('ProjectFilter and NewWorkItem', () => {
  beforeEach(() => {
    const url = signal('/');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'work', children: [{ path: 'archive', component: Head }] },
          { path: 'projects/:slug/work/create', children: [] },
          { path: 'projects/:slug/**', component: ProjectNotFoundPage },
        ]),
        {
          provide: SelectedProject,
          useValue: {
            url,
            listState: signal('loaded'),
            listed: signal([
              { slug: 'shop', name: 'A shop' },
              { slug: 'qits', name: 'qits' },
              { slug: 'nodes', name: 'Nodes' },
            ]),
          },
        },
      ],
    });
    const router = TestBed.inject(Router);
    router.events.subscribe((event) => {
      if (event instanceof NavigationEnd) url.set(event.urlAfterRedirects);
    });
  });

  async function open(address: string) {
    const harness = await RouterTestingHarness.create(address);
    const element = harness.fixture.nativeElement as HTMLElement;
    const settled = async () => {
      await harness.fixture.whenStable();
      harness.fixture.detectChanges();
    };
    await settled();
    return {
      harness,
      element,
      settled,
      url: () => TestBed.inject(Router).url,
      chosen: () => element.querySelector('[data-chosen-projects]')?.textContent?.trim(),
      box: (slug: string) =>
        element.querySelector<HTMLInputElement>(`app-project-filter input[value=${slug}]`)!,
      create: () =>
        [...element.querySelectorAll('app-new-work-item a')].map((a) => [
          a.textContent?.trim(),
          a.getAttribute('href'),
        ]),
    };
  }

  it('shows all projects, and writes each choice to the address, in slug order beside the rest', async () => {
    const { url, chosen, box, settled, element } = await open('/work/archive?q=edge');
    expect(chosen()).toBe('All projects');
    box('qits').click();
    await settled();
    expect(url()).toBe('/work/archive?q=edge&project=qits');
    box('nodes').click();
    await settled();
    expect(url()).toBe('/work/archive?q=edge&project=nodes&project=qits');
    expect(chosen()).toBe('Nodes, qits');
    expect(box('shop').checked).toBe(false);
    box('qits').click();
    await settled();
    expect(url()).toBe('/work/archive?q=edge&project=nodes');
    element.querySelector<HTMLButtonElement>('app-project-filter button[aria-pressed]')!.click();
    await settled();
    expect(url()).toBe('/work/archive?q=edge');
    expect(chosen()).toBe('All projects');
  });

  it('names a slug no project has, and takes it out alone', async () => {
    const { url, element, settled } = await open('/work/archive?project=nowhere&project=qits');
    const note = element.querySelector('[role=status]')!;
    expect(note.textContent).toContain('There is no project “nowhere”.');
    note.querySelector('button')!.click();
    await settled();
    expect(url()).toBe('/work/archive?project=qits');
    expect(element.querySelector('[role=status]')).toBeNull();
  });

  it('creates in the one chosen project, and asks which otherwise, the chosen ones first', async () => {
    const to = (name: string, slug: string) => [name, `/projects/${slug}/work/create`];
    const { create, harness, settled } = await open('/work/archive?project=nodes');
    expect(create()).toEqual([to('New work item', 'nodes')]);
    await harness.navigateByUrl('/work/archive');
    await settled();
    expect(create()).toEqual([to('A shop', 'shop'), to('Nodes', 'nodes'), to('qits', 'qits')]);
    await harness.navigateByUrl('/work/archive?project=qits&project=nodes');
    await settled();
    expect(create()).toEqual([to('Nodes', 'nodes'), to('qits', 'qits'), to('A shop', 'shop')]);
  });

  it('says that an old address does not exist, names it, and links to both sections', async () => {
    const { element, url } = await open('/projects/qits/work/detail/qits-1?tab=x');
    expect(url()).toBe('/projects/qits/work/detail/qits-1?tab=x');
    expect(element.querySelector('h1')?.textContent?.trim()).toBe('This page does not exist');
    expect(element.querySelector('code')?.textContent).toBe('/projects/qits/work/detail/qits-1');
    expect([...element.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/work',
      '/releases',
    ]);
  });
});
