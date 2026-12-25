import type { AddImageResponses } from '../../api/projects';
import type { Consumed } from '@qits/angular';

/**
 * What the app reads from qits-projects' image store (qits-5210). `images.operations.ts` declares
 * these lists as its operations' `consumes`, so nothing else can be read, and its pact spec binds
 * exactly these fields.
 */

/**
 * `addImage`: the Markdown line that shows the stored image (`![<label>](<url>)`), which a comment
 * box puts in place of its upload's placeholder (`uiImagePaste`).
 */
export const ADD_IMAGE = ['markdown'] as const;

/** An added image, cut to what the comment boxes read. */
export type AddedImage = Consumed<AddImageResponses[201], typeof ADD_IMAGE>;

/** A refusal (400, 403, 404, 413): the service's own words. */
export const IMAGE_REFUSAL = ['message'] as const;
