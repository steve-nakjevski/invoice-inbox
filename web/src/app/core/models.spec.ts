import { Problem, ProblemLevel, worstLevel, worstProblem } from './models';

const problem = (level: ProblemLevel, title = 'A title'): Problem => ({
  code: 'missingField',
  field: null,
  level,
  title,
  message: 'A message.',
  sum: null,
});

describe('worstLevel', () => {
  it.each<[ProblemLevel[], ProblemLevel | null]>([
    [[], null],
    [['note'], 'note'],
    [['note', 'warning'], 'warning'],
    [['warning', 'note', 'blocking', 'warning'], 'blocking'],
  ])('of %j is %s', (levels, expected) => {
    expect(worstLevel(levels.map((level) => problem(level)))).toBe(expected);
  });
});

describe('worstProblem', () => {
  it('is nothing without a problem or with notes only', () => {
    expect(worstProblem([])).toBeNull();
    expect(worstProblem([problem('note')])).toBeNull();
  });

  it('is the first one of the most serious level', () => {
    const problems = [
      problem('note', 'Note'),
      problem('warning', 'Warning'),
      problem('blocking', 'First'),
      problem('blocking', 'Second'),
    ];

    expect(worstProblem(problems)?.title).toBe('First');
    expect(worstProblem(problems.slice(0, 2))?.title).toBe('Warning');
  });
});
