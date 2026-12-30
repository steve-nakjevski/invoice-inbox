import { BreakpointObserver } from '@angular/cdk/layout';
import { Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { DomSanitizer } from '@angular/platform-browser';
import { InvoiceStore } from '../core/invoice-store';

/** The PDF next to its values. On a narrow window only a link to it: a phone does not load it twice. */
@Component({
  selector: 'app-pdf-pane',
  template: `
    <a target="_blank" rel="noopener" [href]="address()">
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M13.5 5H19v5.5M19 5l-8 8M10 6H6.5A1.5 1.5 0 0 0 5 7.5v10A1.5 1.5 0 0 0 6.5 19h10a1.5 1.5 0 0 0 1.5-1.5V14"
        />
      </svg>
      Open PDF in new tab
    </a>
    @if (wide()?.matches) {
      <iframe title="Invoice PDF" [src]="framed()"></iframe>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 0;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
      overflow: hidden;
    }

    a {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-large);
      color: var(--mat-sys-primary);
      font: var(--mat-sys-label-large);
      text-decoration: none;
    }

    a:hover {
      text-decoration: underline;
    }

    a:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: -4px;
    }

    svg {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    iframe {
      flex: 1;
      min-height: 0;
      border: 0;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }
  `,
})
export class PdfPane {
  private readonly store = inject(InvoiceStore);
  private readonly sanitizer = inject(DomSanitizer);

  readonly invoiceId = input.required<string>();

  /** From here on there is room for the PDF next to the values. The styles of the review page say the same. */
  protected readonly wide = toSignal(inject(BreakpointObserver).observe('(min-width: 1200px)'));
  protected readonly address = computed(() => this.store.fileUrl(this.invoiceId()));
  /**
   * Safe to trust: the address comes from the store, never from an invoice. Made once per invoice, because
   * a new one would load the PDF again.
   */
  protected readonly framed = computed(() =>
    this.sanitizer.bypassSecurityTrustResourceUrl(`${this.address()}#navpanes=0&view=FitH`),
  );
}
