import { Component, computed, input } from '@angular/core';
import { Note, ProblemNote } from './problem-note';

/** What stands between the invoice and its approval, in one place. */
@Component({
  selector: 'app-problem-list',
  imports: [ProblemNote],
  template: `
    <p class="heading">
      @if (blocking() > 0 || !ready()) {
        <strong>{{ blocking() }} to fix before you can approve</strong>
      } @else if (!unsaved()) {
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="m8 12.4 2.7 2.7L16 9.6" />
        </svg>
        <strong>Ready to approve</strong>
      }
      @if (unsaved()) {
        &ngsp;<span>Save your changes to check them again.</span>
      }
    </p>
    @if (problems().length > 0) {
      <ul>
        @for (problem of blockingFirst(); track $index) {
          <li><app-problem-note [note]="problem" /></li>
        }
      </ul>
    }
  `,
  host: {
    // Read out when it changes, for example after a save.
    role: 'status',
    '[class.blocked]': 'blocking() > 0',
    '[class.ready]': 'ready() && !unsaved() && blocking() === 0',
  },
  styles: `
    :host {
      display: block;
      padding: 12px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container);
    }

    :host(.blocked) {
      background: color-mix(in srgb, var(--mat-sys-error-container) 45%, transparent);
    }

    :host(.ready) {
      background: color-mix(in srgb, var(--mat-sys-primary-container) 55%, transparent);
    }

    .heading {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 2px 8px;
      margin: 0;
    }

    strong {
      font: var(--mat-sys-title-small);
    }

    span {
      color: var(--mat-sys-on-surface-variant);
    }

    svg {
      fill: none;
      stroke: var(--mat-sys-primary);
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    ul {
      display: grid;
      gap: 4px;
      margin: 8px 0 0;
      padding: 0;
      list-style: none;
    }
  `,
})
export class ProblemList {
  readonly problems = input.required<readonly Note[]>();
  /** Whether the invoice, as it was last saved, can be approved. */
  readonly ready = input.required<boolean>();
  readonly unsaved = input(false);

  protected readonly blocking = computed(
    () => this.problems().filter((problem) => problem.blocksApproval).length,
  );
  protected readonly blockingFirst = computed(() =>
    [...this.problems()].sort((a, b) => Number(b.blocksApproval) - Number(a.blocksApproval)),
  );
}
