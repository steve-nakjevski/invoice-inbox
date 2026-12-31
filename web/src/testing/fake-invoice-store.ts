import { defer, Observable, of } from 'rxjs';
import { InvoiceStore } from '../app/core/invoice-store';
import {
  InvoiceDetail,
  InvoiceStatus,
  InvoiceSummary,
  InvoiceView,
  Problem,
  StoreError,
  Waiting,
} from '../app/core/models';

/** An invoice that needs review and has no problems, with the given values in place of its own. */
export function anInvoice(values: Partial<InvoiceDetail> = {}): InvoiceDetail {
  return {
    id: 'one',
    status: 'needsReview',
    source: 'upload',
    originalFileName: 'invoice.pdf',
    supplierName: 'Example Paper Ltd',
    invoiceNumber: 'EP-7',
    invoiceDate: '2026-12-22',
    dueDate: null,
    currency: 'EUR',
    lines: [{ description: 'Paper', quantity: 2, unitPrice: 500, amount: 1000 }],
    subtotal: 1000,
    tax: 250.5,
    total: 1250.5,
    createdAt: '2026-12-28T12:00:00Z',
    failureReason: null,
    canRetry: false,
    problems: [],
    canApprove: true,
    needsDuplicateConfirmation: false,
    enteredByHand: false,
    version: 1,
    ...values,
  };
}

/** An invoice that could not be read, so it has no values. */
export function aFailedInvoice(values: Partial<InvoiceDetail> = {}): InvoiceDetail {
  return anInvoice({
    ...nothingRead,
    status: 'failed',
    failureReason: 'Could not reach the invoice reader.',
    canRetry: true,
    canApprove: false,
    ...values,
  });
}

/** An invoice that is being read, so it has no values yet. */
export function aProcessingInvoice(values: Partial<InvoiceDetail> = {}): InvoiceDetail {
  return anInvoice({ ...nothingRead, status: 'processing', canApprove: false, ...values });
}

const nothingRead = {
  supplierName: null,
  invoiceNumber: null,
  invoiceDate: null,
  currency: null,
  lines: [],
  subtotal: null,
  tax: null,
  total: null,
} satisfies Partial<InvoiceDetail>;

const missingTotal: Problem = {
  code: 'missingField',
  field: 'total',
  level: 'blocking',
  title: 'Total is missing',
  message: 'Type in the total shown on the PDF.',
  sum: null,
};

const statusesOf: Record<InvoiceView, readonly InvoiceStatus[]> = {
  open: ['needsReview', 'failed', 'processing'],
  approved: ['approved'],
  rejected: ['rejected'],
};

/**
 * The invoices in memory, for tests. Every method is a spy that answers at once and can be told to answer
 * differently. The list keeps the order in which the invoices were given. An outdated version is a conflict, as in
 * the API.
 */
export class FakeInvoiceStore implements InvoiceStore {
  canUploadFiles = true;

  constructor(public invoices: InvoiceDetail[] = []) {}

  readonly list = vi.fn<InvoiceStore['list']>((view) =>
    defer(() =>
      of({
        items: this.invoices.filter(({ status }) => statusesOf[view].includes(status)).map(summary),
        counts: this.counts(),
        waiting: this.waiting(),
      }),
    ),
  );

  readonly get = vi.fn<InvoiceStore['get']>((id) => defer(() => of(this.find(id))));

  readonly upload = vi.fn<InvoiceStore['upload']>((file) => this.add(file.name));

  readonly addSample = vi.fn<InvoiceStore['addSample']>(() => this.add('sample.pdf'));

  readonly save = vi.fn<InvoiceStore['save']>((id, version, fields) =>
    this.change(id, fields, version),
  );

  readonly approve = vi.fn<InvoiceStore['approve']>((id, version) =>
    this.change(id, { status: 'approved', canApprove: false }, version),
  );

  readonly reject = vi.fn<InvoiceStore['reject']>((id, version) =>
    this.change(id, { status: 'rejected', canApprove: false, canRetry: false }, version),
  );

  readonly retry = vi.fn<InvoiceStore['retry']>((id) =>
    this.change(id, { status: 'processing', failureReason: null, canRetry: false }),
  );

  readonly enterByHand = vi.fn<InvoiceStore['enterByHand']>((id) =>
    this.change(id, {
      status: 'needsReview',
      failureReason: null,
      canRetry: false,
      enteredByHand: true,
      problems: [missingTotal],
    }),
  );

  readonly fileUrl = vi.fn<InvoiceStore['fileUrl']>((id) => `/files/${id}`);
  readonly exportCsv = vi.fn<InvoiceStore['exportCsv']>(() => of(undefined));
  readonly reset = vi.fn<InvoiceStore['reset']>();

  private add(originalFileName: string): Observable<InvoiceSummary> {
    return defer(() => {
      const id = `added-${this.invoices.length + 1}`;
      const invoice = aProcessingInvoice({ id, originalFileName });
      this.invoices = [invoice, ...this.invoices];
      return of(summary(invoice));
    });
  }

  private change(
    id: string,
    values: Partial<InvoiceDetail>,
    seenVersion?: number,
  ): Observable<InvoiceDetail> {
    return defer(() => {
      const before = this.find(id);
      if (seenVersion !== undefined && seenVersion !== before.version) {
        throw new StoreError('conflict', 'The invoice was changed in the meantime.');
      }
      const after = { ...before, ...values, version: before.version + 1 };
      this.invoices = this.invoices.map((invoice) => (invoice.id === id ? after : invoice));
      return of(after);
    });
  }

  private find(id: string): InvoiceDetail {
    const found = this.invoices.find((invoice) => invoice.id === id);
    if (!found) {
      throw new StoreError('other', 'This invoice was not found.');
    }
    return found;
  }

  private counts(): Record<InvoiceStatus, number> {
    const counts = { processing: 0, needsReview: 0, approved: 0, rejected: 0, failed: 0 };
    for (const { status } of this.invoices) {
      counts[status]++;
    }
    return counts;
  }

  private waiting(): Waiting {
    const waiting = this.invoices.filter((invoice) => invoice.status === 'needsReview');
    // In cents: 0.1 and 0.2 make 0.3.
    const cents = new Map<string, number>();
    for (const { currency, total } of waiting) {
      if (currency !== null && total !== null) {
        cents.set(currency, (cents.get(currency) ?? 0) + Math.round(total * 100));
      }
    }
    return {
      withProblems: waiting.filter(({ problems }) => problems.some(({ level }) => level !== 'note'))
        .length,
      totals: [...cents.keys()]
        .sort()
        .map((currency) => ({ currency, total: cents.get(currency)! / 100 })),
      firstId: waiting[0]?.id ?? null,
    };
  }
}

/** Only what the list gets from the API: there is no version in it, for example. */
function summary(invoice: InvoiceDetail): InvoiceSummary {
  const { id, status, source, originalFileName, supplierName, invoiceNumber } = invoice;
  const { invoiceDate, currency, total, createdAt, failureReason, canRetry, problems } = invoice;
  return {
    id,
    status,
    source,
    originalFileName,
    supplierName,
    invoiceNumber,
    invoiceDate,
    currency,
    total,
    createdAt,
    failureReason,
    canRetry,
    problems,
  };
}
