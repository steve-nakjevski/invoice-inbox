import { Signal } from '@angular/core';
import { SignInResult } from './models';

export abstract class Session {
  /** The signed-in email, or null when signed out. */
  abstract readonly email: Signal<string | null>;
  abstract readonly isDemo: boolean;

  /** Asks the server who is signed in. Never rejects. */
  abstract restore(): Promise<void>;
  abstract signIn(email: string, password: string): Promise<SignInResult>;
  abstract signOut(): Promise<void>;

  /** Only the demo build supports this. */
  abstract enterDemo(): Promise<void>;
}
