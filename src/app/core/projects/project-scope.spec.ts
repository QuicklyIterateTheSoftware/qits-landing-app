import { PLATFORM_ID, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { LoadState } from '$ui/components/spinner/spinner';
import { placeOf, ProjectScope } from './project-scope';
import { SelectedProject } from './selected-project';

describe('placeOf', () => {
  it('reads the chosen projects of a list, each once and in slug order', () => {
    expect(
      placeOf('/work/acceptance?project=qits&q=x&project=nodes&project=qits&project='),
    ).toEqual({ kind: 'list', section: 'work', chosen: ['nodes', 'qits'] });
    expect(placeOf('/releases/requests')).toEqual({
      kind: 'list',
      section: 'releases',
      chosen: [],
    });
  });

  it('tells an item’s project by its id, and a request’s or a build’s not at all', () => {
    expect(placeOf('/work/detail/nodes-32?tab=x')).toEqual({
      kind: 'detail',
      section: 'work',
      own: 'nodes',
    });
    expect(placeOf('/work/ideas/detail/nodes-i-32')).toEqual({
      kind: 'detail',
      section: 'work',
      own: 'nodes',
    });
    expect(placeOf('/work/ideas/detail/nodes-i-32/edit')).toEqual({
      kind: 'detail',
      section: 'work',
      own: 'nodes',
    });
    expect(placeOf('/work/ideas?project=nodes')).toEqual({
      kind: 'list',
      section: 'work',
      chosen: ['nodes'],
    });
    expect(placeOf('/releases/requests/nctrl-rr-7')).toEqual({
      kind: 'detail',
      section: 'releases',
      own: undefined,
    });
    expect(placeOf('/releases/builds/42')).toMatchObject({ kind: 'detail', own: undefined });
  });

  it('keeps a project’s own pages to that project, and is nowhere on the others', () => {
    expect(placeOf('/projects/qits/work/create')).toEqual({ kind: 'project', slug: 'qits' });
    expect(placeOf('/agents')).toEqual({ kind: 'elsewhere' });
    expect(placeOf('/workers')).toEqual({ kind: 'elsewhere' });
  });
});

describe('ProjectScope', () => {
  const url = signal('/work');
  const listState = signal<LoadState>('loaded');

  beforeEach(() => {
    url.set('/work');
    listState.set('loaded');
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        {
          provide: SelectedProject,
          useValue: {
            url,
            listState,
            listed: signal([{ slug: 'nodes' }, { slug: 'qits' }, { slug: 'shop' }]),
          },
        },
      ],
    });
  });
  const at = (address: string) => {
    url.set(address);
    const scope = TestBed.inject(ProjectScope);
    return { asked: scope.asked(), project: scope.query().project, shows: scope.showsProject() };
  };

  it('asks for all projects with none chosen, before the list of projects is read', () => {
    listState.set('loading');
    expect(at('/work/schedule')).toEqual({ asked: [], project: null, shows: true });
  });

  it('asks for the chosen ones, and names each row’s project unless exactly one is chosen', () => {
    expect(at('/work?project=qits')).toEqual({
      asked: ['qits'],
      project: ['qits'],
      shows: false,
    });
    expect(at('/releases/requests?project=qits&project=nodes')).toEqual({
      asked: ['nodes', 'qits'],
      project: ['nodes', 'qits'],
      shows: true,
    });
  });

  it('asks for nothing with an unknown slug, not for all, and says which', () => {
    expect(at('/work?project=qits&project=nowhere').asked).toBeUndefined();
    const scope = TestBed.inject(ProjectScope);
    expect(scope.unknown()).toEqual(['nowhere']);
    expect(scope.state()).toBe('error');
  });

  it('keeps what the list showed on an item opened from it, so going back reads nothing', () => {
    const two = at('/work?project=qits&project=nodes').asked;
    expect(at('/work/detail/nodes-32')).toEqual({
      asked: two,
      project: ['nodes', 'qits'],
      shows: true,
    });
    expect(TestBed.inject(ProjectScope).asked()).toBe(two);
    // The next item, opened from the first, is still of that list.
    expect(at('/work/detail/qits-1').asked).toBe(two);
    // An idea detail and its edit opened from /work/ideas keep the filter too (qits-6072).
    const ideasTwo = at('/work/ideas?project=qits&project=nodes').asked;
    expect(at('/work/ideas/detail/nodes-i-1')).toEqual({
      asked: ideasTwo,
      project: ['nodes', 'qits'],
      shows: true,
    });
    expect(at('/work/ideas/detail/nodes-i-1/edit')).toEqual({
      asked: ideasTwo,
      project: ['nodes', 'qits'],
      shows: true,
    });
  });

  it('reads the item’s own project when the list did not have it, or there was no list', () => {
    expect(at('/work/detail/shop-1')).toMatchObject({ asked: ['shop'], project: null });
    at('/work?project=qits');
    // The way back to the list keeps the choice.
    expect(at('/work/detail/shop-1')).toMatchObject({ asked: ['shop'], project: ['qits'] });
  });

  it('is the one project on its own pages, and none elsewhere', () => {
    expect(at('/projects/shop/components')).toMatchObject({ asked: ['shop'], project: null });
    expect(at('/agents')).toMatchObject({ asked: undefined, project: null });
  });
});
