import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { readErrorStatus, sortServiceClients } from '$core/idp/idp-admin';
import type { ServiceClient } from '$core/idp/idp-admin.consumes';
import { IDP_SERVICE_CLIENTS } from '$core/idp/idp-admin.operations';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The IdP admin section's Clients page (qits-2481, qits-6073), at `/idp/clients`: lists the
 * service clients `qits-idp-service` issues tokens to (`GET /idp/api/service-clients`), sorted
 * alphabetically by `clientId`.
 */
@Component({
  selector: 'app-idp-clients-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Clients" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          The services this identity provider issues tokens to. Each one holds an id and a secret,
          and asks for a token with them.
        </p>

        @if (errorStatus() === 403) {
          <p
            class="m-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
            role="alert"
            data-clients-forbidden
          >
            Only an account with the qits:admin role can see the service clients.
          </p>
        } @else if (errorStatus() === 401) {
          <p
            class="m-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
            role="alert"
            data-clients-unauthenticated
          >
            You are not signed in. Sign in again and reload the page.
          </p>
        } @else if (state() === 'error') {
          <ui-load-failure
            message="The service clients could not be read."
            (retry)="clients.reload()"
          />
        }

        <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
          @if (rows().length === 0) {
            <p
              uiEmptyText
              role="status"
              class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
              data-clients-empty
            >
              There are no service clients.
            </p>
          } @else {
            <div class="overflow-x-auto">
              <table
                class="w-full border-collapse text-left text-sm max-sm:block"
                aria-label="Service clients"
              >
                <thead class="max-sm:hidden">
                  <tr class="border-b border-line text-xs text-fg-muted">
                    <th scope="col" class="py-1.5 pr-3 font-semibold">Client id</th>
                    <th scope="col" class="py-1.5 pr-3 font-semibold">Created</th>
                    <th scope="col" class="py-1.5 font-semibold">Secret rotated</th>
                  </tr>
                </thead>
                <tbody class="max-sm:block" [qitsEntityList]="clients">
                  @for (client of rows(); track client.clientId) {
                    <tr
                      class="border-b border-line-subtle align-top max-sm:block max-sm:border-line max-sm:py-2.5"
                      [qitsEntity]="client"
                      entityKey="clientId"
                    >
                      <td
                        class="py-2 pr-3 font-mono font-medium break-all text-fg max-sm:block max-sm:py-0.5 max-sm:pr-0"
                        [fieldOf]="client"
                        qitsField="clientId"
                      >
                        <span class="hidden font-sans font-normal text-fg-muted max-sm:inline"
                          >Client id: </span
                        >{{ client.clientId }}
                      </td>
                      <td
                        class="py-2 pr-3 whitespace-nowrap text-fg-soft max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                        [fieldOf]="client"
                        [qitsField]="marks.createdAt"
                      >
                        <span class="hidden text-fg-muted max-sm:inline">Created: </span
                        >{{ instant(client.createdAt) }}
                      </td>
                      <td
                        class="py-2 whitespace-nowrap text-fg-soft max-sm:block max-sm:py-0.5 max-sm:whitespace-normal"
                        [fieldOf]="client"
                        [qitsField]="marks.rotatedAt"
                      >
                        <span class="hidden text-fg-muted max-sm:inline">Secret rotated: </span
                        >{{ rotated(client) }}
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </ui-spinner>

        <p class="mt-4 mb-0 text-sm text-fg-muted">
          The same list is on the command line:
          <code class="font-mono text-xs text-fg">qits service-clients list</code>. Secrets are
          never shown.
        </p>
      </app-page-layout>
    </div>
  `,
})
export class IdpClientsPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Service clients from `qits-idp-service`; read in the browser only. */
  protected readonly clients = qitsResource(IDP_SERVICE_CLIENTS, () =>
    this.browser ? {} : undefined,
  );

  protected readonly rows = computed((): readonly ServiceClient[] =>
    sortServiceClients(this.clients.hasValue() ? (this.clients.value() ?? []) : []),
  );

  protected readonly state = computed((): LoadState => loadState(this.clients));

  protected readonly errorStatus = computed(() => readErrorStatus(this.clients));

  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.clients.reload() },
  ];

  protected readonly marks = MARKS;

  protected readonly instant = formatInstant;

  protected rotated(client: ServiceClient): string {
    return client.rotatedAt ? formatInstant(client.rotatedAt) : 'Never';
  }
}

const MARKS = {
  createdAt: { derived: ['createdAt'] },
  rotatedAt: { derived: ['rotatedAt'] },
} as const;
