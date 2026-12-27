import type { HttpTestingController } from '@angular/common/http/testing';
import { goldenMaster } from './golden-master';

/**
 * Answers the reads of an agent's item for the needs it may wait on (`agentItemNeeds`, qits-5418),
 * which an agent page makes for each agent that neither works nor declared a wait: qits-projects'
 * recorded ticket that needs another, one met and one not (qits-2494). Gives how many there were;
 * call `settled()` after it.
 */
export async function answerItemNeeds(http: HttpTestingController): Promise<number> {
  const item = await goldenMaster('a ticket that needs another', 'getWork');
  const reads = http.match((request) =>
    /^\/projects\/api\/work\/[^/?]+$/.test(request.urlWithParams),
  );
  for (const read of reads) if (!read.cancelled) read.flush(item);
  return reads.length;
}
