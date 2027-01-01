import { formatBytes } from '$core/artifacts/artifact-listings';
import type {
  SizeReportAnswer,
  SizeReportBaseline,
  SizeReportBaselineEntry,
  SizeReportEntry,
  SizeReportInput,
} from './size-report.consumes';

/**
 * Pure transformations for the Release Request build size report (qits-6145): metric selection,
 * baseline delta calculations, deterministic squarified treemap layout, input grouping, sorting,
 * and filtering. Producer-agnostic so any ecosystem (angular-esbuild, go-binary, java-jar, etc.)
 * renders without special-casing.
 */

/** Whether figures and layout use uncompressed or gzip-compressed byte counts. */
export type SizeMetric = 'raw' | 'compressed';

/** Semantic theme tones for treemap tiles and category badges. */
export type TreemapTone = 'accent' | 'special' | 'success' | 'warning' | 'danger' | 'muted';

/** Sortable columns of the breakdown table. */
export type SizeSortColumn = 'name' | 'category' | 'raw' | 'compressed' | 'share' | 'delta';

/** Sort direction for the breakdown table. */
export type SortDirection = 'asc' | 'desc';

/** Signed byte and percentage change relative to the newest released version. */
export interface SizeDelta {
  readonly bytes: number;
  readonly percent: number | null;
  readonly text: string;
  readonly tone: 'worse' | 'better' | 'none';
}

/** One category's summary card data. */
export interface CategorySummary {
  readonly category: string;
  readonly label: string;
  readonly count: number;
  readonly rawBytes: number;
  readonly compressedBytes: number | null;
  readonly value: number | null;
  readonly share: number | null;
  readonly shareText: string;
  readonly delta: SizeDelta | null;
  readonly tone: TreemapTone;
}

/** One emitted output row in the breakdown table. */
export interface SizeEntryRow {
  readonly entry: SizeReportEntry;
  readonly key: string;
  readonly name: string;
  readonly file: string;
  readonly category: string;
  readonly categoryLabel: string;
  readonly rawBytes: number;
  readonly compressedBytes: number | null;
  readonly value: number | null;
  readonly share: number | null;
  readonly shareText: string;
  readonly delta: SizeDelta | null;
  readonly tone: TreemapTone;
  readonly hasInputs: boolean;
}

/** One contributing module file inside an entry or group. */
export interface InputFileRow {
  readonly path: string;
  readonly group: string;
  readonly bytes: number;
  readonly share: number;
  readonly shareText: string;
  readonly tone: TreemapTone;
}

/** Contributing modules aggregated by their `group` (e.g. npm package or app folder). */
export interface InputGroupSummary {
  readonly group: string;
  readonly bytes: number;
  readonly share: number;
  readonly shareText: string;
  readonly files: readonly InputFileRow[];
  readonly tone: TreemapTone;
}

/** One proportional item fed into {@link squarifyTreemap}. */
export interface TreemapItem {
  readonly id: string;
  readonly label: string;
  readonly sublabel?: string;
  readonly category?: string;
  readonly value: number;
  readonly rawBytes: number;
  readonly compressedBytes: number | null;
  readonly share: number;
  readonly shareText: string;
  readonly delta: SizeDelta | null;
  readonly tone: TreemapTone;
  readonly drillable: boolean;
}

/** A placed treemap rectangle in 0..100 percentage coordinates. */
export interface TreemapRect {
  readonly item: TreemapItem;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const TONE_PALETTE: readonly TreemapTone[] = [
  'accent',
  'special',
  'success',
  'warning',
  'danger',
  'muted',
];

const KNOWN_CATEGORY_TONES: Readonly<Record<string, TreemapTone>> = {
  initial: 'accent',
  lazy: 'special',
  server: 'warning',
  asset: 'success',
  binary: 'accent',
  other: 'muted',
};

const KNOWN_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  initial: 'Initial',
  lazy: 'Lazy',
  server: 'Server',
  asset: 'Asset',
  binary: 'Binary',
  other: 'Other',
};

/** Deterministic semantic tone for any category name. */
export function categoryTone(category: string): TreemapTone {
  const known = KNOWN_CATEGORY_TONES[category.toLowerCase()];
  if (known) return known;
  return hashTone(category);
}

/** Deterministic semantic tone for a module group or arbitrary label. */
export function groupTone(group: string): TreemapTone {
  const normalized = group.trim().toLowerCase();
  if (!normalized || normalized === 'other' || normalized === '(other)') return 'muted';
  return hashTone(group);
}

function hashTone(label: string): TreemapTone {
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  }
  return TONE_PALETTE[hash % (TONE_PALETTE.length - 1)];
}

/** Human-readable label for a generic category identifier. */
export function categoryLabel(category: string): string {
  const trimmed = category.trim();
  if (!trimmed) return 'Other';
  const known = KNOWN_CATEGORY_LABELS[trimmed.toLowerCase()];
  if (known) return known;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

/** Unique stable key for an emitted entry within a report. */
export const entryKey = (entry: Pick<SizeReportEntry, 'category' | 'name' | 'file'>): string =>
  `${entry.category}\0${entry.name}\0${entry.file}`;

/** Whether the report contains any gzip-compressed byte measurements. */
export function hasCompressedSizes(answer: SizeReportAnswer | undefined): boolean {
  if (!answer) return false;
  if (answer.totals?.compressedBytes !== null && answer.totals?.compressedBytes !== undefined) {
    return true;
  }
  if (
    answer.categories.some(
      (cat) => cat.compressedBytes !== null && cat.compressedBytes !== undefined,
    )
  ) {
    return true;
  }
  return answer.entries.some(
    (entry) => entry.compressedBytes !== null && entry.compressedBytes !== undefined,
  );
}

/** Resolves the active metric, falling back to `'raw'` when no compressed sizes are recorded. */
export function effectiveMetric(
  requested: SizeMetric,
  answer: SizeReportAnswer | undefined,
): SizeMetric {
  return requested === 'compressed' && hasCompressedSizes(answer) ? 'compressed' : 'raw';
}

/**
 * Byte count for `item` under `metric`, or `null` when `'compressed'` is requested and
 * `compressedBytes` is unavailable (never silently falls back to `rawBytes`).
 */
export function metricBytes(
  item: { readonly rawBytes: number; readonly compressedBytes?: number | null },
  metric: SizeMetric,
): number | null {
  if (metric === 'compressed') {
    return item.compressedBytes ?? null;
  }
  return item.rawBytes;
}

function exactTotalBytes(
  totals: SizeReportAnswer['totals'],
  items: readonly { readonly rawBytes: number; readonly compressedBytes?: number | null }[],
  metric: SizeMetric,
): number | null {
  if (totals) {
    return metricBytes(totals, metric);
  }
  let sum = 0;
  for (const item of items) {
    const value = metricBytes(item, metric);
    if (value === null) return null;
    sum += value;
  }
  return sum;
}

/** The released baseline to compare against; null when it is this request's own release. */
export function comparedSizeBaseline(
  answer: SizeReportAnswer | undefined,
  requestQualifiedId: string | null | undefined,
): SizeReportBaseline | null {
  const released = answer?.released;
  return released && released.request !== requestQualifiedId ? released : null;
}

/** Why {@link comparedSizeBaseline} returned null, as a sentence. */
export function nothingToCompareSizes(answer: SizeReportAnswer | undefined): string {
  return answer?.released
    ? 'This request is the newest released version, so there is no other to compare with.'
    : 'No released version has a build size report to compare with.';
}

/** Share of `part` in `total`, formatted as `58.7%`, `<0.1%`, or `0%`. */
export function shareText(part: number, total: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0) return '0%';
  const share = part / total;
  if (share < 0.001) return '<0.1%';
  return `${Number((share * 100).toFixed(1))}%`;
}

/**
 * Signed size delta between `now` and `before`. When `before` is null/undefined and `hasBaseline`
 * is true, marks the output as newly added (`+12.0 KiB (new)`).
 */
export function sizeDelta(
  now: number,
  before: number | null | undefined,
  hasBaseline = false,
): SizeDelta | null {
  if (before === null || before === undefined) {
    if (!hasBaseline) return null;
    if (now <= 0) return { bytes: 0, percent: null, text: '±0 B', tone: 'none' };
    return {
      bytes: now,
      percent: null,
      text: `+${formatBytes(now)} (new)`,
      tone: 'worse',
    };
  }
  const diff = now - before;
  if (diff === 0) return { bytes: 0, percent: 0, text: '±0 B', tone: 'none' };
  const sign = diff > 0 ? '+' : '−';
  const abs = Math.abs(diff);
  const percent = before > 0 ? (diff / before) * 100 : null;
  let pctPart = '';
  if (percent !== null) {
    const absPct = Math.abs(percent);
    const pctStr = absPct < 0.1 ? '<0.1' : String(Number(absPct.toFixed(1)));
    pctPart = ` (${sign}${pctStr}%)`;
  }
  return {
    bytes: diff,
    percent,
    text: `${sign}${formatBytes(abs)}${pctPart}`,
    tone: diff > 0 ? 'worse' : 'better',
  };
}

/** Total size delta against `baseline` under `metric`. */
export function totalSizeDelta(
  answer: SizeReportAnswer | undefined,
  baseline: SizeReportBaseline | null,
  metric: SizeMetric,
): SizeDelta | null {
  if (!answer?.totals || !baseline?.totals) return null;
  if (metric === 'compressed') {
    if (answer.totals.compressedBytes === null || baseline.totals.compressedBytes === null) {
      return null;
    }
    return sizeDelta(answer.totals.compressedBytes, baseline.totals.compressedBytes, true);
  }
  return sizeDelta(answer.totals.rawBytes, baseline.totals.rawBytes, true);
}

/** Category KPI summaries with shares and baseline deltas. */
export function categorySummaries(
  answer: SizeReportAnswer | undefined,
  baseline: SizeReportBaseline | null,
  metric: SizeMetric,
): readonly CategorySummary[] {
  if (!answer) return [];
  const total = exactTotalBytes(answer.totals, answer.categories, metric);
  const baseByCategory = new Map(
    (baseline?.categories ?? []).map((cat) => [cat.category, cat] as const),
  );
  return answer.categories.map((cat) => {
    const value = metricBytes(cat, metric);
    const baseCat = baseByCategory.get(cat.category);
    let delta: SizeDelta | null = null;
    if (baseline) {
      if (metric === 'compressed') {
        const nowVal = cat.compressedBytes;
        const baseVal = baseCat?.compressedBytes;
        if (
          nowVal !== null &&
          nowVal !== undefined &&
          (!baseCat || (baseVal !== null && baseVal !== undefined))
        ) {
          delta = sizeDelta(nowVal, baseVal, true);
        }
      } else {
        delta = sizeDelta(cat.rawBytes, baseCat?.rawBytes, true);
      }
    }
    const share = value !== null && total !== null ? (total > 0 ? value / total : 0) : null;
    return {
      category: cat.category,
      label: categoryLabel(cat.category),
      count: cat.count,
      rawBytes: cat.rawBytes,
      compressedBytes: cat.compressedBytes,
      value,
      share,
      shareText: value !== null && total !== null ? shareText(value, total) : '—',
      delta,
      tone: categoryTone(cat.category),
    };
  });
}

/** Emitted entry rows enriched with shares and baseline deltas. */
export function entryRows(
  answer: SizeReportAnswer | undefined,
  baseline: SizeReportBaseline | null,
  metric: SizeMetric,
): readonly SizeEntryRow[] {
  if (!answer) return [];
  const total = exactTotalBytes(answer.totals, answer.entries, metric);

  const currentCatAndNameCount = new Map<string, number>();
  const currentNameCount = new Map<string, number>();
  for (const entry of answer.entries) {
    const catNameKey = `${entry.category}\0${entry.name}`;
    currentCatAndNameCount.set(catNameKey, (currentCatAndNameCount.get(catNameKey) ?? 0) + 1);
    currentNameCount.set(entry.name, (currentNameCount.get(entry.name) ?? 0) + 1);
  }

  const baseCatAndNameCount = new Map<string, number>();
  const byCatAndName = new Map<string, SizeReportBaselineEntry>();
  const byNameCount = new Map<string, number>();
  const byName = new Map<string, SizeReportBaselineEntry>();
  for (const baseEntry of baseline?.entries ?? []) {
    const catNameKey = `${baseEntry.category}\0${baseEntry.name}`;
    baseCatAndNameCount.set(catNameKey, (baseCatAndNameCount.get(catNameKey) ?? 0) + 1);
    byCatAndName.set(catNameKey, baseEntry);
    byNameCount.set(baseEntry.name, (byNameCount.get(baseEntry.name) ?? 0) + 1);
    byName.set(baseEntry.name, baseEntry);
  }

  return answer.entries.map((entry) => {
    const value = metricBytes(entry, metric);
    const catNameKey = `${entry.category}\0${entry.name}`;
    const isAmbiguous =
      (currentCatAndNameCount.get(catNameKey) ?? 0) > 1 ||
      (baseCatAndNameCount.get(catNameKey) ?? 0) > 1;
    const baseEntry = isAmbiguous
      ? undefined
      : (byCatAndName.get(catNameKey) ??
        (currentNameCount.get(entry.name) === 1 && byNameCount.get(entry.name) === 1
          ? byName.get(entry.name)
          : undefined));
    let delta: SizeDelta | null = null;
    if (baseline && !isAmbiguous) {
      if (metric === 'compressed') {
        if (
          entry.compressedBytes !== null &&
          entry.compressedBytes !== undefined &&
          (!baseEntry ||
            (baseEntry.compressedBytes !== null && baseEntry.compressedBytes !== undefined))
        ) {
          delta = sizeDelta(entry.compressedBytes, baseEntry?.compressedBytes, true);
        }
      } else {
        delta = sizeDelta(entry.rawBytes, baseEntry?.rawBytes, true);
      }
    }
    const share = value !== null && total !== null ? (total > 0 ? value / total : 0) : null;
    return {
      entry,
      key: entryKey(entry),
      name: entry.name,
      file: entry.file,
      category: entry.category,
      categoryLabel: categoryLabel(entry.category),
      rawBytes: entry.rawBytes,
      compressedBytes: entry.compressedBytes,
      value,
      share,
      shareText: value !== null && total !== null ? shareText(value, total) : '—',
      delta,
      tone: categoryTone(entry.category),
      hasInputs: entry.inputs.length > 0,
    };
  });
}

/** Filters entries by category and text search (matching output name, file, category, entryPoint, and input paths/groups), then sorts deterministically. */
export function filterAndSortEntries(
  rows: readonly SizeEntryRow[],
  categoryFilter: string | null,
  search: string,
  sortColumn: SizeSortColumn,
  sortDirection: SortDirection,
): readonly SizeEntryRow[] {
  const needle = search.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    if (categoryFilter && row.category !== categoryFilter) return false;
    if (!needle) return true;
    if (
      row.name.toLowerCase().includes(needle) ||
      row.file.toLowerCase().includes(needle) ||
      row.category.toLowerCase().includes(needle) ||
      row.entry.entryPoint.toLowerCase().includes(needle)
    ) {
      return true;
    }
    return row.entry.inputs.some(
      (input) =>
        input.path.toLowerCase().includes(needle) || input.group.toLowerCase().includes(needle),
    );
  });

  const factor = sortDirection === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (sortColumn) {
      case 'name':
        cmp = a.name.localeCompare(b.name, 'en');
        break;
      case 'category':
        cmp = a.category.localeCompare(b.category, 'en') || a.name.localeCompare(b.name, 'en');
        break;
      case 'raw':
        cmp = a.rawBytes - b.rawBytes;
        break;
      case 'compressed':
        cmp = (a.compressedBytes ?? -1) - (b.compressedBytes ?? -1);
        break;
      case 'share':
        cmp = (a.share ?? -1) - (b.share ?? -1);
        break;
      case 'delta': {
        const da = a.delta?.bytes ?? Number.NEGATIVE_INFINITY;
        const db = b.delta?.bytes ?? Number.NEGATIVE_INFINITY;
        cmp = da - db;
        break;
      }
    }
    if (cmp !== 0) return cmp * factor;
    return b.rawBytes - a.rawBytes || a.name.localeCompare(b.name, 'en');
  });
}

/** Groups an entry's contributing inputs by `group` (package or leading app folder), sorted largest first. */
export function groupEntryInputs(entry: SizeReportEntry): readonly InputGroupSummary[] {
  const inputs: readonly SizeReportInput[] = entry.inputs ?? [];
  if (inputs.length === 0) return [];
  const totalBytes = inputs.reduce((sum, input) => sum + Math.max(0, input.bytes), 0);
  const byGroup = new Map<string, SizeReportInput[]>();
  for (const input of inputs) {
    const name = input.group.trim() || '(other)';
    const list = byGroup.get(name);
    if (list) list.push(input);
    else byGroup.set(name, [input]);
  }
  const groups: InputGroupSummary[] = [...byGroup.entries()].map(([group, list]) => {
    const bytes = list.reduce((sum, input) => sum + Math.max(0, input.bytes), 0);
    const tone = groupTone(group);
    const files: InputFileRow[] = [...list]
      .sort((a, b) => b.bytes - a.bytes || a.path.localeCompare(b.path, 'en'))
      .map((input) => ({
        path: input.path,
        group,
        bytes: input.bytes,
        share: bytes > 0 ? input.bytes / bytes : 0,
        shareText: shareText(input.bytes, bytes),
        tone,
      }));
    return {
      group,
      bytes,
      share: totalBytes > 0 ? bytes / totalBytes : 0,
      shareText: shareText(bytes, totalBytes),
      files,
      tone,
    };
  });
  return groups.sort((a, b) => b.bytes - a.bytes || a.group.localeCompare(b.group, 'en'));
}

/** Converts entry rows with a known active metric value into top-level treemap items. */
export function entriesToTreemapItems(rows: readonly SizeEntryRow[]): readonly TreemapItem[] {
  const sized = rows.filter(
    (row): row is SizeEntryRow & { readonly value: number } => row.value !== null,
  );
  const total = sized.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  return sized.map((row) => ({
    id: row.key,
    label: row.name,
    sublabel: row.file !== row.name ? row.file : undefined,
    category: row.categoryLabel,
    value: row.value,
    rawBytes: row.rawBytes,
    compressedBytes: row.compressedBytes,
    share: total > 0 ? row.value / total : 0,
    shareText: shareText(row.value, total),
    delta: row.delta,
    tone: row.tone,
    drillable: row.hasInputs,
  }));
}

/** Converts grouped inputs of a drilled entry into treemap items. */
export function groupsToTreemapItems(groups: readonly InputGroupSummary[]): readonly TreemapItem[] {
  return groups.map((group) => ({
    id: group.group,
    label: group.group,
    sublabel: `${group.files.length} ${group.files.length === 1 ? 'module' : 'modules'}`,
    category: 'Module group',
    value: group.bytes,
    rawBytes: group.bytes,
    compressedBytes: null,
    share: group.share,
    shareText: group.shareText,
    delta: null,
    tone: group.tone,
    drillable: group.files.length > 0,
  }));
}

/** Converts individual module files of a drilled group into treemap items. */
export function filesToTreemapItems(files: readonly InputFileRow[]): readonly TreemapItem[] {
  return files.map((file) => {
    const baseName = file.path.split('/').at(-1) || file.path;
    return {
      id: file.path,
      label: baseName,
      sublabel: file.path,
      category: file.group,
      value: file.bytes,
      rawBytes: file.bytes,
      compressedBytes: null,
      share: file.share,
      shareText: file.shareText,
      delta: null,
      tone: file.tone,
      drillable: false,
    };
  });
}

const round4 = (n: number): number => Number(n.toFixed(4));

/**
 * Deterministic Bruls–Huizing–van Wijk squarified treemap layout.
 *
 * Returns non-overlapping rectangles covering `[0, 100] × [0, 100]` in percentage coordinates.
 * `aspectRatio` (`width / height`, default `2.2`) tunes rectangle squarishness to a wide chart box.
 */
export function squarifyTreemap(
  items: readonly TreemapItem[],
  aspectRatio = 2.2,
): readonly TreemapRect[] {
  const positive = items
    .filter((item) => Number.isFinite(item.value) && item.value > 0)
    .sort(
      (a, b) =>
        b.value - a.value || a.label.localeCompare(b.label, 'en') || a.id.localeCompare(b.id, 'en'),
    );
  if (positive.length === 0) return [];

  const totalValue = positive.reduce((sum, item) => sum + item.value, 0);
  if (totalValue <= 0) return [];

  const boxWidth = 100 * Math.max(0.5, aspectRatio);
  const boxHeight = 100;
  const totalArea = boxWidth * boxHeight;

  interface Weighted {
    readonly item: TreemapItem;
    readonly area: number;
  }

  const remaining: Weighted[] = positive.map((item) => ({
    item,
    area: (item.value / totalValue) * totalArea,
  }));

  const rects: TreemapRect[] = [];
  let rx = 0;
  let ry = 0;
  let rw = boxWidth;
  let rh = boxHeight;

  const worstRatio = (row: readonly Weighted[], side: number): number => {
    if (row.length === 0 || side <= 0) return Number.POSITIVE_INFINITY;
    const sum = row.reduce((acc, entry) => acc + entry.area, 0);
    if (sum <= 0) return Number.POSITIVE_INFINITY;
    let minArea = Number.POSITIVE_INFINITY;
    let maxArea = 0;
    for (const entry of row) {
      if (entry.area < minArea) minArea = entry.area;
      if (entry.area > maxArea) maxArea = entry.area;
    }
    const sideSq = side * side;
    const sumSq = sum * sum;
    return Math.max((sideSq * maxArea) / sumSq, sumSq / (sideSq * minArea));
  };

  const commitRow = (row: readonly Weighted[]) => {
    const sum = row.reduce((acc, entry) => acc + entry.area, 0);
    if (sum <= 0) return;
    if (rw >= rh) {
      // Lay out a vertical strip along the left edge (height = rh).
      const stripWidth = rh > 0 ? sum / rh : 0;
      let y = ry;
      for (const entry of row) {
        const h = stripWidth > 0 ? entry.area / stripWidth : 0;
        rects.push({
          item: entry.item,
          x: round4((rx / boxWidth) * 100),
          y: round4((y / boxHeight) * 100),
          width: round4((stripWidth / boxWidth) * 100),
          height: round4((h / boxHeight) * 100),
        });
        y += h;
      }
      rx += stripWidth;
      rw = Math.max(0, rw - stripWidth);
    } else {
      // Lay out a horizontal strip along the top edge (width = rw).
      const stripHeight = rw > 0 ? sum / rw : 0;
      let x = rx;
      for (const entry of row) {
        const w = stripHeight > 0 ? entry.area / stripHeight : 0;
        rects.push({
          item: entry.item,
          x: round4((x / boxWidth) * 100),
          y: round4((ry / boxHeight) * 100),
          width: round4((w / boxWidth) * 100),
          height: round4((stripHeight / boxHeight) * 100),
        });
        x += w;
      }
      ry += stripHeight;
      rh = Math.max(0, rh - stripHeight);
    }
  };

  let idx = 0;
  let currentRow: Weighted[] = [];
  while (idx < remaining.length) {
    const next = remaining[idx];
    const shortSide = Math.min(rw, rh);
    if (currentRow.length === 0) {
      currentRow.push(next);
      idx++;
      continue;
    }
    const candidate = [...currentRow, next];
    if (worstRatio(candidate, shortSide) <= worstRatio(currentRow, shortSide)) {
      currentRow = candidate;
      idx++;
    } else {
      commitRow(currentRow);
      currentRow = [];
    }
  }
  if (currentRow.length > 0) {
    commitRow(currentRow);
  }

  return rects;
}
