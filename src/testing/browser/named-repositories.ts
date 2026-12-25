import type { HttpTestingController } from '@angular/common/http/testing';
import { goldenMaster } from './golden-master';

/**
 * Answers the repositories a page reads once a text on it holds a word that may name one, such as
 * `csa-rr-1` (`RefKinds`, qits-5272), from "a project with repository rows". None of the recorded
 * texts names one of those, so the words stay text.
 */
export async function answerNamedRepositories(http: HttpTestingController): Promise<void> {
  for (const read of http.match('/githost/api/repository-records')) {
    read.flush(
      await goldenMaster('a project with repository rows', 'listRepositoryRecords', 'qits-githost'),
    );
  }
}
