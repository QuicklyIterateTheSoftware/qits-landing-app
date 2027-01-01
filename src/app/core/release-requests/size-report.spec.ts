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
  metricBytes,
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

  it('omits per-row baseline deltas for duplicate (category, name) entries while keeping unique row deltas', () => {
    const base = reportOf(AVAILABLE);
    const answer: SizeReportAnswer = {
      ...base,
      entries: [
        base.entries[0], // unique initial main.js
        {
          name: 'chunk.js',
          file: 'browser/chunk-AAA11111.js',
          category: 'lazy',
          rawBytes: 1594000,
          compressedBytes: 420000,
          entryPoint: '',
          inputs: [],
          truncatedInputs: 0,
        },
        {
          name: 'chunk.js',
          file: 'browser/chunk-BBB22222.js',
          category: 'lazy',
          rawBytes: 48000,
          compressedBytes: 14000,
          entryPoint: '',
          inputs: [],
          truncatedInputs: 0,
        },
        {
          name: 'server/chunk.mjs',
          file: 'server/chunk-CCC33333.mjs',
          category: 'server',
          rawBytes: 1593000,
          compressedBytes: 410000,
          entryPoint: '',
          inputs: [],
          truncatedInputs: 0,
        },
        {
          name: 'server/chunk.mjs',
          file: 'server/chunk-DDD44444.mjs',
          category: 'server',
          rawBytes: 30000,
          compressedBytes: 9000,
          entryPoint: '',
          inputs: [],
          truncatedInputs: 0,
        },
      ],
      released: base.released
        ? {
            ...base.released,
            entries: [
              ...base.released.entries,
              {
                name: 'chunk.js',
                category: 'lazy',
                rawBytes: 8637796,
                compressedBytes: 2652029,
              },
              {
                name: 'server/chunk.mjs',
                category: 'server',
                rawBytes: 9438447,
                compressedBytes: 3460655,
              },
            ],
          }
        : null,
    };

    const baseline = comparedSizeBaseline(answer, 'csa-rr-1');
    for (const metric of ['raw', 'compressed'] as const) {
      const rows = entryRows(answer, baseline, metric);
      const mainRow = rows.find((r) => r.name === 'main.js')!;
      expect(mainRow.delta).not.toBeNull();
      expect(mainRow.delta?.bytes).toBe(metric === 'raw' ? 10000 : 3000);

      const duplicateRows = rows.filter(
        (r) => r.name === 'chunk.js' || r.name === 'server/chunk.mjs',
      );
      expect(duplicateRows).toHaveLength(4);
      for (const dup of duplicateRows) {
        expect(dup.delta).toBeNull();
      }
    }
  });

  it('never silently falls back to rawBytes in compressed mode when compressedBytes is null', () => {
    const base = reportOf(AVAILABLE);
    const serverEntry = base.entries.find((e) => e.name === 'server/server.mjs')!;
    const partialGzip: SizeReportAnswer = {
      ...base,
      totals: { rawBytes: 21107275, compressedBytes: null },
      categories: [
        { category: 'initial', rawBytes: 500000, compressedBytes: 234202, count: 2 },
        { category: 'lazy', rawBytes: 8830000, compressedBytes: null, count: 2 },
        { category: 'server', rawBytes: 11777275, compressedBytes: 3460655, count: 1 },
      ],
      entries: [
        {
          ...base.entries[0],
          category: 'initial',
          rawBytes: 500000,
          compressedBytes: 234202,
        },
        {
          ...base.entries[2],
          name: 'virtual.css',
          file: 'browser/virtual.css',
          category: 'lazy',
          rawBytes: 8379,
          compressedBytes: null,
        },
        {
          ...serverEntry,
          category: 'server',
          rawBytes: 11777275,
          compressedBytes: 3460655,
        },
      ],
    };

    expect(hasCompressedSizes(partialGzip)).toBe(true);
    expect(metricBytes(partialGzip.totals!, 'compressed')).toBeNull();
    expect(metricBytes(partialGzip.totals!, 'raw')).toBe(21107275);

    const baseline = comparedSizeBaseline(partialGzip, 'csa-rr-1');
    const categories = categorySummaries(partialGzip, baseline, 'compressed');
    const initialCat = categories.find((c) => c.category === 'initial')!;
    const lazyCat = categories.find((c) => c.category === 'lazy')!;
    const serverCat = categories.find((c) => c.category === 'server')!;

    expect(initialCat.value).toBe(234202);
    expect(initialCat.share).toBeNull();
    expect(initialCat.shareText).toBe('—');
    expect(initialCat.delta).not.toBeNull();

    expect(lazyCat.value).toBeNull();
    expect(lazyCat.share).toBeNull();
    expect(lazyCat.shareText).toBe('—');
    expect(lazyCat.delta).toBeNull();

    expect(serverCat.value).toBe(3460655);
    expect(serverCat.shareText).toBe('—');

    const rows = entryRows(partialGzip, baseline, 'compressed');
    const virtualRow = rows.find((r) => r.name === 'virtual.css')!;
    expect(virtualRow.value).toBeNull();
    expect(virtualRow.share).toBeNull();
    expect(virtualRow.shareText).toBe('—');
    expect(virtualRow.delta).toBeNull();

    // Treemap excludes outputs without compressed sizes in compressed mode.
    const treemapItems = entriesToTreemapItems(rows);
    expect(treemapItems.map((i) => i.label)).toEqual(['main.js', 'server/server.mjs']);
  });
});
