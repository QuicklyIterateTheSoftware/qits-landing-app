import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { textRefLink } from '$core/refs/text-ref-links';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { QitsCommitMessage, qitsCommitMessageRuns } from './commit-message';

const IDEA = '0192f3a4-1b2c-7d3e-8f40-5a6b7c8d9e0f';

/** The runs, short: text as a string, a reference as its kind and text. */
const runs = (message: string, project?: string, rendered?: 'prose' | 'code') =>
  qitsCommitMessageRuns(message, project, rendered).map((run) => {
    if (run.kind === 'text') return run.text;
    return run.kind === 'ref' ? ['work-item', run.qualifiedId] : [run.ref.kind, run.ref.text];
  });

describe('qitsCommitMessageRuns', () => {
  it("finds the project's work ids, and leaves any other slug's as text", () => {
    expect(runs('fix(qits-12): UTF-8 for qits-13, other-4 and QITS-5', 'qits')).toEqual([
      'fix(',
      ['work-item', 'qits-12'],
      '): UTF-8 for ',
      ['work-item', 'qits-13'],
      ', other-4 and QITS-5',
    ]);
  });

  it('finds release requests, ideas and mentions', () => {
    expect(runs(`qits-ci-service-rr-3 from idea:${IDEA}, ask @desk or @ops`, 'qits')).toEqual([
      ['release-request', 'qits-ci-service-rr-3'],
      ' from ',
      ['idea', `idea:${IDEA}`],
      ', ask ',
      ['mention', '@desk'],
      ' or ',
      ['mention', '@ops'],
    ]);
  });

  it("leaves a package's scope as text", () => {
    expect(runs('bump @angular/core', 'qits')).toEqual(['bump @angular/core']);
  });

  it("finds the project's idea ids, and leaves any other slug's as text", () => {
    expect(runs('from qits-i-12, not other-i-3 or QITS-i-4', 'qits')).toEqual([
      'from ',
      ['idea', 'qits-i-12'],
      ', not other-i-3 or QITS-i-4',
    ]);
    expect(runs('from qits-i-12', 'qits-i')).toEqual(['from qits-i-12']);
  });

  it('is all text without a project, and nothing for no message', () => {
    expect(runs('qits-12 @desk a-rr-1')).toEqual(['qits-12 @desk a-rr-1']);
    expect(runs('', 'qits')).toEqual([]);
  });

  it('leaves code in a message as text', () => {
    expect(runs('run `qits-12 @desk`', 'qits')).toEqual(['run `qits-12 @desk`']);
  });

  it('in rendered code finds only work ids; a backtick left there masks nothing', () => {
    expect(runs('`qits-12` @desk a-rr-1 qits-i-1', 'qits', 'code')).toEqual([
      '`',
      ['work-item', 'qits-12'],
      '` @desk a-rr-1 qits-i-1',
    ]);
  });
});

@Component({
  imports: [QitsCommitMessage],
  template: `<button type="button" (click)="pressed.set(pressed() + 1)">
    <qits-commit-message [message]="message" [project]="project()" />
  </button>`,
})
class Row {
  readonly message = `a-rr-1 idea:${IDEA.toUpperCase()} qits-i-12 @Desk @ops`;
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

  const HREFS = [
    '/projects/qits/releases/requests/a-rr-1',
    `/projects/qits/ideas/detail/${IDEA}`,
    '/projects/qits/ideas/detail/qits-i-12',
    '/projects/qits/desk',
  ];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideQitsWorkBriefs(async () => []),
      ],
    });
  });

  it('links to the pages as declared exits, a mention of anyone else emphasised', () => {
    TestBed.configureTestingModule({ providers: [textRefLink] });
    const { fixture, element } = render('qits');
    const links = [...element.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(HREFS);
    expect(links.map((a) => a.getAttribute('data-qits-outcome'))).toEqual([
      'open-text-ref:releaseRequest',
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

  it('links to the bare paths without the app’s own links', () => {
    const { element } = render('qits');
    const links = [...element.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(HREFS);
  });

  it('is plain text without a project', () => {
    const { element } = render();
    expect(element.querySelector('a, qits-text-ref, .font-semibold')).toBeNull();
  });
});
