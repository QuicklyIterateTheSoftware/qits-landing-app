import type { QitsDomainEvent } from '@qits/angular';
import type { LiveFrame } from './live-stream';

/**
 * The rows of the frames of `kind` as the domain event `name`, whose payload they have (qits-5603):
 * for a `LiveChanges` whose readers ask of a row what they ask of the event while there is no stream.
 */
export const rowsAsEvents =
  (kind: string, name: string) =>
  (frame: LiveFrame): readonly QitsDomainEvent[] | undefined =>
    frame.kind === kind && frame.row ? [{ name, payload: JSON.stringify(frame.row) }] : undefined;
