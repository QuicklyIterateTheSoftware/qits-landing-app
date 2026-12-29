import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField } from '@qits/angular';
import type { DeploymentRequestAnswer } from '$core/deployments/deployments.consumes';
import { DEPLOYMENT_REQUEST } from '$core/deployments/deployments.operations';
import { deployedServices } from '$core/nodes/deployed-services';
import { NONE } from '$core/release-requests/release-request-model';

/** The deployment of a request. */
type RequestDeployment = NonNullable<DeploymentRequestAnswer['deployment']>;

/**
 * The container of a deployment: the name of its swarm service, which opens that service's page
 * (qits-5769). A service that nodes-control runs has its page in the Nodes UI; one that is not taken
 * over yet keeps the old one under System.
 */
@Component({
  selector: 'app-deployment-container',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsExit, QitsField],
  host: { class: 'inline wrap-anywhere' },
  template: `
    <span class="contents" [qitsEntity]="deployment()" entityKey="id" [entitySource]="read">
      @if (service(); as id) {
        <a
          class="font-mono text-xs text-accent"
          [qitsExit]="opening.service"
          [exitParams]="{ service: id }"
          [fieldOf]="deployment()"
          [qitsField]="{ derived: ['containerName'] }"
          data-service
          >{{ deployment().containerName }}</a
        >
      } @else if (deployment().containerName; as name) {
        <a
          class="font-mono text-xs text-accent"
          [qitsExit]="opening.old"
          [exitParams]="{ id: name }"
          [fieldOf]="deployment()"
          [qitsField]="{ derived: ['containerName'] }"
          data-service
          >{{ name }}</a
        >
      } @else {
        <code
          class="font-mono text-xs"
          [fieldOf]="deployment()"
          [qitsField]="{ derived: ['containerName'] }"
          >{{ none }}</code
        >
      }
    </span>
  `,
})
export class DeploymentContainer {
  readonly deployment = input.required<RequestDeployment>();

  /** Where the deployment comes from, for its marks. */
  protected readonly read = { operation: DEPLOYMENT_REQUEST };
  protected readonly none = NONE;
  protected readonly opening = outcomes('open-deployment-container', {
    service: exit('nodes/-/services/:service'),
    old: exit('system/swarm/services/:id'),
  });

  /** The services that nodes-control runs, read once there is a container to link. */
  private readonly services = deployedServices(() => !!this.deployment().containerName);
  protected readonly service = computed(() =>
    this.services().get(this.deployment().containerName ?? ''),
  );
}
