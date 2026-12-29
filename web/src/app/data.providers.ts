import { Provider } from '@angular/core';
import { HttpInvoiceStore } from './core/http-invoice-store';
import { HttpSession } from './core/http-session';
import { InvoiceStore } from './core/invoice-store';
import { Session } from './core/session';

/** Where the app gets its data from. */
export const DATA_PROVIDERS: Provider[] = [
  { provide: Session, useClass: HttpSession },
  { provide: InvoiceStore, useClass: HttpInvoiceStore },
];
