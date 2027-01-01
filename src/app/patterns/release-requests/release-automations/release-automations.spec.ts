import { releaseUrl } from '../../../../testing/release-url';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/projects/client/client.gen';
import {
  automation,
  recordedAutomations,
  releaseRequest,
} from '../../../../testing/release-request';
import { resourceStub } from '../../../../testing/resource-stub';
import type { ReleaseAutomationsAnswer } from '$core/release-requests/release-request.consumes';
import { ASKED, ReleaseAutomations } from './release-automations';

/** The generated client builds its request after a few awaits; let them run. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A request REJECTED by a QA that found the entity diagram stale (qits-1178). */
const rejected = releaseRequest({ state: 'REJECTED' });

/**
 * Its automations: the recorded failed one, with the step it stopped at, a fresh one, and the
 * diagram DEFERRED: QA checks it instead of a run before it.
 */
const answer: ReleaseAutomationsAnswer = {
  foldSha: rejected.mergedSha,
  automations: [
    {
      ...recordedAutomations().automations[0],
      failure: {
        step: 'record the tapes',
        image: 'registry.example/qits/node-base:1',
        exitCode: 1,
        excerpt: 'tape help.tape differs',
      },
    },
    automation({ kind: 'screenshot-baselines', label: 'Screenshot baselines', state: 'FRESH' }),
    automation({ kind: 'entity-diagram', label: 'Entity diagram', state: 'DEFERRED' }),
  ],
};

describe('ReleaseAutomations', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render(read = resourceStub(answer), request = rejected) {
    const fixture = TestBed.createComponent(ReleaseAutomations);
    fixture.componentRef.setInput('request', request);
    fixture.componentRef.setInput('automations', read);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    const row = (label: string) =>
      [...element.querySelectorAll('li')].find(
        (li) => li.querySelector('.font-semibold')?.textContent?.trim() === label,
      )!;
    const rerun = (label: string) =>
      [...row(label).querySelectorAll('button')].find(
        (button) => button.textContent?.trim() === 'Re-run',
      );
    return { fixture, element, read, row, rerun };
  }

  it('greys a deferred row like one that does not apply, and says QA checks it', () => {
    const { row } = render();
    const deferred = row('Entity diagram');
    expect(deferred.className).toContain('border-dashed');
    expect(deferred.textContent).toContain('checked by QA');
    expect(row('CLI tapes').className).toContain('border-danger-line');
  });

  it('offers Re-run on a rejected request, for the failed, fresh and deferred rows', () => {
    const { rerun } = render();
    expect(rerun('CLI tapes')).toBeDefined();
    expect(rerun('Screenshot baselines')).toBeDefined();
    expect(rerun('Entity diagram')).toBeDefined();
  });

  it('asks for the deferred kind on the request and says what happens next', async () => {
    const { fixture, read, row, rerun } = render();
    rerun('Entity diagram')!.click();
    await settle();
    const asked = http.expectOne(releaseUrl(rejected, '/automations/entity-diagram/runs'));
    expect(asked.request.method).toBe('POST');
    asked.flush({ id: 'bump-1' }, { status: 202, statusText: 'Accepted' });
    await settle();
    fixture.detectChanges();
    expect(row('Entity diagram').textContent).toContain(ASKED);
    expect(read.reloads()).toBe(1);
  });

  it('says one is already running on a 409', async () => {
    const { fixture, row, rerun } = render();
    rerun('Entity diagram')!.click();
    await settle();
    http
      .expectOne(releaseUrl(rejected, '/automations/entity-diagram/runs'))
      .flush({ message: 'already active' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();
    expect(row('Entity diagram').textContent).toContain('one is already running');
  });

  it('shows the step a failed automation stopped at, with its excerpt', () => {
    const { row } = render();
    const failed = row('CLI tapes');
    expect(failed.textContent).toContain('failed: The tapes differ from the recorded ones.');
    expect(failed.querySelector('p')?.textContent?.trim()).toBe(
      'step record the tapes · node-base:1 · exit 1',
    );
    const pre = failed.querySelector('pre')!;
    expect(pre.textContent).toBe('tape help.tape differs');
    expect(pre.className).toContain('bg-surface-muted');
    expect(pre.className).toContain('text-fg');
    expect(pre.className).toContain('font-mono');
    expect(pre.className).not.toContain('bg-surface-inverse');
  });

  it('renders ANSI SGR colours as styled spans without literal escape codes', () => {
    const ESC = '\u001b';
    const ansiAnswer: ReleaseAutomationsAnswer = {
      foldSha: rejected.mergedSha,
      automations: [
        {
          ...recordedAutomations().automations[0],
          failure: {
            step: 'golden recordings',
            image: 'registry.example/qits/node-base:1',
            exitCode: 1,
            excerpt:
              `${ESC}[36mRUN${ESC}[39m ${ESC}[2mdimmed${ESC}[22m ${ESC}[90mgrey${ESC}[39m\n` +
              `${ESC}[31mERR${ESC}[39m ${ESC}[1mbold${ESC}[0m plain`,
          },
        },
      ],
    };
    const { row } = render(resourceStub(ansiAnswer));
    const pre = row('CLI tapes').querySelector('pre')!;
    expect(pre.textContent).toBe('RUN dimmed grey\nERR bold plain');
    expect(pre.textContent).not.toContain(ESC);
    expect(pre.textContent).not.toContain('[36m');
    expect(pre.textContent).not.toContain('[90m');
    expect(pre.textContent).not.toContain('[31m');
    const spans = [...pre.querySelectorAll('span')].map((span) => ({
      text: span.textContent,
      classes: span.className,
    }));
    expect(spans).toEqual([
      { text: 'RUN', classes: 'text-accent-muted' },
      { text: ' dimmed ', classes: '' },
      { text: 'grey', classes: 'text-fg-muted' },
      { text: '\n', classes: '' },
      { text: 'ERR', classes: 'text-danger' },
      { text: ' ', classes: '' },
      { text: 'bold', classes: 'font-semibold' },
      { text: ' plain', classes: '' },
    ]);
  });

  it('strips non-ESC control characters and keeps HTML markup as plain text in excerpts', () => {
    const ESC = '\u001b';
    const unsafeAnswer: ReleaseAutomationsAnswer = {
      foldSha: rejected.mergedSha,
      automations: [
        {
          ...recordedAutomations().automations[0],
          failure: {
            step: 'record the tapes',
            image: 'registry.example/qits/node-base:1',
            exitCode: 1,
            excerpt:
              `<b>tag</b>\r\n${ESC}[31m<script>alert(1)</script>${ESC}[0m\r` +
              `\u0000\u0007\tok${ESC}[2J\u009b1m`,
          },
        },
      ],
    };
    const { row } = render(resourceStub(unsafeAnswer));
    const pre = row('CLI tapes').querySelector('pre')!;
    expect(pre.textContent).toBe('<b>tag</b>\n<script>alert(1)</script>\n\tok1m');
    expect(pre.querySelector('b')).toBeNull();
    expect(pre.querySelector('script')).toBeNull();
    expect(pre.querySelector('.text-danger')?.textContent).toBe('<script>alert(1)</script>');
  });

  it('shows no row of another fold than the one on show', () => {
    const { element } = render(
      resourceStub(answer),
      releaseRequest({ mergedSha: 'f01d000000000000000000000000000000000009' }),
    );
    expect(element.querySelectorAll('li')).toHaveLength(0);
  });

  it('reads the automations again once the fold is waived', async () => {
    const { fixture, element, read } = render();
    const press = (label: string) =>
      [...element.querySelectorAll('button')]
        .find((button) => button.textContent?.trim() === label)!
        .click();
    press('Waive for this fold');
    fixture.detectChanges();
    const reason = element.querySelector('input')!;
    reason.value = 'the tapes are recorded elsewhere';
    reason.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    press('Confirm waive');
    await settle();
    const waived = http.expectOne(releaseUrl(rejected, '/automations/waivers'));
    expect(waived.request.body).toEqual({
      foldSha: rejected.mergedSha,
      reason: 'the tapes are recorded elsewhere',
    });
    expect(read.reloads()).toBe(0);
    waived.flush({ request: rejected });
    await settle();
    expect(read.reloads()).toBe(1);
  });
});
