import {
  afterNextRender,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
} from '@angular/core';
import { FormArray } from '@angular/forms';
import { MatButton, MatIconButton } from '@angular/material/button';
import { Note, ProblemNote } from '../../ui/problem-note';
import { changesOf, LineForm, lineForm, ProblemsByControl, refusalOf } from './invoice-form';
import { ReviewField } from './review-field';

/** The lines of the invoice: a table when there is room for one, otherwise one block per line. */
@Component({
  selector: 'app-review-lines',
  imports: [MatButton, MatIconButton, ProblemNote, ReviewField],
  template: `
    <h2>Lines</h2>
    @for (note of notes(); track $index) {
      <app-problem-note [note]="note" />
    }
    <div class="lines" [class.fixed]="decided()">
      @if (rows().length > 0) {
        <div class="line head" aria-hidden="true">
          <span>Description</span>
          <span class="number">Quantity</span>
          <span class="number">Unit price</span>
          <span class="number">Amount</span>
        </div>
      }
      @for (row of rows(); track row) {
        <div class="line" role="group" [attr.aria-label]="'Line ' + ($index + 1)">
          <app-review-field
            class="description"
            label="Description"
            kind="long"
            [control]="row.controls.description"
            [problems]="problems()"
            [locked]="locked()"
          />
          <app-review-field
            class="quantity"
            label="Quantity"
            kind="number"
            [control]="row.controls.quantity"
            [problems]="problems()"
            [locked]="locked()"
          />
          <app-review-field
            class="price"
            label="Unit price"
            kind="number"
            [control]="row.controls.unitPrice"
            [problems]="problems()"
            [locked]="locked()"
          />
          <app-review-field
            class="amount"
            label="Amount"
            kind="number"
            [control]="row.controls.amount"
            [problems]="problems()"
            [locked]="locked()"
          />
          @if (!decided()) {
            <button
              matIconButton
              type="button"
              class="remove"
              disabledInteractive
              [disabled]="locked()"
              [attr.aria-label]="'Remove line ' + ($index + 1)"
              (click)="remove($index)"
            >
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="m7 7 10 10M17 7 7 17" />
              </svg>
            </button>
          }
        </div>
      } @empty {
        <p>No lines.</p>
      }
    </div>
    @if (!decided()) {
      <button
        matButton
        type="button"
        class="add"
        disabledInteractive
        [disabled]="locked()"
        (click)="add()"
      >
        <svg matButtonIcon viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add line
      </button>
    }
  `,
  styles: `
    :host {
      display: block;
      container: lines / inline-size;
    }

    h2 {
      margin: 0 0 8px;
      font: 700 16px / 1.3 var(--mat-sys-body-large-font);
    }

    p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }

    .head {
      display: none;
      color: var(--mat-sys-on-surface-variant);
      font: 600 13px / 1.3 var(--mat-sys-body-large-font);
    }

    .number {
      text-align: right;
    }

    .line:not(.head) {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 3fr) minmax(0, 4fr) minmax(0, 4fr);
      column-gap: 8px;
      padding: 12px 0 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
    }

    /* Where the label goes. The input goes under it, and the notes under both. */
    .description {
      --row: 1;
      --column: 1 / -1;
    }

    .quantity,
    .price,
    .amount {
      --row: 4;
      --space: 12px;
    }

    .remove {
      position: absolute;
      top: -2px;
      right: 0;
    }

    .add {
      margin: 4px 0 0 -12px;
    }

    button {
      scroll-margin-bottom: 96px;
    }

    svg {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
    }

    @container lines (min-width: 560px) {
      /* The headings of the columns say it. */
      h2 {
        position: absolute;
        clip-path: inset(50%);
      }

      .lines {
        --columns: minmax(0, 1fr) 72px 96px 104px 30px;
      }

      .fixed {
        --columns: minmax(0, 1fr) 72px 96px 104px;
      }

      .line,
      .line:not(.head) {
        display: grid;
        grid-template-columns: var(--columns);
        gap: 0 6px;
        padding: 0 0 6px;
        border: 0;
      }

      .line.head {
        padding-bottom: 4px;
      }

      .description {
        --notes-column: 1 / -1;
      }

      .quantity {
        --notes-column: 1 / 3;
      }

      .price {
        --notes-column: 1 / 4;
      }

      .amount {
        --notes-column: 1 / 5;
      }

      /* Not static: what the button lays over itself for clicks would cover the whole line. */
      .remove {
        position: relative;
        top: 4px;
        grid-row: 1;
        margin-left: -2px;
      }
    }
  `,
})
export class ReviewLines {
  readonly lines = input.required<FormArray<LineForm>>();
  readonly problems = input.required<ProblemsByControl>();
  /** Approved or rejected: only to be read. */
  readonly decided = input(false);
  readonly locked = input(false);

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  private readonly changes = changesOf(this.lines);
  protected readonly rows = computed(() => {
    this.changes();
    return [...this.lines().controls];
  });
  protected readonly notes = computed<readonly Note[]>(() => {
    this.changes();
    const refusal = refusalOf(this.lines());
    const problems = this.problems().get(this.lines()) ?? [];
    return refusal === null ? problems : [{ message: refusal, blocksApproval: true }, ...problems];
  });

  protected add(): void {
    this.lines().push(lineForm());
    this.focus(() => [...this.element.querySelectorAll('textarea')].at(-1));
  }

  protected remove(index: number): void {
    this.lines().removeAt(index);
    // The button that was pressed is gone: go on with the next line, or the one before it.
    this.focus(() => {
      const buttons = this.element.querySelectorAll<HTMLElement>('.remove');
      return buttons[Math.min(index, buttons.length - 1)] ?? this.element.querySelector('.add');
    });
  }

  private focus(find: () => HTMLElement | undefined): void {
    afterNextRender({ read: () => find()?.focus() }, { injector: this.injector });
  }
}
