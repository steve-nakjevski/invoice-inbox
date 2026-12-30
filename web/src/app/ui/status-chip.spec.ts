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

  it.each<[InvoiceStatus, string]>([
    ['needsReview', ''],
    ['processing', ''],
    ['failed', 'failed'],
    ['approved', 'approved'],
    ['rejected', ''],
  ])('has a colour of its own only for what failed or is approved: %s', async (status, tone) => {
    const fixture = TestBed.createComponent(StatusChip);
    fixture.componentRef.setInput('status', status);
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).className).toBe(tone);
  });
});
