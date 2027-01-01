import { isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {
  outcomes,
  QitsApiError,
  QitsEntity,
  QitsField,
  qitsMutation,
  qitsResource,
  QitsTriggers,
  stay,
} from '@qits/angular';
import { formatInstant } from '$core/release-requests/release-request-model';
import { signingKeyRefusal } from '$core/release/signing-key';
import type { SigningKey } from '$core/release/signing-key.consumes';
import { SIGNING_KEY, SIGNING_KEY_GENERATE } from '$core/release/signing-key.operations';
import { isMissing } from '$core/resources/resource-family';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** The domain events after which the key may have changed: one generated or imported elsewhere. */
export const SIGNING_KEY_EVENTS = ['SigningKeyCreated'] as const;

/** The dialog's frame: centred, full width below 640px, the backdrop dimmed. */
const DIALOG =
  'm-auto box-border w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-0 text-fg backdrop:bg-shadow';

/** A dialog's quiet button, written out in full so Tailwind finds it. */
const QUIET =
  'inline-flex h-8 cursor-pointer items-center rounded-md border border-line bg-surface px-3 text-sm font-semibold text-fg-soft hover:bg-surface-muted';

/** A dialog's committing button, the danger look; disabled while it cannot be pressed. */
const COMMIT =
  'inline-flex h-8 cursor-pointer items-center rounded-md border border-danger bg-danger px-3 text-sm font-semibold text-fg-on-accent hover:bg-danger/90 disabled:cursor-default disabled:opacity-50';

/**
 * The System section's Signing keys page (qits-4182, qits-2406), at `/system/signing-keys`: the
 * platform's Android signing key (qits-4180), which signs every release APK, kept sealed by
 * qits-release.
 *
 * **Load budget: 1.** `SIGNING_KEY` (`getSigningKey`) is the page, read in the browser only (the
 * server render has no session).
 *
 * - The key: its fingerprint (the certificate's SHA-256, as `apksigner` prints it), its source
 *   (Generated / Imported), created at (`formatInstant`, the served instant on hover) and by whom.
 *   Never the key itself. Beside the fingerprint, a notice states that the platform no longer
 *   exports the key and the owner's saved copy is now the only backup.
 * - No key (a 404): "No signing key yet." **Generate…** is offered then, and only then. It opens a
 *   dialog (a native `<dialog>`, `showModal()` where the DOM has it, else its `open` attribute)
 *   saying the key is made once and never replaced; Generate there sends `SIGNING_KEY_GENERATE`
 *   once (`online-only`), and the page shows the key read again. Cancel, Escape or the backdrop
 *   take the question back.
 * - A refused Generate is said under the key: a missing sealing key (503 `sealing-key-missing`), a
 *   key stored already (409, the key read again), a role that may not (403: admins only, a person
 *   or an admin agent).
 *
 * States: loading; no key; a 403 says the read roles; any other failure says the key could not be
 * read, with Retry.
 *
 * Marks (qits-2141): the key is the read's entity by its fingerprint; Created derived from
 * `createdAt`, the source's chip from `source`. The dialog shows no data.
 *
 * Staleness (qits-1270): the resource's `refreshOn`, `SigningKeyCreated` (a key generated or
 * imported by the CLI or the bootstrap) → the key, read again. The page reads the key again after
 * its own Generate. Refresh covers the rest; nothing polls.
 */
@Component({
  selector: 'app-system-signing-keys-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Chip, LoadFailure, PageLayoutComponent, QitsEntity, QitsField, QitsTriggers, Spinner],
  host: { class: 'block' },
  template: `
    <div class="mx-auto max-w-[72rem] px-6 pt-8 pb-12">
      <app-page-layout title="Signing keys" [actions]="actions()">
        <p class="mt-0 mb-4 text-sm text-fg-soft">
          The Android signing key signs every release APK. An app signed with one key can never be
          updated by another, so the platform makes it once and never replaces it.
        </p>

        @if (refused()) {
          <p
            role="alert"
            class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
          >
            Reading the signing key needs an admin role: qits:admin, qits:admin-agent,
            qits:desk-admin, qits:system or qits:agent.
          </p>
        } @else if (missing()) {
          <p
            role="status"
            class="m-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            data-no-key
          >
            No signing key yet. Generate one, or import one with the bootstrap
            (<code>--android-signing-key</code>).
          </p>
        } @else {
          <ui-load-failure
            message="The signing key could not be read."
            [class.hidden]="state() !== 'error'"
            (retry)="key.reload()"
          />
          <ui-spinner [state]="state()" class="min-h-32" [class.hidden]="state() === 'error'">
            @if (shown(); as signing) {
              <section
                aria-labelledby="android-key"
                [qitsEntity]="signing"
                entityKey="certificateSha256"
              >
                <h2 id="android-key" class="mt-0 mb-2 text-base font-semibold">Android</h2>
                <dl
                  class="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm"
                  aria-label="Android signing key"
                >
                  <dt class="text-fg-muted">Fingerprint</dt>
                  <dd
                    class="m-0 font-mono text-xs break-all"
                    [fieldOf]="signing"
                    qitsField="certificateSha256"
                    data-fingerprint
                  >
                    {{ signing.certificateSha256 }}
                  </dd>
                  <dt class="text-fg-muted">Source</dt>
                  <dd class="m-0" data-source>
                    <ui-chip
                      [label]="sourceLabel(signing.source)"
                      tone="neutral"
                      [fieldOf]="signing"
                      [qitsField]="marks.source"
                    />
                  </dd>
                  <dt class="text-fg-muted">Created</dt>
                  <dd
                    class="m-0"
                    [attr.title]="signing.createdAt"
                    [fieldOf]="signing"
                    [qitsField]="marks.createdAt"
                    data-created
                  >
                    {{ instant(signing.createdAt) }}
                  </dd>
                  <dt class="text-fg-muted">Created by</dt>
                  <dd class="m-0" [fieldOf]="signing" qitsField="createdBy" data-created-by>
                    {{ signing.createdBy }}
                  </dd>
                </dl>
                <p class="mt-4 mb-0 text-sm text-fg-soft" data-backup-notice>
                  The platform no longer exports this key; the owner’s saved copy is now the only
                  backup. Use the fingerprint above to check a saved copy.
                </p>
              </section>
            }
          </ui-spinner>
        }

        @if (note(); as said) {
          <p
            role="alert"
            class="mt-4 mb-0 rounded-md border border-danger-line bg-danger-soft px-3 py-2 text-sm text-fg"
            data-note
          >
            {{ said }}
          </p>
        }

        @if (asking()) {
          <dialog
            #dialog
            [class]="dialogClass"
            aria-labelledby="generate-title"
            data-generate-dialog
            (cancel)="cancelled($event)"
            (click)="backdrop($event)"
          >
            <div class="flex flex-col gap-3 p-4">
              <h2 id="generate-title" class="m-0 text-lg font-semibold">
                Generate the Android signing key?
              </h2>
              <p class="m-0 text-sm text-fg-soft">
                qits-release makes one RSA 4096 key and keeps it sealed. It is made once and never
                replaced: every app it signs can only ever be updated with it.
              </p>
              <div class="flex justify-end gap-2">
                <button
                  type="button"
                  [class]="quiet"
                  [qitsTriggers]="[askingGenerate.withdrawn]"
                  (click)="withdraw()"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  [class]="commit"
                  [disabled]="busy()"
                  [qitsTriggers]="[generating.generated, generating.refused]"
                  (click)="generate()"
                >
                  {{ busy() ? 'Generating…' : 'Generate' }}
                </button>
              </div>
            </div>
          </dialog>
        }
      </app-page-layout>
    </div>
  `,
})
export class SystemSigningKeysPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));

  /** Generate…: the dialog opened; Cancel, Escape or the backdrop take the question back. */
  protected readonly askingGenerate = outcomes('ask-generate-signing-key', {
    asked: stay(),
    withdrawn: stay(),
  });

  /** The dialog's Generate: the key shown, or the refusal said. */
  protected readonly generating = outcomes('generate-signing-key', {
    generated: stay(),
    refused: stay(),
  });

  /** The stored key; read again after a key was generated or imported anywhere. */
  protected readonly key = qitsResource(SIGNING_KEY, () => (this.browser ? {} : undefined), {
    refreshOn: { names: SIGNING_KEY_EVENTS },
  });

  private readonly generateWrite = qitsMutation(SIGNING_KEY_GENERATE, {
    offline: 'online-only',
    affects: () => [this.key],
  });

  /** The key as the page shows it; none while the read has none. */
  protected readonly shown = computed((): SigningKey | undefined =>
    this.key.hasValue() ? this.key.value() : undefined,
  );

  /** No key stored: the read's 404. */
  protected readonly missing = computed(() => isMissing(this.key));

  /** A 403 on the read: the viewer's roles may not read the key. */
  protected readonly refused = computed(() => {
    const error = this.key.status() === 'error' ? this.key.error() : undefined;
    return error instanceof QitsApiError && error.status === 403;
  });

  protected readonly state = computed((): LoadState => loadState(this.key));

  /** Whether the Generate confirmation dialog is open. */
  protected readonly asking = signal(false);

  /** A write on its way. */
  protected readonly busy = signal(false);

  /** A refused Generate, said on the page. */
  protected readonly note = signal<string | null>(null);

  /** The open dialog's element, shown modally once rendered. */
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  /** The page's actions: Generate… while no key is stored and the read said so, and Refresh. */
  protected readonly actions = computed((): readonly Action[] => [
    ...(this.missing()
      ? [
          {
            label: 'Generate…',
            variant: 'danger',
            disabled: this.busy(),
            outcomes: [this.askingGenerate.asked],
            callback: () => this.ask(),
          } satisfies Action,
        ]
      : []),
    { label: 'Refresh', variant: 'muted', callback: () => this.key.reload() },
  ]);

  protected readonly marks = MARKS;
  protected readonly instant = formatInstant;
  protected readonly dialogClass = DIALOG;
  protected readonly quiet = QUIET;
  protected readonly commit = COMMIT;

  constructor() {
    effect(() => {
      const dialog = this.dialog()?.nativeElement;
      if (!dialog || dialog.open) return;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    });
  }

  /** `generated` / `imported` as the page says it. */
  protected sourceLabel(source: string | undefined): string {
    return source === 'imported' ? 'Imported' : source === 'generated' ? 'Generated' : '—';
  }

  /** Opens the Generate confirmation dialog, clearing any earlier refusal note. */
  private ask(): void {
    this.note.set(null);
    this.asking.set(true);
    this.askingGenerate.asked.reach();
  }

  /** Generate's Cancel: the question taken back. */
  protected withdraw(): void {
    this.asking.set(false);
    this.askingGenerate.withdrawn.reach();
  }

  /** Escape: the open dialog taken back as its Cancel would (never while a write is on its way). */
  protected cancelled(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    this.withdraw();
  }

  /** A click on the backdrop (the dialog element itself, outside its content) dismisses it. */
  protected backdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget && !this.busy()) this.withdraw();
  }

  /**
   * Generates the key once. A 201 closes the dialog and shows the key read again; a refusal closes
   * it and is said on the page, and a 409 (one stored already) reads the key again.
   */
  protected async generate(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.generateWrite.run({});
      this.asking.set(false);
      this.generating.generated.reach();
    } catch (error) {
      this.asking.set(false);
      this.note.set(signingKeyRefusal(error));
      if (error instanceof QitsApiError && error.status === 409) this.key.reload();
      this.generating.refused.reach();
    } finally {
      this.busy.set(false);
    }
  }
}

/** The data marks of what the page derives (each a class constant, as the rule reads). */
const MARKS = {
  source: { derived: ['source'] },
  createdAt: { derived: ['createdAt'] },
} as const;
