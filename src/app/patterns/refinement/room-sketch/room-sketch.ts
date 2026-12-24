import { isPlatformBrowser } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  PLATFORM_ID,
  signal,
  viewChild,
} from '@angular/core';
import {
  QitsEntity,
  QitsEntityList,
  QitsField,
  qitsMutation,
  type QitsResourceRef,
} from '@qits/angular';
import type { RoomAttachment, RoomImages } from '$core/refinement/refinement.consumes';
import {
  ADD_REFINEMENT_ATTACHMENT,
  DELETE_REFINEMENT_ATTACHMENT,
  REPLACE_REFINEMENT_ATTACHMENT,
} from '$core/refinement/refinement.operations';
import { attachmentSrc, base64Of } from '$core/refinement/refinement-room';
import { loadState } from '$core/resources/load-state';
import { workWriteRunRefusal } from '$core/work/work-writes';
import type { Action } from '$ui/components/action-button/action';
import { ActionButton } from '$ui/components/action-button/action-button';
import { EmptyText } from '$ui/components/spinner/empty-text';

/** The paper: a sketch is drawn and saved on white, so it reads the same in either scheme. */
const PAPER = '#ffffff';

/** The inks a sketch is drawn with. Content, not theme: they are saved into the image. */
export const INKS = [
  { name: 'Black', value: '#111111' },
  { name: 'Red', value: '#d03030' },
  { name: 'Blue', value: '#2060d0' },
  { name: 'Green', value: '#208040' },
] as const;

/** The stroke widths. */
export const WEIGHTS = [
  { name: 'Thin', value: 2 },
  { name: 'Medium', value: 5 },
  { name: 'Thick', value: 10 },
] as const;

/** One stroke: its ink (or the paper, erasing), width and points. */
interface Stroke {
  readonly colour: string;
  readonly width: number;
  readonly points: { x: number; y: number }[];
}

/**
 * A refinement room's Sketch tab (qits-3086, ported from qits-projects-frontend's Sketch tab, which
 * drew with atrament; this one draws with the canvas API itself): a white canvas, drawn with a
 * pointer (mouse, pen or finger) in one of four inks and three widths, or erased; Undo takes the
 * last stroke back and Clear empties it.
 *
 * - **Save as new** adds the drawing to the room's images as a PNG (`ADD_REFINEMENT_ATTACHMENT`,
 *   `source: SKETCH`, labelled with the Name field).
 * - The room's sketches (`images`, the page's read, those with `source: SKETCH`) are listed; **Open**
 *   puts one on the canvas to draw on, **Save** then replaces it in place
 *   (`REPLACE_REFINEMENT_ATTACHMENT`), and **Delete** removes one (`DELETE_REFINEMENT_ATTACHMENT`).
 *   The list is read again after each write.
 *
 * A sketch is one of the room's images, so the session's agent reads it with them. Not ported: the
 * old room's insertion of a sketch into the item's description or dossier.
 */
@Component({
  selector: 'app-room-sketch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ActionButton, EmptyText, QitsEntity, QitsEntityList, QitsField],
  host: { class: 'block' },
  template: `
    <section class="flex flex-col gap-4" aria-label="Sketch">
      <div class="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Sketch tools">
        @for (ink of inks; track ink.value) {
          <button
            type="button"
            class="ink h-7 w-7 cursor-pointer rounded-full border-2 border-line aria-pressed:border-fg"
            [style.background-color]="ink.value"
            [attr.aria-label]="ink.name"
            [attr.aria-pressed]="!erasing() && colour() === ink.value"
            [attr.data-qits-state]="'sketch-ink-' + ink.name"
            (click)="pickInk(ink.value)"
          ></button>
        }
        @for (weight of weights; track weight.value) {
          <button
            type="button"
            class="cursor-pointer rounded-md border border-line bg-surface px-2 py-1 text-xs text-fg aria-pressed:border-fg aria-pressed:font-semibold"
            [attr.aria-pressed]="width() === weight.value"
            [attr.data-qits-state]="'sketch-width-' + weight.name"
            (click)="width.set(weight.value)"
          >
            {{ weight.name }}
          </button>
        }
        <button
          type="button"
          class="erase cursor-pointer rounded-md border border-line bg-surface px-2 py-1 text-xs text-fg aria-pressed:border-fg aria-pressed:font-semibold"
          [attr.aria-pressed]="erasing()"
          (click)="erasing.set(!erasing())"
        >
          Erase
        </button>
        <ui-action-button [action]="undo()" />
        <ui-action-button [action]="clear()" />
      </div>

      <canvas
        #canvas
        class="w-full max-w-[48rem] touch-none rounded-md border border-line"
        width="960"
        height="540"
        aria-label="Sketch canvas"
        (pointerdown)="down($event)"
        (pointermove)="move($event)"
        (pointerup)="up()"
        (pointerleave)="up()"
      ></canvas>

      <div class="flex flex-wrap items-center gap-2">
        <label class="flex items-center gap-2 text-sm text-fg">
          Name
          <input
            type="text"
            class="rounded-md border border-line bg-surface px-2 py-1 text-sm text-fg"
            [value]="label()"
            (input)="label.set($any($event.target).value)"
          />
        </label>
        <ui-action-button [action]="saveNew()" />
        @if (openedId()) {
          <ui-action-button [action]="saveOver()" />
        }
      </div>
      @if (problem(); as problem) {
        <p class="m-0 text-sm text-danger" role="alert">{{ problem }}</p>
      }

      <div class="flex flex-col gap-2" [qitsEntityList]="images()">
        <h3 class="m-0 text-sm font-semibold text-fg">Sketches</h3>
        @if (sketches().length === 0) {
          <p [uiEmptyText]="imagesState()" class="m-0 text-sm text-fg-soft">No sketches yet.</p>
        }
        <ul class="m-0 flex list-none flex-wrap gap-3 p-0">
          @for (sketch of sketches(); track sketch.id) {
            <li
              class="flex w-40 flex-col gap-1 rounded-md border border-line p-2"
              [class.border-accent]="sketch.id === openedId()"
              [qitsEntity]="sketch"
              entityKey="id"
            >
              <img
                class="h-24 w-full rounded-sm object-contain"
                alt=""
                [src]="srcOf(sketch)"
                [fieldOf]="sketch"
                [qitsField]="{ derived: ['mimeType', 'dataBase64'] }"
              />
              <span class="truncate text-xs text-fg" [fieldOf]="sketch" qitsField="label">{{
                sketch.label
              }}</span>
              <span class="flex gap-2">
                <button
                  type="button"
                  class="open-sketch cursor-pointer border-0 bg-transparent p-0 text-xs text-accent underline"
                  [attr.aria-pressed]="sketch.id === openedId()"
                  (click)="openSketch(sketch)"
                >
                  Open
                </button>
                <button
                  type="button"
                  class="delete-sketch cursor-pointer border-0 bg-transparent p-0 text-xs text-danger underline disabled:opacity-50"
                  [disabled]="busy()"
                  (click)="remove(sketch)"
                >
                  Delete
                </button>
              </span>
            </li>
          }
        </ul>
      </div>
    </section>
  `,
})
export class RoomSketch {
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly adding = qitsMutation(ADD_REFINEMENT_ATTACHMENT);
  private readonly replacing = qitsMutation(REPLACE_REFINEMENT_ATTACHMENT);
  private readonly deleting = qitsMutation(DELETE_REFINEMENT_ATTACHMENT);

  /** The room's row id. */
  readonly roomId = input.required<number>();
  /** The page's read of the room's images. */
  readonly images = input.required<QitsResourceRef<RoomImages>>();

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  protected readonly inks = INKS;
  protected readonly weights = WEIGHTS;
  protected readonly colour = signal<string>(INKS[0].value);
  protected readonly width = signal<number>(WEIGHTS[1].value);
  protected readonly erasing = signal(false);
  protected readonly label = signal('Sketch');
  protected readonly openedId = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly problem = signal<string | null>(null);

  /** The strokes on the canvas, over the opened sketch (if any). */
  private readonly strokes = signal<readonly Stroke[]>([]);
  private drawing: Stroke | null = null;
  /** The opened sketch, drawn under the strokes. */
  private base: HTMLImageElement | null = null;

  protected readonly imagesState = computed(() => loadState(this.images()));

  protected readonly sketches = computed(() => {
    const images = this.images();
    return ((images.hasValue() ? images.value()?.attachments : undefined) ?? []).filter(
      (image) => image.source === 'SKETCH',
    );
  });

  protected readonly undo = computed((): Action => ({
    label: 'Undo',
    variant: 'muted',
    disabled: this.strokes().length === 0,
    callback: () => {
      this.strokes.update((strokes) => strokes.slice(0, -1));
      this.redraw();
    },
  }));

  protected readonly clear = computed((): Action => ({
    label: 'Clear',
    variant: 'muted',
    callback: () => {
      this.strokes.set([]);
      this.base = null;
      this.openedId.set(null);
      this.redraw();
    },
  }));

  protected readonly saveNew = computed((): Action => ({
    label: this.busy() ? 'Saving…' : 'Save as new',
    variant: 'success',
    disabled: this.busy() || !this.label().trim(),
    callback: () => void this.save(null),
  }));

  protected readonly saveOver = computed((): Action => ({
    label: this.busy() ? 'Saving…' : 'Save',
    variant: 'success',
    disabled: this.busy() || !this.label().trim(),
    callback: () => void this.save(this.openedId()),
  }));

  constructor() {
    afterNextRender(() => this.redraw());
  }

  protected srcOf(sketch: RoomAttachment): string {
    return attachmentSrc(sketch);
  }

  protected pickInk(colour: string): void {
    this.colour.set(colour);
    this.erasing.set(false);
  }

  protected down(event: PointerEvent): void {
    const point = this.pointOf(event);
    if (!point) return;
    this.drawing = {
      colour: this.erasing() ? PAPER : this.colour(),
      width: this.erasing() ? this.width() * 3 : this.width(),
      points: [point],
    };
  }

  protected move(event: PointerEvent): void {
    const point = this.drawing ? this.pointOf(event) : null;
    if (!point || !this.drawing) return;
    this.drawing.points.push(point);
    this.paint(this.drawing);
  }

  protected up(): void {
    if (!this.drawing) return;
    const stroke = this.drawing;
    this.drawing = null;
    this.strokes.update((strokes) => [...strokes, stroke]);
  }

  /** Puts a saved sketch on the canvas to draw on; Save then replaces it. */
  protected openSketch(sketch: RoomAttachment): void {
    if (!this.browser || !sketch.id) return;
    const image = new Image();
    image.onload = () => {
      this.base = image;
      this.strokes.set([]);
      this.redraw();
    };
    image.src = attachmentSrc(sketch);
    this.openedId.set(sketch.id);
    this.label.set(sketch.label ?? 'Sketch');
    this.problem.set(null);
  }

  protected async remove(sketch: RoomAttachment): Promise<void> {
    if (!sketch.id || this.busy()) return;
    this.busy.set(true);
    this.problem.set(null);
    try {
      await this.deleting.run({ path: { id: `${this.roomId()}`, attachmentId: sketch.id } });
      if (this.openedId() === sketch.id) this.openedId.set(null);
      this.images().reload();
    } catch (error) {
      this.problem.set(`Could not delete the sketch — ${workWriteRunRefusal(error)}`);
    } finally {
      this.busy.set(false);
    }
  }

  private async save(replacing: string | null): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.problem.set(null);
    try {
      const body = {
        label: this.label().trim(),
        source: 'SKETCH',
        mimeType: 'image/png',
        dataBase64: base64Of(this.canvas().nativeElement.toDataURL('image/png')),
      };
      if (replacing) {
        await this.replacing.run({
          path: { id: `${this.roomId()}`, attachmentId: replacing },
          body,
        });
      } else {
        await this.adding.run({ path: { id: `${this.roomId()}` }, body });
      }
      this.images().reload();
    } catch (error) {
      this.problem.set(`Could not save the sketch — ${workWriteRunRefusal(error)}`);
    } finally {
      this.busy.set(false);
    }
  }

  /** Where `event` is on the canvas, in the canvas's own pixels. */
  private pointOf(event: PointerEvent): { x: number; y: number } | null {
    const canvas = this.canvas().nativeElement;
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    return {
      x: ((event.clientX - box.left) * canvas.width) / box.width,
      y: ((event.clientY - box.top) * canvas.height) / box.height,
    };
  }

  private context(): CanvasRenderingContext2D | null {
    if (!this.browser) return null;
    return this.canvas().nativeElement.getContext('2d');
  }

  /** The paper, the opened sketch, then every stroke. */
  private redraw(): void {
    const context = this.context();
    if (!context) return;
    const { width, height } = context.canvas;
    context.fillStyle = PAPER;
    context.fillRect(0, 0, width, height);
    if (this.base) context.drawImage(this.base, 0, 0, width, height);
    for (const stroke of this.strokes()) this.paint(stroke);
  }

  private paint(stroke: Stroke): void {
    const context = this.context();
    if (!context || stroke.points.length === 0) return;
    context.strokeStyle = stroke.colour;
    context.lineWidth = stroke.width;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();
    const [first, ...rest] = stroke.points;
    context.moveTo(first.x, first.y);
    for (const point of rest) context.lineTo(point.x, point.y);
    if (rest.length === 0) context.lineTo(first.x + 0.1, first.y);
    context.stroke();
  }
}
