import { DemoSession } from './demo-session';

const sessionKey = 'invoice-inbox-demo-session';

describe('DemoSession', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllGlobals());

  async function afterReload(): Promise<DemoSession> {
    const session = new DemoSession();
    await session.restore();
    return session;
  }

  it('starts outside, and enterDemo() lets the visitor in', async () => {
    const session = await afterReload();
    expect(session.isDemo).toBe(true);
    expect(session.email()).toBeNull();

    await session.enterDemo();
    expect(session.email()).toBe('demo@example.com');
  });

  it('stays in after a reload', async () => {
    await new DemoSession().enterDemo();
    expect(localStorage.getItem(sessionKey)).not.toBeNull();
    expect((await afterReload()).email()).toBe('demo@example.com');
  });

  it.each(['signOut', 'expire'] as const)('%s() lets the visitor out for good', async (leave) => {
    const session = new DemoSession();
    await session.enterDemo();

    await session[leave]();

    expect(session.email()).toBeNull();
    expect((await afterReload()).email()).toBeNull();
  });

  it('works without localStorage', async () => {
    const refuse = () => {
      throw new DOMException('No access', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, removeItem: refuse });

    const session = await afterReload();
    await session.enterDemo();
    expect(session.email()).toBe('demo@example.com');
    await session.signOut();
    expect(session.email()).toBeNull();
  });
});
