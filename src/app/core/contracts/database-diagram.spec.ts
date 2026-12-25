import {
  DATABASE_INDEXES,
  DATABASE_NAMES,
  databaseDiagram,
  EGRESS_BUNDLE,
} from '../../../testing/database-diagrams';
import { asEntityMap } from '$core/ui-builder/entity-map';
import { asDatabaseIndex, mermaidOf, tableEntities } from './database-diagram';
import { parseErDiagram } from './er-diagram';

describe('asDatabaseIndex', () => {
  it.each(DATABASE_NAMES)('reads the index qits-%s publishes, its entities null', (name) => {
    expect(JSON.stringify(DATABASE_INDEXES[name])).toContain('"entities":null');
    expect(asDatabaseIndex(DATABASE_INDEXES[name])).toEqual({
      formatVersion: 1,
      units: [{ unit: name, file: `${name}.md` }],
    });
  });

  it('reads an index with and without a list of entities alike', () => {
    const { index, listIndex } = EGRESS_BUNDLE;
    expect(listIndex.units[0].entities).toHaveLength(1);
    const read = { formatVersion: 1, units: [{ unit: 'egress', file: 'egress.md' }] };
    expect(asDatabaseIndex(index)).toEqual(read);
    expect(asDatabaseIndex(listIndex)).toEqual(read);
    expect(asDatabaseIndex(read)).toEqual(read);
    expect(asDatabaseIndex({ ...read, units: [{ ...read.units[0], entities: [] }] })).toEqual(read);
  });

  it('refuses what is not an index', () => {
    expect(asDatabaseIndex(null)).toBeNull();
    expect(asDatabaseIndex({ units: [] })).toBeNull();
    expect(asDatabaseIndex(EGRESS_BUNDLE.entities)).toBeNull();
    expect(asDatabaseIndex({ formatVersion: 1, units: [{ unit: 'x', entities: [] }] })).toBeNull();
    expect(asDatabaseIndex({ formatVersion: 1, units: [null] })).toBeNull();
  });
});

describe('tableEntities', () => {
  it('finds every table of a published bundle in its entity map', () => {
    const map = asEntityMap(EGRESS_BUNDLE.entities)!;
    const { tables } = parseErDiagram(mermaidOf(EGRESS_BUNDLE.diagram)!);
    const [entityOf] = tableEntities(map.entities, [tables]);
    expect([...entityOf]).toEqual(map.entities.map(({ entity, table }) => [table, entity]));
    expect(entityOf.size).toBe(2);
  });

  it('knows no entity of a table the map does not hold', () => {
    const { tables } = databaseDiagram('workspaces');
    expect(tableEntities([], [tables])).toEqual([new Map()]);
  });

  it('goes by the class first, and by the table where no unit names the class', () => {
    const table = (name: string, entity: string | null) => ({ name, entity });
    const units = [
      [table('note', 'a.Note'), table('note_tags', 'a.Note.tags'), table('plain', null)],
      [table('note', 'b.Note'), table('renamed', 'b.Old')],
    ];
    const entities = [
      { entity: 'a.Note', table: 'note' },
      { entity: 'b.Note', table: null },
      { entity: 'a.Plain', table: 'plain' },
      { entity: 'b.New', table: 'renamed' },
      { entity: 'b.Nowhere', table: null },
    ];
    expect(tableEntities(entities, units).map((each) => [...each])).toEqual([
      [
        ['note', 'a.Note'],
        ['plain', 'a.Plain'],
      ],
      [
        ['note', 'b.Note'],
        ['renamed', 'b.New'],
      ],
    ]);
  });
});

describe('mermaidOf', () => {
  it('takes the mermaid block’s body, without the fence', () => {
    const markdown = [
      '# Persistence unit `epics`',
      '',
      '```mermaid',
      'erDiagram',
      '  AuditEntry {',
      '    string id PK "not null"',
      '  }',
      '```',
      '',
      '```text',
      'other',
      '```',
    ].join('\r\n');
    expect(mermaidOf(markdown)).toBe('erDiagram\n  AuditEntry {\n    string id PK "not null"\n  }');
  });

  it('is null without a mermaid block', () => {
    expect(mermaidOf('# Persistence unit\n\n```text\nerDiagram\n```\n')).toBeNull();
    expect(mermaidOf('```mermaid\n```\n')).toBeNull();
  });
});
