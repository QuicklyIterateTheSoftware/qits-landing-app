import { TestBed } from '@angular/core/testing';
import type { ShadowPair } from '$core/release/shadow-release.consumes';
import { pairOf } from '$core/release/shadow-release';
import {
  JAVA_REQUEST_ID,
  releaseGoldenMasters as masters,
} from '../../../../testing/golden-masters';
import { ShadowChip } from './shadow-chip';

const pairIn = (state: string) =>
  pairOf(masters.body<{ pairs: ShadowPair[] }>(state, 'listShadowPairs').pairs, JAVA_REQUEST_ID);

describe('ShadowChip', () => {
  function render(pair: ShadowPair | undefined, loaded: boolean) {
    const fixture = TestBed.createComponent(ShadowChip);
    fixture.componentRef.setInput('pair', pair);
    fixture.componentRef.setInput('loaded', loaded);
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('[data-testid="shadow-chip"]');
  }

  it('shows nothing until the pairs are read', () => {
    expect(render(pairIn('a mirrored release request with a green build'), false)).toBeNull();
  });

  it('says a request the run does not mirror is not mirrored', () => {
    const chip = render(undefined, true);
    expect(chip?.textContent?.trim()).toBe('new: not mirrored');
    expect(chip?.getAttribute('title')).toBe(
      'The new release service has no mirror of this request.',
    );
  });

  it('names the mirror and its verdict, toned, with the comparison in its tooltip', () => {
    const chip = render(pairIn('a mirrored release request whose build failed'), true);
    expect(chip?.textContent?.trim()).toBe('new: csa-rr-1: red');
    expect(chip?.className).toContain('bg-danger-soft');
    expect(chip?.getAttribute('title')).toContain('The verdicts differ.');
  });

  it('gives the reason a request could not be mirrored', () => {
    const chip = render(pairIn('a release request the shadow run could not mirror'), true);
    expect(chip?.textContent?.trim()).toBe('new: not mirrored');
    expect(chip?.getAttribute('title')).toContain('has no short slug yet');
  });
});
