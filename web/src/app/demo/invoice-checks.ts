// Used only by the public demo, which has no server. The API is the source of truth.
// Both run the same cases from testing/check-cases.json, but these cover checkInvoice only.
// The field limits and the cleaning are a copy of the API's rules: change them together.
import { InvoiceFields, Problem, ProblemLevel } from '../core/models';

export function checkInvoice(
  fields: InvoiceFields,
  context: { supplierKnown: boolean; duplicateExists: boolean; duplicateOfApproved: boolean },
): Problem[] {
  const problems: Problem[] = [];
  checkRequired(fields, problems);
  checkTotals(fields, problems);
  checkLineProducts(fields, problems);
  checkSupplier(fields, context, problems);
  return problems;
}

function checkRequired(fields: InvoiceFields, problems: Problem[]): void {
  const require = (present: boolean, field: string, title: string, message: string) => {
    if (!present) {
      problems.push({ code: 'missingField', field, level: 'blocking', title, message, sum: null });
    }
  };
  const onPdf = (what: string) => `Type in the ${what} shown on the PDF.`;

  require(hasText(fields.supplierName), 'supplierName', 'Supplier is missing', onPdf('supplier'));
  require(hasText(fields.invoiceNumber), 'invoiceNumber', 'Invoice number is missing', onPdf(
    'number',
  ));
  require(fields.invoiceDate !== null, 'invoiceDate', 'Invoice date is missing', onPdf('date'));
  require(hasText(fields.currency), 'currency', 'Currency is missing', onPdf('currency'));
  require(fields.total !== null, 'total', 'Total is missing', onPdf('total'));
  require(fields.lines.length > 0, 'lines', 'Lines are missing', 'Add at least one line.');

  fields.lines.forEach((line, i) => {
    const start = `Line ${i + 1}`;
    require(hasText(
      line.description,
    ), `lines[${i}].description`, `${start}: description is missing`, onPdf('description'));
    require(line.amount !== null, `lines[${i}].amount`, `${start}: amount is missing`, onPdf(
      'amount',
    ));
  });
}

// The line amounts may be prices without tax (the usual way) or prices that already include it.
function checkTotals(fields: InvoiceFields, problems: Problem[]): void {
  // Without every line amount there is no sum to compare with.
  if (fields.lines.length === 0 || fields.lines.some((line) => line.amount === null)) {
    return;
  }

  const sum = fields.lines.reduce((total, line) => total + line.amount!, 0);
  const { subtotal, tax, total } = fields;
  const linesMatchSubtotal = subtotal === null || matches(sum, subtotal);
  const linesProblem = linesMatchSubtotal
    ? null
    : mismatch(
        'totalsMismatch',
        'subtotal',
        'blocking',
        "Subtotal doesn't add up",
        'Lines add up to',
        sum,
        'subtotal',
        subtotal,
      );

  if (total === null) {
    if (linesProblem) {
      problems.push(linesProblem);
    }
    return;
  }

  const expected = (subtotal ?? sum) + (tax ?? 0);
  const totalMatches = matches(expected, total);
  if (linesMatchSubtotal && totalMatches) {
    return;
  }

  if (
    tax !== null &&
    tax !== 0 &&
    matches(sum, total) &&
    (subtotal === null || matches(subtotal + tax, total))
  ) {
    problems.push({
      code: 'taxIncluded',
      field: 'tax',
      level: 'note',
      title: 'Prices include tax',
      message: `The line amounts already include the tax of ${money(tax)}.`,
      sum: null,
    });
    return;
  }

  if (linesProblem) {
    problems.push(linesProblem);
  }

  if (!totalMatches) {
    const start = subtotal === null ? 'Lines plus tax come to' : 'Subtotal plus tax is';
    problems.push(
      mismatch(
        'totalsMismatch',
        'total',
        'blocking',
        "Total doesn't add up",
        start,
        expected,
        'total',
        total,
      ),
    );
  }
}

function checkLineProducts(fields: InvoiceFields, problems: Problem[]): void {
  fields.lines.forEach(({ quantity, unitPrice, amount }, i) => {
    if (quantity === null || unitPrice === null || amount === null) {
      return;
    }

    const product = quantity * unitPrice;
    if (!productMatches(product, amount)) {
      problems.push(
        mismatch(
          'lineMismatch',
          `lines[${i}].amount`,
          'warning',
          `Line ${i + 1} doesn't add up`,
          'Quantity × unit price is',
          product,
          'amount',
          amount,
        ),
      );
    }
  });
}

function checkSupplier(
  fields: InvoiceFields,
  context: { supplierKnown: boolean; duplicateExists: boolean; duplicateOfApproved: boolean },
  problems: Problem[],
): void {
  if (!hasText(fields.supplierName)) {
    return;
  }

  if (context.duplicateExists && hasText(fields.invoiceNumber)) {
    const message = context.duplicateOfApproved
      ? 'An approved invoice from this supplier already has this number.'
      : 'Another invoice from this supplier already has this number.';
    problems.push({
      code: 'duplicateInvoice',
      field: 'invoiceNumber',
      level: 'warning',
      title: 'Possible duplicate',
      message,
      sum: null,
    });
  }

  if (!context.supplierKnown) {
    problems.push({
      code: 'unknownSupplier',
      field: 'supplierName',
      level: 'note',
      title: 'New supplier',
      message: 'No approved invoice from it yet.',
      sum: null,
    });
  }
}

/**
 * @param start How the message starts, up to the expected amount.
 * @param statedBy The name of the amount on the invoice that says something else.
 */
function mismatch(
  code: 'totalsMismatch' | 'lineMismatch',
  field: string,
  level: ProblemLevel,
  title: string,
  start: string,
  expected: number,
  statedBy: string,
  stated: number,
): Problem {
  // The difference is that of the amounts as they are shown.
  const sum = {
    expected: roundHalfAway(expected, 2),
    stated: roundHalfAway(stated, 2),
    difference: Math.abs(cents(expected) - cents(stated)) / 100,
  };
  const message = `${start} ${money(expected)}, but the ${statedBy} says ${money(stated)}.`;
  return { code, field, level, title, message, sum };
}

function hasText(value: string | null): boolean {
  return !!value?.trim();
}

// Money amounts have at most two decimals, so they are compared in whole cents.
function matches(a: number, b: number): boolean {
  return Math.abs(cents(a) - cents(b)) <= 1;
}

// A product can have more decimals and is not rounded first. The allowance, which grows with the
// amount, covers what binary fractions add to a difference of exactly 0.01.
function productMatches(product: number, amount: number): boolean {
  const allowance = 1e-9 + Math.abs(amount) * Number.EPSILON * 4;
  return Math.abs(product - amount) <= 0.01 + allowance;
}

const moneyFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function money(value: number): string {
  return moneyFormat.format(roundHalfAway(value, 2));
}

/** The amount, rounded as it is shown, in whole cents. */
function cents(value: number): number {
  return Math.round(roundHalfAway(value, 2) * 100);
}

const moneyMax = 999_999_999.99;
const quantityMax = 999_999.9999;

/** What the API refuses to save: the first message of each field, or null when there is nothing. */
export function fieldErrors(fields: InvoiceFields): Record<string, string> | null {
  const errors: Record<string, string> = {};
  const checkText = (field: string, value: string | null, max: number) => {
    if (value !== null && value.length > max) {
      errors[field] = `Use at most ${max} characters.`;
    }
  };
  const checkNumber = (field: string, value: number | null, max: number) => {
    if (value !== null && Math.abs(value) > max) {
      errors[field] = 'The number is too large.';
    }
  };

  checkText('supplierName', fields.supplierName, 200);
  checkText('invoiceNumber', fields.invoiceNumber, 100);
  if (fields.currency && !/^[A-Za-z]{3}$/.test(fields.currency)) {
    errors['currency'] = 'Use a three-letter currency code.';
  }
  if (fields.lines.length > 200) {
    errors['lines'] = 'An invoice can have at most 200 lines.';
  }
  fields.lines.forEach((line, i) => {
    checkText(`lines[${i}].description`, line.description, 500);
    checkNumber(`lines[${i}].quantity`, line.quantity, quantityMax);
    checkNumber(`lines[${i}].unitPrice`, line.unitPrice, moneyMax);
    checkNumber(`lines[${i}].amount`, line.amount, moneyMax);
  });
  checkNumber('subtotal', fields.subtotal, moneyMax);
  checkNumber('tax', fields.tax, moneyMax);
  checkNumber('total', fields.total, moneyMax);

  // The API looks at the dates only when it can read everything else.
  if (Object.keys(errors).length === 0) {
    for (const field of ['invoiceDate', 'dueDate'] as const) {
      const date = fields[field];
      if (date !== null && (date < '2000-01-01' || date > '2100-12-31')) {
        errors[field] = 'The date must be between 2000-01-01 and 2100-12-31.';
      }
    }
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

/** The fields as the API stores them: texts on one line, money with two decimals. */
export function cleanFields(fields: InvoiceFields): InvoiceFields {
  return {
    supplierName: tidy(fields.supplierName),
    invoiceNumber: tidy(fields.invoiceNumber),
    invoiceDate: fields.invoiceDate,
    dueDate: fields.dueDate,
    currency: fields.currency?.toUpperCase() || null,
    lines: fields.lines.map((line) => ({
      description: tidy(line.description),
      quantity: round(line.quantity, 4),
      unitPrice: round(line.unitPrice, 4),
      amount: round(line.amount, 2),
    })),
    subtotal: round(fields.subtotal, 2),
    tax: round(fields.tax, 2),
    total: round(fields.total, 2),
  };
}

/** Turns each run of white space into one space, drops invisible characters and trims. Null when nothing is left. */
export function tidy(value: string | null): string | null {
  const text = (value ?? '')
    .replace(/(?!\p{White_Space})[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\p{White_Space}+/gu, ' ')
    .replace(/^ | $/g, '');
  return text || null;
}

function round(value: number | null, places: number): number | null {
  return value === null ? null : roundHalfAway(value, places);
}

// Half away from zero, as the API does it. Fifteen digits turn 100.49999999999999 (1.005 in
// cents) back into 100.5 before it is rounded.
function roundHalfAway(value: number, places: number): number {
  const units = Math.round(Number((Math.abs(value) * 10 ** places).toPrecision(15)));
  return value < 0 && units > 0 ? -units / 10 ** places : units / 10 ** places;
}
