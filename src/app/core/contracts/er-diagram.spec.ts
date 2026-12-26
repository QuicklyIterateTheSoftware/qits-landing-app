import {
  DATABASE_DIAGRAMS,
  DATABASE_NAMES,
  databaseDiagram,
} from '../../../testing/database-diagrams';
import { mermaidOf } from './database-diagram';
import { parseErDiagram } from './er-diagram';

describe('parseErDiagram', () => {
  it('reads tables, columns and foreign keys', () => {
    const { tables, relations } = parseErDiagram(
      [
        'erDiagram',
        '  %% rule: example.org/store.Rule (service)',
        '  rule {',
        '    text repository_id PK, FK "not null"',
        '    varchar name FK, UK "not null, length 32"',
        '    text[] tags',
        '  }',
        '  rule }o--|| source : "repository_id, name"',
        '  rule }o--o| rule : "name"',
      ].join('\r\n'),
    );
    expect(tables).toEqual([
      {
        name: 'rule',
        entity: 'example.org/store.Rule',
        marking: 'service',
        columns: [
          {
            name: 'repository_id',
            type: 'text',
            primary: true,
            foreign: true,
            unique: false,
            note: 'not null',
          },
          {
            name: 'name',
            type: 'varchar',
            primary: false,
            foreign: true,
            unique: true,
            note: 'not null, length 32',
          },
          { name: 'tags', type: 'text[]', primary: false, foreign: false, unique: false, note: '' },
        ],
      },
      // A foreign key names it, and the file does not describe it.
      { name: 'source', entity: null, marking: null, columns: [] },
    ]);
    expect(relations).toEqual([
      { from: 'rule', to: 'source', columns: ['repository_id', 'name'], optional: false },
      { from: 'rule', to: 'rule', columns: ['name'], optional: true },
    ]);
  });

  it('skips a line it does not know, names it, and reads on', () => {
    const skipped: string[] = [];
    const { tables, relations } = parseErDiagram(
      [
        'erDiagram',
        '  direction LR',
        '  %% not drawn: a.B: no table',
        '  a {',
        '    odd',
        '    %% a remark',
        '    uuid id PK "not null"',
        '  }',
        '  a ||--|{ b : has',
        '  b {',
        '  }',
        '  a }o--|| b : "b_id"',
      ].join('\n'),
      (line) => skipped.push(line),
    );
    expect(tables.map(({ name, columns }) => [name, columns.length])).toEqual([
      ['a', 1],
      ['b', 0],
    ]);
    expect(relations).toHaveLength(1);
    expect(skipped).toEqual([
      'direction LR',
      '%% not drawn: a.B: no table',
      'odd',
      'a ||--|{ b : has',
    ]);
  });

  it('keeps the tables around one whose end is missing, and names what is broken', () => {
    const skipped: string[] = [];
    const { tables, relations } = parseErDiagram(
      [
        'a {',
        '  uuid id PK',
        'b {',
        '  uuid id PK',
        'b }o--|| a : "id"',
        'a {',
        '  text name',
      ].join('\n'),
      (line) => skipped.push(line),
    );
    expect(tables.map(({ name, columns }) => [name, columns.map((c) => c.name)])).toEqual([
      ['a', ['name']],
      ['b', ['id']],
    ]);
    expect(relations).toHaveLength(1);
    expect(skipped).toEqual(['a {', 'b {', 'a {', 'a {']);
  });

  it('reads a table with a title, and one whose class is not known', () => {
    const { tables, relations } = parseErDiagram(
      [
        'erDiagram',
        '  idea["Idea"] {',
        '    uuid id PK "not null"',
        '  }',
        '  %% note:  (service)',
        '  note [Note] {',
        '    uuid idea FK',
        '  }',
        '  note }o--|| idea : "idea"',
      ].join('\n'),
    );
    expect(tables.map(({ name, entity, columns }) => [name, entity, columns.length])).toEqual([
      ['idea', null, 1],
      ['note', null, 1],
    ]);
    expect(relations).toHaveLength(1);
  });

  it.each(['', 'flowchart LR\n  a --> b', '# Not a diagram'])('reads no table in %j', (text) => {
    expect(parseErDiagram(text)).toEqual({ tables: [], relations: [] });
  });

  it.each(DATABASE_NAMES)('reads every line of qits-%s’ file', (name) => {
    const text = DATABASE_DIAGRAMS[name];
    const { tables, relations } = databaseDiagram(name);
    const skipped: string[] = [];
    parseErDiagram(mermaidOf(text) ?? '', (line) => skipped.push(line));
    expect(skipped).toEqual([]);
    const count = (pattern: RegExp) => (text.match(pattern) ?? []).length;
    expect(tables).toHaveLength(count(/^ {2}%% /gm));
    expect(text).toContain(`${tables.length} tables`);
    expect(relations).toHaveLength(count(/ }o--/g));
    expect(tables.flatMap(({ columns }) => columns)).toHaveLength(count(/^ {4}\S/gm));
    expect(tables.every(({ entity, marking }) => !!entity && !!marking)).toBe(true);
  });
});
