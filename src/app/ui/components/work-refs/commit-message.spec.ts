import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { FoundRef } from '$core/refs/ref-kinds';
import type { RefWord } from '$core/refs/ref-words';
import { SelectedProject } from '$core/projects/selected-project';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { resourceStub } from '../../../../testing/resource-stub';
import { QitsCommitMessage, qitsCommitMessageRuns } from './commit-message';

const IDEA = '0192f3a4-1b2c-7d3e-8f40-5a6b7c8d9e0f';

/** Knows the ids of `qits`, `nodes-4`, `qlaka-rr-32`, `ws-proof` and `@desk` (`RefKinds` has the real rule). */
function find(word: RefWord): FoundRef | undefined {
  if (word.text === 'nodes-4') return { kind: 'work-item', project: 'nodes' };
  if (word.kind === 'work-item' && word.text.startsWith('qits-')) {
    return { kind: 'work-item', project: 'qits' };
  }
  if (word.text === 'ws-812') {
    return {
      kind: 'workspace',
      slotId: 812,
      link: { exit: {} as never, params: { slotId: '812' } },
    };
  }
  if (word.value === 'worker-40') {
    return {
      kind: 'agent',
      agentId: 'a-40',
      name: 'worker-40',
      link: { exit: {} as never, params: { agentId: 'a-40' } },
    };
  }
  if (word.kind === 'release-request' && word.text === 'qlaka-rr-32') {
    return {
      kind: 'release-request',
      qualifiedId: word.text,
      link: { exit: {} as never, params: { requestId: word.text } },
    };
  }
  if (!['ws-proof', '@desk'].includes(word.text)) return undefined;
  return { kind: 'link', link: { exit: {} as never, params: { of: word.value } } };
}

/** The runs, short: text as a string, a reference as its text and where it leads. */
const runs = (message: string, project?: string, rendered?: 'prose' | 'code') =>
  qitsCommitMessageRuns(message, project, find, rendered).map((run) => {
    if (run.kind === 'text') return run.text;
    if (run.kind === 'workspace') return [run.text, run.slotId, run.link.params];
    if (run.kind === 'agent') return [run.text, 'agent', run.agentId, run.link.params];
    if (run.kind === 'release-request') return [run.text, 'release-request', run.link.params];
    return [run.text, run.kind === 'ref' ? run.project : run.link?.params];
  });

describe('qitsCommitMessageRuns', () => {
  it('splits a text at the words that name something, each with where it leads', () => {
    expect(
      runs(
        'fix(qits-12): UTF-8 for nodes-4 in qlaka-rr-32, other-4 on ws-proof in ws-812 by worker-40',
        'qits',
      ),
    ).toEqual([
      'fix(',
      ['qits-12', 'qits'],
      '): UTF-8 for ',
      ['nodes-4', 'nodes'],
      ' in ',
      ['qlaka-rr-32', 'release-request', { requestId: 'qlaka-rr-32' }],
      ', other-4 on ',
      ['ws-proof', { of: 'ws-proof' }],
      ' in ',
      ['ws-812', 812, { slotId: '812' }],
      ' by ',
      ['worker-40', 'agent', 'a-40', { agentId: 'a-40' }],
    ]);
  });

  it('keeps every mention, one that leads nowhere without a link', () => {
    expect(runs('ask @desk or @ops', 'qits')).toEqual([
      'ask ',
      ['@desk', { of: 'desk' }],
      ' or ',
      ['@ops', undefined],
    ]);
  });

  it("leaves a package's scope as text", () => {
    expect(runs('bump @angular/core', 'qits')).toEqual(['bump @angular/core']);
  });

  it('is all text without a project, and nothing for no message', () => {
    expect(runs('qits-12 @desk ws-proof')).toEqual(['qits-12 @desk ws-proof']);
    expect(runs('', 'qits')).toEqual([]);
  });

  it('leaves code in a message as text', () => {
    expect(runs('run `qits-12 @desk`', 'qits')).toEqual(['run `qits-12 @desk`']);
  });

  it('in rendered code emphasises no mention; a backtick left there masks nothing', () => {
    expect(runs('`qits-12` @ops', 'qits', 'code')).toEqual(['`', ['qits-12', 'qits'], '` @ops']);
  });
});

@Component({
  imports: [QitsCommitMessage],
  template: `<button type="button" (click)="pressed.set(pressed() + 1)">
    <qits-commit-message [message]="message" [project]="project()" />
  </button>`,
})
class Row {
  readonly message = `idea:${IDEA.toUpperCase()} qits-i-12 @Desk @ops`;
  readonly project = signal<string | undefined>('qits');
  readonly pressed = signal(0);
}

describe('QitsCommitMessage', () => {
  function render(project?: string) {
    const fixture = TestBed.createComponent(Row);
    fixture.componentInstance.project.set(project);
    fixture.detectChanges();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  const HREFS = [`/work/ideas/detail/${IDEA}`, '/work/ideas/detail/qits-i-12', '/desk'];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideQitsWorkBriefs(async () => []),
        { provide: SelectedProject, useValue: { projects: resourceStub({ entries: [] }) } },
      ],
    });
  });

  it('links to the pages as declared exits, a mention of anyone else emphasised', () => {
    const { fixture, element } = render('qits');
    const links = [...element.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(HREFS);
    expect(links.map((a) => a.getAttribute('data-qits-outcome'))).toEqual([
      'open-text-ref:idea',
      'open-text-ref:idea',
      'open-text-ref:desk',
    ]);
    expect(element.querySelector('.font-semibold')?.textContent).toBe('@ops');
    expect(element.textContent?.trim()).toBe(fixture.componentInstance.message);

    // The row around it is not pressed, and the exit's click handler has run.
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    links[0].dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.pressed()).toBe(0);
  });

  it('is plain text without a project', () => {
    const { element } = render();
    expect(element.querySelector('a, qits-text-ref, .font-semibold')).toBeNull();
  });
});
