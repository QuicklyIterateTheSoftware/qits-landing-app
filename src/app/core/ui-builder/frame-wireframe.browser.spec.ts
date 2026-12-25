import { HIGHLIGHT, highlight, highlightCss } from './frame-highlight';
import { CUT, hoverMark, markCuts, wireframeCss } from './frame-wireframe';
import { applyDiff, diffCss, diffPitch } from './pitch-diff';

/**
 * The wireframe's rules as a browser computes them in a real frame (qits-4780). No screenshot: the
 * page shows a frame's marks only for a bundle that records `dataMarks`, and no recording has one.
 */
describe('the wireframe in the frame (qits-4780)', () => {
  const TOKENS = `:root { --color-warning: rgb(180, 83, 9); --color-success: rgb(4, 120, 87);
    --color-ocean-deep-300: rgb(99, 179, 237); --color-accent: rgb(29, 78, 216); }`;
  const MARKS = `
    <h1>Projects</h1>
    <ul data-qits-source="p#list">
      <li data-qits-item="id=1">
        <b data-qits-field="name">Qits</b> <i data-qits-derived="a b">3 parts</i>
      </li>
    </ul>
    <p data-qits-source="p#list" data-qits-derived="projects">1 project</p>
    <section data-qits-source="p#one" data-qits-item="id=2">Joined</section>`;

  let frame: HTMLIFrameElement;

  afterEach(() => frame.remove());

  /** A frame showing `body`, with the builder's style in it; `tokens` is the freeze's own CSS. */
  async function open(body: string, tokens = TOKENS, hoveredOnly = false) {
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.style.cssText = 'width: 500px; height: 300px';
    frame.srcdoc = `<!doctype html><style>${tokens} body { margin: 24px; } li { margin: 12px; }</style>${body}`;
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve));
    document.body.append(frame);
    await loaded;
    const doc = frame.contentDocument!;
    const style = doc.createElement('style');
    style.textContent = `${wireframeCss(() => 'rgb(1, 2, 3)', hoveredOnly)}\n${highlightCss('rgb(1, 2, 3)')}`;
    doc.head.append(style);
    return {
      doc,
      find: (selector: string) => doc.querySelector(selector)!,
      outline: (selector: string) => {
        const { outlineStyle, outlineColor, outlineOffset } = getComputedStyle(
          doc.querySelector(selector)!,
        );
        return `${outlineStyle} ${outlineColor} ${outlineOffset}`;
      },
      // A browser rounds a line's width down to whole device pixels, so only compare widths.
      width: (selector: string) =>
        parseFloat(getComputedStyle(doc.querySelector(selector)!).outlineWidth),
    };
  }

  it('outlines each kind in its own line, and nothing without a mark', async () => {
    const { outline } = await open(MARKS);
    expect(outline('ul')).toBe('dashed rgb(180, 83, 9) 4px');
    expect(outline('li')).toBe('solid rgb(4, 120, 87) 2px');
    expect(outline('b')).toBe('dotted rgb(99, 179, 237) 1px');
    expect(outline('i')).toBe('dotted rgb(99, 179, 237) 1px');
    // A count over a read is a value; a joined read's item is an item.
    expect(outline('p')).toBe('dotted rgb(99, 179, 237) 1px');
    expect(outline('section')).toBe('solid rgb(4, 120, 87) 2px');
    expect(outline('h1')).toContain('none');
  });

  it('takes the page’s own colour for a token the freeze does not define', async () => {
    const { outline } = await open(MARKS, '');
    expect(outline('ul')).toBe('dashed rgb(1, 2, 3) 4px');
    expect(outline('li')).toBe('solid rgb(1, 2, 3) 2px');
    expect(outline('b')).toBe('dotted rgb(1, 2, 3) 1px');
  });

  it('thickens the hovered mark alone, not the marks around it', async () => {
    const { doc, find, outline, width } = await open(MARKS);
    const [list, item, field] = ['ul', 'li', 'b'].map(width);
    hoverMark(doc, find('b'));
    expect(width('b')).toBeGreaterThan(field);
    expect(outline('b')).toBe('dotted rgb(99, 179, 237) 1px');
    expect(getComputedStyle(find('b')).cursor).toBe('pointer');
    expect([width('ul'), width('li')]).toEqual([list, item]);

    hoverMark(doc, find('li'));
    expect(width('li')).toBeGreaterThan(item);
    expect(width('b')).toBe(field);
    hoverMark(doc, null);
    expect(['ul', 'li', 'b'].map(width)).toEqual([list, item, field]);
  });

  it('lets the highlight win on every kind, hovered or not', async () => {
    const { doc, find, outline, width } = await open(MARKS);
    for (const selector of ['ul', 'li', 'b']) {
      highlight(find(selector));
      hoverMark(doc, find(selector));
      expect(outline(selector)).toBe('solid rgb(29, 78, 216) 2px');
      expect(width(selector)).toBe(3);
      find(selector).removeAttribute(HIGHLIGHT);
    }
  });

  it('draws the outline inside a mark that fills a clipping card, also when selected', async () => {
    const { doc, find, outline } = await open(
      `<div style="overflow: hidden"><ul data-qits-source="p#list" style="margin: 0"><li>x</li></ul></div>${MARKS}`,
    );
    markCuts(doc);
    expect(outline('ul')).toBe('dashed rgb(180, 83, 9) -2px');
    expect(find('section').hasAttribute(CUT)).toBe(false);
    highlight(find('ul'));
    expect(outline('ul')).toBe('solid rgb(29, 78, 216) -3px');
  });

  it('leaves the pitch diff’s outlines alone, but for the hovered mark', async () => {
    const { doc, find, outline } = await open(MARKS, TOKENS, true);
    const style = doc.createElement('style');
    style.textContent = diffCss('rgb(29, 78, 216)');
    doc.head.append(style);
    const original = new DOMParser().parseFromString(MARKS.replace('Qits', 'Old'), 'text/html');
    hoverMark(doc, find('i'));
    markCuts(doc);
    const diff = diffPitch(original, doc);
    applyDiff(diff);
    // What the builder adds is no change of the pitch.
    expect([...diff.marks].filter(([, mark]) => mark !== 'same').map(([e]) => e.tagName)).toEqual([
      'B',
    ]);
    expect(outline('b')).toBe('solid rgb(29, 78, 216) -1px');
    for (const kept of ['ul', 'li', 'p', 'section']) expect(outline(kept)).toContain('none');
    expect(outline('i')).toBe('dotted rgb(99, 179, 237) 1px');
  });
});
