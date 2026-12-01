import { compatibility, LifestyleInput, matchBand, roomCompatibility } from '@haas/shared';

const p = (answers: LifestyleInput['answers'], extra: Partial<LifestyleInput> = {}): LifestyleInput => ({ answers, dealbreakers: [], languages: [], ...extra });
const earlyBird = p({ sleep: 'before_10', wake: 'before_6', lights: 'dark', noise: 'quiet', tidy: 'very', guests: 'rarely' });
const nightOwl = p({ sleep: 'after_12', wake: 'after_8', lights: 'dim', noise: 'loud', tidy: 'relaxed', guests: 'often' });

describe('roommate compatibility', () => {
  it('identical answers are a 100% match with reasons, strongest topics first', () => {
    const c = compatibility(earlyBird, earlyBird);
    expect(c).toEqual({ score: 100, notAMatch: false, reasons: ['Same bedtime', 'Same lights at night'] });
  });

  it('opposite lifestyles score low and name the biggest difference', () => {
    const c = compatibility(earlyBird, nightOwl);
    expect(c.score).toBeLessThan(20);
    expect(c.reasons).toEqual(['Different bedtime']);
    expect(matchBand(c.score, c.notAMatch)).toBe('poor');
  });

  it('is symmetric, and a close answer scores in between', () => {
    const near = p({ ...earlyBird.answers, sleep: '10_12' });
    expect(compatibility(earlyBird, near).score).toBe(compatibility(near, earlyBird).score);
    const s = compatibility(earlyBird, near).score!;
    expect(s).toBeGreaterThan(80);
    expect(s).toBeLessThan(100);
  });

  it('"doesn\'t matter" counts as a match', () => {
    expect(compatibility(p({ lights: 'dark' }), p({ lights: 'any' })).score).toBe(100);
  });

  it('a broken must-have makes it "not a match", whoever set it', () => {
    const strict = p({ lights: 'dark', sleep: 'before_10' }, { dealbreakers: ['lights'] });
    const c = compatibility(strict, p({ lights: 'dim', sleep: 'before_10' }));
    expect(c).toEqual({ score: 0, notAMatch: true, reasons: ['Different lights at night, a must-have for one of you'] });
    expect(compatibility(p({ lights: 'dim' }), strict).notAMatch).toBe(true);
    expect(compatibility(strict, p({ lights: 'any' })).notAMatch).toBe(false); // the other doesn't mind
  });

  it('only compares questions both answered; nothing in common gives no score', () => {
    expect(compatibility(p({ sleep: 'before_10' }), p({ food: 'yes' }))).toEqual({ score: null, notAMatch: false, reasons: [] });
  });

  it('a shared language adds a small bonus, capped at 100', () => {
    const a = p({ sleep: '10_12', noise: 'some' }, { languages: ['Hindi', 'Tamil'] });
    const b = p({ sleep: 'before_10', noise: 'some' }, { languages: ['Tamil'] });
    expect(compatibility(a, b).score).toBe(compatibility({ ...a, languages: [] }, b).score! + 5);
    expect(compatibility(a, a).score).toBe(100);
    expect(compatibility(a, b).reasons).toContain('A language in common');
  });

  it('a room is averaged over its occupants, and ruled out by any one of them', () => {
    const r = roomCompatibility(earlyBird, [earlyBird, p({ ...earlyBird.answers, sleep: '10_12' })]);
    expect(r.score).toBeGreaterThan(90);
    expect(roomCompatibility(earlyBird, [earlyBird, p({ lights: 'dim' }, { dealbreakers: ['lights'] })]).notAMatch).toBe(true);
    expect(roomCompatibility(earlyBird, []).score).toBeNull();
  });
});
