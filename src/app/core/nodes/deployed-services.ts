import { isPlatformBrowser } from '@angular/common';
import { computed, inject, PLATFORM_ID, type Signal } from '@angular/core';
import { qitsResource } from '@qits/angular';
import { DEPLOYMENT_EVENTS } from '$core/updates/app-updates';
import { serviceIds } from './node-services';
import { SERVICE_NAMES } from './nodes.operations';

/**
 * The ids of the services that qits-deployments runs through nodes-control, by their name in Docker
 * (qits-5769), for a page that links a deployment's container: the link opens the service's page of the
 * Nodes UI when its name is here, and the swarm's old page otherwise. Empty while nodes-control has
 * not answered, and while its last read failed: nothing is said then, the old page serves.
 *
 * Read when `wanted()` holds, and again after a deployment, which is what moves a service over
 * (`DEPLOYMENT_EVENTS`). Called in an injection context.
 */
export function deployedServices(
  wanted: () => boolean = () => true,
): Signal<ReadonlyMap<string, string>> {
  const browser = isPlatformBrowser(inject(PLATFORM_ID));
  // A signal of its own: the caller's answer may change without changing whether it is wanted.
  const asked = computed(() => browser && wanted());
  const names = qitsResource(SERVICE_NAMES, () => (asked() ? {} : undefined), {
    refreshOn: { names: DEPLOYMENT_EVENTS, debounceMs: 1_000 },
    showsReloadError: true,
  });
  return computed(() =>
    names.hasValue() && !names.reloadError() ? serviceIds(names.value() ?? []) : new Map(),
  );
}
