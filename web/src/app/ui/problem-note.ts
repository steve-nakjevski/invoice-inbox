import { Component, input } from '@angular/core';
import { Problem } from '../core/models';

/** The part of a problem that is shown. What a field refuses to take has no title. */
export type Note = Pick<Problem, 'message' | 'level'> & Partial<Pick<Problem, 'title'>>;

/** One problem in one line: what must be fixed, or a warning. */
@Component({
  selector: 'app-problem-note',
  template: `
    @if (note().level === 'blocking') {
      <svg viewBox="0 0 24 24" width="16" height="16" role="img" aria-label="Must be fixed:">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5.5m0 3.2v.1" />
      </svg>
    } @else {
      <svg viewBox="0 0 24 24" width="16" height="16" role="img" aria-label="Warning:">
        <path d="M12 4 21 19.5H3zM12 10v4.5m0 2.4v.1" />
      </svg>
    }
    <span>
      @if (note().title; as title) {
        {{ title }}.
      }
      {{ note().message }}
    </span>
  `,
  host: { '[class.blocking]': "note().level === 'blocking'" },
  styles: `
    :host {
      display: flex;
      gap: 6px;
      color: var(--mat-sys-tertiary);
      overflow-wrap: anywhere;
    }

    :host(.blocking) {
      color: var(--mat-sys-error);
    }

    svg {
      flex-shrink: 0;
      height: 1lh;
      fill: none;
      stroke: currentColor;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
  `,
})
export class ProblemNote {
  readonly note = input.required<Note>();
}
