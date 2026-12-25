import {
  computed,
  DestroyRef,
  Directive,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { qitsMutation } from '@qits/angular';
import {
  addImageParams,
  freePlaceholder,
  imageLabel,
  imageRefusal,
  insertAt,
  pastedImages,
  readAsDataUrl,
  replacePlaceholder,
  UNREADABLE_IMAGE,
} from '$core/images/image-paste';
import { ADD_IMAGE } from '$core/images/images.operations';
import { base64Of } from '$core/refinement/refinement-room';

/**
 * Paste an image into a comment box (qits-5210): on a `<textarea>`, given the project the image is
 * stored for (its slug, name or id).
 *
 * ```html
 * <textarea
 *   [value]="text()"
 *   (input)="text.set(valueOf($event))"
 *   [uiImagePaste]="project()"
 *   (uiImagePasteText)="text.set($event)"
 *   (uiImagePasteFailure)="failure.set($event)"
 *   (uiImagePasteBusy)="uploading.set($event)"
 * ></textarea>
 * ```
 *
 * A paste holding image files (`image/…`) is taken over: each file puts a placeholder
 * (`![Uploading image…]()`, numbered while several are in flight) at the cursor, in place of the
 * selection, and is stored with qits-projects' `addImage` (`ADD_IMAGE`, `attach-pasted-image`); its
 * answer's Markdown (`![<label>](<url>)`) then replaces that placeholder, wherever typing has moved
 * it. A refusal takes the placeholder away and says why, in the service's words
 * (`uiImagePasteFailure`). Each change of the text is written to the box and told to the component
 * that binds it (`uiImagePasteText`), since the box's `(input)` hears none of them. `uiImagePasteBusy`
 * is true while an upload is in flight, for the component to hold its post button. A paste without
 * an image file, and any paste while no project is given, is the browser's as before.
 *
 * `ui-markdown` shows the stored image: its address is on a platform host, so it is fetched with the
 * bearer. A box taken away while its upload is in flight (an edit cancelled) takes nothing back.
 */
@Directive({
  selector: 'textarea[uiImagePaste]',
  host: {
    '(paste)': 'pasted($event)',
    '[attr.title]': "project() ? 'Paste an image to attach it' : null",
    '[attr.aria-busy]': 'uploads() > 0 || null',
  },
})
export class ImagePaste {
  private readonly box = inject<ElementRef<HTMLTextAreaElement>>(ElementRef).nativeElement;
  private readonly destroyRef = inject(DestroyRef);
  private readonly adding = qitsMutation(ADD_IMAGE);

  /** The project a pasted image is stored for: its slug, name or id. None leaves pastes alone. */
  readonly uiImagePaste = input<string | null | undefined>(undefined);

  /** The box's text after a placeholder went in, or was replaced or taken away. */
  readonly uiImagePasteText = output<string>();
  /** Why an image was not attached, as a sentence. */
  readonly uiImagePasteFailure = output<string>();
  /** An upload is in flight. */
  readonly uiImagePasteBusy = output<boolean>();

  /** The uploads in flight. */
  readonly uploads = signal(0);

  protected readonly project = computed(() => this.uiImagePaste()?.trim() || undefined);

  /** The placeholders of the uploads in flight. */
  private readonly pending = new Set<string>();

  protected pasted(event: ClipboardEvent): void {
    const project = this.project();
    const files = project ? pastedImages(event.clipboardData) : [];
    if (!project || !files.length) return;
    event.preventDefault();
    const placeholders = files.map((): string => {
      const placeholder = freePlaceholder(this.box.value, this.pending);
      this.pending.add(placeholder);
      return placeholder;
    });
    const { text, cursor } = insertAt(
      this.box.value,
      this.box.selectionStart ?? this.box.value.length,
      this.box.selectionEnd ?? this.box.value.length,
      placeholders.join('\n'),
    );
    this.box.value = text;
    this.box.setSelectionRange(cursor, cursor);
    this.tell(text);
    this.count(files.length);
    files.forEach((file, i) => void this.upload(project, file, placeholders[i]));
  }

  private async upload(project: string, file: File, placeholder: string): Promise<void> {
    let markdown = '';
    let failure: string | undefined;
    try {
      let dataBase64 = '';
      try {
        dataBase64 = base64Of(await readAsDataUrl(file));
      } catch {
        failure = UNREADABLE_IMAGE;
      }
      if (!failure) {
        const added = await this.adding.run(addImageParams(project, dataBase64, imageLabel(file)));
        markdown = added?.markdown ?? '';
        if (!markdown) failure = imageRefusal(undefined);
      }
    } catch (error) {
      failure = imageRefusal(error);
    }
    this.pending.delete(placeholder);
    this.replace(placeholder, markdown);
    if (failure && !this.destroyRef.destroyed) this.uiImagePasteFailure.emit(failure);
    this.count(-1);
  }

  /** Puts `replacement` in place of `placeholder`, keeping the cursor where the reader left it. */
  private replace(placeholder: string, replacement: string): void {
    if (this.destroyRef.destroyed) return;
    const replaced = replacePlaceholder(this.box.value, placeholder, replacement);
    if (!replaced) return;
    const focused = this.box.ownerDocument.activeElement === this.box;
    const { selectionStart, selectionEnd } = this.box;
    this.box.value = replaced.text;
    if (focused) {
      this.box.setSelectionRange(replaced.moved(selectionStart), replaced.moved(selectionEnd));
    }
    this.tell(replaced.text);
  }

  private tell(text: string): void {
    if (!this.destroyRef.destroyed) this.uiImagePasteText.emit(text);
  }

  private count(change: number): void {
    const before = this.uploads();
    this.uploads.set(Math.max(0, before + change));
    const busy = this.uploads() > 0;
    if (busy !== before > 0 && !this.destroyRef.destroyed) this.uiImagePasteBusy.emit(busy);
  }
}
