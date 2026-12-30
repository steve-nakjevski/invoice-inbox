import { Problem, ProblemLevel, worstLevel } from './models';

describe('worstLevel', () => {
  const problem = (level: ProblemLevel): Problem => ({
    code: 'missingField',
    field: null,
    level,
    title: 'A title',
    message: 'A message.',
    sum: null,
  });

  it.each<[ProblemLevel[], ProblemLevel | null]>([
    [[], null],
    [['note'], 'note'],
    [['note', 'warning'], 'warning'],
    [['warning', 'note', 'blocking', 'warning'], 'blocking'],
  ])('of %j is %s', (levels, expected) => {
    expect(worstLevel(levels.map(problem))).toBe(expected);
  });
});
