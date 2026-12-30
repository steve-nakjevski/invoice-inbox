import { Component, input } from '@angular/core';
import { Problem } from '../../core/models';

/** What to do before the invoice can be approved, or what to look at first. */
export interface NextStep {
  text: string;
  /** The field it leads to, named as in Problem.field. Null when there is none. */
  field: string | null;
  level: 'blocking' | 'warning';
}

/** The fields the way people name them. */
const names: Record<string, string> = {
  supplierName: 'supplier',
  invoiceNumber: 'invoice number',
  invoiceDate: 'invoice date',
  dueDate: 'due date',
  currency: 'currency',
  lines: 'lines',
  subtotal: 'subtotal',
  tax: 'tax',
  total: 'total',
};

/** The words beside Approve. Null when nothing is in the way of it. */
export function nextStep(problems: readonly Problem[], changed: boolean): NextStep | null {
  if (changed) {
    return { text: 'Save and check first', field: null, level: 'blocking' };
  }
  const first =
    problems.find(({ level }) => level === 'blocking') ??
    problems.find(({ level }) => level === 'warning');
  if (!first) {
    return null;
  }
  const level = first.level === 'blocking' ? 'blocking' : 'warning';
  return { text: textFor(first), field: first.field, level };
}

/** What a check has found, in one breath. Notes are no problems. */
export function findings(problems: readonly Problem[]): string {
  const found = problems.filter(({ level }) => level !== 'note');
  const worst = found.find(({ level }) => level === 'blocking') ?? found[0];
  if (!worst) {
    return 'No problems found.';
  }
  const more = found.length - 1;
  return `${worst.title}.` + (more > 0 ? ` ${more} more problem${more > 1 ? 's' : ''}.` : '');
}

/** A key that is held down presses a button again and again. By then it may be the button of the next invoice. */
export function ignoreHeldEnter(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter') {
    event.preventDefault();
  }
}

/** The step as a text button. It leads to its field. */
@Component({
  selector: 'app-next-step',
  template: `
    <button
      type="button"
      id="next-step"
      [class.warning]="step().level === 'warning'"
      (click)="go()"
    >
      {{ step().text }}
    </button>
  `,
  styles: `
    :host {
      display: flex;
      justify-content: end;
      min-width: 0;
    }

    button {
      min-height: 24px;
      padding: 0;
      border: 0;
      border-radius: 4px;
      background: none;
      color: var(--red);
      font: 600 14px / 1.25 var(--mat-sys-body-large-font);
      text-align: right;
      cursor: pointer;
    }

    button:hover {
      text-decoration: underline;
    }

    .warning {
      color: var(--amber);
    }
  `,
})
export class NextStepButton {
  readonly step = input.required<NextStep>();
  /** Where its field is. */
  readonly within = input.required<HTMLElement>();
  /** Where it leads when it is about no field. */
  readonly otherwise = input.required<{ focus(): void }>();

  /** To the input of the field, or to the button that adds a line. */
  protected go(): void {
    const { field } = this.step();
    const place = [...this.within().querySelectorAll<HTMLElement>('[data-field]')].find(
      (found) => found.dataset['field'] === field,
    );
    const input = place?.querySelector<HTMLInputElement>('input, textarea');
    const target = input ?? place;
    if (!target) {
      this.otherwise().focus();
      return;
    }
    target.scrollIntoView({ block: 'center' });
    target.focus({ preventScroll: true });
    input?.select();
  }
}

function textFor({ code, field, level, title }: Problem): string {
  const blocking = level === 'blocking';
  if (code === 'duplicateInvoice' && !blocking) {
    return 'Check for a duplicate';
  }
  if (code === 'missingField' && field === 'lines' && blocking) {
    return 'Add a line first';
  }
  const line = /^lines\[(\d+)\]/.exec(field ?? '');
  const name = line ? `line ${Number(line[1]) + 1}` : names[field ?? ''] && `the ${names[field!]}`;
  if (!name) {
    return title;
  }
  if (!blocking) {
    return `Check ${name}`;
  }
  return `${code === 'missingField' && !line ? 'Add' : 'Fix'} ${name} first`;
}
