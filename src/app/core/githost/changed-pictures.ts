import { inject, Injectable, signal } from '@angular/core';
import { blobDataUrl } from '$core/ui-builder/routes-bundles';
import { assetOf, inlineAssets, VIEWPORT_SIZES } from '$core/ui-builder/routes-manifest';
import { BASELINES_DIR, baselinePagePath } from './baseline-ref';
import { type ImageRead, type ImageSide } from './raw-image';
import { rawImageKey, RawImages } from './raw-images';

/** The window of a shot at no preset width: the browser tests' own (`browserViewport`). */
const OWN_WINDOW = { width: 800, height: 600 };

const LOADING: ImageSide = { status: 'loading' };

/** The window the frozen page at `path` was shot in, by the preset its file name names. */
export function pageWindow(path: string): { readonly width: number; readonly height: number } {
  const preset = /-(phone|tablet|desktop)-(?:light|dark)\.html$/.exec(path)?.[1];
  return preset ? VIEWPORT_SIZES[preset.toUpperCase() as keyof typeof VIEWPORT_SIZES] : OWN_WINDOW;
}

/**
 * The files the frozen page at `path` takes from beside it (its fonts): each one's path in the
 * repository, by the name `inlineAssets` puts it in under (`assets/<file>`).
 */
export function pageAssets(html: string, path: string): ReadonlyMap<string, string> {
  const assets = new Map<string, string>();
  for (const [, reference] of html.matchAll(/(?:url\(\s*["']?|\bsrc=["'])([^"')\s]+)/g)) {
    const name = assetOf(reference);
    if (!name || assets.has(name)) continue;
    const parts = path.split('/').slice(0, -1);
    for (const part of reference.split('/')) {
      if (part === '..') parts.pop();
      else if (part !== '.') parts.push(part);
    }
    assets.set(name, parts.join('/'));
  }
  return assets;
}

/**
 * What a changeset draws of a changed file instead of its text diff: an image (`RawImages`), or a
 * frozen page (qits-5501), whose HTML git holds as a reference like a screenshot's. The page's bytes
 * are read as an image's are; then the fonts it names, through their own references at the same
 * commit, go into it by value, as in the UI builder: a frame sends no bearer. A font that cannot be
 * read leaves the page in the reader's own.
 *
 * Staleness (qits-1270): `RawImages`': a fact about a commit is read once.
 */
@Injectable({ providedIn: 'root' })
export class ChangedPictures {
  private readonly images = inject(RawImages);

  /** Each page's HTML as stored, by its read's key; null when its bytes are no text. */
  private readonly texts = signal<ReadonlyMap<string, string | null>>(new Map());
  /** Each font as a `data:` URL, by its read's key; null when it cannot be one. */
  private readonly fonts = signal<ReadonlyMap<string, string | null>>(new Map());
  private readonly reading = new Set<string>();
  /** Each page once whole, so that the same one is handed on and its frame stays. */
  private readonly whole = new Map<string, ImageSide>();

  /** Starts reading what `read` names, unless held. Not in a reactive context. */
  start(read: ImageRead): void {
    this.images.image(read.repository, read.rev, read.path);
  }

  /** What is held for `read`, as the side it draws; a side with nothing to read says so. */
  side(read: ImageRead | null): ImageSide {
    const path = baselinePagePath(read?.path);
    if (read && path) return this.page(read, path);
    return this.images.side(read);
  }

  private page(read: ImageRead, path: string): ImageSide {
    const key = keyOf(read);
    const held = this.whole.get(key);
    if (held) return held;
    const stored = this.images.side(read);
    if (stored.status === 'error') return pageError(stored.message);
    if (stored.status === 'loading') return LOADING;
    const source = this.texts().get(key);
    if (source === undefined) {
      this.once(key, async () => {
        const text = await stored.blob.text().catch(() => null);
        for (const asset of pageAssets(text ?? '', path).values()) this.start(at(read, asset));
        this.texts.update((texts) => new Map(texts).set(key, text));
      });
      return LOADING;
    }
    if (source === null) return pageError('The image could not be loaded.');
    const urls: Record<string, string> = {};
    for (const [name, asset] of pageAssets(source, path)) {
      const url = this.font(at(read, asset));
      if (url === undefined) return LOADING;
      if (url) urls[name] = url;
    }
    const side: ImageSide = {
      status: 'loaded',
      blob: stored.blob,
      page: { html: inlineAssets(source, urls), source, ...pageWindow(path) },
    };
    this.whole.set(key, side);
    return side;
  }

  /** The font `read` names as a `data:` URL; undefined while it is read, null for none. */
  private font(read: ImageRead): string | null | undefined {
    const side = this.images.side(read);
    if (side.status !== 'loaded') return side.status === 'error' ? null : undefined;
    const key = keyOf(read);
    const url = this.fonts().get(key);
    if (url === undefined) {
      this.once(key, async () => {
        const made = await blobDataUrl(side.blob);
        this.fonts.update((fonts) => new Map(fonts).set(key, made));
      });
    }
    return url;
  }

  private once(key: string, work: () => Promise<void>): void {
    if (this.reading.has(key)) return;
    this.reading.add(key);
    void work();
  }
}

const keyOf = (read: ImageRead) => rawImageKey(read.repository, read.rev, read.path);

/** The reference to `path` at the commit of `read`. */
const at = (read: ImageRead, path: string): ImageRead => ({
  ...read,
  path: `${BASELINES_DIR}${path}.ref`,
});

/** Why a page is not drawn: an image's reasons (`RawImages`), said of the page. */
const pageError = (message: string): ImageSide => ({
  status: 'error',
  message: message.replace(/\bimage\b/g, 'page'),
});
