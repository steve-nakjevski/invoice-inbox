import { Component, input } from '@angular/core';
import { InvoiceStatus } from '../core/models';

export const statusNames: Record<InvoiceStatus, string> = {
  needsReview: 'Needs review',
  processing: 'Processing',
  failed: 'Failed',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** The status of an invoice, as if stamped on it. */
@Component({
  selector: 'app-status-chip',
  template: '{{ names[status()] }}',
  styles: `
    :host {
      display: inline-block;
      padding: 2px 9px;
      border: 2px solid currentColor;
      border-radius: var(--mat-sys-corner-small);
      font: 700 15px / 1.3 var(--mat-sys-body-large-font);
      white-space: nowrap;
    }
  `,
})
export class StatusChip {
  readonly status = input.required<InvoiceStatus>();
  protected readonly names = statusNames;
}
