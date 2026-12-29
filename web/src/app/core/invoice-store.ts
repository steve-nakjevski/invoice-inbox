import { Observable } from 'rxjs';
import { InvoiceDetail, InvoiceFields, InvoiceList, InvoiceStatus, InvoiceSummary } from './models';

/** The invoices as the pages see them. Every failed call ends in a StoreError. */
export abstract class InvoiceStore {
  /** False in the demo. */
  abstract readonly canUploadFiles: boolean;

  abstract list(status: InvoiceStatus): Observable<InvoiceList>;
  abstract get(id: string): Observable<InvoiceDetail>;
  abstract upload(file: File): Observable<InvoiceSummary>;
  /** Only the demo build supports this. */
  abstract addSample(): Observable<InvoiceSummary>;
  /** The version is the one of the invoice the person was looking at. */
  abstract save(id: string, version: number, fields: InvoiceFields): Observable<InvoiceDetail>;
  /** confirmDuplicate is true only after "Approve anyway". */
  abstract approve(
    id: string,
    version: number,
    confirmDuplicate?: boolean,
  ): Observable<InvoiceDetail>;
  abstract reject(id: string, version: number): Observable<InvoiceDetail>;
  abstract retry(id: string): Observable<InvoiceSummary>;
  abstract enterByHand(id: string): Observable<InvoiceDetail>;
  abstract fileUrl(id: string): string;
  /** Starts a download once it is clear that the person is still signed in. */
  abstract exportCsv(): Observable<void>;
  /** Only the demo build supports this. */
  abstract reset(): void;
}
