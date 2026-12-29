import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { SignedInUser, SignInResult } from './models';
import { Session } from './session';

/** After this the app stops waiting to hear who is signed in, so that it never stays blank. */
const whoAmITimeoutMs = 10_000;

/** Signs in through the API. The browser keeps the session cookie. */
@Injectable()
export class HttpSession extends Session {
  private readonly http = inject(HttpClient);
  private readonly currentEmail = signal<string | null>(null);
  private readonly endedByItself = signal(false);

  override readonly email = this.currentEmail.asReadonly();
  override readonly expired = this.endedByItself.asReadonly();
  override readonly isDemo = false;

  override async restore(): Promise<void> {
    try {
      this.currentEmail.set(await this.askWhoIsSignedIn());
    } catch {
      this.currentEmail.set(null);
    }
  }

  override async signIn(email: string, password: string): Promise<SignInResult> {
    try {
      await firstValueFrom(this.http.post('/api/auth/login', { email, password }));
    } catch (error) {
      const status = error instanceof HttpErrorResponse ? error.status : 0;
      return status === 401 ? 'wrong' : status === 429 ? 'tooMany' : 'error';
    }
    // The login answer does not say how the server knows the address.
    this.currentEmail.set(await this.askWhoIsSignedIn().catch(() => email.trim()));
    this.endedByItself.set(false);
    return 'ok';
  }

  override async signOut(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', null));
    } catch (error) {
      // 401: there is no session left. Otherwise the cookie still works, so the person is not signed out.
      if (!(error instanceof HttpErrorResponse && error.status === 401)) {
        throw error;
      }
    }
    this.currentEmail.set(null);
    // Another request may have got a 401 while this one was under way.
    this.endedByItself.set(false);
  }

  override expire(): void {
    // A late answer to somebody who has signed out in the meantime is no news.
    if (this.currentEmail() !== null) {
      this.endedByItself.set(true);
    }
    this.currentEmail.set(null);
  }

  override async enterDemo(): Promise<void> {
    throw new Error('The demo is not available here.');
  }

  private async askWhoIsSignedIn(): Promise<string> {
    const request = this.http.get<SignedInUser>('/api/auth/me').pipe(timeout(whoAmITimeoutMs));
    return (await firstValueFrom(request)).email;
  }
}
