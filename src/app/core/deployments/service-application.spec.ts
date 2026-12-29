import type { ApplicationContainer, DeployedApplication } from './deployments.consumes';
import { serviceApplication } from './service-application';

const application: DeployedApplication = {
  name: 'example',
  environmentName: 'dev',
  repositoryName: 'example-service',
  projectSlug: 'shop',
};
const deployment: ApplicationContainer = {
  applicationName: 'example',
  environmentName: 'dev',
  containerName: 'dev-example',
};

describe('serviceApplication', () => {
  it('finds the component and the project of a service by its container’s name', () => {
    expect(serviceApplication('dev-example', [application], [deployment])).toBe(application);
  });

  it('finds none without a deployment of that name', () => {
    expect(serviceApplication('dev-other', [application], [deployment])).toBeUndefined();
    expect(serviceApplication('dev-example', [application], [])).toBeUndefined();
  });

  it('goes by the newest deployment: an older one may name a service that is gone', () => {
    const newest = { ...deployment, containerName: 'dev-example-2' };
    const both = [newest, deployment];
    expect(serviceApplication('dev-example', [application], both)).toBeUndefined();
    expect(serviceApplication('dev-example-2', [application], both)).toBeDefined();
  });

  it('tells two tiers’ applications of one name apart', () => {
    const live = { ...application, environmentName: 'live', repositoryName: 'other' };
    expect(
      serviceApplication('dev-example', [live, application], [deployment])?.repositoryName,
    ).toBe('example-service');
  });

  it('finds none when the application does not name its repository and project', () => {
    const unnamed = { ...application, repositoryName: null };
    expect(serviceApplication('dev-example', [unnamed], [deployment])).toBeUndefined();
  });
});
