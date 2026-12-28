import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { appConfig } from './app.config';

describe('appConfig', () => {
  it('asks once who is signed in at the start, then opens the invoices', async () => {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClientTesting()],
    });
    const server = TestBed.inject(HttpTestingController);
    server.expectOne({ method: 'GET', url: '/api/auth/me' }).flush({ email: 'demo@example.com' });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');

    expect(router.url).toBe('/invoices');
    server.verify();
  });
});
