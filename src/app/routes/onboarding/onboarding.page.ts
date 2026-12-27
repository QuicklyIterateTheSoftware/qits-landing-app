import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { QitsApiError, QitsEntity, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import type { Kind, State } from '../../api/onboarding';
import {
  DEFAULT_TTL,
  KIND_LABELS,
  LABEL_MAX,
  mintBlocked,
  mintBody,
  mintRefusal,
  MINTED_KINDS,
  newestFirst,
  READ_FORBIDDEN,
  revokeRefusal,
  shortId,
  TOKEN_KINDS,
  TOKEN_STATES,
  TTL_CHOICES,
} from '$core/onboarding/onboarding';
import type { AuditEntry, MintedToken, TokenEntry } from '$core/onboarding/onboarding.consumes';
import {
  AUDIT_LIST,
  TOKEN_LIST,
  TOKEN_MINT,
  TOKEN_REVOKE,
} from '$core/onboarding/onboarding.operations';
import { utcMinute } from '$core/projects/release-requests';
import { loadState } from '$core/resources/load-state';
import { TARGET_ROWS } from '$core/system/targets.operations';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { CopyText } from '$patterns/workspaces/copy-text/copy-text';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { QrCode } from '$ui/components/qr-code/qr-code';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** A token's state, as a chip's tone. */
function stateTone(state: string | undefined): ChipTone {
  switch (state) {
    case 'ACTIVE':
      return 'ok';
    case 'REDEEMED':
      return 'neutral';
    case 'EXPIRED':
      return 'waiting';
    case 'REVOKED':
      return 'failed';
    default:
      return 'neutral';
  }
}

/** An audit entry's outcome, as a chip's tone. */
function outcomeTone(outcome: string | undefined): ChipTone {
  switch (outcome) {
    case 'OK':
      return 'ok';
    case 'REFUSED':
      return 'waiting';
    case 'FAILED':
      return 'failed';
    default:
      return 'neutral';
  }
}

/**
 * The one line to show and copy. A TARGET's comes from qits-system with its token already in it;
 * any other kind's is the service's `curl -fsSL -H 'Qits-Key: <key>' <base> | sh` (the download key
 * since qits-5197), which gets the token as
 * `QITS_ONBOARDING_TOKEN='<token>'` before `sh`, so the script does not ask for it.
 */
function oneLineOf(minted: MintedToken): string {
  const line = minted.line ?? '';
  if (minted.kind === 'TARGET' || !minted.token) return line;
  const quoted = `'${minted.token.replaceAll("'", "'\\''")}'`;
  return line.replace(/\|\s*sh\s*$/, `| QITS_ONBOARDING_TOKEN=${quoted} sh`);
}

/** A select's or input's value, from its event. */
function valueOf(event: Event): string {
  return (event.target as HTMLInputElement | HTMLSelectElement).value;
}

/** Whether a read failed with a 403: the viewer's roles may not read it. */
function forbidden(read: { status(): string; error(): unknown }): boolean {
  if (read.status() !== 'error') return false;
  const error = read.error();
  return error instanceof QitsApiError && error.status === 403;
}

/**
 * The Onboarding page, at `/onboarding` (qits-4234, epic qits-2749): qits-onboarding's one-time
 * tokens, which buy a computer or a target a tunnel once, on the public redeem page or with the
 * one-line script, without a tunnel to begin with. Phones and people get none any more (qits-5480):
 * they connect by a link of the idp, from Add device on the Network access page and from Invite a
 * person on the Users page, which the page names. Computers and targets stay here until qits-5485.
 * The tokens of every kind minted before are still listed, revoked and audited. Open to anyone
 * signed in, with no project open; reading needs qits:admin, qits:system or qits:agent, minting and
 * revoking qits:admin or qits:system.
 *
 * It reads through `qitsResource` and writes through `qitsMutation` (`onboarding.operations.ts`),
 * in the browser only (the server render has no session to send, so every params stays
 * `undefined` there):
 *
 * - **Mint**: kind (WORKSTATION or TARGET), label (1 to 64 characters), TTL (1h to 7d, 24h by
 *   default) and, for a TARGET, the target, chosen from qits-system's targets (`TARGET_ROWS`, read
 *   once TARGET is chosen). `minting` (`TOKEN_MINT`) sends them and reads the tokens and the audit
 *   again. The answer is shown once (`minted`): the token, the redeem page (`pageUrl`, the token in
 *   its fragment) as a link and a QR code, and the one-line command (`line`), each with Copy. Done
 *   and leaving the page drop the answer; it is never stored or marked. A refusal says the role (403)
 *   or the service's own `detail`.
 * - **Tokens** (`tokens`, `TOKEN_LIST`), newest first: label, kind, state, minted by and at,
 *   expires, redeemed and the peer it bought. The State and Kind filters narrow the read
 *   (`?state=`, `?kind=`). Revoke on an ACTIVE row asks first ("Confirm revoke?"), then `revoking`
 *   (`TOKEN_REVOKE`), which reads the tokens and the audit again; a refusal shows under the table
 *   (403 the role, 409 no longer active, 404 gone). Audit on a row narrows the Audit table to it.
 * - **Audit** (`audit`, `AUDIT_LIST`, `?tokenId=` while one token's is shown, its row's Audit then
 *   saying Audit shown, Show all back to every entry), newest first: when,
 *   operation, outcome, kind, actor, token (its label where the Tokens table holds it), reason or
 *   detail and peer.
 *
 * A 403 on a read says the read roles, as the System pages do; any other failure says the read
 * failed, with Retry.
 *
 * Marks (qits-2141): each token row its token (`qitsEntity` by `id`, its source `tokens`), each
 * audit row its entry (by `id`, source `audit`), each target option its target; each value its
 * field or the fields it is derived from. The minted token is a write's answer, shown once: it
 * carries none.
 *
 * Staleness (qits-1270): none yet. qits-onboarding sends no domain event, so the page reads again
 * only after its own mint or revoke, on Refresh and on Retry; a redeem elsewhere shows on Refresh.
 */
@Component({
  selector: 'app-onboarding-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    CopyText,
    EmptyText,
    LoadFailure,
    PageLayoutComponent,
    QitsEntity,
    QitsField,
    QrCode,
    Spinner,
  ],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Onboarding" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          One-time tokens that bring a computer or a target onto the private network without a
          tunnel to begin with. A token is redeemed once, on the public redeem page or with the
          one-line command, and is shown only when it is minted.
        </p>
        <p class="mt-0 mb-4 text-sm text-fg-soft" data-phones-and-people>
          A phone needs no token: Add device on the Network access page shows a link that connects
          it. A new person gets a link too: Invite a person on the Users page.
        </p>

        <section
          class="mb-6 rounded-md border border-line bg-surface px-4 py-3"
          aria-labelledby="mint-heading"
          data-mint
        >
          <h2 id="mint-heading" class="m-0 mb-2 text-base font-semibold text-fg">Mint a token</h2>
          @if (minted(); as token) {
            <div data-minted>
              <p class="mt-0 mb-2 text-sm text-fg-soft">
                <strong class="text-fg">{{ token.label }}</strong> ({{ kindName(token.kind) }}) can
                be redeemed once until {{ when(token.expiresAt) }}.
              </p>
              <p
                class="mt-0 mb-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
                role="note"
              >
                This token is shown once and stored nowhere: once you close it, it is gone. If it is
                lost, revoke it below and mint another.
              </p>
              <div class="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
                <div>
                  <ui-qr-code
                    class="w-64 max-w-full"
                    [text]="token.pageUrl ?? ''"
                    [label]="'Redeem page of ' + token.label"
                  />
                </div>
                <div class="min-w-0">
                  <h3 class="mt-0 mb-1 text-sm font-semibold text-fg">One line</h3>
                  <p class="mt-0 mb-1 text-xs text-fg-muted">
                    @if (token.kind === 'TARGET') {
                      Run it on the node, as root: it installs the node helper and joins the node.
                    } @else {
                      Run it on the machine to bring on. It carries the token, so treat it like the
                      token: it works once.
                    }
                  </p>
                  <app-copy-text [text]="lineOf(token)" label="Copy" data-minted-line />
                  <h3 class="mt-3 mb-1 text-sm font-semibold text-fg">Redeem page</h3>
                  <p class="mt-0 mb-1 text-xs text-fg-muted">
                    Open it on the machine: it makes the machine’s keys there and shows its
                    WireGuard config.
                  </p>
                  <app-copy-text [text]="token.pageUrl ?? ''" label="Copy" data-minted-page />
                  <h3 class="mt-3 mb-1 text-sm font-semibold text-fg">Token</h3>
                  <app-copy-text [text]="token.token ?? ''" label="Copy" data-minted-token />
                  <div class="mt-3 flex flex-wrap gap-1">
                    <ui-action-button [action]="done" />
                  </div>
                </div>
              </div>
            </div>
          } @else {
            <div class="grid gap-3 md:grid-cols-2">
              <label class="flex flex-col gap-1 text-sm text-fg-soft">
                Kind
                <select
                  class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
                  name="kind"
                  [disabled]="minting()"
                  (change)="chooseKind(value($event))"
                >
                  @for (option of mintedKinds; track option) {
                    <option [value]="option" [selected]="option === kind()">
                      {{ kindName(option) }}
                    </option>
                  }
                </select>
              </label>
              <label class="flex flex-col gap-1 text-sm text-fg-soft">
                Label
                <input
                  class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
                  type="text"
                  name="label"
                  placeholder="alice’s laptop"
                  autocomplete="off"
                  [attr.maxlength]="labelMax"
                  [value]="label()"
                  [disabled]="minting()"
                  (input)="label.set(value($event))"
                  (keydown.enter)="mint()"
                />
              </label>
              <label class="flex flex-col gap-1 text-sm text-fg-soft">
                Valid for
                <select
                  class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
                  name="ttl"
                  [disabled]="minting()"
                  (change)="ttl.set(value($event))"
                >
                  @for (choice of ttls; track choice.ttl) {
                    <option [value]="choice.ttl" [selected]="choice.ttl === ttl()">
                      {{ choice.label }}
                    </option>
                  }
                </select>
              </label>
              @if (kind() === 'TARGET') {
                <label class="flex flex-col gap-1 text-sm text-fg-soft" data-target-picker>
                  Target
                  <select
                    class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
                    name="target"
                    [disabled]="minting() || !targets.hasValue()"
                    (change)="targetId.set(value($event))"
                  >
                    <option value="" [selected]="targetId() === ''">
                      {{ targetsState() === 'loaded' ? 'Choose a target' : targetsNote() }}
                    </option>
                    @for (target of targetList(); track target.id) {
                      <option
                        [value]="target.id"
                        [selected]="target.id === targetId()"
                        [qitsEntity]="target"
                        entityKey="id"
                        [entitySource]="targets"
                        [fieldOf]="target"
                        [qitsField]="{ derived: ['name', 'id'] }"
                      >
                        {{ target.name || target.id }}
                      </option>
                    }
                  </select>
                </label>
              }
            </div>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <ui-action-button [action]="mintAction()" />
              @if (blocked(); as why) {
                <span class="text-xs text-fg-muted" data-mint-blocked>{{ why }}</span>
              }
            </div>
            @if (mintFailure(); as failure) {
              <p class="mt-2 mb-0 text-sm text-danger" role="alert" data-mint-refusal>
                {{ failure }}
              </p>
            }
          }
        </section>

        <section class="mb-6" aria-labelledby="tokens-heading" data-tokens>
          <h2 id="tokens-heading" class="m-0 mb-2 text-base font-semibold text-fg">Tokens</h2>
          <div class="mb-3 flex flex-wrap gap-3">
            <label class="flex items-center gap-2 text-sm text-fg-soft">
              State
              <select
                class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
                name="state-filter"
                (change)="filterState(value($event))"
              >
                <option value="" [selected]="stateFilter() === ''">All</option>
                @for (option of states; track option) {
                  <option [value]="option" [selected]="option === stateFilter()">
                    {{ lower(option) }}
                  </option>
                }
              </select>
            </label>
            <label class="flex items-center gap-2 text-sm text-fg-soft">
              Kind
              <select
                class="h-8 rounded-md border border-line-strong bg-surface px-2 text-sm text-fg"
                name="kind-filter"
                (change)="filterKind(value($event))"
              >
                <option value="" [selected]="kindFilter() === ''">All</option>
                @for (option of kinds; track option) {
                  <option [value]="option" [selected]="option === kindFilter()">
                    {{ lower(option) }}
                  </option>
                }
              </select>
            </label>
          </div>
          @if (tokensForbidden()) {
            <p
              role="alert"
              class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
              data-forbidden
            >
              {{ readForbidden }}
            </p>
          } @else {
            <ui-load-failure
              message="The tokens could not be read."
              [class.hidden]="tokensState() !== 'error'"
              (retry)="tokens.reload()"
            />
            <ui-spinner
              [state]="tokensState()"
              class="min-h-16"
              [class.hidden]="tokensState() === 'error'"
            >
              @if (tokenRows().length > 0) {
                <div class="relative overflow-x-auto">
                  <table class="w-full border-collapse text-left text-sm" aria-label="Tokens">
                    <thead>
                      <tr class="border-b border-line text-xs text-fg-muted">
                        <th class="py-1.5 pr-3 font-semibold">Label</th>
                        <th class="py-1.5 pr-3 font-semibold">Kind</th>
                        <th class="py-1.5 pr-3 font-semibold">State</th>
                        <th class="py-1.5 pr-3 font-semibold">Minted</th>
                        <th class="py-1.5 pr-3 font-semibold">Expires</th>
                        <th class="py-1.5 pr-3 font-semibold">Redeemed</th>
                        <th class="py-1.5 pr-3 font-semibold">Peer</th>
                        <th class="py-1.5 font-semibold"><span class="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (token of tokenRows(); track token.id) {
                        <tr
                          class="border-b border-line-subtle align-top"
                          [attr.data-token]="token.id"
                          [qitsEntity]="token"
                          entityKey="id"
                          [entitySource]="tokens"
                        >
                          <td
                            class="py-1.5 pr-3 font-medium text-fg"
                            [fieldOf]="token"
                            qitsField="label"
                          >
                            {{ token.label }}
                          </td>
                          <td
                            class="py-1.5 pr-3"
                            [fieldOf]="token"
                            [qitsField]="{ derived: ['kind'] }"
                          >
                            {{ lower(token.kind) }}
                          </td>
                          <td class="py-1.5 pr-3">
                            <ui-chip
                              [label]="lower(token.state)"
                              [tone]="stateTone(token.state)"
                              [fieldOf]="token"
                              [qitsField]="{ derived: ['state'] }"
                            />
                          </td>
                          <td
                            class="py-1.5 pr-3 text-fg-soft"
                            [fieldOf]="token"
                            [qitsField]="{ derived: ['mintedBy', 'mintedAt'] }"
                          >
                            <span class="block">{{ token.mintedBy }}</span>
                            <span class="block text-xs whitespace-nowrap text-fg-muted">{{
                              when(token.mintedAt)
                            }}</span>
                          </td>
                          <td
                            class="py-1.5 pr-3 whitespace-nowrap text-fg-soft"
                            [fieldOf]="token"
                            [qitsField]="{ derived: ['expiresAt'] }"
                          >
                            {{ when(token.expiresAt) }}
                          </td>
                          <td
                            class="py-1.5 pr-3 whitespace-nowrap text-fg-soft"
                            [fieldOf]="token"
                            [qitsField]="{ derived: ['redeemedAt'] }"
                          >
                            {{ token.redeemedAt ? when(token.redeemedAt) : '—' }}
                          </td>
                          <td
                            class="py-1.5 pr-3 text-fg-soft"
                            [fieldOf]="token"
                            [qitsField]="{ derived: ['peerName', 'peerId'] }"
                          >
                            {{ token.peerName || shortId(token.peerId) || '—' }}
                          </td>
                          <td class="py-1.5">
                            <div class="flex flex-wrap justify-end gap-1">
                              <ui-action-button
                                [action]="auditAction(token)"
                                [fieldOf]="token"
                                [qitsField]="{ derived: ['id'] }"
                              />
                              @if (token.state === 'ACTIVE') {
                                <ui-action-button
                                  [action]="revokeAction(token)"
                                  [fieldOf]="token"
                                  [qitsField]="{ derived: ['id'] }"
                                />
                                @if (confirming() === token.id) {
                                  <ui-action-button [action]="cancel" />
                                }
                              }
                            </div>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p uiEmptyText class="m-0 px-3 py-4 text-sm text-fg-muted" data-no-tokens>
                  {{ filtered() ? 'No token matches these filters.' : 'No token minted yet.' }}
                </p>
              }
            </ui-spinner>
            @if (revokeFailure(); as failure) {
              <p class="mt-2 mb-0 text-sm text-danger" role="alert" data-revoke-refusal>
                {{ failure }}
              </p>
            }
          }
        </section>

        <section aria-labelledby="audit-heading" data-audit>
          <div class="mb-2 flex flex-wrap items-center gap-2">
            <h2 id="audit-heading" class="m-0 text-base font-semibold text-fg">
              {{ auditToken() ? 'Audit of one token' : 'Audit' }}
            </h2>
            @if (auditToken()) {
              <ui-action-button [action]="allAudit" />
            }
          </div>
          @if (auditForbidden()) {
            <p
              role="alert"
              class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            >
              {{ readForbidden }}
            </p>
          } @else {
            <ui-load-failure
              message="The audit could not be read."
              [class.hidden]="auditState() !== 'error'"
              (retry)="audit.reload()"
            />
            <ui-spinner
              [state]="auditState()"
              class="min-h-16"
              [class.hidden]="auditState() === 'error'"
            >
              @if (auditRows().length > 0) {
                <div class="overflow-x-auto">
                  <table class="w-full border-collapse text-left text-sm" aria-label="Audit">
                    <thead>
                      <tr class="border-b border-line text-xs text-fg-muted">
                        <th class="py-1.5 pr-3 font-semibold">When</th>
                        <th class="py-1.5 pr-3 font-semibold">Operation</th>
                        <th class="py-1.5 pr-3 font-semibold">Outcome</th>
                        <th class="py-1.5 pr-3 font-semibold">Kind</th>
                        <th class="py-1.5 pr-3 font-semibold">Actor</th>
                        <th class="py-1.5 pr-3 font-semibold">Token</th>
                        <th class="py-1.5 pr-3 font-semibold">Reason</th>
                        <th class="py-1.5 font-semibold">Peer</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (entry of auditRows(); track entry.id) {
                        <tr
                          class="border-b border-line-subtle align-top"
                          [attr.data-audit-entry]="entry.id"
                          [qitsEntity]="entry"
                          entityKey="id"
                          [entitySource]="audit"
                        >
                          <td
                            class="py-1.5 pr-3 whitespace-nowrap text-fg-soft"
                            [fieldOf]="entry"
                            [qitsField]="{ derived: ['at'] }"
                          >
                            {{ when(entry.at) }}
                          </td>
                          <td
                            class="py-1.5 pr-3 font-medium text-fg"
                            [fieldOf]="entry"
                            qitsField="operation"
                          >
                            {{ entry.operation }}
                          </td>
                          <td class="py-1.5 pr-3">
                            <ui-chip
                              [label]="lower(entry.outcome)"
                              [tone]="outcomeTone(entry.outcome)"
                              [fieldOf]="entry"
                              [qitsField]="{ derived: ['outcome'] }"
                            />
                          </td>
                          <td
                            class="py-1.5 pr-3"
                            [fieldOf]="entry"
                            [qitsField]="{ derived: ['kind'] }"
                          >
                            {{ lower(entry.kind) || '—' }}
                          </td>
                          <td
                            class="py-1.5 pr-3 break-all text-fg-soft"
                            [fieldOf]="entry"
                            qitsField="actor"
                          >
                            {{ entry.actor }}
                          </td>
                          <td
                            class="py-1.5 pr-3 text-fg-soft"
                            [fieldOf]="entry"
                            [qitsField]="{ derived: ['tokenId'] }"
                          >
                            {{ tokenName(entry) }}
                          </td>
                          <td
                            class="py-1.5 pr-3 text-fg-soft"
                            [fieldOf]="entry"
                            [qitsField]="{ derived: ['reason', 'detail'] }"
                          >
                            {{ reasonOf(entry) }}
                          </td>
                          <td
                            class="py-1.5 text-fg-soft"
                            [fieldOf]="entry"
                            [qitsField]="{ derived: ['peerId'] }"
                          >
                            {{ shortId(entry.peerId) || '—' }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p uiEmptyText class="m-0 px-3 py-4 text-sm text-fg-muted" data-no-audit>
                  Nothing audited yet.
                </p>
              }
            </ui-spinner>
          }
        </section>
      </app-page-layout>
    </div>
  `,
})
export class OnboardingPage {
  /** No read in the server render: it has no session to send. */
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  protected readonly kinds = TOKEN_KINDS;
  protected readonly mintedKinds = MINTED_KINDS;
  protected readonly states = TOKEN_STATES;
  protected readonly ttls = TTL_CHOICES;
  protected readonly labelMax = LABEL_MAX;
  protected readonly readForbidden = READ_FORBIDDEN;
  protected readonly shortId = shortId;
  protected readonly stateTone = stateTone;
  protected readonly outcomeTone = outcomeTone;
  protected readonly value = valueOf;
  protected readonly lineOf = oneLineOf;

  /** The mint form, as typed and chosen. */
  protected readonly kind = signal<Kind>(MINTED_KINDS[0]);
  protected readonly label = signal('');
  protected readonly ttl = signal(DEFAULT_TTL);
  protected readonly targetId = signal('');
  /** Whether a mint is under way. */
  protected readonly minting = signal(false);
  /** Why the last mint was refused. */
  protected readonly mintFailure = signal<string | null>(null);
  /** The token just minted: shown once, until Done or leaving the page. */
  protected readonly minted = signal<MintedToken | null>(null);

  /** The Tokens table's filters; `''` is All. */
  protected readonly stateFilter = signal<State | ''>('');
  protected readonly kindFilter = signal<Kind | ''>('');
  /** The row whose Revoke waits for its confirmation. */
  protected readonly confirming = signal<string | null>(null);
  /** The row whose revoke is in flight. */
  protected readonly pending = signal<string | null>(null);
  /** Why the last revoke was refused. */
  protected readonly revokeFailure = signal<string | null>(null);
  /** The token whose audit the Audit table shows, or null for every entry. */
  protected readonly auditToken = signal<string | null>(null);

  /** The tokens, narrowed by the filters. */
  protected readonly tokens = qitsResource(TOKEN_LIST, () => {
    if (!this.browser) return undefined;
    const state = this.stateFilter();
    const kind = this.kindFilter();
    return state || kind
      ? { query: { ...(state ? { state } : {}), ...(kind ? { kind } : {}) } }
      : {};
  });

  /** The audit, or one token's. */
  protected readonly audit = qitsResource(AUDIT_LIST, () => {
    if (!this.browser) return undefined;
    const tokenId = this.auditToken();
    return tokenId ? { query: { tokenId } } : {};
  });

  /** qits-system's targets, for a TARGET token's picker: read once TARGET is chosen. */
  protected readonly targets = qitsResource(TARGET_ROWS, () =>
    this.browser && this.kind() === 'TARGET' ? {} : undefined,
  );

  /** Mints a token, then reads the tokens and the audit again, so its row and MINT show. */
  private readonly mintingToken = qitsMutation(TOKEN_MINT, {
    affects: () => [this.tokens, this.audit],
  });

  /** Revokes a token, then reads the tokens and the audit again. */
  private readonly revoking = qitsMutation(TOKEN_REVOKE, {
    affects: () => [this.tokens, this.audit],
  });

  constructor() {
    // Leaving the page drops a token still shown.
    inject(DestroyRef).onDestroy(() => this.minted.set(null));
  }

  protected readonly tokensState = computed((): LoadState => loadState(this.tokens));
  protected readonly auditState = computed((): LoadState => loadState(this.audit));
  protected readonly targetsState = computed((): LoadState => loadState(this.targets));
  protected readonly tokensForbidden = computed(() => forbidden(this.tokens));
  protected readonly auditForbidden = computed(() => forbidden(this.audit));

  protected readonly tokenRows = computed(
    (): readonly TokenEntry[] => (this.tokens.hasValue() ? this.tokens.value()?.tokens : []) ?? [],
  );

  protected readonly auditRows = computed((): readonly AuditEntry[] =>
    newestFirst((this.audit.hasValue() ? this.audit.value()?.entries : []) ?? []),
  );

  protected readonly targetList = computed(() =>
    this.targets.hasValue() ? (this.targets.value() ?? []) : [],
  );

  protected readonly filtered = computed(() => !!(this.stateFilter() || this.kindFilter()));

  /** Each token's label, by id, as the Tokens table holds it. */
  private readonly labels = computed(
    () => new Map(this.tokenRows().map((token) => [token.id ?? '', token.label ?? ''])),
  );

  /** What the target picker's empty option says while the targets are not listed. */
  protected readonly targetsNote = computed(() =>
    this.targetsState() === 'error' ? 'The targets could not be read' : 'Reading the targets…',
  );

  /** Why the form cannot be minted yet, or null. */
  protected readonly blocked = computed(() =>
    mintBlocked({
      kind: this.kind(),
      label: this.label(),
      ttl: this.ttl(),
      targetId: this.targetId(),
    }),
  );

  protected readonly mintAction = computed((): Action => ({
    label: this.minting() ? 'Minting…' : 'Mint',
    variant: 'success',
    disabled: this.minting() || this.blocked() !== null,
    callback: () => void this.mint(),
  }));

  /** Closes the shown token: it is dropped with it. */
  protected readonly done: Action = {
    label: 'Done',
    variant: 'success',
    callback: () => this.minted.set(null),
  };

  protected readonly cancel: Action = {
    label: 'Cancel',
    variant: 'muted',
    callback: () => this.confirming.set(null),
  };

  /** Back to every audit entry. */
  protected readonly allAudit: Action = {
    label: 'Show all',
    variant: 'muted',
    callback: () => this.auditToken.set(null),
  };

  /** The page's action: Refresh reads the tokens and the audit again. */
  protected readonly actions: readonly Action[] = [
    {
      label: 'Refresh',
      variant: 'muted',
      callback: () => {
        this.tokens.reload();
        this.audit.reload();
      },
    },
  ];

  protected readonly when = (instant: string | null | undefined) => utcMinute(instant ?? undefined);

  protected kindName(kind: string | undefined): string {
    return kind && kind in KIND_LABELS ? KIND_LABELS[kind as Kind] : (kind ?? '');
  }

  protected lower(value: string | null | undefined): string {
    return (value ?? '').toLowerCase();
  }

  protected chooseKind(kind: string): void {
    if ((MINTED_KINDS as readonly string[]).includes(kind)) this.kind.set(kind as Kind);
    if (kind !== 'TARGET') this.targetId.set('');
  }

  protected filterState(state: string): void {
    this.confirming.set(null);
    this.stateFilter.set(
      (TOKEN_STATES as readonly string[]).includes(state) ? (state as State) : '',
    );
  }

  protected filterKind(kind: string): void {
    this.confirming.set(null);
    this.kindFilter.set((TOKEN_KINDS as readonly string[]).includes(kind) ? (kind as Kind) : '');
  }

  /** The token an audit entry names: its label where the Tokens table holds it, else its id. */
  protected tokenName(entry: AuditEntry): string {
    if (!entry.tokenId) return '—';
    return this.labels().get(entry.tokenId) || shortId(entry.tokenId);
  }

  /** Why an entry ended as it did: its reason, then its detail. */
  protected reasonOf(entry: AuditEntry): string {
    return [entry.reason, entry.detail].filter(Boolean).join(': ') || '—';
  }

  /** Narrows the Audit table to `token`; the narrowed row's says so. */
  protected auditAction(token: TokenEntry): Action {
    const shown = this.auditToken() === token.id;
    return {
      label: shown ? 'Audit shown' : 'Audit',
      variant: 'muted',
      disabled: shown,
      callback: () => this.auditToken.set(token.id ?? null),
    };
  }

  protected revokeAction(token: TokenEntry): Action {
    const confirming = this.confirming() === token.id;
    return {
      label: this.pending() === token.id ? 'Revoking…' : confirming ? 'Confirm revoke?' : 'Revoke',
      variant: confirming ? 'danger' : 'muted',
      disabled: this.pending() !== null,
      callback: () =>
        void (confirming ? this.revoke(token) : this.confirming.set(token.id ?? null)),
    };
  }

  /** Mints the form's token and shows the answer once. */
  protected async mint(): Promise<void> {
    if (!this.browser || this.minting()) return;
    const form = {
      kind: this.kind(),
      label: this.label(),
      ttl: this.ttl(),
      targetId: this.targetId(),
    };
    if (mintBlocked(form) !== null) return;
    this.mintFailure.set(null);
    this.minting.set(true);
    try {
      const token = await this.mintingToken.run({ body: mintBody(form) });
      if (!token?.token) {
        this.mintFailure.set(mintRefusal(undefined, 200));
        return;
      }
      this.label.set('');
      this.minted.set(token);
    } catch (error) {
      this.mintFailure.set(
        error instanceof QitsApiError
          ? mintRefusal(error.error, error.status)
          : mintRefusal(undefined, undefined),
      );
    } finally {
      this.minting.set(false);
    }
  }

  private async revoke(token: TokenEntry): Promise<void> {
    const id = token.id;
    if (!id) return;
    this.confirming.set(null);
    this.revokeFailure.set(null);
    this.pending.set(id);
    try {
      const revoked = await this.revoking.run({ path: { id } });
      // A 2xx that does not answer the token REVOKED is refused all the same.
      if (revoked?.state !== 'REVOKED') this.revokeFailure.set(revokeRefusal(undefined, 200));
    } catch (error) {
      this.revokeFailure.set(
        error instanceof QitsApiError
          ? revokeRefusal(error.error, error.status)
          : revokeRefusal(undefined, undefined),
      );
      // A token no longer active or gone: the table shows what it is now.
      if (error instanceof QitsApiError && (error.status === 409 || error.status === 404)) {
        this.tokens.reload();
      }
    } finally {
      this.pending.set(null);
    }
  }
}
