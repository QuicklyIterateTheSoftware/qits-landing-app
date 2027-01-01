import { QitsApiError } from '@qits/angular';
import { isForbidden, splitTools, surfaceSummary, writeRefusal } from './agent-configuration';
import { SURFACE_NAMES, surfaceName } from './surface-names';

const OPERATION = { provider: 'qits-projects-goservice', operationId: 'x', method: 'PUT' } as const;
const refused = (status: number, error?: unknown) => new QitsApiError(status, error, OPERATION);

describe('surfaceSummary', () => {
  /** The summary of a surface, given what it reads of it. */
  const summary = (surface: object) =>
    surfaceSummary(surface as Parameters<typeof surfaceSummary>[0]);

  it('names the harness, the model, the permissions and the server count', () => {
    expect(
      summary({
        harness: 'CLAUDE',
        model: 'opus',
        permissionMode: 'SKIP_PERMISSIONS',
        mcpServers: [{ server: 'qits' }],
        externalMcpServers: [],
      }),
    ).toBe('Claude Code · opus · skips permissions · 1 MCP server');
    expect(summary({ harness: 'AGY', model: ' ', permissionMode: 'PROMPT', mcpServers: [] })).toBe(
      'Antigravity · the harness’s default model · asks before acting · 0 MCP servers',
    );
    expect(
      summary({
        harness: 'AGY',
        model: 'gemini-4-neon',
        permissionMode: 'SKIP_PERMISSIONS',
        mcpServers: [],
      }),
    ).toBe('Antigravity · gemini-4-neon · skips permissions · 0 MCP servers');
  });
});

describe('surfaceName', () => {
  it('names every shipped surface by where it is, and an unknown one by its key', () => {
    const shipped = [
      'project.work',
      'epic.chat',
      'epic.agent',
      'workspace.chat',
      'workspace.agent',
      'epic.autonomous',
      'ticket.dispatch',
      'project.delivery',
      'project.ui-builder',
      'project.agent',
    ];
    for (const key of shipped) {
      const named = surfaceName(key);
      expect(named).toBe(SURFACE_NAMES[key]);
      expect(named.where).not.toContain('This build has no sentence for this surface yet');
    }
    expect(surfaceName('project.delivery').title).toBe('Delivery desk');
    expect(surfaceName('project.ui-builder').title).toBe('UI builder agent');
    expect(surfaceName('project.agent').title).toBe('Worker agent');
    expect(surfaceName('new.surface').title).toBe('new.surface');
  });
});

describe('splitTools', () => {
  it('splits on commas and lines, dropping blanks', () => {
    expect(splitTools('a, b\n c,,')).toEqual(['a', 'b', 'c']);
    expect(splitTools('')).toEqual([]);
  });
});

describe('isForbidden and writeRefusal', () => {
  it('tells who-asks refusals apart', () => {
    expect(isForbidden(refused(403))).toBe(true);
    expect(isForbidden(refused(401))).toBe(true);
    expect(isForbidden(refused(500))).toBe(false);
    expect(isForbidden(new Error('x'))).toBe(false);
  });

  it('prefers the service’s own sentence', () => {
    expect(writeRefusal(refused(400, { message: 'repository is reserved' }), 'The entry')).toBe(
      'repository is reserved',
    );
    expect(writeRefusal(refused(403), 'The entry')).toBe(
      'The entry was not saved: your session does not carry qits:admin or qits:admin-agent.',
    );
    expect(
      writeRefusal(refused(403), 'This surface', 'qits:admin, qits:admin-agent or qits:desk-admin'),
    ).toBe(
      'This surface was not saved: your session does not carry qits:admin, qits:admin-agent or qits:desk-admin.',
    );
    expect(writeRefusal(refused(500), 'The entry')).toBe(
      'The entry was not saved: the service answered 500.',
    );
    expect(writeRefusal(new Error('offline'), 'The entry')).toBe(
      'The entry was not saved: the service could not be reached.',
    );
  });
});
