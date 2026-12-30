import {
  afterNextRender,
  Component,
  ElementRef,
  inject,
  Injector,
  linkedSignal,
  signal,
} from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import { MatCard, MatCardContent } from '@angular/material/card';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { Router } from '@angular/router';
import { SignInResult } from '../../core/models';
import { Session } from '../../core/session';

const messages: Record<Exclude<SignInResult, 'ok'>, string> = {
  wrong: 'Email or password is not right.',
  tooMany: 'Too many tries. Wait a minute and try again.',
  error: 'Sign-in did not work. Please try again.',
};

const signedOut = 'You are signed out. Sign in again.';
const incomplete = 'Enter your email and password.';

@Component({
  selector: 'app-sign-in',
  imports: [
    MatButton,
    MatCard,
    MatCardContent,
    MatFormField,
    MatInput,
    MatLabel,
    ReactiveFormsModule,
  ],
  template: `
    <main>
      <mat-card appearance="outlined">
        <mat-card-content>
          <h1>Invoice Inbox</h1>
          <p class="description">Invoices arrive, AI reads them, you check and approve.</p>
          @if (session.isDemo) {
            <button matButton="filled" type="button" (click)="enterDemo()">Try the demo</button>
            <p class="demo-note">Sample invoices only. Nothing you change leaves your browser.</p>
          } @else {
            <form [formGroup]="form" (ngSubmit)="submit()">
              <mat-form-field appearance="outline" hideRequiredMarker>
                <mat-label>Email</mat-label>
                <input matInput type="email" formControlName="email" autocomplete="username" />
              </mat-form-field>
              <mat-form-field appearance="outline" hideRequiredMarker>
                <mat-label>Password</mat-label>
                <input
                  matInput
                  type="password"
                  formControlName="password"
                  autocomplete="current-password"
                />
              </mat-form-field>
              <p class="message" role="alert">{{ message() }}</p>
              <button matButton="filled" type="submit" disabledInteractive [disabled]="running()">
                Sign in
              </button>
            </form>
          }
        </mat-card-content>
      </mat-card>
    </main>
  `,
  styles: `
    main {
      display: grid;
      place-items: center;
      box-sizing: border-box;
      min-height: 100dvh;
      padding: 16px 40px 40px 16px;
      background: var(--mat-sys-primary);
    }

    /* A form in several parts: the coloured copies lie under the white one. */
    mat-card {
      box-sizing: border-box;
      width: 100%;
      max-width: 420px;
      padding: 20px 12px;
      border: 0;
      border-radius: 4px;
      box-shadow:
        8px 8px 0 var(--yellow-paper),
        16px 16px 0 var(--pink-paper),
        24px 24px 0 var(--green-paper);
    }

    /* Shadows and colours are gone there. */
    @media (forced-colors: active) {
      mat-card {
        border: 1px solid;
      }
    }

    h1 {
      margin: 0 0 10px;
      font: 750 38px / 1 var(--mat-sys-body-large-font);
      font-stretch: 115%;
      letter-spacing: -0.03em;
    }

    .description {
      margin: 0 0 24px;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-large);
    }

    form {
      display: flex;
      flex-direction: column;
    }

    .message {
      min-height: 20px;
      margin: 0 0 16px;
      color: var(--mat-sys-error);
    }

    mat-card-content > button {
      width: 100%;
    }

    .demo-note {
      margin: 16px 0 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-medium);
    }
  `,
})
export class SignIn {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  protected readonly form = inject(NonNullableFormBuilder).group({
    email: ['', Validators.required],
    password: ['', Validators.required],
  });
  protected readonly running = signal(false);
  /** Says that the session has ended for as long as that is so. What the form says itself stays. */
  protected readonly message = linkedSignal<boolean, string>({
    source: this.session.expired,
    computation: (expired, previous) => {
      if (expired) {
        return signedOut;
      }
      return previous && previous.value !== signedOut ? previous.value : '';
    },
  });

  constructor() {
    this.focus(this.session.isDemo ? 'button' : 'input');
  }

  protected async enterDemo(): Promise<void> {
    await this.session.enterDemo();
    await this.router.navigateByUrl('/invoices');
  }

  protected async submit(): Promise<void> {
    if (this.running()) {
      return;
    }
    if (this.form.invalid) {
      this.message.set(incomplete);
      this.focus('input.ng-invalid');
      return;
    }

    this.running.set(true);
    this.message.set('');
    const { email, password } = this.form.getRawValue();

    try {
      const result = await this.session.signIn(email, password);

      if (result === 'ok') {
        await this.router.navigateByUrl('/invoices');
      } else {
        this.message.set(messages[result]);
      }
    } catch {
      this.message.set(messages.error);
    } finally {
      this.running.set(false);
    }
  }

  private focus(selector: string): void {
    afterNextRender(
      { read: () => this.element.querySelector<HTMLElement>(selector)?.focus() },
      { injector: this.injector },
    );
  }
}
