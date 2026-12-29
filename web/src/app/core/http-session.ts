import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SignedInUser, SignInResult } from './models';
import { Session } from './session';

/** Signs in through the API. The browser keeps the session cookie. */
@Injectable()
export class HttpSession extends Session {
  private readonly http = inject(HttpClient);
  private readonly currentEmail = signal<string | null>(null);

  override readonly email = this.currentEmail.asReadonly();
  override readonly isDemo = false;

  override async restore(): Promise<void> {
    try {
      const user = await firstValueFrom(this.http.get<SignedInUser>('/api/auth/me'));
      this.currentEmail.set(user.email);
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
    this.currentEmail.set(email);
    return 'ok';
  }

  override async signOut(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', null));
    } catch {
      // The visitor asked to leave: the app shows them as signed out whatever the server says.
    }
    this.currentEmail.set(null);
  }

  override expire(): void {
    this.currentEmail.set(null);
  }

  override async enterDemo(): Promise<void> {
    throw new Error('The demo is not available here.');
  }
}
