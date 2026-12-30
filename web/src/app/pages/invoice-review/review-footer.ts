import { Component, computed, input, output } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { InvoiceDetail } from '../../core/models';
import { ignoreHeldEnter, NextStep, nextStep, NextStepButton } from './next-step';

/** What stands beside Approve. Approve is off for as long as it is blocking, and never without a reason. */
export function stepBefore(invoice: InvoiceDetail, changed: boolean): NextStep | null {
  const step = nextStep(invoice.problems, changed);
  return invoice.canApprove || step?.level === 'blocking'
    ? step
    : { text: 'This invoice cannot be approved', field: null, level: 'blocking' };
}

/** What can be done with an invoice that waits for review. */
@Component({
  selector: 'footer[app-review-footer]',
  imports: [MatButton, NextStepButton],
  template: `
    <button
      matButton
      type="button"
      class="reject"
      disabledInteractive
      [disabled]="locked()"
      (click)="reject.emit()"
    >
      Reject
    </button>
    <button
      #saveButton
      matButton="outlined"
      type="button"
      class="save"
      disabledInteractive
      [disabled]="locked() || !changed()"
      (click)="save.emit()"
    >
      Save and check
    </button>
    <div class="decide">
      @if (step(); as step) {
        <app-next-step
          [step]="step"
          [within]="card()"
          [otherwise]="changed() ? saveButton : card()"
        />
      }
      <button
        matButton="filled"
        type="button"
        disabledInteractive
        [disabled]="locked() || step()?.level === 'blocking'"
        [attr.aria-describedby]="step() ? 'next-step' : null"
        (keydown)="ignoreHeldEnter($event)"
        (click)="$event.detail > 1 || approve.emit()"
      >
        Approve
      </button>
    </div>
  `,
  styles: `
    :host {
      position: sticky;
      bottom: 0;
      z-index: 1;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 12px max(16px, 50% - 380px);
      border-top: 1px solid var(--line);
      background: var(--panel);
      --mat-button-filled-horizontal-padding: 13px;
      --mat-button-outlined-horizontal-padding: 13px;
      --mat-button-outlined-disabled-outline-color: transparent;
      --mat-button-outlined-disabled-label-text-color: var(
        --mat-button-filled-disabled-label-text-color
      );
    }

    button {
      flex-shrink: 0;
      white-space: nowrap;
    }

    .save[aria-disabled='true'] {
      background: var(--label);
    }

    .reject {
      margin-left: -10px;
      --mat-button-text-label-text-color: var(--ink);
      --mat-button-text-label-text-weight: 600;
    }

    .reject:hover:not([aria-disabled='true']) {
      --mat-button-text-label-text-color: var(--red);
      --mat-button-text-state-layer-color: var(--red);
    }

    /* Together, also when there is not enough room for all in one row. */
    .decide {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-left: auto;
    }

    @media (min-width: 1200px) {
      :host {
        position: static;
        padding-inline: 22px;
      }
    }

    @media (max-height: 820px) {
      :host {
        padding-block: 10px;
      }
    }
  `,
})
export class ReviewFooter {
  readonly invoice = input.required<InvoiceDetail>();
  /** True while the form has something that is not saved. */
  readonly changed = input.required<boolean>();
  /** True while nothing may be pressed. */
  readonly locked = input.required<boolean>();
  /** Where the fields are. */
  readonly card = input.required<HTMLElement>();

  readonly reject = output();
  readonly save = output();
  /** Not for the second click of a double click: the first may have opened this invoice. */
  readonly approve = output();

  protected readonly ignoreHeldEnter = ignoreHeldEnter;
  protected readonly step = computed(() => stepBefore(this.invoice(), this.changed()));
}
