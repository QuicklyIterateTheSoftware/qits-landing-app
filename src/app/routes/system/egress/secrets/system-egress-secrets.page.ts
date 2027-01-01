import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  Injector,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import {
  exit,
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsEntityList,
  QitsExit,
  QitsField,
  qitsMutation,
  qitsResource,
  QitsTriggers,
  stay,
} from '@qits/angular';
import { of } from 'rxjs';
import { plural } from '$core/artifacts/artifact-listings';
import {
  createTokenLabel,
  egressSecretCaption,
  egressTestRefusal,
  groupEgressSecrets,
  secretAnchor,
  secretKindLabel,
  secretStatusBadge,
} from '$core/egress/egress-secrets';
import type {
  EgressSecret,
  EgressSecretList,
  EgressSecretTestResult,
} from '$core/egress/egress-secrets.consumes';
import { EGRESS_SECRETS, TEST_EGRESS_SECRET_OP } from '$core/egress/egress-secrets.operations';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { DEPLOYMENT_EVENTS } from '$core/updates/app-updates';
import { projectOfItem } from '$core/work/work-ids';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';
import { QitsWorkRef } from '$ui/components/work-refs/work-ref';

/** Outcome of an admin "Test stored secret" probe for one secret entry. */
type ProbeOutcome =
  | { readonly kind: 'result'; readonly result: EgressSecretTestResult }
  | { readonly kind: 'error'; readonly message: string };

/** Empty list returned before the first read settles. */
const EMPTY_LIST: EgressSecretList = { secrets: [], inventory: [] };

/**
 * The System section's Egress secrets page (qits-5777, qits-6076), at `/system/egress/secrets`:
 * the single unified inventory of every secret held by `qits-egress-goservice` — grant secrets
 * (`GRANT_SECRET`), managed harness OAuth logins (`HARNESS_OAUTH`), and OAuth client secrets
 * (`OAUTH_CLIENT_SECRET`) — never a secret value, token, client secret, or hash.
 *
 * **Load budget: 1.** `EGRESS_SECRETS` (`listEgressSecrets`) is the whole page, read in the
 * browser only (the server render has no session).
 *
 * - **Grant secrets (`GRANT_SECRET`)**: status badge, project scope, description, open issue
 *   (`<qits-work-ref>`), expiry, consecutive 401 streak, last accepted and last probe timestamps,
 *   routes, permissions, prefilled token creation link and note, single-statement
 *   `qits egress secrets set ...` CLI command with copy button, and admin "Test stored secret"
 *   probe (`POST /egress/api/secrets/{secret}/test` with `{ stored: true }`, refreshing the list;
 *   403 names the admin roles). Shows an inline empty notice when no grant table is held while
 *   keeping the other sections visible.
 * - **Managed harness OAuth logins (`HARNESS_OAUTH`)**: status badge, account label, access expiry,
 *   refresh expiry (when present), last refresh timestamp, last refresh error alert (when present),
 *   scopes/permissions, intercepted hosts, no probe button (`testable: false`), and a `QitsExit`
 *   link (`open-egress-secret-agent-configuration`) to `/agent-configuration` for sign-in/renewal.
 * - **OAuth client secrets (`OAUTH_CLIENT_SECRET`)**: status badge (`OK` / `Missing`), setting key,
 *   description, target hosts, `qits deployments settings set ... --secret` CLI command with copy
 *   button, and no probe button (`testable: false`).
 * - A `#<SECRET>` URL fragment highlights the matching card across any of the three sections and
 *   scrolls it into view once loaded.
 *
 * States: loading; no grant table held (inline empty notice in Grant secrets alongside the
 * non-grant sections); 403 naming the read roles; any other failure with Retry.
 *
 * Marks (qits-2141): the list is `EGRESS_SECRETS`, each card is a secret by its `name`, and every
 * rendered value carries its `qitsField` or derived mark.
 *
 * Staleness (qits-1270): the resource's `refreshOn`, `DEPLOYMENT_EVENTS` (`DeploymentActive`,
 * `DeploymentFailed`) → the whole list, debounced 1 s, because redeploying `qits-egress-goservice`
 * loads rotated secret values. Refresh reads the list again on demand; nothing polls.
 */
@Component({
  selector: 'app-system-egress-secrets-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    Chip,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsEntityList,
    QitsExit,
    QitsField,
    QitsTriggers,
    QitsWorkRef,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-4 pt-8 pb-12 sm:px-6">
      <app-page-layout title="Egress secrets" [actions]="actions">
        <p class="mt-0 mb-2 text-sm text-fg-soft">
          Every secret held by qits-egress: grant-declared tokens, managed harness OAuth logins, and
          OAuth client credentials. Secret values are never shown or logged.
        </p>
        @if (state() !== 'error') {
          <p
            class="mt-0 mb-4 text-sm text-fg-soft"
            [class.invisible]="state() !== 'loaded'"
            [qitsEntityList]="secrets"
            data-lede
          >
            <span [fieldOf]="answer()" [qitsField]="marks.count">{{ caption() }}</span>
          </p>
        }

        @if (refused()) {
          <p
            role="alert"
            class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          >
            Reading egress secrets needs an admin role: qits:admin, qits:admin-agent,
            qits:desk-admin, qits:system or qits:agent.
          </p>
        } @else {
          <ui-load-failure
            message="The egress secrets could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="secrets.reload()"
          />
          <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
            @if (inventory().length === 0) {
              <p
                uiEmptyText
                role="status"
                class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
              >
                No egress secrets are registered.
              </p>
            } @else {
              <div class="flex flex-col gap-8" [qitsEntityList]="secrets">
                <section
                  class="flex flex-col gap-3"
                  aria-labelledby="section-grant-secrets"
                  data-secret-section="GRANT_SECRET"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 id="section-grant-secrets" class="m-0 text-base font-semibold text-fg">
                      Grant secrets
                    </h2>
                    <ui-chip
                      [label]="sectionCount(grantSecrets().length)"
                      tone="neutral"
                      [fieldOf]="answer()"
                      [qitsField]="marks.count"
                    />
                  </div>
                  <p class="m-0 text-sm text-fg-soft">
                    Secrets declared in qits-egress’s adopted grant table. Replace one with its
                    single-statement <code>qits</code> command, which prompts without echo, tests at
                    the target, and stores the value.
                  </p>

                  @if (grantSecrets().length === 0) {
                    <p
                      uiEmptyText
                      role="status"
                      class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                      data-grant-empty
                    >
                      No egress secrets are declared in the current grant table.
                    </p>
                  } @else {
                    <div class="flex flex-col gap-4">
                      @for (secret of grantSecrets(); track secret.name) {
                        @let badge = statusBadge(secret.status);
                        @let targeted = isTargeted(secret.name);
                        @let probe = probeResult(secret.name);
                        <article
                          [id]="anchor(secret.name)"
                          class="min-w-0 rounded-lg border bg-surface p-4"
                          [class]="targeted ? 'border-accent ring-2 ring-accent' : 'border-line'"
                          [attr.data-targeted]="targeted ? 'true' : null"
                          [attr.data-secret-kind]="secret.kind"
                          [qitsEntity]="secret"
                          entityKey="name"
                          data-egress-secret
                        >
                          <header class="flex flex-wrap items-center gap-2">
                            <h3
                              class="m-0 min-w-0 font-mono text-base font-semibold break-all text-fg"
                              [fieldOf]="secret"
                              qitsField="name"
                            >
                              {{ secret.name }}
                            </h3>
                            <ui-chip
                              [label]="badge.label"
                              [tone]="badge.tone"
                              [fieldOf]="secret"
                              [qitsField]="marks.status"
                              data-status
                            />
                            <ui-chip
                              [label]="kindLabel(secret.kind)"
                              tone="neutral"
                              [fieldOf]="secret"
                              [qitsField]="marks.kind"
                              data-kind
                            />
                            @if (secret.projectSlug; as slug) {
                              <ui-chip
                                [label]="'project ' + slug"
                                tone="neutral"
                                [fieldOf]="secret"
                                [qitsField]="marks.projectSlug"
                              />
                            }
                            @if (!secret.configured && secret.status !== 'MISSING') {
                              <ui-chip
                                label="Not configured"
                                tone="failed"
                                [fieldOf]="secret"
                                [qitsField]="marks.configured"
                              />
                            }
                            @if (secret.testable) {
                              <button
                                type="button"
                                class="ml-auto inline-flex h-8 cursor-pointer items-center rounded-md border border-line bg-surface px-3 text-sm font-semibold text-fg-soft hover:bg-surface-muted disabled:cursor-default disabled:opacity-50"
                                [disabled]="!secret.configured || testingSecret() === secret.name"
                                [fieldOf]="secret"
                                [qitsField]="marks.name"
                                [qitsTriggers]="[testing.tested, testing.refused]"
                                (click)="testStored(secret)"
                                data-test-secret
                              >
                                {{
                                  testingSecret() === secret.name
                                    ? 'Testing…'
                                    : 'Test stored secret'
                                }}
                              </button>
                            }
                          </header>

                          @if (secret.description; as description) {
                            <p
                              class="mt-2 mb-0 text-sm text-fg-soft"
                              [fieldOf]="secret"
                              qitsField="description"
                            >
                              {{ description }}
                            </p>
                          }

                          @if (probe) {
                            @if (probe.kind === 'result') {
                              <p
                                [attr.role]="probe.result.accepted ? 'status' : 'alert'"
                                class="mt-3 mb-0 rounded-md border px-3 py-2 text-sm break-words"
                                [class]="
                                  probe.result.accepted
                                    ? 'border-success-line bg-success-soft text-success-strong'
                                    : 'border-danger-line bg-danger-soft text-danger-strong'
                                "
                                [fieldOf]="secret"
                                [qitsField]="marks.name"
                                data-probe-result
                              >
                                <strong>{{
                                  probe.result.accepted ? 'Accepted' : 'Refused'
                                }}</strong>
                                (HTTP {{ probe.result.status }}) at
                                <code class="font-mono text-xs break-all">{{
                                  probe.result.target
                                }}</code
                                >: {{ probe.result.detail }}
                                @if (probe.result.expiresAt; as exp) {
                                  · expires {{ instant(exp) }}
                                }
                              </p>
                            } @else {
                              <p
                                role="alert"
                                class="mt-3 mb-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm break-words text-danger-strong"
                                [fieldOf]="secret"
                                [qitsField]="marks.name"
                                data-probe-error
                              >
                                {{ probe.message }}
                              </p>
                            }
                          }

                          <dl
                            class="mt-3 mb-0 grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[max-content_1fr]"
                            [attr.aria-label]="secret.name + ' details'"
                          >
                            @if (secret.openIssue; as issue) {
                              <dt class="text-fg-muted">Open issue</dt>
                              <dd
                                class="m-0 min-w-0"
                                [fieldOf]="secret"
                                qitsField="openIssue"
                                data-open-issue
                              >
                                <qits-work-ref
                                  lazy
                                  [project]="issueProject(issue, secret.projectSlug)"
                                  [qualifiedId]="issue"
                                />
                              </dd>
                            }
                            @if (secret.expiresAt; as expiresAt) {
                              <dt class="text-fg-muted">Expires</dt>
                              <dd
                                class="m-0 min-w-0"
                                [attr.title]="expiresAt"
                                [fieldOf]="secret"
                                [qitsField]="marks.expiresAt"
                                data-expires
                              >
                                {{ instant(expiresAt) }}
                              </dd>
                            }
                            @if (secret.consecutive401 > 0) {
                              <dt class="text-fg-muted">Refusals</dt>
                              <dd
                                class="m-0 min-w-0 text-danger-strong"
                                [fieldOf]="secret"
                                [qitsField]="marks.refusals"
                                data-refusals
                              >
                                {{ secret.consecutive401 }} consecutive
                                {{ secret.consecutive401 === 1 ? '401' : '401s' }}
                                @if (secret.last401At; as last401At) {
                                  · last
                                  <span [attr.title]="last401At">{{ instant(last401At) }}</span>
                                }
                              </dd>
                            }
                            @if (secret.lastAcceptedAt; as acceptedAt) {
                              <dt class="text-fg-muted">Last accepted</dt>
                              <dd
                                class="m-0 min-w-0 text-fg-soft"
                                [attr.title]="acceptedAt"
                                [fieldOf]="secret"
                                [qitsField]="marks.lastAcceptedAt"
                              >
                                {{ instant(acceptedAt) }}
                              </dd>
                            }
                            @if (secret.lastProbeAt; as probeAt) {
                              <dt class="text-fg-muted">Last probe</dt>
                              <dd
                                class="m-0 min-w-0 text-fg-soft"
                                [attr.title]="probeAt"
                                [fieldOf]="secret"
                                [qitsField]="marks.probe"
                              >
                                HTTP {{ secret.lastProbeStatus ?? '—' }} · {{ instant(probeAt) }}
                              </dd>
                            }
                            <dt class="text-fg-muted">Setting key</dt>
                            <dd
                              class="m-0 min-w-0 font-mono text-xs break-all text-fg-soft"
                              [fieldOf]="secret"
                              qitsField="settingKey"
                              data-setting-key
                            >
                              {{ secret.settingKey }}
                            </dd>
                            @if (secret.permissions.length > 0) {
                              <dt class="text-fg-muted">Permissions</dt>
                              <dd class="m-0 min-w-0" [fieldOf]="secret" qitsField="permissions">
                                <span class="flex flex-wrap gap-1">
                                  @for (perm of secret.permissions; track perm) {
                                    <ui-chip [label]="perm" tone="neutral" />
                                  }
                                </span>
                              </dd>
                            }
                            @if (secret.routes.length > 0) {
                              <dt class="text-fg-muted">Routes</dt>
                              <dd class="m-0 min-w-0" [fieldOf]="secret" [qitsField]="marks.routes">
                                <ul
                                  class="m-0 flex list-none flex-col gap-1 p-0 text-xs text-fg-soft"
                                >
                                  @for (
                                    route of secret.routes;
                                    track route.principal + ':' + route.name
                                  ) {
                                    <li class="flex flex-wrap items-baseline gap-x-2">
                                      <span class="font-mono break-all text-fg">{{
                                        route.name
                                      }}</span>
                                      <span class="break-all">{{ route.target }}</span>
                                      <span class="break-all text-fg-muted"
                                        >({{ route.principal }},
                                        {{ route.methods.join(', ') }})</span
                                      >
                                    </li>
                                  }
                                </ul>
                              </dd>
                            }
                          </dl>

                          <div
                            class="mt-4 flex flex-col gap-2 rounded-md border border-line-subtle bg-surface-subtle p-3"
                            data-replacement
                          >
                            @if (secret.createTokenUrl; as tokenUrl) {
                              <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                                <a
                                  class="font-medium text-accent underline"
                                  [href]="tokenUrl"
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  [fieldOf]="secret"
                                  [qitsField]="marks.createTokenUrl"
                                  data-create-token-link
                                  >{{ tokenLabel(secret.provider) }}</a
                                >
                                @if (secret.createTokenNote; as note) {
                                  <span
                                    class="text-fg-soft"
                                    [fieldOf]="secret"
                                    qitsField="createTokenNote"
                                    data-create-token-note
                                    >{{ note }}</span
                                  >
                                }
                              </div>
                            } @else if (secret.createTokenNote; as note) {
                              <p
                                class="m-0 text-sm text-fg-soft"
                                [fieldOf]="secret"
                                qitsField="createTokenNote"
                                data-create-token-note
                              >
                                {{ note }}
                              </p>
                            }

                            <div class="flex flex-wrap items-center gap-2">
                              <code
                                class="min-w-0 flex-1 font-mono text-xs break-all text-fg"
                                [fieldOf]="secret"
                                qitsField="command"
                                data-command
                                >{{ secret.command }}</code
                              >
                              <button
                                type="button"
                                class="shrink-0 cursor-pointer rounded border border-line-strong bg-surface px-2 py-1 text-xs font-semibold text-fg-soft hover:bg-surface-muted"
                                [fieldOf]="secret"
                                [qitsField]="marks.name"
                                (click)="copyCommand(secret)"
                                data-copy-command
                              >
                                {{ copiedSecret() === secret.name ? 'Copied' : 'Copy command' }}
                              </button>
                            </div>
                          </div>
                        </article>
                      }
                    </div>
                  }
                </section>

                <section
                  class="flex flex-col gap-3"
                  aria-labelledby="section-harness-oauth"
                  data-secret-section="HARNESS_OAUTH"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 id="section-harness-oauth" class="m-0 text-base font-semibold text-fg">
                      Managed harness OAuth logins
                    </h2>
                    <ui-chip
                      [label]="sectionCount(harnessOAuth().length)"
                      tone="neutral"
                      [fieldOf]="answer()"
                      [qitsField]="marks.count"
                    />
                  </div>
                  <p class="m-0 text-sm text-fg-soft">
                    OAuth logins held in PostgreSQL and injected on proxied agent harness API
                    requests. Sign in or renew them in Agent configuration.
                  </p>

                  @if (harnessOAuth().length === 0) {
                    <p
                      uiEmptyText
                      role="status"
                      class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                    >
                      No managed harness OAuth logins are registered.
                    </p>
                  } @else {
                    <div class="flex flex-col gap-4">
                      @for (secret of harnessOAuth(); track secret.name) {
                        @let badge = statusBadge(secret.status);
                        @let targeted = isTargeted(secret.name);
                        <article
                          [id]="anchor(secret.name)"
                          class="min-w-0 rounded-lg border bg-surface p-4"
                          [class]="targeted ? 'border-accent ring-2 ring-accent' : 'border-line'"
                          [attr.data-targeted]="targeted ? 'true' : null"
                          [attr.data-secret-kind]="secret.kind"
                          [qitsEntity]="secret"
                          entityKey="name"
                          data-egress-secret
                        >
                          <header class="flex flex-wrap items-center gap-2">
                            <h3
                              class="m-0 min-w-0 font-mono text-base font-semibold break-all text-fg"
                              [fieldOf]="secret"
                              qitsField="name"
                            >
                              {{ secret.name }}
                            </h3>
                            <ui-chip
                              [label]="badge.label"
                              [tone]="badge.tone"
                              [fieldOf]="secret"
                              [qitsField]="marks.status"
                              data-status
                            />
                            <ui-chip
                              [label]="kindLabel(secret.kind)"
                              tone="neutral"
                              [fieldOf]="secret"
                              [qitsField]="marks.kind"
                              data-kind
                            />
                            @if (!secret.configured && secret.status !== 'MISSING') {
                              <ui-chip
                                label="Not configured"
                                tone="failed"
                                [fieldOf]="secret"
                                [qitsField]="marks.configured"
                              />
                            }
                          </header>

                          @if (secret.description; as description) {
                            <p
                              class="mt-2 mb-0 text-sm text-fg-soft"
                              [fieldOf]="secret"
                              qitsField="description"
                            >
                              {{ description }}
                            </p>
                          }

                          @if (secret.lastRefreshError; as refreshError) {
                            <p
                              role="alert"
                              class="mt-3 mb-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm break-words text-danger-strong"
                              [fieldOf]="secret"
                              qitsField="lastRefreshError"
                              data-refresh-error
                            >
                              <strong>Last refresh failed:</strong> {{ refreshError }}
                            </p>
                          }

                          <dl
                            class="mt-3 mb-0 grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[max-content_1fr]"
                            [attr.aria-label]="secret.name + ' details'"
                          >
                            @if (secret.accountLabel; as account) {
                              <dt class="text-fg-muted">Account</dt>
                              <dd
                                class="m-0 min-w-0 break-all text-fg"
                                [fieldOf]="secret"
                                qitsField="accountLabel"
                                data-account-label
                              >
                                {{ account }}
                              </dd>
                            }
                            @if (secret.expiresAt; as expiresAt) {
                              <dt class="text-fg-muted">Access expires</dt>
                              <dd
                                class="m-0 min-w-0"
                                [attr.title]="expiresAt"
                                [fieldOf]="secret"
                                [qitsField]="marks.expiresAt"
                                data-expires
                              >
                                {{ instant(expiresAt) }}
                              </dd>
                            }
                            @if (secret.refreshExpiresAt; as refreshExpiresAt) {
                              <dt class="text-fg-muted">Refresh expires</dt>
                              <dd
                                class="m-0 min-w-0"
                                [attr.title]="refreshExpiresAt"
                                [fieldOf]="secret"
                                [qitsField]="marks.refreshExpiresAt"
                                data-refresh-expires
                              >
                                {{ instant(refreshExpiresAt) }}
                              </dd>
                            }
                            @if (secret.lastRefreshAt; as lastRefreshAt) {
                              <dt class="text-fg-muted">Last refresh</dt>
                              <dd
                                class="m-0 min-w-0 text-fg-soft"
                                [attr.title]="lastRefreshAt"
                                [fieldOf]="secret"
                                [qitsField]="marks.lastRefreshAt"
                                data-last-refresh
                              >
                                {{ instant(lastRefreshAt) }}
                              </dd>
                            }
                            @if (secret.permissions.length > 0) {
                              <dt class="text-fg-muted">Scopes</dt>
                              <dd
                                class="m-0 min-w-0"
                                [fieldOf]="secret"
                                qitsField="permissions"
                                data-permissions
                              >
                                <span class="flex flex-wrap gap-1">
                                  @for (perm of secret.permissions; track perm) {
                                    <ui-chip [label]="perm" tone="neutral" />
                                  }
                                </span>
                              </dd>
                            }
                            @if (secret.hosts.length > 0) {
                              <dt class="text-fg-muted">Intercepted hosts</dt>
                              <dd
                                class="m-0 min-w-0"
                                [fieldOf]="secret"
                                qitsField="hosts"
                                data-hosts
                              >
                                <span class="flex flex-wrap gap-1.5 font-mono text-xs text-fg-soft">
                                  @for (host of secret.hosts; track host) {
                                    <code
                                      class="rounded border border-line-subtle bg-surface-subtle px-1.5 py-0.5 break-all"
                                      >{{ host }}</code
                                    >
                                  }
                                </span>
                              </dd>
                            }
                          </dl>

                          @if (secret.managePath) {
                            <div
                              class="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-subtle bg-surface-subtle p-3 text-sm"
                              data-manage
                            >
                              <span class="text-fg-soft">
                                Sign in or renew this login in Agent configuration.
                              </span>
                              <a
                                class="font-semibold text-accent underline-offset-2 hover:underline"
                                [qitsExit]="agentConfiguration.open"
                                [fieldOf]="secret"
                                [qitsField]="marks.managePath"
                                data-manage-link
                                >Manage in Agent configuration</a
                              >
                            </div>
                          }
                        </article>
                      }
                    </div>
                  }
                </section>

                <section
                  class="flex flex-col gap-3"
                  aria-labelledby="section-oauth-client"
                  data-secret-section="OAUTH_CLIENT_SECRET"
                >
                  <div class="flex flex-wrap items-center gap-2">
                    <h2 id="section-oauth-client" class="m-0 text-base font-semibold text-fg">
                      OAuth client secrets
                    </h2>
                    <ui-chip
                      [label]="sectionCount(oauthClientSecrets().length)"
                      tone="neutral"
                      [fieldOf]="answer()"
                      [qitsField]="marks.count"
                    />
                  </div>
                  <p class="m-0 text-sm text-fg-soft">
                    Environment-backed OAuth client credentials used by qits-egress to refresh
                    managed harness logins.
                  </p>

                  @if (oauthClientSecrets().length === 0) {
                    <p
                      uiEmptyText
                      role="status"
                      class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                    >
                      No OAuth client secrets are registered.
                    </p>
                  } @else {
                    <div class="flex flex-col gap-4">
                      @for (secret of oauthClientSecrets(); track secret.name) {
                        @let badge = statusBadge(secret.status);
                        @let targeted = isTargeted(secret.name);
                        <article
                          [id]="anchor(secret.name)"
                          class="min-w-0 rounded-lg border bg-surface p-4"
                          [class]="targeted ? 'border-accent ring-2 ring-accent' : 'border-line'"
                          [attr.data-targeted]="targeted ? 'true' : null"
                          [attr.data-secret-kind]="secret.kind"
                          [qitsEntity]="secret"
                          entityKey="name"
                          data-egress-secret
                        >
                          <header class="flex flex-wrap items-center gap-2">
                            <h3
                              class="m-0 min-w-0 font-mono text-base font-semibold break-all text-fg"
                              [fieldOf]="secret"
                              qitsField="name"
                            >
                              {{ secret.name }}
                            </h3>
                            <ui-chip
                              [label]="badge.label"
                              [tone]="badge.tone"
                              [fieldOf]="secret"
                              [qitsField]="marks.status"
                              data-status
                            />
                            <ui-chip
                              [label]="kindLabel(secret.kind)"
                              tone="neutral"
                              [fieldOf]="secret"
                              [qitsField]="marks.kind"
                              data-kind
                            />
                            @if (!secret.configured && secret.status !== 'MISSING') {
                              <ui-chip
                                label="Not configured"
                                tone="failed"
                                [fieldOf]="secret"
                                [qitsField]="marks.configured"
                              />
                            }
                          </header>

                          @if (secret.description; as description) {
                            <p
                              class="mt-2 mb-0 text-sm text-fg-soft"
                              [fieldOf]="secret"
                              qitsField="description"
                            >
                              {{ description }}
                            </p>
                          }

                          <dl
                            class="mt-3 mb-0 grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[max-content_1fr]"
                            [attr.aria-label]="secret.name + ' details'"
                          >
                            <dt class="text-fg-muted">Setting key</dt>
                            <dd
                              class="m-0 min-w-0 font-mono text-xs break-all text-fg-soft"
                              [fieldOf]="secret"
                              qitsField="settingKey"
                              data-setting-key
                            >
                              {{ secret.settingKey }}
                            </dd>
                            @if (secret.hosts.length > 0) {
                              <dt class="text-fg-muted">Target hosts</dt>
                              <dd
                                class="m-0 min-w-0"
                                [fieldOf]="secret"
                                qitsField="hosts"
                                data-hosts
                              >
                                <span class="flex flex-wrap gap-1.5 font-mono text-xs text-fg-soft">
                                  @for (host of secret.hosts; track host) {
                                    <code
                                      class="rounded border border-line-subtle bg-surface-subtle px-1.5 py-0.5 break-all"
                                      >{{ host }}</code
                                    >
                                  }
                                </span>
                              </dd>
                            }
                          </dl>

                          @if (secret.command) {
                            <div
                              class="mt-4 flex flex-col gap-2 rounded-md border border-line-subtle bg-surface-subtle p-3"
                              data-replacement
                            >
                              <div class="flex flex-wrap items-center gap-2">
                                <code
                                  class="min-w-0 flex-1 font-mono text-xs break-all text-fg"
                                  [fieldOf]="secret"
                                  qitsField="command"
                                  data-command
                                  >{{ secret.command }}</code
                                >
                                <button
                                  type="button"
                                  class="shrink-0 cursor-pointer rounded border border-line-strong bg-surface px-2 py-1 text-xs font-semibold text-fg-soft hover:bg-surface-muted"
                                  [fieldOf]="secret"
                                  [qitsField]="marks.name"
                                  (click)="copyCommand(secret)"
                                  data-copy-command
                                >
                                  {{ copiedSecret() === secret.name ? 'Copied' : 'Copy command' }}
                                </button>
                              </div>
                            </div>
                          }
                        </article>
                      }
                    </div>
                  }
                </section>
              </div>
            }
          </ui-spinner>
        }
      </app-page-layout>
    </div>
  `,
})
export class SystemEgressSecretsPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  /** Test stored secret: the probe answered (accepted or refused), or the door refused/failed. */
  protected readonly testing = outcomes('test-egress-secret', {
    tested: stay(),
    refused: stay(),
  });

  /** Manage a harness OAuth login: opens `/agent-configuration`. */
  protected readonly agentConfiguration = outcomes('open-egress-secret-agent-configuration', {
    open: exit('agent-configuration'),
  });

  /** Unified egress secret inventory; read again after a deployment went live or failed. */
  protected readonly secrets = qitsResource(EGRESS_SECRETS, () => (this.browser ? {} : undefined), {
    refreshOn: { names: DEPLOYMENT_EVENTS, debounceMs: 1_000 },
  });

  private readonly testWrite = qitsMutation(TEST_EGRESS_SECRET_OP, {
    offline: 'online-only',
    affects: () => [this.secrets],
  });

  /** URL fragment naming a secret (`#<SECRET_NAME>`). */
  private readonly fragment = toSignal(
    inject(ActivatedRoute, { optional: true })?.fragment ?? of(null),
    { initialValue: null },
  );

  /** The read's answer; empty list while unloaded. */
  protected readonly answer = computed(
    (): EgressSecretList =>
      (this.secrets.hasValue() ? this.secrets.value() : undefined) ?? EMPTY_LIST,
  );

  /** Every registered egress secret, in the server's order. */
  protected readonly inventory = computed((): readonly EgressSecret[] => this.answer().inventory);

  /** The inventory partitioned into its three display sections. */
  private readonly grouped = computed(() => groupEgressSecrets(this.inventory()));

  protected readonly grantSecrets = computed(() => this.grouped().grantSecrets);
  protected readonly harnessOAuth = computed(() => this.grouped().harnessOAuth);
  protected readonly oauthClientSecrets = computed(() => this.grouped().oauthClientSecrets);

  protected readonly state = computed((): LoadState => loadState(this.secrets));

  /** A 403 on the read: the viewer's roles may not read egress secrets. */
  protected readonly refused = computed(() => {
    const error = this.secrets.status() === 'error' ? this.secrets.error() : undefined;
    return error instanceof QitsApiError && error.status === 403;
  });

  /** Unified summary caption above the sections: `6 secrets, 1 refused`. */
  protected readonly caption = computed(() => egressSecretCaption(this.inventory()));

  /** Secret currently being probed, if any. */
  protected readonly testingSecret = signal<string | null>(null);

  /** Secret whose CLI command was just copied. */
  protected readonly copiedSecret = signal<string | null>(null);

  /** Latest probe outcome per secret name. */
  private readonly probeResults = signal<Readonly<Record<string, ProbeOutcome>>>({});

  /** Refresh: re-reads the list on demand. */
  protected readonly actions: readonly Action[] = [
    { label: 'Refresh', variant: 'muted', callback: () => this.secrets.reload() },
  ];

  protected readonly marks = MARKS;
  protected readonly statusBadge = secretStatusBadge;
  protected readonly kindLabel = secretKindLabel;
  protected readonly anchor = secretAnchor;
  protected readonly tokenLabel = createTokenLabel;
  protected readonly instant = formatInstant;
  protected readonly sectionCount = (count: number) => plural(count, 'secret');

  constructor() {
    if (!this.browser) return;
    let scrolledTo: string | null = null;
    effect(() => {
      const target = this.fragment();
      if (!target || target === scrolledTo) return;
      if (!this.inventory().some((s) => s.name === target)) return;
      scrolledTo = target;
      afterNextRender(
        () =>
          this.document.getElementById(secretAnchor(target))?.scrollIntoView?.({ block: 'start' }),
        { injector: this.injector },
      );
    });
  }

  /** Whether `name` is the secret named in the URL's `#<SECRET>` fragment. */
  protected isTargeted(name: string): boolean {
    return this.fragment() === name;
  }

  /** Project slug owning `issue`, from its qualified id first (`projectOfItem`), else `fallback`. */
  protected issueProject(issue: string, fallback: string | null | undefined): string {
    return projectOfItem(issue) ?? fallback ?? 'qits';
  }

  /** Latest probe outcome for `name`, if any. */
  protected probeResult(name: string): ProbeOutcome | undefined {
    return this.probeResults()[name];
  }

  /** Copies `secret.command` to the clipboard; falls back quietly if unavailable. */
  protected async copyCommand(secret: EgressSecret): Promise<void> {
    try {
      await navigator.clipboard.writeText(secret.command);
      this.copiedSecret.set(secret.name);
    } catch {
      // No clipboard: the command stays selectable.
    }
  }

  /** Probes `secret` at its adopted target using the currently stored value (`{ stored: true }`). */
  protected async testStored(secret: EgressSecret): Promise<void> {
    if (!secret.testable || !secret.configured || this.testingSecret() !== null) return;
    this.testingSecret.set(secret.name);
    try {
      const result = await this.testWrite.run({
        path: { secret: secret.name },
        body: { stored: true },
      });
      if (!result) throw new Error('the probe answered nothing');
      this.probeResults.update((all) => ({
        ...all,
        [secret.name]: { kind: 'result', result },
      }));
      this.testing.tested.reach();
    } catch (error) {
      this.probeResults.update((all) => ({
        ...all,
        [secret.name]: { kind: 'error', message: egressTestRefusal(error) },
      }));
      this.testing.refused.reach();
    } finally {
      this.testingSecret.set(null);
    }
  }
}

/** The data marks of what the page derives (each a class constant, as the rule reads). */
const MARKS = {
  count: { derived: ['inventory'] },
  name: { derived: ['name'] },
  kind: { derived: ['kind'] },
  status: { derived: ['status'] },
  projectSlug: { derived: ['projectSlug'] },
  configured: { derived: ['configured'] },
  expiresAt: { derived: ['expiresAt'] },
  refreshExpiresAt: { derived: ['refreshExpiresAt'] },
  lastRefreshAt: { derived: ['lastRefreshAt'] },
  refusals: { derived: ['consecutive401', 'last401At'] },
  lastAcceptedAt: { derived: ['lastAcceptedAt'] },
  probe: { derived: ['lastProbeAt', 'lastProbeStatus'] },
  routes: { derived: ['routes'] },
  createTokenUrl: { derived: ['createTokenUrl', 'provider'] },
  managePath: { derived: ['managePath'] },
} as const;
