import { cutsHighlight } from './frame-highlight';

describe('cutsHighlight (qits-4765)', () => {
  const place = (element: Element, left: number, top: number, right: number, bottom: number) => {
    element.getBoundingClientRect = () =>
      ({ left, top, right, bottom, width: right - left, height: bottom - top }) as DOMRect;
  };

  /** A tile in a card on a 400 x 400 page; the card is 100 to 300 both ways. */
  function tile(overflow: string) {
    document.body.innerHTML = `<div style="overflow: ${overflow}"><p>2</p></div>`;
    const element = document.querySelector('p')!;
    place(document.documentElement, 0, 0, 400, 400);
    place(element.parentElement!, 100, 100, 300, 300);
    return element;
  }

  afterEach(() => {
    document.body.innerHTML = '';
    delete (document.documentElement as Partial<Element>).getBoundingClientRect;
  });

  it('is true at the edge of a card that clips, and false where there is room', () => {
    const element = tile('hidden');
    place(element, 100, 200, 200, 300);
    expect(cutsHighlight(element)).toBe(true);
    place(element, 110, 110, 200, 200);
    expect(cutsHighlight(element)).toBe(false);
  });

  it('is false at the edge of a card that does not clip', () => {
    const element = tile('visible');
    place(element, 100, 200, 200, 300);
    expect(cutsHighlight(element)).toBe(false);
  });

  it('is true at the page’s edge, and false without a box', () => {
    const element = tile('visible');
    place(element, 0, 0, 50, 50);
    expect(cutsHighlight(element)).toBe(true);
    place(element, 0, 0, 0, 0);
    expect(cutsHighlight(element)).toBe(false);
  });
});
