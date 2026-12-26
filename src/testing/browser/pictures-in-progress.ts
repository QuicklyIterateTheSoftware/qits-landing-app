/**
 * Ends a test's picture with the test (qits-5392).
 *
 * `toMatchScreenshot` goes through every width and colour scheme, and nothing stops it when its
 * test reaches a time limit. It then ran on into the tests after it: the page it was taking had gone
 * with its test, so Playwright waited 30 s for it, and the picture put its own window size back in
 * the middle of another spec file (the Reorder tests found a window 2396 px high, with nothing to
 * scroll). It also asked `TestBed` for the router, which made the next test's configuration fail.
 *
 * So after each test, `pictureEnded()` waits for the shot being taken while the page is still there,
 * and the picture takes no further one.
 */
import { chai } from 'vitest';

/** A `toMatchScreenshot` that has not returned yet. */
interface Picture {
  readonly done: Promise<unknown>;
  testEnded: boolean;
}

type Matcher = (this: object, ...args: unknown[]) => Promise<unknown>;

/** The spec files of a page share `expect`, so the pictures in progress are kept with it. */
const PICTURES = Symbol.for('qits-landing.pictures-in-progress');
const matchers = chai.Assertion.prototype as unknown as { [PICTURES]?: Map<object, Picture> };

function wrapToMatchScreenshot(wrap: (original: Matcher) => Matcher): void {
  chai.util.overwriteMethod(
    chai.Assertion.prototype,
    'toMatchScreenshot',
    wrap as unknown as Parameters<typeof chai.util.overwriteMethod>[2],
  );
}

/**
 * Follows every picture. `installFreezes` calls `freezeScreenshots`, which makes one picture of a
 * shot per width and scheme: the wrap below it sees each shot, the one above it the whole picture.
 */
export function followPictures(installFreezes: () => void): void {
  if (matchers[PICTURES]) {
    installFreezes();
    return;
  }
  const pictures = (matchers[PICTURES] = new Map<object, Picture>());
  const refuseAfterTest = (assertion: object) => {
    if (pictures.get(assertion)?.testEnded) throw new Error('The test ended before its picture.');
  };
  wrapToMatchScreenshot(
    (shot) =>
      async function (...args) {
        refuseAfterTest(this);
        return shot.apply(this, args);
      },
  );
  installFreezes();
  wrapToMatchScreenshot(
    (picture) =>
      async function (...args) {
        const done = picture.apply(this, args);
        pictures.set(this, { done, testEnded: false });
        try {
          const result = await done;
          // The rest of the test's body must not run into the next test either.
          refuseAfterTest(this);
          return result;
        } finally {
          pictures.delete(this);
        }
      },
  );
}

/** Waits for the picture an ended test was still taking, if any. */
export async function pictureEnded(): Promise<void> {
  const open = [...(matchers[PICTURES]?.values() ?? [])];
  if (!open.length) return;
  for (const picture of open) picture.testEnded = true;
  await Promise.allSettled(open.map((picture) => picture.done));
}
