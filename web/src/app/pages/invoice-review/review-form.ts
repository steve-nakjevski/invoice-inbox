import { Component, input } from '@angular/core';
import { InvoiceForm, ProblemsByControl } from './invoice-form';
import { ReviewField } from './review-field';
import { ReviewLines } from './review-lines';
import { ReviewTotals } from './review-totals';

/** All values of an invoice, to be corrected or, once it is decided, only to be read. */
@Component({
  selector: 'app-review-form',
  imports: [ReviewField, ReviewLines, ReviewTotals],
  template: `
    @let fields = form().controls;
    <div class="fields" [class.decided]="decided()">
      <app-review-field
        data-field="supplierName"
        class="supplier"
        label="Supplier"
        [control]="fields.supplierName"
        [problems]="problems()"
        [decided]="decided()"
        [locked]="locked()"
      />
      <app-review-field
        data-field="invoiceNumber"
        class="invoice-number"
        label="Invoice number"
        [control]="fields.invoiceNumber"
        [problems]="problems()"
        [decided]="decided()"
        [locked]="locked()"
      />
      <app-review-field
        data-field="invoiceDate"
        label="Invoice date"
        kind="date"
        [control]="fields.invoiceDate"
        [problems]="problems()"
        [decided]="decided()"
        [locked]="locked()"
      />
      <app-review-field
        data-field="dueDate"
        label="Due date"
        kind="date"
        [control]="fields.dueDate"
        [problems]="problems()"
        [decided]="decided()"
        [locked]="locked()"
      />
      <app-review-field
        data-field="currency"
        label="Currency"
        [control]="fields.currency"
        [problems]="problems()"
        [decided]="decided()"
        [locked]="locked()"
      />
    </div>

    <app-review-lines
      [lines]="fields.lines"
      [problems]="problems()"
      [changed]="changed()"
      [decided]="decided()"
      [locked]="locked()"
    />

    <app-review-totals
      [form]="form()"
      [problems]="problems()"
      [changed]="changed()"
      [decided]="decided()"
      [locked]="locked()"
    />
  `,
  styles: `
    :host {
      display: block;
      container-type: inline-size;
    }

    .fields {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 11px 10px;
    }

    .decided {
      row-gap: 12px;
    }

    .supplier,
    .invoice-number {
      grid-column: 1 / -1;
    }

    app-review-lines {
      margin: 16px 0 14px;
    }

    @media (max-height: 820px) {
      .fields {
        row-gap: 8px;
      }

      app-review-lines {
        margin: 11px 0 9px;
      }
    }

    @container (min-width: 420px) {
      .fields {
        grid-template-columns: repeat(6, minmax(0, 1fr));
      }

      .fields > * {
        grid-column: span 2;
      }

      .fields > .supplier {
        grid-column: span 4;
      }
    }
  `,
})
export class ReviewForm {
  readonly form = input.required<InvoiceForm>();
  readonly problems = input.required<ProblemsByControl>();
  /** The form is no longer what was checked. */
  readonly changed = input(false);
  readonly decided = input(false);
  /** Nothing can be typed at the moment. */
  readonly locked = input(false);
}
