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
import { qitsCommitMessageRuns, type QitsCommitMessageRun } from './commit-message';
import { QitsTextRef } from './text-ref';
import { QitsWorkRef } from './work-ref';

/** Undoes one `qitsLinkWorkIds`; calling it again does nothing. */
export type QitsWorkIdsDisposer = () => void;

const NOT_LINKED = new Set(['A', 'QITS-WORK-REF', 'QITS-TEXT-REF', 'SCRIPT', 'STYLE', 'TEXTAREA']);
const NOTHING_TO_UNDO: QitsWorkIdsDisposer = () => undefined;

/** A reference's place in the text: its element, and the text it stands for. */
interface Placed {
  readonly host: HTMLElement;
  readonly text: string;
  readonly run: Exclude<QitsCommitMessageRun, { kind: 'text' }>;
}

/**
 * Draws the references in the text under `root`: every work id of `project` as a `<qits-work-ref>`,
 * in code too (qits-1898), and every release request, idea and mention outside code as a
 * `<qits-text-ref>`. The text of a link stays as it is.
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

  const placed: Placed[] = [];
  for (const text of texts) {
    const where = text.parentElement?.closest('code, pre') ? 'code' : 'prose';
    const runs = qitsCommitMessageRuns(text.data, project, where);
    if (runs.every((run) => run.kind === 'text')) continue;
    const pieces = doc.createDocumentFragment();
    for (const run of runs) {
      if (run.kind === 'text') {
        pieces.append(doc.createTextNode(run.text));
        continue;
      }
      const isWorkItem = run.kind === 'ref';
      if (isWorkItem) briefs.request(project, run.qualifiedId);
      const host = doc.createElement(isWorkItem ? 'qits-work-ref' : 'qits-text-ref');
      pieces.append(host);
      placed.push({ host, text: isWorkItem ? run.qualifiedId : run.ref.text, run });
    }
    text.replaceWith(pieces);
  }
  if (!placed.length) return NOTHING_TO_UNDO;

  const appRef = injector.get(ApplicationRef);
  const environmentInjector = injector.get(EnvironmentInjector);
  const refs: { ref: ComponentRef<unknown>; host: HTMLElement; text: string }[] = [];
  for (const { host, text, run } of placed) {
    const options = { hostElement: host, environmentInjector, elementInjector: injector };
    let ref: ComponentRef<unknown>;
    if (run.kind === 'ref') {
      ref = createComponent(QitsWorkRef, options);
      ref.setInput('qualifiedId', run.qualifiedId);
    } else {
      ref = createComponent(QitsTextRef, options);
      ref.setInput('ref', run.ref);
    }
    ref.setInput('project', project);
    appRef.attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    refs.push({ ref, host, text });
  }

  let undone = false;
  return () => {
    if (undone) return;
    undone = true;
    for (const { ref, host, text } of refs) {
      if (host.parentNode) restore(host, text);
      ref.destroy();
    }
  };
}

function restore(host: HTMLElement, original: string): void {
  let text = host.ownerDocument.createTextNode(original);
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
 * Draws the references in the HTML rendered into its element (`qitsLinkWorkIds`).
 */
@Directive({ selector: '[qitsWorkRefs]' })
export class QitsWorkRefs {
  /** The slug of the project whose text the HTML is; none means it is left alone. */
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
