import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { outcomeRecords } from '@qits/angular/testing/browser';
import { commands, page, userEvent } from 'vitest/browser';
import { BackupTokenAlert } from './backup-token-alert';

const settle = () => new Promise((resolve) => setTimeout(resolve));

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BackupTokenAlert],
  host: {
    class:
      'block max-w-[44rem] rounded-md border border-warning-line bg-warning-soft px-3 py-2.5 text-sm',
  },
  template: `<app-backup-token-alert [slug]="slug()" [backupOrg]="backupOrg()" />`,
})
class AlertHost {
  readonly slug = input.required<string>();
  readonly backupOrg = input<string | null>(null);
}

/**
 * Screenshots and exit outcome for `BackupTokenAlert` (qits-5777): rendered inside the warning
 * alert box on `ProjectRepositoriesPage` when a backup fails with `AUTH_REQUIRED`. Because no
 * githost golden master records an `AUTH_REQUIRED` backup outcome, this pattern spec covers the
 * screenshot and the `open-backup-token-secret:secret` exit to `/system/egress/secrets#<SECRET>`.
 */
describe('BackupTokenAlert (screenshots)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: 'system/egress/secrets', children: [] }])],
    });
  });

  async function shown(slug = 'qits', backupOrg: string | null = 'acme') {
    const fixture = TestBed.createComponent(AlertHost);
    fixture.componentRef.setInput('slug', slug);
    fixture.componentRef.setInput('backupOrg', backupOrg);
    fixture.detectChanges();
    await fixture.whenStable();
    return page.elementLocator(fixture.nativeElement as HTMLElement);
  }

  const fired = () => outcomeRecords().map((r) => `${r.interaction}:${r.outcome}`);

  it('shows the prefilled GitHub link, All repositories note, Egress secrets link and CLI command', async () => {
    const locator = await shown('qits', 'acme');
    await expect
      .element(locator.getByRole('link', { name: 'Create the prefilled token on GitHub' }))
      .toBeVisible();
    await expect
      .element(locator.getByRole('link', { name: 'Open in Egress secrets' }))
      .toBeVisible();
    await expect.element(locator).toMatchTextContent('All repositories');
    await expect
      .element(locator)
      .toMatchTextContent('qits egress secrets set GITHUB_BACKUP --project qits');
    await commands.parkPointer();
    await expect.element(locator).toMatchScreenshot('with-organisation', { kind: 'DATA' });
  });

  it('open-backup-token-secret secret: Open in Egress secrets navigates to the secret anchor', async () => {
    const locator = await shown('qits', 'acme');
    await userEvent.click(locator.getByRole('link', { name: 'Open in Egress secrets' }));
    await settle();
    expect(TestBed.inject(Router).url).toBe('/system/egress/secrets#PROJECT_QITS_GITHUB_BACKUP');
    expect(fired()).toEqual(['open-backup-token-secret:secret']);
  });
});
