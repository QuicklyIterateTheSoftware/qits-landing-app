import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { afterNextRender, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';

/**
 * How the Ideas page draws its ideas (qits-2820): `list`, one flat list in rank order, as before;
 * `tree`, each idea under the idea its `enabledBy` names.
 */
export type IdeasView = 'list' | 'tree';

/** The `localStorage` key holding the chosen view. */
export const IDEAS_VIEW_KEY = 'qits.ideas.view';

/** The view where none is stored, the stored one is unknown, or there is no storage. */
export const DEFAULT_IDEAS_VIEW: IdeasView = 'list';

const VIEWS: ReadonlySet<string> = new Set<IdeasView>(['list', 'tree']);

function storage(document: Document): Storage | undefined {
  try {
    return document.defaultView?.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * The Ideas page's view setting, per browser (not per account), switched by the gear on the page.
 * It works like the In Progress tab's (`InProgressViewStore`, qits-2051).
 *
 * Kept in `localStorage` under {@link IDEAS_VIEW_KEY}. Every read and write is guarded: with no
 * storage, or a storage that throws, the default applies and switching still works for the visit.
 * An unknown stored value reads as the default. The server render always uses the default; the
 * stored value is applied in the browser only after the first render (`afterNextRender`), so
 * hydration never meets a page drawn another way than the server drew it.
 */
@Injectable({ providedIn: 'root' })
export class IdeasViewStore {
  private readonly document = inject(DOCUMENT);
  private readonly current = signal<IdeasView>(DEFAULT_IDEAS_VIEW);
  private chosen = false;

  /** The view in use. */
  readonly view = this.current.asReadonly();

  constructor() {
    if (!isPlatformBrowser(inject(PLATFORM_ID))) return;
    // A choice made before the first render ends wins over what was stored.
    afterNextRender(() => {
      if (!this.chosen) this.current.set(this.stored());
    });
  }

  /** Uses `view` at once and keeps it for the next visit, when the browser lets it. */
  set(view: IdeasView): void {
    this.chosen = true;
    this.current.set(view);
    try {
      storage(this.document)?.setItem(IDEAS_VIEW_KEY, view);
    } catch {
      // Storage blocked or full: the view still holds for this visit.
    }
  }

  /** The stored view, or the default for none, an unknown one or no storage. */
  private stored(): IdeasView {
    try {
      const value = storage(this.document)?.getItem(IDEAS_VIEW_KEY);
      return value && VIEWS.has(value) ? (value as IdeasView) : DEFAULT_IDEAS_VIEW;
    } catch {
      return DEFAULT_IDEAS_VIEW;
    }
  }
}
