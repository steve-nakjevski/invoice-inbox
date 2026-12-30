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
import { AbstractControl, FormArray, FormControl } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarRef } from '@angular/material/snack-bar';
import { ActivatedRoute, Router } from '@angular/router';
import {
  catchError,
  defer,
  EMPTY,
  filter,
  map,
  merge,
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
import { InvoiceDetail, InvoiceView, StoreError } from '../../core/models';
import { PageHeader } from '../../core/page-header';
import { ReviewQueue } from '../../core/review-queue';
import { UnsavedChanges } from '../../core/unsaved-changes';
import { ask } from '../../ui/confirm-dialog';
import { Icon } from '../../ui/icon';
import { PdfPane } from '../../ui/pdf-pane';
import { Note, ProblemNote } from '../../ui/problem-note';
import {
  controlAt,
  fieldsOf,
  hasRefusedField,
  hasValues,
  InvoiceForm,
  invoiceForm,
  ProblemsByControl,
  problemsByControl,
  refusalOf,
  refuse,
  shownForm,
} from './invoice-form';
import { findings } from './next-step';
import { ReviewDone } from './review-done';
import { ReviewFooter, stepBefore } from './review-footer';
import { ReviewForm } from './review-form';
import { ReviewHead } from './review-head';
import { ReviewRail } from './review-rail';

const pollEveryMs = 3_000;
const noticeMs = 5_000;

const correctMarked = 'Some values cannot be saved. Correct the marked fields.';
const shownOnPage = 'Some values cannot be saved. The reason is shown on the page.';
const nothingMarked = 'Some values cannot be saved. Check the dates and numbers.';
const notTheLatest = 'The latest version of this invoice could not be loaded.';

@Component({
  selector: 'app-invoice-review',
  imports: [
    Icon,
    MatButton,
    MatProgressSpinner,
    PdfPane,
    ProblemNote,
    ReviewDone,
    ReviewFooter,
    ReviewForm,
    ReviewHead,
    ReviewRail,
  ],
  host: { '(window:beforeunload)': 'keepTab($event)' },
  template: `
    <p class="status" role="status">{{ progress() || refusals() || found() }}</p>
    @if (invoice() && loadError()) {
      <div class="outdated" role="alert">
        <span>{{ notTheLatest }}</span>
        <button matButton type="button" (click)="tryAgain()">Try again</button>
      </div>
    }
    <div class="panes" [class.alone]="!invoice()" [class.queued]="queued()">
      @if (queued()) {
        <app-review-rail
          [currentId]="id()"
          [nextId]="decidedHere() ? (next()?.id ?? null) : null"
        />
      }
      @if (invoice(); as invoice) {
        <app-pdf-pane [invoiceId]="invoice.id" />
      }

      <section #card tabindex="-1" aria-label="Invoice values">
        @if (invoice(); as invoice) {
          <div class="scroll">
            <app-review-head [invoice]="invoice" [place]="place()" />
            @if (form(); as form) {
              @if (general().length > 0) {
                <div class="general">
                  @for (note of general(); track $index) {
                    <app-problem-note [note]="note" />
                  }
                </div>
              }
              <app-review-form
                [form]="form"
                [problems]="problems()"
                [changed]="changed()"
                [decided]="decided()"
                [locked]="decided() || locked()"
              />
            } @else {
              <div class="state">
                @if (invoice.status === 'processing') {
                  <mat-progress-spinner mode="indeterminate" diameter="36" aria-hidden="true" />
                  <h2>Reading it now…</h2>
                  <p>The values show up here as soon as they are read.</p>
                } @else if (invoice.status === 'failed') {
                  <app-icon name="blocking" [size]="36" />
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
          </div>
          @if (decidedHere()) {
            <app-review-done
              [decision]="invoice.status === 'approved' ? 'approved' : 'rejected'"
              [next]="next()"
              [allDone]="queue.waiting() === 0"
              (goOn)="goOn()"
            />
          } @else if (form(); as form) {
            @if (!decided()) {
              <footer
                app-review-footer
                [invoice]="invoice"
                [changed]="changed()"
                [locked]="locked()"
                [card]="card"
                (reject)="reject(invoice)"
                (save)="save(invoice, form)"
                (approve)="approve(invoice)"
              ></footer>
            }
          }
        } @else if (loadError(); as error) {
          <div class="state" role="alert">
            <h2>{{ error }}</h2>
            <button matButton="tonal" type="button" (click)="tryAgain()">Try again</button>
          </div>
        } @else {
          <div class="state loading">Loading the invoice…</div>
        }
      </section>
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex: 1;
      flex-direction: column;
      background: var(--panel);
    }

    /* Only for screen readers. */
    .status {
      position: absolute;
      margin: 0;
      clip-path: inset(50%);
    }

    .outdated {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 22px;
      border-bottom: 1px solid var(--red-line);
      background: var(--red-tint);
      color: var(--red);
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
      flex: 1;
      grid-template-columns: minmax(0, 1fr);
    }

    section {
      display: flex;
      flex-direction: column;
      outline: none;
    }

    section:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: -2px;
    }

    .scroll {
      display: flex;
      flex: 1;
      flex-direction: column;
      /* On a tablet the values stay close to their labels. */
      padding: 16px max(16px, 50% - 380px) 18px;
    }

    .general {
      display: grid;
      gap: 4px;
      margin-bottom: 14px;
      padding: 9px 12px;
      border: 1px solid var(--line-2);
      border-radius: var(--radius-large);
    }

    .reject {
      --mat-button-text-label-text-color: var(--ink);
      --mat-button-text-label-text-weight: 600;
    }

    .reject:hover:not([aria-disabled='true']) {
      --mat-button-text-label-text-color: var(--red);
      --mat-button-text-state-layer-color: var(--red);
    }

    .state {
      display: grid;
      flex: 1;
      align-content: center;
      justify-items: center;
      gap: 8px;
      padding: 40px 8px;
      text-align: center;
      overflow-wrap: anywhere;
    }

    .state p {
      margin: 0;
      color: var(--muted);
    }

    /* Not shown at once: a quick answer would only make it flash. */
    .loading {
      color: var(--muted);
      animation: appear 300ms 200ms both;
    }

    @keyframes appear {
      from {
        opacity: 0;
      }
    }

    h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 600;
      line-height: 1.3;
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      margin-top: 12px;
    }

    .state app-icon {
      color: var(--red);
    }

    /*
     * All panes as high as the window allows; the values and the side list scroll next to the PDF. Same width as in
     * PdfPane and ReviewRail.
     */
    @media (min-width: 1200px) {
      :host {
        min-height: 400px;
      }

      .panes {
        --rail: clamp(204px, 15.4vw, 236px);
        --values: clamp(476px, 35.4vw, 540px);
        grid-template: minmax(0, 1fr) / minmax(0, 1fr) var(--values);
        min-height: 0;
      }

      .queued {
        grid-template-columns: var(--rail) minmax(0, 1fr) var(--values);
      }

      .alone {
        grid-template-columns: minmax(0, 1fr);
      }

      .alone.queued {
        grid-template-columns: var(--rail) minmax(0, 1fr);
      }

      section {
        min-height: 0;
        border-left: 1px solid var(--line);
      }

      .scroll {
        min-height: 0;
        padding-inline: 22px;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--line-2) transparent;
      }
    }

    @media (max-height: 820px) {
      .scroll {
        padding-block: 12px;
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
  private readonly header = inject(PageHeader);
  private readonly unsaved = inject(UnsavedChanges);
  protected readonly queue = inject(ReviewQueue);
  private readonly card = viewChild<ElementRef<HTMLElement>>('card');

  protected readonly notTheLatest = notTheLatest;
  private readonly reload$ = new Subject<void>();
  /** The invoice is not what the side list knows any more. */
  private readonly news$ = new Subject<void>();

  /** The invoice that the address asks for. It may not be here yet. */
  protected readonly id = signal('');
  /** Counts the invoices opened on this page. What was started on an earlier one must not change this one. */
  private visit = 0;
  /** The tab that this one was opened from, as far as the first answer tells. Stays when the invoice is decided. */
  private readonly tab = signal<InvoiceView | null>(null);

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
  /** True once this page has decided it. Not for a decision that somebody has made elsewhere. */
  protected readonly decidedHere = signal(false);

  protected readonly queued = computed(
    () => this.queue.items().length > 0 && (this.tab() ?? 'open') === 'open',
  );
  protected readonly next = computed(() => this.queue.nextAfter(this.id()));
  /** Where the invoice stands among the waiting ones, or how many are left without it. */
  protected readonly place = computed(() => {
    const waiting = this.queue.waiting();
    if (this.tab() !== 'open' || !waiting) {
      return '';
    }
    if (this.decided()) {
      return `${waiting} still waiting`;
    }
    const position = this.queue.position(this.id());
    return position === null ? '' : `${position} of ${waiting}`;
  });

  protected readonly problems = computed<ProblemsByControl>(() => {
    const [invoice, form] = [this.invoice(), this.form()];
    return form && invoice && !this.decided()
      ? problemsByControl(form, invoice.problems)
      : new Map();
  });
  /** What the store refused to save, but has no field of its own. */
  private readonly otherRefusals = signal<Note[]>([]);
  /** Found once for each answer, while "lines[1]" still is the line that the check has seen. */
  private readonly otherProblems = computed<Note[]>(() => {
    const [invoice, form] = [this.invoice(), this.form()];
    if (!form || !invoice || this.decided()) {
      return [];
    }
    return invoice.problems.filter(
      ({ field }) => field === null || !showsItself(controlAt(form, field)),
    );
  });
  /** What no field of the form shows. */
  protected readonly general = computed(() => [...this.otherRefusals(), ...this.otherProblems()]);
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
    if (form === null || this.decided()) {
      return false;
    }
    return form.invalid || JSON.stringify(form.getRawValue()) !== this.filled;
  });

  /** What cannot be saved and is about no single field, for a screen reader. A field says it itself. */
  protected readonly refusals = computed(() => {
    this.edits();
    const lines = this.form()?.controls.lines;
    const messages = this.otherRefusals().map(({ message }) => message);
    return [...messages, lines && refusalOf(lines)].filter(Boolean).join(' ');
  });

  /** What the last check of this page has found, for a screen reader. Old as soon as somebody types. */
  private readonly checked = signal('');
  protected readonly found = computed(() => (this.changed() ? '' : this.checked()));

  constructor() {
    merge(this.changed$, this.news$)
      .pipe(
        filter(() => this.tab() === 'open'),
        switchMap(() => this.queue.refresh(this.id())),
        takeUntilDestroyed(),
      )
      .subscribe();
    this.changed$
      .pipe(
        filter((id) => id === this.id()),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.catchUp());
    inject(ActivatedRoute)
      .paramMap.pipe(
        map((params) => params.get('id')!),
        tap((id) => {
          this.visit++;
          this.id.set(id);
          this.busy.set(false);
          this.decidedHere.set(false);
          // There is a way back from the start. Which tab it leads to, the first answer says.
          this.tab.set(null);
          this.header.back.set('open');
          this.invoice.set(null);
          this.form.set(null);
          this.loadError.set(null);
          this.outdated.set(false);
          this.checked.set('');
          this.otherRefusals.set([]);
          this.refused = [];
          this.dismissComplaint();
          this.keepFocus();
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
    this.unsaved.watch(() => this.changed());
    this.destroyRef.onDestroy(() => {
      this.dismissComplaint();
      this.header.back.set(null);
      this.unsaved.forget();
    });
  }

  /** For the router, before it leaves this invoice. Also when the next one opens on the same page. */
  mayLeave(): Observable<boolean> {
    return this.unsaved.mayLeave();
  }

  /** Before the tab is closed or loaded again only the browser itself can ask. */
  protected keepTab(event: Event): void {
    if (this.changed()) {
      event.preventDefault();
    }
  }

  protected tryAgain(): void {
    if (!this.invoice()) {
      this.loadError.set(null);
      // The pressed button is gone now.
      this.card()?.nativeElement.focus();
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
      this.showRefusals(form);
      return;
    }
    this.act(
      invoice,
      this.store.save(invoice.id, invoice.version, fieldsOf(form)),
      (saved, here) => {
        if (here) {
          this.show(saved);
          this.checked.set(findings(saved.problems));
        }
      },
    );
  }

  protected approve(invoice: InvoiceDetail): void {
    if (this.locked() || stepBefore(invoice, this.changed())?.level === 'blocking') {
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
        this.act(invoice, this.store.reject(invoice.id, invoice.version), (rejected, here) =>
          this.showDecision(rejected, here, 'Invoice rejected.'),
        ),
    );
  }

  protected retry(invoice: InvoiceDetail): void {
    this.act(invoice, this.store.retry(invoice.id), ({ status }, here) => {
      const message = status === 'failed' ? 'It still could not be read.' : 'Reading it again…';
      this.notify(here ? message : about(invoice, message));
      if (here) {
        this.reload();
      }
    });
  }

  protected enterByHand(invoice: InvoiceDetail): void {
    this.act(invoice, this.store.enterByHand(invoice.id), (opened, here) => {
      if (here) {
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
    this.act(
      invoice,
      this.store.approve(invoice.id, invoice.version, confirmDuplicate),
      (approved, here) => this.showDecision(approved, here, 'Invoice approved.'),
    );
  }

  /** To the next invoice that waits, or to the list when there is none. */
  protected goOn(): void {
    const next = this.next();
    void this.router.navigate(next ? ['/invoices', next.id] : ['/invoices']);
  }

  /** Loads the invoice, and goes on every few seconds for as long as it is being read. */
  private load(id: string): Observable<unknown> {
    return defer(() => this.store.get(id)).pipe(
      take(1),
      tap((invoice) => {
        const before = this.invoice()?.status;
        this.show(invoice);
        if (invoice.status !== before) {
          this.news$.next();
        }
      }),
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
    const before = this.invoice()?.status;
    // The button with the focus goes away with the old state, so the focus moves on to the new one.
    // After a decision on this page "Next" gets it, and the page must not jump to the fields before that.
    const moveFocus =
      before && invoice.status !== before && !this.decidedHere() && card?.contains(focused);
    const isNext = !before && this.visit > 1;
    const triedAgain = this.loadError() !== null && !!focused?.closest('.outdated');

    this.invoice.set(invoice);
    if (this.tab() === null) {
      // One of the side list may have been decided elsewhere just now. It still was opened as a waiting one.
      const known = this.queue.items().some(({ id }) => id === invoice.id);
      const { status } = invoice;
      this.tab.set(!known && (status === 'approved' || status === 'rejected') ? status : 'open');
      this.header.back.set(this.tab());
    }
    if (this.decided()) {
      this.queue.decided(invoice);
    }
    this.loadError.set(null);
    this.outdated.set(false);
    this.checked.set('');
    this.otherRefusals.set([]);
    this.refused = [];
    const form = this.formFor(invoice);
    this.filled = JSON.stringify(form?.getRawValue());
    this.form.set(form);

    if (isNext) {
      this.whenDrawn(() => this.startAtTop());
    } else if (moveFocus) {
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

  /** Runs one action at a time. "here" is false once the person has gone on to something else. */
  private act<T>(
    invoice: InvoiceDetail,
    action: Observable<T>,
    done: (answer: T, here: boolean) => void,
  ): void {
    if (this.locked()) {
      return;
    }
    const visit = this.visit;
    this.busy.set(true);
    this.dismissComplaint();
    // Goes on when the page is left: whoever pressed the button wants it done.
    action.subscribe({
      next: (answer) => {
        const here = this.isHere(visit);
        this.settle(here);
        done(answer, here);
        // The person may have come back to it before the answer was here. That page has to catch up.
        this.changed$.next(here ? undefined : invoice.id);
      },
      error: (error: StoreError) => {
        const here = this.isHere(visit);
        this.settle(here);
        // Otherwise the store is on its way to the sign-in page, which says so itself.
        if (error.kind !== 'signedOut') {
          this.failed(invoice, error, here);
          this.changed$.next(here ? undefined : invoice.id);
        }
      },
    });
  }

  private settle(here: boolean): void {
    if (here) {
      this.busy.set(false);
    }
  }

  /** The invoice on the screen may be another one by now. What somebody has typed stays, and is only told about it. */
  private catchUp(): void {
    if (!this.changed()) {
      this.reload();
      return;
    }
    const visit = this.visit;
    this.store
      .get(this.id())
      .pipe(take(1))
      .subscribe({
        next: ({ version }) => {
          if (!this.isHere(visit) || this.locked() || version === this.invoice()?.version) {
            return;
          }
          if (this.changed()) {
            this.complain('The invoice was changed in the meantime.');
          } else {
            this.reload();
          }
        },
        // Nothing is lost: the store refuses to save an old version, and says why.
        error: () => undefined,
      });
  }

  private failed(invoice: InvoiceDetail, error: StoreError, here: boolean): void {
    if (!here) {
      this.complain(about(invoice, error.message));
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
        this.checked.set(findings(error.problems ?? invoice.problems));
        // About values that are not on the page any more: only what is saved can be approved.
        this.otherRefusals.set([]);
        break;
      case 'conflict':
        this.reload();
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
      if (!showsItself(control)) {
        others.push({ message, level: 'blocking' });
      }
    }
    this.otherRefusals.set(others);
    this.showRefusals(form);
  }

  /** Says that the form cannot be saved, and leads to the reason. */
  private showRefusals(form: InvoiceForm): void {
    const card = () => this.card()?.nativeElement;
    if (hasRefusedField(form)) {
      this.complain(correctMarked);
      this.focus(() => card()?.querySelector(':is(input, textarea).ng-invalid'));
    } else if (this.refusals()) {
      this.complain(shownOnPage);
      const place =
        this.otherRefusals().length > 0 ? '.general' : 'app-review-lines app-problem-note';
      this.whenDrawn(() => card()?.querySelector(place)?.scrollIntoView({ block: 'center' }));
    } else {
      this.complain(nothingMarked);
    }
  }

  private reload(): void {
    this.outdated.set(true);
    this.reload$.next();
  }

  /** The decided invoice stays on the screen, with the next one to go on to. */
  private showDecision(invoice: InvoiceDetail, here: boolean, message: string): void {
    this.queue.decided(invoice);
    if (!here) {
      this.notify(about(invoice, message));
      return;
    }
    this.decidedHere.set(true);
    this.show(invoice);
    this.checked.set(message);
    this.focus(() => this.card()?.nativeElement.querySelector('app-review-done button'));
  }

  /** False once the person has opened another invoice or page: then nothing may change what is there. */
  private isHere(visit: number): boolean {
    return !this.destroyRef.destroyed && this.visit === visit;
  }

  private askFirst(question: Parameters<typeof ask>[1], yes: () => void): void {
    if (!this.locked() && this.dialog.openDialogs.length === 0) {
      const visit = this.visit;
      ask(this.dialog, question)
        .pipe(filter((agreed) => agreed && this.isHere(visit)))
        .subscribe(yes);
    }
  }

  /** For the next invoice on the same page. */
  private startAtTop(): void {
    const card = this.card()?.nativeElement;
    // The fields scroll on their own on a wide window, the whole page on a narrow one.
    const values = card?.querySelector('.scroll');
    if (values) {
      values.scrollTop = 0;
    }
    document.documentElement.scrollTop = 0;
    card?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
  }

  /** The button that led to another invoice is gone, and the keyboard would start at the top of the page. */
  private keepFocus(): void {
    if (this.visit > 1) {
      this.whenDrawn(() => {
        if (document.activeElement === document.body) {
          this.card()?.nativeElement.focus({ preventScroll: true });
        }
      });
    }
  }

  private focus(find: () => HTMLElement | null | undefined): void {
    this.whenDrawn(() => find()?.focus());
  }

  private whenDrawn(read: () => void): void {
    afterNextRender({ read }, { injector: this.injector });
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

/** A message that comes after the person has left the invoice says which one it is about. */
function about(invoice: InvoiceDetail, message: string): string {
  return `${invoice.supplierName ?? invoice.originalFileName}: ${message}`;
}

/** The fields and the lines as a whole say what is wrong with them. A single line does not. */
function showsItself(control: AbstractControl | null): boolean {
  return control instanceof FormControl || control instanceof FormArray;
}
