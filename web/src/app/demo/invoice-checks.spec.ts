import cases from '../../testing/check-cases.json';
import { InvoiceFields, LineFields, Problem } from '../core/models';
import { checkInvoice } from './invoice-checks';

interface CheckCase {
  name: string;
  fields: InvoiceFields;
  context: Parameters<typeof checkInvoice>[1];
  /** A problem about anything but amounts has no sum in the file. */
  expect: (Omit<Problem, 'sum'> & Partial<Pick<Problem, 'sum'>>)[];
}

const known = { supplierKnown: true, duplicateExists: false, duplicateOfApproved: false };

// The API's test compares the problems as a set, so the order does not matter here either.
function inAnyOrder(problems: Problem[]): Problem[] {
  const key = (problem: Problem) => `${problem.message}|${problem.field}`;
  return [...problems].sort((a, b) => key(a).localeCompare(key(b)));
}

function invoice(lines: Partial<LineFields>[], totals: Partial<InvoiceFields> = {}): InvoiceFields {
  return {
    supplierName: 'Blue Harbor Supplies',
    invoiceNumber: 'BH-1001',
    invoiceDate: '2026-11-02',
    dueDate: null,
    currency: 'EUR',
    lines: lines.map((line) => ({
      description: 'Copy paper',
      quantity: null,
      unitPrice: null,
      amount: 0,
      ...line,
    })),
    subtotal: null,
    tax: null,
    total: lines.reduce((sum, line) => sum + (line.amount ?? 0), 0),
    ...totals,
  };
}

function messages(fields: InvoiceFields): string[] {
  return checkInvoice(fields, known).map((problem) => problem.message);
}

describe('checkInvoice', () => {
  it.each(cases as CheckCase[])('$name', ({ fields, context, expect: expected }) => {
    const problems = expected.map((problem) => ({ sum: null, ...problem }));
    expect(inAnyOrder(checkInvoice(fields, context))).toEqual(inAnyOrder(problems));
  });

  it.each([
    // 0.3333 × 3 is 0.9999, which is more than 0.01 away from 1.01 although both round near it.
    [3, 0.3333, 1.01, ['Quantity × unit price is 1.00, but the amount says 1.01.']],
    [3, 0.3333, 0.99, []],
    // Exactly 0.01 apart, but a little more as binary fractions.
    [1, 1.01, 1, []],
    [1, 999999999.98, 999999999.99, []],
    // 0.0101 apart: in whole cents this would pass.
    [1, 1.0101, 1, ['Quantity × unit price is 1.01, but the amount says 1.00.']],
  ])('compares %s × %s unrounded with %s', (quantity, unitPrice, amount, expected) => {
    expect(messages(invoice([{ quantity, unitPrice, amount }]))).toEqual(expected);
  });

  it.each([
    [0.5, 2.01, '1.01'],
    [-0.5, 2.01, '-1.01'],
    [1, 2.675, '2.68'],
    [-1, 0.125, '-0.13'],
    [-1, 0.004, '0.00'],
    [0, -5, '0.00'],
    [1000, 1234.5, '1,234,500.00'],
    [-1, 1234.5, '-1,234.50'],
  ])('writes %s × %s as %s', (quantity, unitPrice, written) => {
    expect(messages(invoice([{ quantity, unitPrice, amount: 50 }]))).toEqual([
      `Quantity × unit price is ${written}, but the amount says 50.00.`,
    ]);
  });

  it('adds up lines without binary leftovers', () => {
    const fields = invoice([{ amount: 0.1 }, { amount: 0.2 }, { amount: -0.3 }], {
      subtotal: 5,
      total: 5,
    });

    expect(messages(fields)).toEqual(['Lines add up to 0.00, but the subtotal says 5.00.']);
  });

  it.each([
    // 100.10 - 99.98 is a little less than 0.12 as binary fractions.
    [[{ amount: 100.1 }], 99.98, { expected: 100.1, stated: 99.98, difference: 0.12 }],
    [[{ amount: 0.1 }, { amount: 0.2 }], 5, { expected: 0.3, stated: 5, difference: 4.7 }],
  ])('gives the sum of %j against %s in whole cents', (lines, subtotal, sum) => {
    const [problem] = checkInvoice(invoice(lines, { subtotal, total: subtotal }), known);
    expect(problem.sum).toEqual(sum);
  });

  it('rounds the two amounts before it takes the difference', () => {
    const [problem] = checkInvoice(invoice([{ quantity: 3, unitPrice: 0.3333, amount: 5 }]), known);
    expect(problem.sum).toEqual({ expected: 1, stated: 5, difference: 4 });
  });
});
