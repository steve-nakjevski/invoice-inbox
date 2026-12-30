import { Injectable, signal } from '@angular/core';
import { SignInResult } from '../core/models';
import { Session } from '../core/session';

const storageKey = 'invoice-inbox-demo-session';
const demoEmail = 'demo@example.com';

/** Lets every visitor of the public demo in. The browser remembers it, so that a reload stays inside. */
@Injectable()
export class DemoSession extends Session {
  private readonly currentEmail = signal<string | null>(null);

  override readonly email = this.currentEmail.asReadonly();
  override readonly expired = signal(false).asReadonly();
  override readonly isDemo = true;

  override async restore(): Promise<void> {
    try {
      this.currentEmail.set(localStorage.getItem(storageKey) === null ? null : demoEmail);
    } catch {
      // Without storage the visitor starts at the sign-in page again.
    }
  }

  override async signIn(): Promise<SignInResult> {
    throw new Error('Nobody signs in to the demo.');
  }

  override async signOut(): Promise<void> {
    this.expire();
  }

  override expire(): void {
    this.currentEmail.set(null);
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // Then nothing was remembered either.
    }
  }

  override async enterDemo(): Promise<void> {
    this.currentEmail.set(demoEmail);
    try {
      localStorage.setItem(storageKey, 'entered');
    } catch {
      // Blocked or full: the visitor is in until the next reload.
    }
  }
}
