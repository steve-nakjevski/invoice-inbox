import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { FakeInvoiceStore } from '../../testing/fake-invoice-store';
import { InvoiceStore } from '../core/invoice-store';
import { INVOICES_CHANGED } from '../core/invoices-changed';
import { Session } from '../core/session';
import { Shell } from './shell';

@Component({ template: '<button>On the page</button>' })
class Page {}

@Component({ template: '<button>On the other page</button>' })
class OtherPage {}

describe('Shell', () => {
  const store = new FakeInvoiceStore();

  beforeEach(() => {
    store.reset.mockReset();
    TestBed.configureTestingModule({ providers: [{ provide: InvoiceStore, useValue: store }] });
  });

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

  it('takes the message about a failed sign-out away when a later one works', async () => {
    const signOut = vi
      .fn<Session['signOut']>()
      .mockRejectedValueOnce(new Error('No answer'))
      .mockResolvedValueOnce();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Session, useValue: { email: signal('demo@example.com'), signOut } },
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    const button = (fixture.nativeElement as HTMLElement).querySelector('button')!;

    button.click();
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Signing out did not work.'),
    );
    button.click();
    await vi.waitFor(() =>
      expect(document.body.textContent).not.toContain('Signing out did not work.'),
    );
  });

  it('shows "Demo" and a "Reset demo" button that starts the demo again', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Session, useValue: { email: signal('demo@example.com'), isDemo: true } },
      ],
    });
    const steps: string[] = [];
    store.reset.mockImplementation(() => void steps.push('reset'));
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockImplementation(async (url) => {
      steps.push(`open ${url}`);
      return true;
    });
    TestBed.inject(INVOICES_CHANGED).subscribe(() => steps.push('load again'));
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    const bar = (fixture.nativeElement as HTMLElement).querySelector('header')!;

    expect(bar.querySelector('.stamp')!.textContent).toBe('Demo');
    expect(bar.textContent).not.toContain('demo@example.com');
    const buttons = bar.querySelectorAll('button');
    expect([...buttons].map((button) => button.textContent.trim())).toEqual(['Reset demo']);
    buttons[0].click();

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        'The demo starts again with the six sample invoices.',
      ),
    );
    expect(steps).toEqual(['reset', 'open /invoices', 'load again']);
  });

  describe('while something is dragged', () => {
    /** Drags over or drops on an element, and says whether the browser may still do what it does. */
    function drag(
      type: 'dragover' | 'drop',
      target: Element,
      kind: string,
    ): { prevented: boolean; dropEffect: string } {
      const event = new Event(type, { bubbles: true, cancelable: true });
      const dataTransfer = { types: [kind], files: [], dropEffect: 'copy' };
      Object.assign(event, { dataTransfer });
      target.dispatchEvent(event);
      return { prevented: event.defaultPrevented, dropEffect: dataTransfer.dropEffect };
    }

    async function openShell() {
      TestBed.configureTestingModule({
        providers: [
          provideRouter([]),
          { provide: Session, useValue: { email: signal('demo@example.com') } },
        ],
      });
      const fixture = TestBed.createComponent(Shell);
      await fixture.whenStable();
      return fixture;
    }

    it('keeps the browser from opening a file dropped anywhere, for as long as it is there', async () => {
      const fixture = await openShell();
      const main = (fixture.nativeElement as HTMLElement).querySelector('main')!;
      for (const target of [main, document.body]) {
        expect(drag('dragover', target, 'Files')).toEqual({ prevented: true, dropEffect: 'none' });
        expect(drag('drop', target, 'Files').prevented).toBe(true);
      }

      fixture.destroy();
      expect(drag('dragover', document.body, 'Files').prevented).toBe(false);
      expect(drag('drop', document.body, 'Files').prevented).toBe(false);
    });

    it('leaves dragged text alone, and a place that takes the file itself', async () => {
      const fixture = await openShell();
      const main = (fixture.nativeElement as HTMLElement).querySelector('main')!;
      const untouched = { prevented: false, dropEffect: 'copy' };
      expect(drag('dragover', main, 'text/plain')).toEqual(untouched);
      expect(drag('drop', main, 'text/plain')).toEqual(untouched);

      main.addEventListener('dragover', (event) => event.preventDefault());
      expect(drag('dragover', main, 'Files').dropEffect).toBe('copy');
    });
  });

  it('has a header with the product name as the link to the list', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Session, useValue: { email: signal('demo@example.com') } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();

    const link = (fixture.nativeElement as HTMLElement).querySelector('header a')!;
    expect(link.textContent.trim()).toBe('Invoice Inbox');
    expect(link.getAttribute('href')).toBe('/invoices');
  });

  it('gives more room to a page that asks for it', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'list', component: OtherPage },
          { path: 'review', component: Page, data: { wide: true } },
        ]),
        { provide: Session, useValue: { email: signal('demo@example.com') } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    const shell: HTMLElement = fixture.nativeElement;

    await TestBed.inject(Router).navigateByUrl('/review');
    await fixture.whenStable();
    expect(shell.classList).toContain('wide');

    await TestBed.inject(Router).navigateByUrl('/list');
    await fixture.whenStable();
    expect(shell.classList).not.toContain('wide');
  });

  it('moves a lost keyboard focus into the new page, but not when the app opens', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'list', component: Page },
          { path: 'review', component: OtherPage },
        ]),
        { provide: Session, useValue: { email: signal('demo@example.com') } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    const shell: HTMLElement = fixture.nativeElement;
    const open = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      await fixture.whenStable();
    };

    await open('/list');
    expect(document.activeElement).toBe(document.body);

    shell.querySelector<HTMLElement>('main button')!.focus();
    await open('/review');
    expect(document.activeElement).toBe(shell.querySelector('main'));

    const link = shell.querySelector<HTMLElement>('header a')!;
    link.focus();
    await open('/list');
    expect(document.activeElement).toBe(link);
  });

  it('moves the keyboard focus into the page after signing in, but not when the app opens', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'sign-in', component: OtherPage },
          { path: '', component: Shell, children: [{ path: 'list', component: Page }] },
        ]),
        { provide: Session, useValue: { email: signal('demo@example.com') } },
      ],
    });
    const harness = await RouterTestingHarness.create('/list');
    await harness.fixture.whenStable();
    expect(document.activeElement).toBe(document.body);

    await harness.navigateByUrl('/sign-in');
    harness.fixture.nativeElement.querySelector('button').focus();
    await harness.navigateByUrl('/list');
    await harness.fixture.whenStable();

    expect(document.activeElement?.tagName).toBe('MAIN');
  });
});
