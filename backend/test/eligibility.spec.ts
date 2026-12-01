import { matchesRules } from '../src/hostels/eligibility';

const student = { stream: 'B.Tech CSE', year: 3, batch: '2023-2027' };
const rule = (r: Partial<{ stream: string; year: number; batch: string }>) => ({
  stream: r.stream ?? null,
  year: r.year ?? null,
  batch: r.batch ?? null,
});

describe('eligibility rule matching', () => {
  it('a hostel with no rules is open to everyone', () => {
    expect(matchesRules(student, [])).toBe(true);
  });

  it('a rule with all fields null matches anyone', () => {
    expect(matchesRules(student, [rule({})])).toBe(true);
  });

  it.each([
    [{ year: 3 }, true],
    [{ year: 4 }, false],
    [{ stream: 'B.Tech CSE' }, true],
    [{ stream: 'BBA' }, false],
    [{ batch: '2023-2027' }, true],
    [{ batch: '2024-2028' }, false],
    [{ stream: 'B.Tech CSE', year: 3 }, true],
    [{ stream: 'B.Tech CSE', year: 4 }, false], // every set field must match
  ])('single rule %j → %s', (r, expected) => {
    expect(matchesRules(student, [rule(r)])).toBe(expected);
  });

  it('matches if ANY rule matches', () => {
    expect(matchesRules(student, [rule({ year: 4 }), rule({ year: 3 })])).toBe(true);
    expect(matchesRules(student, [rule({ year: 4 }), rule({ stream: 'BBA' })])).toBe(false);
  });
});
