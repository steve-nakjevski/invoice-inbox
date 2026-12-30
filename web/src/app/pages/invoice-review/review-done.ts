import { DecimalPipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import { InvoiceSummary } from '../../core/models';
import { Icon } from '../../ui/icon';
import { ignoreHeldEnter } from './next-step';

/** What follows a decision: the next invoice, or the way back when none is left. */
@Component({
  selector: 'app-review-done',
  imports: [DecimalPipe, Icon],
  // One button for both, so that it keeps the focus when the newest answer changes what comes next.
  template: `
    <h2>
      <app-icon name="ok" />
      Invoice {{ decision() }}
    </h2>
    @if (allDone()) {
      <p id="all-done">All done</p>
    }
    <button
      type="button"
      [attr.aria-describedby]="allDone() ? 'all-done' : null"
      (keydown)="ignoreHeldEnter($event)"
      (click)="$event.detail > 1 || goOn.emit()"
    >
      @if (next(); as next) {
        <span class="name">Next: {{ next.supplierName ?? next.originalFileName }}</span>
        @if (next.total !== null) {
          &ngsp;<span class="amount">{{ next.total | number: '1.2-2' }} {{ next.currency }}</span>
        }
      } @else {
        <span class="name">Back to the list</span>
      }
      <app-icon name="next" />
    </button>
  `,
  styles: `
    :host {
      position: sticky;
      bottom: 0;
      z-index: 1;
      display: block;
      padding: 14px max(16px, 50% - 380px) 18px;
      border-top: 1px solid var(--line);
      background: var(--accent-tint);
    }

    h2 {
      display: flex;
      align-items: center;
      gap: 7px;
      margin: 0;
      color: var(--accent);
      font-size: 16px;
      font-weight: 600;
      line-height: 1.45;
    }

    p {
      margin: 0 0 0 25px;
      color: var(--ink-2);
    }

    button {
      display: flex;
      align-items: center;
      gap: 14px;
      box-sizing: border-box;
      width: 100%;
      min-height: 50px;
      margin-top: 10px;
      padding: 8px 18px;
      border: 0;
      border-radius: var(--radius);
      background: var(--accent);
      color: var(--panel);
      font: 600 16px / 1.3 var(--mat-sys-body-large-font);
      text-align: left;
      cursor: pointer;
    }

    button:hover {
      background: var(--accent-dark);
    }

    .name {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .amount {
      font-size: 15px;
      font-weight: 450;
      white-space: nowrap;
      opacity: 0.88;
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
export class ReviewDone {
  readonly decision = input.required<'approved' | 'rejected'>();
  readonly next = input.required<InvoiceSummary | null>();
  /** True when no invoice waits any more. */
  readonly allDone = input.required<boolean>();

  /** To the next one, or to the list. Not for the second click of a double click on Approve. */
  readonly goOn = output();

  protected readonly ignoreHeldEnter = ignoreHeldEnter;
}
