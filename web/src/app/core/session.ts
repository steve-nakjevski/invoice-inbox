import { Signal } from '@angular/core';
import { SignInResult } from './models';

export abstract class Session {
  /** The signed-in email, or null when signed out. */
  abstract readonly email: Signal<string | null>;
  /** True when the session ended by itself, until the person signs in again. */
  abstract readonly expired: Signal<boolean>;
  abstract readonly isDemo: boolean;

  /** Asks the server who is signed in. Never rejects. */
  abstract restore(): Promise<void>;
  abstract signIn(email: string, password: string): Promise<SignInResult>;
  /** Rejects when it did not work; the person is then still signed in. */
  abstract signOut(): Promise<void>;

  /** Forgets who is signed in, without calling the server. For when the server no longer knows. */
  abstract expire(): void;

  /** Only the demo build supports this. */
  abstract enterDemo(): Promise<void>;
}
