import { BreakpointObserver } from '@angular/cdk/layout';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { FakeInvoiceStore } from '../../testing/fake-invoice-store';
import { InvoiceStore } from '../core/invoice-store';
import { PdfPane } from './pdf-pane';

describe('PdfPane', () => {
  it('has the PDF in the page only when the window is wide enough, and the link always', async () => {
    const wide = new BehaviorSubject({ matches: false });
    const observe = vi.fn(() => wide);
    TestBed.configureTestingModule({
      providers: [
        { provide: InvoiceStore, useValue: new FakeInvoiceStore() },
        { provide: BreakpointObserver, useValue: { observe } },
      ],
    });
    const fixture = TestBed.createComponent(PdfPane);
    fixture.componentRef.setInput('invoiceId', 'one');
    await fixture.whenStable();
    const pane: HTMLElement = fixture.nativeElement;

    expect(observe).toHaveBeenCalledExactlyOnceWith('(min-width: 1200px)');
    expect(pane.querySelector('iframe')).toBeNull();
    expect(pane.querySelector('a')!.textContent.trim()).toBe('Open PDF in new tab');

    wide.next({ matches: true });
    await fixture.whenStable();
    expect(pane.querySelector('iframe')!.getAttribute('src')).toMatch(/^\/files\/one#/);
    expect(pane.querySelector('a')!.getAttribute('href')).toBe('/files/one');
  });
});
