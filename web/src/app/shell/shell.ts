import { Component, inject } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatToolbar } from '@angular/material/toolbar';
import { Router, RouterOutlet } from '@angular/router';
import { Session } from '../core/session';

@Component({
  selector: 'app-shell',
  imports: [MatButton, MatToolbar, RouterOutlet],
  template: `
    <mat-toolbar>
      <span class="product">Invoice Inbox</span>
      <span class="email">{{ session.email() }}</span>
      <button matButton type="button" (click)="signOut()">Sign out</button>
    </mat-toolbar>
    <main>
      <router-outlet />
    </main>
  `,
  styles: `
    mat-toolbar {
      gap: 16px;
      border-bottom: 1px solid var(--mat-sys-outline-variant);
    }

    .product {
      flex: 1;
      white-space: nowrap;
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

    main {
      max-width: 1200px;
      margin: 0 auto;
      padding: 24px 16px;
    }
  `,
})
export class Shell {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);

  protected async signOut(): Promise<void> {
    try {
      await this.session.signOut();
    } catch {
      this.snackBar.open('Signing out did not work. Please try again.', 'Close');
      return;
    }
    await this.router.navigateByUrl('/sign-in');
  }
}
