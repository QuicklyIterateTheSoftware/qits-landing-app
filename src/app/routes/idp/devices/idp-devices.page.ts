import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  PLATFORM_ID,
  signal,
} from '@angular/core';
import { QitsEntity, QitsEntityList, QitsField, qitsMutation, qitsResource } from '@qits/angular';
import {
  deviceKindLabel,
  passkeyAuthenticator,
  passkeyKeyPreview,
  passkeyRemovalFailure,
} from '$core/idp/idp-admin';
import type { IdpDevice, IdpPasskey, IdpRememberedDevice } from '$core/idp/idp-admin.consumes';
import {
  IDP_DELETE_PASSKEY,
  IDP_DEVICES,
  IDP_PASSKEYS,
  IDP_REMEMBERED_DEVICES,
  IDP_REVOKE_DEVICE,
  IDP_REVOKE_REMEMBERED_DEVICE,
} from '$core/idp/idp-admin.operations';
import { IdpSignOut } from '$core/idp/idp-sign-out';
import { formatInstant } from '$core/release-requests/release-request-model';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { EmptyText } from '$ui/components/spinner/empty-text';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/**
 * The IdP admin section's Signed-in devices page (qits-2481, qits-6073), at `/idp/devices`:
 * - Credential families (`GET /idp/api/devices`, `DELETE /idp/api/devices/{familyId}`)
 * - Remembered browsers (`GET /idp/api/remembered-devices`, `DELETE /idp/api/remembered-devices/{id}`)
 * - Registered passkeys (`GET /idp/api/passkeys`, `DELETE /idp/api/passkeys/{credentialId}`)
 * - Sign out (clears browser session cookie via `POST /idp/api/auth/logout`, clears bearer tokens,
 *   and navigates to `${idpOrigin}/idp/login`).
 */
@Component({
  selector: 'app-idp-devices-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ActionButton,
    Chip,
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
      <app-page-layout title="Signed-in devices" [actions]="actions()">
        <section aria-labelledby="families-heading" data-families-section>
          <h2 id="families-heading" class="m-0 mb-1 text-base font-semibold text-fg">
            Credential families
          </h2>
          <p class="mt-0 mb-4 text-sm text-fg-soft">
            Every command line and Git workstation holding a credential for this account. Revoking
            one ends its session; nothing else is affected.
          </p>

          @if (deviceRevokeFailure(); as failure) {
            <p
              class="mt-0 mb-3 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
              role="alert"
              data-device-revoke-failure
            >
              {{ failure }}
            </p>
          }

          @if (devicesState() === 'error') {
            <ui-load-failure
              message="The list of devices could not be read."
              (retry)="devices.reload()"
            />
          }

          <ui-spinner
            [state]="devicesState()"
            class="min-h-24"
            [class.hidden]="devicesState() === 'error'"
          >
            @if (deviceRows().length === 0) {
              <p
                uiEmptyText
                role="status"
                class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                data-devices-empty
              >
                Nothing is signed in. A qits login or a qits-bootstrap login puts a device here.
              </p>
            } @else {
              <div class="overflow-x-auto">
                <table
                  class="w-full border-collapse text-left text-sm max-sm:block"
                  aria-label="Credential families"
                >
                  <thead class="max-sm:hidden">
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Kind</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Signed in</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Expires</th>
                      <th scope="col" class="py-1.5 text-right font-semibold">
                        <span class="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody class="max-sm:block" [qitsEntityList]="devices">
                    @for (device of deviceRows(); track device.id) {
                      <tr
                        class="border-b border-line-subtle align-middle max-sm:block max-sm:border-line max-sm:py-2.5"
                        [class.text-fg-muted]="device.revokedAt !== null"
                        [qitsEntity]="device"
                        entityKey="id"
                        [attr.data-device]="device.id"
                      >
                        <td class="py-2 pr-3 max-sm:block max-sm:py-0.5 max-sm:pr-0">
                          <ui-chip
                            [tone]="device.revokedAt ? 'neutral' : 'ok'"
                            [label]="kindLabel(device)"
                            [fieldOf]="device"
                            [qitsField]="marks.kind"
                          />
                        </td>
                        <td
                          class="py-2 pr-3 whitespace-nowrap max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                          [fieldOf]="device"
                          [qitsField]="marks.createdAt"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">Signed in: </span
                          >{{ instant(device.createdAt) }}
                        </td>
                        <td
                          class="py-2 pr-3 whitespace-nowrap max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                          [fieldOf]="device"
                          [qitsField]="marks.expires"
                        >
                          @if (device.revokedAt) {
                            <span class="hidden text-fg-muted max-sm:inline">Status: </span>Revoked
                            {{ instant(device.revokedAt) }}
                          } @else {
                            <span class="hidden text-fg-muted max-sm:inline">Expires: </span
                            >{{ instant(device.expiresAt) }}
                          }
                        </td>
                        <td
                          class="py-2 text-right max-sm:block max-sm:pt-1.5 max-sm:pb-0 max-sm:text-left max-sm:empty:hidden"
                        >
                          @if (!device.revokedAt) {
                            <ui-action-button
                              [action]="revokeDeviceAction(device)"
                              [fieldOf]="device"
                              [qitsField]="marks.id"
                            />
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </ui-spinner>

          <p class="mt-3 mb-0 text-sm text-fg-muted">
            A revoked device cannot refresh again. An access token it was issued in the last fifteen
            minutes keeps working until it expires — tokens are checked offline, against this
            service’s published keys, so there is nothing to tell.
          </p>
        </section>

        <section
          class="mt-8 border-t border-line pt-6"
          aria-labelledby="remembered-heading"
          data-remembered-section
        >
          <h2 id="remembered-heading" class="m-0 mb-1 text-base font-semibold text-fg">
            Remembered browsers
          </h2>
          <p class="mt-0 mb-4 text-sm text-fg-soft">
            Every browser this account told the idp to remember. Each one skips the sign-in form
            until it is revoked or it expires on its own.
          </p>

          @if (rememberedRevokeFailure(); as failure) {
            <p
              class="mt-0 mb-3 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
              role="alert"
              data-remembered-revoke-failure
            >
              {{ failure }}
            </p>
          }

          @if (rememberedState() === 'error') {
            <ui-load-failure
              message="The list of remembered browsers could not be read."
              (retry)="remembered.reload()"
            />
          }

          <ui-spinner
            [state]="rememberedState()"
            class="min-h-24"
            [class.hidden]="rememberedState() === 'error'"
          >
            @if (rememberedRows().length === 0) {
              <p
                uiEmptyText
                role="status"
                class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                data-remembered-empty
              >
                No remembered browsers.
              </p>
            } @else {
              <div class="overflow-x-auto">
                <table
                  class="w-full border-collapse text-left text-sm max-sm:block"
                  aria-label="Remembered browsers"
                >
                  <thead class="max-sm:hidden">
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Browser</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Last used</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Expires</th>
                      <th scope="col" class="py-1.5 text-right font-semibold">
                        <span class="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody class="max-sm:block" [qitsEntityList]="remembered">
                    @for (browser of rememberedRows(); track browser.id) {
                      <tr
                        class="border-b border-line-subtle align-middle max-sm:block max-sm:border-line max-sm:py-2.5"
                        [qitsEntity]="browser"
                        entityKey="id"
                        [attr.data-remembered]="browser.id"
                      >
                        <td
                          class="py-2 pr-3 break-words text-fg max-sm:block max-sm:py-0.5 max-sm:pr-0"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">Browser: </span>
                          <span class="inline-flex flex-wrap items-center gap-2">
                            <span [fieldOf]="browser" qitsField="label">{{ browser.label }}</span>
                            @if (browser.current) {
                              <ui-chip
                                tone="ok"
                                label="This device"
                                [fieldOf]="browser"
                                [qitsField]="marks.current"
                              />
                            }
                          </span>
                        </td>
                        <td
                          class="py-2 pr-3 whitespace-nowrap text-fg-soft max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                          [fieldOf]="browser"
                          [qitsField]="marks.lastUsedAt"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">Last used: </span
                          >{{ instant(browser.lastUsedAt) }}
                        </td>
                        <td
                          class="py-2 pr-3 whitespace-nowrap text-fg-soft max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                          [fieldOf]="browser"
                          [qitsField]="marks.expiresAt"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">Expires: </span
                          >{{ instant(browser.expiresAt) }}
                        </td>
                        <td
                          class="py-2 text-right max-sm:block max-sm:pt-1.5 max-sm:pb-0 max-sm:text-left"
                        >
                          <ui-action-button
                            [action]="revokeRememberedAction(browser)"
                            [fieldOf]="browser"
                            [qitsField]="marks.id"
                          />
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </ui-spinner>
        </section>

        <section
          class="mt-8 border-t border-line pt-6"
          aria-labelledby="passkeys-heading"
          data-passkeys-section
        >
          <h2 id="passkeys-heading" class="m-0 mb-1 text-base font-semibold text-fg">Passkeys</h2>
          <p class="mt-0 mb-4 text-sm text-fg-soft">
            Every passkey registered for this account. Removing one is immediate, with no grace
            period — unlike a credential family above, a passkey holds no separate record of its own
            sessions to revoke.
          </p>

          @if (passkeyRemoveFailure(); as failure) {
            <p
              class="mt-0 mb-3 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger-strong"
              role="alert"
              data-passkey-remove-failure
            >
              {{ failure }}
            </p>
          }

          @if (passkeysState() === 'error') {
            <ui-load-failure
              message="The list of passkeys could not be read."
              (retry)="passkeys.reload()"
            />
          }

          <ui-spinner
            [state]="passkeysState()"
            class="min-h-24"
            [class.hidden]="passkeysState() === 'error'"
          >
            @if (passkeyRows().length === 0) {
              <p
                uiEmptyText
                role="status"
                class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
                data-passkeys-empty
              >
                No passkeys.
              </p>
            } @else {
              <div class="overflow-x-auto">
                <table
                  class="w-full border-collapse text-left text-sm max-sm:block"
                  aria-label="Passkeys"
                >
                  <thead class="max-sm:hidden">
                    <tr class="border-b border-line text-xs text-fg-muted">
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Added</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Authenticator</th>
                      <th scope="col" class="py-1.5 pr-3 font-semibold">Key</th>
                      <th scope="col" class="py-1.5 text-right font-semibold">
                        <span class="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody class="max-sm:block" [qitsEntityList]="passkeys">
                    @for (passkey of passkeyRows(); track passkey.credentialId) {
                      <tr
                        class="border-b border-line-subtle align-middle max-sm:block max-sm:border-line max-sm:py-2.5"
                        [qitsEntity]="passkey"
                        entityKey="credentialId"
                        [attr.data-passkey]="passkey.credentialId"
                      >
                        <td
                          class="py-2 pr-3 whitespace-nowrap text-fg-soft max-sm:block max-sm:py-0.5 max-sm:pr-0 max-sm:whitespace-normal"
                          [fieldOf]="passkey"
                          [qitsField]="marks.createdAt"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">Added: </span
                          >{{ instant(passkey.createdAt) }}
                        </td>
                        <td
                          class="py-2 pr-3 break-all text-fg max-sm:block max-sm:py-0.5 max-sm:pr-0"
                          [fieldOf]="passkey"
                          [qitsField]="marks.aaguid"
                        >
                          <span class="hidden text-fg-muted max-sm:inline">Authenticator: </span
                          >{{ authenticator(passkey) }}
                        </td>
                        <td
                          class="py-2 pr-3 font-mono text-fg-soft max-sm:block max-sm:py-0.5 max-sm:pr-0"
                          [attr.title]="passkey.credentialId"
                          [fieldOf]="passkey"
                          [qitsField]="marks.credentialId"
                        >
                          <span class="hidden font-sans text-fg-muted max-sm:inline">Key: </span
                          >{{ keyPreview(passkey) }}
                        </td>
                        <td
                          class="py-2 text-right max-sm:block max-sm:pt-1.5 max-sm:pb-0 max-sm:text-left"
                        >
                          <ui-action-button
                            [action]="removePasskeyAction(passkey)"
                            [fieldOf]="passkey"
                            [qitsField]="marks.credentialId"
                          />
                        </td>
                      </tr>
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
export class IdpDevicesPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly idpSignOut = inject(IdpSignOut);

  protected readonly devices = qitsResource(IDP_DEVICES, () => (this.browser ? {} : undefined));
  protected readonly remembered = qitsResource(IDP_REMEMBERED_DEVICES, () =>
    this.browser ? {} : undefined,
  );
  protected readonly passkeys = qitsResource(IDP_PASSKEYS, () => (this.browser ? {} : undefined));

  private readonly revokeDeviceMutation = qitsMutation(IDP_REVOKE_DEVICE, {
    affects: () => [this.devices],
  });
  private readonly revokeRememberedMutation = qitsMutation(IDP_REVOKE_REMEMBERED_DEVICE, {
    affects: () => [this.remembered],
  });
  private readonly deletePasskeyMutation = qitsMutation(IDP_DELETE_PASSKEY, {
    affects: () => [this.passkeys],
  });

  protected readonly revokingDevice = signal<string | null>(null);
  protected readonly deviceRevokeFailure = signal<string | null>(null);

  protected readonly revokingRemembered = signal<string | null>(null);
  protected readonly rememberedRevokeFailure = signal<string | null>(null);

  protected readonly removingPasskey = signal<string | null>(null);
  protected readonly passkeyRemoveFailure = signal<string | null>(null);

  protected readonly signingOut = signal(false);

  protected readonly deviceRows = computed((): readonly IdpDevice[] =>
    this.devices.hasValue() ? (this.devices.value() ?? []) : [],
  );
  protected readonly rememberedRows = computed((): readonly IdpRememberedDevice[] =>
    this.remembered.hasValue() ? (this.remembered.value() ?? []) : [],
  );
  protected readonly passkeyRows = computed((): readonly IdpPasskey[] =>
    this.passkeys.hasValue() ? (this.passkeys.value() ?? []) : [],
  );

  protected readonly devicesState = computed((): LoadState => loadState(this.devices));
  protected readonly rememberedState = computed((): LoadState => loadState(this.remembered));
  protected readonly passkeysState = computed((): LoadState => loadState(this.passkeys));

  protected readonly actions = computed((): readonly Action[] => [
    {
      label: 'Refresh',
      variant: 'muted',
      callback: () => {
        this.devices.reload();
        this.remembered.reload();
        this.passkeys.reload();
      },
    },
    {
      label: this.signingOut() ? 'Signing out…' : 'Sign out',
      variant: 'muted',
      disabled: this.signingOut(),
      callback: () => void this.signOut(),
    },
  ]);

  protected readonly marks = MARKS;
  protected readonly instant = formatInstant;
  protected readonly kindLabel = deviceKindLabel;
  protected readonly authenticator = passkeyAuthenticator;
  protected readonly keyPreview = passkeyKeyPreview;

  protected revokeDeviceAction(device: IdpDevice): Action {
    const id = device.id ?? '';
    return {
      label: this.revokingDevice() === id ? 'Revoking…' : 'Revoke',
      variant: 'muted',
      disabled: this.revokingDevice() !== null,
      callback: () => void this.revokeDevice(device),
    };
  }

  protected revokeRememberedAction(browser: IdpRememberedDevice): Action {
    const id = browser.id ?? '';
    return {
      label: this.revokingRemembered() === id ? 'Revoking…' : 'Revoke',
      variant: 'muted',
      disabled: this.revokingRemembered() !== null,
      callback: () => void this.revokeRemembered(browser),
    };
  }

  protected removePasskeyAction(passkey: IdpPasskey): Action {
    const id = passkey.credentialId ?? '';
    return {
      label: this.removingPasskey() === id ? 'Removing…' : 'Remove',
      variant: 'muted',
      disabled: this.removingPasskey() !== null,
      callback: () => void this.removePasskey(passkey),
    };
  }

  protected async revokeDevice(device: IdpDevice): Promise<void> {
    const familyId = device.id;
    if (!this.browser || !familyId || this.revokingDevice() !== null) return;
    this.revokingDevice.set(familyId);
    this.deviceRevokeFailure.set(null);
    try {
      await this.revokeDeviceMutation.run({ path: { familyId } });
    } catch {
      this.deviceRevokeFailure.set(
        'That device could not be revoked. Reload the page and try again.',
      );
    } finally {
      this.revokingDevice.set(null);
    }
  }

  protected async revokeRemembered(browser: IdpRememberedDevice): Promise<void> {
    const id = browser.id;
    if (!this.browser || !id || this.revokingRemembered() !== null) return;
    this.revokingRemembered.set(id);
    this.rememberedRevokeFailure.set(null);
    try {
      await this.revokeRememberedMutation.run({ path: { id } });
    } catch {
      this.rememberedRevokeFailure.set(
        'That browser could not be forgotten. Reload the page and try again.',
      );
    } finally {
      this.revokingRemembered.set(null);
    }
  }

  protected async removePasskey(passkey: IdpPasskey): Promise<void> {
    const credentialId = passkey.credentialId;
    if (!this.browser || !credentialId || this.removingPasskey() !== null) return;
    this.removingPasskey.set(credentialId);
    this.passkeyRemoveFailure.set(null);
    try {
      await this.deletePasskeyMutation.run({ path: { credentialId } });
    } catch (error) {
      this.passkeyRemoveFailure.set(passkeyRemovalFailure(error));
    } finally {
      this.removingPasskey.set(null);
    }
  }

  protected async signOut(): Promise<void> {
    if (!this.browser || this.signingOut()) return;
    this.signingOut.set(true);
    try {
      await this.idpSignOut.signOut();
    } finally {
      this.signingOut.set(false);
    }
  }
}

const MARKS = {
  id: { derived: ['id'] },
  kind: { derived: ['kind', 'clientId', 'revokedAt'] },
  createdAt: { derived: ['createdAt'] },
  expires: { derived: ['revokedAt', 'expiresAt'] },
  current: { derived: ['current'] },
  lastUsedAt: { derived: ['lastUsedAt'] },
  expiresAt: { derived: ['expiresAt'] },
  aaguid: { derived: ['aaguid'] },
  credentialId: { derived: ['credentialId'] },
} as const;
