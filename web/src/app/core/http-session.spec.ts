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

  afterEach(() => {
    vi.useRealTimers();
    server.verify();
  });

  /** The request that follows an answered one is sent a moment later. */
  const nextRequest = (url: string) => vi.waitFor(() => server.expectOne({ method: 'GET', url }));

  async function signInAnswered(status: number): Promise<string> {
    const result = session.signIn('demo@example.com', 'secret-password');
    server
      .expectOne({ method: 'POST', url: '/api/auth/login' })
      .flush(null, { status, statusText: 'Answer' });
    if (status === 204) {
      (await nextRequest('/api/auth/me')).flush({ email: 'demo@example.com' });
    }
    return result;
  }

  async function signOutAnswered(status: number): Promise<void> {
    const signedOut = session.signOut();
    server
      .expectOne({ method: 'POST', url: '/api/auth/logout' })
      .flush(null, { status, statusText: 'Answer' });
    return signedOut;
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

  it('restore() gives up after 10 seconds and counts as signed out', async () => {
    vi.useFakeTimers();
    let done = false;
    const restored = session.restore().then(() => (done = true));
    const request = server.expectOne('/api/auth/me');

    await vi.advanceTimersByTimeAsync(9_999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await restored;

    expect(request.cancelled).toBe(true);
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
    (await nextRequest('/api/auth/me')).flush({ email: 'demo@example.com' });

    expect(await result).toBe('ok');
    expect(session.email()).toBe('demo@example.com');
  });

  it('signIn() takes the email as the server knows it', async () => {
    const result = session.signIn('  Demo@Example.com ', 'secret-password');
    server.expectOne('/api/auth/login').flush(null, { status: 204, statusText: 'No Content' });
    (await nextRequest('/api/auth/me')).flush({ email: 'demo@example.com' });

    expect(await result).toBe('ok');
    expect(session.email()).toBe('demo@example.com');
  });

  it('signIn() uses the typed email, trimmed, when the server cannot be asked for it', async () => {
    const result = session.signIn('  demo@example.com ', 'secret-password');
    server.expectOne('/api/auth/login').flush(null, { status: 204, statusText: 'No Content' });
    (await nextRequest('/api/auth/me')).flush(null, { status: 500, statusText: 'Server Error' });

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

  it.each([204, 401])('signOut() clears email when the server answers %i', async (status) => {
    await signInAnswered(204);

    await signOutAnswered(status);

    expect(session.email()).toBeNull();
  });

  it('signOut() keeps the person signed in and rejects when it did not work', async () => {
    await signInAnswered(204);

    await expect(signOutAnswered(500)).rejects.toThrow();
    expect(session.email()).toBe('demo@example.com');

    const withoutNetwork = session.signOut();
    server.expectOne('/api/auth/logout').error(new ProgressEvent('error'));
    await expect(withoutNetwork).rejects.toThrow();
    expect(session.email()).toBe('demo@example.com');
  });

  it('expire() forgets who is signed in without calling the server', async () => {
    await signInAnswered(204);

    session.expire();

    expect(session.email()).toBeNull();
  });

  it('remembers that the session ended by itself, until the person has signed in again', async () => {
    await signInAnswered(204);
    expect(session.expired()).toBe(false);

    session.expire();
    // Another request that was under way gets the same answer.
    session.expire();
    expect(session.expired()).toBe(true);

    await signInAnswered(401);
    expect(session.expired()).toBe(true);
    await signInAnswered(204);
    expect(session.expired()).toBe(false);
  });

  it('does not count as ended by itself without a sign-in, or after signing out', async () => {
    const restored = session.restore();
    server.expectOne('/api/auth/me').flush(null, { status: 401, statusText: 'Unauthorized' });
    await restored;
    expect(session.expired()).toBe(false);

    await signInAnswered(204);
    await signOutAnswered(204);
    // The answer to a request from before the sign-out.
    session.expire();
    expect(session.expired()).toBe(false);
  });

  it('does not count as ended by itself when a request ends it while the person signs out', async () => {
    await signInAnswered(204);
    const signedOut = session.signOut();
    // The list has asked again in the meantime and got a 401.
    session.expire();
    server.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await signedOut;

    expect(session.expired()).toBe(false);
  });

  it('is not a demo and refuses enterDemo()', async () => {
    expect(session.isDemo).toBe(false);
    await expect(session.enterDemo()).rejects.toThrow();
  });
});
