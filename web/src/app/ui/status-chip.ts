import { Component, input } from '@angular/core';
import { InvoiceStatus } from '../core/models';

export const statusNames: Record<InvoiceStatus, string> = {
  needsReview: 'Needs review',
  processing: 'Processing',
  failed: 'Failed',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** The status of an invoice as a small label. */
@Component({
  selector: 'app-status-chip',
  template: '{{ names[status()] }}',
  host: { '[class]': 'status()' },
  styles: `
    :host {
      display: inline-block;
      padding: 4px 10px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
    }

    :host(.needsReview) {
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }

    :host(.failed) {
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }

    :host(.approved) {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }
  `,
})
export class StatusChip {
  readonly status = input.required<InvoiceStatus>();
  protected readonly names = statusNames;
}
