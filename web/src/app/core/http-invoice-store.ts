import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT, inject, Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, map, Observable, throwError, timeout } from 'rxjs';
import { InvoiceStore } from './invoice-store';
import {
  InvoiceDetail,
  InvoiceFields,
  InvoiceList,
  InvoiceSummary,
  InvoiceView,
  Problem,
  StoreError,
} from './models';
import { Session } from './session';

const invoices = '/api/invoices';
const didNotWork = 'That did not work. Please try again.';
/** After this an export stops waiting to hear whether the person is still signed in. */
const sessionCheckTimeoutMs = 15_000;

/** What an error answer of the API can hold. A web server in between can answer with anything. */
interface ErrorBody {
  title?: unknown;
  code?: unknown;
  problems?: unknown;
  errors?: unknown;
}

/** What was being done, where it changes the meaning of a 400. */
type Action = 'upload' | 'save';

/** The invoices in the API. */
@Injectable()
export class HttpInvoiceStore extends InvoiceStore {
  private readonly http = inject(HttpClient);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  override readonly canUploadFiles = true;

  override list(view: InvoiceView): Observable<InvoiceList> {
    const params = { status: view };
    return this.translated(this.http.get<InvoiceList>(invoices, { params }));
  }

  override get(id: string): Observable<InvoiceDetail> {
    return this.translated(this.http.get<InvoiceDetail>(this.address(id)));
  }

  override upload(file: File): Observable<InvoiceSummary> {
    const form = new FormData();
    form.append('file', file);
    return this.translated(this.http.post<InvoiceSummary>(invoices, form), 'upload');
  }

  override addSample(): Observable<InvoiceSummary> {
    throw new Error('Sample invoices are only in the demo.');
  }

  override save(id: string, version: number, fields: InvoiceFields): Observable<InvoiceDetail> {
    // Named one by one: a whole invoice passed as the fields must not replace the version.
    const { supplierName, invoiceNumber, invoiceDate, dueDate } = fields;
    const { currency, lines, subtotal, tax, total } = fields;
    const body = {
      version,
      supplierName,
      invoiceNumber,
      invoiceDate,
      dueDate,
      currency,
      lines,
      subtotal,
      tax,
      total,
    };
    return this.translated(this.http.put<InvoiceDetail>(this.address(id), body), 'save');
  }

  override approve(
    id: string,
    version: number,
    confirmDuplicate = false,
  ): Observable<InvoiceDetail> {
    const body = { version, confirmDuplicate };
    return this.translated(this.http.post<InvoiceDetail>(`${this.address(id)}/approve`, body));
  }

  override reject(id: string, version: number): Observable<InvoiceDetail> {
    const url = `${this.address(id)}/reject`;
    return this.translated(this.http.post<InvoiceDetail>(url, { version }));
  }

  override retry(id: string): Observable<InvoiceSummary> {
    return this.translated(this.http.post<InvoiceSummary>(`${this.address(id)}/retry`, null));
  }

  override enterByHand(id: string): Observable<InvoiceDetail> {
    const url = `${this.address(id)}/enter-by-hand`;
    return this.translated(this.http.post<InvoiceDetail>(url, null));
  }

  override fileUrl(id: string): string {
    return `${this.address(id)}/file`;
  }

  override exportCsv(): Observable<void> {
    // The download itself cannot tell the app about an ended session, so another request asks first.
    const check = this.http.get('/api/auth/me').pipe(timeout(sessionCheckTimeoutMs));
    return this.translated(check).pipe(map(() => this.download()));
  }

  override reset(): void {
    throw new Error('Only the demo can be reset.');
  }

  private download(): void {
    const link = this.document.createElement('a');
    link.href = `${invoices}/export.csv`;
    link.download = '';
    this.document.body.append(link);
    link.click();
    link.remove();
  }

  private address(id: string): string {
    return `${invoices}/${encodeURIComponent(id)}`;
  }

  private translated<T>(call: Observable<T>, action?: Action): Observable<T> {
    return call.pipe(
      catchError((error: unknown) => throwError(() => this.storeError(error, action))),
    );
  }

  private storeError(error: unknown, action?: Action): StoreError {
    if (!(error instanceof HttpErrorResponse)) {
      return new StoreError('other', didNotWork);
    }

    // No connection, an HTML page or an empty answer leave nothing to read.
    const body: ErrorBody =
      typeof error.error === 'object' && error.error !== null ? error.error : {};

    switch (error.status) {
      case 400:
        if (action === 'upload') {
          return new StoreError('notPdf', 'Only PDF files can be uploaded.');
        }
        if (action === 'save') {
          return new StoreError(
            'invalid',
            'Some values cannot be saved. Correct the marked fields.',
            undefined,
            firstMessages(body.errors),
          );
        }
        break;
      case 401:
        this.session.expire();
        void this.router.navigateByUrl('/sign-in');
        return new StoreError('signedOut', 'You are signed out. Sign in again.');
      case 404:
        return new StoreError('other', 'This invoice was not found.');
      case 409: {
        const title = typeof body.title === 'string' ? body.title : didNotWork;
        if (Array.isArray(body.problems)) {
          return new StoreError('blocked', title, body.problems as Problem[]);
        }
        const kind = body.code === 'duplicateNeedsConfirmation' ? 'needsConfirmation' : 'conflict';
        return new StoreError(kind, title);
      }
      case 413:
        return new StoreError('tooLarge', 'That file is too large.');
    }
    return new StoreError('other', didNotWork);
  }
}

/** The API answers `{ "lines[0].description": ["...", "..."] }`. */
function firstMessages(errors: unknown): Record<string, string> | undefined {
  if (typeof errors !== 'object' || errors === null) {
    return undefined;
  }
  return Object.fromEntries(
    Object.entries(errors)
      .filter(([, messages]) => isListOfTexts(messages))
      .map(([field, messages]) => [field, messages[0]]),
  );
}

function isListOfTexts(value: unknown): boolean {
  return (
    Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === 'string')
  );
}
