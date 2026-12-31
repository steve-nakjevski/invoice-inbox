import { effect, inject, Injectable, untracked } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { finalize, Observable, of, shareReplay } from 'rxjs';
import { ask } from '../ui/confirm-dialog';
import { Session } from './session';

/** Asks before what somebody has typed is lost. */
@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private readonly dialog = inject(MatDialog);
  private readonly session = inject(Session);

  private changed: () => boolean = () => false;
  /** The question on the screen. Whoever asks meanwhile gets the same answer. */
  private question: Observable<boolean> | null = null;

  constructor() {
    // No question stays open over the sign-in page. Closed like this, it counts as no.
    effect(() => {
      if (this.session.email() === null) {
        untracked(() => this.dialog.closeAll());
      }
    });
  }

  /** The open page says whether it has something unsaved. */
  watch(changed: () => boolean): void {
    this.changed = changed;
  }

  /** The page is gone. */
  forget(): void {
    this.changed = () => false;
  }

  /** True when nothing is unsaved or the person agrees to lose it. Nobody is asked who is no longer signed in. */
  mayLeave(): Observable<boolean> {
    if (!this.changed() || this.session.email() === null) {
      return of(true);
    }
    this.question ??= ask(this.dialog, {
      title: 'Leave without saving?',
      text: 'Your changes to this invoice are lost.',
      yes: 'Leave',
      no: 'Stay',
    }).pipe(
      finalize(() => (this.question = null)),
      shareReplay(1),
    );
    return this.question;
  }
}
