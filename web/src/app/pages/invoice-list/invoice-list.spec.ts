import { TestBed } from '@angular/core/testing';
import { InvoiceList } from './invoice-list';

describe('InvoiceList', () => {
  it('shows the heading and says there are no invoices yet', async () => {
    const fixture = TestBed.createComponent(InvoiceList);
    await fixture.whenStable();
    const page: HTMLElement = fixture.nativeElement;

    expect(page.querySelector('h1')?.textContent).toBe('Invoices');
    expect(page.textContent).toContain('No invoices yet');
  });
});
