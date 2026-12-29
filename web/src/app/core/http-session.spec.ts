import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { HttpSession } from './http-session';

describe('HttpSession', () => {
  let session: HttpSession;
  let server: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpSession],
    });
    session = TestBed.inject(HttpSession);
    server = TestBed.inject(HttpTestingController);
  });

  afterEach(() => server.verify());

  async function signInAnswered(status: number): Promise<string> {
    const result = session.signIn('demo@example.com', 'secret-password');
    server
      .expectOne({ method: 'POST', url: '/api/auth/login' })
      .flush(null, { status, statusText: 'Answer' });
    return result;
  }

  it('restore() sets email from GET /api/auth/me', async () => {
    const restored = session.restore();
    server.expectOne({ method: 'GET', url: '/api/auth/me' }).flush({ email: 'demo@example.com' });
    await restored;

    expect(session.email()).toBe('demo@example.com');
  });

  it('restore() leaves email null on 401', async () => {
    const restored = session.restore();
    server.expectOne('/api/auth/me').flush(null, { status: 401, statusText: 'Unauthorized' });
    await restored;

    expect(session.email()).toBeNull();
  });

  it('restore() leaves email null on a server error or no network', async () => {
    const afterServerError = session.restore();
    server.expectOne('/api/auth/me').flush(null, { status: 500, statusText: 'Server Error' });
    await afterServerError;
    expect(session.email()).toBeNull();

    const withoutNetwork = session.restore();
    server.expectOne('/api/auth/me').error(new ProgressEvent('error'));
    await withoutNetwork;
    expect(session.email()).toBeNull();
  });

  it('signIn() sends the email and password, returns "ok" and sets email', async () => {
    const result = session.signIn('demo@example.com', 'secret-password');
    const request = server.expectOne({ method: 'POST', url: '/api/auth/login' });
    expect(request.request.body).toEqual({
      email: 'demo@example.com',
      password: 'secret-password',
    });
    request.flush(null, { status: 204, statusText: 'No Content' });

    expect(await result).toBe('ok');
    expect(session.email()).toBe('demo@example.com');
  });

  it('signIn() returns "wrong" on 401, "tooMany" on 429, "error" on 500 or no network', async () => {
    expect(await signInAnswered(401)).toBe('wrong');
    expect(await signInAnswered(429)).toBe('tooMany');
    expect(await signInAnswered(500)).toBe('error');

    const withoutNetwork = session.signIn('demo@example.com', 'secret-password');
    server.expectOne('/api/auth/login').error(new ProgressEvent('error'));
    expect(await withoutNetwork).toBe('error');

    expect(session.email()).toBeNull();
  });

  it.each([204, 500])('signOut() clears email when the server answers %i', async (status) => {
    await signInAnswered(204);

    const signedOut = session.signOut();
    server
      .expectOne({ method: 'POST', url: '/api/auth/logout' })
      .flush(null, { status, statusText: 'Answer' });
    await signedOut;

    expect(session.email()).toBeNull();
  });

  it('expire() forgets who is signed in without calling the server', async () => {
    await signInAnswered(204);

    session.expire();

    expect(session.email()).toBeNull();
  });

  it('is not a demo and refuses enterDemo()', async () => {
    expect(session.isDemo).toBe(false);
    await expect(session.enterDemo()).rejects.toThrow();
  });
});
