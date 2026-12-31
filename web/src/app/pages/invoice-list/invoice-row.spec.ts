import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { aFailedInvoice, anInvoice, aProcessingInvoice } from '../../../testing/fake-invoice-store';
import { InvoiceSummary, Problem, ProblemLevel } from '../../core/models';
import { InvoiceRow } from './invoice-row';

describe('InvoiceRow', () => {
  function aProblem(level: ProblemLevel, title: string, message = ''): Problem {
    return { code: 'missingField', field: null, level, title, message, sum: null };
  }

  const wrongTotal = aProblem(
    'blocking',
    "Total doesn't add up",
    'Subtotal plus tax is 2,057.00, but the total says 2,157.00.',
  );
  const duplicate = aProblem('warning', 'Possible duplicate', 'Look at the other invoice.');
  const newSupplier = aProblem('note', 'New supplier', 'No approved invoice from it yet.');
  const taxIncluded = aProblem('note', 'Prices include tax');

  let row: HTMLElement;

  async function show(invoice: InvoiceSummary): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(InvoiceRow);
    fixture.componentRef.setInput('invoice', invoice);
    row = fixture.nativeElement;
    await fixture.whenStable();
  }

  const link = () => row.querySelector('a')!;
  const text = (selector: string) =>
    row.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();

  it('is one link to the invoice', async () => {
    await show(anInvoice({ id: 'abc' }));
    expect(row.querySelectorAll('a, button')).toHaveLength(1);
    expect(link().getAttribute('href')).toBe('/invoices/abc');
    expect(link().contains(row.querySelector('.amount'))).toBe(true);
  });

  describe('with a problem', () => {
    it('shows the supplier, number and date, the problem, its message and the amount', async () => {
      await show(
        anInvoice({
          supplierName: 'Kestrel & Finch Design Studio',
          invoiceNumber: 'KF-220',
          invoiceDate: '2026-11-23',
          total: 2157,
          problems: [wrongTotal],
        }),
      );
      expect(text('.name')).toBe('Kestrel & Finch Design Studio');
      expect(text('.details')).toBe('KF-220, 23 Nov 2026');
      expect(text('.issue')).toBe("Total doesn't add up");
      expect(text('.why')).toBe('Subtotal plus tax is 2,057.00, but the total says 2,157.00.');
      expect(text('.amount')).toBe('2,157.00 EUR');
      expect(row.querySelector('.issue app-icon')).not.toBeNull();
    });

    it('has a link name with the supplier, the problem and the amount as separate words', async () => {
      await show(anInvoice({ problems: [wrongTotal, duplicate] }));
      expect(text('a')).toBe(
        "Example Paper Ltd EP-7, 22 Dec 2026 Total doesn't add up +1 more " +
          'Subtotal plus tax is 2,057.00, but the total says 2,157.00. 1,250.50 EUR',
      );
    });

    it('says "No number" and "No date" when they are missing', async () => {
      await show(anInvoice({ invoiceNumber: null, invoiceDate: null, problems: [wrongTotal] }));
      expect(text('.details')).toBe('No number, No date');
    });

    it('shows the most serious problem, the first one among equals', async () => {
      const second = aProblem('blocking', 'Invoice number is missing');
      await show(anInvoice({ problems: [newSupplier, duplicate, wrongTotal, second] }));
      expect(text('.issue')).toBe("Total doesn't add up +2 more");
    });

    it('does not count notes in "+1 more"', async () => {
      await show(anInvoice({ problems: [duplicate, newSupplier, taxIncluded] }));
      expect(text('.issue')).toBe('Possible duplicate');
    });

    it('tells a blocking problem from a warning by more than the colour', async () => {
      await show(anInvoice({ problems: [wrongTotal] }));
      expect(link().classList).toContain('blocking');
      const blocking = row.querySelector('.issue path')!.getAttribute('d');

      TestBed.resetTestingModule();
      await show(anInvoice({ problems: [duplicate] }));
      expect(link().classList).toContain('warning');
      expect(row.querySelector('.issue path')!.getAttribute('d')).not.toBe(blocking);
    });
  });

  describe('for a screen reader', () => {
    /** The link as it is read out, with the names of the icons that have one. */
    function spoken(): string {
      const copy = link().cloneNode(true) as HTMLElement;
      copy
        .querySelectorAll('[role=img]')
        .forEach((icon) => icon.replaceWith(icon.getAttribute('aria-label')!));
      return copy.textContent.replace(/\s+/g, ' ').trim();
    }

    it.each([
      ['Must be fixed:', wrongTotal],
      ['Warning:', duplicate],
    ])('says "%s" before the title of the problem', async (words, problem) => {
      await show(anInvoice({ problems: [problem] }));
      expect(spoken()).toBe(
        `Example Paper Ltd EP-7, 22 Dec 2026 ${words} ${problem.title} ${problem.message} 1,250.50 EUR`,
      );
    });

    it('says nothing before a note', async () => {
      await show(anInvoice({ problems: [newSupplier] }));
      expect(spoken()).toBe('Example Paper Ltd EP-7 New supplier 1,250.50 EUR');
    });
  });

  describe('without a problem', () => {
    it('says "No problems found"', async () => {
      await show(anInvoice());
      expect(text('a')).toBe('Example Paper Ltd EP-7 No problems found 1,250.50 EUR');
      expect(row.querySelector('.blocking, .warning')).toBeNull();
    });

    it('shows the title of the first note', async () => {
      await show(anInvoice({ problems: [taxIncluded, newSupplier] }));
      expect(text('a')).toBe('Example Paper Ltd EP-7 Prices include tax 1,250.50 EUR');
    });
  });

  describe('not read yet', () => {
    it('says that an invoice could not be read, with its file name', async () => {
      await show(aFailedInvoice({ originalFileName: 'quillon-print-13.pdf' }));
      expect(text('a')).toBe('quillon-print-13.pdf Failed Could not be read');
      expect(link().classList).toContain('blocking');
      expect(row.querySelector('button')).toBeNull();
    });

    it('says that an invoice is being read', async () => {
      await show(aProcessingInvoice({ originalFileName: 'invoice-4471.pdf', canRetry: true }));
      expect(text('a')).toBe('invoice-4471.pdf Processing Reading it now…');
      expect(link().classList).not.toContain('blocking');
      expect(row.querySelector('button')).toBeNull();
    });

    it('shows the supplier when there is one', async () => {
      await show(aFailedInvoice({ supplierName: 'Quillon Print' }));
      expect(text('.name')).toBe('Quillon Print');
    });
  });

  it.each(['approved', 'rejected'] as const)(
    'shows the supplier, number, date and amount of an invoice that is %s, and no problem',
    async (status) => {
      await show(anInvoice({ status, problems: [wrongTotal] }));
      expect(text('a')).toBe('Example Paper Ltd EP-7, 22 Dec 2026 1,250.50 EUR');
      expect(row.querySelector('.blocking, .warning, .issue')).toBeNull();
    },
  );

  it('shows the file name for a missing supplier, as text, and "–" for a missing amount', async () => {
    await show(
      anInvoice({
        supplierName: null,
        originalFileName: '<b>scan</b>.pdf',
        total: null,
        problems: [wrongTotal],
      }),
    );
    expect(text('.name')).toBe('<b>scan</b>.pdf');
    expect(text('.amount')).toBe('–');
  });

  it('shows an amount without a currency', async () => {
    await show(anInvoice({ currency: null }));
    expect(text('.amount')).toBe('1,250.50');
  });

  it('breaks a supplier of 200 characters without a space', async () => {
    const supplierName = 'x'.repeat(200);
    await show(anInvoice({ supplierName, problems: [wrongTotal] }));
    expect(text('.name')).toBe(supplierName);
    expect(getComputedStyle(row.querySelector('.name')!).overflowWrap).toBe('anywhere');
  });
});
