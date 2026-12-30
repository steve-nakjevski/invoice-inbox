import { Injectable, signal } from '@angular/core';
import { InvoiceView } from './models';

/** What the open page asks of the header above it. */
@Injectable({ providedIn: 'root' })
export class PageHeader {
  /** The tab that "All invoices" leads to. Null on the list itself. */
  readonly back = signal<InvoiceView | null>(null);
}
