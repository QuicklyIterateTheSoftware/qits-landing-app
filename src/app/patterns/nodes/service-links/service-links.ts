import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  input,
  PLATFORM_ID,
  untracked,
} from '@angular/core';
import { exit, outcomes, QitsEntity, QitsExit, QitsField, qitsResource } from '@qits/angular';
import {
  APPLICATION_CONTAINERS,
  DEPLOYED_APPLICATIONS,
} from '$core/deployments/deployments.operations';
import { serviceApplication } from '$core/deployments/service-application';
import { ResourceFamily } from '$core/resources/resource-family';
import { DEPLOYMENT_EVENTS } from '$core/updates/app-updates';

/** After a deployment event: a release deploys several applications at once. */
const FOLLOWED = { names: DEPLOYMENT_EVENTS, debounceMs: 1_000 };

/**
 * From a swarm service that qits-deployments requested to what it runs (qits-5769): the component it is
 * built from, and the deployment requests of that project. qits-deployments knows both: its
 * applications (`DEPLOYED_APPLICATIONS`) and, tier by tier, their deployments
 * (`APPLICATION_CONTAINERS`), joined by `serviceApplication`. It shows nothing until both answered,
 * and nothing without a match.
 *
 * Staleness (qits-1270): `DEPLOYMENT_EVENTS`.
 */
@Component({
  selector: 'app-service-links',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [QitsEntity, QitsExit, QitsField],
  host: { class: 'block' },
  template: `
    @if (application(); as of) {
      <p
        class="mt-2 mb-0 flex flex-wrap gap-x-4 gap-y-1 text-sm"
        [qitsEntity]="of"
        entityKey="name"
        [entitySource]="applications"
        data-links
      >
        <a
          class="text-accent"
          [qitsExit]="opening.component"
          [exitParams]="{ slug: of.projectSlug ?? '', repo: of.repositoryName ?? '' }"
          [fieldOf]="of"
          [qitsField]="{ derived: ['repositoryName'] }"
          >Component {{ of.repositoryName }}</a
        >
        <a
          class="text-accent"
          [qitsExit]="opening.requests"
          [exitParams]="{ slug: of.projectSlug ?? '' }"
          [fieldOf]="of"
          [qitsField]="{ derived: ['projectSlug'] }"
          >Deployment requests of {{ of.projectSlug }}</a
        >
      </p>
    }
  `,
})
export class ServiceLinks {
  /** The service's name in Docker. */
  readonly name = input.required<string>();

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly opening = outcomes('open-service-application', {
    component: exit('projects/:slug/components/:repo'),
    requests: exit('projects/:slug/deployments/requests'),
  });

  protected readonly applications = qitsResource(
    DEPLOYED_APPLICATIONS,
    () => (this.browser ? {} : undefined),
    { refreshOn: FOLLOWED },
  );
  private readonly rows = computed(() =>
    this.applications.hasValue() ? (this.applications.value()?.applications ?? []) : [],
  );
  private readonly containers = new ResourceFamily(
    APPLICATION_CONTAINERS,
    inject(Injector),
    FOLLOWED,
  );

  /** The application that the service runs, once found. The page has it too, to move the service. */
  readonly application = computed(() =>
    serviceApplication(
      this.name(),
      this.rows(),
      [...this.containers.all().values()].flatMap((read) =>
        read.hasValue() ? (read.value()?.deployments ?? []) : [],
      ),
    ),
  );

  constructor() {
    effect(() => {
      const tiers = new Set(this.rows().flatMap(({ environmentName }) => environmentName ?? []));
      untracked(() => {
        for (const environmentId of tiers) {
          this.containers.read(environmentId, { query: { environmentId } });
        }
      });
    });
  }
}
