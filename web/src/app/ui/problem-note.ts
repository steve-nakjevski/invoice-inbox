import { Component, input } from '@angular/core';
import { Problem, ProblemLevel } from '../core/models';
import { Icon } from './icon';

/** The part of a problem that is shown. What a field refuses to take has no title. */
export type Note = Pick<Problem, 'level'> & Partial<Pick<Problem, 'title' | 'message'>>;

/** A problem at its own field. For an empty field the title is enough: the field is right there. */
export function noteAtField(problem: Problem, line: number | null = null): Note {
  const { code, level, message } = problem;
  const title = titleAtLine(problem, line);
  return code === 'missingField' ? { level, title } : { level, title, message };
}

/**
 * The title, with the number its line has now. It was written when the line was checked, and since then
 * a line above it may have been removed.
 */
export function titleAtLine({ field, title }: Problem, line: number | null): string {
  const index = /^lines\[(\d+)\]/.exec(field ?? '')?.[1];
  const checked = /^Line (\d+)\b/.exec(title);
  return line !== null && index && checked && Number(checked[1]) === Number(index) + 1
    ? `Line ${line}${title.slice(checked[0].length)}`
    : title;
}

/** What the icon of a problem says to a screen reader. A note has no icon. */
export function levelInWords(level: ProblemLevel): string {
  return level === 'blocking' ? 'Must be fixed:' : 'Warning:';
}

/** One problem in one line: what must be fixed, what needs a look, or only something to know. */
@Component({
  selector: 'app-problem-note',
  imports: [Icon],
  template: `
    @let shown = note();
    @if (shown.level !== 'note') {
      <span class="mark" role="img" [attr.aria-label]="levelInWords(shown.level)">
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

  protected readonly levelInWords = levelInWords;
}
