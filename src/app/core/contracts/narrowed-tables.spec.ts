import { databaseDiagram } from '../../../testing/database-diagrams';
import { narrowTables } from './narrowed-tables';

describe('narrowTables', () => {
  const diagram = databaseDiagram('projects');
  const markingOf = ({ name }: { readonly name: string }) =>
    name.endsWith('_sequence') ? 'technical' : 'domain';
  const narrowed = (narrowing: Partial<Parameters<typeof narrowTables>[1]>) => {
    const { tables, relations, found } = narrowTables(
      diagram,
      { marking: '', search: '', steps: '1', ...narrowing },
      markingOf,
    );
    return { names: tables.map(({ name }) => name), relations, found: [...found] };
  };

  it('keeps everything without a narrowing', () => {
    const { names, relations, found } = narrowed({});
    expect(names).toHaveLength(35);
    expect(relations).toHaveLength(33);
    expect(found).toEqual([]);
  });

  it('keeps one marking', () => {
    expect(narrowed({ marking: 'technical' }).names).toEqual([
      'entity_number_sequence',
      'idea_number_sequence',
    ]);
  });

  it('takes a whole name for that table alone, and shows what is so many foreign keys away', () => {
    expect(narrowed({ search: 'Pitch', steps: '0' }).names).toEqual(['pitch']);
    expect(narrowed({ search: 'pitch', steps: '1' })).toMatchObject({
      names: ['pitch', 'pitch_version', 'project'],
      found: ['pitch'],
    });
    expect(narrowed({ search: 'pitch', steps: '2' }).names).toHaveLength(8);
    expect(narrowed({ search: 'dossier_asset', steps: 'all' }).names).toHaveLength(13);
  });

  it('finds the tables whose name holds the text', () => {
    expect(narrowed({ search: 'NEED', steps: '0' }).found).toEqual([
      'work_need',
      'work_need_outside',
    ]);
    expect(narrowed({ search: 'no such table' }).names).toEqual([]);
  });
});
