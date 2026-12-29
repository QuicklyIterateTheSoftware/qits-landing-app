import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SelectedProject } from '$core/projects/selected-project';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { resourceStub } from '../../../../testing/resource-stub';
import { testWorkLink } from '../../../../testing/work-link';
import { IssueDescription, issueDescriptionParts } from './issue-description';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('issueDescriptionParts', () => {
  it('splits bare https URLs out of text and strips trailing sentence punctuation', () => {
    expect(
      issueDescriptionParts(
        'Secret PROJECT_QITS_GITHUB_BACKUP refused (401). Replace: qits egress secrets set GITHUB_BACKUP --project qits https://qits.wohlben.eu/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP.',
      ),
    ).toEqual([
      {
        kind: 'text',
        text: 'Secret PROJECT_QITS_GITHUB_BACKUP refused (401). Replace: qits egress secrets set GITHUB_BACKUP --project qits ',
      },
      {
        kind: 'url',
        text: 'https://qits.wohlben.eu/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP',
      },
      { kind: 'text', text: '.' },
    ]);
  });

  it('keeps plain text without URLs as one text part', () => {
    expect(issueDescriptionParts('Retry once qits-5 is released.')).toEqual([
      { kind: 'text', text: 'Retry once qits-5 is released.' },
    ]);
    expect(issueDescriptionParts('')).toEqual([]);
  });
});

describe('IssueDescription', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        testWorkLink,
        {
          provide: SelectedProject,
          useValue: { projects: resourceStub({ entries: [] }) },
        },
        provideQitsWorkBriefs(async () => []),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(projectsClient),
      ],
    });
  });

  it('renders egress secrets page URLs as clickable links alongside work references (qits-5777)', async () => {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(IssueDescription);
    fixture.componentRef.setInput('qualifiedId', 'qits-42');
    fixture.componentRef.setInput('slug', 'qits');
    fixture.detectChanges();
    await settle();

    http.expectOne('/projects/api/work/qits-42').flush({
      qualifiedId: 'qits-42',
      description:
        'See qits-5 and https://qits.wohlben.eu/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP',
    });
    await settle();
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    const link = element.querySelector<HTMLAnchorElement>('a');
    expect(link?.getAttribute('href')).toBe(
      'https://qits.wohlben.eu/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP',
    );
    expect(link?.textContent).toBe(
      'https://qits.wohlben.eu/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP',
    );
    expect(element.querySelector('qits-work-ref')?.textContent?.trim()).toBe('qits-5');
    http.verify();
  });
});
