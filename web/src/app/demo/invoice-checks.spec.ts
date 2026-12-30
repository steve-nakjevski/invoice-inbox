import cases from '../../testing/check-cases.json';
import { InvoiceFields, LineFields, Problem } from '../core/models';
import { checkInvoice } from './invoice-checks';

interface CheckCase {
  name: string;
  fields: InvoiceFields;
  context: Parameters<typeof checkInvoice>[1];
  expect: Problem[];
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
    expect(inAnyOrder(checkInvoice(fields, context))).toEqual(inAnyOrder(expected));
  });

  it.each([
    // 0.3333 × 3 is 0.9999, which is more than 0.01 away from 1.01 although both round near it.
    [3, 0.3333, 1.01, ['Line 1: quantity × unit price is 1.00, but the amount says 1.01.']],
    [3, 0.3333, 0.99, []],
    // Exactly 0.01 apart, but a little more as binary fractions.
    [1, 1.01, 1, []],
    [1, 999999999.98, 999999999.99, []],
    // 0.0101 apart: in whole cents this would pass.
    [1, 1.0101, 1, ['Line 1: quantity × unit price is 1.01, but the amount says 1.00.']],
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
  ])('writes %s × %s as %s', (quantity, unitPrice, written) => {
    expect(messages(invoice([{ quantity, unitPrice, amount: 50 }]))).toEqual([
      `Line 1: quantity × unit price is ${written}, but the amount says 50.00.`,
    ]);
  });

  it('adds up lines without binary leftovers', () => {
    const fields = invoice([{ amount: 0.1 }, { amount: 0.2 }, { amount: -0.3 }], {
      subtotal: 5,
      total: 5,
    });

    expect(messages(fields)).toEqual(['Lines add up to 0.00, but the subtotal says 5.00.']);
  });
});
