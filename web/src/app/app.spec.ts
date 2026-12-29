import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { App } from './app';
import { FakeInvoiceStore } from '../testing/fake-invoice-store';
import { routes } from './app.routes';
import { InvoiceStore } from './core/invoice-store';
import { Session } from './core/session';

describe('App', () => {
  async function open(url: string, email: string | null) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: Session, useValue: { email: signal(email), expired: signal(false) } },
        { provide: InvoiceStore, useValue: new FakeInvoiceStore() },
      ],
    });
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    await fixture.whenStable();
    const title = TestBed.inject(Title).getTitle();
    return { address: router.url, title, page: fixture.nativeElement as HTMLElement };
  }

  it.each(['/', '/invoices', '/no-such-page'])(
    'shows the invoices inside the shell at %s when signed in',
    async (url) => {
      const { address, title, page } = await open(url, 'demo@example.com');
      expect(address).toBe('/invoices');
      expect(title).toBe('Invoices · Invoice Inbox');
      expect(page.querySelector('app-shell app-invoice-list')).not.toBeNull();
    },
  );

  it('shows only the sign-in page when signed out', async () => {
    const { address, title, page } = await open('/', null);
    expect(address).toBe('/sign-in');
    expect(title).toBe('Sign in · Invoice Inbox');
    expect(page.querySelector('app-sign-in')).not.toBeNull();
    expect(page.querySelector('app-shell')).toBeNull();
  });
});
