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

/**
 * Answers a project's repositories, once a release request's page asks for those of the request's own
 * project (qits-5892), with qits-githost's recording. True if it asked.
 */
export async function answerProjectRepositories(http: HttpTestingController): Promise<boolean> {
  const reads = http.match(({ url }) =>
    /^\/githost\/api\/projects\/[^/]+\/repositories$/.test(url),
  );
  for (const read of reads) {
    read.flush(
      await goldenMaster(
        'a project with repository rows, asked for by its slug',
        'listProjectRepositoryRecords',
        'qits-githost',
      ),
    );
  }
  return reads.length > 0;
}
