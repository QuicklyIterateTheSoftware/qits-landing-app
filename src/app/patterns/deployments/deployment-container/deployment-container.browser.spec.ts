import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { page, userEvent } from 'vitest/browser';
import { provideAppRoute } from '../../../../testing/browser/app-route';
import { goldenMaster } from '../../../../testing/browser/golden-master';
import { DeploymentContainer } from './deployment-container';

const DEPLOYED = 'a deployment request that deployed';
const TAKEN_OVER = 'a service that was taken over, asked by an admin';
const ID = '00000000-0000-4000-8000-000000000001';

/**
 * The container of a deployment (qits-5769), 24rem wide. The deployment is an input, the recorded one
 * with the name of the recorded service ("dev-example") or its own; which services nodes-control runs is
 * its recorded answer. No recording holds both sides of one service.
 */
describe('DeploymentContainer (screenshots)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideAppRoute()] });
    http = TestBed.inject(HttpTestingController);
  });

  it('open-deployment-container service', async () => {
    const { deployment } = await goldenMaster(DEPLOYED, 'getDeploymentRequest', 'qits-deployments');
    const containerName = 'dev-example';
    const fixture = TestBed.createComponent(DeploymentContainer);
    fixture.componentRef.setInput('deployment', { ...deployment, containerName });
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'display: block; width: min(24rem, 100vw); padding: 1rem';
    fixture.detectChanges();
    await vi.waitFor(async () =>
      http
        .expectOne('/nodes/api/services')
        .flush(await goldenMaster(TAKEN_OVER, 'listServices', 'nodes-control')),
    );
    const link = page.elementLocator(element).getByRole('link');
    await expect.element(link).toMatchTextContent(containerName);
    await expect.element(link).toHaveAttribute('href', `/nodes/-/services/${ID}`);
    await expect.element(page.elementLocator(element)).toMatchScreenshot('service', {
      kind: 'DATA',
    });
    const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    await userEvent.click(link);
    expect(go).toHaveBeenCalledOnce();
    expect(outcomeRecords().map((each) => `${each.interaction}:${each.outcome}`)).toEqual([
      'open-deployment-container:service',
    ]);
  });

  it('renders plain text when nodes-control does not run the service', async () => {
    const { deployment } = await goldenMaster(DEPLOYED, 'getDeploymentRequest', 'qits-deployments');
    const fixture = TestBed.createComponent(DeploymentContainer);
    fixture.componentRef.setInput('deployment', deployment);
    const element = fixture.nativeElement as HTMLElement;
    element.style.cssText = 'display: block; width: min(24rem, 100vw); padding: 1rem';
    fixture.detectChanges();
    await vi.waitFor(async () =>
      http
        .expectOne('/nodes/api/services')
        .flush(await goldenMaster(TAKEN_OVER, 'listServices', 'nodes-control')),
    );
    expect(element.querySelector('a')).toBeNull();
    expect(element.querySelector('code')?.textContent?.trim()).toBe(deployment.containerName);
  });
});
