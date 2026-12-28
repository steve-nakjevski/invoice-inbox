import { Component } from '@angular/core';

@Component({
  selector: 'app-invoice-list',
  template: `
    <h1>Invoices</h1>
    <p>No invoices yet</p>
  `,
  styles: `
    h1 {
      margin: 0 0 8px;
      font: var(--mat-sys-headline-small);
    }

    p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }
  `,
})
export class InvoiceList {}
