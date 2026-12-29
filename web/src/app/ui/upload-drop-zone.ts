import { Component, inject, input, output, signal } from '@angular/core';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';

/** Takes one PDF, dropped or chosen by clicking. Says itself why it refuses anything else. */
@Component({
  selector: 'app-upload-drop-zone',
  imports: [MatProgressSpinner],
  template: `
    <label
      [class.dragging]="dragging()"
      [class.disabled]="disabled()"
      (dragover)="dragOver($event)"
      (dragleave)="dragLeave($event)"
      (drop)="drop($event)"
    >
      <!-- Only marked as disabled: a field that really is loses the keyboard focus. -->
      <input
        type="file"
        accept="application/pdf"
        [attr.aria-disabled]="disabled()"
        (click)="disabled() && $event.preventDefault()"
        (change)="browse($event)"
      />
      <span class="icon" aria-hidden="true">
        @if (disabled()) {
          <mat-progress-spinner mode="indeterminate" diameter="24" />
        } @else {
          <svg viewBox="0 0 24 24" width="24" height="24">
            <path d="M12 16V5m0 0L7.5 9.5M12 5l4.5 4.5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
          </svg>
        }
      </span>
      <span>
        <span class="title">
          @if (disabled()) {
            Uploading…
          } @else {
            Drop a PDF here or <span class="browse">choose a file</span>
          }
        </span>
        <span class="hint">One invoice at a time</span>
      </span>
    </label>
    <span class="status" role="status">{{ disabled() ? 'Uploading…' : '' }}</span>
  `,
  styles: `
    label {
      position: relative;
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 20px 24px;
      border: 1px dashed var(--mat-sys-outline);
      border-radius: var(--mat-sys-corner-large);
      background: var(--mat-sys-surface-container-lowest);
      cursor: pointer;
      transition:
        background-color 150ms,
        border-color 150ms;
    }

    label:hover,
    .dragging {
      border-color: var(--mat-sys-primary);
    }

    .dragging {
      background: var(--mat-sys-primary-container);
    }

    .disabled {
      border-color: var(--mat-sys-outline-variant);
      cursor: default;
    }

    label:has(input:focus-visible) {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 2px;
    }

    input {
      position: absolute;
      width: 1px;
      height: 1px;
      opacity: 0;
      pointer-events: none;
    }

    .icon {
      display: grid;
      flex-shrink: 0;
      place-items: center;
      width: 48px;
      height: 48px;
      border-radius: var(--mat-sys-corner-full);
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }

    path {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .title,
    .hint {
      display: block;
    }

    .title {
      font: var(--mat-sys-title-medium);
    }

    .browse {
      color: var(--mat-sys-primary);
    }

    .hint {
      color: var(--mat-sys-on-surface-variant);
    }

    /* Only for screen readers. */
    .status {
      position: absolute;
      clip-path: inset(50%);
    }
  `,
})
export class UploadDropZone {
  /** True while an upload runs. */
  readonly disabled = input(false);
  readonly fileChosen = output<File>();

  protected readonly dragging = signal(false);
  private readonly snackBar = inject(MatSnackBar);

  protected dragOver(event: DragEvent): void {
    // Without this the browser opens the dropped file in place of the app.
    event.preventDefault();
    this.dragging.set(!this.disabled() && !!event.dataTransfer?.types.includes('Files'));
  }

  protected dragLeave(event: DragEvent): void {
    // Moving onto a part of the zone also counts as leaving it.
    if (!(event.currentTarget as Node).contains(event.relatedTarget as Node | null)) {
      this.dragging.set(false);
    }
  }

  protected drop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    this.take([...(event.dataTransfer?.files ?? [])]);
  }

  protected browse(event: Event): void {
    const field = event.target as HTMLInputElement;
    const files = [...(field.files ?? [])];
    // Emptied, so that choosing the same file again is a change too.
    field.value = '';
    this.take(files);
  }

  private take(files: File[]): void {
    if (this.disabled() || files.length === 0) {
      return;
    }
    if (files.length > 1) {
      this.refuse('Upload one PDF at a time.');
    } else if (!looksLikePdf(files[0])) {
      this.refuse('Only PDF files can be uploaded.');
    } else {
      this.fileChosen.emit(files[0]);
    }
  }

  private refuse(message: string): void {
    this.snackBar.open(message, 'Close');
  }
}

function looksLikePdf(file: File): boolean {
  // Not every computer knows the type of a PDF.
  return file.type === '' ? /\.pdf$/i.test(file.name) : file.type === 'application/pdf';
}
