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
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import { InvoiceUpload } from '../../core/invoice-upload';
import { INVOICES_CHANGED } from '../../core/invoices-changed';
import {
  InvoiceList as Answer,
  InvoiceSummary,
  InvoiceView,
  StoreError,
  worstLevel,
} from '../../core/models';
import { ReviewQueue } from '../../core/review-queue';
import { Icon } from '../../ui/icon';
import { LoadingRows } from '../../ui/loading-rows';
import { InvoiceRow } from './invoice-row';
import { ListSummary } from './list-summary';

const pollEveryMs = 3_000;

const views: readonly InvoiceView[] = ['open', 'approved', 'rejected'];

const viewNames: Record<InvoiceView, string> = {
  open: 'Open',
  approved: 'Approved',
  rejected: 'Rejected',
};

const emptyHints: Record<InvoiceView, string> = {
  open: 'Invoices wait here for you once they have been read.',
  approved: 'Invoices you approve show up here.',
  rejected: 'Invoices you reject show up here.',
};

interface Group {
  title: string;
  items: InvoiceSummary[];
  /** How many there are. The store does not send all of them when there are very many. */
  count: number;
}

/** Groups that the store counts and cuts off together. */
interface Part {
  groups: Group[];
  shown: number;
  count: number;
}

@Component({
  selector: 'app-invoice-list',
  imports: [Icon, InvoiceRow, ListSummary, LoadingRows, MatButton, MatTabsModule, RouterLink],
  template: `
    <div class="page">
      <div class="top">
        @if (overview(); as overview) {
          <app-list-summary [count]="overview.counts.needsReview" [waiting]="overview.waiting" />
        } @else {
          <h1 class="hidden">Invoices</h1>
        }
      </div>

      <nav
        mat-tab-nav-bar
        mat-stretch-tabs="false"
        disablePagination
        disableRipple
        aria-label="Invoices by status"
        [tabPanel]="panel"
      >
        @for (tab of views; track tab) {
          <a
            mat-tab-link
            routerLink="/invoices"
            [queryParams]="tab === 'open' ? {} : { status: tab }"
            [active]="tab === view()"
          >
            <span class="tab">
              {{ viewNames[tab] }}
              @if (tabCounts(); as counts) {
                <span class="count">{{ counts[tab] }}</span>
              }
            </span>
          </a>
        }
      </nav>

      <mat-tab-nav-panel #panel>
        <p class="hidden" role="status">{{ progress() }}</p>
        @if (view() === 'approved') {
          <button
            class="export"
            matButton="outlined"
            type="button"
            [disabledInteractive]="exporting()"
            [disabled]="exporting() || !tabCounts()?.approved"
            (click)="exportCsv()"
          >
            {{ exporting() ? 'Preparing…' : 'Export approved (CSV)' }}
          </button>
        }
        @if (invoices(); as invoices) {
          @if (invoices.length === 0) {
            <div class="message">
              <app-icon name="inbox" [size]="40" />
              <h2>Nothing here yet.</h2>
              <p>{{ emptyHints[view()] }}</p>
            </div>
          } @else if (view() === 'open') {
            @for (part of parts(); track $index) {
              @for (group of part.groups; track group.title) {
                <h2 [class.first]="group.title === 'With problems'">
                  {{ group.title }} <span class="count">{{ group.count }}</span>
                </h2>
                <ul role="list">
                  @for (invoice of group.items; track invoice.id) {
                    <li><app-invoice-row [invoice]="invoice" /></li>
                  }
                </ul>
              }
              @if (part.shown > 0 && part.shown < part.count) {
                <p class="more">Showing the first {{ part.shown }} of {{ part.count }}.</p>
              }
            }
          } @else {
            <ul role="list">
              @for (invoice of invoices; track invoice.id) {
                <li><app-invoice-row [invoice]="invoice" /></li>
              }
            </ul>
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
    </div>

    @if (dragging()) {
      <div class="drop"><span>Drop the PDF to upload it</span></div>
    }
  `,
  host: {
    '(dragover)': 'dragOver($event)',
    '(dragleave)': 'dragLeave($event)',
    '(drop)': 'drop($event)',
  },
  styles: `
    /* As large as the window, because a PDF can be dropped anywhere on it. */
    :host {
      display: block;
      flex: 1;
    }

    .page {
      box-sizing: border-box;
      width: min(1080px, 100% - 48px);
      margin: 0 auto;
      padding: 32px 0 40px;
    }

    /* Keeps its place until the first answer. */
    .top {
      min-height: 66px;
      margin-bottom: 14px;
    }

    nav {
      margin-bottom: 24px;
      --mat-tab-container-height: 44px;
      --mat-tab-divider-height: 1px;
      --mat-tab-divider-color: var(--line-2);
      --mat-tab-active-indicator-height: 0;
      --mat-tab-label-text-size: 15px;
      --mat-tab-label-text-weight: 550;
      --mat-tab-label-text-tracking: normal;
      --mat-tab-inactive-label-text-color: var(--muted);
      --mat-tab-inactive-ripple-color: transparent;
      --mat-tab-active-ripple-color: transparent;
    }

    nav a {
      min-width: 0;
      margin-right: 26px;
      padding: 0 1px;
    }

    nav a[aria-selected='true'] {
      box-shadow: inset 0 -2px var(--accent);
    }

    nav a:focus-visible {
      border-radius: 4px;
      outline-offset: -2px;
    }

    .count {
      margin-left: 1px;
      font-weight: 400;
    }

    h2 .count {
      margin-left: 3px;
      color: var(--muted);
    }

    mat-tab-nav-panel {
      position: relative;
      display: block;
    }

    /* In line with the tabs. */
    .export {
      position: absolute;
      right: 0;
      bottom: calc(100% + 30px);
    }

    h2 {
      margin: 0 0 8px;
      color: var(--ink-2);
      font: 600 14px / 1.45 var(--mat-sys-body-large-font);
    }

    h2.first {
      margin-bottom: 10px;
      color: var(--ink);
      font-size: 17px;
    }

    ul {
      margin: 0 0 26px;
      padding: 0;
      overflow: hidden;
      border: 1px solid var(--line);
      border-radius: var(--radius-large);
      background: var(--panel);
      list-style: none;
    }

    .first + ul {
      border-color: var(--line-2);
      box-shadow: 0 4px 14px #1f22200a;
    }

    li + li {
      border-top: 1px solid var(--line);
    }

    .more {
      margin: -14px 0 26px;
      color: var(--muted);
    }

    .message {
      display: grid;
      justify-items: center;
      gap: 8px;
      padding: 72px 0;
      color: var(--muted);
      text-align: center;
    }

    .message h2 {
      margin: 0;
      color: var(--ink);
      font-size: 17px;
    }

    .message p {
      margin: 0;
    }

    /* Lets the mouse through, or the page would seem to be left as soon as the frame shows up. */
    .drop {
      position: fixed;
      z-index: 1;
      display: grid;
      place-items: center;
      border: 2px solid var(--accent);
      border-radius: var(--radius-large);
      inset: 8px;
      pointer-events: none;
    }

    .drop span {
      padding: 12px 22px;
      border: 1px solid var(--line-2);
      border-radius: var(--radius-large);
      background: var(--panel);
      box-shadow: 0 4px 14px #1f222014;
      font-size: 16px;
      font-weight: 600;
    }

    /* Only for screen readers. */
    .hidden {
      position: absolute;
      margin: 0;
      clip-path: inset(50%);
    }

    @media (max-width: 719px) {
      .page {
        width: calc(100% - 32px);
        padding-top: 24px;
      }

      /* No room next to the tabs. */
      .export {
        position: static;
        width: 100%;
        margin-bottom: 16px;
      }
    }
  `,
})
export class InvoiceList {
  private readonly store = inject(InvoiceStore);
  private readonly uploads = inject(InvoiceUpload);
  private readonly queue = inject(ReviewQueue);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly views = views;
  protected readonly viewNames = viewNames;
  protected readonly emptyHints = emptyHints;

  private readonly view$ = inject(ActivatedRoute).queryParamMap.pipe(
    map((params) => views.find((view) => view === params.get('status')) ?? 'open'),
    distinctUntilChanged(),
  );
  /** Also reaches this list when what ends was started on a page that is gone. */
  private readonly reload$ = inject(INVOICES_CHANGED);

  protected readonly view = toSignal(this.view$, { initialValue: 'open' });

  /** Null until the first answer for the open tab. */
  protected readonly invoices = signal<InvoiceSummary[] | null>(null);
  /** What the store says about all invoices. Null until the very first answer, and stays when the tab changes. */
  protected readonly overview = signal<Omit<Answer, 'items'> | null>(null);
  protected readonly loadFailed = signal(false);

  protected readonly exporting = signal(false);
  /** True while a file is over the page. */
  protected readonly dragging = signal(false);

  protected readonly tabCounts = computed((): Record<InvoiceView, number> | null => {
    const counts = this.overview()?.counts;
    return counts
      ? {
          open: counts.needsReview + counts.failed + counts.processing,
          approved: counts.approved,
          rejected: counts.rejected,
        }
      : null;
  });

  /** The open invoices in groups: first those that wait for review, then those that are not read yet. */
  protected readonly parts = computed((): Part[] => {
    const invoices = this.invoices();
    const overview = this.overview();
    if (!invoices || !overview) {
      return [];
    }
    const { counts, waiting } = overview;
    const toReview = invoices.filter(({ status }) => status === 'needsReview');
    const unread = invoices.filter(({ status }) => status !== 'needsReview');
    const isClean = ({ problems }: InvoiceSummary) => [null, 'note'].includes(worstLevel(problems));
    return [
      part(counts.needsReview, [
        {
          title: 'With problems',
          items: toReview.filter((invoice) => !isClean(invoice)),
          count: waiting.withProblems,
        },
        {
          title: 'No problems found',
          items: toReview.filter(isClean),
          count: counts.needsReview - waiting.withProblems,
        },
      ]),
      part(counts.failed + counts.processing, [
        { title: 'Not read yet', items: unread, count: counts.failed + counts.processing },
      ]),
    ];
  });

  /** What is going on, for a screen reader. */
  protected readonly progress = computed(() => {
    if (!this.invoices() && !this.loadFailed()) {
      return 'Loading invoices…';
    }
    if (this.uploads.busy() && this.store.canUploadFiles) {
      return 'Uploading…';
    }
    return this.exporting() ? 'Preparing…' : '';
  });

  constructor() {
    this.view$
      .pipe(
        tap(() => this.startLoading()),
        // Another tab or a reload drops the answer that is still on its way.
        switchMap((view) =>
          this.reload$.pipe(
            startWith(undefined),
            switchMap(() => this.load(view)),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
  }

  protected tryAgain(): void {
    this.startLoading();
    this.keepFocus();
    this.reload$.next();
  }

  protected dragOver(event: DragEvent): void {
    if (this.takes(event)) {
      // Without this the browser opens the dropped file in place of the app.
      event.preventDefault();
      this.dragging.set(!this.uploads.busy());
    }
  }

  protected dragLeave(event: DragEvent): void {
    // Moving onto another part of the page also counts as leaving.
    if (!this.element.contains(event.relatedTarget as Node | null)) {
      this.dragging.set(false);
    }
  }

  protected drop(event: DragEvent): void {
    this.dragging.set(false);
    if (!this.takes(event)) {
      return;
    }
    event.preventDefault();
    const files = [...(event.dataTransfer?.files ?? [])];
    if (this.uploads.busy() || files.length === 0) {
      return;
    }
    if (files.length > 1) {
      this.refuse('Upload one PDF at a time.');
    } else if (!looksLikePdf(files[0])) {
      this.refuse('Only PDF files can be uploaded.');
    } else {
      this.uploads.upload(files[0]);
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

  private startLoading(): void {
    this.invoices.set(null);
    this.loadFailed.set(false);
  }

  /** Loads the list, and goes on every few seconds for as long as something is being read. */
  private load(view: InvoiceView): Observable<unknown> {
    return defer(() => this.store.list(view)).pipe(
      take(1),
      tap((answer) => {
        const { items, counts, waiting } = answer;
        this.keepFocus();
        this.invoices.set(items);
        this.overview.set({ counts, waiting });
        this.loadFailed.set(false);
        this.queue.start(view === 'open' ? answer : null);
      }),
      catchError(() => {
        // A list that is already on the screen stays there.
        this.loadFailed.set(true);
        return EMPTY;
      }),
      repeat({ delay: () => (this.shouldLoadAgain() ? timer(pollEveryMs) : EMPTY) }),
    );
  }

  /** When what has the focus goes away or moves: on to the same invoice, to the row in its place, or to the open tab. */
  private keepFocus(): void {
    const focused = document.activeElement;
    if (!focused || !this.element.contains(focused)) {
      return;
    }
    const rows = () => [...this.element.querySelectorAll<HTMLElement>('app-invoice-row a')];
    const index = rows().findIndex((row) => row === focused);
    const move = () => {
      // A row that only moves loses the focus too. Whoever has gone on to something else stays there.
      if (document.activeElement === document.body) {
        const next =
          rows().find((row) => row.id === focused.id) ??
          rows()[index] ??
          this.element.querySelector<HTMLElement>('nav [aria-selected=true]');
        next?.focus();
      }
    };
    afterNextRender({ read: move }, { injector: this.injector });
  }

  private shouldLoadAgain(): boolean {
    // A shown list that could not be reloaded may be outdated, for example after an upload.
    const outdated = this.loadFailed() && this.invoices() !== null;
    // The rows are fetched before the counts. What is read in between is processing only in its row.
    const reading = this.invoices()?.some(({ status }) => status === 'processing');
    return outdated || reading || !!this.overview()?.counts.processing;
  }

  /** Whether this page takes what is being dragged. Everything else is up to the page around it. */
  private takes(event: DragEvent): boolean {
    return this.store.canUploadFiles && !!event.dataTransfer?.types.includes('Files');
  }

  private complain(error: StoreError): void {
    // The sign-in page says itself that the session has ended.
    if (error.kind !== 'signedOut') {
      this.refuse(error.message);
    }
  }

  /** Stays until it is closed, so that nobody misses it. */
  private refuse(message: string): void {
    this.snackBar.open(message, 'Close');
  }
}

/** Leaves out empty groups. */
function part(count: number, groups: Group[]): Part {
  const filled = groups.filter(({ items }) => items.length > 0);
  return {
    groups: filled,
    shown: filled.reduce((shown, { items }) => shown + items.length, 0),
    count,
  };
}

function looksLikePdf(file: File): boolean {
  // Not every computer knows the type of a PDF.
  return file.type === '' ? /\.pdf$/i.test(file.name) : file.type === 'application/pdf';
}
