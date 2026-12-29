import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { provideAppRoute } from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { ServiceLinks } from './service-links';

const RUNNING = 'an application running in an environment';
const DEPLOYED = 'the deployments of an environment asked for by its name';
const PROVIDER = 'qits-deployments';

/**
 * The links from a service to its component and its project's deployment requests (qits-5769), from
 * qits-deployments' golden masters; the service's name is an input, that of the recorded deployment.
 */
describe('ServiceLinks (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  it.each([
    ['component', 'Component'],
    ['requests', 'Deployment requests of'],
  ] as const)('open-service-application %s', async (outcome, name) => {
    const applications = await goldenMaster(RUNNING, 'listApplications', PROVIDER);
    const deployed = await goldenMaster(DEPLOYED, 'listDeployments', PROVIDER);
    const [{ projectSlug, repositoryName }] = applications.applications;
    const fixture = TestBed.createComponent(ServiceLinks);
    fixture.componentRef.setInput('name', deployed.deployments[0].containerName);
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'width: min(40rem, 100vw); padding: 1rem';
    fixture.detectChanges();
    const answer = async (path: string, body: object) => {
      await vi.waitFor(() => {
        const [read] = http.match(({ url }) => url.split('?')[0] === path);
        expect(read).toBeDefined();
        read.flush(body);
      });
      fixture.detectChanges();
    };
    await answer('/deployments/api/applications', applications);
    await answer('/deployments/api/deployments', deployed);
    const locator = page.elementLocator(element);
    const link = locator.getByRole('link', { name });
    await expect.element(link).toBeVisible();
    if (outcome === 'component') {
      await expect.element(locator).toMatchScreenshot('links', { kind: 'DATA' });
    }
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await userEvent.click(link);
    expect(go.mock.calls.map(([url]) => String(url))).toEqual([
      outcome === 'component'
        ? `/projects/${projectSlug}/components/${repositoryName}`
        : `/projects/${projectSlug}/deployments/requests`,
    ]);
    expect(outcomeRecords().map((each) => `${each.interaction}:${each.outcome}`)).toEqual([
      `open-service-application:${outcome}`,
    ]);
  });
});
