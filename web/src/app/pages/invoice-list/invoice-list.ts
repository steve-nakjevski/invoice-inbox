import { DatePipe, DecimalPipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButton } from '@angular/material/button';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  catchError,
  defer,
  distinctUntilChanged,
  EMPTY,
  finalize,
  map,
  Observable,
  repeat,
  startWith,
  switchMap,
  take,
  tap,
  timer,
} from 'rxjs';
import { InvoiceStore } from '../../core/invoice-store';
import { INVOICES_CHANGED } from '../../core/invoices-changed';
import { InvoiceStatus, InvoiceSummary, StoreError } from '../../core/models';
import { LoadingRows } from '../../ui/loading-rows';
import { statusNames } from '../../ui/status-chip';
import { UploadDropZone } from '../../ui/upload-drop-zone';

const pollEveryMs = 3_000;
const noticeMs = 5_000;

const tabs: readonly InvoiceStatus[] = [
  'needsReview',
  'processing',
  'failed',
  'approved',
  'rejected',
];

const emptyHints: Record<InvoiceStatus, string> = {
  needsReview: 'Invoices wait here for you once they have been read.',
  processing: 'Invoices show up here while they are being read.',
  failed: 'Invoices that could not be read show up here.',
  approved: 'Invoices you approve show up here.',
  rejected: 'Invoices you reject show up here.',
};

const columns = ['supplier', 'number', 'date', 'total', 'received', 'source'];

@Component({
  selector: 'app-invoice-list',
  imports: [
    DatePipe,
    DecimalPipe,
    LoadingRows,
    MatButton,
    MatProgressSpinner,
    MatTableModule,
    MatTabsModule,
    RouterLink,
    UploadDropZone,
  ],
  template: `
    <header>
      <div>
        <h1>Invoices</h1>
        <p>Check what was read from each invoice, then approve or reject it.</p>
      </div>
      @if (!store.canUploadFiles) {
        <button
          matButton="filled"
          type="button"
          disabledInteractive
          [disabled]="adding()"
          (click)="addSample()"
        >
          Add a sample invoice
        </button>
      }
    </header>

    @if (store.canUploadFiles) {
      <app-upload-drop-zone [disabled]="adding()" (fileChosen)="upload($event)" />
    }

    <section>
      <div class="bar">
        <nav
          mat-tab-nav-bar
          mat-stretch-tabs="false"
          disablePagination
          aria-label="Invoices by status"
          [tabPanel]="panel"
        >
          @for (tab of tabs; track tab) {
            <a
              mat-tab-link
              routerLink="/invoices"
              [queryParams]="tab === 'needsReview' ? {} : { status: tab }"
              [active]="tab === status()"
            >
              <span class="tab">
                {{ statusNames[tab] }}
                @if (counts(); as counts) {
                  <span class="count">{{ counts[tab] }}</span>
                }
              </span>
            </a>
          }
        </nav>
        @if (status() === 'approved') {
          <button
            matButton="outlined"
            type="button"
            [disabledInteractive]="exporting()"
            [disabled]="exporting() || !counts()?.approved"
            (click)="exportCsv()"
          >
            {{ exporting() ? 'Preparing…' : 'Export approved (CSV)' }}
          </button>
        }
      </div>

      <mat-tab-nav-panel #panel>
        <p class="status" role="status">{{ progress() }}</p>
        @if (invoices(); as invoices) {
          @if (invoices.length > 0) {
            <table
              mat-table
              role="table"
              [class.with-actions]="hasActions()"
              [dataSource]="invoices"
              [trackBy]="byId"
            >
              <ng-container matColumnDef="supplier">
                <th mat-header-cell *matHeaderCellDef>Supplier</th>
                <td mat-cell class="supplier" *matCellDef="let invoice">
                  <div class="name">
                    @if (invoice.status === 'processing') {
                      <mat-progress-spinner mode="indeterminate" diameter="18" aria-hidden="true" />
                    }
                    <a
                      [id]="'invoice-' + invoice.id"
                      [routerLink]="['/invoices', invoice.id]"
                      [class.file]="invoice.supplierName === null"
                      >{{ invoice.supplierName ?? invoice.originalFileName }}</a
                    >
                  </div>
                  @if (invoice.status === 'processing') {
                    <div class="note reading">Reading it now…</div>
                  }
                  @if (invoice.status === 'failed' && invoice.failureReason) {
                    <div class="note reason">
                      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 7.5v5.5m0 3.2v.1" />
                      </svg>
                      {{ invoice.failureReason }}
                    </div>
                  }
                </td>
              </ng-container>

              <ng-container matColumnDef="number">
                <th mat-header-cell *matHeaderCellDef>Invoice number</th>
                <td mat-cell class="number" *matCellDef="let invoice">
                  {{ invoice.invoiceNumber ?? '–' }}
                </td>
              </ng-container>

              <ng-container matColumnDef="date">
                <th mat-header-cell *matHeaderCellDef>Date</th>
                <td mat-cell class="date" *matCellDef="let invoice">
                  {{ (invoice.invoiceDate | date: dateFormat) ?? '–' }}
                </td>
              </ng-container>

              <ng-container matColumnDef="total">
                <th mat-header-cell class="total" *matHeaderCellDef>Total</th>
                <td mat-cell class="total" *matCellDef="let invoice">
                  @if (invoice.total === null) {
                    –
                  } @else {
                    {{ invoice.total | number: '1.2-2' }}
                    <span class="currency">{{ invoice.currency }}</span>
                  }
                </td>
              </ng-container>

              <ng-container matColumnDef="received">
                <th mat-header-cell *matHeaderCellDef>Received</th>
                <td mat-cell class="received" *matCellDef="let invoice">
                  {{ invoice.createdAt | date: dateFormat }}
                </td>
              </ng-container>

              <ng-container matColumnDef="source">
                <th mat-header-cell *matHeaderCellDef>Source</th>
                <td mat-cell class="source" *matCellDef="let invoice">
                  {{ invoice.source === 'email' ? 'Email' : 'Upload' }}
                </td>
              </ng-container>

              <ng-container matColumnDef="actions">
                <th mat-header-cell aria-label="Actions" *matHeaderCellDef></th>
                <td mat-cell class="actions" *matCellDef="let invoice">
                  @if (invoice.canRetry) {
                    <button
                      matButton="tonal"
                      type="button"
                      disabledInteractive
                      [disabled]="busy().has(invoice.id)"
                      [attr.aria-describedby]="'invoice-' + invoice.id"
                      (click)="retry(invoice.id)"
                    >
                      Retry
                    </button>
                  }
                  @if (invoice.status === 'failed') {
                    <button
                      matButton
                      type="button"
                      disabledInteractive
                      [disabled]="busy().has(invoice.id)"
                      [attr.aria-describedby]="'invoice-' + invoice.id"
                      (click)="enterByHand(invoice.id)"
                    >
                      Type it in
                    </button>
                  }
                </td>
              </ng-container>

              <tr mat-header-row *matHeaderRowDef="columns()"></tr>
              <tr
                mat-row
                class="row"
                *matRowDef="let invoice; columns: columns()"
                [class.unread]="
                  !invoice.invoiceNumber && !invoice.invoiceDate && invoice.total === null
                "
                (click)="open(invoice.id, $event)"
              ></tr>
            </table>
          } @else {
            <div class="message">
              <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
                <path
                  d="M4 13.5 6.4 6.3A2 2 0 0 1 8.3 5h7.4a2 2 0 0 1 1.9 1.3L20 13.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zm0 0h4.5a3.5 3.5 0 0 0 7 0H20"
                />
              </svg>
              <h2>Nothing here yet.</h2>
              <p>{{ emptyHints[status()] }}</p>
            </div>
          }
        } @else if (loadFailed()) {
          <div class="message" role="alert">
            <h2>The invoices could not be loaded.</h2>
            <button matButton="tonal" type="button" (click)="tryAgain()">Try again</button>
          </div>
        } @else {
          <app-loading-rows />
        }
      </mat-tab-nav-panel>
    </section>
  `,
  styles: `
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 24px;
    }

    h1 {
      margin: 0 0 4px;
      font: var(--mat-sys-headline-medium);
    }

    p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
    }

    section {
      margin-top: 24px;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
      overflow: hidden;
    }

    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }

    nav {
      --mat-tab-divider-height: 0;
    }

    .tab {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .count {
      min-width: 12px;
      padding: 2px 6px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-surface-container-high);
      font: var(--mat-sys-label-medium);
      font-variant-numeric: tabular-nums;
      text-align: center;
    }

    [aria-selected='true'] .count {
      background: var(--mat-sys-primary);
      color: var(--mat-sys-on-primary);
    }

    table {
      --mat-table-row-item-outline-color: var(--mat-sys-outline-variant);
      width: 100%;
      background: transparent;
    }

    th {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-label-medium);
      white-space: nowrap;
    }

    td {
      padding-block: 14px;
      color: var(--mat-sys-on-surface-variant);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    .row {
      cursor: pointer;
    }

    .row:hover {
      background: var(--mat-sys-surface-container-low);
    }

    .row:last-child td {
      border-bottom: 0;
    }

    .supplier,
    .number {
      overflow-wrap: anywhere;
      white-space: normal;
    }

    .name {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    mat-progress-spinner {
      flex-shrink: 0;
    }

    .name a {
      border-radius: var(--mat-sys-corner-extra-small);
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-title-small);
      text-decoration: none;
    }

    .name a.file {
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }

    .name a:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 3px;
    }

    .note {
      display: flex;
      gap: 6px;
      margin-top: 4px;
      font: var(--mat-sys-body-small);
    }

    /* Under the name, not under the spinner. */
    .reading {
      padding-left: 28px;
    }

    .reason {
      color: var(--mat-sys-error);
    }

    svg {
      flex-shrink: 0;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .total {
      text-align: right;
    }

    td.total {
      color: var(--mat-sys-on-surface);
      font-weight: 500;
    }

    .unread td.total {
      color: inherit;
      font-weight: 400;
    }

    .currency {
      display: inline-block;
      width: 4ch;
      color: var(--mat-sys-on-surface-variant);
      font-weight: 400;
    }

    .actions {
      text-align: right;
    }

    .message {
      display: grid;
      justify-items: center;
      gap: 8px;
      padding: 72px 24px;
      color: var(--mat-sys-on-surface-variant);
      text-align: center;
    }

    h2 {
      margin: 0;
      color: var(--mat-sys-on-surface);
      font: var(--mat-sys-title-medium);
    }

    /* Only for screen readers. */
    .status {
      position: absolute;
      clip-path: inset(50%);
    }

    @media (max-width: 959px) {
      th,
      td {
        padding-inline: 8px;
      }

      .bar {
        padding: 0 4px;
      }

      .bar button {
        margin: 8px 12px;
      }

      nav a {
        padding: 0 12px;
      }

      .mat-column-supplier {
        min-width: 170px;
        padding-left: 16px;
      }

      .with-actions {
        th {
          white-space: normal;
        }

        .mat-column-source {
          display: none;
        }

        .actions button {
          display: flex;
          margin: 4px 0 4px auto;
        }
      }
    }

    @media (max-width: 719px) {
      nav {
        flex: 1 0 100%;
      }

      nav a {
        flex: 1 1 auto;
        min-width: 0;
        height: 64px;
        padding: 0 4px;
      }

      .tab {
        flex-direction: column-reverse;
        gap: 4px;
        font: var(--mat-sys-label-medium);
        white-space: normal;
      }

      /* Each row becomes a short entry of two lines. A grid also makes blocks of its thead and tbody. */
      table {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
      }

      .mat-column-received,
      .mat-column-source {
        display: none;
      }

      /* Only for screen readers. No column may be missing in a row, or the next ones get the wrong heading. */
      .mat-mdc-header-row,
      .unread :is(.number, .date, .total) {
        position: absolute;
        clip-path: inset(50%);
      }

      .row {
        position: relative;
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        gap: 4px 16px;
        height: auto;
        padding: 14px 16px;
        border-bottom: 1px solid var(--mat-sys-outline-variant);
      }

      .row:last-child {
        border-bottom: 0;
      }

      td {
        padding: 0;
        border: 0;
      }

      /* The name goes above the number, the note below it. */
      .supplier {
        display: contents;
      }

      .name {
        grid-area: 1 / 1;
      }

      .note {
        grid-area: 3 / 1 / auto / -1;
        margin: 0;
      }

      .total {
        grid-area: 1 / 2;
      }

      .date {
        text-align: right;
      }

      .unread .name {
        grid-column: 1 / -1;
      }

      .actions {
        grid-area: 4 / 1 / auto / -1;
      }

      .with-actions .actions {
        display: flex;
        gap: 8px;

        button {
          margin: 4px 0 0;
        }
      }

      .actions:not(:has(button)) {
        display: none;
      }
    }
  `,
})
export class InvoiceList {
  protected readonly store = inject(InvoiceStore);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly tabs = tabs;
  protected readonly statusNames = statusNames;
  protected readonly emptyHints = emptyHints;
  protected readonly dateFormat = 'd MMM yyyy';

  private readonly status$ = inject(ActivatedRoute).queryParamMap.pipe(
    map((params) => tabs.find((tab) => tab === params.get('status')) ?? 'needsReview'),
    distinctUntilChanged(),
  );
  /** Also reaches this list when what ends was started on a page that is gone. */
  private readonly reload$ = inject(INVOICES_CHANGED);

  protected readonly status = toSignal(this.status$, { initialValue: 'needsReview' });
  protected readonly hasActions = computed(() => ['processing', 'failed'].includes(this.status()));
  protected readonly columns = computed(() =>
    this.hasActions() ? [...columns, 'actions'] : columns,
  );

  /** Null until the first answer for the open tab. */
  protected readonly invoices = signal<InvoiceSummary[] | null>(null);
  /** Null until the very first answer. They stay when the tab changes. */
  protected readonly counts = signal<Record<InvoiceStatus, number> | null>(null);
  protected readonly loadFailed = signal(false);

  protected readonly adding = signal(false);
  /** The ids of the invoices with an action that is still running. */
  protected readonly busy = signal<ReadonlySet<string>>(new Set());
  protected readonly exporting = signal(false);

  /** What is going on, for a screen reader. */
  protected readonly progress = computed(() => {
    if (!this.invoices() && !this.loadFailed()) {
      return 'Loading invoices…';
    }
    return this.exporting() ? 'Preparing…' : '';
  });

  constructor() {
    this.status$
      .pipe(
        tap(() => this.startLoading()),
        // Another tab or a reload drops the answer that is still on its way.
        switchMap((status) =>
          this.reload$.pipe(
            startWith(undefined),
            switchMap(() => this.load(status)),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  protected byId(_: number, invoice: InvoiceSummary): string {
    return invoice.id;
  }

  protected tryAgain(): void {
    this.startLoading();
    this.keepFocus();
    this.reload$.next();
  }

  protected open(id: string, event: MouseEvent): void {
    // The link and the buttons in a row do their own work.
    const onControl = (event.target as Element).closest('a, button');
    const withKey = event.ctrlKey || event.metaKey || event.shiftKey;
    const selecting = !!getSelection()?.toString();
    if (!onControl && !withKey && !selecting) {
      void this.router.navigate(['/invoices', id]);
    }
  }

  protected upload(file: File): void {
    this.add(this.store.upload(file));
  }

  protected addSample(): void {
    if (!this.adding()) {
      this.add(this.store.addSample());
    }
  }

  protected exportCsv(): void {
    if (this.exporting()) {
      return;
    }
    this.exporting.set(true);
    this.store
      .exportCsv()
      .pipe(
        finalize(() => this.exporting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({ error: (error: StoreError) => this.complain(error) });
  }

  protected retry(id: string): void {
    this.act(
      id,
      () => this.store.retry(id),
      ({ status }) => {
        this.notify(status === 'failed' ? 'It still could not be read.' : 'Reading it again…');
        this.reload$.next();
      },
    );
  }

  protected enterByHand(id: string): void {
    this.act(
      id,
      () => this.store.enterByHand(id),
      () => {
        // Whoever has left the page has gone somewhere else.
        if (this.destroyRef.destroyed) {
          this.reload$.next();
        } else {
          void this.router.navigate(['/invoices', id]);
        }
      },
    );
  }

  private startLoading(): void {
    this.invoices.set(null);
    this.loadFailed.set(false);
  }

  /** Loads the list, and goes on every few seconds for as long as something is being read. */
  private load(status: InvoiceStatus): Observable<unknown> {
    return defer(() => this.store.list(status)).pipe(
      take(1),
      tap(({ items, counts }) => {
        this.keepFocus();
        this.invoices.set(items);
        this.counts.set(counts);
        this.loadFailed.set(false);
      }),
      catchError(() => {
        // A list that is already on the screen stays there.
        this.loadFailed.set(true);
        return EMPTY;
      }),
      repeat({ delay: () => (this.shouldLoadAgain() ? timer(pollEveryMs) : EMPTY) }),
    );
  }

  /** When the button or link with the focus goes away: on to the row in its place, or to the open tab. */
  private keepFocus(): void {
    const focused = document.activeElement;
    const panel = this.element.querySelector('mat-tab-nav-panel');
    if (!focused || !panel?.contains(focused)) {
      return;
    }
    const rows = () => [...this.element.querySelectorAll('.row')];
    const index = rows().findIndex((row) => row.contains(focused));
    const move = () => {
      if (!focused.isConnected) {
        const next =
          rows()[index]?.querySelector('a') ??
          this.element.querySelector('nav [aria-selected=true]');
        (next as HTMLElement | null)?.focus();
      }
    };
    afterNextRender({ read: move }, { injector: this.injector });
  }

  private shouldLoadAgain(): boolean {
    // A shown list that could not be reloaded may be outdated, for example after "Retry".
    const outdated = this.loadFailed() && this.invoices() !== null;
    return outdated || !!this.counts()?.processing;
  }

  private add(added: Observable<InvoiceSummary>): void {
    this.adding.set(true);
    // Goes on when the page is left: a file on its way still arrives, and its message is shown.
    added.pipe(finalize(() => this.adding.set(false))).subscribe({
      next: ({ status }) => {
        this.notify(
          status === 'failed'
            ? 'Invoice received, but it could not be read. You find it under Failed.'
            : 'Invoice received. Reading it now…',
        );
        this.reload$.next();
      },
      error: (error: StoreError) => {
        this.complain(error);
        // The file may have arrived although the answer did not.
        this.reload$.next();
      },
    });
  }

  /** Runs an action on one invoice, one at a time. */
  private act<T>(id: string, start: () => Observable<T>, done: (answer: T) => void): void {
    if (this.busy().has(id)) {
      return;
    }
    this.busy.update((ids) => new Set(ids).add(id));
    // Goes on when the page is left: a cancelled "Retry" would count as failed.
    start()
      .pipe(
        finalize(() =>
          this.busy.update((ids) => new Set([...ids].filter((other) => other !== id))),
        ),
      )
      .subscribe({
        next: done,
        error: (error: StoreError) => {
          this.complain(error);
          this.reload$.next();
        },
      });
  }

  private notify(message: string): void {
    this.snackBar.open(message, undefined, { duration: noticeMs });
  }

  /** Stays until it is closed, so that nobody misses it. */
  private complain(error: StoreError): void {
    // The sign-in page says itself that the session has ended.
    if (error.kind !== 'signedOut') {
      this.snackBar.open(error.message, 'Close');
    }
  }
}
