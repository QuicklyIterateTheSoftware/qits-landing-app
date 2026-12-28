import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { QITS_DOMAIN_EVENTS } from '@qits/angular';
import { EMPTY } from 'rxjs';
import { client } from '../../../api/githost/client.gen';
import { provideHeyApiClient } from '../../../api/githost/client/client.gen';
import { githostGoldenMaster } from '../../../../testing/golden-masters';
import { BackupAddressPanel } from './backup-address';

const URL = '/githost/api/projects/contract/backup-address';
const ADDRESS = 'https://forge.example.test/contract/contract-contract.git';
const CAN_GET = 'a project whose wrapper can get a copy';
const GETS = 'a project whose wrapper gets its copy';
const HAS = 'a project whose wrapper has a copy';
const LOSES = 'a project whose wrapper loses its copy';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('BackupAddressPanel', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(client),
        { provide: QITS_DOMAIN_EVENTS, useValue: { on: () => EMPTY } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function render(state: string) {
    const fixture = TestBed.createComponent(BackupAddressPanel);
    fixture.componentRef.setInput('project', 'contract');
    const element = fixture.nativeElement as HTMLElement;
    const refresh = async () => {
      fixture.detectChanges();
      await settle();
      TestBed.tick();
      await settle();
      fixture.detectChanges();
    };
    const type = async (name: string, value: string) => {
      const input = element.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await refresh();
    };
    const button = (label: string) =>
      Array.from(element.querySelectorAll('button')).find((b) =>
        b.textContent?.trim().startsWith(label),
      );
    const press = async (label: string) => {
      button(label)!.click();
      await refresh();
    };
    const read = async (of: string) => {
      http.expectOne({ url: URL, method: 'GET' }).flush(body(of, 'getProjectBackupAddress'));
      await refresh();
    };
    const text = (selector: string) =>
      element.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    await refresh();
    await read(state);
    return { refresh, type, button, press, read, text };
  }

  const body = (state: string, operation: string) => githostGoldenMaster(state, operation);

  it('lists what is copied before it sets the address, then sets it and reads it again', async () => {
    const { refresh, type, button, press, read, text } = await render(CAN_GET);
    expect(text('[data-backup-address]')).toBe('The project is copied nowhere.');
    expect(button('Stop the copies')).toBeUndefined();
    await type('backup-url', ` ${ADDRESS} `);
    expect(button('Check')!.disabled).toBe(true); // no reason yet
    await type('backup-reason', 'a copy outside');
    await press('Check');

    const preview = http.expectOne({ url: URL, method: 'PUT' });
    expect(preview.request.body).toEqual({
      backupUrl: ADDRESS,
      reason: 'a copy outside',
      confirm: false,
    });
    preview.flush(body(CAN_GET, 'setProjectBackupAddress'));
    await refresh();
    const plan = text('[data-backup-plan]');
    expect(plan).toContain('Nothing is copied yet. This publishes 2 repositories of the project:');
    expect(plan).toContain(`contract-contract copied to ${ADDRESS}`);
    expect(plan).toContain('qits-release-service not copied');
    expect(plan).toContain('shares no history with ours');

    await press('Set it and copy 2 repositories');
    const set = http.expectOne({ url: URL, method: 'PUT' });
    expect(set.request.body).toEqual({
      backupUrl: ADDRESS,
      reason: 'a copy outside',
      confirm: true,
    });
    set.flush(body(GETS, 'setProjectBackupAddress'));
    await refresh();
    await read(HAS);
    expect(text('[data-backup-done]')).toBe(
      'The address is set, and a first backup of 2 repositories is queued. Not copied: qits-release-service.',
    );
    expect(text('[data-backup-address]')).toBe(`The project is copied to ${ADDRESS}.`);
    expect(text('ul[aria-labelledby="backup-changes"]')).toContain(
      `contract-contract: copied to ${ADDRESS}`,
    );
  });

  it('confirms only what was listed: an edit or Cancel drops the list', async () => {
    const { refresh, type, press, text } = await render(CAN_GET);
    const list = async () => {
      await type('backup-url', ADDRESS);
      await type('backup-reason', 'a copy outside');
      await press('Check');
      http.expectOne({ url: URL, method: 'PUT' }).flush(body(CAN_GET, 'setProjectBackupAddress'));
      await refresh();
      expect(text('[data-backup-plan]')).not.toBe('');
    };
    await list();
    await type('backup-url', `${ADDRESS}x`);
    expect(text('[data-backup-plan]')).toBe('');
    await list();
    await press('Cancel');
    expect(text('[data-backup-plan]')).toBe('');
  });

  it('ends the copies after a second press', async () => {
    const { refresh, type, button, press, read, text } = await render(HAS);
    expect(button('Stop the copies')!.disabled).toBe(true);
    await type('backup-reason', 'the organisation closes');
    await press('Stop the copies');
    const preview = http.expectOne({ url: URL, method: 'DELETE' });
    expect(preview.request.body).toEqual({ reason: 'the organisation closes', confirm: false });
    preview.flush(body(HAS, 'removeProjectBackupAddress'));
    await refresh();
    expect(text('[data-backup-plan]')).toContain('This ends the copies of 2 repositories');
    expect(text('[data-backup-plan]')).toContain(`no longer copied to ${ADDRESS}`);
    await press('Confirm: stop the copies');
    const removed = http.expectOne({ url: URL, method: 'DELETE' });
    expect(removed.request.body).toEqual({ reason: 'the organisation closes', confirm: true });
    removed.flush(body(LOSES, 'removeProjectBackupAddress'));
    await refresh();
    await read(CAN_GET);
    expect(text('[data-backup-done]')).toBe(
      'The copies of 2 repositories ended. What is on the forge stays.',
    );
  });

  it.each([
    [
      409,
      { error: 'backup-sign-in-needed', detail: 'The forge refuses it.' },
      'The forge refuses it.',
    ],
    [403, null, 'You may not decide this: an admin, an admin agent or the delivery desk does.'],
    [500, null, 'The git host refused it (500).'],
  ])('says why the git host refused (%i)', async (status, answer, sentence) => {
    const { refresh, type, press, text } = await render(CAN_GET);
    await type('backup-url', ADDRESS);
    await type('backup-reason', 'a copy outside');
    await press('Check');
    http.expectOne({ url: URL, method: 'PUT' }).flush(answer, { status, statusText: 'Refused' });
    await refresh();
    expect(text('[role="alert"]')).toBe(sentence);
    expect(text('[data-backup-plan]')).toBe('');
  });
});
