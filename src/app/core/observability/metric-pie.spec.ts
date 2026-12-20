import {
  applicationOf,
  drilled,
  drillParam,
  groupBy,
  mergeOther,
  OTHER_KEY,
  parseDrill,
  parseLevels,
  pieCrumbs,
  pieSpec,
  pieView,
  plural,
  type PieGroup,
} from './metric-pie';
import type { TelemetryMetricPoint } from './observability.consumes';

const PIE = { 'qits.chart': 'pie', 'qits.chart.levels': 'database,table' };

/** A table-size series: its database, table, application and size. */
const table = (
  database: string,
  name: string,
  value: number,
  application?: string,
): TelemetryMetricPoint =>
  ({
    name: 'db.table.size',
    unit: 'By',
    type: 'GAUGE',
    value,
    attributes: {
      database,
      table: name,
      ...(application === undefined ? {} : { application }),
    },
    metadata: PIE,
  }) as TelemetryMetricPoint;

const TABLES: TelemetryMetricPoint[] = [
  table('qits_ci', 'runs', 600, 'qits-ci'),
  table('qits_ci', 'steps', 300, 'qits-ci'),
  table('qits_ci', 'logs', 100, 'qits-ci'),
  table('qits_projects', 'work', 500, 'qits-projects'),
  table('postgres', 'pg_largeobject', 50, '-'),
];

const group = (key: string, value: number): PieGroup => ({
  key,
  label: key,
  value,
  application: '',
  series: 1,
});

describe('parseLevels', () => {
  it('trims the names and drops empty ones and repeats', () => {
    expect(parseLevels(' database , table,,database ')).toEqual(['database', 'table']);
    expect(parseLevels('')).toEqual([]);
    expect(parseLevels(undefined)).toEqual([]);
  });
});

describe('pieSpec', () => {
  it('reads the levels of a metric that asks for a pie', () => {
    expect(pieSpec(TABLES)).toEqual({ levels: ['database', 'table'] });
  });

  it('is undefined for a metric that declares nothing, another chart or no level', () => {
    const plain = { ...TABLES[0], metadata: undefined } as TelemetryMetricPoint;
    expect(pieSpec([plain])).toBeUndefined();
    expect(pieSpec([])).toBeUndefined();
    expect(
      pieSpec([{ ...TABLES[0], metadata: { 'qits.chart': 'bars' } } as TelemetryMetricPoint]),
    ).toBeUndefined();
    expect(
      pieSpec([{ ...TABLES[0], metadata: { 'qits.chart': 'pie' } } as TelemetryMetricPoint]),
    ).toBeUndefined();
  });

  it('takes the first series that declares a chart', () => {
    const plain = { ...TABLES[0], metadata: {} } as TelemetryMetricPoint;
    expect(pieSpec([plain, TABLES[1]])).toEqual({ levels: ['database', 'table'] });
  });
});

describe('the drill in the URL', () => {
  const levels = ['database', 'schema', 'table'];

  it('reads the values in order, cut to the levels that have a level below', () => {
    expect(parseDrill('qits_ci', levels)).toEqual(['qits_ci']);
    expect(parseDrill('qits_ci,public', levels)).toEqual(['qits_ci', 'public']);
    expect(parseDrill('qits_ci,public,runs', levels)).toEqual(['qits_ci', 'public']);
    expect(parseDrill('qits_ci', ['database'])).toEqual([]);
    expect(parseDrill(undefined, levels)).toEqual([]);
    expect(parseDrill(null, levels)).toEqual([]);
    expect(parseDrill('', levels)).toEqual([]);
  });

  it('writes a drill so that a comma or a per cent sign in a value comes back whole', () => {
    expect(drillParam([])).toBeNull();
    expect(drillParam(['qits_ci', 'public'])).toBe('qits_ci,public');
    const odd = ['a,b', '50%'];
    expect(drillParam(odd)).toBe('a%2Cb,50%25');
    expect(parseDrill(drillParam(odd), levels)).toEqual(odd);
  });
});

describe('plural', () => {
  it('follows the plain English rules', () => {
    expect(plural('database')).toBe('databases');
    expect(plural('table')).toBe('tables');
    expect(plural('class')).toBe('classes');
    expect(plural('policy')).toBe('policies');
    expect(plural('day')).toBe('days');
  });
});

describe('applicationOf', () => {
  it('names each application once, leaving out none and `-`', () => {
    expect(applicationOf(TABLES.slice(0, 3))).toBe('qits-ci');
    expect(applicationOf(TABLES)).toBe('qits-ci, qits-projects');
    expect(applicationOf([TABLES[4]])).toBe('');
    expect(applicationOf([table('x', 'y', 1)])).toBe('');
  });
});

describe('groupBy', () => {
  it('sums the series per value, largest first', () => {
    expect(groupBy(TABLES, 'database')).toEqual([
      { key: 'qits_ci', label: 'qits_ci', value: 1000, application: 'qits-ci', series: 3 },
      {
        key: 'qits_projects',
        label: 'qits_projects',
        value: 500,
        application: 'qits-projects',
        series: 1,
      },
      { key: 'postgres', label: 'postgres', value: 50, application: '', series: 1 },
    ]);
  });

  it('groups the series lacking the attribute as one, and counts no value as zero', () => {
    const odd = [
      { ...TABLES[0], attributes: { table: 'x' } },
      { ...TABLES[1], attributes: { table: 'y' }, value: Number.NaN },
      { ...TABLES[2], attributes: { database: 'a' }, value: undefined },
    ] as TelemetryMetricPoint[];
    expect(groupBy(odd, 'database').map((g) => [g.key, g.label, g.value, g.series])).toEqual([
      ['', '(no database)', 600, 2],
      ['a', 'a', 0, 1],
    ]);
  });

  it('breaks a tie by value, so a read does not reshuffle', () => {
    const tied = [table('b', 't', 5), table('a', 't', 5)];
    expect(groupBy(tied, 'database').map((g) => g.key)).toEqual(['a', 'b']);
  });
});

describe('mergeOther', () => {
  it('merges the slices past the largest eight', () => {
    const groups = Array.from({ length: 12 }, (_, i) => group(`g${i}`, 100 - i));
    const { shown, other } = mergeOther(groups);
    expect(shown.map((g) => g.key)).toEqual(['g0', 'g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7']);
    expect(other.map((g) => g.key)).toEqual(['g8', 'g9', 'g10', 'g11']);
  });

  it('merges the slices under 2 % of the total', () => {
    const { shown, other } = mergeOther([
      group('big', 900),
      group('mid', 80),
      group('small', 15),
      group('tiny', 5),
    ]);
    expect(shown.map((g) => g.key)).toEqual(['big', 'mid']);
    expect(other.map((g) => g.key)).toEqual(['small', 'tiny']);
  });

  it('keeps a single small slice as its own', () => {
    const { shown, other } = mergeOther([group('big', 990), group('tiny', 10)]);
    expect(shown.map((g) => g.key)).toEqual(['big', 'tiny']);
    expect(other).toEqual([]);
  });

  it('merges nothing when every value is zero', () => {
    const { shown, other } = mergeOther([group('a', 0), group('b', 0)]);
    expect(shown).toHaveLength(2);
    expect(other).toEqual([]);
  });
});

describe('drilled and pieCrumbs', () => {
  const levels = ['database', 'table'];

  it('keeps the series matching every chosen value', () => {
    expect(drilled(TABLES, levels, ['qits_ci']).map((p) => p.attributes?.['table'])).toEqual([
      'runs',
      'steps',
      'logs',
    ]);
    expect(drilled(TABLES, levels, [])).toHaveLength(TABLES.length);
  });

  it('leads from all of the first level down to each chosen value, with its application', () => {
    expect(pieCrumbs(TABLES, levels, ['qits_ci'])).toEqual([
      { label: 'all databases', application: '', drill: [] },
      { label: 'qits_ci', application: 'qits-ci', drill: ['qits_ci'] },
    ]);
    expect(pieCrumbs(TABLES, levels, [''])[1].label).toBe('(no database)');
  });
});

describe('pieView', () => {
  const spec = { levels: ['database', 'table'] };

  it('shows the first level by the first attribute, its slices leading on', () => {
    const view = pieView(TABLES, spec, []);
    expect(view.level).toBe('database');
    expect(view.next).toBe('table');
    expect(view.depth).toBe(0);
    expect(view.last).toBe(false);
    expect(view.total).toBe(1550);
    expect(view.slices.map((s) => [s.key, s.value])).toEqual([
      ['qits_ci', 1000],
      ['qits_projects', 500],
      ['postgres', 50],
    ]);
    expect(view.other).toEqual([]);
    expect(view.crumbs).toHaveLength(1);
  });

  it('shows a chosen value by the next attribute, adding up to its slice above', () => {
    const top = pieView(TABLES, spec, []);
    const view = pieView(TABLES, spec, ['qits_ci']);
    expect(view.level).toBe('table');
    expect(view.next).toBe('');
    expect(view.last).toBe(true);
    expect(view.total).toBe(top.slices[0].value);
    expect(view.slices.map((s) => [s.key, s.application])).toEqual([
      ['runs', 'qits-ci'],
      ['steps', 'qits-ci'],
      ['logs', 'qits-ci'],
    ]);
    expect(view.crumbs.map((c) => c.label)).toEqual(['all databases', 'qits_ci']);
  });

  it('cuts a drill deeper than the levels allow', () => {
    expect(pieView(TABLES, spec, ['qits_ci', 'runs', 'x']).drill).toEqual(['qits_ci']);
  });

  it('shows an unknown value as an empty level', () => {
    const view = pieView(TABLES, spec, ['gone']);
    expect(view.slices).toEqual([]);
    expect(view.total).toBe(0);
  });

  it('merges the small slices into one "other" slice, listed as bars', () => {
    const many = [
      table('big', 't', 9000),
      ...Array.from({ length: 4 }, (_, i) => table(`small${i}`, 't', 40 - i * 10, 'app')),
    ];
    const view = pieView(many, spec, []);
    expect(view.slices.map((s) => s.key)).toEqual(['big', OTHER_KEY]);
    const other = view.slices[1];
    expect(other.label).toBe('other (4)');
    expect(other.value).toBe(40 + 30 + 20 + 10);
    expect(other.series).toBe(4);
    expect(view.other.map((bar) => [bar.key, bar.width])).toEqual([
      ['small0', '100%'],
      ['small1', '75%'],
      ['small2', '50%'],
      ['small3', '25%'],
    ]);
  });
});
