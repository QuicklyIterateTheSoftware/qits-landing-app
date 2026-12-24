import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SelectedProject } from '$core/projects/selected-project';
import { client as githostClient } from '../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../api/githost/client/client.gen';
import { ComponentSearch, matchRepositories, SEARCH_MATCHES } from './component-search';

describe('matchRepositories', () => {
  const repositories = [
    { id: '1', name: 'qits-artifacts-service' },
    { id: '2', name: 'qits-ci-service' },
    { id: '3', name: 'qits-Artifacts-cli' },
  ];

  it('lists the repositories whose name holds the text, ignoring case, in their order', () => {
    expect(matchRepositories(repositories, 'ARTI').map((r) => r.id)).toEqual(['1', '3']);
  });

  it('lists none for an empty text', () => {
    expect(matchRepositories(repositories, '  ')).toEqual([]);
  });

  it('lists at most SEARCH_MATCHES', () => {
    const many = Array.from({ length: SEARCH_MATCHES + 5 }, (_, i) => ({
      id: `${i}`,
      name: `r${i}`,
    }));
    expect(matchRepositories(many, 'r')).toHaveLength(SEARCH_MATCHES);
  });
});

describe('ComponentSearch', () => {
  /** The generated client builds its request after a few awaits; let them run. */
  const settle = async () => {
    for (let i = 0; i < 3; i++) {
      TestBed.tick();
      await new Promise((resolve) => setTimeout(resolve));
    }
  };

  it.each([
    ['No component matches.', 200, { entries: [] }],
    ['The components could not be read.', 500, null],
  ])('says "%s" only once the read is answered %i (qits-5076)', async (text, status, body) => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(githostClient),
        {
          provide: SelectedProject,
          useValue: { project: signal({ id: 'p1', slug: 'qits' }), slug: signal('qits') },
        },
      ],
    });
    const fixture = TestBed.createComponent(ComponentSearch);
    const element = fixture.nativeElement as HTMLElement;
    const said = () => element.querySelector('[data-no-match]')?.textContent?.trim();
    fixture.detectChanges();
    const input = element.querySelector('input')!;
    input.value = 'ci';
    input.dispatchEvent(new Event('input'));
    await settle();
    fixture.detectChanges();
    expect(said()).toBe('Reading the components…');

    TestBed.inject(HttpTestingController)
      .expectOne('/githost/api/projects/qits/repositories')
      .flush(body, { status, statusText: 'answered' });
    await settle();
    fixture.detectChanges();
    expect(said()).toBe(text);
  });
});
