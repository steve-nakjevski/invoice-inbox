import { Problem, ProblemLevel } from '../../core/models';
import { findings, nextStep } from './next-step';

function problem(
  code: Problem['code'],
  field: string | null,
  level: ProblemLevel = 'blocking',
  title = 'Something is wrong',
): Problem {
  return { code, field, level, title, message: 'Look at the PDF.', sum: null };
}

const total = problem('totalsMismatch', 'total', 'blocking', "Total doesn't add up");
const number = problem('missingField', 'invoiceNumber', 'blocking', 'Invoice number is missing');
const line = problem('lineMismatch', 'lines[1].amount', 'warning', "Line 2 doesn't add up");
const duplicate = problem('duplicateInvoice', 'invoiceNumber', 'warning', 'Possible duplicate');
const newSupplier = problem('unknownSupplier', 'supplierName', 'note', 'New supplier');
const taxIncluded = problem('taxIncluded', 'tax', 'note', 'Prices include tax');

describe('nextStep', () => {
  it.each<[Problem['code'], string, string]>([
    ['totalsMismatch', 'total', 'Fix the total first'],
    ['totalsMismatch', 'subtotal', 'Fix the subtotal first'],
    ['missingField', 'supplierName', 'Add the supplier first'],
    ['missingField', 'invoiceNumber', 'Add the invoice number first'],
    ['missingField', 'invoiceDate', 'Add the invoice date first'],
    ['missingField', 'currency', 'Add the currency first'],
    ['missingField', 'total', 'Add the total first'],
    ['missingField', 'lines', 'Add a line first'],
    ['missingField', 'lines[0].description', 'Fix line 1 first'],
    ['missingField', 'lines[11].amount', 'Fix line 12 first'],
  ])('leads from a blocking %s of %s to it: "%s"', (code, field, text) => {
    expect(nextStep([problem(code, field)], false)).toEqual({ text, field, level: 'blocking' });
  });

  it.each<[Problem, string]>([
    [line, 'Check line 2'],
    [duplicate, 'Check for a duplicate'],
  ])('asks for a look when there are only warnings: $0.code', (warning, text) => {
    const { field } = warning;
    expect(nextStep([warning, newSupplier], false)).toEqual({ text, field, level: 'warning' });
  });

  it.each([[[]], [[total]], [[line]], [[newSupplier]]])(
    'asks to save first when something has changed, whatever was found before',
    (problems) => {
      expect(nextStep(problems, true)).toEqual({
        text: 'Save and check first',
        field: null,
        level: 'blocking',
      });
    },
  );

  it('takes what blocks before a warning, and otherwise the first one', () => {
    expect(nextStep([newSupplier, line, total, number], false)?.text).toBe('Fix the total first');
    expect(nextStep([number, total], false)?.text).toBe('Add the invoice number first');
    expect(nextStep([duplicate, line], false)?.text).toBe('Check for a duplicate');
  });

  it('has nothing to say without problems, or when there are only notes', () => {
    expect(nextStep([], false)).toBeNull();
    expect(nextStep([newSupplier, taxIncluded], false)).toBeNull();
  });

  // Nothing sends these today. Approve must not be off without a reason all the same.
  it.each<[Problem, string]>([
    [problem('duplicateInvoice', 'invoiceNumber'), 'Fix the invoice number first'],
    [problem('taxIncluded', 'dueDate'), 'Fix the due date first'],
    [problem('missingField', 'dueDate'), 'Add the due date first'],
    [problem('totalsMismatch', 'lines'), 'Fix the lines first'],
    [problem('lineMismatch', 'lines[2].quantity'), 'Fix line 3 first'],
    [problem('totalsMismatch', 'tax', 'warning'), 'Check the tax'],
    [problem('totalsMismatch', null), 'Something is wrong'],
    [problem('totalsMismatch', 'somethingElse', 'warning'), 'Something is wrong'],
  ])('finds words for any other problem: %#', (other, text) => {
    expect(nextStep([other], false)?.text).toBe(text);
  });
});

describe('findings', () => {
  it.each<[Problem[], string]>([
    [[], 'No problems found.'],
    [[newSupplier, taxIncluded], 'No problems found.'],
    [[total, newSupplier], "Total doesn't add up."],
    [[line, total], "Total doesn't add up. 1 more problem."],
    [[number, total, line, newSupplier], 'Invoice number is missing. 2 more problems.'],
  ])('says the most serious problem and how many more there are: %#', (problems, text) => {
    expect(findings(problems)).toBe(text);
  });
});
