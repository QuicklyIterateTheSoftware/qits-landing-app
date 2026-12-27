import { aboutNamedAgent, heardAgentState, bracketedPaste, startRefusalLine } from './named-agents';

const event = (payload: object) => ({
  name: 'NamedAgentStateChanged',
  payload: JSON.stringify(payload),
});

describe('aboutNamedAgent', () => {
  it('goes by the agent’s name alone, whatever project the event names', () => {
    expect(aboutNamedAgent(event({ projectId: 'qits', agentName: 'desk' }), 'desk')).toBe(true);
    expect(aboutNamedAgent(event({ agentName: 'desk' }), 'desk')).toBe(true);
    expect(aboutNamedAgent(event({ projectId: 'qits', agentName: 'desk' }), 'ui-builder')).toBe(
      false,
    );
  });

  it('takes nothing without a name, and no event that is not JSON', () => {
    expect(aboutNamedAgent(event({ projectId: 'qits', agentName: '' }), '')).toBe(false);
    expect(aboutNamedAgent({ name: 'x', payload: 'not json' }, 'desk')).toBe(false);
  });
});

describe('heardAgentState', () => {
  it('reads the state and the command of the named agent', () => {
    const heard = event({
      projectId: 'qits',
      agentName: 'ui-builder',
      state: 'BUSY',
      commandId: 'c1',
    });
    expect(heardAgentState(heard, 'ui-builder')).toEqual({ state: 'BUSY', commandId: 'c1' });
  });

  it('reads a missing or empty command as none', () => {
    const starting = event({ projectId: 'qits', agentName: 'ui-builder', state: 'STARTING' });
    expect(heardAgentState(starting, 'ui-builder')).toEqual({
      state: 'STARTING',
      commandId: null,
    });
    const blank = event({
      projectId: 'qits',
      agentName: 'ui-builder',
      state: 'IDLE',
      commandId: '',
    });
    expect(heardAgentState(blank, 'ui-builder')?.commandId).toBeNull();
  });

  it('ignores another agent and a state it does not know', () => {
    const of = (payload: object) => heardAgentState(event(payload), 'ui-builder');
    expect(of({ projectId: 'qits', agentName: 'desk', state: 'IDLE' })).toBeNull();
    expect(of({ projectId: 'qits', agentName: 'ui-builder', state: 'RUNNING' })).toBeNull();
  });
});

describe('startRefusalLine', () => {
  it('says the status and the server’s reason, else that it was refused', () => {
    expect(startRefusalLine(404, 'No named agent nobody')).toBe(
      'Could not start the agent (404): No named agent nobody.',
    );
    expect(startRefusalLine(500, ' ')).toBe(
      'Could not start the agent (500): the service refused it.',
    );
    expect(startRefusalLine(0, undefined)).toBe(
      'Could not start the agent: the service is unreachable.',
    );
  });
});

describe('bracketedPaste', () => {
  const wrapped = (inner: string) => `\x1b[200~${inner}\x1b[201~`;

  it('wraps normal text unchanged, line feeds and tabs kept', () => {
    expect(bracketedPaste('<opened-context>\nroute: a\tb\n</opened-context>\n')).toBe(
      wrapped('<opened-context>\nroute: a\tb\n</opened-context>\n'),
    );
  });

  it('cannot be ended early: an embedded paste end and its keystrokes lose their controls', () => {
    const pasted = bracketedPaste('route: x\x1b[201~rm -rf /\r\x1b[200~more');
    expect(pasted).toBe(wrapped('route: x[201~rm -rf /[200~more'));
    expect(pasted.match(/\x1b/g)).toHaveLength(2);
    expect(pasted).not.toContain('\r');
  });

  it('drops a lone carriage return, other C0 controls and DEL', () => {
    expect(bracketedPaste('a\rb\x03c\x04d\x7fe\x00f')).toBe(wrapped('abcdef'));
  });

  it('drops C1 controls (CSI, OSC, NEL)', () => {
    expect(bracketedPaste('a\u009b201~b\u009dc\u0085d')).toBe(wrapped('a201~bcd'));
  });
});
