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
import { Problem } from '../../core/models';
import { Icon } from '../../ui/icon';
import { Note, noteAtField, ProblemNote } from '../../ui/problem-note';
import { SumBox } from '../../ui/sum-box';
import { changesOf, LineForm, lineForm, ProblemsByControl, refusalOf } from './invoice-form';
import { ReviewField } from './review-field';

/** The lines of the invoice: a table when there is room for one, otherwise one block per line. */
@Component({
  selector: 'app-review-lines',
  imports: [Icon, ProblemNote, ReviewField, SumBox],
  template: `
    <h2>Lines</h2>
    @for (note of notes(); track $index) {
      <app-problem-note [note]="note" />
    }
    <div class="lines" [class.decided]="decided()">
      @if (rows().length > 0) {
        <div class="line head" aria-hidden="true">
          <span>Description</span>
          <span class="number">Qty</span>
          <span class="number">Unit price</span>
          <span class="number">Amount</span>
        </div>
      }
      @for (row of rows(); track row) {
        @let field = 'lines[' + $index + '].';
        @let wrong = wrongAmount(row);
        @let sumId = 'line-sum-' + $index;
        <div class="line" role="group" [attr.aria-label]="'Line ' + ($index + 1)">
          <app-review-field
            class="description"
            label="Description"
            kind="long"
            [attr.data-field]="field + 'description'"
            [line]="$index + 1"
            [control]="row.controls.description"
            [problems]="problems()"
            [decided]="decided()"
            [locked]="locked()"
          />
          <app-review-field
            class="quantity"
            label="Quantity"
            kind="number"
            [attr.data-field]="field + 'quantity'"
            [line]="$index + 1"
            [control]="row.controls.quantity"
            [problems]="problems()"
            [decided]="decided()"
            [locked]="locked()"
          />
          <app-review-field
            class="price"
            label="Unit price"
            kind="number"
            [attr.data-field]="field + 'unitPrice'"
            [line]="$index + 1"
            [control]="row.controls.unitPrice"
            [problems]="problems()"
            [decided]="decided()"
            [locked]="locked()"
          />
          <app-review-field
            class="amount"
            label="Amount"
            kind="number"
            [attr.data-field]="field + 'amount'"
            [line]="$index + 1"
            [sumId]="wrong ? sumId : null"
            [control]="row.controls.amount"
            [problems]="problems()"
            [decided]="decided()"
            [locked]="locked()"
          />
          @if (!decided()) {
            <button
              type="button"
              class="remove"
              [attr.aria-disabled]="locked()"
              [attr.aria-label]="'Remove line ' + ($index + 1)"
              (click)="remove($index)"
            >
              <app-icon name="remove" [size]="16" />
            </button>
          }
          @if (wrong) {
            <app-sum-box
              [problem]="wrong"
              [line]="$index + 1"
              [titleId]="sumId"
              [changed]="changed()"
              [quantity]="row.controls.quantity.value"
              [unitPrice]="row.controls.unitPrice.value"
            />
          }
        </div>
      } @empty {
        @if (notes().length === 0) {
          <p>No lines.</p>
        }
      }
    </div>
    @if (!decided()) {
      <button
        type="button"
        class="add"
        data-field="lines"
        [attr.aria-disabled]="locked()"
        (click)="add()"
      >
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
      margin: 0 0 6px;
      font-size: 15px;
      font-weight: 650;
    }

    p {
      margin: 0;
      color: var(--muted);
    }

    .head {
      display: none;
      color: var(--muted);
      font-size: 13px;
      line-height: 19px;
    }

    .number {
      padding-right: 9px;
      text-align: right;
    }

    .decided .number {
      padding-right: 0;
    }

    .line:not(.head) {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 3fr) minmax(min-content, 4fr) minmax(min-content, 4fr);
      column-gap: 8px;
      padding: 10px 0 14px;
      border-top: 1px solid var(--line);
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
      --space: 8px;
      --input-space: 8px;
    }

    app-sum-box {
      grid-column: 1 / -1;
      margin-top: 8px;
    }

    button {
      padding: 0;
      border: 0;
      border-radius: 4px;
      background: none;
      font: inherit;
      cursor: pointer;
      scroll-margin-bottom: 130px;
    }

    button[aria-disabled='true'] {
      opacity: 0.5;
      cursor: default;
    }

    .remove {
      position: absolute;
      top: 1px;
      right: -4px;
      display: grid;
      place-items: center;
      width: 36px;
      height: 32px;
      color: var(--ink-2);
    }

    .remove:hover:not([aria-disabled='true']) {
      color: var(--red);
    }

    .add {
      padding: 4px 0;
      color: var(--accent);
      font-size: 14.5px;
      font-weight: 600;
    }

    .add::before {
      content: '+ ';
      content: '+ ' / '';
    }

    .add:hover:not([aria-disabled='true']) {
      text-decoration: underline;
    }

    @container lines (min-width: 420px) {
      /* The headings of the columns say it. */
      h2 {
        position: absolute;
        clip-path: inset(50%);
      }

      /* One grid for all lines, so that a long number makes its column wider in every line. */
      .lines {
        display: grid;
        grid-template-columns:
          minmax(90px, 1fr) minmax(44px, auto) minmax(70px, auto)
          minmax(78px, auto) 20px;
        gap: 5px;
      }

      .decided {
        grid-template-columns:
          minmax(90px, 1fr) minmax(44px, auto) minmax(70px, auto)
          minmax(78px, auto);
        gap: 9px 12px;
      }

      .lines > * {
        grid-column: 1 / -1;
      }

      .line,
      .line:not(.head) {
        display: grid;
        grid-template-columns: subgrid;
        /* The same as between the lines' own columns. */
        column-gap: normal;
        padding: 0;
        border: 0;
      }

      .head {
        margin-bottom: -2px;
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

      .remove {
        position: static;
        grid-row: 1;
        width: 24px;
        height: 34px;
        margin-inline: -2px;
      }

      app-sum-box {
        grid-column: 1 / 5;
        margin: 6px 0 5px;
      }
    }

    @media (max-height: 820px) {
      .remove {
        height: 32px;
      }
    }
  `,
})
export class ReviewLines {
  readonly lines = input.required<FormArray<LineForm>>();
  readonly problems = input.required<ProblemsByControl>();
  /** The form is no longer what was checked. */
  readonly changed = input(false);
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
    const problems = (this.problems().get(this.lines()) ?? []).map((problem) =>
      noteAtField(problem),
    );
    return refusal === null ? problems : [{ message: refusal, level: 'blocking' }, ...problems];
  });

  protected wrongAmount(row: LineForm): Problem | undefined {
    return this.problems()
      .get(row.controls.amount)
      ?.find(({ code }) => code === 'lineMismatch');
  }

  protected add(): void {
    if (this.locked()) {
      return;
    }
    this.lines().push(lineForm());
    this.focus(() => [...this.element.querySelectorAll('textarea')].at(-1));
  }

  protected remove(index: number): void {
    if (this.locked()) {
      return;
    }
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
