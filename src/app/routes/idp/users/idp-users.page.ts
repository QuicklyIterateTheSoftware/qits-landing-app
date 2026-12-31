import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import {
  errorStatus,
  INVITATION_STATES,
  type InvitationLink,
  invitationLinkOf,
  invitationPurpose,
  readErrorStatus,
} from '$core/idp/idp-admin';
import type { IdpInvitation, IdpUser } from '$core/idp/idp-admin.consumes';
import {
  IDP_INVITATIONS,
  IDP_INVITE_USER,
  IDP_REVOKE_INVITATION,
  IDP_USERS,
} from '$core/idp/idp-admin.operations';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import { CopyText } from '$patterns/workspaces/copy-text/copy-text';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip, type ChipTone } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** Minting a connecting invitation waits up to 15 s for the public door to answer. */
const INVITE_TIMEOUT: { readonly timeout: number; readonly throwOnError?: false } = {
  timeout: 25_000,
};

/**
 * The IdP admin section's Users page (qits-2481, qits-6073), at `/idp/users`:
 * - Lists user accounts and their roles (`GET /idp/api/users`).
 * - Mints one-time invitation links (`POST /idp/api/register-tokens` with `{ connect: true }`),
 *   held in memory only and cleared on Done and on destroy.
 * - Lists all register/device tokens (`GET /idp/api/register-tokens`) and revokes open ones
 *   (`DELETE /idp/api/register-tokens/{id}`) after an inline keyboard-focused confirmation.
 */
@Component({
  selector: 'app-idp-users-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
    CopyText,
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
      <app-page-layout title="Users" [actions]="actions">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          The people with an account on this identity provider, and their roles.
        </p>

        @if (usersErrorStatus() === 403) {
          <p
            class="m-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
            role="alert"
            data-users-forbidden
          >
            Only an account with the qits:admin role can see the users.
          </p>
        } @else if (usersErrorStatus() === 401) {
          <p
            class="m-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
            role="alert"
            data-users-unauthenticated
          >
            You are not signed in. Sign in again and reload the page.
          </p>
        } @else if (usersState() === 'error') {
          <ui-load-failure message="The users could not be read." (retry)="users.reload()" />
        }

        <ui-spinner
          [state]="usersState()"
          class="min-h-24"
          [class.hidden]="usersState() === 'error'"
        >
          @if (userRows().length === 0) {
            <p
              uiEmptyText
              role="status"
              class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
              data-users-empty
            >
              There are no users. A person gets an account by spending a register token.
            </p>
          } @else {
            <div class="overflow-x-auto">
              <table
                class="w-full border-collapse text-left text-sm max-sm:block"
                aria-label="Users"
              >
                <thead class="max-sm:hidden">
                  <tr class="border-b border-line text-xs text-fg-muted">
                    <th scope="col" class="py-1.5 pr-3 font-semibold">Username</th>
                    <th scope="col" class="py-1.5 pr-3 font-semibold">Created</th>
                    <th scope="col" class="py-1.5 font-semibold">Roles</th>
                  </tr>
                </thead>
                <tbody class="max-sm:block" [qitsEntityList]="users">
                  @for (user of userRows(); track user.username) {
                    <tr
                      class="border-b border-line-subtle align-top max-sm:block max-sm:border-line max-sm:py-2.5"
                      [qitsEntity]="user"
                      entityKey="username"
                    >
                      <td
                        class="py-2 pr-3 font-medium break-all text-fg max-sm:block max-sm:py-0.5 max-sm:pr-0"
                        [fieldOf]="user"
                        qitsField="username"
                      >
                        <span class="hidden font-normal text-fg-muted max-sm:inline"
                          >Username: </span
                        >{{ user.username }}
                      </td>
                      <td
                        class="py-2 pr-3 whitespace-nowrap text-fg-soft max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                        [fieldOf]="user"
                        [qitsField]="marks.createdAt"
                      >
                        <span class="hidden text-fg-muted max-sm:inline">Created: </span
                        >{{ instant(user.createdAt) }}
                      </td>
                      <td
                        class="py-2 max-sm:block max-sm:py-0.5"
                        [fieldOf]="user"
                        qitsField="roles"
                      >
                        <span class="hidden text-fg-muted max-sm:inline">Roles: </span>
                        <span class="inline-flex flex-wrap gap-1.5 align-middle">
                          @for (role of user.roles ?? []; track role) {
                            <ui-chip tone="neutral" [label]="role" />
                          } @empty {
                            <span class="text-fg-muted">—</span>
                          }
                        </span>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </ui-spinner>

        <p class="mt-3 mb-0 text-sm text-fg-muted">
          Remove a person with
          <code class="font-mono text-xs text-fg">qits users delete</code>.
        </p>

        <section
          class="mt-8 rounded-md border border-line bg-surface px-4 py-3"
          aria-labelledby="invite-heading"
          data-invite-section
        >
          <h2 id="invite-heading" class="m-0 mb-2 text-base font-semibold text-fg">
            Invite a person
          </h2>
          @if (invited(); as link) {
            <p
              class="mt-0 mb-3 rounded-md border border-warning-line bg-warning-soft px-3 py-2 text-sm text-warning-strong"
              role="note"
              data-invitation-warning
            >
              Whoever opens this link first can connect a device and become an admin here. Send it
              to one person only, and privately. It is shown only this once.
            </p>
            <div class="mb-3" data-invitation-link>
              <app-copy-text [text]="link.url" label="Copy the link" />
            </div>
            <p class="mt-0 mb-3 text-sm text-fg-soft">
              The person opens it on their phone or computer, connects that device, and then makes
              their account. The link ends {{ instant(link.expiresAt) }}, or when you revoke it
              below.
            </p>
            @if (!link.isPublic) {
              <p
                class="mt-0 mb-3 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
                role="alert"
                data-invitation-private
              >
                The public page does not answer now, so this link works only on the private network.
                For somebody outside, revoke it and try again later.
              </p>
            }
            @if (link.cliDownloads.length > 0) {
              <div class="mb-3 text-sm text-fg-soft" data-cli-downloads>
                <p class="m-0 mb-1">
                  CLI download SHA-256 (to verify the binary downloaded from the link):
                </p>
                <ul class="m-0 list-disc pl-5">
                  @for (cli of link.cliDownloads; track cli.platform) {
                    <li class="my-0.5">
                      <span>{{ cli.platform }} ({{ cli.version }})</span>
                      <code class="ml-1.5 font-mono text-xs break-all text-fg select-all">{{
                        cli.sha256
                      }}</code>
                    </li>
                  }
                </ul>
              </div>
            }
            <div class="flex flex-wrap gap-2">
              <ui-action-button [action]="inviteDone" />
            </div>
          } @else {
            <p class="mt-0 mb-3 text-sm text-fg-soft">
              Makes a link for one new person. It connects their first device to the private
              network, and with it they make their account.
            </p>
            <ui-action-button [action]="inviteAction()" />
            @if (inviteFailure(); as failure) {
              <p
                class="mt-3 mb-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
                role="alert"
                data-invite-failure
              >
                {{ failure }}
              </p>
            }
          }
        </section>

        <section
          class="mt-8 border-t border-line pt-6"
          aria-labelledby="invitations-heading"
          data-invitations-section
        >
          <h2 id="invitations-heading" class="m-0 mb-1 text-base font-semibold text-fg">
            Invitations
          </h2>
          <p class="mt-0 mb-4 text-sm text-fg-soft">
            Whoever holds an open one for a new person can register, once, and is then an admin. One
            for a device connects one more device of that user. Revoke those that nobody needs any
            more.
          </p>

          @if (revokeFailure(); as failure) {
            <p
              class="mt-0 mb-3 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
              role="alert"
              data-revoke-failure
            >
              {{ failure }}
            </p>
          }

          @if (invitationsErrorStatus() === 403) {
            <p
              class="m-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
              role="alert"
              data-invitations-forbidden
            >
              Only an account with the qits:admin role can see the invitations.
            </p>
          } @else if (invitationsErrorStatus() === 401) {
            <p
              class="m-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
              role="alert"
              data-invitations-unauthenticated
            >
              You are not signed in. Sign in again and reload the page.
            </p>
          } @else if (invitationsState() === 'error') {
            <ui-load-failure
              message="The invitations could not be read."
              (retry)="invitations.reload()"
            />
          }

          <ui-spinner
            [state]="invitationsState()"
            class="min-h-24"
            [class.hidden]="invitationsState() === 'error'"
          >
            @if (invitationRows().length === 0) {
              <p
                uiEmptyText
                role="status"
                class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                data-invitations-empty
              >
                Nobody has been invited yet.
              </p>
            } @else {
              <div class="overflow-x-auto">
                <table
                  class="w-full border-collapse text-left text-sm max-sm:block"
                  aria-label="Invitations"
                >
                  <thead class="max-sm:hidden">
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th scope="col" class="py-1.5 pr-3 font-semibold">State</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">For</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Made by</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Made</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">End</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">User</th>
                      <th scope="col" class="py-1.5 text-right font-semibold">
                        <span class="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody class="max-sm:block" [qitsEntityList]="invitations">
                    @for (invitation of invitationRows(); track invitation.id) {
                      <tr
                        class="border-b border-line-subtle align-top max-sm:block max-sm:border-line max-sm:py-2.5"
                        [class.text-fg-muted]="invitation.state !== 'OPEN'"
                        [qitsEntity]="invitation"
                        entityKey="id"
                        [attr.data-invitation]="invitation.id"
                      >
                        <td class="py-2 pr-3 max-sm:block max-sm:py-0.5 max-sm:pr-0">
                          <ui-chip
                            [tone]="stateMeta(invitation).tone"
                            [label]="stateMeta(invitation).label"
                            [fieldOf]="invitation"
                            [qitsField]="marks.state"
                          />
                        </td>
                        <td
                          class="py-2 pr-3 break-words max-sm:block max-sm:py-0.5 max-sm:pr-0"
                          [fieldOf]="invitation"
                          [qitsField]="marks.purpose"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">For: </span
                          >{{ purpose(invitation) }}
                        </td>
                        <td
                          class="py-2 pr-3 break-all max-sm:block max-sm:py-0.5 max-sm:pr-0"
                          [fieldOf]="invitation"
                          qitsField="mintedByName"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">Made by: </span
                          >{{ invitation.mintedByName }}
                        </td>
                        <td
                          class="py-2 pr-3 whitespace-nowrap max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                          [fieldOf]="invitation"
                          [qitsField]="marks.createdAt"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">Made: </span
                          >{{ instant(invitation.createdAt) }}
                        </td>
                        <td
                          class="py-2 pr-3 whitespace-nowrap max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                          [fieldOf]="invitation"
                          [qitsField]="marks.end"
                        >
                          @if (invitation.revokedAt) {
                            <span class="hidden text-fg-muted max-sm:inline">Revoked: </span
                            >{{ instant(invitation.revokedAt) }} by {{ invitation.revokedByName }}
                          } @else if (invitation.consumedAt) {
                            <span class="hidden text-fg-muted max-sm:inline">Used: </span
                            >{{ instant(invitation.consumedAt) }}
                          } @else {
                            <span class="hidden text-fg-muted max-sm:inline">Ends: </span
                            >{{ instant(invitation.expiresAt) }}
                          }
                        </td>
                        <td
                          class="py-2 pr-3 break-all max-sm:block max-sm:py-0.5 max-sm:pr-0"
                          [fieldOf]="invitation"
                          [qitsField]="marks.createdUsername"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">User: </span
                          >{{ invitation.createdUsername ?? '—' }}
                        </td>
                        <td
                          class="py-2 text-right max-sm:block max-sm:pt-1.5 max-sm:pb-0 max-sm:text-left max-sm:empty:hidden"
                        >
                          @if (invitation.state === 'OPEN') {
                            <ui-action-button
                              [action]="revokeAction(invitation)"
                              [fieldOf]="invitation"
                              [qitsField]="marks.id"
                            />
                          }
                        </td>
                      </tr>
                      @if (asking() === invitation.id && invitation.state === 'OPEN') {
                        <tr
                          class="border-b border-line-subtle bg-surface-subtle max-sm:block max-sm:border-line max-sm:px-2"
                          [qitsEntity]="invitation"
                          entityKey="id"
                        >
                          <td colspan="7" class="py-2.5 max-sm:block">
                            <div
                              #question
                              class="flex flex-wrap items-center gap-2 focus:outline-none"
                              role="group"
                              tabindex="-1"
                              aria-labelledby="revoke-question"
                              data-revoke-question
                            >
                              <p id="revoke-question" class="m-0 flex-1 basis-64 text-sm text-fg">
                                Revoke the invitation that
                                <span [fieldOf]="invitation" qitsField="mintedByName">{{
                                  invitation.mintedByName
                                }}</span>
                                made on
                                <span [fieldOf]="invitation" [qitsField]="marks.createdAt">{{
                                  instant(invitation.createdAt)
                                }}</span
                                >? Whoever holds it cannot use it any more.
                              </p>
                              <ui-action-button
                                [action]="confirmRevokeAction(invitation)"
                                [fieldOf]="invitation"
                                [qitsField]="marks.id"
                              />
                              <ui-action-button [action]="keepAction" />
                            </div>
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            }
          </ui-spinner>
        </section>
      </app-page-layout>
    </div>
  `,
})
export class IdpUsersPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Users from `qits-idp-service`; browser-only. */
  protected readonly users = qitsResource(IDP_USERS, () => (this.browser ? {} : undefined));

  /** Register/device tokens from `qits-idp-service`; browser-only. */
  protected readonly invitations = qitsResource(IDP_INVITATIONS, () =>
    this.browser ? {} : undefined,
  );

  private readonly inviteMutation = qitsMutation(IDP_INVITE_USER, {
    affects: () => [this.invitations],
  });

  private readonly revokeMutation = qitsMutation(IDP_REVOKE_INVITATION, {
    affects: () => [this.invitations],
  });

  /** One-time invitation link held in memory only, cleared on Done and on destroy. */
  protected readonly invited = signal<InvitationLink | null>(null);
  protected readonly inviteBusy = signal(false);
  protected readonly inviteFailure = signal<string | null>(null);

  /** The invitation whose revocation awaits confirmation. */
  protected readonly asking = signal<string | null>(null);
  protected readonly revoking = signal<string | null>(null);
  protected readonly revokeFailure = signal<string | null>(null);

  private readonly question = viewChild<ElementRef<HTMLElement>>('question');

  protected readonly userRows = computed((): readonly IdpUser[] =>
    this.users.hasValue() ? (this.users.value() ?? []) : [],
  );

  protected readonly invitationRows = computed((): readonly IdpInvitation[] =>
    this.invitations.hasValue() ? (this.invitations.value() ?? []) : [],
  );

  protected readonly usersState = computed((): LoadState => loadState(this.users));
  protected readonly usersErrorStatus = computed(() => readErrorStatus(this.users));

  protected readonly invitationsState = computed((): LoadState => loadState(this.invitations));
  protected readonly invitationsErrorStatus = computed(() => readErrorStatus(this.invitations));

  protected readonly actions: readonly Action[] = [
    {
      label: 'Refresh',
      variant: 'muted',
      callback: () => {
        this.users.reload();
        this.invitations.reload();
      },
    },
  ];

  protected readonly inviteAction = computed((): Action => ({
    label: this.inviteBusy() ? 'Inviting…' : 'Invite a person',
    variant: 'success',
    disabled: this.inviteBusy(),
    callback: () => void this.invite(),
  }));

  protected readonly inviteDone: Action = {
    label: 'Done',
    variant: 'success',
    callback: () => this.invited.set(null),
  };

  protected readonly keepAction: Action = {
    label: 'Keep it',
    variant: 'muted',
    callback: () => this.asking.set(null),
  };

  protected readonly marks = MARKS;
  protected readonly instant = formatInstant;
  protected readonly purpose = invitationPurpose;

  constructor() {
    effect(() => this.question()?.nativeElement.focus());
    inject(DestroyRef).onDestroy(() => {
      this.invited.set(null);
    });
  }

  protected stateMeta(invitation: IdpInvitation): {
    readonly label: string;
    readonly tone: ChipTone;
  } {
    return invitation.state ? INVITATION_STATES[invitation.state] : { label: '', tone: 'neutral' };
  }

  protected revokeAction(invitation: IdpInvitation): Action {
    const id = invitation.id ?? '';
    return {
      label: this.revoking() === id ? 'Revoking…' : 'Revoke',
      variant: 'muted',
      disabled: this.revoking() !== null || this.asking() === id,
      callback: () => this.asking.set(id),
    };
  }

  protected confirmRevokeAction(invitation: IdpInvitation): Action {
    return {
      label: 'Yes, revoke it',
      variant: 'danger',
      disabled: this.revoking() !== null,
      callback: () => void this.revoke(invitation),
    };
  }

  protected async invite(): Promise<void> {
    if (!this.browser || this.inviteBusy()) return;
    this.inviteBusy.set(true);
    this.inviteFailure.set(null);
    try {
      const minted = await this.inviteMutation.run({
        body: { connect: true },
        ...INVITE_TIMEOUT,
      });
      const link = invitationLinkOf(minted);
      if (link) this.invited.set(link);
      else this.inviteFailure.set('No invitation could be made. Try again in a minute.');
    } catch (error) {
      this.inviteFailure.set(
        errorStatus(error) === 403
          ? 'Only an account with the qits:admin role can invite a person.'
          : 'No invitation could be made. Try again in a minute.',
      );
    } finally {
      this.inviteBusy.set(false);
    }
  }

  protected async revoke(invitation: IdpInvitation): Promise<void> {
    const id = invitation.id;
    if (!this.browser || !id || this.revoking() !== null) return;
    this.asking.set(null);
    this.revoking.set(id);
    this.revokeFailure.set(null);
    try {
      await this.revokeMutation.run({ path: { id } });
    } catch (error) {
      if (errorStatus(error) === 409) {
        this.invitations.reload();
        this.revokeFailure.set('That invitation was not open any more. Nothing was revoked.');
      } else {
        this.revokeFailure.set(
          'That invitation could not be revoked. Reload the page and try again.',
        );
      }
    } finally {
      this.revoking.set(null);
    }
  }
}

const MARKS = {
  id: { derived: ['id'] },
  createdAt: { derived: ['createdAt'] },
  state: { derived: ['state'] },
  purpose: { derived: ['purpose', 'username', 'deviceName'] },
  end: { derived: ['revokedAt', 'revokedByName', 'consumedAt', 'expiresAt'] },
  createdUsername: { derived: ['createdUsername'] },
} as const;
