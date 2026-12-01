export interface StudentAcademics {
  stream: string;
  year: number;
  batch: string;
}

export interface RuleCriteria {
  stream: string | null;
  year: number | null;
  batch: string | null;
}

/**
 * A hostel with no rules is open to every student of its gender. With rules, the student
 * must match at least one rule; within a rule, a null field matches anything.
 */
export function matchesRules(student: StudentAcademics, rules: RuleCriteria[]): boolean {
  if (rules.length === 0) return true;
  return rules.some(
    (r) =>
      (r.stream === null || r.stream === student.stream) &&
      (r.year === null || r.year === student.year) &&
      (r.batch === null || r.batch === student.batch),
  );
}
