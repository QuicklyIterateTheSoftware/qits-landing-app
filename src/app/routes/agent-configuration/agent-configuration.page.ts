import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import {
  exit,
  outcomes,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsResource,
} from '@qits/angular';
import {
  ADMIN_ONLY,
  isForbidden,
  surfaceSummary,
} from '$core/agent-configuration/agent-configuration';
import type { SurfaceEntry } from '$core/agent-configuration/agent-configuration.consumes';
import { AGENT_SURFACES } from '$core/agent-configuration/agent-configuration.operations';
import { SURFACE_NAMES, surfaceName } from '$core/agent-configuration/surface-names';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { HarnessLogins } from '$patterns/agent-configuration/harness-logins/harness-logins';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The agent configuration, at `/agent-configuration` (qits-3054, from qits-projects-frontend):
 * every place on the platform a coding-agent session starts from (a session surface) and what it
 * runs as. One configuration per surface for the whole platform, so no project is open; the root
 * sidebar's Agent configuration opens it.
 *
 * Reads `AGENT_SURFACES` in the browser only. Each row names the surface by where it is
 * (`surfaceName`), shows its key, a Shipped default or Edited chip and a one-line summary, and opens
 * the surface's page (`open-agent-surface`). External MCP servers opens the catalog
 * (`open-agent-mcp-catalog`).
 *
 * Reading takes `qits:admin`, `qits:admin-agent`, `qits:desk-admin` or `qits:agent`; a 401 or 403
 * says so, as only the service can decide, and any other failure offers Retry. Either way the
 * surfaces this build names (`SURFACE_NAMES`) are still listed by name, each opening its page.
 *
 * Staleness (qits-1270): none. qits-projects sends no event for a surface edit; the page reads the
 * list once per visit.
 */
@Component({
  selector: 'app-agent-configuration-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    HarnessLogins,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Agent configuration">
        <p class="mt-0 mb-2 max-w-3xl text-sm text-fg-soft">
          Every place on this platform a coding-agent session starts from, and what it runs as: the
          harness, the model, the prompts, the MCP servers it may call and whether it asks before it
          acts. One configuration per surface, for the whole platform. A container keeps the
          configuration it was created with; an edit applies to the next one.
        </p>
        <p class="mt-0 mb-4 text-sm">
          <a
            class="text-accent underline-offset-2 hover:underline"
            [qitsExit]="catalog.open"
            data-catalog-link
            >External MCP servers</a
          >
        </p>

        @if (forbidden()) {
          <p
            class="m-0 mb-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
            role="status"
            data-admin-only
          >
            {{ adminOnly }}
          </p>
        } @else {
          <ui-load-failure
            message="The session surfaces could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="surfaces.reload()"
          />
        }
        @if (state() === 'error') {
          <!-- Without the store's answer, the surfaces this build knows, by name only. -->
          <ul class="m-0 list-none divide-y divide-line-subtle p-0" aria-label="Session surfaces">
            @for (known of knownSurfaces; track known) {
              <li class="py-3">
                <a
                  class="font-semibold text-fg underline-offset-2 hover:underline"
                  [qitsExit]="opening.surface"
                  [exitParams]="{ surface: known }"
                  >{{ title(known) }}</a
                >
                <code class="ml-2 text-xs text-fg-muted">{{ known }}</code>
                <p class="mt-1 mb-0 text-sm text-fg-soft">{{ where(known) }}</p>
              </li>
            }
          </ul>
        } @else {
          <ui-spinner [state]="state()" class="min-h-32" [qitsEntityList]="surfaces">
            <ul class="m-0 list-none divide-y divide-line-subtle p-0" aria-label="Session surfaces">
              @for (surface of rows(); track surface.surface) {
                <li class="py-3" [qitsEntity]="surface" entityKey="surface">
                  <div class="flex flex-wrap items-center gap-2">
                    <a
                      class="font-semibold text-fg underline-offset-2 hover:underline"
                      [qitsExit]="opening.surface"
                      [exitParams]="{ surface: surface.surface ?? '' }"
                      [fieldOf]="surface"
                      [qitsField]="marks.title"
                      >{{ title(surface.surface) }}</a
                    >
                    <code class="text-xs text-fg-muted" [fieldOf]="surface" qitsField="surface">{{
                      surface.surface
                    }}</code>
                    <ui-chip
                      [label]="surface.shipped ? 'Shipped default' : 'Edited'"
                      [tone]="surface.shipped ? 'neutral' : 'ok'"
                      [fieldOf]="surface"
                      [qitsField]="marks.shipped"
                    />
                  </div>
                  <p
                    class="mt-1 mb-0 text-sm text-fg-soft"
                    [fieldOf]="surface"
                    [qitsField]="marks.title"
                  >
                    {{ where(surface.surface) }}
                  </p>
                  <p
                    class="mt-0.5 mb-0 text-xs text-fg-muted"
                    [fieldOf]="surface"
                    [qitsField]="marks.summary"
                  >
                    {{ summary(surface) }}
                  </p>
                </li>
              }
            </ul>
          </ui-spinner>
        }

        <app-harness-logins class="mt-8" />
      </app-page-layout>
    </div>
  `,
})
export class AgentConfigurationPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly adminOnly = ADMIN_ONLY;

  /** The data marks of what the page derives from a surface (qits-2141). */
  protected readonly marks = {
    title: { derived: ['surface'] },
    shipped: { derived: ['shipped'] },
    summary: {
      derived: ['harness', 'model', 'permissionMode', 'mcpServers', 'externalMcpServers'],
    },
  } as const;

  /** External MCP servers: the catalog page. */
  protected readonly catalog = outcomes('open-agent-mcp-catalog', {
    open: exit('agent-configuration/mcp-catalog'),
  });

  /** A surface's page. */
  protected readonly opening = outcomes('open-agent-surface', {
    surface: exit('agent-configuration/surfaces/:surface'),
  });

  /** The surfaces this build names, listed by name when the store does not answer. */
  protected readonly knownSurfaces = Object.keys(SURFACE_NAMES);

  /** Every surface; in the browser only. */
  protected readonly surfaces = qitsResource(AGENT_SURFACES, () => (this.browser ? {} : undefined));

  protected readonly state = computed((): LoadState => loadState(this.surfaces));

  /** Whether the read was refused for who asks. */
  protected readonly forbidden = computed(
    () => this.surfaces.status() === 'error' && isForbidden(this.surfaces.error()),
  );

  protected readonly rows = computed(
    (): readonly SurfaceEntry[] =>
      (this.surfaces.hasValue() ? this.surfaces.value()?.surfaces : undefined) ?? [],
  );

  protected title(surface: string | undefined): string {
    return surfaceName(surface ?? '').title;
  }

  protected where(surface: string | undefined): string {
    return surfaceName(surface ?? '').where;
  }

  protected summary(surface: SurfaceEntry): string {
    return surfaceSummary(surface);
  }
}
