import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { authGuard, signedOutGuard } from './auth.guard';
import { Session } from './session';

@Component({ template: '' })
class Page {}

describe('auth guards', () => {
  const email = signal<string | null>(null);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'sign-in', component: Page, canActivate: [signedOutGuard] },
          { path: 'invoices', component: Page, canActivate: [authGuard] },
        ]),
        { provide: Session, useValue: { email } },
      ],
    });
  });

  async function addressAfterOpening(url: string): Promise<string> {
    await RouterTestingHarness.create(url);
    return TestBed.inject(Router).url;
  }

  it('sends a signed-out visitor to /sign-in', async () => {
    email.set(null);
    expect(await addressAfterOpening('/invoices')).toBe('/sign-in');
  });

  it('lets a signed-in visitor through', async () => {
    email.set('demo@example.com');
    expect(await addressAfterOpening('/invoices')).toBe('/invoices');
  });

  it('sends a signed-in visitor from /sign-in to /invoices', async () => {
    email.set('demo@example.com');
    expect(await addressAfterOpening('/sign-in')).toBe('/invoices');
  });
});
