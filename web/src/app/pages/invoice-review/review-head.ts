import { DatePipe } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { InvoiceStore } from '../../core/invoice-store';
import { InvoiceDetail } from '../../core/models';
import { Icon } from '../../ui/icon';
import { StatusChip } from '../../ui/status-chip';

/** Which invoice this is, how it arrived, and the way to its PDF. */
@Component({
  selector: 'app-review-head',
  imports: [DatePipe, Icon, StatusChip],
  template: `
    @let shown = invoice();
    <app-status-chip [status]="shown.status" />
    <h1>{{ shown.supplierName ?? shown.originalFileName }}</h1>
    <p>
      <span
        >Received {{ shown.createdAt | date: dateFormat() }} by {{ shown.source
        }}{{ shown.enteredByHand ? ', typed in by hand' : '' }}</span
      >
      <a target="_blank" rel="noopener" [href]="address()">
        <app-icon name="open" [size]="15" />
        Open PDF in new tab
      </a>
    </p>
  `,
  styles: `
    :host {
      display: block;
    }

    app-status-chip {
      display: block;
      width: fit-content;
      margin-left: auto;
    }

    h1 {
      margin: 3px 0 0;
      font-size: 21px;
      font-weight: 600;
      line-height: 1.25;
      letter-spacing: -0.015em;
      overflow-wrap: anywhere;
    }

    p {
      display: flex;
      flex-wrap: wrap;
      gap: 0 14px;
      margin: 3px 0 15px;
      color: var(--muted);
      font-size: 13.5px;
    }

    a {
      display: flex;
      align-items: center;
      gap: 5px;
      border-radius: 4px;
      color: var(--accent);
      font-weight: 600;
      text-decoration: none;
    }

    a:hover {
      text-decoration: underline;
    }

    @media (max-height: 820px) {
      p {
        margin-bottom: 10px;
      }
    }
  `,
})
export class ReviewHead {
  private readonly store = inject(InvoiceStore);

  readonly invoice = input.required<InvoiceDetail>();

  protected readonly address = computed(() => this.store.fileUrl(this.invoice().id));
  /** The year only when it is not this one. */
  protected readonly dateFormat = computed(() =>
    new Date(this.invoice().createdAt).getFullYear() === new Date().getFullYear()
      ? 'd MMM'
      : 'd MMM yyyy',
  );
}
