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
import { RefKinds } from '$core/refs/ref-kinds';
import { QitsWorkBriefs } from '$core/work/work-briefs';
import { AgentName } from '$patterns/agents/agent-name/agent-name';
import { WorkspaceRef } from '$patterns/workspaces/workspace-ref/workspace-ref';
import { qitsCommitMessageRuns, type QitsCommitMessageRun } from './commit-message';
import { QitsReleaseRequestRef } from './release-request-ref';
import { QitsTextRef } from './text-ref';
import { QitsWorkRef } from './work-ref';

/** Undoes one `qitsLinkWorkIds`; calling it again does nothing. */
export type QitsWorkIdsDisposer = () => void;

const NOT_LINKED = new Set([
  'A',
  'QITS-WORK-REF',
  'QITS-RR-REF',
  'QITS-TEXT-REF',
  'APP-WORKSPACE-REF',
  'APP-AGENT-NAME',
  'SCRIPT',
  'STYLE',
  'TEXTAREA',
]);
const NOTHING_TO_UNDO: QitsWorkIdsDisposer = () => undefined;

/** A reference's place in the text: its element, and what it draws. */
interface Placed {
  readonly host: HTMLElement;
  readonly run: Exclude<QitsCommitMessageRun, { kind: 'text' }>;
}

/**
 * Draws the references in the text of `project` under `root` (`RefKinds` says what is one): every
 * work id as a `<qits-work-ref>`, in code too (qits-1898), and every other one outside code as a
 * `<qits-text-ref>`. The text of a link stays as it is.
 *
 * Finding them reads the signals of the lists they are in, so an effect that calls this runs again
 * when one of those arrives; drawing them reads none for it.
 */
export function qitsLinkWorkIds(
  root: HTMLElement,
  project: string | undefined,
  injector: Injector,
): QitsWorkIdsDisposer {
  if (!project || !isPlatformBrowser(injector.get(PLATFORM_ID))) return NOTHING_TO_UNDO;
  const refKinds = injector.get(RefKinds);
  const walker = root.ownerDocument.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode: (node) => {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        return NOT_LINKED.has((node as Element).tagName)
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_SKIP;
      },
    },
  );
  const texts: { readonly node: Text; readonly runs: readonly QitsCommitMessageRun[] }[] = [];
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const where = node.parentElement?.closest('code, pre') ? 'code' : 'prose';
    const runs = qitsCommitMessageRuns(
      node.data,
      project,
      (word, text) => refKinds.find(word, text),
      where,
    );
    if (runs.some((run) => run.kind !== 'text')) texts.push({ node, runs });
  }
  return texts.length ? untracked(() => draw(texts, injector)) : NOTHING_TO_UNDO;
}

function draw(
  texts: readonly { readonly node: Text; readonly runs: readonly QitsCommitMessageRun[] }[],
  injector: Injector,
): QitsWorkIdsDisposer {
  const briefs = injector.get(QitsWorkBriefs);
  const placed: Placed[] = [];
  for (const { node, runs } of texts) {
    const doc = node.ownerDocument;
    const pieces = doc.createDocumentFragment();
    for (const run of runs) {
      if (run.kind === 'text') {
        pieces.append(doc.createTextNode(run.text));
        continue;
      }
      if (run.kind === 'ref') briefs.request(run.project, run.text);
      const tag =
        run.kind === 'ref'
          ? 'qits-work-ref'
          : run.kind === 'release-request'
            ? 'qits-rr-ref'
            : run.kind === 'workspace'
              ? 'app-workspace-ref'
              : run.kind === 'agent'
                ? 'app-agent-name'
                : 'qits-text-ref';
      const host = doc.createElement(tag);
      pieces.append(host);
      placed.push({ host, run });
    }
    node.replaceWith(pieces);
  }

  const appRef = injector.get(ApplicationRef);
  const environmentInjector = injector.get(EnvironmentInjector);
  const refs: { ref: ComponentRef<unknown>; host: HTMLElement; text: string }[] = [];
  for (const { host, run } of placed) {
    const options = { hostElement: host, environmentInjector, elementInjector: injector };
    let ref: ComponentRef<unknown>;
    if (run.kind === 'ref') {
      ref = createComponent(QitsWorkRef, options);
      ref.setInput('project', run.project);
      ref.setInput('qualifiedId', run.text);
    } else if (run.kind === 'release-request') {
      ref = createComponent(QitsReleaseRequestRef, options);
      ref.setInput('qualifiedId', run.text);
      ref.setInput('link', run.link);
    } else if (run.kind === 'workspace') {
      ref = createComponent(WorkspaceRef, options);
      ref.setInput('slotId', run.slotId);
      ref.setInput('label', run.text);
      ref.setInput('link', run.link);
    } else if (run.kind === 'agent') {
      ref = createComponent(AgentName, options);
      ref.setInput('name', run.text);
      ref.setInput('agentId', run.agentId);
      ref.setInput('lazy', true);
      ref.setInput('link', run.link);
    } else {
      ref = createComponent(QitsTextRef, options);
      ref.setInput('text', run.text);
      ref.setInput('link', run.link);
    }
    appRef.attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    refs.push({ ref, host, text: run.text });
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
 * Draws the references in the HTML rendered into its element (`qitsLinkWorkIds`), and again when
 * a list of what they may name arrives.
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
      onCleanup(qitsLinkWorkIds(this.host.nativeElement, project, this.injector));
    });
  }
}
