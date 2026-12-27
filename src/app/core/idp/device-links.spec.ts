import { deviceLinkOf, linkRefusal } from './device-links';

describe('device links', () => {
  const minted = {
    expiresAt: '2026-01-01T01:00:00Z',
    privateUrl: 'https://idp.qits.example.test/idp/join/#t=a',
    publicUrl: 'https://public.qits.example.test:8443/connect/?k=k#t=a',
    publicOpen: true,
  };

  it('shows the public link while the public page is open, else the private one', () => {
    expect(deviceLinkOf(minted)).toEqual({
      url: minted.publicUrl,
      public: true,
      expiresAt: minted.expiresAt,
    });
    expect(deviceLinkOf({ ...minted, publicOpen: false })).toMatchObject({
      url: minted.privateUrl,
      public: false,
    });
    expect(deviceLinkOf({ ...minted, publicUrl: null })).toMatchObject({ public: false });
    expect(deviceLinkOf(undefined)).toBeNull();
  });

  it('says a refusal in the idp’s words, or by its status', () => {
    expect(linkRefusal({ error: 'conflict', error_description: 'use one' }, 409)).toBe('use one');
    expect(linkRefusal(undefined, 401)).toContain('Sign in again');
    expect(linkRefusal(null, 500)).toBe('The link was refused (500).');
    expect(linkRefusal(undefined, undefined)).toBe('The idp could not be reached.');
  });
});
