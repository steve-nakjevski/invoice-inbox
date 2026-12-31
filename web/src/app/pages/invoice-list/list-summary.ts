import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { Waiting } from '../../core/models';
import { Icon } from '../../ui/icon';

/** What is waiting for review in one sentence, how much money it is, and the way to the first invoice. */
@Component({
  selector: 'app-list-summary',
  imports: [DecimalPipe, Icon, MatButton, RouterLink],
  template: `
    <div>
      <h1>{{ sentence() }}</h1>
      @if (waiting().totals.length > 0) {
        <p>
          <span>Total waiting</span>
          @for (sum of waiting().totals; track sum.currency) {
            &ngsp;<span
              ><b>{{ sum.total | number: '1.2-2' }}</b> {{ sum.currency }}</span
            >
          }
        </p>
      }
    </div>
    @if (waiting().firstId; as id) {
      <a matButton="filled" [routerLink]="['/invoices', id]">
        <span class="next">Review next <app-icon name="next" /></span>
      </a>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px 24px;
    }

    div {
      flex: 1 1 0;
      min-width: min(100%, 400px);
    }

    h1 {
      margin: 0;
      font: 600 30px / 1.2 var(--mat-sys-body-large-font);
      letter-spacing: -0.022em;
    }

    p {
      display: flex;
      flex-wrap: wrap;
      gap: 2px 22px;
      margin: 8px 0 0;
      color: var(--muted);
    }

    b {
      color: var(--ink);
      font-weight: 600;
    }

    a {
      --mat-button-filled-container-height: 48px;
      --mat-button-filled-container-shape: var(--radius-large);
      --mat-button-filled-horizontal-padding: 22px;
      --mat-button-filled-label-text-size: 16px;
    }

    .next {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    @media (max-width: 719px) {
      h1 {
        font-size: 24px;
      }

      a {
        flex: 1;
      }
    }
  `,
})
export class ListSummary {
  /** How many invoices wait for review. */
  readonly count = input.required<number>();
  readonly waiting = input.required<Waiting>();

  protected readonly sentence = computed(() => {
    const count = this.count();
    if (count === 0) {
      return 'No invoices waiting';
    }
    const invoices = count === 1 ? '1 invoice' : `${count} invoices`;
    return `${invoices} waiting, ${this.waiting().withProblems || 'none'} with problems`;
  });
}
