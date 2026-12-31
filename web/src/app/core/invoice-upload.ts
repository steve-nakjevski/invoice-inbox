import { inject, Injectable, signal } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { finalize, Observable } from 'rxjs';
import { InvoiceStore } from './invoice-store';
import { INVOICES_CHANGED } from './invoices-changed';
import { InvoiceSummary, StoreError } from './models';

/** Adds invoices, one at a time, wherever in the app the file was chosen. */
@Injectable({ providedIn: 'root' })
export class InvoiceUpload {
  private readonly store = inject(InvoiceStore);
  private readonly changed$ = inject(INVOICES_CHANGED);
  private readonly snackBar = inject(MatSnackBar);
  private readonly adding = signal(false);

  readonly busy = this.adding.asReadonly();

  upload(file: File): void {
    this.add(() => this.store.upload(file));
  }

  addSample(): void {
    this.add(() => this.store.addSample());
  }

  private add(start: () => Observable<InvoiceSummary>): void {
    if (this.adding()) {
      return;
    }
    this.adding.set(true);
    // Goes on when the page is left: a file on its way still arrives, and its message is shown.
    start()
      .pipe(finalize(() => this.adding.set(false)))
      .subscribe({
        next: ({ status }) => {
          this.snackBar.open(
            status === 'failed'
              ? 'Invoice received, but it could not be read. You find it under Not read yet.'
              : 'Invoice received. Reading it now…',
            undefined,
            { duration: 5_000 },
          );
          this.changed$.next();
        },
        error: (error: StoreError) => {
          // That the session has ended, the sign-in page says itself.
          if (error.kind !== 'signedOut') {
            this.snackBar.open(error.message, 'Close');
          }
          // The file may have arrived although the answer did not.
          this.changed$.next();
        },
      });
  }
}
