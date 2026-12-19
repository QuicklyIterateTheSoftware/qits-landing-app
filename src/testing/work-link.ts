import type { ValueProvider } from '@angular/core';
import {
  QITS_WORK_LINK,
  qitsWorkDetailPath,
  type QitsWorkLinkFactory,
} from '$core/work/work-briefs';

/**
 * Work references lead to the bare work item path, for a spec that renders them without the app's
 * own link (`provideWorkReferences()`). The library's default link needs the platform origins
 * (`provideQitsPlatformOrigins`), which this app does not provide: it replaces that link in
 * `app.config.ts`, and a spec replaces it here.
 */
export const testWorkLink: ValueProvider = {
  provide: QITS_WORK_LINK,
  useValue: ((project, qualifiedId) => ({
    href: qitsWorkDetailPath(project, qualifiedId),
  })) satisfies QitsWorkLinkFactory,
};
