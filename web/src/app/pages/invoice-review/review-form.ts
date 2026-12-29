import { Component, input } from '@angular/core';
import { InvoiceForm, ProblemsByControl } from './invoice-form';
import { ReviewField } from './review-field';
import { ReviewLines } from './review-lines';

/** All values of an invoice, to be corrected or, once it is decided, only to be read. */
@Component({
  selector: 'app-review-form',
  imports: [ReviewField, ReviewLines],
  template: `
    @let fields = form().controls;
    <div class="fields">
      <app-review-field
        class="half"
        label="Supplier"
        [control]="fields.supplierName"
        [problems]="problems()"
        [locked]="locked()"
      />
      <app-review-field
        class="half"
        label="Invoice number"
        [control]="fields.invoiceNumber"
        [problems]="problems()"
        [locked]="locked()"
      />
      <app-review-field
        label="Invoice date"
        [kind]="decided() ? 'text' : 'date'"
        [control]="fields.invoiceDate"
        [problems]="problems()"
        [locked]="locked()"
      />
      <app-review-field
        label="Due date"
        [kind]="decided() ? 'text' : 'date'"
        [control]="fields.dueDate"
        [problems]="problems()"
        [locked]="locked()"
      />
      <app-review-field
        label="Currency"
        [control]="fields.currency"
        [problems]="problems()"
        [locked]="locked()"
      />
    </div>

    <app-review-lines
      [lines]="fields.lines"
      [problems]="problems()"
      [decided]="decided()"
      [locked]="locked()"
    />

    <div class="fields totals">
      <app-review-field
        label="Subtotal"
        kind="number"
        [control]="fields.subtotal"
        [problems]="problems()"
        [locked]="locked()"
      />
      <app-review-field
        label="Tax"
        kind="number"
        [control]="fields.tax"
        [problems]="problems()"
        [locked]="locked()"
      />
      <app-review-field
        class="total"
        label="Total"
        kind="number"
        [control]="fields.total"
        [problems]="problems()"
        [locked]="locked()"
      />
    </div>
  `,
  styles: `
    :host {
      display: grid;
      gap: 20px;
      container-type: inline-size;
    }

    .fields {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px 12px;
    }

    .half,
    .total {
      grid-column: 1 / -1;
    }

    .totals {
      padding-top: 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }

    .total {
      --mat-form-field-container-text-weight: 600;
    }

    @container (max-width: 279px) {
      .fields {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    @container (min-width: 480px) {
      .fields {
        grid-template-columns: repeat(6, minmax(0, 1fr));
      }

      .fields > :is(*, .total) {
        grid-column: span 2;
      }

      .fields > .half {
        grid-column: span 3;
      }
    }
  `,
})
export class ReviewForm {
  readonly form = input.required<InvoiceForm>();
  readonly problems = input.required<ProblemsByControl>();
  readonly decided = input(false);
  /** Nothing can be typed at the moment. */
  readonly locked = input(false);
}
