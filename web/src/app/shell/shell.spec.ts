import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Session } from '../core/session';
import { Shell } from './shell';

describe('Shell', () => {
  it('shows the signed-in email and a "Sign out" button that calls signOut()', async () => {
    const signOut = vi.fn<Session['signOut']>().mockResolvedValue();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Session, useValue: { email: signal('demo@example.com'), signOut } },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    const page: HTMLElement = fixture.nativeElement;

    expect(page.textContent).toContain('Invoice Inbox');
    expect(page.textContent).toContain('demo@example.com');

    const button = page.querySelector('button')!;
    expect(button.textContent.trim()).toBe('Sign out');
    button.click();
    await fixture.whenStable();

    expect(signOut).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/sign-in');
  });

  it('says so and stays when signing out does not work', async () => {
    const signOut = vi.fn<Session['signOut']>().mockRejectedValue(new Error('No answer'));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Session, useValue: { email: signal('demo@example.com'), signOut } },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();

    (fixture.nativeElement as HTMLElement).querySelector('button')!.click();

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Signing out did not work. Please try again.'),
    );
    expect(navigate).not.toHaveBeenCalled();
  });
});
