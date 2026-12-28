import { client as idpClient } from '../../api/idp/client.gen';
import { provideHeyApiClient } from '../../api/idp/client/client.gen';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { adhocAgent, provideSignedInAs, SOMEBODY, SUBJECTS_URL } from '../../../testing/adhoc';
import { ANOTHER_PERSON } from '$core/idp/people';
import { AdhocLeaders } from './adhoc-leaders';

const settle = () => new Promise((resolve) => setTimeout(resolve));
const mine = adhocAgent();
const theirs = adhocAgent({ leader: SOMEBODY });

describe('AdhocLeaders', () => {
  let http: HttpTestingController;

  function leaders(signIn = provideSignedInAs()) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideHeyApiClient(idpClient),
        ...signIn,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(AdhocLeaders);
  }

  async function wanted(service: AdhocLeaders, ...shown: object[]) {
    service.want(shown);
    TestBed.tick();
    await settle();
  }

  afterEach(() => http.verify());

  it('calls the signed-in leader "you", and asks nothing for them or for other agents', async () => {
    const service = leaders();
    await wanted(service, mine, { entityId: 'qits-1' });
    expect(service.who(mine)).toBe('you');
    expect(service.leads(mine)).toBe(true);
    expect(service.opens(mine)).toBe(true);
    expect(service.opens({})).toBe(true);
  });

  it('names somebody else by username, never by subject', async () => {
    const service = leaders();
    await wanted(service, theirs);
    expect(service.who(theirs)).toBe(ANOTHER_PERSON);
    http.expectOne(SUBJECTS_URL).flush([{ subject: SOMEBODY, username: 'alex' }]);
    await settle();
    expect(service.who(theirs)).toBe('alex');
    expect(service.who(adhocAgent({ leader: 'gone' }))).toBe(ANOTHER_PERSON);
    expect(service.opens(theirs)).toBe(false);
  });

  it('keeps the neutral words where the names are refused', async () => {
    const service = leaders();
    await wanted(service, theirs);
    http
      .expectOne(SUBJECTS_URL)
      .flush({ error: 'access_denied' }, { status: 403, statusText: 'Forbidden' });
    await settle();
    expect(service.who(theirs)).toBe(ANOTHER_PERSON);
  });

  it('leads nothing with nobody signed in', () => {
    const service = leaders([]);
    expect(service.leads(mine)).toBe(false);
    expect(service.leads(adhocAgent({ leader: undefined }))).toBe(false);
  });
});
