import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SelectedProject } from '$core/projects/selected-project';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { client as projectsClient } from '../../../api/projects/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import { resourceStub } from '../../../../testing/resource-stub';
import { testWorkLink } from '../../../../testing/work-link';
import { IssueDescription } from './issue-description';

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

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

  async function renderDescription(description: string) {
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(IssueDescription);
    fixture.componentRef.setInput('qualifiedId', 'qits-42');
    fixture.componentRef.setInput('slug', 'qits');
    fixture.detectChanges();
    await settle();

    http.expectOne('/projects/api/work/qits-42').flush({
      qualifiedId: 'qits-42',
      description,
    });
    await settle();
    await fixture.whenStable();
    fixture.detectChanges();
    http.verify();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('renders Markdown links, inline code, and work/text references (qits-6042)', async () => {
    const router = TestBed.inject(Router);
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const { element } = await renderDescription(
      'Open [Agent configuration](/agent-configuration) or run `qits workspaces sign-in --harness claude --renew`. Ask @desk about qits-5.',
    );

    const link = element.querySelector<HTMLAnchorElement>('a[href="/agent-configuration"]');
    expect(link?.textContent).toBe('Agent configuration');
    expect(element.querySelector('code')?.textContent).toBe(
      'qits workspaces sign-in --harness claude --renew',
    );
    expect(element.querySelector('qits-work-ref')?.textContent?.trim()).toBe('qits-5');
    expect(element.querySelector('qits-text-ref a')?.getAttribute('href')).toBe('/desk');

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link!.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(navigateByUrl).toHaveBeenCalledWith('/agent-configuration');
  });

  it('keeps bare https URLs clickable via GFM autolinks alongside work references (qits-5777)', async () => {
    const { element } = await renderDescription(
      'See qits-5 and https://qits.wohlben.eu/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP.',
    );

    const link = element.querySelector<HTMLAnchorElement>('a[href^="https://"]');
    expect(link?.getAttribute('href')).toBe(
      'https://qits.wohlben.eu/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP',
    );
    expect(link?.textContent).toBe(
      'https://qits.wohlben.eu/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP',
    );
    expect(element.querySelector('qits-work-ref')?.textContent?.trim()).toBe('qits-5');
  });
});
