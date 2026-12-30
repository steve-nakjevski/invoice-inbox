import { Component, computed, input } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Note, ProblemNote } from '../../ui/problem-note';
import { changesOf, dateMax, dateMin, ProblemsByControl, refusalOf, refuse } from './invoice-form';

const halfDate = 'Enter the whole date, or clear it.';
let fields = 0;

/** One value of the invoice: its label, its input, and under it what is wrong with it. */
@Component({
  selector: 'app-review-field',
  imports: [MatFormFieldModule, MatInputModule, ProblemNote, ReactiveFormsModule],
  template: `
    <label [for]="id">{{ label() }}</label>
    <mat-form-field appearance="fill" subscriptSizing="dynamic">
      @switch (kind()) {
        @case ('long') {
          <textarea
            matInput
            rows="1"
            [id]="id"
            [formControl]="control()"
            [readonly]="locked()"
            [errorStateMatcher]="matcher"
            [aria-describedby]="notesId"
          ></textarea>
        }
        @case ('date') {
          <input
            matInput
            type="date"
            [id]="id"
            [min]="dateMin"
            [max]="dateMax"
            [formControl]="control()"
            [readonly]="locked()"
            [errorStateMatcher]="matcher"
            [aria-describedby]="notesId"
            (blur)="checkDate($event)"
          />
        }
        @default {
          <input
            matInput
            autocomplete="off"
            [id]="id"
            [attr.inputmode]="kind() === 'number' ? 'decimal' : null"
            [formControl]="control()"
            [readonly]="locked()"
            [errorStateMatcher]="matcher"
            [aria-describedby]="notesId"
          />
        }
      }
    </mat-form-field>
    <!-- Read out with the field. When they change, the summary above the form says so. -->
    <div class="notes" [id]="notesId">
      @for (note of notes(); track $index) {
        <app-problem-note [note]="note" />
      }
    </div>
  `,
  host: { '[class]': 'kind()' },
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    label {
      display: block;
      margin-bottom: 4px;
      color: var(--mat-sys-on-surface-variant);
      font: 600 13px / 1.3 var(--mat-sys-body-large-font);
    }

    mat-form-field {
      width: 100%;
      --mat-form-field-container-height: 40px;
      --mat-form-field-container-vertical-padding: 8px;
      --mat-form-field-container-text-weight: 550;
      --mat-form-field-filled-container-color: var(--mat-sys-surface-container);
      --mat-form-field-filled-active-indicator-color: var(--mat-sys-outline);
      --mat-form-field-filled-container-shape: var(--mat-sys-corner-extra-small);
      border-radius: var(--mat-sys-corner-extra-small);
    }

    mat-form-field:focus-within {
      outline: 2px solid var(--mat-sys-primary);
    }

    mat-form-field.mat-form-field-invalid {
      --mat-form-field-filled-container-color: var(--mat-sys-error-container);
      --mat-form-field-filled-active-indicator-height: 3px;
      --mat-form-field-filled-focus-active-indicator-height: 3px;
    }

    mat-form-field.mat-form-field-invalid:focus-within {
      outline-color: var(--mat-sys-error);
    }

    input,
    textarea {
      font-variant-numeric: tabular-nums;
    }

    :host(.number) {
      text-align: right;
    }

    :host(.number) input {
      text-align: right;
    }

    :host(.number) .notes {
      justify-items: end;
      text-align: start;
    }

    /* Never under a message or the bar with the buttons when it gets the focus. */
    input,
    textarea {
      scroll-margin: 120px 0 96px;
    }

    /* As high as its text. */
    textarea {
      field-sizing: content;
      max-height: 6lh;
      resize: none;
    }

    .notes {
      display: grid;
      gap: 2px;
      font: 400 13.5px / 1.4 var(--mat-sys-body-large-font);
    }

    app-problem-note:first-child {
      margin-top: 4px;
    }

    @media (min-width: 900px) {
      mat-form-field {
        --mat-form-field-container-text-size: var(--value-size, 15px);
        --mat-form-field-container-text-tracking: normal;
      }
    }

    /* In a line the parts are placed one by one, so that the notes get the width of the line. */
    @container lines (min-width: 0) {
      :host {
        display: contents;
      }

      label {
        grid-row: var(--row);
        grid-column: var(--column, auto);
        padding-top: var(--space, 0);
      }

      mat-form-field {
        grid-row: calc(var(--row) + 1);
        grid-column: var(--column, auto);
      }

      .notes {
        grid-column: 1 / -1;
      }
    }

    /* In a table the labels are its headings, and a note ends where its field ends. */
    @container lines (min-width: 560px) {
      label {
        position: absolute;
        clip-path: inset(50%);
      }

      mat-form-field {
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
  readonly locked = input(false);

  protected readonly id = `review-field-${++fields}`;
  protected readonly notesId = `${this.id}-notes`;
  protected readonly dateMin = dateMin;
  protected readonly dateMax = dateMax;

  private readonly changes = changesOf(this.control);
  protected readonly notes = computed<readonly Note[]>(() => {
    this.changes();
    const control = this.control();
    const refusal = control.touched ? refusalOf(control) : null;
    const problems = this.problems()?.get(control) ?? [];
    return refusal === null ? problems : [{ message: refusal, level: 'blocking' }, ...problems];
  });

  protected readonly matcher: ErrorStateMatcher = {
    isErrorState: () => this.notes().some((note) => note.level === 'blocking'),
  };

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
