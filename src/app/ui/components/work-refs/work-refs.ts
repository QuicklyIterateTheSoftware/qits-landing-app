import { isPlatformBrowser } from '@angular/common';
import {
  afterRenderEffect,
  ApplicationRef,
  createComponent,
  Directive,
  ElementRef,
  EnvironmentInjector,
  inject,
  Injector,
  input,
  PLATFORM_ID,
  untracked,
  type ComponentRef,
} from '@angular/core';
import { QitsWorkBriefs } from '$core/work/work-briefs';
import { qitsCommitMessageRuns } from './commit-message';
import { QitsWorkRef } from './work-ref';

/** Undoes one `qitsLinkWorkIds`; calling it again does nothing. */
export type QitsWorkIdsDisposer = () => void;

const HOST_TAG = 'qits-work-ref';
const NOT_LINKED = new Set(['A', 'QITS-WORK-REF', 'SCRIPT', 'STYLE', 'TEXTAREA']);
const NOTHING_TO_UNDO: QitsWorkIdsDisposer = () => undefined;

/**
 * Draws every work id of `project` in the text under `root` as a `<qits-work-ref>`.
 */
export function qitsLinkWorkIds(
  root: HTMLElement,
  project: string | undefined,
  injector: Injector,
): QitsWorkIdsDisposer {
  if (!project || !isPlatformBrowser(injector.get(PLATFORM_ID))) return NOTHING_TO_UNDO;
  const doc = root.ownerDocument;
  const briefs = injector.get(QitsWorkBriefs);

  const texts: Text[] = [];
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      return NOT_LINKED.has((node as Element).tagName)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_SKIP;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node as Text);

  const placed: { host: HTMLElement; qualifiedId: string }[] = [];
  for (const text of texts) {
    const runs = qitsCommitMessageRuns(text.data, project);
    if (!runs.some((run) => run.kind === 'ref')) continue;
    const pieces = doc.createDocumentFragment();
    for (const run of runs) {
      if (run.kind === 'text') {
        pieces.append(doc.createTextNode(run.text));
        continue;
      }
      briefs.request(project, run.qualifiedId);
      const host = doc.createElement(HOST_TAG);
      pieces.append(host);
      placed.push({ host, qualifiedId: run.qualifiedId });
    }
    text.replaceWith(pieces);
  }
  if (!placed.length) return NOTHING_TO_UNDO;

  const appRef = injector.get(ApplicationRef);
  const environmentInjector = injector.get(EnvironmentInjector);
  const refs: { ref: ComponentRef<QitsWorkRef>; host: HTMLElement; qualifiedId: string }[] = [];
  for (const { host, qualifiedId } of placed) {
    const ref = createComponent(QitsWorkRef, {
      hostElement: host,
      environmentInjector,
      elementInjector: injector,
    });
    ref.setInput('project', project);
    ref.setInput('qualifiedId', qualifiedId);
    appRef.attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    refs.push({ ref, host, qualifiedId });
  }

  let undone = false;
  return () => {
    if (undone) return;
    undone = true;
    for (const { ref, host, qualifiedId } of refs) {
      if (host.parentNode) restore(host, qualifiedId);
      ref.destroy();
    }
  };
}

function restore(host: HTMLElement, qualifiedId: string): void {
  let text = host.ownerDocument.createTextNode(qualifiedId);
  host.replaceWith(text);
  const before = text.previousSibling;
  if (before?.nodeType === Node.TEXT_NODE) {
    (before as Text).appendData(text.data);
    text.remove();
    text = before as Text;
  }
  const after = text.nextSibling;
  if (after?.nodeType === Node.TEXT_NODE) {
    text.appendData((after as Text).data);
    after.remove();
  }
}

/**
 * Draws the work ids of a project in the HTML rendered into its element as `<qits-work-ref>`s.
 */
@Directive({ selector: '[qitsWorkRefs]' })
export class QitsWorkRefs {
  /** The slug of the project whose work ids the HTML spells; none means it is left alone. */
  readonly qitsWorkRefs = input<string | undefined>(undefined);
  /** What was bound to `[innerHTML]`: any change re-links the new subtree. */
  readonly qitsWorkRefsHtml = input<unknown>(undefined);

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    afterRenderEffect((onCleanup) => {
      const project = this.qitsWorkRefs();
      this.qitsWorkRefsHtml();
      const undo = untracked(() =>
        qitsLinkWorkIds(this.host.nativeElement, project, this.injector),
      );
      onCleanup(undo);
    });
  }
}
