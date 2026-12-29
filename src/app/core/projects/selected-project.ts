import { isPlatformBrowser } from '@angular/common';
import { computed, inject, Injectable, linkedSignal, PLATFORM_ID } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { qitsResource } from '@qits/angular';
import { filter, map } from 'rxjs';
import { loadState } from '$core/resources/load-state';
import type { LoadState } from '$ui/components/spinner/spinner';
import type { ListedProject } from './projects.consumes';
import { PROJECT_LIST } from './projects.operations';

/** The slug in a `/projects/<slug>` URL, or undefined for any other URL. */
export function projectSlugOf(url: string): string | undefined {
  const match = /^\/projects\/([^/?#]+)/.exec(url);
  return match ? decodeURIComponent(match[1]) : undefined;
}

/** The pages of all projects that need the list: the Desk, and the Work and Releases sections. */
const OF_ALL_PROJECTS = /^\/(?:desk|work|releases)(?:[/?#]|$)/;

/**
 * A project as the app keeps it: only the fields it reads (`projects.consumes.ts`), its slug among
 * them. The slug is the project's one name in the app (qits-4958): in the address, in every call,
 * and what events are compared with. It never changes, a rename moves only `name`.
 */
export type Project = ListedProject & { readonly slug: string };

/** Whether `project` is there with its slug. */
export const hasSlug = (project: ListedProject | undefined): project is Project => !!project?.slug;

/**
 * The project the URL names (`/projects/<slug>`), looked up in qits-projects' list. The URL is the
 * selection: opening a card navigates there, and the navigation and the project pages read it from
 * here.
 *
 * The list is this root service's own `qitsResource` over `PROJECT_LIST` (qits-2146; it was
 * a store's): the shell and every project page share it, one request. It is read once a URL
 * names a project, or is a page of all projects (the Desk, `/work`, `/releases`: their filter offers
 * them, their texts name items of each), and kept from then on, in the browser only (the server
 * render has no session to send). The picker reads the list on its own, so a visit to the picker alone reads it once.
 *
 * Staleness (qits-1270): no event. qits-projects emits none for a project created, renamed or
 * deleted, so the list is read once.
 */
@Injectable({ providedIn: 'root' })
export class SelectedProject {
  private readonly router = inject(Router);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** The current URL, updated on every navigation. */
  readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  /** The slug in the URL, or undefined when no project is selected. */
  readonly slug = computed(() => projectSlugOf(this.url()));

  /** Whether a URL has asked for the list yet: it is read from then on, and kept. */
  private readonly wanted = linkedSignal<boolean, boolean>({
    source: () => this.slug() !== undefined || OF_ALL_PROJECTS.test(this.url()),
    computation: (asks, previous) => (previous?.value ?? false) || asks,
  });

  /** Every project, once a URL asked for them. */
  readonly projects = qitsResource(PROJECT_LIST, () =>
    this.browser && this.wanted() ? {} : undefined,
  );

  /** The projects the list holds, each with a slug. */
  readonly listed = computed((): readonly Project[] =>
    this.projects.hasValue()
      ? (this.projects.value()?.entries ?? []).map((entry) => entry.project).filter(hasSlug)
      : [],
  );

  /** The list's read: loading until it answered, an error when it failed. */
  readonly listState = computed((): LoadState => loadState(this.projects));

  /** The selected project, once the list holds it. */
  readonly project = computed((): Project | undefined => {
    const slug = this.slug();
    return slug === undefined ? undefined : this.listed().find((p) => p.slug === slug);
  });
}
