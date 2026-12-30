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
    mat-toolbar {
      gap: 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
      background: var(--mat-sys-surface-container-lowest);
    }

    a {
      display: flex;
      flex-shrink: 0;
      align-items: center;
      gap: 10px;
      margin-right: auto;
      border-radius: var(--mat-sys-corner-small);
      color: inherit;
      font: var(--mat-sys-title-medium);
      text-decoration: none;
    }

    a:focus-visible {
      outline: 2px solid var(--mat-sys-primary);
      outline-offset: 4px;
    }

    .email {
      overflow: hidden;
      text-overflow: ellipsis;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }

    button {
      flex-shrink: 0;
    }

    @media (max-width: 479px) {
      mat-toolbar {
        gap: 8px;
      }

      .email {
        font: var(--mat-sys-body-small);
      }
    }

    main {
      max-width: 1200px;
      margin: 0 auto;
      padding: 32px 16px 48px;
      outline: none;
    }

    :host(.wide) main {
      box-sizing: border-box;
      width: 100%;
      max-width: 1600px;
      padding: 20px 16px;
    }

    /* The page gets the height that is left, so that its parts can scroll on their own. */
    @media (min-width: 1200px) {
      :host(.wide) {
        display: flex;
        flex-direction: column;
        height: 100dvh;
      }

      :host(.wide) main {
        flex: 1;
        min-height: 0;
      }
    }
  `,
})
export class Shell {
  protected readonly session = inject(Session);
  /** For a page with "wide" in the data of its route: the whole window instead of a centred column. */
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
