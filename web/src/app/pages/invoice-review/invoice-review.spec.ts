import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';
import {
  aFailedInvoice,
  anInvoice,
  aProcessingInvoice,
  FakeInvoiceStore,
} from '../../../testing/fake-invoice-store';
import { INVOICES_CHANGED } from '../../core/invoices-changed';
import { InvoiceStore } from '../../core/invoice-store';
import { InvoiceDetail, InvoiceSummary, InvoiceView, Problem, StoreError } from '../../core/models';
import { PageHeader } from '../../core/page-header';
import { Session } from '../../core/session';
import { InvoiceReview } from './invoice-review';

@Component({ template: 'The list' })
class List {}

@Component({ template: 'Sign in' })
class SignIn {}

const wrongTotal: Problem = {
  code: 'totalsMismatch',
  field: 'total',
  level: 'blocking',
  title: "Total doesn't add up",
  message: 'Subtotal plus tax is 1,250.50, but the total says 1,350.50.',
  sum: { expected: 1250.5, stated: 1350.5, difference: 100 },
};
const wrongLine: Problem = {
  code: 'lineMismatch',
  field: 'lines[1].amount',
  level: 'warning',
  title: "Line 2 doesn't add up",
  message: 'Quantity × unit price is 30.00, but the amount says 40.00.',
  sum: { expected: 30, stated: 40, difference: 10 },
};
const newSupplier: Problem = {
  code: 'unknownSupplier',
  field: 'supplierName',
  level: 'note',
  title: 'New supplier',
  message: 'No approved invoice from it yet.',
  sum: null,
};
const taxIncluded: Problem = {
  code: 'taxIncluded',
  field: 'tax',
  level: 'note',
  title: 'Prices include tax',
  message: 'The line amounts already include the tax of 250.50.',
  sum: null,
};
const noDate: Problem = {
  code: 'missingField',
  field: 'invoiceDate',
  level: 'blocking',
  title: 'Invoice date is missing',
  message: 'Type in the date shown on the PDF.',
  sum: null,
};
const noLines: Problem = {
  code: 'missingField',
  field: 'lines',
  level: 'blocking',
  title: 'Lines are missing',
  message: 'Add at least one line.',
  sum: null,
};
const duplicate: Problem = {
  code: 'duplicateInvoice',
  field: 'invoiceNumber',
  level: 'warning',
  title: 'Possible duplicate',
  message: 'Another invoice from this supplier already has this number.',
  sum: null,
};
const paper = { description: 'Paper', quantity: 2, unitPrice: 500, amount: 1000 };
const pens = { description: 'Pens', quantity: 3, unitPrice: 10, amount: 40 };

/** A problem as the page shows it. */
const shown = ({ title, message }: Problem) => `${title}. ${message}`;

describe('InvoiceReview', () => {
  let store: FakeInvoiceStore;
  let harness: RouterTestingHarness;
  // The DOM of the tests has no layout, so there is nothing to scroll.
  const scrollIntoView = vi.fn();

  beforeEach(() => {
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
    store = new FakeInvoiceStore();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'invoices', component: List },
          { path: 'invoices/:id', component: InvoiceReview },
          { path: 'sign-in', component: SignIn },
        ]),
        { provide: InvoiceStore, useValue: store },
        { provide: Session, useValue: { email: signal('demo@example.com') } },
        { provide: BreakpointObserver, useValue: { observe: () => of({ matches: true }) } },
      ],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(MatSnackBar).dismiss();
  });

  async function open(invoice: InvoiceDetail): Promise<void> {
    store.invoices = [invoice];
    harness = await RouterTestingHarness.create(`/invoices/${invoice.id}`);
    await settled();
  }

  async function settled(): Promise<void> {
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(50);
    } else {
      await harness.fixture.whenStable();
    }
  }

  const page = () => harness.fixture.nativeElement as HTMLElement;
  const address = () => TestBed.inject(Router).url;
  const text = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();
  /** What a screen reader hears on its own. */
  const status = () => text(page().querySelector('[role=status]')!);
  /** What has no field of its own. */
  const general = () => [...page().querySelectorAll('.general app-problem-note')].map(text);
  const totals = () => page().querySelector<HTMLElement>('app-review-totals')!;
  const lineBox = (line: HTMLElement) => line.querySelector<HTMLElement>('app-sum-box');
  const texts = (selector: string, within: ParentNode = page()) =>
    [...within.querySelectorAll(selector)].map(text);
  const lines = () => [...page().querySelectorAll<HTMLElement>('[role=group]')];
  const dialog = () => document.querySelector<HTMLElement>('mat-dialog-container');
  const buttons = (within: ParentNode = page()) =>
    [...within.querySelectorAll('button')].map(
      (button) => button.getAttribute('aria-label') ?? text(button),
    );

  /** The whole field with the label: its input and what is said under it. */
  function field(label: string, within: HTMLElement = page()): HTMLElement {
    return [...within.querySelectorAll<HTMLElement>('app-review-field')].find(
      (found) => text(found.querySelector('label')!) === label,
    )!;
  }

  function control(label: string, within?: HTMLElement): HTMLInputElement {
    return field(label, within).querySelector('input, textarea')!;
  }

  const values = (labels: string[], within?: HTMLElement) =>
    labels.map((label) => control(label, within).value);

  const notes = (label: string, within?: HTMLElement) =>
    [...field(label, within).querySelectorAll('app-problem-note')].map(text);

  async function type(label: string, value: string, within?: HTMLElement): Promise<void> {
    const input = control(label, within);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('blur'));
    await settled();
  }

  function button(name: string, within: ParentNode = page()): HTMLButtonElement {
    return [...within.querySelectorAll('button')].find(
      (found) => (found.getAttribute('aria-label') ?? text(found)) === name,
    )!;
  }

  async function press(name: string, within?: ParentNode): Promise<void> {
    button(name, within).click();
    await settled();
  }

  async function answer(name: string): Promise<void> {
    await press(name, dialog()!);
    await vi.waitFor(() => expect(dialog()).toBeNull());
    await settled();
  }

  const isDisabled = (name: string) => button(name).getAttribute('aria-disabled') === 'true';

  /** What a screen reader says about an element after its name. */
  const description = (element: Element) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id))
      .filter((found) => found !== null)
      .map(text)
      .join(' ')
      .trim();
  /** The words beside Approve. */
  const reason = (name: string) => description(button(name));

  /** What the snack bar says. */
  async function message(expected: string): Promise<void> {
    await vi.waitFor(() =>
      expect(document.querySelector('mat-snack-bar-container')?.textContent).toContain(expected),
    );
  }

  /** Every snack bar on the screen, without one that is on its way out. */
  const messages = () =>
    [...document.querySelectorAll('mat-snack-bar-container:not([mat-exit])')].map((bar) =>
      text(bar.querySelector('simple-snack-bar .mat-mdc-snack-bar-label')!),
    );

  const fails = (message = 'That did not work. Please try again.') =>
    throwError(() => new StoreError('other', message));

  /** The store does not take these values. */
  const refuses = (fieldErrors: Record<string, string>) =>
    throwError(() => new StoreError('invalid', 'No.', [], fieldErrors));

  it('fills the form from the invoice, one row per line', async () => {
    await open(
      anInvoice({ dueDate: '2027-01-21', lines: [paper, { ...pens, unitPrice: 12.3456 }] }),
    );

    expect(page().querySelector('h1')!.textContent).toBe('Example Paper Ltd');
    expect(
      values([
        'Supplier',
        'Invoice number',
        'Invoice date',
        'Due date',
        'Currency',
        'Subtotal',
        'Tax',
        'Total',
      ]),
    ).toEqual([
      'Example Paper Ltd',
      'EP-7',
      '2026-12-22',
      '2027-01-21',
      'EUR',
      '1000.00',
      '250.50',
      '1250.50',
    ]);
    const columns = ['Description', 'Quantity', 'Unit price', 'Amount'];
    expect(lines().map((line) => values(columns, line))).toEqual([
      ['Paper', '2', '500.00', '1000.00'],
      ['Pens', '3', '12.3456', '40.00'],
    ]);
    expect(reason('Approve')).toBe('');
    expect(isDisabled('Approve')).toBe(false);
    expect(isDisabled('Save and check')).toBe(true);
  });

  it('shows each problem at its field', async () => {
    const { title, message } = duplicate;
    await open(
      anInvoice({
        invoiceDate: null,
        canApprove: false,
        problems: [noDate, duplicate, newSupplier, taxIncluded],
      }),
    );

    // Its title says it all: the empty field is right above it.
    expect(notes('Invoice date')).toEqual(['Invoice date is missing']);
    expect(notes('Invoice number')).toEqual([`${title}. ${message}`]);
    expect(notes('Tax')).toEqual([shown(taxIncluded)]);
    // Beside the word, not under the field.
    expect(notes('Supplier')).toEqual([]);
    expect(text(field('Supplier'))).toBe('Supplier New supplier');
    expect(description(control('Supplier'))).toBe('New supplier');
    expect(notes('Due date')).toEqual([]);

    expect(control('Invoice date').getAttribute('aria-invalid')).toBe('true');
    expect(description(control('Invoice date'))).toBe('Invoice date is missing');
    for (const label of ['Supplier', 'Invoice number', 'Tax', 'Total']) {
      expect(control(label).getAttribute('aria-invalid')).toBe('false');
    }
    const marks = (label: string) =>
      [...field(label).querySelectorAll('[role=img]')].map((mark) =>
        mark.getAttribute('aria-label'),
      );
    expect(marks('Invoice date')).toEqual(['Must be fixed:']);
    expect(marks('Invoice number')).toEqual(['Warning:']);
    expect(marks('Tax')).toEqual([]);
    expect(general()).toEqual([]);
  });

  it('does not read a problem out loud on its own at its field', async () => {
    await open(
      anInvoice({
        lines: [paper, pens],
        canApprove: false,
        problems: [noDate, wrongTotal, wrongLine],
      }),
    );
    const quiet = page().querySelectorAll('app-problem-note, app-sum-box, app-review-totals');
    expect(quiet).toHaveLength(3);
    for (const element of quiet) {
      expect(element.closest('[aria-live], [role=status], [role=alert]')).toBeNull();
      expect(element.querySelector('[aria-live], [role=status], [role=alert]')).toBeNull();
    }
    // Opening is not a save.
    expect(status()).toBe('');
  });

  it('shows a problem that has no field on the form above it', async () => {
    const other: Problem = { ...noDate, field: null, title: 'No idea', message: 'Look again.' };
    await open(anInvoice({ canApprove: false, problems: [other] }));
    expect(general()).toEqual(['No idea. Look again.']);
    expect(reason('Approve')).toBe('No idea');

    await press('No idea');
    expect(document.activeElement).toBe(page().querySelector('section'));
  });

  it('shows a problem of the lines as a whole above them', async () => {
    await open(anInvoice({ lines: [], canApprove: false, problems: [noLines] }));

    expect(texts('app-review-lines app-problem-note')).toEqual(['Lines are missing']);
    await press('Add a line first');
    expect(document.activeElement).toBe(button('Add line'));
  });

  describe('the sum of the totals', () => {
    // On purpose not what the fields add up to: the page must not work out anything itself.
    const total: Problem = {
      ...wrongTotal,
      sum: { expected: 2057, stated: 2157, difference: 100 },
    };
    const subtotal: Problem = {
      ...wrongTotal,
      field: 'subtotal',
      title: "Subtotal doesn't add up",
      sum: { expected: 1700.5, stated: 1800, difference: 99.5 },
    };
    const again = 'Save and check to work it out again.';

    it('shows what the check has worked out for a wrong total', async () => {
      await open(anInvoice({ canApprove: false, problems: [total] }));

      expect(texts('h2', totals())).toEqual([total.title]);
      expect(texts('.row', totals())).toEqual(['Adds up to 2,057.00', 'Difference 100.00']);
      expect(texts('label', totals())).toEqual(['Subtotal', 'Tax', 'Total on the invoice']);
      expect(control('Total on the invoice').value).toBe('1250.50');
      expect(control('Total on the invoice').getAttribute('aria-invalid')).toBe('true');
      expect(control('Subtotal').getAttribute('aria-invalid')).toBe('false');
      expect(description(control('Total on the invoice'))).toBe(total.title);
      expect(notes('Total on the invoice')).toEqual([]);
      expect(text(totals())).not.toContain(again);
    });

    it('hides the numbers as soon as something else is typed, and shows them again when it is undone', async () => {
      await open(anInvoice({ canApprove: false, problems: [total] }));
      const input = control('Total on the invoice');

      await type('Total on the invoice', '2057');
      expect(texts('h2', totals())).toEqual([total.title]);
      expect(texts('.row', totals())).toEqual([]);
      expect(text(totals())).toContain(again);
      expect(text(totals())).not.toMatch(/2,057|100\.00/);
      expect(reason('Approve')).toBe('Save and check first');
      // The same element: somebody is typing in it.
      expect(control('Total on the invoice')).toBe(input);

      await type('Total on the invoice', '1250.50');
      expect(texts('.row', totals())).toEqual(['Adds up to 2,057.00', 'Difference 100.00']);
      expect(text(totals())).not.toContain(again);
      expect(reason('Approve')).toBe('Fix the total first');
    });

    it('hides them after a change anywhere on the form', async () => {
      await open(anInvoice({ canApprove: false, problems: [total] }));
      await press('Add line');
      expect(texts('.row', totals())).toEqual([]);
      expect(text(totals())).toContain(again);
    });

    it('shows a wrong subtotal and a wrong total together', async () => {
      await open(anInvoice({ canApprove: false, problems: [subtotal, total] }));

      expect(texts('h2', totals())).toEqual([subtotal.title, total.title]);
      expect(texts('.row, label', totals())).toEqual([
        'Lines add up to 1,700.50',
        'Subtotal on the invoice',
        'Difference 99.50',
        'Tax',
        'Adds up to 2,057.00',
        'Total on the invoice',
        'Difference 100.00',
      ]);
      expect(description(control('Subtotal on the invoice'))).toBe(subtotal.title);
      expect(reason('Approve')).toBe('Fix the subtotal first');

      await type('Tax', '7');
      expect(texts('.row', totals())).toEqual([]);
      expect(text(totals()).split(again)).toHaveLength(2);
    });

    it('goes away with the problem, and the total keeps the focus', async () => {
      await open(anInvoice({ canApprove: false, problems: [total] }));
      store.save.mockImplementationOnce((_, version, fields) =>
        of(anInvoice({ ...fields, version: version + 1 })),
      );
      const input = control('Total on the invoice');
      input.focus();
      await type('Total on the invoice', '1250.5');
      await type('Tax', '250.4');
      await press('Save and check');
      expect(texts('h2, .row', totals())).toEqual([]);
      expect(control('Total')).toBe(input);
      expect(document.activeElement).toBe(input);
    });
  });

  describe('the sum of a line', () => {
    // On purpose not 3 × 10.
    const line: Problem = {
      ...wrongLine,
      sum: { expected: 1030.25, stated: 1040, difference: 9.75 },
    };

    it('shows what the check has worked out under the line (field "lines[1].amount")', async () => {
      await open(anInvoice({ lines: [paper, { ...pens, unitPrice: 1250 }], problems: [line] }));

      expect(lineBox(lines()[0])).toBeNull();
      const box = lineBox(lines()[1])!;
      expect(texts('h3', box)).toEqual([line.title]);
      expect(texts('.row', box)).toEqual([
        '3 × 1,250.00 adds up to 1,030.25',
        'Amount on the invoice 1,040.00',
        'Difference 9.75',
      ]);
      expect(box.querySelector('input')).toBeNull();
      expect(notes('Amount', lines()[1])).toEqual([]);
      expect(description(control('Amount', lines()[1]))).toContain(line.title);
      expect(control('Amount', lines()[1]).getAttribute('aria-invalid')).toBe('false');
      expect(isDisabled('Approve')).toBe(false);
      expect(reason('Approve')).toBe('Check line 2');
    });

    it('stays with its line when the line above it goes, without the numbers', async () => {
      await open(anInvoice({ lines: [paper, pens], problems: [line] }));
      await press('Remove line 1');

      expect(values(['Description'], lines()[0])).toEqual(['Pens']);
      const box = lineBox(lines()[0])!;
      expect(texts('h3', box)).toEqual(["Line 1 doesn't add up"]);
      expect(description(control('Amount', lines()[0]))).toContain("Line 1 doesn't add up");
      expect(texts('.row', box)).toEqual([]);
      expect(text(box)).toContain('Save and check to work it out again.');
    });

    it('is called what its line is called, and so are the notes of the line', async () => {
      const noText: Problem = {
        ...noDate,
        field: 'lines[1].description',
        title: 'Line 2: description is missing',
      };
      await open(
        anInvoice({ lines: [paper, pens, paper], canApprove: false, problems: [noText, line] }),
      );
      expect(notes('Description', lines()[1])).toEqual([noText.title]);

      await press('Remove line 3');
      expect(notes('Description', lines()[1])).toEqual([noText.title]);
      expect(texts('h3', lineBox(lines()[1])!)).toEqual([line.title]);

      await press('Remove line 1');
      expect(lines()[0].getAttribute('aria-label')).toBe('Line 1');
      expect(notes('Description', lines()[0])).toEqual(['Line 1: description is missing']);
      expect(texts('h3', lineBox(lines()[0])!)).toEqual(["Line 1 doesn't add up"]);
    });

    it('is not repeated above the form under its old number', async () => {
      await open(anInvoice({ lines: [paper, pens], problems: [line] }));
      store.save.mockReturnValueOnce(refuses({ somethingElse: 'This is not on the form.' }));
      await press('Remove line 1');
      await press('Save and check');
      expect(general()).toEqual(['This is not on the form.']);
    });

    it('goes away together with its line', async () => {
      await open(anInvoice({ lines: [paper, pens], problems: [line] }));
      await press('Remove line 2');
      expect(page().querySelector('app-sum-box')).toBeNull();
    });
  });

  it('disables Approve while a blocking problem exists, with the next step as the reason', async () => {
    await open(anInvoice({ canApprove: false, problems: [newSupplier, wrongTotal] }));

    expect(isDisabled('Approve')).toBe(true);
    expect(reason('Approve')).toBe('Fix the total first');
    // Not taken out of the tab order, so that the reason can be reached.
    expect(button('Approve').disabled).toBe(false);

    await press('Approve');
    expect(store.approve).not.toHaveBeenCalled();
  });

  it('never leaves Approve off without a reason', async () => {
    await open(anInvoice({ canApprove: false, problems: [wrongLine], lines: [paper, pens] }));
    expect(isDisabled('Approve')).toBe(true);
    expect(reason('Approve')).toBe('This invoice cannot be approved');
  });

  it.each<[string, Problem, () => HTMLInputElement]>([
    ['Fix the total first', wrongTotal, () => control('Total on the invoice')],
    ['Add the invoice date first', noDate, () => control('Invoice date')],
    ['Check line 2', wrongLine, () => control('Amount', lines()[1])],
    ['Check for a duplicate', duplicate, () => control('Invoice number')],
  ])('leads to the field with "%s"', async (step, problem, target) => {
    const canApprove = problem.level !== 'blocking';
    await open(anInvoice({ lines: [paper, pens], canApprove, problems: [problem] }));
    const select = vi.spyOn(target(), 'select');
    await press(step);

    expect(document.activeElement).toBe(target());
    expect(select).toHaveBeenCalledOnce();
    expect(scrollIntoView.mock.contexts).toEqual([target()]);
  });

  it('leads from "Save and check first" to the button', async () => {
    await open(anInvoice());
    await type('Total', '7');
    await press('Save and check first');
    expect(document.activeElement).toBe(button('Save and check'));
    expect(store.save).not.toHaveBeenCalled();
  });

  it('disables Approve while there are unsaved changes', async () => {
    await open(anInvoice({ problems: [newSupplier] }));
    expect(isDisabled('Approve')).toBe(false);

    await type('Invoice number', 'EP-8');
    expect(isDisabled('Approve')).toBe(true);
    expect(reason('Approve')).toBe('Save and check first');
    expect(isDisabled('Save and check')).toBe(false);
    expect(text(field('Supplier'))).toContain('New supplier');
    await press('Approve');
    expect(store.approve).not.toHaveBeenCalled();

    // Typed back: there is nothing to save any more.
    await type('Invoice number', 'EP-7');
    expect(isDisabled('Approve')).toBe(false);
    expect(reason('Approve')).toBe('');
    expect(isDisabled('Save and check')).toBe(true);
  });

  it('saves, shows the new problems from the answer, and enables Approve when canApprove is true', async () => {
    await open(
      anInvoice({
        total: 1350.5,
        canApprove: false,
        problems: [wrongTotal],
        dueDate: '2027-01-21',
      }),
    );
    store.save.mockImplementationOnce((_, version, fields) =>
      of(anInvoice({ ...fields, version: version + 1, problems: [newSupplier] })),
    );

    await type('Total on the invoice', '1250.5');
    await type('Supplier', ' Example Paper ');
    await type('Due date', '');
    expect(status()).toBe('');
    await press('Save and check');

    expect(store.save).toHaveBeenCalledExactlyOnceWith('one', 1, {
      supplierName: 'Example Paper',
      invoiceNumber: 'EP-7',
      invoiceDate: '2026-12-22',
      dueDate: null,
      currency: 'EUR',
      lines: [paper],
      subtotal: 1000,
      tax: 250.5,
      total: 1250.5,
    });
    expect(values(['Supplier', 'Total'])).toEqual(['Example Paper', '1250.50']);
    expect(texts('h2', totals())).toEqual([]);
    expect(text(field('Supplier'))).toContain('New supplier');
    expect(status()).toBe('No problems found.');
    expect(reason('Approve')).toBe('');
    expect(isDisabled('Approve')).toBe(false);

    await press('Approve');
    expect(store.approve).toHaveBeenCalledExactlyOnceWith('one', 2, false);
  });

  it('says out loud what each check has found', async () => {
    await open(anInvoice({ lines: [paper, pens] }));
    const element = page().querySelector('[role=status]');
    const found = (...problems: Problem[]) =>
      store.save.mockImplementationOnce((_, version, fields) =>
        of(anInvoice({ ...fields, version: version + 1, canApprove: false, problems })),
      );

    found(wrongTotal, wrongLine, newSupplier);
    await type('Tax', '1');
    await press('Save and check');
    expect(status()).toBe("Total doesn't add up. 1 more problem.");

    // Gone in between, so that the same words are read out again.
    await type('Tax', '2');
    expect(status()).toBe('');
    found(wrongTotal, wrongLine, newSupplier);
    await press('Save and check');
    expect(status()).toBe("Total doesn't add up. 1 more problem.");
    expect(page().querySelector('[role=status]')).toBe(element);

    store.invoices.push(anInvoice({ id: 'two' }));
    await harness.navigateByUrl('/invoices/two');
    await settled();
    expect(status()).toBe('');
  });

  /** What is on the page once the only invoice is decided. */
  function expectDecided(how: 'approved' | 'rejected'): void {
    expect(address()).toBe('/invoices/one');
    expect(status()).toBe(`Invoice ${how}.`);
    expect(texts('app-review-done h2')).toEqual([`Invoice ${how}`]);
    expect(buttons()).toEqual(['Back to the list']);
    expect(messages()).toEqual([]);
  }

  it('approve stays on the invoice and says "Invoice approved"', async () => {
    await open(anInvoice({ version: 4 }));
    await press('Approve');

    expect(store.approve).toHaveBeenCalledExactlyOnceWith('one', 4, false);
    expectDecided('approved');
  });

  it('shows the problems returned by a "blocked" error and stays on the page', async () => {
    await open(anInvoice());
    store.approve.mockReturnValueOnce(
      throwError(
        () => new StoreError('blocked', 'Fix the highlighted problems first.', [wrongTotal]),
      ),
    );
    await press('Approve');

    expect(address()).toBe('/invoices/one');
    expect(texts('h2, .row', totals())).toEqual([
      wrongTotal.title,
      'Adds up to 1,250.50',
      'Difference 100.00',
    ]);
    expect(status()).toBe("Total doesn't add up.");
    expect(reason('Approve')).toBe('Fix the total first');
    expect(isDisabled('Approve')).toBe(true);
    await message('Fix the highlighted problems first.');
  });

  it('reject asks first, then stays and says "Invoice rejected"', async () => {
    await open(anInvoice({ version: 3 }));
    await press('Reject');
    expect(text(dialog()!)).toContain('Reject this invoice?');
    expect(text(dialog()!)).toContain('It moves to Rejected and can no longer be changed.');
    await vi.waitFor(() => expect(text(document.activeElement!)).toBe('Cancel'));
    await answer('Cancel');
    expect(store.reject).not.toHaveBeenCalled();
    expect(address()).toBe('/invoices/one');

    await press('Reject');
    await answer('Reject');
    expect(store.reject).toHaveBeenCalledExactlyOnceWith('one', 3);
    expectDecided('rejected');
  });

  it('asks "Approve a duplicate?" before approving a duplicate of an approved invoice, and calls nothing on "Cancel"', async () => {
    await open(anInvoice({ needsDuplicateConfirmation: true }));
    await press('Approve');

    expect(text(dialog()!)).toContain('Approve a duplicate?');
    expect(text(dialog()!)).toContain(
      'An approved invoice from Example Paper Ltd already has the number EP-7. ' +
        'Approving this one could mean paying it twice.',
    );
    expect(buttons(dialog()!)).toEqual(['Cancel', 'Approve anyway']);
    await vi.waitFor(() => expect(text(document.activeElement!)).toBe('Cancel'));

    await answer('Cancel');
    expect(store.approve).not.toHaveBeenCalled();
    expect(address()).toBe('/invoices/one');
    expect(isDisabled('Approve')).toBe(false);
  });

  it('"Approve anyway" calls approve(id, true) and says "Invoice approved"', async () => {
    await open(anInvoice({ needsDuplicateConfirmation: true, version: 5 }));
    await press('Approve');
    await answer('Approve anyway');

    expect(store.approve).toHaveBeenCalledExactlyOnceWith('one', 5, true);
    expectDecided('approved');
  });

  it('opens the same dialog when the store throws needsConfirmation', async () => {
    await open(anInvoice());
    store.approve.mockReturnValueOnce(
      throwError(() => new StoreError('needsConfirmation', 'This looks like a duplicate.')),
    );
    await press('Approve');
    expect(store.approve).toHaveBeenLastCalledWith('one', 1, false);
    expect(text(dialog()!)).toContain('Approve a duplicate?');

    await answer('Approve anyway');
    expect(store.approve).toHaveBeenCalledTimes(2);
    expect(store.approve).toHaveBeenLastCalledWith('one', 1, true);
    expectDecided('approved');
  });

  it('shows the "line amounts already include the tax" note under Tax, but not as a warning, and Approve stays enabled', async () => {
    await open(anInvoice({ problems: [taxIncluded] }));

    expect(notes('Tax')).toEqual([shown(taxIncluded)]);
    expect(field('Tax').querySelector('app-icon, [role=img]')).toBeNull();
    expect(control('Tax').getAttribute('aria-invalid')).toBe('false');
    expect(reason('Approve')).toBe('');
    expect(isDisabled('Approve')).toBe(false);
  });

  it('opens an approved invoice read-only, without buttons', async () => {
    await open(
      anInvoice({
        status: 'approved',
        canApprove: false,
        lines: [paper, pens],
        problems: [taxIncluded, wrongTotal, wrongLine, newSupplier],
      }),
    );

    expect(text(page().querySelector('app-status-chip')!)).toBe('Approved');
    expect(values(['Supplier', 'Invoice date', 'Due date', 'Total'])).toEqual([
      'Example Paper Ltd',
      '22 Dec 2026',
      '–',
      '1,250.50',
    ]);
    expect(values(['Quantity', 'Unit price', 'Amount'], lines()[0])).toEqual([
      '2',
      '500.00',
      '1,000.00',
    ]);
    for (const input of page().querySelectorAll<HTMLInputElement>('input, textarea')) {
      expect(input.readOnly).toBe(true);
      expect(input.disabled).toBe(false);
    }
    expect(buttons()).toEqual([]);
    expect(page().querySelector('app-problem-note, app-sum-box, footer')).toBeNull();
    expect(texts('h2', totals())).toEqual([]);
    expect(page().textContent).not.toContain('New supplier');
  });

  it('shows "No values were entered." for a rejected invoice that never had any', async () => {
    await open(aFailedInvoice({ status: 'rejected', failureReason: null, canRetry: false }));

    expect(page().textContent).toContain('No values were entered.');
    expect(page().querySelector('input')).toBeNull();
    expect(buttons()).toEqual([]);
  });

  it('opens a failed invoice with its reason, "Retry", "Type it in" and "Reject", and no form', async () => {
    await open(aFailedInvoice());

    expect(page().textContent).toContain('Could not reach the invoice reader.');
    expect(buttons()).toEqual(['Retry', 'Type it in', 'Reject']);
    expect(text(page().querySelector('h1')!)).toBe('invoice.pdf');
    expect(page().querySelector('input')).toBeNull();
    expect(page().querySelector('iframe')).not.toBeNull();
  });

  it('rejects a failed invoice after asking', async () => {
    await open(aFailedInvoice({ version: 6 }));
    await press('Reject');
    expect(store.reject).not.toHaveBeenCalled();
    await answer('Reject');

    expect(store.reject).toHaveBeenCalledExactlyOnceWith('one', 6);
    expectDecided('rejected');
    expect(page().textContent).toContain('No values were entered.');
  });

  it('turns a failed invoice into a form with "Type it in"', async () => {
    await open(aFailedInvoice());
    button('Type it in').focus();
    await press('Type it in');

    expect(store.enterByHand).toHaveBeenCalledExactlyOnceWith('one');
    expect(address()).toBe('/invoices/one');
    expect(text(page().querySelector('app-status-chip')!)).toBe('Needs review');
    expect(notes('Total')).toEqual(['Total is missing']);
    expect(reason('Approve')).toBe('Add the total first');
    expect(document.activeElement).toBe(control('Supplier'));

    // The version is the new one.
    await press('Reject');
    await answer('Reject');
    expect(store.reject).toHaveBeenCalledExactlyOnceWith('one', 2);
    expectDecided('rejected');
  });

  it('reads a failed invoice again with "Retry" and shows how it goes', async () => {
    vi.useFakeTimers();
    await open(aFailedInvoice());
    await press('Retry');

    expect(store.retry).toHaveBeenCalledExactlyOnceWith('one');
    expect(address()).toBe('/invoices/one');
    expect(page().textContent).toContain('Reading it now…');

    store.invoices = [anInvoice({ version: 3 })];
    await vi.advanceTimersByTimeAsync(3_000);
    expect(values(['Supplier'])).toEqual(['Example Paper Ltd']);
  });

  it('says so when a retry could not read the invoice either', async () => {
    await open(aFailedInvoice());
    store.retry.mockReturnValueOnce(of(aFailedInvoice()));
    await press('Retry');

    await message('It still could not be read.');
    expect(isDisabled('Retry')).toBe(false);
  });

  it('opens a processing invoice with "Reading it now…" and no form', async () => {
    await open(aProcessingInvoice());

    expect(page().textContent).toContain('Reading it now…');
    expect(page().querySelector('input')).toBeNull();
    expect(page().querySelector('iframe')).not.toBeNull();
    expect(buttons()).toEqual([]);
  });

  it('offers "Retry" for a processing invoice that got stuck', async () => {
    await open(aProcessingInvoice({ canRetry: true }));
    expect(buttons()).toEqual(['Retry']);
  });

  it('loads a processing invoice again three seconds after each answer, until it is read', async () => {
    vi.useFakeTimers();
    await open(aProcessingInvoice());
    const iframe = page().querySelector('iframe');
    const slow = new Subject<InvoiceDetail>();
    store.get.mockReturnValueOnce(slow);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(store.get).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.get).toHaveBeenCalledTimes(2);

    slow.next(aProcessingInvoice());
    slow.complete();
    store.invoices = [anInvoice()];
    await vi.advanceTimersByTimeAsync(3_050);
    expect(store.get).toHaveBeenCalledTimes(3);
    expect(values(['Supplier'])).toEqual(['Example Paper Ltd']);
    // The same element, so the PDF is not loaded again.
    expect(page().querySelector('iframe')).toBe(iframe);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.get).toHaveBeenCalledTimes(3);
  });

  it('keeps trying when an invoice that is being read cannot be loaded for a moment', async () => {
    vi.useFakeTimers();
    await open(aProcessingInvoice());
    store.get.mockReturnValueOnce(throwError(() => new StoreError('other', 'No answer.')));
    await vi.advanceTimersByTimeAsync(3_050);
    expect(page().textContent).toContain('Reading it now…');

    store.invoices = [anInvoice()];
    await vi.advanceTimersByTimeAsync(3_050);
    expect(values(['Supplier'])).toEqual(['Example Paper Ltd']);
  });

  it('stops loading when the page is left', async () => {
    vi.useFakeTimers();
    await open(aProcessingInvoice());
    await harness.navigateByUrl('/invoices');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.get).toHaveBeenCalledTimes(1);
  });

  it('adds and removes lines', async () => {
    await open(anInvoice());
    await press('Add line');

    expect(lines()).toHaveLength(2);
    expect(document.activeElement).toBe(control('Description', lines()[1]));
    await type('Description', 'Pens', lines()[1]);
    await type('Amount', '30', lines()[1]);
    await press('Remove line 1');
    expect(lines()).toHaveLength(1);
    expect(document.activeElement).toBe(button('Remove line 1'));
    await press('Save and check');

    expect(store.save.mock.lastCall![2].lines).toEqual([
      { description: 'Pens', quantity: null, unitPrice: null, amount: 30 },
    ]);
    await press('Remove line 1');
    expect(lines()).toHaveLength(0);
    expect(document.activeElement).toBe(button('Add line'));
  });

  it.each([
    ['Total', '1250,50'],
    ['Tax', '1,250.00'],
    ['Subtotal', 'abc'],
    ['Subtotal', '1.234'],
  ])('marks a wrongly written number in %s: "%s"', async (label, typed) => {
    await open(anInvoice());
    await type(label, typed);
    expect(notes(label)).toEqual(['Write the number like 1250.50.']);

    await press('Save and check');
    expect(store.save).not.toHaveBeenCalled();
    expect(control(label).value).toBe(typed);
    expect(document.activeElement).toBe(control(label));
    await message('Some values cannot be saved. Correct the marked fields.');
  });

  it('marks a half-typed date and does not save it as an empty one', async () => {
    await open(anInvoice({ dueDate: '2027-01-21' }));
    const date = control('Due date');
    // What a browser does with "21.01.": the value is empty, and only the validity tells.
    const badInput = vi.spyOn(date, 'validity', 'get');
    badInput.mockReturnValue({ badInput: true } as ValidityState);
    await type('Due date', '');
    expect(notes('Due date')).toEqual(['Enter the whole date, or clear it.']);

    await press('Save and check');
    expect(store.save).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(date);
    await message('Some values cannot be saved. Correct the marked fields.');

    // Cleared on purpose, it is saved as empty.
    badInput.mockReturnValue({ badInput: false } as ValidityState);
    await type('Due date', '');
    expect(notes('Due date')).toEqual([]);
    await press('Save and check');
    expect(store.save.mock.lastCall![2].dueDate).toBeNull();
  });

  it('marks what the store refuses under its field, and the rest above the form', async () => {
    await open(anInvoice());
    store.save.mockReturnValueOnce(
      throwError(
        () =>
          new StoreError('invalid', 'Some values cannot be saved. Correct the marked fields.', [], {
            currency: 'Use a real currency code.',
            'lines[0].quantity': 'The number is too large.',
            lines: 'Too many lines.',
            'lines[0]': 'This line cannot be saved.',
            somethingElse: 'This is not on the form.',
          }),
      ),
    );
    await type('Total', '7');
    await press('Save and check');

    expect(notes('Currency')).toEqual(['Use a real currency code.']);
    expect(control('Currency').getAttribute('aria-invalid')).toBe('true');
    expect(notes('Quantity', lines()[0])).toEqual(['The number is too large.']);
    expect(text(page().querySelector('app-review-lines')!)).toContain('Too many lines.');
    // What stands under its field is not said twice.
    expect(general()).toEqual(['This line cannot be saved.', 'This is not on the form.']);
    expect(control('Total').value).toBe('7');
    await message('Some values cannot be saved. Correct the marked fields.');

    // Once corrected, they can be sent again.
    await type('Currency', 'USD');
    expect(notes('Currency')).toEqual([]);
  });

  it.each<[string, Record<string, string>, string, () => Element | null]>([
    [
      'no field of the form',
      { somethingElse: 'This is not on the form.', 'lines[0]': 'This line cannot be saved.' },
      'This is not on the form. This line cannot be saved.',
      () => page().querySelector('.general'),
    ],
    [
      'the lines as a whole',
      { lines: 'Too many lines.' },
      'Too many lines.',
      () => page().querySelector('app-review-lines app-problem-note'),
    ],
  ])('says out loud what the store refuses about %s, and shows it', async (...given) => {
    const [, fieldErrors, spoken, place] = given;
    await open(anInvoice());
    store.save.mockReturnValueOnce(refuses(fieldErrors));
    await type('Total', '7');
    await press('Save and check');

    expect(status()).toBe(spoken);
    expect(place()).not.toBeNull();
    expect(scrollIntoView.mock.contexts).toEqual([place()]);
    // No field is marked, so the message must not speak of one.
    await message('Some values cannot be saved. The reason is shown on the page.');

    await press('Save and check');
    expect(status()).toBe('No problems found.');
  });

  it('goes to the marked field when there is one, and still says the rest out loud', async () => {
    await open(anInvoice());
    store.save.mockReturnValueOnce(
      refuses({ currency: 'Use a real currency code.', somethingElse: 'This is not on the form.' }),
    );
    await type('Total', '7');
    await press('Save and check');

    expect(status()).toBe('This is not on the form.');
    expect(document.activeElement).toBe(control('Currency'));
    expect(scrollIntoView).not.toHaveBeenCalled();
    await message('Some values cannot be saved. Correct the marked fields.');
  });

  it('says out loud what stops the approval, and no longer what the store refused before', async () => {
    await open(anInvoice());
    store.save.mockReturnValueOnce(refuses({ somethingElse: 'This is not on the form.' }));
    await type('Total', '7');
    await press('Save and check');
    expect(status()).toBe('This is not on the form.');

    await type('Total', '1250.50');
    store.approve.mockReturnValueOnce(
      throwError(() => new StoreError('blocked', 'Fix the problems first.', [wrongTotal])),
    );
    await press('Approve');
    expect(status()).toBe("Total doesn't add up.");
    expect(general()).toEqual([]);
  });

  it('says that there are too many lines before anything is sent', async () => {
    await open(anInvoice({ lines: Array(200).fill(paper) }));
    await press('Add line');
    await press('Save and check');

    expect(store.save).not.toHaveBeenCalled();
    expect(status()).toBe('An invoice can have at most 200 lines.');
    expect(scrollIntoView.mock.contexts).toEqual([
      page().querySelector('app-review-lines app-problem-note'),
    ]);
    await message('Some values cannot be saved. The reason is shown on the page.');
  });

  it('shows nothing the store refused before on another invoice', async () => {
    await open(anInvoice());
    store.invoices.push(anInvoice({ id: 'two', invoiceNumber: 'EP-8' }));
    store.save.mockReturnValueOnce(
      throwError(
        () =>
          new StoreError('invalid', 'No.', [], {
            currency: 'Use a real currency code.',
            somethingElse: 'This is not on the form.',
          }),
      ),
    );
    await type('Total', '7');
    await press('Save and check');
    expect(notes('Currency')).toEqual(['Use a real currency code.']);
    expect(general()).toEqual(['This is not on the form.']);
    await message('Some values cannot be saved. Correct the marked fields.');

    await harness.navigateByUrl('/invoices/two');
    await settled();
    expect(values(['Invoice number'])).toEqual(['EP-8']);
    expect(notes('Currency')).toEqual([]);
    expect(general()).toEqual([]);
    expect(isDisabled('Approve')).toBe(false);
    await vi.waitFor(() => expect(messages()).toEqual([]));
  });

  it('can send again after the store refused a value', async () => {
    await open(anInvoice());
    store.save.mockReturnValueOnce(
      throwError(
        () => new StoreError('invalid', 'No.', [], { somethingElse: 'No.', lines: 'No.' }),
      ),
    );
    await type('Total', '7');
    await press('Save and check');
    await press('Save and check');
    expect(store.save).toHaveBeenCalledTimes(2);
  });

  it.each([undefined, {}])(
    'does not speak of marked fields when the store marks none (%s)',
    async (fieldErrors) => {
      await open(anInvoice());
      store.save.mockReturnValueOnce(
        throwError(
          () =>
            new StoreError(
              'invalid',
              'Some values cannot be saved. Correct the marked fields.',
              undefined,
              fieldErrors,
            ),
        ),
      );
      await type('Total', '7');
      await press('Save and check');

      await message('Some values cannot be saved. Check the dates and numbers.');
      expect(control('Total').value).toBe('7');
    },
  );

  it('loads the latest version after a conflict', async () => {
    await open(anInvoice());
    store.invoices = [anInvoice({ supplierName: 'Changed Elsewhere Ltd', version: 2 })];
    await type('Supplier', 'Mine');
    await press('Save and check');

    await message('The invoice was changed in the meantime.');
    expect(values(['Supplier'])).toEqual(['Changed Elsewhere Ltd']);
    await type('Supplier', 'Mine');
    await press('Save and check');
    expect(store.save).toHaveBeenLastCalledWith('one', 2, expect.anything());
  });

  it('does not approve what was changed elsewhere, and shows the latest version', async () => {
    await open(anInvoice());
    store.invoices = [anInvoice({ supplierName: 'Changed Elsewhere Ltd', version: 2 })];
    await press('Approve');

    await message('The invoice was changed in the meantime.');
    expect(address()).toBe('/invoices/one');
    expect(store.invoices[0].status).toBe('needsReview');
    expect(values(['Supplier'])).toEqual(['Changed Elsewhere Ltd']);

    await press('Approve');
    expect(store.approve).toHaveBeenLastCalledWith('one', 2, false);
    expect(status()).toBe('Invoice approved.');
  });

  it('does not reject what was changed elsewhere, and shows the latest version', async () => {
    await open(anInvoice());
    store.invoices = [
      anInvoice({ supplierName: 'Changed Elsewhere Ltd', status: 'approved', version: 2 }),
    ];
    await press('Reject');
    await answer('Reject');

    await message('The invoice was changed in the meantime.');
    expect(address()).toBe('/invoices/one');
    expect(store.invoices[0].status).toBe('approved');
    expect(text(page().querySelector('app-status-chip')!)).toBe('Approved');
    expect(values(['Supplier'])).toEqual(['Changed Elsewhere Ltd']);
    expect(buttons()).toEqual([]);
  });

  describe('when the latest version cannot be loaded', () => {
    const couldNotLoad = 'The latest version of this invoice could not be loaded.';
    const alert = () => page().querySelector('[role=alert]');

    it('says so above the card after a conflict, with "Try again"', async () => {
      vi.useFakeTimers();
      await open(anInvoice());
      store.invoices = [anInvoice({ supplierName: 'Changed Elsewhere Ltd', version: 2 })];
      store.get.mockReturnValueOnce(fails()).mockReturnValueOnce(fails());
      await press('Approve');
      expect(text(alert()!)).toContain(couldNotLoad);
      expect(values(['Supplier'])).toEqual(['Example Paper Ltd']);
      const shown = alert();

      // Still the same element, so that it is not read out again and again.
      await vi.advanceTimersByTimeAsync(3_050);
      expect(store.get).toHaveBeenCalledTimes(3);
      expect(alert()).toBe(shown);

      button('Try again').focus();
      await press('Try again');
      expect(store.get).toHaveBeenCalledTimes(4);
      expect(alert()).toBeNull();
      expect(values(['Supplier'])).toEqual(['Changed Elsewhere Ltd']);
      expect(isDisabled('Approve')).toBe(false);
      expect(document.activeElement).toBe(page().querySelector('section'));
    });

    it('says so while the invoice is being read, until an answer comes', async () => {
      vi.useFakeTimers();
      await open(aProcessingInvoice());
      expect(alert()).toBeNull();
      store.get.mockReturnValueOnce(fails());
      await vi.advanceTimersByTimeAsync(3_050);
      expect(text(alert()!)).toContain(couldNotLoad);
      expect(page().textContent).toContain('Reading it now…');

      await vi.advanceTimersByTimeAsync(3_050);
      expect(alert()).toBeNull();
    });
  });

  it('starts afresh for another invoice', async () => {
    harness = await RouterTestingHarness.create('/invoices/unknown');
    await settled();
    expect(text(page().querySelector('[role=alert]')!)).toContain('This invoice was not found.');

    const slow = new Subject<InvoiceDetail>();
    store.get.mockReturnValueOnce(slow);
    await harness.navigateByUrl('/invoices/one');
    await settled();
    expect(page().querySelector('[role=alert]')).toBeNull();
    expect(page().textContent).toContain('Loading the invoice…');

    slow.next(anInvoice());
    await settled();
    expect(values(['Supplier'])).toEqual(['Example Paper Ltd']);
  });

  it('keeps what was typed when saving does not work', async () => {
    await open(anInvoice());
    store.save.mockReturnValueOnce(
      throwError(() => new StoreError('other', 'That did not work. Please try again.')),
    );
    await type('Supplier', 'Mine');
    await press('Save and check');

    await message('That did not work. Please try again.');
    expect(values(['Supplier'])).toEqual(['Mine']);
    expect(isDisabled('Save and check')).toBe(false);
  });

  it('takes the complaint away once the corrected values are saved', async () => {
    await open(anInvoice());
    store.save.mockReturnValueOnce(
      throwError(
        () =>
          new StoreError('invalid', 'Some values cannot be saved. Correct the marked fields.', [], {
            currency: 'Use a real currency code.',
          }),
      ),
    );
    await type('Currency', 'XXX');
    await press('Save and check');
    await message('Some values cannot be saved. Correct the marked fields.');

    await type('Currency', 'USD');
    await press('Save and check');
    expect(store.save).toHaveBeenCalledTimes(2);
    expect(messages()).toEqual([]);
  });

  it('takes the complaint away once another try works', async () => {
    await open(aFailedInvoice());
    store.enterByHand.mockReturnValueOnce(fails());
    await press('Type it in');
    await message('That did not work. Please try again.');

    await press('Type it in');
    expect(control('Total')).toBeTruthy();
    expect(messages()).toEqual([]);
  });

  it.each(['/invoices', '/invoices/two'])(
    'takes its complaint along when the page is left for %s',
    async (next) => {
      await open(anInvoice());
      store.invoices.push(anInvoice({ id: 'two' }));
      store.approve.mockReturnValueOnce(fails());
      await press('Approve');
      await message('That did not work. Please try again.');

      await harness.navigateByUrl(next);
      await settled();
      expect(messages()).toEqual([]);
    },
  );

  it('still shows a complaint that arrives after the page is left', async () => {
    await open(anInvoice());
    const slow = new Subject<InvoiceDetail>();
    store.approve.mockReturnValueOnce(slow);
    await press('Approve');
    await harness.navigateByUrl('/invoices');

    slow.error(new StoreError('other', 'That did not work. Please try again.'));
    await settled();
    expect(messages()).toEqual(['Example Paper Ltd: That did not work. Please try again.']);
  });

  it('leaves it to the sign-in page to say that the session has ended', async () => {
    await open(anInvoice());
    // As the store does it: the way to the sign-in page has begun when the error arrives.
    store.approve.mockImplementationOnce(() => {
      void TestBed.inject(Router).navigateByUrl('/sign-in');
      return throwError(() => new StoreError('signedOut', 'You are signed out. Sign in again.'));
    });
    await press('Approve');
    await settled();

    expect(address()).toBe('/sign-in');
    expect(page().textContent).toContain('Sign in');
    expect(messages()).toEqual([]);
  });

  it('leaves the complaint of something else alone', async () => {
    await open(anInvoice());
    TestBed.inject(MatSnackBar).open('Signing out did not work.', 'Close');
    await type('Total', '7');
    await press('Save and check');
    await harness.navigateByUrl('/invoices');
    await settled();
    expect(messages()).toEqual(['Signing out did not work.']);
  });

  it('takes the complaint away once the approval works', async () => {
    await open(anInvoice());
    store.approve.mockReturnValueOnce(fails());
    await press('Approve');
    await message('That did not work. Please try again.');

    await press('Approve');
    expectDecided('approved');
  });

  it('keeps the message about a conflict when the latest version arrives', async () => {
    await open(anInvoice());
    const latest = new Subject<InvoiceDetail>();
    store.get.mockReturnValueOnce(latest);
    store.invoices = [anInvoice({ version: 2 })];
    await type('Supplier', 'Mine');
    await press('Save and check');
    await message('The invoice was changed in the meantime.');

    latest.next(anInvoice({ supplierName: 'Changed Elsewhere Ltd', version: 2 }));
    await settled();
    expect(values(['Supplier'])).toEqual(['Changed Elsewhere Ltd']);
    expect(messages()).toEqual(['The invoice was changed in the meantime.']);
  });

  it('sends once on a double click, and nothing else meanwhile', async () => {
    await open(anInvoice());
    const slow = new Subject<InvoiceDetail>();
    store.approve.mockReturnValueOnce(slow);
    button('Approve').click();
    button('Approve').click();
    await settled();

    expect(store.approve).toHaveBeenCalledOnce();
    expect(['Approve', 'Reject', 'Save and check'].map(isDisabled)).toEqual([true, true, true]);
    expect(control('Supplier').readOnly).toBe(true);
    await press('Reject');
    expect(dialog()).toBeNull();
  });

  it('finishes an approval when the page is left, and says so without going anywhere', async () => {
    await open(anInvoice());
    const slow = new Subject<InvoiceDetail>();
    store.approve.mockReturnValueOnce(slow);
    await press('Approve');
    await harness.navigateByUrl('/invoices?status=approved');
    expect(slow.observed).toBe(true);

    slow.next(anInvoice({ status: 'approved' }));
    slow.complete();
    await message('Example Paper Ltd: Invoice approved.');
    expect(address()).toBe('/invoices?status=approved');
  });

  it('loads nothing when a retry ends after the page is left, but tells the open list', async () => {
    let told = 0;
    TestBed.inject(INVOICES_CHANGED).subscribe(() => told++);
    await open(aFailedInvoice());
    const slow = new Subject<InvoiceSummary>();
    store.retry.mockReturnValueOnce(slow);
    await press('Retry');
    await harness.navigateByUrl('/invoices');
    slow.next(aProcessingInvoice());
    slow.complete();
    await settled();
    expect(store.get).toHaveBeenCalledTimes(1);
    expect(told).toBe(1);
  });

  it('builds the PDF address from fileUrl and offers "Open PDF in new tab"', async () => {
    await open(anInvoice());

    expect(store.fileUrl).toHaveBeenCalledWith('one');
    const iframe = page().querySelector('iframe')!;
    expect(iframe.title).toBe('Invoice PDF');
    expect(iframe.getAttribute('src')).toBe('/files/one#toolbar=0&navpanes=0&view=FitH');
    const link = [...page().querySelectorAll('a')].find(
      (found) => text(found) === 'Open PDF in new tab',
    )!;
    expect(link.getAttribute('href')).toBe('/files/one');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener');

    await type('Supplier', 'Mine');
    await press('Save and check');
    expect(page().querySelector('iframe')).toBe(iframe);
  });

  it.each<[string, Partial<InvoiceDetail>, string]>([
    ['2026-12-31', { source: 'email' }, 'Received 28 Dec by email'],
    ['2026-12-31', { source: 'upload' }, 'Received 28 Dec by upload'],
    ['2027-01-02', { source: 'email' }, 'Received 28 Dec 2026 by email'],
    ['2026-12-31', { enteredByHand: true }, 'Received 28 Dec by upload, typed in by hand'],
  ])('says on %s how it arrived: %o', async (today, values, expected) => {
    vi.useFakeTimers({ now: new Date(`${today}T12:00:00Z`) });
    await open(anInvoice(values));
    expect(texts('app-review-head p span')).toEqual([expected]);
  });

  it('does not say that a read invoice was typed in', async () => {
    await open(anInvoice());
    expect(page().textContent).not.toContain('typed in by hand');
  });

  it('shows "This invoice was not found." for an unknown id, and can try again', async () => {
    harness = await RouterTestingHarness.create('/invoices/unknown');
    await settled();

    expect(text(page().querySelector('[role=alert]')!)).toContain('This invoice was not found.');
    expect(TestBed.inject(PageHeader).back()).toBe('open');

    store.invoices = [anInvoice({ id: 'unknown' })];
    button('Try again').focus();
    await press('Try again');
    expect(values(['Supplier'])).toEqual(['Example Paper Ltd']);
    // The pressed button is gone.
    expect(document.activeElement).toBe(page().querySelector('section'));
  });

  it.each<[InvoiceView, InvoiceDetail]>([
    ['open', anInvoice()],
    ['open', aFailedInvoice()],
    ['open', aProcessingInvoice()],
    ['approved', anInvoice({ status: 'approved' })],
    ['rejected', anInvoice({ status: 'rejected' })],
  ])('has the header lead back to the %s invoices until it is left', async (view, invoice) => {
    const header = TestBed.inject(PageHeader);
    await open(invoice);
    expect(header.back()).toBe(view);
    expect(page().querySelector('a:is([href="/invoices"], [href^="/invoices?"])')).toBeNull();

    await harness.navigateByUrl('/invoices');
    expect(header.back()).toBeNull();
  });

  it('has the header lead back while the invoice loads', async () => {
    const header = TestBed.inject(PageHeader);
    const answer = new Subject<InvoiceDetail>();
    store.get.mockReturnValueOnce(answer);
    await open(anInvoice({ status: 'approved' }));
    expect(header.back()).toBe('open');

    answer.next(anInvoice({ status: 'approved' }));
    await settled();
    expect(header.back()).toBe('approved');
  });

  it('has the header lead back when the invoice could not be loaded', async () => {
    store.get.mockReturnValueOnce(throwError(() => new StoreError('other', 'No answer.')));
    await open(anInvoice());
    expect(button('Try again')).toBeTruthy();
    expect(TestBed.inject(PageHeader).back()).toBe('open');
  });

  it('does not lead back to the tab of the invoice before', async () => {
    await open(anInvoice({ status: 'approved' }));
    await harness.navigateByUrl('/invoices/unknown');
    await settled();
    expect(text(page().querySelector('[role=alert]')!)).toContain('This invoice was not found.');
    expect(TestBed.inject(PageHeader).back()).toBe('open');
  });

  it('says that it is loading until the first answer, and then that it is being read', async () => {
    const answer = new Subject<InvoiceDetail>();
    store.get.mockReturnValueOnce(answer);
    await open(aProcessingInvoice());
    // One element all the time: a screen reader only reads changes out loud.
    const status = page().querySelector('[role=status]')!;
    expect(text(status)).toBe('Loading the invoice…');

    answer.next(aProcessingInvoice());
    await settled();
    expect(page().contains(status)).toBe(true);
    expect(text(status)).toBe('Reading it now…');
  });

  it('shows text from an invoice as text', async () => {
    await open(
      anInvoice({
        supplierName: '<img src=x onerror=alert(1)>',
        lines: [paper, pens],
        problems: [
          { ...newSupplier, title: '<b>New</b>', message: '<b>New</b>' },
          { ...duplicate, message: '<b>New</b>' },
          { ...wrongTotal, title: '<b>New</b>' },
          { ...wrongLine, title: '<b>New</b>' },
        ],
      }),
    );
    expect(page().querySelector('img, b')).toBeNull();
    expect(page().querySelector('h1')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });
});
