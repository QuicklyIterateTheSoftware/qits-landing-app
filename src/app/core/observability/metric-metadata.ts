import type { TelemetryMetricPoint } from './observability.consumes';

/**
 * The `qits.*` metadata a sender declares for a metric (qits-4268): `metadata` on each series of
 * qits-observability's metrics read API, `{}` when nothing is declared, only `qits.*` keys, every
 * value a string. This is the one place that reads it off the answer, so only it changes if the
 * shape does. It keeps only the `qits.` keys with a string value, and reads a series without the
 * field (an older service) as declaring nothing.
 */
export function metricMetadata(point: TelemetryMetricPoint): Readonly<Record<string, string>> {
  const kept: Record<string, string> = {};
  for (const [key, value] of Object.entries(point.metadata ?? {})) {
    if (key.startsWith('qits.') && typeof value === 'string') kept[key] = value;
  }
  return kept;
}
