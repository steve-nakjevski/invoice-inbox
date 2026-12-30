import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { InvoiceSummary, worstProblem } from '../../core/models';
import { Icon } from '../../ui/icon';
import { levelInWords } from '../../ui/problem-note';
import { StatusChip } from '../../ui/status-chip';

/** One invoice in the list. The whole row is a link to it. */
@Component({
  selector: 'app-invoice-row',
  imports: [DatePipe, DecimalPipe, Icon, RouterLink, StatusChip],
  // The spaces between the parts keep the words apart when a screen reader reads out the link.
  template: `
    @let number = invoice().invoiceNumber ?? 'No number';
    @let date = (invoice().invoiceDate | date: 'd MMM yyyy') ?? 'No date';
    <a
      [id]="'invoice-' + invoice().id"
      [routerLink]="['/invoices', invoice().id]"
      [class.tall]="problem()"
      [class.blocking]="problem()?.level === 'blocking' || invoice().status === 'failed'"
      [class.warning]="problem()?.level === 'warning'"
    >
      <span class="supplier">
        <span class="name">{{ invoice().supplierName ?? invoice().originalFileName }}</span>
        @if (problem()) {
          &ngsp;<span class="details">{{ number }}, {{ date }}</span>
        } @else if (invoice().status === 'needsReview') {
          &ngsp;<span class="details">{{ number }}</span>
        }
      </span>
      &ngsp;
      <span class="state">
        @switch (invoice().status) {
          @case ('needsReview') {
            @if (problem(); as problem) {
              <span class="issue">
                <span class="mark" role="img" [attr.aria-label]="levelInWords(problem.level)">
                  <app-icon [name]="problem.level === 'blocking' ? 'blocking' : 'warning'" />
                </span>
                <span>
                  {{ problem.title }}
                  @if (further(); as further) {
                    <span class="further">+{{ further }} more</span>
                  }
                </span>
              </span>
              &ngsp;<span class="why">{{ problem.message }}</span>
            } @else {
              {{ invoice().problems[0]?.title ?? 'No problems found' }}
            }
          }
          @case ('failed') {
            <app-status-chip status="failed" />&ngsp;Could not be read
          }
          @case ('processing') {
            <app-status-chip status="processing" />&ngsp;Reading it now…
          }
          @default {
            {{ number }}, {{ date }}
          }
        }
      </span>
      &ngsp;
      <span class="amount">
        @if (invoice().total !== null) {
          {{ invoice().total | number: '1.2-2' }}
          <span class="currency">{{ invoice().currency }}</span>
        } @else if (!unread()) {
          –
        }
      </span>
      <app-icon class="open" name="chevron" [size]="16" />
    </a>
  `,
  styles: `
    a {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.32fr) minmax(140px, max-content) 18px;
      gap: 2px 20px;
      align-items: center;
      box-sizing: border-box;
      min-height: 46px;
      padding: 8px 18px 8px 22px;
      color: inherit;
      text-decoration: none;
    }

    a.tall {
      min-height: 66px;
      padding-block: 10px;
    }

    a:hover {
      background: var(--hover);
    }

    /* Inside the row: the box around the rows cuts off what goes beyond it. */
    a:focus-visible {
      border-radius: 9px;
      outline-offset: -3px;
    }

    .blocking::before,
    .warning::before {
      position: absolute;
      inset: 0 auto 0 0;
      border-left: 3px solid var(--edge);
      content: '';
    }

    .blocking {
      --edge: var(--red);
      --level: var(--red);
    }

    .warning {
      --edge: var(--amber-edge);
      --level: var(--amber);
    }

    .supplier,
    .state {
      overflow-wrap: anywhere;
    }

    /* The number goes to the next line as a whole. */
    .supplier {
      display: flex;
      flex-wrap: wrap;
      gap: 0 9px;
      align-items: baseline;
    }

    .name {
      font-weight: 500;
    }

    .details {
      color: var(--muted);
      font-size: 13.5px;
    }

    .state {
      color: var(--muted);
    }

    .tall .supplier {
      display: block;
    }

    .tall .name {
      display: block;
      font-size: 16px;
      font-weight: 600;
      line-height: 1.35;
    }

    .tall .details {
      display: block;
    }

    .issue {
      display: flex;
      gap: 7px;
      color: var(--level);
      font-weight: 600;
    }

    .mark {
      display: flex;
    }

    .issue app-icon {
      margin-top: 2px;
    }

    .further {
      margin-left: 3px;
      color: var(--muted);
      font-size: 13.5px;
      font-weight: 400;
      white-space: nowrap;
    }

    .why {
      display: block;
      padding-left: 25px;
      color: var(--ink-2);
      font-size: 13.5px;
      line-height: 1.4;
    }

    app-status-chip {
      margin-right: 5px;
    }

    .amount {
      font-weight: 500;
      text-align: right;
      white-space: nowrap;
    }

    .tall .amount {
      font-size: 16px;
      font-weight: 600;
    }

    .currency {
      margin-left: 2px;
      color: var(--muted);
      font-size: 13.5px;
      font-weight: 400;
    }

    .open {
      color: var(--muted);
    }

    a:is(:hover, :focus-visible) .open {
      color: var(--accent);
      transform: translateX(2px);
    }

    @media (prefers-reduced-motion: no-preference) {
      .open {
        transition: transform 120ms;
      }
    }

    /* The name and the amount on the first line, the rest under them. */
    @media (max-width: 719px) {
      a,
      a.tall {
        grid-template-columns: minmax(0, 1fr) auto 16px;
        gap: 2px 12px;
        padding: 12px 12px 12px 16px;
      }

      .amount {
        grid-area: 1 / 2;
        align-self: start;
      }

      .state {
        grid-area: 2 / 1 / auto / 3;
      }

      .tall .state {
        margin-top: 4px;
      }

      .open {
        grid-area: 1 / 3 / 3;
      }
    }
  `,
})
export class InvoiceRow {
  readonly invoice = input.required<InvoiceSummary>();

  protected readonly levelInWords = levelInWords;

  /** The most serious problem, or null when there is nothing more than a note. */
  protected readonly problem = computed(() => {
    const { status, problems } = this.invoice();
    return status === 'needsReview' ? worstProblem(problems) : null;
  });

  protected readonly further = computed(
    () => this.invoice().problems.filter(({ level }) => level !== 'note').length - 1,
  );

  protected readonly unread = computed(() =>
    ['failed', 'processing'].includes(this.invoice().status),
  );
}
