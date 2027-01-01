import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { client as releaseClient } from '../../../api/release/client.gen';
import { provideHeyApiClient } from '../../../api/release/client/client.gen';
import {
  NO_FOLD_NOTE,
  THREADS_NOTE,
  type EligibilityRead,
} from '$core/release-requests/approval-requirements';
import { OPEN_RELEASE_REQUEST } from '$core/release-requests/open-release-request';
import type { ReleaseRequest } from '$core/release-requests/release-request.consumes';
import {
  manualReview,
  releaseRequest,
  requestAwaitingApproval,
} from '../../../../testing/release-request';
import { releaseUrl } from '../../../../testing/release-url';
import { ReleaseApprovalActions } from './release-approval-actions';

@Component({
  imports: [ReleaseApprovalActions],
  template: `<app-release-approval-actions [request]="request()" [eligibility]="eligibility()" />`,
})
class Host {
  readonly request = signal<ReleaseRequest>(requestAwaitingApproval());
  readonly eligibility = signal<EligibilityRead>({
    status: 'loaded',
    value: { eligibleRequirementIds: ['manual-review'], heldRoles: ['person'] },
  });
}

const settle = () => {
  TestBed.tick();
  return new Promise((resolve) => setTimeout(resolve));
};

describe('ReleaseApprovalActions', () => {
  let http: HttpTestingController;
  let put: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    put = vi.fn();
    TestBed.configureTestingModule({
      imports: [Host],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(releaseClient),
        {
          provide: OPEN_RELEASE_REQUEST,
          useValue: { put, reload: vi.fn() },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  function mount(request: ReleaseRequest, eligibility: EligibilityRead) {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.request.set(request);
    fixture.componentInstance.eligibility.set(eligibility);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const buttons = () => Array.from(root.querySelectorAll<HTMLButtonElement>('button'));
    const foldButton = () =>
      root.querySelector<HTMLButtonElement>('button[data-approval-action="fold"]');
    const requestButton = () =>
      root.querySelector<HTMLButtonElement>('button[data-approval-action="request"]');
    return { fixture, root, buttons, foldButton, requestButton };
  }

  it('groups joined Commit and Request buttons under an Approve heading when unapproved', () => {
    const { root, buttons, foldButton, requestButton } = mount(requestAwaitingApproval(), {
      status: 'loaded',
      value: { eligibleRequirementIds: ['manual-review'], heldRoles: ['person'] },
    });
    const group = root.querySelector<HTMLElement>('[role="group"][aria-label="Approve"]');
    expect(group).not.toBeNull();
    const caption = group!.querySelector<HTMLElement>('span[aria-hidden="true"]');
    expect(caption?.textContent?.trim()).toBe('Approve');
    expect(buttons().map((b) => b.textContent?.trim())).toEqual(['Commit', 'Request']);
    expect(foldButton()!.getAttribute('aria-pressed')).toBe('false');
    expect(foldButton()!.querySelector('svg')).toBeNull();
    expect(foldButton()!.className).toContain('bg-success-soft');
    expect(foldButton()!.className).toContain('border-success-line');
    expect(foldButton()!.className).toContain('text-success-strong');
    expect(foldButton()!.className).toContain('rounded-l-md');
    expect(foldButton()!.className).not.toContain('rounded-md');
    expect(requestButton()!.getAttribute('aria-pressed')).toBe('false');
    expect(requestButton()!.querySelector('svg')).toBeNull();
    expect(requestButton()!.className).toContain('bg-surface-muted');
    expect(requestButton()!.className).toContain('-ml-px');
    expect(requestButton()!.className).toContain('rounded-r-md');
    expect(requestButton()!.className).not.toContain('rounded-md');
  });

  it('allows single-click pre-approval when no approval requirement is open yet', async () => {
    const folded = releaseRequest({
      state: 'FOLDED',
      approvalRequired: false,
      approvalState: 'NOT_REQUIRED',
      approvedKind: null,
      approvalRequirements: [],
    });
    const { fixture, foldButton, requestButton } = mount(folded, {
      status: 'loaded',
      value: { eligibleRequirementIds: [], heldRoles: ['person'] },
    });
    const updated: ReleaseRequest = { ...folded, approvedKind: 'SHA' };
    put.mockImplementation((next: ReleaseRequest) => fixture.componentInstance.request.set(next));

    foldButton()!.click();
    await settle();
    const call = http.expectOne(releaseUrl(folded, '/approve'));
    expect(call.request.method).toBe('POST');
    expect(call.request.body).toEqual({ mergedSha: folded.mergedSha, kind: 'SHA' });
    call.flush({ request: updated });
    await settle();
    fixture.detectChanges();

    expect(put).toHaveBeenCalledWith(updated);
    expect(foldButton()!.getAttribute('aria-pressed')).toBe('true');
    expect(foldButton()!.querySelector('svg')).not.toBeNull();
    expect(foldButton()!.className).toContain('bg-success');
    expect(foldButton()!.className).toContain('text-fg-on-accent');
    expect(foldButton()!.className).toContain('rounded-md');
    expect(foldButton()!.className).not.toContain('rounded-l-md');
    expect(requestButton()).toBeNull();
  });

  it('hides Request while Commit is approved and revokes fold approval via DELETE approve', async () => {
    const approved = requestAwaitingApproval({
      state: 'READY',
      approvalState: 'APPROVED',
      approvedKind: 'SHA',
    });
    const revoked = requestAwaitingApproval({
      state: 'FOLDED',
      approvalState: 'WAITING',
      approvedKind: null,
    });
    const { fixture, foldButton, requestButton } = mount(approved, {
      status: 'loaded',
      value: { eligibleRequirementIds: ['manual-review'], heldRoles: ['person'] },
    });
    put.mockImplementation((next: ReleaseRequest) => fixture.componentInstance.request.set(next));

    expect(foldButton()!.getAttribute('aria-pressed')).toBe('true');
    expect(foldButton()!.querySelector('svg')).not.toBeNull();
    expect(foldButton()!.className).toContain('bg-success');
    expect(foldButton()!.className).toContain('text-fg-on-accent');
    expect(foldButton()!.className).toContain('rounded-md');
    expect(foldButton()!.className).not.toContain('rounded-l-md');
    expect(requestButton()).toBeNull();

    foldButton()!.click();
    await settle();
    const call = http.expectOne(releaseUrl(approved, '/approve'));
    expect(call.request.method).toBe('DELETE');
    call.flush({ request: revoked });
    await settle();
    fixture.detectChanges();

    expect(put).toHaveBeenCalledWith(revoked);
    expect(foldButton()!.getAttribute('aria-pressed')).toBe('false');
    expect(foldButton()!.querySelector('svg')).toBeNull();
    expect(foldButton()!.className).toContain('bg-success-soft');
    expect(foldButton()!.className).toContain('rounded-l-md');
    expect(requestButton()).not.toBeNull();
    expect(requestButton()!.getAttribute('aria-pressed')).toBe('false');
    expect(requestButton()!.className).toContain('-ml-px');
    expect(requestButton()!.className).toContain('rounded-r-md');
  });

  it('requires revoking Commit before approving whole request, hides Commit while Request is approved, and revokes on second click', async () => {
    const shaApproved = requestAwaitingApproval({
      state: 'READY',
      approvalState: 'APPROVED',
      approvedKind: 'SHA',
    });
    const revoked = requestAwaitingApproval({
      state: 'FOLDED',
      approvalState: 'WAITING',
      approvedKind: null,
    });
    const requestApproved: ReleaseRequest = { ...shaApproved, approvedKind: 'REQUEST' };
    const { fixture, foldButton, requestButton } = mount(shaApproved, {
      status: 'loaded',
      value: { eligibleRequirementIds: ['manual-review'], heldRoles: ['person'] },
    });
    put.mockImplementation((next: ReleaseRequest) => fixture.componentInstance.request.set(next));

    // Request is hidden while Commit is approved; revoke Commit first.
    expect(requestButton()).toBeNull();
    foldButton()!.click();
    await settle();
    const revokeFoldCall = http.expectOne(releaseUrl(shaApproved, '/approve'));
    expect(revokeFoldCall.request.method).toBe('DELETE');
    revokeFoldCall.flush({ request: revoked });
    await settle();
    fixture.detectChanges();

    expect(requestButton()).not.toBeNull();
    requestButton()!.click();
    await settle();
    const approveReqCall = http.expectOne(releaseUrl(revoked, '/approve'));
    expect(approveReqCall.request.method).toBe('POST');
    expect(approveReqCall.request.body).toEqual({
      mergedSha: revoked.mergedSha,
      kind: 'REQUEST',
    });
    approveReqCall.flush({ request: requestApproved });
    await settle();
    fixture.detectChanges();

    expect(foldButton()).toBeNull();
    expect(requestButton()!.getAttribute('aria-pressed')).toBe('true');
    expect(requestButton()!.querySelector('svg')).not.toBeNull();
    expect(requestButton()!.className).toContain('bg-success');
    expect(requestButton()!.className).toContain('text-fg-on-accent');
    expect(requestButton()!.className).toContain('rounded-md');
    expect(requestButton()!.className).not.toContain('-ml-px');
    expect(requestButton()!.className).not.toContain('rounded-r-md');

    requestButton()!.click();
    await settle();
    const revokeReqCall = http.expectOne(releaseUrl(requestApproved, '/approve'));
    expect(revokeReqCall.request.method).toBe('DELETE');
    revokeReqCall.flush({ request: revoked });
    await settle();
    fixture.detectChanges();

    expect(foldButton()).not.toBeNull();
    expect(foldButton()!.getAttribute('aria-pressed')).toBe('false');
    expect(foldButton()!.className).toContain('rounded-l-md');
    expect(requestButton()!.getAttribute('aria-pressed')).toBe('false');
    expect(requestButton()!.className).toContain('-ml-px');
    expect(requestButton()!.className).toContain('rounded-r-md');
  });

  it('disables both approve buttons with reason when no fold SHA exists', () => {
    const noFold = releaseRequest({
      state: 'QUEUED',
      mergedSha: null,
      approvedKind: null,
      approvalRequirements: [],
    });
    const { foldButton, requestButton } = mount(noFold, {
      status: 'loaded',
      value: { eligibleRequirementIds: [], heldRoles: ['person'] },
    });
    expect(foldButton()!.disabled).toBe(true);
    expect(foldButton()!.title).toBe(NO_FOLD_NOTE);
    expect(requestButton()!.disabled).toBe(true);
    expect(requestButton()!.title).toBe(NO_FOLD_NOTE);
  });

  it('disables approving while review threads are unresolved, but keeps revoking active approval enabled', () => {
    const threads = manualReview({
      id: 'threads-resolved',
      reason: '1 unresolved review thread',
      detail: ['thread 1: fix it'],
      satisfied: false,
    });
    const unapproved = requestAwaitingApproval({
      approvedKind: null,
      approvalRequirements: [manualReview(), threads],
    });
    const { fixture, foldButton, requestButton } = mount(unapproved, {
      status: 'loaded',
      value: { eligibleRequirementIds: ['manual-review'], heldRoles: ['person'] },
    });
    expect(foldButton()!.disabled).toBe(true);
    expect(foldButton()!.title).toBe(THREADS_NOTE);
    expect(requestButton()!.disabled).toBe(true);
    expect(requestButton()!.title).toBe(THREADS_NOTE);

    // Already fold-approved: revoking Commit stays enabled; Request is hidden.
    fixture.componentInstance.request.set({
      ...unapproved,
      approvedKind: 'SHA',
    });
    fixture.detectChanges();
    expect(foldButton()!.disabled).toBe(false);
    expect(requestButton()).toBeNull();

    // Already whole-request-approved: revoking Request stays enabled; Commit is hidden.
    fixture.componentInstance.request.set({
      ...unapproved,
      approvedKind: 'REQUEST',
    });
    fixture.detectChanges();
    expect(foldButton()).toBeNull();
    expect(requestButton()!.disabled).toBe(false);
  });

  it('hides controls on concluded, released, loading, or ineligible requests', () => {
    const eligibility: EligibilityRead = {
      status: 'loaded',
      value: { eligibleRequirementIds: ['manual-review'], heldRoles: ['person'] },
    };
    for (const state of ['RELEASED', 'FINALIZED', 'WITHDRAWN', 'OBSOLETE'] as const) {
      const { buttons } = mount(requestAwaitingApproval({ state }), eligibility);
      expect(buttons()).toHaveLength(0);
    }
    expect(mount(requestAwaitingApproval(), { status: 'loading' }).buttons()).toHaveLength(0);
    expect(
      mount(requestAwaitingApproval(), {
        status: 'loaded',
        value: { eligibleRequirementIds: [], heldRoles: ['agent'] },
      }).buttons(),
    ).toHaveLength(0);
  });

  it('shows inline alert when approval or revocation is refused', async () => {
    const req = requestAwaitingApproval({ approvedKind: 'SHA' });
    const { fixture, root, foldButton } = mount(req, {
      status: 'loaded',
      value: { eligibleRequirementIds: ['manual-review'], heldRoles: ['person'] },
    });

    foldButton()!.click();
    await settle();
    http
      .expectOne(releaseUrl(req, '/approve'))
      .flush({ message: 'Already tagged.' }, { status: 409, statusText: 'Conflict' });
    await settle();
    fixture.detectChanges();

    expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Already tagged.');
  });
});
