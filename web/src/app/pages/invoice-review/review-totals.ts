import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { AbstractControl } from '@angular/forms';
import { Icon } from '../../ui/icon';
import { InvoiceForm, ProblemsByControl } from './invoice-form';
import { ReviewField } from './review-field';

/**
 * Subtotal, tax and total. When one of them doesn't add up, they stand in a red box together with what the
 * check has worked out. The inputs stay the same ones: somebody may be typing in them.
 */
@Component({
  selector: 'app-review-totals',
  imports: [DecimalPipe, Icon, ReviewField],
  template: `
    @let fields = form().controls;
    @let wrongSubtotal = subtotalProblem();
    @let wrongTotal = totalProblem();
    @if (wrongSubtotal) {
      <h2 id="subtotal-sum"><app-icon name="blocking" />{{ wrongSubtotal.title }}</h2>
    }
    @if (wrongTotal) {
      <h2 id="total-sum"><app-icon name="blocking" />{{ wrongTotal.title }}</h2>
    }

    @if (!changed() && wrongSubtotal?.sum; as sum) {
      <p class="row">
        <span>Lines add up to</span>&ngsp;<span>{{ sum.expected | number: '1.2-2' }}</span>
      </p>
    }
    <app-review-field
      data-field="subtotal"
      class="beside"
      kind="number"
      [class.strong]="wrongSubtotal"
      [label]="wrongSubtotal ? 'Subtotal on the invoice' : 'Subtotal'"
      [sumId]="wrongSubtotal ? 'subtotal-sum' : null"
      [control]="fields.subtotal"
      [problems]="problems()"
      [decided]="decided()"
      [locked]="locked()"
    />
    @if (!changed() && wrongSubtotal?.sum; as sum) {
      <p class="row difference last">
        <span>Difference</span>&ngsp;<span>{{ sum.difference | number: '1.2-2' }}</span>
      </p>
    }
    <app-review-field
      data-field="tax"
      class="beside"
      label="Tax"
      kind="number"
      [control]="fields.tax"
      [problems]="problems()"
      [decided]="decided()"
      [locked]="locked()"
    />
    @if (!changed() && wrongTotal?.sum; as sum) {
      <p class="row line">
        <span>Adds up to</span>&ngsp;<span>{{ sum.expected | number: '1.2-2' }}</span>
      </p>
    }
    <app-review-field
      data-field="total"
      class="beside strong total"
      kind="number"
      [label]="wrongTotal ? 'Total on the invoice' : 'Total'"
      [sumId]="wrongTotal ? 'total-sum' : null"
      [control]="fields.total"
      [problems]="problems()"
      [decided]="decided()"
      [locked]="locked()"
    />
    @if (!changed() && wrongTotal?.sum; as sum) {
      <p class="row difference">
        <span>Difference</span>&ngsp;<span>{{ sum.difference | number: '1.2-2' }}</span>
      </p>
    }
    @if (changed() && (wrongSubtotal || wrongTotal)) {
      <p>Save and check to work it out again.</p>
    }
  `,
  host: {
    '[class.wrong]': '!!subtotalProblem() || !!totalProblem()',
    '[class.decided]': 'decided()',
  },
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 5px;
      padding-right: 25px;
      font-size: 14.5px;
    }

    :host(.decided) {
      padding-right: 0;
    }

    :host(.wrong) {
      padding: 9px 24px 10px 12px;
      border: 1px solid var(--red-line);
      border-radius: var(--radius-large);
      background: var(--red-tint);
    }

    h2 {
      display: flex;
      align-items: center;
      gap: 7px;
      margin: 0;
      color: var(--red);
      font-size: 15px;
      font-weight: 650;
    }

    p {
      margin: 0;
    }

    .row {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding-right: 11px;
      font-weight: 600;
    }

    .line,
    .difference {
      padding-top: 5px;
      border-top: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
    }

    .line {
      margin-top: 2px;
    }

    .difference {
      margin-top: 1px;
      color: var(--red);
      font-weight: 650;
    }

    /* Something else follows. */
    .last {
      margin-bottom: 4px;
    }

    @media (max-height: 820px) {
      :host {
        gap: 3px;
      }

      :host(.wrong) {
        padding-block: 7px;
      }
    }

    /* No room is kept for the buttons that remove a line: here they stand above it. */
    @container (max-width: 419.98px) {
      :host {
        padding-right: 0;
      }

      :host(.wrong) {
        padding-right: 12px;
      }
    }
  `,
})
export class ReviewTotals {
  readonly form = input.required<InvoiceForm>();
  readonly problems = input.required<ProblemsByControl>();
  /** The form is no longer what was checked, so the numbers may be wrong by now. */
  readonly changed = input(false);
  readonly decided = input(false);
  readonly locked = input(false);

  protected readonly subtotalProblem = computed(() => this.wrong(this.form().controls.subtotal));
  protected readonly totalProblem = computed(() => this.wrong(this.form().controls.total));

  private wrong(control: AbstractControl) {
    return this.problems()
      .get(control)
      ?.find(({ code }) => code === 'totalsMismatch');
  }
}
