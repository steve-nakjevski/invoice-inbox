import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { map, Observable } from 'rxjs';

export interface Question {
  title: string;
  text: string;
  /** The button that goes ahead. */
  yes: string;
}

/** Asks before something that cannot be taken back. "Cancel" gets the focus, and closing the dialog counts as no. */
export function ask(dialog: MatDialog, question: Question): Observable<boolean> {
  return dialog
    .open<ConfirmDialog, Question, boolean>(ConfirmDialog, {
      data: question,
      role: 'alertdialog',
      ariaDescribedBy: 'confirm-text',
      autoFocus: '.no',
      width: '440px',
    })
    .afterClosed()
    .pipe(map((answer) => answer === true));
}

@Component({
  selector: 'app-confirm-dialog',
  imports: [MatButton, MatDialogModule],
  template: `
    <h2 mat-dialog-title>{{ question.title }}</h2>
    <mat-dialog-content id="confirm-text">{{ question.text }}</mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" class="no" mat-dialog-close>Cancel</button>
      <button matButton="filled" type="button" class="yes" [mat-dialog-close]="true">
        {{ question.yes }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    mat-dialog-content {
      overflow-wrap: anywhere;
    }

    mat-dialog-actions {
      gap: 8px;
      padding: 8px 24px 20px;
    }

    .yes {
      --mat-button-filled-container-color: var(--mat-sys-error);
      --mat-button-filled-label-text-color: var(--mat-sys-on-error);
      --mat-button-filled-state-layer-color: var(--mat-sys-on-error);
    }
  `,
})
export class ConfirmDialog {
  protected readonly question = inject<Question>(MAT_DIALOG_DATA);
}
