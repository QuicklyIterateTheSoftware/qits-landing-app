import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, PLATFORM_ID } from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsResource } from '@qits/angular';
import { viewerHasRole } from '$core/auth/viewer-roles';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import {
  HARNESS_LOGIN_EDITOR_ROLES,
  loginStateChip,
  signInHarnessLabel,
} from '$core/workspaces/harness-logins';
import type { HarnessLoginRow } from '$core/workspaces/harness-logins.consumes';
import { HARNESS_LOGINS } from '$core/workspaces/harness-logins.operations';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { HarnessSignInControl } from './harness-sign-in-control';

/**
 * Platform-wide **Harness logins** section on `/agent-configuration` (qits-5830), backed by
 * `GET /workspaces/api/logins` and `POST/GET/DELETE /workspaces/api/sign-ins*`.
 *
 * Shows Claude Code and Antigravity status as `qits-egress` knows it (state, expiry, refresh
 * expiry, signed-in email, last refresh error) and interactive sign-in controls gated to
 * `qits:admin`, `qits:admin-agent`, and `qits:desk-admin` (`viewerHasRole`). No domain event is
 * emitted on sign-in changes: each active flow polls `getSignIn` and reloads `listLogins` on
 * terminal state, and Refresh reloads on demand.
 */
@Component({
  selector: 'app-harness-logins',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    HarnessSignInControl,
    LoadFailure,
    QitsEntity,
    QitsEntityList,
    QitsField,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-3" aria-labelledby="harness-logins-heading">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="harness-logins-heading" class="m-0 text-base font-semibold text-fg">
            Harness logins
          </h2>
          <p class="mt-0.5 mb-0 text-sm text-fg-soft">
            Platform-wide credentials held by qits-egress for every workspace on this platform.
          </p>
        </div>
        <ui-action-button [action]="refreshAction" />
      </div>

      <ui-load-failure
        message="The harness logins could not be read."
        [class.hidden]="state() !== 'error'"
        (retry)="logins.reload()"
      />

      <ui-spinner
        [state]="state()"
        class="min-h-20"
        [class.hidden]="state() === 'error'"
        [qitsEntityList]="logins"
      >
        <ul
          class="m-0 list-none divide-y divide-line-subtle rounded-md border border-line bg-surface px-4 p-0"
          aria-label="Harness logins"
        >
          @for (row of rows(); track row.harness) {
            <li
              class="flex flex-col gap-2 py-3"
              [qitsEntity]="row"
              entityKey="harness"
              [attr.data-harness-login]="row.harness"
            >
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-semibold text-fg" [fieldOf]="row" [qitsField]="marks.label">{{
                  label(row.harness)
                }}</span>
                @let chip = stateChip(row.state);
                <ui-chip
                  [label]="chip.label"
                  [tone]="chip.tone"
                  [fieldOf]="row"
                  [qitsField]="marks.state"
                />
                @if (row.idTokenEmail) {
                  <span class="text-sm text-fg-soft" [fieldOf]="row" qitsField="idTokenEmail">{{
                    row.idTokenEmail
                  }}</span>
                }
              </div>

              @if (details(row); as line) {
                <p class="m-0 text-xs text-fg-muted" [fieldOf]="row" [qitsField]="marks.details">
                  {{ line }}
                </p>
              }

              @if (row.lastRefreshError) {
                <p
                  class="m-0 text-xs text-danger"
                  role="alert"
                  [fieldOf]="row"
                  qitsField="lastRefreshError"
                >
                  Last refresh failed: {{ row.lastRefreshError }}
                </p>
              }

              <app-harness-sign-in-control
                [harness]="row.harness"
                [held]="row.held"
                [activeSignInId]="row.activeSignInId"
                [mayEdit]="mayEdit()"
                (settled)="logins.reload()"
              />
            </li>
          }
        </ul>
      </ui-spinner>
    </section>
  `,
})
export class HarnessLogins {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly mayEdit = viewerHasRole(HARNESS_LOGIN_EDITOR_ROLES);

  protected readonly marks = {
    label: { derived: ['harness'] },
    state: { derived: ['state', 'held', 'usable'] },
    details: { derived: ['expiresAt', 'refreshExpiresAt', 'updatedAt', 'lastRefreshAt', 'source'] },
  } as const;

  protected readonly logins = qitsResource(HARNESS_LOGINS, () => (this.browser ? {} : undefined));

  protected readonly state = computed((): LoadState => loadState(this.logins));

  protected readonly rows = computed(
    (): readonly HarnessLoginRow[] =>
      (this.logins.hasValue() ? this.logins.value()?.logins : undefined) ?? [],
  );

  protected readonly refreshAction: Action = {
    label: 'Refresh',
    variant: 'muted',
    callback: () => this.logins.reload(),
  };

  protected label(harness: HarnessLoginRow['harness']): string {
    return signInHarnessLabel(harness);
  }

  protected stateChip(state: HarnessLoginRow['state']) {
    return loginStateChip(state);
  }

  protected details(row: HarnessLoginRow): string | null {
    const parts: string[] = [];
    if (row.expiresAt) parts.push(`Expires ${formatInstant(row.expiresAt)}`);
    if (row.refreshExpiresAt) parts.push(`Refresh expires ${formatInstant(row.refreshExpiresAt)}`);
    if (row.updatedAt) parts.push(`Updated ${formatInstant(row.updatedAt)}`);
    return parts.length ? parts.join(' · ') : null;
  }
}
