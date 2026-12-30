import { formatDate, formatNumber } from '@angular/common';
import { Signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormArray, FormControl, FormGroup, ValidatorFn } from '@angular/forms';
import { switchMap } from 'rxjs';
import { InvoiceFields, LineFields, Problem } from '../../core/models';

// Every field holds what the person typed, letter by letter. Only a save turns it into values.
type TextControls<T> = Record<keyof T, FormControl<string>>;

export type LineForm = FormGroup<TextControls<LineFields>>;
export type InvoiceForm = FormGroup<
  TextControls<Omit<InvoiceFields, 'lines'>> & { lines: FormArray<LineForm> }
>;

/** The problems of the last check, each at the field it is about. */
export type ProblemsByControl = ReadonlyMap<AbstractControl, readonly Problem[]>;

export const dateMin = '2000-01-01';
export const dateMax = '2100-12-31';

// The same limits as in the API, so that a field can say what is wrong before anything is sent.
const moneyMax = 999_999_999.99;
const quantityMax = 999_999.9999;
const linesMax = 200;

const emptyLine: LineFields = { description: null, quantity: null, unitPrice: null, amount: null };

const noValues: InvoiceFields = {
  supplierName: null,
  invoiceNumber: null,
  invoiceDate: null,
  dueDate: null,
  currency: null,
  lines: [],
  subtotal: null,
  tax: null,
  total: null,
};

export function invoiceForm(fields: InvoiceFields = noValues): InvoiceForm {
  return new FormGroup({
    supplierName: field(fields.supplierName, textUpTo(200)),
    invoiceNumber: field(fields.invoiceNumber, textUpTo(100)),
    invoiceDate: field(fields.invoiceDate, date),
    dueDate: field(fields.dueDate, date),
    currency: field(fields.currency, currency),
    lines: new FormArray(fields.lines.map(lineForm), tooManyLines),
    subtotal: field(money(fields.subtotal), numberLike(2, moneyMax)),
    tax: field(money(fields.tax), numberLike(2, moneyMax)),
    total: field(money(fields.total), numberLike(2, moneyMax)),
  });
}

export function lineForm(line: LineFields = emptyLine): LineForm {
  return new FormGroup({
    description: field(line.description, textUpTo(500)),
    quantity: field(line.quantity?.toString(), numberLike(4, quantityMax)),
    unitPrice: field(unitPrice(line.unitPrice), numberLike(4, moneyMax)),
    amount: field(money(line.amount), numberLike(2, moneyMax)),
  });
}

/** What to save. Only for a form without errors. */
export function fieldsOf(form: InvoiceForm): InvoiceFields {
  const typed = form.getRawValue();
  return {
    supplierName: text(typed.supplierName),
    invoiceNumber: text(typed.invoiceNumber),
    invoiceDate: text(typed.invoiceDate),
    dueDate: text(typed.dueDate),
    currency: text(typed.currency),
    lines: typed.lines.map((line) => ({
      description: text(line.description),
      quantity: number(line.quantity),
      unitPrice: number(line.unitPrice),
      amount: number(line.amount),
    })),
    subtotal: number(typed.subtotal),
    tax: number(typed.tax),
    total: number(typed.total),
  };
}

/** The part of the form that the API calls "total" or "lines[1].amount". Null when there is none. */
export function controlAt(form: InvoiceForm, field: string): AbstractControl | null {
  return form.get(field.replace(/\[(\d+)\]/g, '.$1'));
}

/**
 * Kept by control, not by name: "lines[1]" is another line as soon as the person removes the one above it.
 */
export function problemsByControl(form: InvoiceForm, problems: Problem[]): ProblemsByControl {
  const found = new Map<AbstractControl, Problem[]>();
  for (const problem of problems) {
    const control = problem.field === null ? null : controlAt(form, problem.field);
    if (control) {
      found.set(control, [...(found.get(control) ?? []), problem]);
    }
  }
  return found;
}

/** Marks a control. The mark goes away when its value changes or is checked again. */
export function refuse(control: AbstractControl, message: string): void {
  control.markAsTouched();
  control.setErrors(refusal(message));
}

/** Why the value of a control cannot be saved, ready to be shown. */
export function refusalOf(control: AbstractControl): string | null {
  return control.getError('refused');
}

/** Whether a field has a value that cannot be saved. The lines as a whole are no field. */
export function hasRefusedField(control: AbstractControl): boolean {
  return control instanceof FormGroup || control instanceof FormArray
    ? Object.values<AbstractControl>(control.controls).some(hasRefusedField)
    : control.invalid;
}

function refusal(message: string): { refused: string } {
  return { refused: message };
}

/** Is new each time the control changes: its value, its errors, or whether the person has been in it. */
export function changesOf(control: Signal<AbstractControl>): Signal<unknown> {
  return toSignal(toObservable(control).pipe(switchMap((current) => current.events)));
}

/** The invoice for reading only: the same form, filled with values the way people write them. */
export function shownForm(fields: InvoiceFields): InvoiceForm {
  const filled = invoiceForm();
  filled.setControl('lines', new FormArray(fields.lines.map(() => lineForm())));
  filled.setValue({
    supplierName: shown(fields.supplierName),
    invoiceNumber: shown(fields.invoiceNumber),
    invoiceDate: shownDate(fields.invoiceDate),
    dueDate: shownDate(fields.dueDate),
    currency: shown(fields.currency),
    lines: fields.lines.map((line) => ({
      description: shown(line.description),
      quantity: shownNumber(line.quantity, '1.0-4'),
      unitPrice: shownNumber(line.unitPrice, '1.2-4'),
      amount: shownNumber(line.amount, '1.2-2'),
    })),
    subtotal: shownNumber(fields.subtotal, '1.2-2'),
    tax: shownNumber(fields.tax, '1.2-2'),
    total: shownNumber(fields.total, '1.2-2'),
  });
  return filled;
}

export function hasValues(fields: InvoiceFields): boolean {
  const names = Object.keys(noValues) as (keyof InvoiceFields)[];
  return fields.lines.length > 0 || names.some((name) => name !== 'lines' && fields[name] !== null);
}

const shown = (value: string | null) => value ?? '–';
const shownDate = (value: string | null) =>
  value === null ? '–' : formatDate(value, 'd MMM yyyy', 'en-US');
const shownNumber = (value: number | null, digits: string) =>
  value === null ? '–' : formatNumber(value, 'en-US', digits);

function field(value: string | null | undefined, validator: ValidatorFn): FormControl<string> {
  return new FormControl(value ?? '', { nonNullable: true, validators: validator });
}

function money(value: number | null): string | undefined {
  return value?.toFixed(2);
}

/** Two decimals, or up to four when there are more. */
function unitPrice(value: number | null): string | undefined {
  return value?.toFixed(4).replace(/0{1,2}$/, '');
}

function text(typed: string): string | null {
  return typed.trim() || null;
}

function number(typed: string): number | null {
  const trimmed = typed.trim();
  return trimmed === '' ? null : Number(trimmed);
}

function numberLike(decimals: number, max: number): ValidatorFn {
  const accepted = new RegExp(`^-?\\d+(\\.\\d{1,${decimals}})?$`);
  return ({ value }) => {
    // Text copied from a PDF often has a space around it.
    const trimmed = value.trim();
    if (trimmed === '') {
      return null;
    }
    if (!accepted.test(trimmed)) {
      return refusal('Write the number like 1250.50.');
    }
    return Math.abs(Number(trimmed)) > max ? refusal('The number is too large.') : null;
  };
}

function textUpTo(max: number): ValidatorFn {
  return ({ value }) =>
    value.trim().length > max ? refusal(`Use at most ${max} characters.`) : null;
}

const currency: ValidatorFn = ({ value }) =>
  /^([a-z]{3})?$/i.test(value.trim()) ? null : refusal('Use a three-letter currency code.');

const date: ValidatorFn = ({ value }) =>
  // The length: a year can be written with six digits.
  value === '' || (value.length === dateMin.length && value >= dateMin && value <= dateMax)
    ? null
    : refusal(`The date must be between ${dateMin} and ${dateMax}.`);

const tooManyLines: ValidatorFn = ({ value }) =>
  value.length > linesMax ? refusal(`An invoice can have at most ${linesMax} lines.`) : null;
