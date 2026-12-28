import { DOCUMENT, isPlatformBrowser } from '@angular/common';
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
import { saveFile } from '$core/artifacts/sbom-download';
import { formatInstant } from '$core/release-requests/release-request-model';
import {
  CONFIRM_LENGTH,
  confirmsFingerprint,
  KEYSTORE_FILE,
  PASSWORD_FILE,
  signingKeyFiles,
  signingKeyRefusal,
} from '$core/release/signing-key';
import type { SigningKey } from '$core/release/signing-key.consumes';
import {
  SIGNING_KEY,
  SIGNING_KEY_EXPORT,
  SIGNING_KEY_GENERATE,
} from '$core/release/signing-key.operations';
import { isMissing } from '$core/resources/resource-family';
import { loadState } from '$core/resources/load-state';
import { PageLayoutComponent } from '$layout/page-layout/page-layout';
import type { Action } from '$ui/components/action-button/action';
import { Chip } from '$ui/components/chip/chip';
import { LoadFailure } from '$ui/components/load-failure/load-failure';
import { Spinner, type LoadState } from '$ui/components/spinner/spinner';

/** The domain events after which the key may have changed: one generated or imported elsewhere. */
export const SIGNING_KEY_EVENTS = ['SigningKeyCreated'] as const;

/** Which confirmation dialog is open, if any. */
type Asking = 'generate' | 'export' | null;

/** The dialogs' shared frame: centred, full width below 640px, the backdrop dimmed. */
const DIALOG =
  'm-auto box-border w-[min(32rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-0 text-fg backdrop:bg-shadow';

/** A dialog's quiet button, written out in full so Tailwind finds it. */
const QUIET =
  'inline-flex h-8 cursor-pointer items-center rounded-md border border-line bg-surface px-3 text-sm font-semibold text-fg-soft hover:bg-surface-muted';

/** A dialog's committing button, the danger look; disabled while it cannot be pressed. */
const COMMIT =
  'inline-flex h-8 cursor-pointer items-center rounded-md border border-danger bg-danger px-3 text-sm font-semibold text-fg-on-accent hover:bg-danger/90 disabled:cursor-default disabled:opacity-50';

/**
 * The System section's Signing keys page (qits-4182), at `/system/signing-keys`: the platform's
 * Android signing key (qits-4180), which signs every release APK, kept sealed by qits-release.
 *
 * **Load budget: 1.** `SIGNING_KEY` (`getSigningKey`) is the page, read in the browser only (the
 * server render has no session).
 *
 * - The key: its fingerprint (the certificate's SHA-256, as `apksigner` prints it), its source
 *   (Generated / Imported), created at (`formatInstant`, the served instant on hover) and by whom.
 *   Never the key itself.
 * - No key (a 404): "No signing key yet." **Generate…** is offered then, and only then. It opens a
 *   dialog (a native `<dialog>`, `showModal()` where the DOM has it, else its `open` attribute)
 *   saying the key is made once and never replaced; Generate there sends `SIGNING_KEY_GENERATE`
 *   once (`online-only`), and the page shows the key read again. Cancel, Escape or the backdrop
 *   take the question back.
 * - With a key, **Export…** opens a dialog that asks for the fingerprint's first 8 hex characters
 *   (any case, colons or not) and says every export is recorded. Export there is enabled once they
 *   match; it sends the stored fingerprint as `confirm` (`SIGNING_KEY_EXPORT`), and saves
 *   `qits-android-signing.p12` (the keystore's bytes) and `qits-android-signing.password` (the
 *   password on one line) as Blobs through object URLs: a navigation would carry no bearer. A
 *   refusal is said in the dialog, which stays open. The page says every export is recorded too.
 * - A refused Generate is said under the key: a missing sealing key (503 `sealing-key-missing`,
 *   which also refuses Export), a key stored already (409, the key read again), a role that may not
 *   (403: admins only, a person or an admin agent).
 *
 * States: loading; no key; a 403 says the read roles; any other failure says the key could not be
 * read, with Retry.
 *
 * Marks (qits-2141): the key is the read's entity by its fingerprint; Created derived from
 * `createdAt`, the source's chip from `source`. The dialogs show no data.
 *
 * Staleness (qits-1270): the resource's `refreshOn`, `SigningKeyCreated` (a key generated or
 * imported by the CLI or the bootstrap) → the key, read again. An export changes nothing shown.
 * The page reads the key again after its own Generate. Refresh covers the rest; nothing polls.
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
                <p class="mt-4 mb-0 text-sm text-fg-soft" data-recorded>
                  Every export is recorded: qits-release publishes a SigningKeyExported naming who
                  exported it.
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
        @if (saved()) {
          <p
            role="status"
            class="mt-4 mb-0 rounded-md border border-line bg-surface-muted px-3 py-2 text-sm text-fg"
            data-saved
          >
            Saved {{ keystoreFile }} and {{ passwordFile }}. Keep both somewhere safe outside this
            machine; this export is recorded.
          </p>
        }

        @if (asking() === 'generate') {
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
                replaced: every app it signs can only ever be updated with it. Export it afterwards
                and keep a copy somewhere safe.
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

        @if (asking() === 'export') {
          <dialog
            #dialog
            [class]="dialogClass"
            aria-labelledby="export-title"
            data-export-dialog
            (cancel)="cancelled($event)"
            (click)="backdrop($event)"
          >
            <form class="flex flex-col gap-3 p-4" (submit)="exportKey($event)">
              <h2 id="export-title" class="m-0 text-lg font-semibold">
                Export the Android signing key
              </h2>
              <p class="m-0 text-sm text-fg-soft">
                Saves {{ keystoreFile }} and {{ passwordFile }}. To confirm, type the first
                {{ confirmLength }} hex characters of the fingerprint.
              </p>
              <label class="flex flex-col gap-1 text-sm">
                <span class="font-semibold"
                  >First {{ confirmLength }} characters of the fingerprint</span
                >
                <input
                  type="text"
                  class="rounded border border-line-strong bg-surface px-2 py-1 font-mono text-sm"
                  autocomplete="off"
                  spellcheck="false"
                  [value]="typed()"
                  (input)="type($event)"
                  data-confirm
                />
              </label>
              <p class="m-0 text-sm text-fg" data-recorded>
                Every export is recorded: qits-release publishes a SigningKeyExported naming you.
              </p>
              @if (exportNote(); as said) {
                <p role="alert" class="m-0 text-sm text-danger" data-export-note>{{ said }}</p>
              }
              <div class="flex justify-end gap-2">
                <button
                  type="button"
                  [class]="quiet"
                  [qitsTriggers]="[askingExport.closed]"
                  (click)="closeExport()"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  [class]="commit"
                  [disabled]="!confirmed() || busy()"
                  [qitsTriggers]="[exporting.saved, exporting.refused]"
                >
                  {{ busy() ? 'Exporting…' : 'Export' }}
                </button>
              </div>
            </form>
          </dialog>
        }
      </app-page-layout>
    </div>
  `,
})
export class SystemSigningKeysPage {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly document = inject(DOCUMENT);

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

  /** Export…: the dialog opened; Cancel, Escape or the backdrop close it. */
  protected readonly askingExport = outcomes('ask-export-signing-key', {
    opened: stay(),
    closed: stay(),
  });

  /** The dialog's Export: both files saved, or the refusal said in the dialog. */
  protected readonly exporting = outcomes('export-signing-key', {
    saved: stay(),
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

  private readonly exportWrite = qitsMutation(SIGNING_KEY_EXPORT, { offline: 'online-only' });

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

  /** Which confirmation dialog is open. */
  protected readonly asking = signal<Asking>(null);

  /** A write on its way. */
  protected readonly busy = signal(false);

  /** A refused Generate, said on the page. */
  protected readonly note = signal<string | null>(null);

  /** A refused Export, said in its dialog. */
  protected readonly exportNote = signal<string | null>(null);

  /** The last Export saved both files. */
  protected readonly saved = signal(false);

  /** What the admin typed into Export's confirmation. */
  protected readonly typed = signal('');

  /** Whether that names the shown fingerprint's first characters. */
  protected readonly confirmed = computed(() => {
    const fingerprint = this.shown()?.certificateSha256;
    return !!fingerprint && confirmsFingerprint(this.typed(), fingerprint);
  });

  /** The open dialog's element, shown modally once rendered. */
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');

  /**
   * The page's actions: Generate… while no key is stored and the read said so, Export… while one
   * is shown, and Refresh.
   */
  protected readonly actions = computed((): readonly Action[] => [
    ...(this.missing()
      ? [
          {
            label: 'Generate…',
            variant: 'danger',
            disabled: this.busy(),
            outcomes: [this.askingGenerate.asked],
            callback: () => this.ask('generate'),
          } satisfies Action,
        ]
      : []),
    ...(this.shown()
      ? [
          {
            label: 'Export…',
            variant: 'muted',
            disabled: this.busy(),
            outcomes: [this.askingExport.opened],
            callback: () => this.ask('export'),
          } satisfies Action,
        ]
      : []),
    { label: 'Refresh', variant: 'muted', callback: () => this.key.reload() },
  ]);

  protected readonly marks = MARKS;
  protected readonly instant = formatInstant;
  protected readonly keystoreFile = KEYSTORE_FILE;
  protected readonly passwordFile = PASSWORD_FILE;
  protected readonly confirmLength = CONFIRM_LENGTH;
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

  /** Opens `which` dialog, the earlier notes cleared. */
  private ask(which: 'generate' | 'export'): void {
    this.note.set(null);
    this.exportNote.set(null);
    this.saved.set(false);
    this.typed.set('');
    this.asking.set(which);
    if (which === 'generate') this.askingGenerate.asked.reach();
    else this.askingExport.opened.reach();
  }

  /** Generate's Cancel: the question taken back. */
  protected withdraw(): void {
    this.asking.set(null);
    this.askingGenerate.withdrawn.reach();
  }

  /** Export's Cancel: the dialog closed, nothing sent. */
  protected closeExport(): void {
    this.asking.set(null);
    this.askingExport.closed.reach();
  }

  /** Escape: the open dialog taken back as its Cancel would (never while a write is on its way). */
  protected cancelled(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    this.dismiss();
  }

  /** A click on the backdrop (the dialog element itself, outside its content) dismisses it. */
  protected backdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget && !this.busy()) this.dismiss();
  }

  private dismiss(): void {
    if (this.asking() === 'generate') this.withdraw();
    else if (this.asking() === 'export') this.closeExport();
  }

  /** The confirmation's text, as typed. */
  protected type(event: Event): void {
    this.typed.set((event.target as HTMLInputElement).value);
    this.exportNote.set(null);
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
      this.asking.set(null);
      this.generating.generated.reach();
    } catch (error) {
      this.asking.set(null);
      this.note.set(signingKeyRefusal('generate', error));
      if (error instanceof QitsApiError && error.status === 409) this.key.reload();
      this.generating.refused.reach();
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Exports the key, sending the shown fingerprint as `confirm` once the typed characters match
   * it, and saves both files. A refusal is said in the dialog, which stays open.
   */
  protected async exportKey(event: Event): Promise<void> {
    event.preventDefault();
    const fingerprint = this.shown()?.certificateSha256;
    if (!fingerprint || !this.confirmed() || this.busy()) return;
    this.busy.set(true);
    try {
      const exported = await this.exportWrite.run({ body: { confirm: fingerprint } });
      const files = exported ? signingKeyFiles(exported) : [];
      if (files.length === 0) throw new Error('the export carried no keystore');
      for (const file of files) saveFile(file, this.document);
      this.asking.set(null);
      this.saved.set(true);
      this.exporting.saved.reach();
    } catch (error) {
      this.exportNote.set(signingKeyRefusal('export', error));
      this.exporting.refused.reach();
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
