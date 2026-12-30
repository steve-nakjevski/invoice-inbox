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
import { Router } from '@angular/router';
import { SignInResult } from '../../core/models';
import { Session } from '../../core/session';
import { Icon } from '../../ui/icon';

const messages: Record<Exclude<SignInResult, 'ok'>, string> = {
  wrong: 'Email or password is not right.',
  tooMany: 'Too many tries. Wait a minute and try again.',
  error: 'Sign-in did not work. Please try again.',
};

const signedOut = 'You are signed out. Sign in again.';
const incomplete = 'Enter your email and password.';

@Component({
  selector: 'app-sign-in',
  imports: [Icon, MatButton, ReactiveFormsModule],
  template: `
    <main>
      <div class="panel">
        <h1><app-icon name="inbox" [size]="26" /> Invoice Inbox</h1>
        <p class="description">Invoices arrive, AI reads them, you check and approve.</p>
        @if (session.isDemo) {
          <button matButton="filled" type="button" (click)="enterDemo()">Try the demo</button>
          <p class="demo-note">Sample invoices only. Nothing you change leaves your browser.</p>
        } @else {
          <form #entered="ngForm" [formGroup]="form" (ngSubmit)="submit()">
            <label for="email">Email</label>
            <input
              class="input"
              id="email"
              type="email"
              formControlName="email"
              autocomplete="username"
              aria-required="true"
              [attr.aria-invalid]="entered.submitted && form.controls.email.invalid"
            />
            <label for="password">Password</label>
            <input
              class="input"
              id="password"
              type="password"
              formControlName="password"
              autocomplete="current-password"
              aria-required="true"
              [attr.aria-invalid]="entered.submitted && form.controls.password.invalid"
            />
            <p class="message" role="alert">{{ message() }}</p>
            <button matButton="filled" type="submit" disabledInteractive [disabled]="running()">
              Sign in
            </button>
          </form>
        }
      </div>
    </main>
  `,
  styles: `
    main {
      display: grid;
      place-items: center;
      box-sizing: border-box;
      min-height: 100dvh;
      padding: 16px;
    }

    .panel {
      box-sizing: border-box;
      width: 100%;
      max-width: 400px;
      padding: 32px;
      border: 1px solid var(--line);
      border-radius: var(--radius-large);
      background: var(--panel);
    }

    h1 {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0 0 8px;
      font-size: 24px;
      font-weight: 650;
      line-height: 1.2;
      letter-spacing: -0.015em;
    }

    app-icon {
      color: var(--accent);
    }

    .description {
      margin: 0 0 24px;
      color: var(--ink-2);
    }

    form {
      display: flex;
      flex-direction: column;
    }

    label {
      margin-bottom: 5px;
      color: var(--ink-2);
      font-size: 13.5px;
      font-weight: 550;
    }

    .input {
      margin-bottom: 14px;
    }

    .message {
      min-height: 22px;
      margin: 0 0 12px;
      color: var(--red);
    }

    button {
      width: 100%;
    }

    .demo-note {
      margin: 14px 0 0;
      color: var(--muted);
      font-size: 13.5px;
    }

    @media (max-width: 479px) {
      .panel {
        padding: 24px 20px;
      }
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
