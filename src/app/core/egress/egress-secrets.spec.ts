import { QitsApiError } from '@qits/angular';
import {
  createTokenLabel,
  egressSecretCaption,
  egressTestRefusal,
  groupEgressSecrets,
  secretAnchor,
  secretKindLabel,
  secretStatusBadge,
} from './egress-secrets';
import type { EgressSecret } from './egress-secrets.consumes';
import { TEST_EGRESS_SECRET_OP } from './egress-secrets.operations';

function entry(name: string, kind: EgressSecret['kind']): EgressSecret {
  return {
    name,
    shortName: name,
    kind,
    testable: kind === 'GRANT_SECRET',
    projectSlug: null,
    settingKey: '',
    command: '',
    managePath: kind === 'HARNESS_OAUTH' ? '/agent-configuration' : null,
    configured: true,
    status: 'OK',
    consecutive401: 0,
    first401At: null,
    last401At: null,
    lastAcceptedAt: null,
    expiresAt: null,
    refreshExpiresAt: null,
    lastRefreshAt: null,
    lastRefreshError: null,
    lastProbeAt: null,
    lastProbeStatus: null,
    openIssue: null,
    accountLabel: null,
    routes: [],
    hosts: [],
    provider: null,
    description: null,
    createTokenUrl: null,
    createTokenNote: null,
    permissions: [],
  };
}

describe('secretStatusBadge', () => {
  it('maps each API secret status to its label and tone', () => {
    expect(secretStatusBadge('OK')).toEqual({ label: 'OK', tone: 'ok' });
    expect(secretStatusBadge('EXPIRING')).toEqual({ label: 'Expiring', tone: 'waiting' });
    expect(secretStatusBadge('REFUSED')).toEqual({ label: 'Refused', tone: 'failed' });
    expect(secretStatusBadge('MISSING')).toEqual({ label: 'Missing', tone: 'failed' });
    expect(secretStatusBadge('UNKNOWN')).toEqual({ label: 'Unchecked', tone: 'neutral' });
    expect(secretStatusBadge(undefined)).toEqual({ label: 'Unchecked', tone: 'neutral' });
  });
});

describe('secretKindLabel', () => {
  it('maps each secret category to its chip label', () => {
    expect(secretKindLabel('GRANT_SECRET')).toBe('Grant secret');
    expect(secretKindLabel('HARNESS_OAUTH')).toBe('Harness OAuth');
    expect(secretKindLabel('OAUTH_CLIENT_SECRET')).toBe('OAuth client');
  });
});

describe('groupEgressSecrets', () => {
  it('partitions inventory into the three sections while preserving server order', () => {
    const grouped = groupEgressSecrets([
      entry('HETZNER_DNS', 'GRANT_SECRET'),
      entry('PROJECT_QITS_GITHUB_BACKUP', 'GRANT_SECRET'),
      entry('AGY_OAUTH', 'HARNESS_OAUTH'),
      entry('CLAUDE_OAUTH', 'HARNESS_OAUTH'),
      entry('AGY_CLIENT_ID', 'OAUTH_CLIENT_SECRET'),
      entry('AGY_CLIENT_SECRET', 'OAUTH_CLIENT_SECRET'),
    ]);
    expect(grouped.grantSecrets.map((s) => s.name)).toEqual([
      'HETZNER_DNS',
      'PROJECT_QITS_GITHUB_BACKUP',
    ]);
    expect(grouped.harnessOAuth.map((s) => s.name)).toEqual(['AGY_OAUTH', 'CLAUDE_OAUTH']);
    expect(grouped.oauthClientSecrets.map((s) => s.name)).toEqual([
      'AGY_CLIENT_ID',
      'AGY_CLIENT_SECRET',
    ]);
  });
});

describe('secretAnchor', () => {
  it('uses the secret name directly so issue URLs (#<SECRET>) match', () => {
    expect(secretAnchor('PROJECT_QITS_GITHUB_BACKUP')).toBe('PROJECT_QITS_GITHUB_BACKUP');
    expect(secretAnchor('HETZNER_DNS')).toBe('HETZNER_DNS');
    expect(secretAnchor('CLAUDE_OAUTH')).toBe('CLAUDE_OAUTH');
    expect(secretAnchor('AGY_CLIENT_SECRET')).toBe('AGY_CLIENT_SECRET');
  });
});

describe('createTokenLabel', () => {
  it('names the provider when known and falls back cleanly', () => {
    expect(createTokenLabel('github')).toBe('Create the prefilled token on GitHub');
    expect(createTokenLabel('hetzner')).toBe('Open Hetzner Cloud Console');
    expect(createTokenLabel('other')).toBe('Create token');
    expect(createTokenLabel(null)).toBe('Create token');
  });
});

describe('egressSecretCaption', () => {
  it('summarises total secrets and any non-OK attention counts', () => {
    expect(egressSecretCaption([])).toBe('0 secrets');
    expect(egressSecretCaption([{ status: 'OK' }])).toBe('1 secret');
    expect(
      egressSecretCaption([
        { status: 'OK' },
        { status: 'REFUSED' },
        { status: 'EXPIRING' },
        { status: 'MISSING' },
      ]),
    ).toBe('4 secrets, 1 refused, 1 expiring, 1 missing');
  });
});

describe('egressTestRefusal', () => {
  it('explains 403, 404, 422, 502 and unexpected failures clearly', () => {
    expect(egressTestRefusal(new QitsApiError(403, {}, TEST_EGRESS_SECRET_OP))).toContain(
      'qits:admin',
    );
    expect(egressTestRefusal(new QitsApiError(404, {}, TEST_EGRESS_SECRET_OP))).toContain(
      'grant table',
    );
    expect(egressTestRefusal(new QitsApiError(422, {}, TEST_EGRESS_SECRET_OP))).toContain(
      'not configured',
    );
    expect(
      egressTestRefusal(new QitsApiError(502, { error: 'dial timeout' }, TEST_EGRESS_SECRET_OP)),
    ).toBe('The upstream target could not be reached: dial timeout');
    expect(egressTestRefusal(new Error('network'))).toBe('The stored secret could not be tested.');
  });
});
