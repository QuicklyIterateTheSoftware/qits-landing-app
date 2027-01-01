import type { Consumed } from '@qits/angular';
import type { GetReleaseRequestSizeReportResponses } from '../../api/release';

/**
 * `SIZE_REPORT` (`getReleaseRequestSizeReport`, qits-6145): a release request's generic build
 * output sizes, grouped by category and entry with contributing inputs, beside the newest released
 * version's durable summary.
 * `size-report.operations.ts` declares this list as `consumes`, and
 * `size-report.operations.pact.spec.ts` binds it across all recorded states.
 */
export const GET_SIZE_REPORT = [
  'report.sha',
  'report.outdated',
  'report.storedAt',
  'report.stepRunId',
  'report.prunedAt',
  'state',
  'producer',
  'totals.rawBytes',
  'totals.compressedBytes',
  'categories[].category',
  'categories[].rawBytes',
  'categories[].compressedBytes',
  'categories[].count',
  'entries[].name',
  'entries[].file',
  'entries[].category',
  'entries[].rawBytes',
  'entries[].compressedBytes',
  'entries[].entryPoint',
  'entries[].inputs[].path',
  'entries[].inputs[].group',
  'entries[].inputs[].bytes',
  'entries[].truncatedInputs',
  'released.request',
  'released.version',
  'released.sha',
  'released.at',
  'released.producer',
  'released.totals.rawBytes',
  'released.totals.compressedBytes',
  'released.categories[].category',
  'released.categories[].rawBytes',
  'released.categories[].compressedBytes',
  'released.categories[].count',
  'released.entries[].name',
  'released.entries[].category',
  'released.entries[].rawBytes',
  'released.entries[].compressedBytes',
] as const;

/** A release request's size report answer. */
export type SizeReportAnswer = Consumed<
  GetReleaseRequestSizeReportResponses[200],
  typeof GET_SIZE_REPORT
>;

/** One category summary in a size report or baseline. */
export type SizeReportCategory = NonNullable<SizeReportAnswer['categories']>[number];

/** One emitted build output entry with its contributing inputs. */
export type SizeReportEntry = NonNullable<SizeReportAnswer['entries']>[number];

/** One contributing module/file inside an entry. */
export type SizeReportInput = NonNullable<SizeReportEntry['inputs']>[number];

/** The newest released version's durable size summary. */
export type SizeReportBaseline = NonNullable<SizeReportAnswer['released']>;

/** One logical entry in the baseline summary. */
export type SizeReportBaselineEntry = NonNullable<SizeReportBaseline['entries']>[number];
