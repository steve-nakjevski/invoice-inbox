import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { InvoiceStore } from '../core/invoice-store';

/** The PDF next to its values. Nothing on a narrow window: there the link in the head opens it. */
@Component({
  selector: 'app-pdf-pane',
  template: `
    @if (wide()?.matches) {
      <!-- A new frame for each PDF: another address in the same one would be a step for the browser's Back. -->
      @for (address of [framed()]; track address) {
        <iframe title="Invoice PDF" [src]="address"></iframe>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      min-height: 0;
      /* As dark as the viewer around the page. */
      background: #2b2b2b;
    }

    :host(:empty) {
      display: none;
    }

    iframe {
      flex: 1;
      min-width: 0;
      border: 0;
    }
  `,
})
export class PdfPane {
  private readonly store = inject(InvoiceStore);
  private readonly sanitizer = inject(DomSanitizer);

  readonly invoiceId = input.required<string>();

  /** From here on there is room for the PDF next to the values. The styles of the review page say the same. */
  protected readonly wide = toSignal(inject(BreakpointObserver).observe('(min-width: 1200px)'));
  /**
   * Without the bar of the viewer. Safe to trust: the address comes from the store, never from an invoice. Made once per invoice, because
   * a new one would load the PDF again.
   */
  protected readonly framed = computed(() =>
    this.sanitizer.bypassSecurityTrustResourceUrl(
      `${this.store.fileUrl(this.invoiceId())}#toolbar=0&navpanes=0&view=FitH`,
    ),
  );
}
