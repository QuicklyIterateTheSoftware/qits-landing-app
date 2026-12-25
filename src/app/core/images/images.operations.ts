import { qitsOperation } from '@qits/angular';
import { addImage } from '../../api/projects';
import { ADD_IMAGE as ADD_IMAGE_PATHS, IMAGE_REFUSAL } from './images.consumes';

/**
 * qits-projects' image store declared as operations (qits-5210); `images.operations.pact.spec.ts`
 * binds each with the same provider, operationId and `consumes`.
 */

/**
 * An image pasted into a comment box (`addImage`, `attach-pasted-image`): stored for the project,
 * answered with the Markdown line that shows it (`uiImagePaste`).
 */
export const ADD_IMAGE = qitsOperation({
  provider: 'qits-projects-goservice',
  operationId: 'addImage',
  method: 'POST',
  call: addImage,
  consumes: ADD_IMAGE_PATHS,
  errorConsumes: IMAGE_REFUSAL,
});
