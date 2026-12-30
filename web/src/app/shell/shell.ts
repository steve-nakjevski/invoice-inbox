import { afterNextRender, Component, inject, Injector, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { InvoiceStore } from '../core/invoice-store';
import { InvoiceUpload } from '../core/invoice-upload';
import { INVOICES_CHANGED } from '../core/invoices-changed';
import { PageHeader } from '../core/page-header';
import { Session } from '../core/session';
import { UnsavedChanges } from '../core/unsaved-changes';
import { Icon } from '../ui/icon';

@Component({
  selector: 'app-shell',
  imports: [Icon, MatButton, RouterLink, RouterOutlet],
  template: `
    <header>
      <a class="name" routerLink="/invoices">
        <app-icon name="inbox" [size]="22" />
        Invoice Inbox
      </a>
      @if (session.isDemo) {
        <span class="demo">Demo</span>
      }
      @if (back(); as view) {
        <a
          class="back"
          routerLink="/invoices"
          [queryParams]="view === 'open' ? {} : { status: view }"
        >
          <app-icon name="back" [size]="16" />
          <span>All<span class="more"> invoices</span></span>
        </a>
      }
      <div class="actions">
        @if (!back()) {
          @if (store.canUploadFiles) {
            <button
              matButton="outlined"
              type="button"
              disabledInteractive
              [disabled]="uploads.busy()"
              (click)="chooseFile(file)"
            >
              <span class="with-icon">
                <app-icon name="upload" />
                <span>Upload<span class="more"> invoice</span></span>
              </span>
            </button>
            <input #file type="file" accept="application/pdf" hidden (change)="upload(file)" />
          } @else {
            <button
              matButton="outlined"
              type="button"
              disabledInteractive
              [disabled]="uploads.busy()"
              (click)="uploads.addSample()"
            >
              Add a sample<span class="more"> invoice</span>
            </button>
          }
        }
        @if (session.isDemo) {
          <button matButton type="button" (click)="resetDemo()">
            Reset<span class="more"> demo</span>
          </button>
        } @else {
          <button matButton type="button" (click)="signOut()">Sign out</button>
        }
      </div>
    </header>
    <main #main tabindex="-1">
      <router-outlet
        #outlet="outlet"
        (activate)="opened(main, !!outlet.activatedRouteData['wide'])"
      />
    </main>
  `,
  host: {
    '[class.wide]': 'wide()',
    '(document:dragover)': 'keepPage($event)',
    '(document:drop)': 'keepPage($event)',
  },
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      min-height: 100dvh;
    }

    header {
      display: flex;
      flex-shrink: 0;
      align-items: center;
      box-sizing: border-box;
      height: 56px;
      padding: 0 24px;
      border-bottom: 1px solid var(--line);
      background: var(--panel);
      white-space: nowrap;
    }

    a {
      display: flex;
      align-items: center;
      border-radius: var(--radius);
      text-decoration: none;
    }

    .name {
      gap: 9px;
      color: var(--ink);
      font-size: 17px;
      font-weight: 650;
      letter-spacing: -0.01em;
    }

    .name app-icon {
      color: var(--accent);
    }

    .demo {
      margin-left: 12px;
      padding: 1px 8px;
      border-radius: 4px;
      background: var(--label);
      color: var(--ink-2);
      font-size: 12px;
      font-weight: 550;
      line-height: 19px;
    }

    .back {
      position: relative;
      gap: 7px;
      margin-left: 30px;
      padding: 6px 10px;
      color: var(--ink-2);
      font-weight: 550;
    }

    .back:hover {
      color: var(--accent);
    }

    /* Between the name of the app and the way back. */
    .back::before {
      position: absolute;
      inset: 4px auto 4px -10px;
      border-left: 1px solid var(--line-2);
      content: '';
    }

    .actions {
      display: flex;
      gap: 8px;
      margin-left: auto;
    }

    .actions button {
      min-width: 0;
    }

    .with-icon {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    /* Everything still fits at 360 pixels. A screen reader goes on reading the whole name. */
    @media (max-width: 599px) {
      header {
        padding: 0 8px 0 12px;
      }

      .name {
        gap: 7px;
        font-size: 16px;
      }

      .demo {
        margin-left: 8px;
        padding: 1px 6px;
      }

      .back {
        gap: 5px;
        margin-left: 14px;
        padding: 6px;
      }

      .back::before {
        left: -6px;
      }

      .actions {
        gap: 4px;
        --mat-button-outlined-horizontal-padding: 10px;
        --mat-button-text-horizontal-padding: 8px;
      }

      .more {
        position: absolute;
        width: 1px;
        overflow: hidden;
        clip-path: inset(50%);
      }
    }

    @media (max-width: 379px) {
      .name {
        gap: 5px;
      }

      .demo {
        margin-left: 6px;
        padding: 1px 5px;
      }

      .actions {
        gap: 2px;
        --mat-button-outlined-horizontal-padding: 8px;
        --mat-button-text-horizontal-padding: 6px;
      }
    }

    /* The pages go from edge to edge, and each sets its own space at the sides. */
    main {
      display: flex;
      flex: 1;
      flex-direction: column;
      outline: none;
    }

    /*
     * The page gets the height that is left, so that its parts can scroll on their own. From the same width on
     * as the two panes of the review page and the PDF in PdfPane.
     */
    @media (min-width: 1200px) {
      :host(.wide) {
        height: 100dvh;
      }

      :host(.wide) main {
        min-height: 0;
      }
    }
  `,
})
export class Shell {
  protected readonly session = inject(Session);
  /** For a page with "wide" in the data of its route: as high as the window, so that its parts scroll. */
  protected readonly wide = signal(false);
  protected readonly store = inject(InvoiceStore);
  protected readonly uploads = inject(InvoiceUpload);
  protected readonly back = inject(PageHeader).back;
  private readonly changed$ = inject(INVOICES_CHANGED);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);
  private readonly injector = inject(Injector);

  protected opened(main: HTMLElement, wide: boolean): void {
    this.wide.set(wide);
    // Together with the shell itself, the page only opens once the navigation is over.
    const navigation = this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation();
    if (!navigation?.previousNavigation) {
      return;
    }
    // What was pressed is gone, on the page before or in the header, and the keyboard would start at the top again.
    const moveLostFocus = () => {
      if (document.activeElement === document.body) {
        main.focus({ preventScroll: true });
      }
    };
    afterNextRender({ read: moveLostFocus }, { injector: this.injector });
  }

  /** The browser would open a file that no page takes, and what was typed would be lost. */
  protected keepPage(event: DragEvent): void {
    // Whoever takes the file has already said so.
    if (!event.defaultPrevented && event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'none';
    }
  }

  protected chooseFile(field: HTMLInputElement): void {
    // A button that only looks disabled can still be pressed.
    if (!this.uploads.busy()) {
      field.click();
    }
  }

  protected upload(field: HTMLInputElement): void {
    const file = field.files?.[0];
    // Emptied, so that the same file can be chosen again.
    field.value = '';
    if (file) {
      this.uploads.upload(file);
    }
  }

  protected async resetDemo(): Promise<void> {
    if (!(await firstValueFrom(this.unsaved.mayLeave()))) {
      return;
    }
    // Agreed: the page is not to ask again on the way out.
    this.unsaved.forget();
    this.store.reset();
    await this.router.navigateByUrl('/invoices');
    // The list may have been open already.
    this.changed$.next();
    this.snackBar.open('The demo starts again with the six sample invoices.', undefined, {
      duration: 5000,
    });
  }

  protected async signOut(): Promise<void> {
    if (!(await firstValueFrom(this.unsaved.mayLeave()))) {
      return;
    }
    try {
      await this.session.signOut();
    } catch {
      this.snackBar.open('Signing out did not work. Please try again.', 'Close');
      return;
    }
    this.snackBar.dismiss();
    await this.router.navigateByUrl('/sign-in');
  }
}
