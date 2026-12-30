import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  viewChildren,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReviewQueue } from '../../core/review-queue';
import { worstProblem } from '../../core/models';
import { Icon } from '../../ui/icon';
import { levelInWords } from '../../ui/problem-note';
import { StatusChip } from '../../ui/status-chip';

/** The other invoices that wait for review, beside the open one. Only where there is room for it. */
@Component({
  selector: 'app-review-rail',
  imports: [Icon, RouterLink, StatusChip],
  // The spaces between the parts keep the words apart when a screen reader reads out the link.
  template: `
    <nav aria-label="Waiting invoices">
      <h2>
        Waiting <span>{{ queue.waiting() }}</span>
      </h2>
      <ul>
        @for (item of items(); track item.id) {
          <li>
            <a
              #link
              [routerLink]="['/invoices', item.id]"
              [class.current]="item.id === currentId()"
              [class.next]="item.id === nextId()"
              [class.decided]="item.status !== 'needsReview'"
              [attr.aria-current]="item.id === currentId() ? 'page' : null"
            >
              <span class="name">{{ item.supplierName ?? item.originalFileName }}</span>
              &ngsp;
              @if (item.status !== 'needsReview') {
                <app-status-chip [status]="item.status" />
              } @else if (item.problem; as problem) {
                <span class="issue" [class.blocking]="problem.level === 'blocking'">
                  <span class="mark" role="img" [attr.aria-label]="levelInWords(problem.level)">
                    <app-icon
                      [name]="problem.level === 'blocking' ? 'blocking' : 'warning'"
                      [size]="14"
                    />
                  </span>
                  {{ problem.title }}
                </span>
              } @else {
                <span class="fine">{{ item.problems[0]?.title ?? 'No problems found' }}</span>
              }
            </a>
          </li>
        }
      </ul>
    </nav>
  `,
  styles: `
    :host {
      display: none;
    }

    /* The same width as in the review page, which has a column for it from there on. */
    @media (min-width: 1200px) {
      :host {
        display: block;
        min-height: 0;
        padding: 16px 10px;
        border-right: 1px solid var(--line);
        background: var(--page);
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--line-2) transparent;
      }
    }

    h2 {
      margin: 0;
      padding: 0 12px 10px;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.45;
    }

    h2 span {
      margin-left: 4px;
      color: var(--muted);
      font-weight: 400;
    }

    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }

    a {
      display: block;
      margin-bottom: 2px;
      padding: 9px 12px 10px;
      border: 1px solid transparent;
      border-radius: var(--radius);
      color: inherit;
      line-height: 1.32;
      text-decoration: none;
      overflow-wrap: anywhere;
      transition: background 120ms;
    }

    a:hover {
      background: var(--label);
    }

    /* Inside: the list cuts off what goes beyond it. */
    a:focus-visible {
      outline-offset: -2px;
    }

    /* A decided one steps back behind the next one. */
    .current:not(.decided) {
      border-color: var(--line-2);
      box-shadow: 0 1px 3px rgb(31 34 32 / 7%);
    }

    .next {
      border-color: var(--accent);
    }

    a:is(.current:not(.decided), .next) {
      background: var(--panel);
    }

    .name {
      display: block;
      margin-bottom: 2px;
      font-weight: 550;
      text-wrap: pretty;
    }

    .current .name {
      font-weight: 650;
    }

    .decided .name {
      margin-bottom: 4px;
      color: var(--muted);
      font-weight: 450;
    }

    .issue {
      display: flex;
      gap: 6px;
      color: var(--amber);
      font-size: 13.5px;
      font-weight: 550;
    }

    .blocking {
      color: var(--red);
    }

    .mark {
      display: flex;
    }

    .issue app-icon {
      margin-top: 2px;
    }

    .fine {
      color: var(--muted);
      font-size: 13.5px;
    }
  `,
})
export class ReviewRail {
  protected readonly queue = inject(ReviewQueue);
  protected readonly levelInWords = levelInWords;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly links = viewChildren<ElementRef<HTMLElement>>('link');

  readonly currentId = input.required<string>();
  /** The one that is offered after a decision. */
  readonly nextId = input<string | null>(null);

  protected readonly items = computed(() =>
    this.queue.items().map((item) => ({ ...item, problem: worstProblem(item.problems) })),
  );
  /** The row to keep in sight: the open invoice, and after a decision the one that comes next. */
  private readonly rowInSight = computed(() => {
    const wanted = this.nextId() ?? this.currentId();
    return this.queue.items().findIndex(({ id }) => id === wanted);
  });

  constructor() {
    // Also far down in a long list. Only the list itself scrolls.
    afterRenderEffect({
      read: () => {
        const link = this.links()[this.rowInSight()]?.nativeElement;
        if (!link) {
          return;
        }
        const [box, row] = [this.host.getBoundingClientRect(), link.getBoundingClientRect()];
        if (row.top < box.top) {
          this.host.scrollTop += row.top - box.top - 16;
        } else if (row.bottom > box.bottom) {
          this.host.scrollTop += row.bottom - box.bottom + 16;
        }
      },
    });
  }
}
