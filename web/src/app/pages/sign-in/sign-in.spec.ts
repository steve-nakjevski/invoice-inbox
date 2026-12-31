import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SignInResult } from '../../core/models';
import { Session } from '../../core/session';
import { DATA_PROVIDERS } from '../../data.providers.demo';
import { SignIn } from './sign-in';

describe('SignIn', () => {
  const signIn = vi.fn<Session['signIn']>();
  const expired = signal(false);
  let fixture: ComponentFixture<SignIn>;
  let page: HTMLElement;

  beforeEach(async () => {
    signIn.mockReset();
    expired.set(false);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: Session, useValue: { signIn, expired } }],
    });
    await open();
  });

  async function open(): Promise<void> {
    fixture = TestBed.createComponent(SignIn);
    page = fixture.nativeElement;
    await fixture.whenStable();
  }

  const field = (type: 'email' | 'password') =>
    page.querySelector<HTMLInputElement>(`input[type=${type}]`)!;
  const isDisabled = () => button().getAttribute('aria-disabled') === 'true';

  const button = () => page.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const message = () => page.querySelector('[role=alert]')!.textContent.trim();

  async function fill(type: 'email' | 'password', value: string): Promise<void> {
    const input = field(type);
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function submit(): Promise<void> {
    await fill('email', 'demo@example.com');
    await fill('password', 'secret-password');
    button().click();
    await fixture.whenStable();
  }

  it('starts in the email field, without a message', () => {
    expect(document.activeElement).toBe(field('email'));
    expect(message()).toBe('');
  });

  it('names its two fields', () => {
    expect(field('email').labels![0].textContent.trim()).toBe('Email');
    expect(field('password').labels![0].textContent.trim()).toBe('Password');
  });

  it('says so when the session has ended by itself, until the next try', async () => {
    expired.set(true);
    await open();
    expect(message()).toBe('You are signed out. Sign in again.');

    signIn.mockResolvedValue('wrong');
    await submit();
    expect(message()).toBe('Email or password is not right.');
  });

  it('takes that back when it turns out that the person signed out on purpose', async () => {
    expired.set(true);
    await open();
    expect(message()).toBe('You are signed out. Sign in again.');

    expired.set(false);
    await fixture.whenStable();
    expect(message()).toBe('');

    button().click();
    await fixture.whenStable();
    expect(message()).toBe('Enter your email and password.');
  });

  it('keeps the message of the form when the session changes later', async () => {
    expired.set(true);
    await open();
    signIn.mockResolvedValue('wrong');
    await submit();

    expired.set(false);
    await fixture.whenStable();
    expect(message()).toBe('Email or password is not right.');
  });

  it('says what is missing and goes to that field', async () => {
    button().click();
    await fixture.whenStable();
    expect(message()).toBe('Enter your email and password.');
    expect(document.activeElement).toBe(field('email'));

    await fill('email', 'demo@example.com');
    button().click();
    await fixture.whenStable();
    expect(message()).toBe('Enter your email and password.');
    expect(document.activeElement).toBe(field('password'));
    expect(signIn).not.toHaveBeenCalled();
  });

  it('tells a screen reader that both fields are needed, and which one was refused', async () => {
    const fields = [field('email'), field('password')];
    const refused = () => fields.map((input) => input.getAttribute('aria-invalid'));
    expect(fields.map((input) => input.getAttribute('aria-required'))).toEqual(['true', 'true']);
    expect(refused()).toEqual(['false', 'false']);

    button().click();
    await fixture.whenStable();
    expect(refused()).toEqual(['true', 'true']);

    await fill('email', 'demo@example.com');
    expect(refused()).toEqual(['false', 'true']);
  });

  it('shows "Email or password is not right." when signIn returns "wrong"', async () => {
    signIn.mockResolvedValue('wrong');
    await submit();
    expect(message()).toBe('Email or password is not right.');
  });

  it('shows "Too many tries. Wait a minute and try again." on "tooMany"', async () => {
    signIn.mockResolvedValue('tooMany');
    await submit();
    expect(message()).toBe('Too many tries. Wait a minute and try again.');
  });

  it('shows a plain message on "error"', async () => {
    signIn.mockResolvedValue('error');
    await submit();
    expect(message()).toBe('Sign-in did not work. Please try again.');
  });

  it('shows the general message and enables the button again when signIn fails', async () => {
    signIn.mockRejectedValue(new Error('No answer'));
    await submit();
    expect(message()).toBe('Sign-in did not work. Please try again.');
    expect(isDisabled()).toBe(false);
  });

  it('goes to /invoices after "ok"', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    signIn.mockResolvedValue('ok');
    await submit();
    expect(signIn).toHaveBeenCalledExactlyOnceWith('demo@example.com', 'secret-password');
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/invoices');
  });

  it('disables the button and clears the message while a sign-in is running', async () => {
    signIn.mockResolvedValue('wrong');
    await submit();

    let finish!: (result: SignInResult) => void;
    signIn.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await submit();
    expect(isDisabled()).toBe(true);
    // Not really disabled, or it would lose the keyboard focus.
    expect(button().disabled).toBe(false);
    expect(message()).toBe('');

    page.querySelector('form')!.dispatchEvent(new Event('submit'));
    expect(signIn).toHaveBeenCalledTimes(2);

    finish('wrong');
    await vi.waitFor(() => expect(isDisabled()).toBe(false));
  });
});

describe('SignIn in the demo', () => {
  beforeEach(() => localStorage.clear());

  it('shows "Try the demo" and no password field, and goes straight to /invoices', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ...DATA_PROVIDERS] });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SignIn);
    await fixture.whenStable();
    const page: HTMLElement = fixture.nativeElement;

    expect(page.querySelector('input')).toBeNull();
    expect(page.textContent).toContain(
      'Sample invoices only. Nothing you change leaves your browser.',
    );
    const buttons = page.querySelectorAll('button');
    expect([...buttons].map((button) => button.textContent.trim())).toEqual(['Try the demo']);
    expect(document.activeElement).toBe(buttons[0]);

    buttons[0].click();
    await fixture.whenStable();

    expect(TestBed.inject(Session).email()).toBe('demo@example.com');
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/invoices');
  });
});
