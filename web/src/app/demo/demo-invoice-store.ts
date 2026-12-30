// Used only by the public demo, which has no server. The API is the source of truth for every rule and text in here.
import { DOCUMENT, inject, Injectable, OnDestroy } from '@angular/core';
import { defer, Observable, of, throwError } from 'rxjs';
import { InvoiceStore } from '../core/invoice-store';
import {
  InvoiceDetail,
  InvoiceFields,
  InvoiceList,
  InvoiceStatus,
  InvoiceSummary,
  StoreError,
} from '../core/models';
import { approvedInvoicesCsv } from './demo-csv';
import {
  extraSample,
  isStoredInvoice,
  reading,
  sample,
  startingInvoices,
  StoredInvoice,
} from './demo-data';
import { checkInvoice, cleanFields, fieldErrors, tidy } from './invoice-checks';

const storageKey = 'invoice-inbox-demo-v1';
/** How long it looks as if an invoice was being read. */
const readingMs = 2_000;

/**
 * The invoices of the public demo. They live in the localStorage of the browser, which is read again for every
 * call, so that several tabs agree. Without storage they live in memory.
 */
@Injectable()
export class DemoInvoiceStore extends InvoiceStore implements OnDestroy {
  private readonly document = inject(DOCUMENT);
  /** Holds the invoices only while the browser refuses to save them. */
  private memory: StoredInvoice[] | null = null;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  override readonly canUploadFiles = false;

  constructor() {
    super();
    this.read();
  }

  ngOnDestroy(): void {
    this.stopTimers();
  }

  override list(status: InvoiceStatus): Observable<InvoiceList> {
    return defer(() => {
      const invoices = this.read();
      const counts = { processing: 0, needsReview: 0, approved: 0, rejected: 0, failed: 0 };
      for (const invoice of invoices) {
        counts[invoice.status]++;
      }
      const items = invoices
        .filter((invoice) => invoice.status === status)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map(summary);
      return of({ items, counts });
    });
  }

  override get(id: string): Observable<InvoiceDetail> {
    return defer(() => {
      const invoices = this.read();
      return of(detail(find(invoices, id), invoices));
    });
  }

  override upload(_file: File): Observable<InvoiceSummary> {
    return throwError(() => new StoreError('other', 'The demo takes only its sample invoices.'));
  }

  override addSample(): Observable<InvoiceSummary> {
    return defer(() => {
      const invoices = this.read();
      if (invoices.some((invoice) => invoice.id === extraSample)) {
        throw new StoreError('conflict', 'All sample invoices are already added.');
      }
      const added = sample(extraSample, new Date().toISOString());
      this.write([...invoices, added]);
      return of(summary(added));
    });
  }

  override save(id: string, version: number, fields: InvoiceFields): Observable<InvoiceDetail> {
    return defer(() => {
      const errors = fieldErrors(fields);
      if (errors) {
        const message = 'Some values cannot be saved. Correct the marked fields.';
        throw new StoreError('invalid', message, undefined, errors);
      }
      return this.change(id, (invoice) => {
        requireReviewable(invoice, version);
        return cleanFields(fields);
      });
    });
  }

  override approve(
    id: string,
    version: number,
    confirmDuplicate = false,
  ): Observable<InvoiceDetail> {
    return defer(() =>
      this.change(id, (invoice, invoices) => {
        requireReviewable(invoice, version);
        const { problems, canApprove, needsDuplicateConfirmation } = detail(invoice, invoices);
        if (!canApprove) {
          throw new StoreError('blocked', 'Fix the highlighted problems first.', problems);
        }
        if (needsDuplicateConfirmation && !confirmDuplicate) {
          const message = 'An approved invoice from this supplier already has this number.';
          throw new StoreError('needsConfirmation', message);
        }
        return { status: 'approved', decidedAt: new Date().toISOString() };
      }),
    );
  }

  override reject(id: string, version: number): Observable<InvoiceDetail> {
    return defer(() =>
      this.change(id, (invoice) => {
        // One that could not be read can be put aside too.
        if (invoice.status === 'failed') {
          requireVersion(invoice, version);
        } else {
          requireReviewable(invoice, version);
        }
        return { status: 'rejected', decidedAt: new Date().toISOString(), failureReason: null };
      }),
    );
  }

  override retry(id: string): Observable<InvoiceSummary> {
    return defer(() =>
      this.change(id, (invoice) => {
        requireFailed(invoice, 'This invoice cannot be sent again yet.');
        return { status: 'processing', failureReason: null };
      }),
    );
  }

  override enterByHand(id: string): Observable<InvoiceDetail> {
    return defer(() =>
      this.change(id, (invoice) => {
        requireFailed(invoice, 'Only a failed invoice can be typed in by hand.');
        return { status: 'needsReview', failureReason: null, enteredByHand: true };
      }),
    );
  }

  override fileUrl(id: string): string {
    return `demo/invoices/${encodeURIComponent(id)}.pdf`;
  }

  override exportCsv(): Observable<void> {
    return defer(() => {
      const url = URL.createObjectURL(approvedInvoicesCsv(this.read()));
      const link = this.document.createElement('a');
      link.href = url;
      link.download = 'approved-invoices.csv';
      this.document.body.append(link);
      link.click();
      link.remove();
      // Not at once: the browser may still be reading it.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return of(undefined);
    });
  }

  override reset(): void {
    this.stopTimers();
    this.memory = null;
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Then nothing is saved.
    }
    this.read();
  }

  /** Saves what the change returns. When it throws, everything stays as it is. */
  private change(
    id: string,
    values: (invoice: StoredInvoice, invoices: StoredInvoice[]) => Partial<StoredInvoice>,
  ): Observable<InvoiceDetail> {
    const before = this.read();
    const invoice = find(before, id);
    const changed = { ...invoice, ...values(invoice, before), version: invoice.version + 1 };
    const after = before.map((other) => (other.id === id ? changed : other));
    this.write(after);
    return of(detail(changed, after));
  }

  /** A copy that the caller may change. */
  private read(): StoredInvoice[] {
    const invoices = this.memory ? structuredClone(this.memory) : (saved() ?? startingInvoices());
    this.startTimers(invoices);
    return invoices;
  }

  private write(invoices: StoredInvoice[]): void {
    try {
      localStorage.setItem(storageKey, JSON.stringify(invoices));
      this.memory = null;
    } catch {
      this.memory = structuredClone(invoices);
    }
    this.startTimers(invoices);
  }

  /** Every invoice that is being read gets its timer. After a reload the time starts again. */
  private startTimers(invoices: StoredInvoice[]): void {
    for (const { id, status } of invoices) {
      if (status === 'processing' && !this.timers.has(id)) {
        this.timers.set(
          id,
          setTimeout(() => this.finishReading(id), readingMs),
        );
      }
    }
  }

  private stopTimers(): void {
    this.timers.forEach((timer) => clearTimeout(timer));
    this.timers.clear();
  }

  private finishReading(id: string): void {
    const invoices = this.read();
    // Another tab may have been faster.
    if (invoices.some((invoice) => invoice.id === id && invoice.status === 'processing')) {
      this.change(id, () => ({ ...reading(id), status: 'needsReview' }));
    }
    // Not before: while the invoice is still being read, every look at it would start a new timer.
    this.timers.delete(id);
  }
}

function find(invoices: StoredInvoice[], id: string): StoredInvoice {
  const found = invoices.find((invoice) => invoice.id === id);
  if (!found) {
    throw new StoreError('other', 'This invoice was not found.');
  }
  return found;
}

function requireVersion(invoice: StoredInvoice, version: number): void {
  if (invoice.version !== version) {
    throw new StoreError('conflict', 'The invoice was changed in the meantime.');
  }
}

function requireReviewable(invoice: StoredInvoice, version: number): void {
  switch (invoice.status) {
    case 'needsReview':
      return requireVersion(invoice, version);
    case 'processing':
      throw new StoreError('conflict', 'This invoice is still being read.');
    case 'failed':
      throw new StoreError(
        'conflict',
        'This invoice could not be read. Send it again or type it in by hand first.',
      );
    default:
      throw new StoreError('conflict', 'This invoice can no longer be changed.');
  }
}

function requireFailed(invoice: StoredInvoice, message: string): void {
  if (invoice.status !== 'failed') {
    throw new StoreError('conflict', message);
  }
}

function summary(invoice: StoredInvoice): InvoiceSummary {
  const { id, status, source, originalFileName, supplierName, invoiceNumber } = invoice;
  const { invoiceDate, currency, total, createdAt, failureReason } = invoice;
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
    canRetry: status === 'failed',
  };
}

function detail(invoice: StoredInvoice, invoices: StoredInvoice[]): InvoiceDetail {
  const { dueDate, lines, subtotal, tax, enteredByHand, version } = invoice;
  const inReview = invoice.status === 'needsReview';
  const context = contextOf(invoice, invoices);
  const problems = inReview ? checkInvoice(invoice, context) : [];
  return {
    ...summary(invoice),
    dueDate,
    lines: structuredClone(lines),
    subtotal,
    tax,
    problems,
    canApprove: inReview && !problems.some((problem) => problem.blocksApproval),
    needsDuplicateConfirmation: inReview && context.duplicateOfApproved,
    enteredByHand,
    version,
  };
}

/** What the other invoices from the same supplier say about this one. */
function contextOf(invoice: StoredInvoice, invoices: StoredInvoice[]) {
  const supplier = key(invoice.supplierName);
  const number = key(invoice.invoiceNumber);
  const fromSupplier = invoices.filter(
    (other) => other.id !== invoice.id && supplier !== null && key(other.supplierName) === supplier,
  );
  const sameNumber = fromSupplier.filter(
    (other) => number !== null && key(other.invoiceNumber) === number,
  );
  return {
    supplierKnown: fromSupplier.some((other) => other.status === 'approved'),
    duplicateExists: sameNumber.some((other) =>
      ['approved', 'processing', 'needsReview'].includes(other.status),
    ),
    duplicateOfApproved: sameNumber.some((other) => other.status === 'approved'),
  };
}

/** Upper and lower case make no difference. */
function key(value: string | null): string | null {
  return tidy(value)?.toUpperCase() ?? null;
}

/** Null when nothing is saved, or when it is not what this version of the demo has written. */
function saved(): StoredInvoice[] | null {
  try {
    const invoices: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    return Array.isArray(invoices) && invoices.length > 0 && invoices.every(isStoredInvoice)
      ? invoices
      : null;
  } catch {
    return null;
  }
}
