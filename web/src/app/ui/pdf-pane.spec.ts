import { BreakpointObserver } from '@angular/cdk/layout';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { FakeInvoiceStore } from '../../testing/fake-invoice-store';
import { InvoiceStore } from '../core/invoice-store';
import { PdfPane } from './pdf-pane';

describe('PdfPane', () => {
  it('has the PDF in the page only when the window is wide enough, without the bar of the viewer', async () => {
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

    wide.next({ matches: true });
    await fixture.whenStable();
    expect(pane.querySelector('iframe')!.getAttribute('src')).toBe(
      '/files/one#toolbar=0&navpanes=0&view=FitH',
    );

    // Another PDF gets a frame of its own: a new address in the old one would be a step for the browser's Back.
    const frame = pane.querySelector('iframe')!;
    fixture.componentRef.setInput('invoiceId', 'two');
    await fixture.whenStable();
    expect(frame.isConnected).toBe(false);
    expect(frame.getAttribute('src')).toContain('/files/one#');
    expect(pane.querySelectorAll('iframe')).toHaveLength(1);
    expect(pane.querySelector('iframe')!.getAttribute('src')).toContain('/files/two#');
  });
});
