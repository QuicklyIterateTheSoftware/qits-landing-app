import {
  captureTarget,
  configRelay,
  observabilityUrl,
  parseResourceAttributes,
  serverTelemetryTarget,
  telemetryTarget,
} from './otel-config';

describe('observabilityUrl', () => {
  it('is the receiver’s edge host when the platform domain is known (qits-2360)', () => {
    expect(observabilityUrl({ QITS_DOMAIN: 'wohlben.eu', QITS_ENVIRONMENT: 'dev' })).toBe(
      'https://observability.qits.wohlben.eu',
    );
    expect(observabilityUrl({ QITS_DOMAIN: ' example.com. ' })).toBe(
      'https://observability.qits.example.com',
    );
  });

  it('without a domain, derives the qits-net alias from QITS_ENVIRONMENT', () => {
    expect(observabilityUrl({ QITS_ENVIRONMENT: 'prod' })).toBe(
      'http://prod-qits-observability:8080',
    );
  });

  it('falls back to the dev environment', () => {
    expect(observabilityUrl({})).toBe('http://dev-qits-observability:8080');
    expect(observabilityUrl({ QITS_ENVIRONMENT: ' ' })).toBe('http://dev-qits-observability:8080');
    expect(observabilityUrl({ QITS_DOMAIN: ' ' })).toBe('http://dev-qits-observability:8080');
  });

  it('takes QITS_OBSERVABILITY_URL as given, without a trailing slash', () => {
    expect(
      observabilityUrl({
        QITS_OBSERVABILITY_URL: 'http://localhost:4318/',
        QITS_ENVIRONMENT: 'x',
        QITS_DOMAIN: 'example.com',
      }),
    ).toBe('http://localhost:4318');
  });
});

describe('parseResourceAttributes', () => {
  it('reads what qits-deployments injects', () => {
    expect(
      parseResourceAttributes(
        'service.version=abc123,deployment.environment.name=dev,service.instance.id=dev-qits-landing',
      ),
    ).toEqual({
      'service.version': 'abc123',
      'deployment.environment.name': 'dev',
      'service.instance.id': 'dev-qits-landing',
    });
  });

  it('decodes values and skips malformed pairs', () => {
    expect(parseResourceAttributes('a=b%2Cc, =x,nothing,d=%E0')).toEqual({ a: 'b,c', d: '%E0' });
    expect(parseResourceAttributes(undefined)).toEqual({});
  });
});

describe('telemetryTarget', () => {
  it('is the ingest path on the receiver, named after the deployed application', () => {
    expect(
      telemetryTarget({
        QITS_ENVIRONMENT: 'dev',
        QITS_APPLICATION: 'qits-landing',
        OTEL_RESOURCE_ATTRIBUTES: 'service.version=abc,service.name=ignored',
      }),
    ).toEqual({
      endpoint: 'http://dev-qits-observability:8080/observability/api/otel',
      serviceName: 'qits-landing',
      resourceAttributes: { 'service.version': 'abc', 'service.name': 'qits-landing' },
    });
  });

  it('is the edge host’s ingest path when deployed', () => {
    expect(telemetryTarget({ QITS_DOMAIN: 'example.com' })?.endpoint).toBe(
      'https://observability.qits.example.com/observability/api/otel',
    );
  });

  it('defaults the service name to qits-landing', () => {
    expect(telemetryTarget({})?.serviceName).toBe('qits-landing');
  });

  it('is off with OTEL_SDK_DISABLED=true', () => {
    expect(telemetryTarget({ OTEL_SDK_DISABLED: 'true' })).toBeNull();
    expect(telemetryTarget({ OTEL_SDK_DISABLED: 'false' })).not.toBeNull();
  });
});

describe('serverTelemetryTarget', () => {
  const CLIENT = {
    QITS_RESOURCE_IDP_URL: 'https://idp.qits.example.com/idp',
    QITS_RESOURCE_IDP_CLIENT_ID: 'qits-landing',
    QITS_RESOURCE_IDP_CLIENT_SECRET: 's3cret',
  };

  it('is the target when there is an idp client', () => {
    const env = { ...CLIENT, QITS_DOMAIN: 'example.com' };
    expect(serverTelemetryTarget(env)).toEqual(telemetryTarget(env));
    expect(serverTelemetryTarget(env)).not.toBeNull();
  });

  it('is off without a whole idp client', () => {
    expect(serverTelemetryTarget({ QITS_DOMAIN: 'example.com' })).toBeNull();
    expect(serverTelemetryTarget({ ...CLIENT, QITS_RESOURCE_IDP_CLIENT_SECRET: ' ' })).toBeNull();
  });

  it('is off with OTEL_SDK_DISABLED=true', () => {
    expect(serverTelemetryTarget({ ...CLIENT, OTEL_SDK_DISABLED: 'true' })).toBeNull();
  });
});

describe('configRelay', () => {
  it('keeps the browser dark without a target', () => {
    expect(configRelay(null)).toEqual({ telemetry: null, capture: null });
  });

  it('reports the service name and resource without the endpoint', () => {
    const target = telemetryTarget({ QITS_ENVIRONMENT: 'dev' });
    expect(configRelay(target)).toEqual({
      telemetry: {
        serviceName: 'qits-landing',
        resourceAttributes: { 'service.name': 'qits-landing' },
      },
      capture: null,
    });
  });
});

describe('captureTarget', () => {
  const REPO = 'qits.repository.id=0b6e6c52-8c3a-4a43-9d0f-2f6f8d5d4a11';

  it('is the workspaces edge origin with the deployer’s identity', () => {
    expect(
      captureTarget({
        QITS_DOMAIN: ' .example.com. ',
        OTEL_RESOURCE_ATTRIBUTES: `${REPO},service.version=1`,
      }),
    ).toEqual({
      workspacesOrigin: 'https://workspaces.qits.example.com',
      resourceAttributes: {
        'qits.repository.id': '0b6e6c52-8c3a-4a43-9d0f-2f6f8d5d4a11',
        'service.version': '1',
      },
    });
  });

  it('prefers QITS_WORKSPACES_URL trimmed without trailing slashes over legacy QITS_CAPTURE_URL and QITS_DOMAIN', () => {
    expect(
      captureTarget({
        QITS_WORKSPACES_URL: ' https://workspaces.custom.test/// ',
        QITS_CAPTURE_URL: 'http://ingest:9/x/capture',
        QITS_DOMAIN: 'example.com',
        OTEL_RESOURCE_ATTRIBUTES: REPO,
      })?.workspacesOrigin,
    ).toBe('https://workspaces.custom.test');
  });

  it('normalizes legacy QITS_CAPTURE_URL to its origin when QITS_WORKSPACES_URL is absent', () => {
    expect(
      captureTarget({
        QITS_CAPTURE_URL: ' http://ingest:9/x/capture ',
        QITS_DOMAIN: 'example.com',
        OTEL_RESOURCE_ATTRIBUTES: REPO,
      })?.workspacesOrigin,
    ).toBe('http://ingest:9');
    expect(
      captureTarget({
        QITS_CAPTURE_URL: 'https://workspaces.qits.legacy.test/workspaces/api/capture',
        OTEL_RESOURCE_ATTRIBUTES: REPO,
      })?.workspacesOrigin,
    ).toBe('https://workspaces.qits.legacy.test');
  });

  it('ignores malformed legacy QITS_CAPTURE_URL and falls back to QITS_DOMAIN or null', () => {
    expect(
      captureTarget({
        QITS_CAPTURE_URL: 'not-a-url',
        QITS_DOMAIN: 'example.com',
        OTEL_RESOURCE_ATTRIBUTES: REPO,
      })?.workspacesOrigin,
    ).toBe('https://workspaces.qits.example.com');
    expect(
      captureTarget({
        QITS_CAPTURE_URL: 'not-a-url',
        OTEL_RESOURCE_ATTRIBUTES: REPO,
      }),
    ).toBeNull();
  });

  it('is null without a domain or a URL', () => {
    expect(captureTarget({ OTEL_RESOURCE_ATTRIBUTES: REPO })).toBeNull();
  });

  it('is null without qits.repository.id', () => {
    expect(captureTarget({ QITS_DOMAIN: 'example.com' })).toBeNull();
    expect(
      captureTarget({ QITS_DOMAIN: 'example.com', OTEL_RESOURCE_ATTRIBUTES: 'a=b' }),
    ).toBeNull();
    expect(
      captureTarget({
        QITS_DOMAIN: 'example.com',
        OTEL_RESOURCE_ATTRIBUTES: 'qits.repository.id= ',
      }),
    ).toBeNull();
  });

  it('stays lit under OTEL_SDK_DISABLED=true', () => {
    expect(
      captureTarget({
        QITS_DOMAIN: 'example.com',
        OTEL_RESOURCE_ATTRIBUTES: REPO,
        OTEL_SDK_DISABLED: 'true',
      }),
    ).not.toBeNull();
  });

  it('is relayed by configRelay next to a dark telemetry', () => {
    const capture = captureTarget({ QITS_DOMAIN: 'example.com', OTEL_RESOURCE_ATTRIBUTES: REPO });
    expect(configRelay(null, capture)).toEqual({
      telemetry: null,
      capture: {
        workspacesOrigin: 'https://workspaces.qits.example.com',
        resourceAttributes: { 'qits.repository.id': '0b6e6c52-8c3a-4a43-9d0f-2f6f8d5d4a11' },
      },
    });
  });
});
