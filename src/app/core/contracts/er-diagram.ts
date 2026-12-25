/**
 * The tables, columns and foreign keys of a unit's `erDiagram` text (qits-5221), which
 * `qits database diagram` writes in one regular form (its `MermaidEntityDiagramFormat`):
 *
 * - `%% <table>: <fully qualified entity> (<marking>)` before each table,
 * - `<table> {` (or Mermaid's `<table>["<title>"] {`, whose title is not kept), one line `<type> <column> [PK][, FK][, UK] ["<note>"]` per column, `}`,
 * - `<table> }o--|| <table> : "<column>[, <column>]"` per foreign key, `}o--o|` when it may be empty.
 *
 * Any other line (`%% not drawn: …`, a form of a later version) is skipped, and what follows it is
 * still read.
 */

export interface DiagramColumn {
  readonly name: string;
  readonly type: string;
  readonly primary: boolean;
  readonly foreign: boolean;
  readonly unique: boolean;
  /** What the file says beside it ("not null, length 32"); empty when nothing. */
  readonly note: string;
}

export interface DiagramTable {
  readonly name: string;
  /** The fully qualified name of the class it stores; null when the file names none. */
  readonly entity: string | null;
  readonly marking: string | null;
  /** None for a table a foreign key names and the file does not describe. */
  readonly columns: readonly DiagramColumn[];
}

/** One foreign key: `columns` of the table `from`, which point at the table `to`. */
export interface DiagramRelation {
  readonly from: string;
  readonly to: string;
  readonly columns: readonly string[];
  /** Whether it may be empty. */
  readonly optional: boolean;
}

export interface ErDiagram {
  readonly tables: readonly DiagramTable[];
  readonly relations: readonly DiagramRelation[];
}

const COMMENT = /^%%\s*([^\s:]+):\s*([^\s()]\S*)\s*(?:\(([^()]*)\))?$/;
const OPEN = /^([^\s{}%"[\]]+)\s*(?:\[[^\]]*\]\s*)?\{$/;
const COLUMN =
  /^([^\s"]+)\s+([^\s",]+)(?:\s+((?:PK|FK|UK)(?:\s*,\s*(?:PK|FK|UK))*))?(?:\s+"([^"]*)")?$/;
const RELATION = /^([^\s{}%"]+)\s+\}o--(\|\||o\|)\s+([^\s{}%":]+)\s*:\s*"([^"]+)"$/;

/** Reads `definition`, the body of the file's mermaid block. No table in it is an empty diagram. */
export function parseErDiagram(definition: string): ErDiagram {
  const tables = new Map<string, DiagramTable>();
  const relations: DiagramRelation[] = [];
  const described = new Map<string, { entity: string; marking: string | null }>();
  let open: { name: string; columns: DiagramColumn[] } | null = null;

  for (const raw of definition.split(/\r?\n/)) {
    const line = raw.trim();
    if (open) {
      if (line === '}') {
        const about = described.get(open.name);
        tables.set(open.name, {
          name: open.name,
          entity: about?.entity ?? null,
          marking: about?.marking ?? null,
          columns: open.columns,
        });
        open = null;
        continue;
      }
      const column = COLUMN.exec(line);
      if (column) {
        const keys = column[3] ?? '';
        open.columns.push({
          type: column[1],
          name: column[2],
          primary: keys.includes('PK'),
          foreign: keys.includes('FK'),
          unique: keys.includes('UK'),
          note: column[4] ?? '',
        });
      }
      continue;
    }
    const comment = COMMENT.exec(line);
    if (comment) {
      described.set(comment[1], { entity: comment[2], marking: comment[3] ?? null });
      continue;
    }
    const table = OPEN.exec(line);
    if (table) {
      open = { name: table[1], columns: [] };
      continue;
    }
    const relation = RELATION.exec(line);
    if (relation) {
      relations.push({
        from: relation[1],
        to: relation[3],
        columns: relation[4].split(',').map((name) => name.trim()),
        optional: relation[2] === 'o|',
      });
    }
  }

  for (const { from, to } of relations) {
    for (const name of [from, to]) {
      if (!tables.has(name)) {
        const about = described.get(name);
        tables.set(name, {
          name,
          entity: about?.entity ?? null,
          marking: about?.marking ?? null,
          columns: [],
        });
      }
    }
  }
  return { tables: [...tables.values()], relations };
}
