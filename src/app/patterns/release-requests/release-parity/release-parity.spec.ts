import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import { releaseGoldenMasters } from '../../../../testing/golden-masters';
import { releaseRequest } from '../../../../testing/release-request';
import { ReleaseParity } from './release-parity';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

/**
 * The Reports tab (qits-3721), answered with qits-release-service's "a project whose mirrored apps
 * released parity reports" (3 unmatched, 2 ignored, one added, one closed) and "a release request
 * whose fold has no parity report" (`parity: null`), for its recorded request with a green build.
 */
const REPORTS = 'a project whose mirrored apps released parity reports';
const NO_REPORT = 'a release request whose fold has no parity report';
const request = releaseRequest();
const URL = releaseUrl(request, '/reports');

describe('ReleaseParity', () => {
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

  async function render(state: string): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(ReleaseParity);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('slug', 'qits');
    fixture.detectChanges();
    await settle();
    http.expectOne(URL).flush(releaseGoldenMasters.body(state, 'getReleaseRequestReports'));
    await settle();
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const text = (element: Element | null | undefined) =>
    element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('says the counts against main, the delta and every entry with who added it', async () => {
    const element = await render(REPORTS);
    expect(text(element.querySelector('[data-parity-summary]'))).toBe(
      'contract-suite-app against contract-suite-cli at release 2026.1208.170000: 3 unmatched, 2 ignored (main 2026.1209.104500: 3 unmatched)',
    );
    const entries = [...element.querySelectorAll('[data-parity-entry]')];
    // One added, one closed, five in all.
    expect(entries).toHaveLength(7);
    expect(text(entries[0])).toContain('qits-release-service getReleaseRequestReports');
    expect(text(entries[1])).toContain('now matched');
    const trigger = entries[0].querySelector<HTMLButtonElement>(
      'qits-work-ref button.qits-work-ref',
    )!;
    expect(trigger.textContent).toBe('qits-3721');
    trigger.click();
    TestBed.tick();
    const ticket = entries[0].querySelector<HTMLAnchorElement>(
      'qits-work-ref a.qits-work-ref-link',
    );
    expect(ticket?.getAttribute('href')).toBe('/work/detail/qits-3721');
    // Unmatched first, then ignored with its reason.
    expect(text(entries[6])).toContain('the qits CLI has no command for the daemon versions yet');
  });

  it('says a fold without a report', async () => {
    const element = await render(NO_REPORT);
    expect(element.querySelector('[data-no-parity-report]')).not.toBeNull();
    expect(element.querySelector('[data-parity-entry]')).toBeNull();
  });
});
