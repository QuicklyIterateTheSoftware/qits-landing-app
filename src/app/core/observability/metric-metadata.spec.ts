import { metricMetadata } from './metric-metadata';
import type { TelemetryMetricPoint } from './observability.consumes';

const withMetadata = (metadata: unknown) =>
  ({ name: 'm', metadata }) as unknown as TelemetryMetricPoint;

describe('metricMetadata', () => {
  it('reads the qits.* keys with a string value', () => {
    expect(
      metricMetadata(
        withMetadata({
          'qits.chart': 'pie',
          'qits.chart.levels': 'database,table',
          'qits.series-limit': 400,
          other: 'x',
        }),
      ),
    ).toEqual({ 'qits.chart': 'pie', 'qits.chart.levels': 'database,table' });
  });

  it('is empty for a series without metadata, or with something else in its place', () => {
    expect(metricMetadata({ name: 'm' })).toEqual({});
    expect(metricMetadata(withMetadata(null))).toEqual({});
    expect(metricMetadata(withMetadata('qits.chart=pie'))).toEqual({});
  });
});
