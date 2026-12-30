import { Component, inject, signal } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatToolbar } from '@angular/material/toolbar';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { Session } from '../core/session';

@Component({
  selector: 'app-shell',
  imports: [MatButton, MatToolbar, RouterLink, RouterOutlet],
  template: `
    <header>
      <mat-toolbar>
        <a routerLink="/invoices">
          <img src="favicon.svg" width="28" height="28" alt="" />
          Invoice Inbox
        </a>
        <span class="email" [title]="session.email()">{{ session.email() }}</span>
        <button matButton type="button" (click)="signOut()">Sign out</button>
      </mat-toolbar>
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

    mat-toolbar {
      gap: 16px;
      height: 56px;
      padding: 0 24px;
      --mat-toolbar-container-background-color: var(--mat-sys-primary);
      --mat-toolbar-container-text-color: var(--mat-sys-on-primary);
    }

    a {
      display: flex;
      flex-shrink: 0;
      align-items: center;
      gap: 10px;
      margin-right: auto;
      border-radius: var(--mat-sys-corner-small);
      color: inherit;
      font: 700 18px / 1.2 var(--mat-sys-body-large-font);
      font-stretch: 112%;
      text-decoration: none;
    }

    :is(a, button):focus-visible {
      outline: 2px solid var(--mat-sys-inverse-primary);
      outline-offset: 4px;
    }

    button:focus-visible {
      outline-offset: 0;
    }

    .email {
      overflow: hidden;
      text-overflow: ellipsis;
      color: #ccd3ef;
      font: var(--mat-sys-body-medium);
    }

    button {
      flex-shrink: 0;
      --mat-button-text-state-layer-color: var(--mat-sys-on-primary);
    }

    @media (max-width: 479px) {
      mat-toolbar {
        gap: 8px;
        padding: 0 8px 0 16px;
      }

      .email {
        font: var(--mat-sys-body-small);
      }
    }

    /* The pages go from edge to edge, because each has its own paper. */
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
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);

  protected opened(main: HTMLElement, wide: boolean): void {
    this.wide.set(wide);
    // What was pressed on the page before is gone, and the keyboard would start at the top again.
    const focusIsLost = document.activeElement === document.body;
    // Together with the shell itself, the page only opens once the navigation is over.
    const navigation = this.router.currentNavigation() ?? this.router.lastSuccessfulNavigation();
    if (focusIsLost && navigation?.previousNavigation) {
      main.focus({ preventScroll: true });
    }
  }

  /** The browser would open a file dropped beside the upload box, and what was typed would be lost. */
  protected keepPage(event: DragEvent): void {
    // Whoever takes the file has already said so.
    if (!event.defaultPrevented && event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'none';
    }
  }

  protected async signOut(): Promise<void> {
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
