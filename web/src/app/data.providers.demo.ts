import { HashLocationStrategy, LocationStrategy } from '@angular/common';
import { Provider } from '@angular/core';
import { InvoiceStore } from './core/invoice-store';
import { Session } from './core/session';
import { DemoInvoiceStore } from './demo/demo-invoice-store';
import { DemoSession } from './demo/demo-session';

/** Takes the place of data.providers.ts in the build of the public demo: everything stays in the browser. */
export const DATA_PROVIDERS: Provider[] = [
  { provide: Session, useClass: DemoSession },
  { provide: InvoiceStore, useClass: DemoInvoiceStore },
  // The demo is on a plain file server, which knows only index.html. So the page stands behind a "#".
  { provide: LocationStrategy, useClass: HashLocationStrategy },
];
