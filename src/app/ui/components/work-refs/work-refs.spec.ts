import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideQitsWorkBriefs } from '$core/work/work-briefs';
import { testWorkLink } from '../../../../testing/work-link';
import { qitsLinkWorkIds } from './work-refs';

const IDEA = 'idea:0192f3a4-1b2c-7d3e-8f40-5a6b7c8d9e0f';

describe('qitsLinkWorkIds', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [testWorkLink, provideQitsWorkBriefs(async () => [])],
    });
  });

  function link(html: string, project?: string) {
    const root = document.createElement('div');
    root.innerHTML = html;
    const undo = qitsLinkWorkIds(root, project, TestBed.inject(Injector));
    const drawn = (selector: string) =>
      [...root.querySelectorAll(selector)].map((element) => element.textContent?.trim());
    return { root, undo, drawn };
  }

  const PROSE = `<p>See qits-1, a-rr-2, ${IDEA}, qits-i-7, x-i-7, <b>@desk</b> and @ops; UTF-8.</p>`;

  it('draws every kind, and undo puts the very text back', () => {
    const { root, undo, drawn } = link(PROSE, 'qits');
    expect(drawn('qits-work-ref')).toEqual(['qits-1']);
    expect(drawn('qits-text-ref a')).toEqual(['a-rr-2', IDEA, 'qits-i-7', '@desk']);
    expect(drawn('qits-text-ref .font-semibold')).toEqual(['@ops']);
    undo();
    expect(root.innerHTML).toBe(PROSE);
    // One text node each side of the <b>, as before.
    expect(root.querySelector('p')!.childNodes).toHaveLength(3);
    undo();
    expect(root.innerHTML).toBe(PROSE);
  });

  it('draws only work ids in code, and nothing in a link', () => {
    const { drawn } = link(
      `<p><code>qits-1 a-rr-2 qits-i-7 @desk</code> <a href="#x">qits-3 a-rr-4 @desk</a></p>` +
        `<pre><code><span>qits-5 ${IDEA} @ops</span></code></pre><pre>qits-6 @desk</pre>`,
      'qits',
    );
    expect(drawn('qits-work-ref')).toEqual(['qits-1', 'qits-5', 'qits-6']);
    expect(drawn('qits-text-ref')).toEqual([]);
  });

  it('leaves everything alone without a project', () => {
    const { root } = link(PROSE);
    expect(root.innerHTML).toBe(PROSE);
  });
});
