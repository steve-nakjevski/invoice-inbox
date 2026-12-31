import { DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { Problem } from '../core/models';
import { Icon } from './icon';
import { titleAtLine } from './problem-note';

/** Under a line that doesn't add up: what the check has worked out. It works out nothing itself. */
@Component({
  selector: 'app-sum-box',
  imports: [DecimalPipe, Icon],
  template: `
    @let sum = problem().sum;
    <h3 [id]="titleId()"><app-icon name="warning" [size]="16" />{{ title() }}</h3>
    @if (changed()) {
      <p>Save and check to work it out again.</p>
    } @else if (sum) {
      <p class="row strong">
        <span
          >{{ quantity() | number: '1.0-4' }} × {{ unitPrice() | number: '1.2-4' }} adds up to</span
        >&ngsp;<span>{{ sum.expected | number: '1.2-2' }}</span>
      </p>
      <p class="row">
        <span>Amount on the invoice</span>&ngsp;<span>{{ sum.stated | number: '1.2-2' }}</span>
      </p>
      <p class="row difference">
        <span>Difference</span>&ngsp;<span>{{ sum.difference | number: '1.2-2' }}</span>
      </p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 3px;
      padding: 8px 9px 9px 12px;
      border: 1px solid var(--amber-line);
      border-radius: var(--radius-large);
      background: var(--amber-tint);
      font-size: 14.5px;
    }

    h3 {
      display: flex;
      align-items: center;
      gap: 7px;
      margin: 0;
      color: var(--amber);
      font-size: 14.5px;
      font-weight: 650;
    }

    p {
      margin: 0;
    }

    .row {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 0 12px;
    }

    .row span:last-child {
      margin-left: auto;
    }

    .strong {
      font-weight: 600;
    }

    .difference {
      margin-top: 1px;
      padding-top: 5px;
      border-top: 1px solid color-mix(in srgb, var(--ink) 20%, transparent);
      color: var(--amber);
      font-weight: 650;
    }
  `,
})
export class SumBox {
  readonly problem = input.required<Problem>();
  /** The number its line has now. */
  readonly line = input.required<number>();
  /** For the input it is about, so that the title is read out with it. */
  readonly titleId = input.required<string>();
  /** The form is no longer what was checked, so the numbers may be wrong by now. */
  readonly changed = input(false);
  /** Of the line, as they stand in the form. */
  readonly quantity = input.required<string>();
  readonly unitPrice = input.required<string>();

  protected readonly title = computed(() => titleAtLine(this.problem(), this.line()));
}
