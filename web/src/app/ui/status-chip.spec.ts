import { TestBed } from '@angular/core/testing';
import { InvoiceStatus } from '../core/models';
import { StatusChip } from './status-chip';

describe('StatusChip', () => {
  it.each<[InvoiceStatus, string]>([
    ['needsReview', 'Needs review'],
    ['processing', 'Processing'],
    ['failed', 'Failed'],
    ['approved', 'Approved'],
    ['rejected', 'Rejected'],
  ])('names the status %s "%s"', async (status, name) => {
    const fixture = TestBed.createComponent(StatusChip);
    fixture.componentRef.setInput('status', status);
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).textContent.trim()).toBe(name);
  });
});
