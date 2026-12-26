import { DATABASE_CHANGES, DATABASE_DIAGRAMS } from '../../../testing/database-diagrams';
import { changedFile } from '../../../testing/release-changes';
import {
  compareDatabases,
  databaseText,
  descriptionFiles,
  migrationsOf,
  undescribedText,
  type DescriptionSide,
  type ReadDescription,
} from './database-changes';

const DOC = 'docs/database/a.md';
const side = (text: string | null): DescriptionSide => (text === null ? null : { text });
const file = (before: string | null, after: string | null, path = DOC): ReadDescription => ({
  path,
  before: before === null ? null : path,
  after: after === null ? null : path,
  sides: { before: side(before), after: side(after) },
});
const diagram = (...lines: string[]) => ['```mermaid', 'erDiagram', ...lines, '```'].join('\n');
const textOf = (changes: ReturnType<typeof compareDatabases>) =>
  databaseText(changes, !changes.leftOut.length);

describe('descriptionFiles', () => {
  it('takes the descriptions among the changed files, a renamed one with both names', () => {
    const files = [
      changedFile('docs/database/a.md'),
      changedFile('docs/database/b.md', { changeType: 'ADDED' }),
      changedFile('docs/database/c.md', { changeType: 'DELETED' }),
      changedFile('docs/database/e.md', { changeType: 'RENAMED', oldPath: 'docs/database/d.md' }),
      changedFile('docs/database/deep/f.md'),
      changedFile('docs/database/g.svg'),
      changedFile('web/docs/database/h.md'),
    ];
    expect(descriptionFiles(files).map(({ before, after }) => [before, after])).toEqual([
      ['docs/database/a.md', 'docs/database/a.md'],
      [null, 'docs/database/b.md'],
      ['docs/database/c.md', null],
      ['docs/database/d.md', 'docs/database/e.md'],
    ]);
  });
});

describe('migrationsOf', () => {
  it('finds the migrations where the repositories have them', () => {
    const files = [
      changedFile('migrations/V0019__drop.sql', { changeType: 'ADDED' }),
      changedFile('core/src/main/resources/db/containers/migration/V3__x.sql'),
      changedFile('internal/store/queries/desk.sql'),
      changedFile('migrations/migrations_test.go'),
    ];
    expect(migrationsOf(files).map(({ name, change }) => [name, change])).toEqual([
      ['V0019__drop.sql', 'new'],
      ['V3__x.sql', 'changed'],
    ]);
  });
});

describe('compareDatabases', () => {
  it('reads a real change: tables and columns removed, changed and new', () => {
    const { projects, maintenance } = DATABASE_CHANGES;
    const changes = compareDatabases([
      file(projects.before, projects.after, 'docs/database/projects.md'),
      file(maintenance.before, maintenance.after, 'docs/database/maintenance.md'),
    ]);
    expect(changes.leftOut).toEqual([]);
    expect(
      changes.tables.map(({ name, change, columns }) => [name, change, columns.length]),
    ).toEqual([
      ['legacy_placement', 'REMOVED', 5],
      ['front_desk', 'CHANGED', 13],
      ['mt_sbom_ticket', 'CHANGED', 1],
      ['named_agent', 'CHANGED', 1],
      ['image', 'ADDED', 9],
      ['work_need_outside', 'ADDED', 17],
    ]);
    expect(changes.tables[0].columns[0]).toEqual({
      name: 'project_id',
      change: 'REMOVED',
      text: 'text, not null, in the primary key, points at project',
    });
    expect(changes.tables[1].columns[0].text).toBe('was text, may be empty');
    expect(changes.tables[2].columns[0]).toEqual({
      name: 'ticket_id',
      change: 'CHANGED',
      text: 'uuid → varchar(64)',
    });
    expect(textOf(changes)).toBe(
      '1 table removed, 3 changed, 2 new; 14 columns removed, 1 changed.',
    );
  });

  it('draws the changed tables with their neighbours, the removed ones too', () => {
    const { projects, maintenance } = DATABASE_CHANGES;
    const { drawings } = compareDatabases([
      file(projects.before, projects.after, 'docs/database/projects.md'),
      file(maintenance.before, maintenance.after, 'docs/database/maintenance.md'),
    ]);
    // `idea` is next to `entity`, which stayed, and to no changed table.
    expect(drawings[0].tables.map(({ name }) => name).sort()).toEqual([
      'entity',
      'front_desk',
      'image',
      'legacy_placement',
      'named_agent',
      'project',
      'work_need_outside',
    ]);
    expect(drawings[0].relations.map(({ from, to }) => `${from} ${to}`)).toContain(
      'legacy_placement project',
    );
    expect(drawings[0].changes.has('project')).toBe(false);
    expect(drawings[1].tables).toHaveLength(2);
  });

  it('says each thing a column can change', () => {
    const { tables } = compareDatabases([
      file(
        diagram(
          'a {',
          'uuid id PK "not null"',
          'text b_id FK',
          'text c "not null, length 10"',
          'text d UK',
          '}',
          'a }o--o| b : "b_id"',
        ),
        diagram(
          'a {',
          'uuid id "not null"',
          'text b_id',
          'text c PK "length 20, a remark"',
          'text d FK',
          '}',
          'a }o--o| b : "gone_id"',
        ),
      ),
    ]);
    expect(tables[0].columns.map(({ name, text }) => `${name}: ${text}`)).toEqual([
      'b_id: no longer points at b',
      'c: text(10) → text(20), not null → may be empty, now in the primary key, now a remark',
      'd: no longer unique, now a foreign key',
      'id: no longer in the primary key',
      'gone_id: not described, points at b',
    ]);
  });

  it('takes other comments and another order as no change', () => {
    const text = DATABASE_DIAGRAMS.workspaces;
    const changes = compareDatabases([
      file(
        text,
        text
          .replace(/^# .*$/m, '# Another title')
          .replace(/^ {2}%% (\w+): .*$/gm, '  %% $1: another.Class (domain)')
          .replace(/^( {4}\S.*)\n( {4}\S.*)$/m, '$2\n$1'),
      ),
    ]);
    expect(changes.tables).toEqual([]);
    expect(textOf(changes)).toBe(
      'The files in docs/database changed, but no table, column or foreign key did.',
    );
  });

  it('takes a table that moved to another file as the same one', () => {
    const [a, b] = [diagram('t {', 'uuid id', '}'), diagram('u {', 'uuid id', '}')];
    const both = diagram('u {', 'uuid id', '}', 't {', 'text id', '}');
    const { tables } = compareDatabases([
      file(diagram('t {', 'uuid id', '}', 'v {', 'uuid id', '}'), diagram('v {', 'uuid id', '}')),
      file(b, both, 'docs/database/b.md'),
    ]);
    expect(tables).toEqual([
      {
        name: 't',
        change: 'CHANGED',
        path: 'docs/database/b.md',
        columns: [{ name: 'id', change: 'CHANGED', text: 'uuid → text' }],
      },
    ]);
    expect(compareDatabases([file(a, null)])).toMatchObject({
      tables: [{ name: 't', change: 'REMOVED' }],
      gone: [DOC],
    });
  });

  it('names what is broken instead of taking it as a change', () => {
    const good = diagram('t {', 'uuid id', '}');
    const changes = compareDatabases([
      file(good, '# No diagram', 'docs/database/1.md'),
      file(good, diagram('t {', 'uuid id', '<img src=x onerror=y>', '}'), 'docs/database/2.md'),
      file(good, `${good}\n${good}`, 'docs/database/3.md'),
      {
        ...file(good, good, 'docs/database/4.md'),
        sides: { before: { problem: 'it is too large to compare' }, after: { text: good } },
      },
    ]);
    expect(changes.tables).toEqual([]);
    expect(changes.compared).toBe(2);
    expect(changes.leftOut).toEqual([
      {
        path: 'docs/database/1.md',
        reason: 'now: it describes no table in a form that is read here',
      },
      {
        path: 'docs/database/2.md',
        reason: 'now: 1 line is not in a form that is read here: <img src=x onerror=y>',
      },
      { path: 'docs/database/3.md', reason: 'now: only the first of its 2 diagrams is read' },
      { path: 'docs/database/4.md', reason: 'before: it is too large to compare' },
    ]);
    expect(textOf(changes)).toBe(
      'No change was found in what could be compared, but not everything could be.',
    );
    expect(textOf(compareDatabases([file(good, '')]))).toBe('The tables could not be compared.');
  });
});

it('undescribedText tells no description, one that stayed, and one behind its migrations', () => {
  expect(undescribedText(false, 0)).toContain('describes no database');
  expect(undescribedText(false, 2)).toContain('only its migrations say what changed');
  expect(undescribedText(true, 0)).toContain('No table changed');
  expect(undescribedText(true, 1)).toContain('the description is behind them');
});
