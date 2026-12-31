import { Component, computed, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { worstLevel } from '../../core/models';
import { Note, noteAtField, ProblemNote } from '../../ui/problem-note';
import { changesOf, dateMax, dateMin, ProblemsByControl, refusalOf, refuse } from './invoice-form';

const halfDate = 'Enter the whole date, or clear it.';
let fields = 0;

/** One value of the invoice: its label, its input, and under it what is wrong with it. */
@Component({
  selector: 'app-review-field',
  imports: [ProblemNote, ReactiveFormsModule],
  template: `
    <div class="label">
      <label [for]="id">{{ label() }}</label>
      @if (isNew(); as supplier) {
        &ngsp;<span class="new" [id]="newId">{{ supplier.title }}</span>
      }
    </div>
    @switch (decided() && kind() === 'date' ? 'text' : kind()) {
      @case ('long') {
        <textarea
          class="input"
          rows="1"
          [id]="id"
          [formControl]="control()"
          [readonly]="locked()"
          [attr.aria-invalid]="mark() === 'blocking'"
          [attr.aria-describedby]="describedBy()"
        ></textarea>
      }
      @case ('date') {
        <input
          class="input"
          type="date"
          [id]="id"
          [min]="dateMin"
          [max]="dateMax"
          [formControl]="control()"
          [readonly]="locked()"
          [attr.aria-invalid]="mark() === 'blocking'"
          [attr.aria-describedby]="describedBy()"
          (blur)="checkDate($event)"
        />
      }
      @default {
        <input
          class="input"
          autocomplete="off"
          [id]="id"
          [attr.inputmode]="kind() === 'number' ? 'decimal' : null"
          [formControl]="control()"
          [readonly]="locked()"
          [attr.aria-invalid]="mark() === 'blocking'"
          [attr.aria-describedby]="describedBy()"
        />
      }
    }
    <!-- Read out with the field. What a save has found, the page says by itself. -->
    <div class="notes" [id]="notesId">
      @for (note of notes(); track $index) {
        <app-problem-note [note]="note" />
      }
    </div>
  `,
  host: {
    '[class.numeric]': "kind() === 'number'",
    '[class.decided]': 'decided()',
    '[class.blocking]': "mark() === 'blocking'",
    '[class.warning]': "mark() === 'warning'",
    '[class.sum]': 'sumId() !== null',
  },
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .label {
      margin-bottom: 3px;
      color: var(--muted);
      font-size: 13px;
      line-height: 19px;
    }

    .new {
      display: inline-block;
      margin-left: 3px;
      padding: 0 6px;
      border-radius: 4px;
      background: var(--label);
      color: var(--ink-2);
      font-size: 12px;
      font-weight: 550;
      line-height: 17px;
    }

    .input {
      display: block;
      min-width: 0;
      height: var(--input-height, 34px);
      padding: 0 var(--input-space, 10px);
      /* Never under the bar with the buttons when it gets the focus. */
      scroll-margin: 80px 0 130px;
    }

    /* As high as its text. */
    textarea.input {
      height: auto;
      min-height: var(--input-height, 34px);
      max-height: 6lh;
      padding-block: var(--text-space, 6.5px);
      line-height: 19px;
      field-sizing: content;
      resize: none;
    }

    :host(:is(.blocking, .warning)) .input {
      --mark: var(--red);
      padding-inline: calc(var(--input-space, 10px) - 1px);
      border: 2px solid var(--mark);
    }

    :host(.warning) .input {
      --mark: var(--amber-edge);
    }

    :host(:is(.blocking, .warning)) .input:focus {
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--mark) 22%, transparent);
    }

    :host(:is(.sum, .total)) .input {
      font-weight: 700;
    }

    :host(.numeric) .input {
      text-align: right;
    }

    .notes {
      display: grid;
      gap: 2px;
    }

    :host(.numeric) .notes {
      justify-items: end;
    }

    app-problem-note:first-child {
      margin-top: 4px;
    }

    /* The label at the left, the input at the right. */
    :host(.beside) {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 140px;
      align-items: center;
      column-gap: 10px;
    }

    :host(.beside) .label {
      margin: 0;
      color: inherit;
      font-size: 14.5px;
    }

    :host(.strong) .label {
      font-weight: 600;
    }

    :host(.beside) .notes {
      grid-column: 1 / -1;
    }

    @media (min-width: 900px) {
      :host(.beside) {
        grid-template-columns: minmax(0, 1fr) 124px;
      }
    }

    @media (max-height: 820px) {
      :host {
        --input-height: 32px;
        --text-space: 5.5px;
      }
    }

    /* Only to be read. */
    :host(.decided) .input {
      height: auto;
      min-height: 0;
      padding: 0;
      border-color: transparent;
      border-radius: 4px;
      background: none;
    }

    /* In a line the parts are placed one by one, so that the notes get the width of the line. */
    @container lines (min-width: 0) {
      :host {
        display: contents;
      }

      .label {
        grid-row: var(--row);
        grid-column: var(--column, auto);
        padding-top: var(--space, 0);
      }

      .input {
        grid-row: calc(var(--row) + 1);
        grid-column: var(--column, auto);
      }

      .notes {
        grid-column: 1 / -1;
      }

      /* Wide enough for its number. */
      @supports (field-sizing: content) {
        :host(.numeric) .input {
          width: auto;
          min-width: 100%;
          field-sizing: content;
        }
      }
    }

    /* In a table the labels are its headings, and a note ends where its field ends. */
    @container lines (min-width: 420px) {
      .label {
        position: absolute;
        clip-path: inset(50%);
      }

      .input {
        grid-row: 1;
        grid-column: auto;
      }

      .notes {
        grid-column: var(--notes-column);
      }
    }
  `,
})
export class ReviewField {
  readonly label = input.required<string>();
  readonly control = input.required<FormControl<string>>();
  readonly kind = input<'text' | 'long' | 'date' | 'number'>('text');
  readonly problems = input<ProblemsByControl>();
  readonly decided = input(false);
  readonly locked = input(false);
  /** The number of its line, when it is in one. */
  readonly line = input<number | null>(null);
  /** The title of the box that shows its sum. The box says what is wrong, so the field does not. */
  readonly sumId = input<string | null>(null);

  protected readonly id = `review-field-${++fields}`;
  protected readonly notesId = `${this.id}-notes`;
  protected readonly newId = `${this.id}-new`;
  protected readonly dateMin = dateMin;
  protected readonly dateMax = dateMax;

  private readonly changes = changesOf(this.control);
  private readonly refusal = computed(() => {
    this.changes();
    const control = this.control();
    return control.touched ? refusalOf(control) : null;
  });
  private readonly found = computed(() => this.problems()?.get(this.control()) ?? []);

  protected readonly isNew = computed(() =>
    this.found().find(({ code }) => code === 'unknownSupplier'),
  );
  protected readonly notes = computed<readonly Note[]>(() => {
    const refusal = this.refusal();
    const problems = this.found()
      .filter(({ code, sum }) => code !== 'unknownSupplier' && !(sum && this.sumId()))
      .map((problem) => noteAtField(problem, this.line()));
    return refusal === null ? problems : [{ message: refusal, level: 'blocking' }, ...problems];
  });
  /** How the border looks. */
  protected readonly mark = computed(() => {
    const level = this.refusal() === null ? worstLevel(this.found()) : 'blocking';
    return level === 'note' ? null : level;
  });
  protected readonly describedBy = computed(() =>
    [this.isNew() && this.newId, this.sumId(), this.notesId].filter(Boolean).join(' '),
  );

  /** To the form a half-typed date is no date at all. Only the input itself knows better. */
  protected checkDate(event: Event): void {
    const control = this.control();
    if ((event.target as HTMLInputElement).validity.badInput) {
      refuse(control, halfDate);
    } else if (refusalOf(control) === halfDate) {
      control.updateValueAndValidity();
    }
  }
}
