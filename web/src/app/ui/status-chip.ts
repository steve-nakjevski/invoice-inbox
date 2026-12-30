import { Component, input } from '@angular/core';
import { InvoiceStatus } from '../core/models';

export const statusNames: Record<InvoiceStatus, string> = {
  needsReview: 'Needs review',
  processing: 'Processing',
  failed: 'Failed',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** The status of an invoice. */
@Component({
  selector: 'app-status-chip',
  template: '{{ names[status()] }}',
  host: {
    '[class.failed]': "status() === 'failed'",
    '[class.approved]': "status() === 'approved'",
  },
  styles: `
    :host {
      display: inline-block;
      padding: 1px 8px;
      border-radius: 4px;
      background: var(--label);
      color: var(--ink-2);
      font: 550 12px / 19px var(--mat-sys-body-large-font);
      white-space: nowrap;
    }

    :host(.failed) {
      background: var(--red-tint);
      color: var(--red);
    }

    :host(.approved) {
      background: var(--accent-tint);
      color: var(--accent);
    }
  `,
})
export class StatusChip {
  readonly status = input.required<InvoiceStatus>();
  protected readonly names = statusNames;
}
