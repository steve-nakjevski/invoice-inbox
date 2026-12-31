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
  InvoiceView,
  StoreError,
  Waiting,
  worstLevel,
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

const storageKey = 'invoice-inbox-demo-v2';
const oldStorageKey = 'invoice-inbox-demo-v1';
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

  override list(view: InvoiceView): Observable<InvoiceList> {
    return defer(() => {
      const invoices = this.read();
      const counts = { processing: 0, needsReview: 0, approved: 0, rejected: 0, failed: 0 };
      for (const invoice of invoices) {
        counts[invoice.status]++;
      }
      const newest = invoices.map((invoice) => summary(invoice, invoices)).sort(newestFirst);
      const having = (status: InvoiceStatus) => newest.filter((item) => item.status === status);
      const waiting = having('needsReview').sort((a, b) => urgency(a) - urgency(b));
      const items =
        view === 'open' ? [...waiting, ...having('failed'), ...having('processing')] : having(view);
      return of({ items, counts, waiting: inShort(waiting) });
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
      const after = [...invoices, added];
      this.write(after);
      return of(summary(added, after));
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
      localStorage.removeItem(oldStorageKey);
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

function newestFirst(a: InvoiceSummary, b: InvoiceSummary): number {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? -1 : 1);
}

/** The place in the order of the invoices to review. Notes do not count: nothing is wrong. */
function urgency({ problems }: InvoiceSummary): number {
  const level = worstLevel(problems);
  return level === 'blocking' ? 0 : level === 'warning' ? 1 : 2;
}

/** @param waiting The invoices to review, in their order. */
function inShort(waiting: InvoiceSummary[]): Waiting {
  const cents = new Map<string, number>();
  for (const { currency, total } of waiting) {
    if (currency !== null && total !== null) {
      cents.set(currency, (cents.get(currency) ?? 0) + Math.round(total * 100));
    }
  }
  return {
    withProblems: waiting.filter((invoice) => urgency(invoice) < 2).length,
    totals: [...cents.keys()]
      .sort()
      .map((currency) => ({ currency, total: cents.get(currency)! / 100 })),
    firstId: waiting[0]?.id ?? null,
  };
}

function summary(invoice: StoredInvoice, invoices: StoredInvoice[]): InvoiceSummary {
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
    problems: status === 'needsReview' ? checkInvoice(invoice, contextOf(invoice, invoices)) : [],
  };
}

function detail(invoice: StoredInvoice, invoices: StoredInvoice[]): InvoiceDetail {
  const { dueDate, lines, subtotal, tax, enteredByHand, version } = invoice;
  const inReview = invoice.status === 'needsReview';
  const short = summary(invoice, invoices);
  return {
    ...short,
    dueDate,
    lines: structuredClone(lines),
    subtotal,
    tax,
    canApprove: inReview && worstLevel(short.problems) !== 'blocking',
    needsDuplicateConfirmation: inReview && contextOf(invoice, invoices).duplicateOfApproved,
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
