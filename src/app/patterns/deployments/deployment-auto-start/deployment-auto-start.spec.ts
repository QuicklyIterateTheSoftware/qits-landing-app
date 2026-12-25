import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { client as deploymentsClient } from '../../../api/deployments/client.gen';
import { provideHeyApiClient } from '../../../api/deployments/client/client.gen';
import { client as togglesClient } from '../../../api/toggles/client.gen';
import type { DeploymentRequestAnswer } from '$core/deployments/deployments.consumes';
import { deploymentsGoldenMaster, togglesGoldenMaster } from '../../../../testing/golden-masters';
import { DeploymentAutoStart } from './deployment-auto-start';

const FREE = 'a held deployment request that can wait for a release request';
const FREE_FOR_TOGGLE = 'a held deployment request that can wait for a toggle';
const WAITS_FOR_REQUEST = 'a held deployment request that waits for a release request';
const WAITS_FOR_OTHER_PROJECT =
  'a held deployment request that waits for a release request of another project';
const WAITS_FOR_TOGGLE = 'a held deployment request that waits for a toggle';
const WAITS_FOR_SUCCESSOR = 'a held deployment request that waits for a successor';
const UNREAD = 'a held deployment request whose criterion could not be read';
const IMPOSSIBLE = 'a held deployment request whose criterion can no longer be met';
const STARTED = 'a deployment request started by its criterion';
const OWN_REQUEST = 'a held deployment request whose own release request is asked for';
const CIRCLE = 'a held deployment request that another one waits for';
const UNKNOWN_REQUEST = 'a held deployment request and a release request nobody knows';
const TOGGLES = 'a toggle is declared, asked by an admin';

const settle = async () => {
  for (let i = 0; i < 3; i++) {
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve));
  }
  TestBed.tick();
};

/**
 * How a held deployment starts by itself (qits-5209), in each state qits-deployments records, and
 * what the form sends and says. The toggles are qits-toggles' recorded list (the smoke toggle).
 */
describe('DeploymentAutoStart', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'browser' },
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(deploymentsClient),
        provideHeyApiClient(togglesClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** The recorded request of `state`; `criterion` over what it waits for. */
  async function render(state: string, operation = 'getDeploymentRequest', criterion?: object) {
    const recorded = deploymentsGoldenMaster(state, operation).deploymentRequest;
    const deploymentRequest = criterion
      ? { ...recorded, autoResolve: { ...recorded.autoResolve, ...criterion } }
      : recorded;
    const fixture = TestBed.createComponent(DeploymentAutoStart);
    fixture.componentRef.setInput('request', deploymentRequest);
    const changed: DeploymentRequestAnswer[] = [];
    const stale = vi.fn();
    fixture.componentInstance.changed.subscribe((answer) => {
      changed.push(answer);
      fixture.componentRef.setInput('request', answer.deploymentRequest);
    });
    fixture.componentInstance.stale.subscribe(stale);
    const element = fixture.nativeElement as HTMLElement;
    document.body.append(element);
    onTestFinished(() => element.remove());
    await settle();
    return {
      fixture,
      element,
      changed,
      stale,
      url: `/deployments/api/deployment-requests/${deploymentRequest.id}/auto-resolve`,
    };
  }

  const words = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (element: HTMLElement, label: string) =>
    Array.from(element.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  const alertText = (element: HTMLElement) =>
    Array.from(element.querySelectorAll('[role=alert]')).map((a) => a.textContent?.trim());
  const radio = (element: HTMLElement, label: string) =>
    Array.from(element.querySelectorAll('label'))
      .find((l) => l.textContent?.trim() === label)!
      .querySelector('input')!;

  async function type(element: HTMLElement, text: string) {
    const field = element.querySelector<HTMLInputElement>('#auto-start-release-request')!;
    field.value = text;
    field.dispatchEvent(new Event('input'));
    await settle();
  }

  async function choose(element: HTMLElement, id: string, value: string) {
    const select = element.querySelector<HTMLSelectElement>(id)!;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await settle();
  }

  async function press(element: HTMLElement, label: string) {
    button(element, label)!.click();
    await settle();
  }

  const toggleRead = () => http.expectOne('/toggles/api/toggles');

  it('sends the release request typed, once, and shows what it waits for', async () => {
    const { element, url, changed } = await render(FREE);
    expect(words(element)).toContain('Start by itself when');
    expect(button(element, 'Set automatic start')!.disabled).toBe(true);
    await type(element, '  qprgs-rr-203 ');
    await press(element, 'Set automatic start');
    const [set] = http.match(url);
    expect([set.request.method, set.request.body]).toEqual([
      'PUT',
      { releaseRequest: 'qprgs-rr-203' },
    ]);
    // On its way: the button cannot be pressed, nor the form be sent by Enter.
    expect(button(element, 'Set automatic start')!.disabled).toBe(true);
    element.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await settle();
    expect(http.match(url)).toHaveLength(0);
    set.flush(deploymentsGoldenMaster(FREE, 'setAutoResolve'));
    await settle();
    expect(changed).toHaveLength(1);
    expect(words(element)).toContain(
      'Starts by itself when release request qprgs-rr-203 is FINALIZED.',
    );
    expect(element.querySelector('form')).toBeNull();
    expect(element.contains(document.activeElement)).toBe(true);
  });

  it('reads the toggles when one is chosen, and sends the toggle and its value', async () => {
    const { element, url } = await render(FREE);
    radio(element, 'a toggle has a value').click();
    await settle();
    expect(element.querySelector('#auto-start-toggle')?.textContent).toContain(
      'Loading the toggles…',
    );
    toggleRead().flush(togglesGoldenMaster(TOGGLES, 'getToggles'));
    await settle();
    expect(words(element)).toContain('Rules for single users do not count here');
    expect(button(element, 'Set automatic start')!.disabled).toBe(true);
    await choose(element, '#auto-start-toggle', 'toggles-smoke');
    await choose(element, '#auto-start-value', 'false');
    await press(element, 'Set automatic start');
    const set = http.expectOne(url);
    expect(set.request.body).toEqual({ toggle: 'toggles-smoke', value: false });
    set.flush(deploymentsGoldenMaster(FREE_FOR_TOGGLE, 'setAutoResolve'));
    await settle();
    expect(words(element)).toContain('Starts by itself when toggle new-ui is true.');
    expect(words(element)).toContain('Rules for single users do not count here');
  });

  it.each([
    [
      403,
      'You may not read the toggles with this sign-in. You can still choose a release request.',
    ],
    [500, 'The toggles could not be read. You can still choose a release request.'],
  ])('keeps the release request possible when the toggles answer %i', async (status, text) => {
    const { element, url } = await render(FREE);
    radio(element, 'a toggle has a value').click();
    await settle();
    toggleRead().flush(null, { status, statusText: 'No' });
    await settle();
    expect(alertText(element)).toEqual([text]);
    radio(element, 'a release request is FINALIZED').click();
    await settle();
    expect(alertText(element)).toEqual([]);
    await type(element, 'qprgs-rr-203');
    await press(element, 'Set automatic start');
    http.expectOne(url).flush(deploymentsGoldenMaster(FREE, 'setAutoResolve'));
    await settle();
  });

  it('names the release request that counts, and the one it took the place of', async () => {
    const { element } = await render(WAITS_FOR_SUCCESSOR);
    expect(words(element)).toContain(
      'Starts by itself when release request qprgs-rr-207 is FINALIZED. ' +
        'qprgs-rr-207 took the place of qprgs-rr-203.',
    );
    expect(words(element)).toContain('Set by an-operator · 1 Jan 2026 00:00:00Z');
    expect(element.querySelector('a')?.getAttribute('href')).toBe(
      '/projects/qits/releases/requests/qprgs-rr-207',
    );
  });

  it('links a release request of its own project, without naming the project', async () => {
    const { element } = await render(WAITS_FOR_REQUEST);
    expect(words(element)).toContain('when release request qprgs-rr-203 is FINALIZED.');
    expect(element.querySelector('a')?.getAttribute('href')).toBe(
      '/projects/qits/releases/requests/qprgs-rr-203',
    );
  });

  it('links a release request of another project there, and names that project', async () => {
    const { element } = await render(WAITS_FOR_OTHER_PROJECT);
    expect(words(element)).toContain(
      'Starts by itself when release request shop-web-rr-12 in shop is FINALIZED.',
    );
    expect(element.querySelector('a')?.getAttribute('href')).toBe(
      '/projects/shop/releases/requests/shop-web-rr-12',
    );
  });

  it('links the successor in the project of the one it took the place of', async () => {
    const { element } = await render(WAITS_FOR_OTHER_PROJECT, undefined, {
      follows: 'shop-web-rr-13',
    });
    expect(words(element)).toContain(
      'when release request shop-web-rr-13 in shop is FINALIZED. ' +
        'shop-web-rr-13 took the place of shop-web-rr-12.',
    );
    expect(element.querySelector('a')?.getAttribute('href')).toBe(
      '/projects/shop/releases/requests/shop-web-rr-13',
    );
  });

  // No recording has a release request of an unknown project, so the slug alone is taken out.
  it.each([
    [WAITS_FOR_REQUEST, {}, 'when release request qprgs-rr-203 is FINALIZED.'],
    [WAITS_FOR_SUCCESSOR, {}, 'when release request qprgs-rr-207 is FINALIZED.'],
    [STARTED, {}, 'Started by itself: release request qprgs-rr-203 is FINALIZED'],
    // The prefix of the deployment's own release request makes no difference.
    [WAITS_FOR_REQUEST, { releaseRequest: 'qlana-rr-150' }, 'qlana-rr-150 is FINALIZED.'],
  ])('is no link while the project is not known: %s %o', async (state, criterion, text) => {
    const { element } = await render(state, undefined, {
      ...criterion,
      releaseRequestProjectSlug: null,
    });
    expect(words(element)).toContain(text);
    expect(element.querySelector('a')).toBeNull();
  });

  it('says why the last try failed', async () => {
    const { element } = await render(UNREAD);
    expect(words(element)).toContain(
      'The last try failed: release request qprgs-rr-203 could not be read: qits-release answered 503. It is tried again by itself.',
    );
    expect(button(element, 'Change')).toBeDefined();
  });

  it('changes what is set, from what is set; Cancel leaves it', async () => {
    const { element, url } = await render(WAITS_FOR_REQUEST);
    await press(element, 'Change');
    const field = element.querySelector<HTMLInputElement>('#auto-start-release-request')!;
    expect(field.value).toBe('qprgs-rr-203');
    expect(document.activeElement).toBe(element.querySelector('input[type=radio]'));
    await press(element, 'Cancel');
    expect(element.querySelector('form')).toBeNull();
    await press(element, 'Change');
    await type(element, 'qprgs-rr-204');
    await press(element, 'Set automatic start');
    const set = http.expectOne(url);
    expect(set.request.body).toEqual({ releaseRequest: 'qprgs-rr-204' });
    set.flush(deploymentsGoldenMaster(FREE, 'setAutoResolve'));
    await settle();
    expect(element.querySelector('form')).toBeNull();
  });

  it('keeps the toggle that is set, also when the list does not have it', async () => {
    const { element } = await render(WAITS_FOR_TOGGLE);
    expect(element.querySelector('a')?.getAttribute('href')).toBe('/toggles/new-ui');
    await press(element, 'Change');
    toggleRead().flush(togglesGoldenMaster(TOGGLES, 'getToggles'));
    await settle();
    expect(element.querySelector<HTMLSelectElement>('#auto-start-toggle')!.value).toBe('new-ui');
    expect(button(element, 'Set automatic start')!.disabled).toBe(false);
  });

  it('removes what is set', async () => {
    const { element, url } = await render(WAITS_FOR_REQUEST);
    await press(element, 'Remove');
    const removed = http.expectOne(url);
    expect(removed.request.method).toBe('DELETE');
    expect(button(element, 'Remove')!.disabled).toBe(true);
    removed.flush(deploymentsGoldenMaster(WAITS_FOR_REQUEST, 'removeAutoResolve'));
    await settle();
    expect(words(element)).toContain('Start by itself when');
    expect(element.querySelector('[role=status]')?.textContent).toContain(
      'the deployment stays held',
    );
    expect(element.contains(document.activeElement)).toBe(true);
  });

  it('says why it can no longer happen, and offers the form', async () => {
    const { element } = await render(IMPOSSIBLE);
    expect(words(element)).toContain(
      'It can no longer start by itself: release request qprgs-rr-203 was withdrawn.',
    );
    expect(element.querySelector('form')).not.toBeNull();
    expect(button(element, 'Cancel')).toBeUndefined();
  });

  it('says what started it, and offers nothing', async () => {
    const { element } = await render(STARTED);
    expect(words(element)).toContain(
      'Started by itself: release request qprgs-rr-203 is FINALIZED · 1 Jan 2026 00:00:00Z',
    );
    expect(element.querySelector('button')).toBeNull();
    expect(element.querySelector('form')).toBeNull();
  });

  it('says nothing when somebody approved it before it happened (NOT_USED)', async () => {
    const { element } = await render(WAITS_FOR_REQUEST, 'approveDeploymentRequest');
    expect(words(element)).toBe('');
  });

  it.each([
    [UNKNOWN_REQUEST, 400, false],
    [OWN_REQUEST, 409, true],
    [CIRCLE, 409, true],
  ])('shows a refusal as it came, with what was typed: %s', async (state, status, reread) => {
    const { element, url, changed, stale } = await render(FREE);
    await type(element, 'qprgs-rr-999');
    await press(element, 'Set automatic start');
    const refusal = deploymentsGoldenMaster(state, 'setAutoResolve');
    http.expectOne(url).flush(refusal, { status, statusText: 'Refused' });
    await settle();
    expect(alertText(element)).toEqual([refusal.message]);
    expect(element.querySelector<HTMLInputElement>('#auto-start-release-request')!.value).toBe(
      'qprgs-rr-999',
    );
    expect(button(element, 'Set automatic start')!.disabled).toBe(false);
    expect(changed).toEqual([]);
    expect(stale).toHaveBeenCalledTimes(reread ? 1 : 0);
  });

  it.each([
    [403, 'You may not change this with this sign-in.'],
    [500, 'Could not save this — 500.'],
  ])('says what a refusal without words means: %i', async (status, text) => {
    const { element, url } = await render(WAITS_FOR_REQUEST);
    await press(element, 'Remove');
    http.expectOne(url).flush(null, { status, statusText: 'No' });
    await settle();
    expect(alertText(element)).toEqual([text]);
    expect(button(element, 'Remove')!.disabled).toBe(false);
  });
});
