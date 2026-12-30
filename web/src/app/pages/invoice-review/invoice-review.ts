import { DatePipe } from '@angular/common';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarRef } from '@angular/material/snack-bar';
import { MatTooltip } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  catchError,
  defer,
  EMPTY,
  filter,
  map,
  Observable,
  repeat,
  startWith,
  Subject,
  switchMap,
  take,
  tap,
  timer,
} from 'rxjs';
import { InvoiceStore } from '../../core/invoice-store';
import { INVOICES_CHANGED } from '../../core/invoices-changed';
import { InvoiceDetail, InvoiceStatus, StoreError } from '../../core/models';
import { ask } from '../../ui/confirm-dialog';
import { PdfPane } from '../../ui/pdf-pane';
import { ProblemList } from '../../ui/problem-list';
import { Note } from '../../ui/problem-note';
import { StatusChip } from '../../ui/status-chip';
import {
  controlAt,
  fieldsOf,
  hasValues,
  InvoiceForm,
  invoiceForm,
  ProblemsByControl,
  problemsByControl,
  refuse,
  shownForm,
} from './invoice-form';
import { ReviewForm } from './review-form';

const pollEveryMs = 3_000;
const noticeMs = 5_000;

const correctMarked = 'Some values cannot be saved. Correct the marked fields.';
const nothingMarked = 'Some values cannot be saved. Check the dates and numbers.';
const notTheLatest = 'The latest version of this invoice could not be loaded.';

@Component({
  selector: 'app-invoice-review',
  imports: [
    DatePipe,
    MatButton,
    MatProgressSpinner,
    MatTooltip,
    PdfPane,
    ProblemList,
    ReviewForm,
    RouterLink,
    StatusChip,
  ],
  template: `
    <p class="status" role="status">{{ progress() }}</p>
    <header>
      <a #back class="back" routerLink="/invoices" [queryParams]="tabOf(invoice()?.status)">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M19 12H5m6-6-6 6 6 6" />
        </svg>
        Back to invoices
      </a>
      @if (invoice(); as invoice) {
        <div class="title">
          <h1>{{ invoice.supplierName ?? invoice.originalFileName }}</h1>
          <app-status-chip [status]="invoice.status" />
        </div>
        <p>
          @if (invoice.supplierName !== null) {
            <span>{{ invoice.originalFileName }}</span>
          }
          <span>Received {{ invoice.createdAt | date: 'd MMM yyyy' }}</span>
          <span>{{ invoice.source === 'email' ? 'Email' : 'Upload' }}</span>
          @if (invoice.enteredByHand) {
            <span>This invoice was typed in by hand.</span>
          }
        </p>
      }
    </header>

    @if (invoice(); as invoice) {
      @if (loadError()) {
        <div class="outdated" role="alert">
          <span>{{ notTheLatest }}</span>
          <button matButton type="button" (click)="tryAgain()">Try again</button>
        </div>
      }
      <div class="panes">
        <app-pdf-pane [invoiceId]="invoice.id" />

        <section #card tabindex="-1" aria-label="Invoice values">
          @if (form(); as form) {
            <div class="scroll">
              @if (!decided()) {
                <app-problem-list
                  [problems]="allProblems()"
                  [ready]="invoice.canApprove"
                  [unsaved]="changed()"
                />
              }
              <app-review-form
                [form]="form"
                [problems]="problems()"
                [decided]="decided()"
                [locked]="decided() || locked()"
              />
            </div>
            @if (!decided()) {
              <footer>
                <button
                  matButton
                  type="button"
                  class="reject"
                  disabledInteractive
                  [disabled]="locked()"
                  (click)="reject(invoice)"
                >
                  Reject
                </button>
                <button
                  matButton="outlined"
                  type="button"
                  disabledInteractive
                  [disabled]="locked() || !changed()"
                  (click)="save(invoice, form)"
                >
                  Save and check
                </button>
                <button
                  matButton="filled"
                  type="button"
                  disabledInteractive
                  matTooltipPosition="above"
                  [disabled]="locked() || !!notYet()"
                  [matTooltip]="notYet()"
                  (click)="approve(invoice)"
                >
                  Approve
                </button>
              </footer>
            }
          } @else {
            <div class="state">
              @if (invoice.status === 'processing') {
                <mat-progress-spinner mode="indeterminate" diameter="36" aria-hidden="true" />
                <h2>Reading it now…</h2>
                <p>The values show up here as soon as they are read.</p>
              } @else if (invoice.status === 'failed') {
                <svg class="error" viewBox="0 0 24 24" width="40" height="40" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7.5v5.5m0 3.2v.1" />
                </svg>
                <h2>This invoice could not be read.</h2>
                <p>{{ invoice.failureReason }}</p>
              } @else {
                <h2>No values were entered.</h2>
              }
              <div class="actions">
                @if (invoice.canRetry) {
                  <button
                    matButton="filled"
                    type="button"
                    disabledInteractive
                    [disabled]="locked()"
                    (click)="retry(invoice)"
                  >
                    Retry
                  </button>
                }
                @if (invoice.status === 'failed') {
                  <button
                    matButton="outlined"
                    type="button"
                    disabledInteractive
                    [disabled]="locked()"
                    (click)="enterByHand(invoice)"
                  >
                    Type it in
                  </button>
                  <button
                    matButton
                    type="button"
                    class="reject"
                    disabledInteractive
                    [disabled]="locked()"
                    (click)="reject(invoice)"
                  >
                    Reject
                  </button>
                }
              </div>
            </div>
          }
        </section>
      </div>
    } @else if (loadError(); as error) {
      <div class="state" role="alert">
        <h2>{{ error }}</h2>
        <button matButton="tonal" type="button" (click)="tryAgain()">Try again</button>
      </div>
    } @else {
      <div class="state loading">Loading the invoice…</div>
    }
  `,
  host: { '[attr.data-copy]': 'invoice()?.status' },
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-direction: column;
      gap: 14px;
      box-sizing: border-box;
      padding: 14px max(24px, (100% - 1680px) / 2) 20px;
      background: var(--copy, var(--mat-sys-surface-container));
    }

    /* The paper changes when the invoice is decided. */
    @media (prefers-reduced-motion: no-preference) {
      :host {
        transition: background-color 400ms;
      }
    }

    header {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      justify-content: space-between;
      gap: 4px 32px;
    }

    .back {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-right: max(0px, 100% - 170px);
      border-radius: var(--mat-sys-corner-extra-small);
      color: inherit;
      font: var(--mat-sys-label-large);
      text-decoration: none;
    }

    .back:hover {
      text-decoration: underline;
    }

    .back:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 3px;
    }

    .title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 12px;
    }

    h1 {
      margin: 0;
      font: 750 32px / 1.15 var(--mat-sys-body-large-font);
      font-stretch: 115%;
      letter-spacing: -0.025em;
      overflow-wrap: anywhere;
    }

    p {
      margin: 0;
      color: var(--mat-sys-on-surface-variant);
      overflow-wrap: anywhere;
    }

    header p {
      display: flex;
      flex-wrap: wrap;
      gap: 0 20px;
      padding-bottom: 4px;
      color: inherit;
    }

    /* Only for screen readers. */
    .status {
      position: absolute;
      clip-path: inset(50%);
    }

    .outdated {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 8px 4px 16px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-error-container);
      color: var(--mat-sys-on-error-container);
    }

    .outdated span {
      flex: 1;
    }

    .outdated button {
      flex-shrink: 0;
      --mat-button-text-label-text-color: currentColor;
    }

    .panes {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 16px;
    }

    section {
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
      outline: none;
    }

    section:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
    }

    /* Without the colour around them, a line shows where each part ends. */
    @media (forced-colors: active) {
      :is(section, app-pdf-pane):not(:focus-visible) {
        outline: 1px solid;
      }
    }

    .scroll {
      display: grid;
      align-content: start;
      gap: 20px;
      padding: 16px;
    }

    footer {
      position: sticky;
      bottom: 0;
      z-index: 1;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: end;
      gap: 8px;
      padding: 12px 16px;
      border-top: 1px solid var(--mat-sys-outline-variant);
      border-radius: 0 0 var(--mat-sys-corner-large) var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
    }

    footer button {
      --mat-button-outlined-horizontal-padding: 16px;
      flex-shrink: 0;
      white-space: nowrap;
    }

    footer .reject {
      margin-right: auto;
    }

    .reject:not([aria-disabled='true']) {
      --mat-button-text-label-text-color: var(--mat-sys-error);
      --mat-button-text-state-layer-color: var(--mat-sys-error);
    }

    .state {
      display: grid;
      align-content: center;
      justify-items: center;
      gap: 8px;
      padding: 56px 24px;
      text-align: center;
    }

    /* Not shown at once: a quick answer would only make it flash. */
    .loading {
      color: var(--mat-sys-on-surface-variant);
      animation: appear 300ms 200ms both;
    }

    @keyframes appear {
      from {
        opacity: 0;
      }
    }

    h2 {
      margin: 0;
      font: 700 20px / 1.2 var(--mat-sys-body-large-font);
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      margin-top: 12px;
    }

    svg {
      flex-shrink: 0;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .error {
      color: var(--mat-sys-error);
    }

    @media (max-width: 719px) {
      :host {
        padding-inline: 12px;
      }

      h1 {
        font-size: 26px;
      }
    }

    /* Both panes as high as the window allows; the values scroll next to the PDF. Same width as in PdfPane. */
    @media (min-width: 1200px) {
      :host {
        min-height: 400px;
      }

      .panes {
        flex: 1;
        /* In less than about 650px the toolbar of Chrome's PDF viewer is cut off and the viewer scrolls sideways. */
        grid-template: minmax(0, 1fr) / minmax(680px, 1fr) minmax(0, 1fr);
        min-height: 0;
      }

      section {
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }

      .scroll,
      section .state {
        flex: 1;
        min-height: 0;
      }

      .scroll {
        padding: 18px 22px 22px;
        overflow-y: auto;
      }

      footer {
        position: static;
        padding: 12px 22px;
      }
    }
  `,
})
export class InvoiceReview {
  private readonly store = inject(InvoiceStore);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly changed$ = inject(INVOICES_CHANGED);
  private readonly card = viewChild<ElementRef<HTMLElement>>('card');
  private readonly back = viewChild.required<ElementRef<HTMLElement>>('back');

  protected readonly notTheLatest = notTheLatest;
  private readonly reload$ = new Subject<void>();

  /** As it was last loaded or answered. Null until the first answer. */
  protected readonly invoice = signal<InvoiceDetail | null>(null);
  /** Null when there is nothing to show in it. */
  protected readonly form = signal<InvoiceForm | null>(null);
  protected readonly loadError = signal<string | null>(null);
  /** What is going on, for a screen reader. */
  protected readonly progress = computed(() => {
    const invoice = this.invoice();
    if (invoice) {
      return invoice.status === 'processing' ? 'Reading it now…' : '';
    }
    return this.loadError() ? '' : 'Loading the invoice…';
  });

  private readonly busy = signal(false);
  /** The invoice has changed in the store, and the new one is not here yet. */
  private readonly outdated = signal(false);
  protected readonly locked = computed(() => this.busy() || this.outdated());

  protected readonly decided = computed(() =>
    ['approved', 'rejected'].includes(this.invoice()?.status ?? ''),
  );
  protected readonly problems = computed<ProblemsByControl>(() => {
    const [invoice, form] = [this.invoice(), this.form()];
    return form && invoice && !this.decided()
      ? problemsByControl(form, invoice.problems)
      : new Map();
  });
  /** What the store refused to save, but has no field of its own. */
  private readonly otherRefusals = signal<Note[]>([]);
  protected readonly allProblems = computed(() => [
    ...this.otherRefusals(),
    ...(this.invoice()?.problems ?? []),
  ]);
  private refused: AbstractControl[] = [];
  /** The complaint this page opened last. It may be closed already. */
  private complaint: MatSnackBarRef<unknown> | null = null;

  /** What was in the form before anybody typed. */
  private filled = '';
  private readonly edits = toSignal(
    toObservable(this.form).pipe(switchMap((form) => form?.events ?? EMPTY)),
  );
  protected readonly changed = computed(() => {
    this.edits();
    const form = this.form();
    return form !== null && (form.invalid || JSON.stringify(form.getRawValue()) !== this.filled);
  });

  /** Why the invoice cannot be approved at the moment. Empty when it can. */
  protected readonly notYet = computed(() => {
    if (this.changed()) {
      return 'Save your changes first.';
    }
    const invoice = this.invoice();
    if (!invoice || invoice.canApprove) {
      return '';
    }
    return (
      invoice.problems.find((problem) => problem.level === 'blocking')?.title ??
      'This invoice cannot be approved.'
    );
  });

  constructor() {
    inject(ActivatedRoute)
      .paramMap.pipe(
        map((params) => params.get('id')!),
        tap(() => {
          this.invoice.set(null);
          this.form.set(null);
          this.loadError.set(null);
          this.outdated.set(false);
          this.otherRefusals.set([]);
          this.refused = [];
          this.dismissComplaint();
        }),
        // A reload drops the answer that is still on its way.
        switchMap((id) =>
          this.reload$.pipe(
            startWith(undefined),
            switchMap(() => this.load(id)),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe();
    this.destroyRef.onDestroy(() => this.dismissComplaint());
  }

  protected tabOf(status?: InvoiceStatus): { status?: InvoiceStatus } {
    return !status || status === 'needsReview' ? {} : { status };
  }

  protected tryAgain(): void {
    if (!this.invoice()) {
      this.loadError.set(null);
      // The pressed button is gone now.
      this.back().nativeElement.focus();
    }
    this.reload$.next();
  }

  protected save(invoice: InvoiceDetail, form: InvoiceForm): void {
    if (this.locked() || !this.changed()) {
      return;
    }
    this.dismissComplaint();
    // What the store refused may be sent again: only the store knows whether it is right now.
    this.refused.forEach((control) => control.updateValueAndValidity());
    this.refused = [];
    this.otherRefusals.set([]);
    if (form.invalid) {
      form.markAllAsTouched();
      this.complain(correctMarked);
      this.focusFirstMarked();
      return;
    }
    this.act(invoice, this.store.save(invoice.id, invoice.version, fieldsOf(form)), (saved) => {
      if (this.isHere(invoice)) {
        this.show(saved);
      }
    });
  }

  protected approve(invoice: InvoiceDetail): void {
    if (this.locked() || this.notYet()) {
      return;
    }
    if (invoice.needsDuplicateConfirmation) {
      this.approveDuplicate(invoice);
    } else {
      this.sendApproval(invoice, false);
    }
  }

  protected reject(invoice: InvoiceDetail): void {
    this.askFirst(
      {
        title: 'Reject this invoice?',
        text: 'It moves to Rejected and can no longer be changed.',
        yes: 'Reject',
      },
      () =>
        this.act(invoice, this.store.reject(invoice.id, invoice.version), () =>
          this.leave(invoice, 'Invoice rejected.'),
        ),
    );
  }

  protected retry(invoice: InvoiceDetail): void {
    this.act(invoice, this.store.retry(invoice.id), ({ status }) => {
      this.notify(status === 'failed' ? 'It still could not be read.' : 'Reading it again…');
      this.reload(invoice);
    });
  }

  protected enterByHand(invoice: InvoiceDetail): void {
    this.act(invoice, this.store.enterByHand(invoice.id), (opened) => {
      if (this.isHere(invoice)) {
        this.show(opened);
      }
    });
  }

  private approveDuplicate(invoice: InvoiceDetail): void {
    this.askFirst(
      {
        title: 'Approve a duplicate?',
        text:
          `An approved invoice from ${invoice.supplierName} already has the number ` +
          `${invoice.invoiceNumber}. Approving this one could mean paying it twice.`,
        yes: 'Approve anyway',
      },
      () => this.sendApproval(invoice, true),
    );
  }

  private sendApproval(invoice: InvoiceDetail, confirmDuplicate: boolean): void {
    this.act(invoice, this.store.approve(invoice.id, invoice.version, confirmDuplicate), () =>
      this.leave(invoice, 'Invoice approved.'),
    );
  }

  /** Loads the invoice, and goes on every few seconds for as long as it is being read. */
  private load(id: string): Observable<unknown> {
    return defer(() => this.store.get(id)).pipe(
      take(1),
      tap((invoice) => this.show(invoice)),
      catchError((error: StoreError) => {
        // An invoice that is already on the screen stays there.
        this.loadError.set(error.message);
        return EMPTY;
      }),
      repeat({ delay: () => (this.shouldLoadAgain() ? timer(pollEveryMs) : EMPTY) }),
    );
  }

  private shouldLoadAgain(): boolean {
    const invoice = this.invoice();
    return invoice !== null && (invoice.status === 'processing' || this.outdated());
  }

  private show(invoice: InvoiceDetail): void {
    const card = this.card()?.nativeElement;
    const focused = document.activeElement;
    // The button with the focus goes away with the old state, so the focus moves on to the new one.
    const moveFocus = invoice.status !== this.invoice()?.status && card?.contains(focused);
    const triedAgain = this.loadError() !== null && !!focused?.closest('.outdated');

    this.invoice.set(invoice);
    this.loadError.set(null);
    this.outdated.set(false);
    this.otherRefusals.set([]);
    this.refused = [];
    const form = this.formFor(invoice);
    this.filled = JSON.stringify(form?.getRawValue());
    this.form.set(form);

    if (moveFocus) {
      this.focus(() => card?.querySelector<HTMLElement>('input') ?? card);
    } else if (triedAgain) {
      this.focus(() => card);
    }
  }

  private formFor(invoice: InvoiceDetail): InvoiceForm | null {
    if (invoice.status === 'needsReview') {
      return invoiceForm(invoice);
    }
    return this.decided() && hasValues(invoice) ? shownForm(invoice) : null;
  }

  /** Runs one action at a time. */
  private act<T>(invoice: InvoiceDetail, action: Observable<T>, done: (answer: T) => void): void {
    if (this.locked()) {
      return;
    }
    this.busy.set(true);
    this.dismissComplaint();
    // Goes on when the page is left: whoever pressed the button wants it done.
    action.subscribe({
      next: (answer) => {
        this.busy.set(false);
        done(answer);
        this.changed$.next();
      },
      error: (error: StoreError) => {
        this.busy.set(false);
        this.failed(invoice, error);
        this.changed$.next();
      },
    });
  }

  private failed(invoice: InvoiceDetail, error: StoreError): void {
    if (error.kind === 'signedOut') {
      // The store is on its way to the sign-in page, which says so itself.
      return;
    }
    if (!this.isHere(invoice)) {
      this.complain(error.message);
      return;
    }
    switch (error.kind) {
      case 'needsConfirmation':
        this.approveDuplicate(invoice);
        return;
      case 'invalid':
        this.markRefused(error.fieldErrors ?? {});
        return;
      case 'blocked':
        this.invoice.set({
          ...invoice,
          problems: error.problems ?? invoice.problems,
          canApprove: false,
        });
        break;
      case 'conflict':
        this.reload(invoice);
        break;
    }
    this.complain(error.message);
  }

  private markRefused(fieldErrors: Record<string, string>): void {
    const form = this.form()!;
    const others: Note[] = [];
    for (const [field, message] of Object.entries(fieldErrors)) {
      const control = controlAt(form, field);
      if (control) {
        refuse(control, message);
        this.refused.push(control);
      }
      // Only a single field shows it itself.
      if (!(control instanceof FormControl)) {
        others.push({ message, level: 'blocking' });
      }
    }
    this.otherRefusals.set(others);
    this.complain(Object.keys(fieldErrors).length > 0 ? correctMarked : nothingMarked);
    this.focusFirstMarked();
  }

  private reload(invoice: InvoiceDetail): void {
    if (this.isHere(invoice)) {
      this.outdated.set(true);
      this.reload$.next();
    }
  }

  /** After a decision: back to where the invoice was in the list. */
  private leave(invoice: InvoiceDetail, message: string): void {
    this.notify(message);
    if (this.isHere(invoice)) {
      // Nothing more can be done with it here.
      this.outdated.set(true);
      void this.router.navigate(['/invoices'], { queryParams: this.tabOf(invoice.status) });
    }
  }

  /** False once the person has gone somewhere else: then nothing may load or navigate any more. */
  private isHere(invoice: InvoiceDetail): boolean {
    return !this.destroyRef.destroyed && this.invoice()?.id === invoice.id;
  }

  private askFirst(question: Parameters<typeof ask>[1], yes: () => void): void {
    if (!this.locked() && this.dialog.openDialogs.length === 0) {
      ask(this.dialog, question).pipe(filter(Boolean)).subscribe(yes);
    }
  }

  private focusFirstMarked(): void {
    this.focus(() => this.card()?.nativeElement.querySelector(':is(input, textarea).ng-invalid'));
  }

  private focus(find: () => HTMLElement | null | undefined): void {
    afterNextRender({ read: () => find()?.focus() }, { injector: this.injector });
  }

  private notify(message: string): void {
    this.snackBar.open(message, undefined, { duration: noticeMs });
  }

  /** Stays until it is closed or out of date, so that nobody misses it. At the top, away from the buttons. */
  private complain(message: string): void {
    this.complaint = this.snackBar.open(message, 'Close', { verticalPosition: 'top' });
  }

  /** Only the page's own: other messages may be on the screen too. */
  private dismissComplaint(): void {
    this.complaint?.dismiss();
    this.complaint = null;
  }
}
