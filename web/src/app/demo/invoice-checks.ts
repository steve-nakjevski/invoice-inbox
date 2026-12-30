// Used only by the public demo, which has no server. The API is the source of truth; both run the same cases from testing/check-cases.json.
import { InvoiceFields, Problem } from '../core/models';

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
  const require = (present: boolean, field: string, message: string) => {
    if (!present) {
      problems.push({ code: 'missingField', field, message, blocksApproval: true });
    }
  };

  require(hasText(fields.supplierName), 'supplierName', 'Supplier is missing.');
  require(hasText(fields.invoiceNumber), 'invoiceNumber', 'Invoice number is missing.');
  require(fields.invoiceDate !== null, 'invoiceDate', 'Invoice date is missing.');
  require(hasText(fields.currency), 'currency', 'Currency is missing.');
  require(fields.total !== null, 'total', 'Total is missing.');
  require(fields.lines.length > 0, 'lines', 'Add at least one line.');

  fields.lines.forEach((line, i) => {
    const number = i + 1;
    require(hasText(
      line.description,
    ), `lines[${i}].description`, `Line ${number}: description is missing.`);
    require(line.amount !== null, `lines[${i}].amount`, `Line ${number}: amount is missing.`);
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
    : totalsMismatch(
        'subtotal',
        `Lines add up to ${money(sum)}, but the subtotal says ${money(subtotal)}.`,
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
      message: `The line amounts already include the tax of ${money(tax)}.`,
      blocksApproval: false,
    });
    return;
  }

  if (linesProblem) {
    problems.push(linesProblem);
  }

  if (!totalMatches) {
    const start = subtotal === null ? 'Lines plus tax come to' : 'Subtotal plus tax is';
    problems.push(
      totalsMismatch('total', `${start} ${money(expected)}, but the total says ${money(total)}.`),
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
      problems.push({
        code: 'lineMismatch',
        field: `lines[${i}].amount`,
        message: `Line ${i + 1}: quantity × unit price is ${money(product)}, but the amount says ${money(amount)}.`,
        blocksApproval: false,
      });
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
      ? 'An approved invoice from this supplier already has this number. Approving this one needs a second confirmation.'
      : 'Another invoice from this supplier already has this number.';
    problems.push({
      code: 'duplicateInvoice',
      field: 'invoiceNumber',
      message,
      blocksApproval: false,
    });
  }

  if (!context.supplierKnown) {
    problems.push({
      code: 'unknownSupplier',
      field: 'supplierName',
      message: 'New supplier: no approved invoice from it yet.',
      blocksApproval: false,
    });
  }
}

function totalsMismatch(field: string, message: string): Problem {
  return { code: 'totalsMismatch', field, message, blocksApproval: true };
}

function hasText(value: string | null): boolean {
  return !!value?.trim();
}

// Money amounts have at most two decimals, so they are compared in whole cents.
function matches(a: number, b: number): boolean {
  return Math.abs(Math.round(a * 100) - Math.round(b * 100)) <= 1;
}

// A product can have more decimals and is not rounded first. The allowance, which grows with the
// amount, covers what binary fractions add to a difference of exactly 0.01.
function productMatches(product: number, amount: number): boolean {
  const allowance = 1e-9 + Math.abs(amount) * Number.EPSILON * 4;
  return Math.abs(product - amount) <= 0.01 + allowance;
}

// Half away from zero, as the API writes it. Fifteen digits turn 100.49999999999999 (1.005 in
// cents) back into 100.5 before it is rounded.
function money(value: number): string {
  const cents = Math.round(Number((Math.abs(value) * 100).toPrecision(15)));
  const sign = value < 0 && cents > 0 ? '-' : '';
  return sign + (cents / 100).toFixed(2);
}
