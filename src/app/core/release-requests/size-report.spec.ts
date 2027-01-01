import { releaseGoldenMasters as masters } from '../../../testing/golden-masters';
import type { SizeReportAnswer } from './size-report.consumes';
import {
  categoryLabel,
  categorySummaries,
  categoryTone,
  comparedSizeBaseline,
  effectiveMetric,
  entriesToTreemapItems,
  entryRows,
  filesToTreemapItems,
  filterAndSortEntries,
  groupEntryInputs,
  groupsToTreemapItems,
  hasCompressedSizes,
  nothingToCompareSizes,
  shareText,
  sizeDelta,
  squarifyTreemap,
  totalSizeDelta,
  type TreemapItem,
} from './size-report';

const AVAILABLE = 'a release request with a test report';
const NO_SIZES = 'a release request whose test report has no sizes';
const NO_REPORT = 'a release request without a test report';

const reportOf = (state: string) =>
  masters.body<SizeReportAnswer>(state, 'getReleaseRequestSizeReport');

describe('size-report helpers', () => {
  it('detects compressed sizes and resolves effective metric cleanly', () => {
    const available = reportOf(AVAILABLE);
    expect(hasCompressedSizes(available)).toBe(true);
    expect(effectiveMetric('compressed', available)).toBe('compressed');
    expect(effectiveMetric('raw', available)).toBe('raw');

    const rawOnly: SizeReportAnswer = {
      ...available,
      totals: { rawBytes: 412000, compressedBytes: null },
      categories: available.categories.map((cat) => ({ ...cat, compressedBytes: null })),
      entries: available.entries.map((entry) => ({ ...entry, compressedBytes: null })),
    };
    expect(hasCompressedSizes(rawOnly)).toBe(false);
    expect(effectiveMetric('compressed', rawOnly)).toBe('raw');
    expect(hasCompressedSizes(reportOf(NO_REPORT))).toBe(false);
  });

  it('computes signed byte and percentage deltas, including new outputs and self-exclusion', () => {
    expect(sizeDelta(210000, 200000, true)).toEqual({
      bytes: 10000,
      percent: 5,
      text: '+9.77 KiB (+5%)',
      tone: 'worse',
    });
    expect(sizeDelta(180000, 200000, true)).toEqual({
      bytes: -20000,
      percent: -10,
      text: '−19.5 KiB (−10%)',
      tone: 'better',
    });
    expect(sizeDelta(32000, 32000, true)).toEqual({
      bytes: 0,
      percent: 0,
      text: '±0 B',
      tone: 'none',
    });
    expect(sizeDelta(12000, null, true)).toEqual({
      bytes: 12000,
      percent: null,
      text: '+11.7 KiB (new)',
      tone: 'worse',
    });
    expect(sizeDelta(12000, null, false)).toBeNull();

    const available = reportOf(AVAILABLE);
    expect(comparedSizeBaseline(available, 'csa-rr-1')?.version).toBe('2026.1209.104500');
    expect(comparedSizeBaseline(available, 'csa-rr-0')).toBeNull();
    expect(nothingToCompareSizes(available)).toContain('newest released version');
    expect(nothingToCompareSizes(reportOf(NO_REPORT))).toContain('No released version');
  });

  it('computes total and per-category summaries and deltas for raw and gzip metrics', () => {
    const available = reportOf(AVAILABLE);
    const baseline = comparedSizeBaseline(available, 'csa-rr-1');

    const rawDelta = totalSizeDelta(available, baseline, 'raw');
    expect(rawDelta?.bytes).toBe(14000);
    expect(rawDelta?.tone).toBe('worse');

    const gzipDelta = totalSizeDelta(available, baseline, 'compressed');
    expect(gzipDelta?.bytes).toBe(4300);
    expect(gzipDelta?.tone).toBe('worse');

    const categories = categorySummaries(available, baseline, 'raw');
    expect(categories.map((cat) => cat.category)).toEqual(['initial', 'lazy', 'asset', 'server']);
    expect(categories[0].label).toBe('Initial');
    expect(categories[0].delta?.bytes).toBe(10000);
    expect(categories[2].delta?.bytes).toBe(0);
    expect(categories[2].delta?.text).toBe('±0 B');
  });

  it('handles arbitrary producer categories deterministically', () => {
    expect(categoryLabel('go-binary')).toBe('Go-binary');
    expect(categoryLabel('initial')).toBe('Initial');
    expect(categoryLabel('')).toBe('Other');
    expect(categoryTone('initial')).toBe('accent');
    expect(categoryTone('custom-layer')).toBe(categoryTone('custom-layer'));
    expect(shareText(1, 5000)).toBe('<0.1%');
    expect(shareText(0, 5000)).toBe('0%');
  });

  it('groups entry inputs by package/folder and prepares drill-down treemap items', () => {
    const available = reportOf(AVAILABLE);
    const main = available.entries[0];
    const groups = groupEntryInputs(main);
    expect(groups.map((g) => [g.group, g.bytes])).toEqual([
      ['@angular/core', 128000],
      ['src/app', 54000],
      ['src', 28000],
    ]);

    const groupItems = groupsToTreemapItems(groups);
    expect(groupItems[0].drillable).toBe(true);
    const fileItems = filesToTreemapItems(groups[0].files);
    expect(fileItems).toHaveLength(1);
    expect(fileItems[0].label).toBe('core.mjs');
    expect(fileItems[0].drillable).toBe(false);
  });

  it('filters entries by category and module/output search, and sorts cleanly', () => {
    const available = reportOf(AVAILABLE);
    const baseline = comparedSizeBaseline(available, 'csa-rr-1');
    const rows = entryRows(available, baseline, 'raw');

    const onlyInitial = filterAndSortEntries(rows, 'initial', '', 'raw', 'desc');
    expect(onlyInitial.map((r) => r.name)).toEqual(['main.js', 'styles.css']);

    const byModule = filterAndSortEntries(rows, null, 'rxjs', 'raw', 'desc');
    expect(byModule.map((r) => r.name)).toEqual(['chunk-settings.js']);

    const byNameAsc = filterAndSortEntries(rows, null, '', 'name', 'asc');
    expect(byNameAsc.map((r) => r.name)).toEqual([
      'chunk-settings.js',
      'main.js',
      'media/logo.svg',
      'server/server.mjs',
      'styles.css',
    ]);

    const byDeltaDesc = filterAndSortEntries(rows, null, '', 'delta', 'desc');
    expect(byDeltaDesc[0].name).toBe('main.js');
    expect(byDeltaDesc[1].name).toBe('chunk-settings.js');
  });

  it('lays out a non-overlapping squarified treemap covering 100% area deterministically', () => {
    const available = reportOf(AVAILABLE);
    const rows = entryRows(available, comparedSizeBaseline(available, 'csa-rr-1'), 'raw');
    const items = entriesToTreemapItems(rows);
    const rects = squarifyTreemap(items);

    expect(rects).toHaveLength(5);
    const totalArea = rects.reduce((sum, rect) => sum + rect.width * rect.height, 0);
    expect(totalArea).toBeCloseTo(10000, 1);

    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.height).toBeGreaterThan(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(100.01);
      expect(rect.y + rect.height).toBeLessThanOrEqual(100.01);
    }

    // No two rectangles overlap.
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(overlapX > 0.01 && overlapY > 0.01).toBe(false);
      }
    }

    // Empty / zero-value items produce an empty layout.
    expect(squarifyTreemap([])).toEqual([]);
    const zeroItem: TreemapItem = { ...items[0], value: 0 };
    expect(squarifyTreemap([zeroItem])).toEqual([]);
    expect(categorySummaries(reportOf(NO_SIZES), null, 'raw')).toEqual([]);
  });
});
