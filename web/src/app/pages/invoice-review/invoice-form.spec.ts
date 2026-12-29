import { anInvoice } from '../../../testing/fake-invoice-store';
import { controlAt, fieldsOf, invoiceForm, lineForm, refusalOf, refuse } from './invoice-form';

describe('invoiceForm', () => {
  const likeThis = 'Write the number like 1250.50.';
  const tooLarge = 'The number is too large.';
  const wrongDate = 'The date must be between 2000-01-01 and 2100-12-31.';

  function refused(field: string, typed: string): string | null {
    const control = controlAt(invoiceForm(anInvoice()), field)!;
    control.setValue(typed);
    return refusalOf(control);
  }

  it.each([
    ['total', '', null],
    ['total', '0', null],
    ['total', '-12.5', null],
    ['total', '999999999.99', null],
    ['total', '1000000000', tooLarge],
    ['total', '1250,50', likeThis],
    ['total', '1,250.00', likeThis],
    ['total', '1.005', likeThis],
    ['total', '1.', likeThis],
    ['total', '.5', likeThis],
    ['total', '1e3', likeThis],
    ['total', '1250.50 ', null],
    ['total', '\u00a01250.50\u00a0', null],
    ['total', '  ', null],
    ['total', '1 250.50', likeThis],
    ['total', '1\u00a0250.50', likeThis],
    ['total', ' 1000000000 ', tooLarge],
    ['total', '--5', likeThis],
    ['lines[0].amount', '0.123', likeThis],
    ['lines[0].quantity', '0.1234', null],
    ['lines[0].quantity', '0.12345', likeThis],
    ['lines[0].quantity', '1000000', tooLarge],
    ['lines[0].unitPrice', '0.1234', null],
    ['invoiceDate', '2026-12-22', null],
    ['invoiceDate', '1999-12-31', wrongDate],
    ['dueDate', '2101-01-01', wrongDate],
    ['dueDate', '020260-12-22', wrongDate],
    ['currency', ' eur ', null],
    ['currency', 'EURO', 'Use a three-letter currency code.'],
    ['supplierName', 'x'.repeat(200), null],
    ['supplierName', 'x'.repeat(201), 'Use at most 200 characters.'],
    ['invoiceNumber', 'x'.repeat(101), 'Use at most 100 characters.'],
    ['lines[0].description', 'x'.repeat(501), 'Use at most 500 characters.'],
  ])('%s "%s" → %s', (field, typed, expected) => {
    expect(refused(field, typed)).toBe(expected);
  });

  it('takes at most 200 lines', () => {
    const { lines } = invoiceForm().controls;
    for (let i = 0; i < 200; i++) {
      lines.push(lineForm());
    }
    expect(refusalOf(lines)).toBeNull();
    lines.push(lineForm());
    expect(refusalOf(lines)).toBe('An invoice can have at most 200 lines.');
  });

  it('gives back the values it was filled with', () => {
    const { supplierName, invoiceNumber, invoiceDate, dueDate, currency } = anInvoice();
    const { lines, subtotal, tax, total } = anInvoice();
    const fields = { supplierName, invoiceNumber, invoiceDate, dueDate, currency };
    expect(fieldsOf(invoiceForm(anInvoice()))).toEqual({ ...fields, lines, subtotal, tax, total });
  });

  it('takes a number without the spaces around it', () => {
    const form = invoiceForm();
    form.controls.subtotal.setValue('1250.50 ');
    form.controls.total.setValue('\u00a01250.50\u00a0');
    expect(fieldsOf(form)).toMatchObject({ subtotal: 1250.5, total: 1250.5 });
  });

  it('counts empty and blank as no value', () => {
    const form = invoiceForm();
    form.controls.supplierName.setValue('  ');
    form.controls.tax.setValue(' \u00a0');
    form.controls.lines.push(lineForm());
    expect(fieldsOf(form)).toEqual({
      supplierName: null,
      invoiceNumber: null,
      invoiceDate: null,
      dueDate: null,
      currency: null,
      lines: [{ description: null, quantity: null, unitPrice: null, amount: null }],
      subtotal: null,
      tax: null,
      total: null,
    });
  });

  it('forgets a refusal from the store when the value changes', () => {
    const { currency } = invoiceForm(anInvoice()).controls;
    refuse(currency, 'No.');
    expect(refusalOf(currency)).toBe('No.');
    currency.setValue('USD');
    expect(refusalOf(currency)).toBeNull();
  });
});
