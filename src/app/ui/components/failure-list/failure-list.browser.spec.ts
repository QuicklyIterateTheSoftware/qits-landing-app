import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { page } from 'vitest/browser';
import { FailureList } from './failure-list';

/** Screenshots of what failed in a step: qargs-rr-27's two failing go tests and a javac error. */
@Component({
  imports: [FailureList],
  host: { class: 'block w-[44rem] p-4' },
  template: `<ui-failure-list [failures]="failures" />`,
})
class Failures {
  readonly failures = [
    {
      kind: 'TEST',
      name: 'internal/contracts TestConsumerPacts/daemons/qits-landing-app/download-artifact-daemon:_getDaemon/Provider_pact_verification',
      lines: [
        'verifier.go:105: the verifier failed to execute (this is most likely a defect in the framework): Verifying a pact between qits-landing-app and qits-artifacts-goservice Given a daemon with two versions - download-artifact-daemon: getDaemon - One or more of the setup state change handlers has failed',
      ],
    },
    {
      kind: 'TEST',
      name: 'internal/httpkit TestSendFileStallTimeout',
      lines: ['httpkit_test.go:227: the stalled download was not ended'],
    },
    {
      kind: 'COMPILE',
      name: 'Greeter.java:6:16',
      lines: [
        'cannot find symbol',
        'symbol:   method missing(java.lang.String)',
        'location: class eu.example.Greeter',
      ],
    },
  ];
}

describe('FailureList (screenshots)', () => {
  it('lists each failing test and compiler error with its first error lines', async () => {
    const fixture = TestBed.createComponent(Failures);
    fixture.detectChanges();
    const view = page.elementLocator(fixture.nativeElement);
    await expect.element(view.getByRole('list', { name: 'What failed' })).toBeVisible();
    await expect.element(view).toMatchTextContent('TestSendFileStallTimeout');
    await expect.element(view).toMatchScreenshot('failing', { kind: 'DATA' });
  });
});
