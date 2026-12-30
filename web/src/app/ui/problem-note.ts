import { Component, input } from '@angular/core';
import { Problem } from '../core/models';
import { Icon } from './icon';

/** The part of a problem that is shown. What a field refuses to take has no title. */
export type Note = Pick<Problem, 'level'> & Partial<Pick<Problem, 'title' | 'message'>>;

/** A problem at its own field. For an empty field the title is enough: the field is right there. */
export function noteAtField({ code, level, title, message }: Problem): Note {
  return code === 'missingField' ? { level, title } : { level, title, message };
}

/** One problem in one line: what must be fixed, what needs a look, or only something to know. */
@Component({
  selector: 'app-problem-note',
  imports: [Icon],
  template: `
    @let shown = note();
    @if (shown.level !== 'note') {
      <span
        class="mark"
        role="img"
        [attr.aria-label]="shown.level === 'blocking' ? 'Must be fixed:' : 'Warning:'"
      >
        <app-icon [name]="shown.level" [size]="16" />
      </span>
    }
    <span>
      @if (shown.title && shown.message) {
        {{ shown.title }}. {{ shown.message }}
      } @else {
        {{ shown.title ?? shown.message }}
      }
    </span>
  `,
  host: { '[class]': 'note().level' },
  styles: `
    :host {
      display: flex;
      gap: 6px;
      color: var(--muted);
      font-size: 13.5px;
      line-height: 1.4;
      overflow-wrap: anywhere;
    }

    :host(.blocking) {
      color: var(--red);
      font-weight: 550;
    }

    :host(.warning) {
      color: var(--amber);
      font-weight: 550;
    }

    .mark {
      display: flex;
      align-items: center;
      height: 1lh;
    }
  `,
})
export class ProblemNote {
  readonly note = input.required<Note>();
}
