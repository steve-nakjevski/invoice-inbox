import { Problem } from '../core/models';
import { titleAtLine } from './problem-note';

describe('titleAtLine', () => {
  const problem = (field: string | null, title: string): Problem => ({
    code: 'lineMismatch',
    field,
    level: 'warning',
    title,
    message: 'Look at the PDF.',
    sum: null,
  });

  it.each<[string | null, string, number | null, string]>([
    ['lines[1].amount', "Line 2 doesn't add up", 1, "Line 1 doesn't add up"],
    ['lines[1].amount', "Line 2 doesn't add up", 2, "Line 2 doesn't add up"],
    ['lines[1].description', 'Line 2: description is missing', 1, 'Line 1: description is missing'],
    ['lines[11].amount', 'Line 12: amount is missing', 9, 'Line 9: amount is missing'],
    // Only the number of its own line, and only at the start.
    ['lines[1].amount', "Line 20 doesn't add up", 1, "Line 20 doesn't add up"],
    ['lines[1].amount', "Line 3 doesn't add up", 1, "Line 3 doesn't add up"],
    [
      'lines[1].amount',
      "The amount of Line 2 doesn't add up",
      1,
      "The amount of Line 2 doesn't add up",
    ],
    ['lines[1].amount', 'Line 2 looks like Line 2', 1, 'Line 1 looks like Line 2'],
    ['total', "Total doesn't add up", null, "Total doesn't add up"],
    ['lines', 'Lines are missing', null, 'Lines are missing'],
    [null, 'Line 2 is odd', 1, 'Line 2 is odd'],
  ])('%s "%s" at line %s → "%s"', (field, title, line, expected) => {
    expect(titleAtLine(problem(field, title), line)).toBe(expected);
  });
});
