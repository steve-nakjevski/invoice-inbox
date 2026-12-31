import { Component, DestroyRef, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, Subject, throwError } from 'rxjs';
import { FakeInvoiceStore } from '../../testing/fake-invoice-store';
import { InvoiceStore } from '../core/invoice-store';
import { InvoiceUpload } from '../core/invoice-upload';
import { INVOICES_CHANGED } from '../core/invoices-changed';
import { InvoiceSummary, InvoiceView, StoreError } from '../core/models';
import { PageHeader } from '../core/page-header';
import { Session } from '../core/session';
import { Shell } from './shell';

@Component({ template: '<button>On the page</button>' })
class Page {}

@Component({ template: '<button>On the other page</button>' })
class OtherPage {}

/** Leads back to the list for as long as it is open. */
@Component({ template: '' })
class PageWithWayBack {
  constructor() {
    const header = inject(PageHeader);
    header.back.set('open');
    inject(DestroyRef).onDestroy(() => header.back.set(null));
  }
}

const text = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();

function buttonsOf(fixture: ComponentFixture<unknown>): HTMLButtonElement[] {
  return [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')];
}

function button(fixture: ComponentFixture<unknown>, name: string): HTMLButtonElement {
  return buttonsOf(fixture).find((found) => text(found) === name)!;
}

describe('Shell', () => {
  let store: FakeInvoiceStore;

  beforeEach(() => {
    store = new FakeInvoiceStore();
    TestBed.configureTestingModule({ providers: [{ provide: InvoiceStore, useValue: store }] });
  });

  afterEach(() => TestBed.inject(MatSnackBar).dismiss());

  /** On the list, or on an invoice that was opened from the given tab. */
  async function openHeader(isDemo: boolean, back: InvoiceView | null = null) {
    store.canUploadFiles = !isDemo;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: Session, useValue: { email: signal('demo@example.com'), isDemo } },
      ],
    });
    TestBed.inject(PageHeader).back.set(back);
    const fixture = TestBed.createComponent(Shell);
    await fixture.whenStable();
    return fixture;
  }

  const linksOf = (fixture: ComponentFixture<unknown>) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('header a')].map((link) => [
      text(link),
      link.getAttribute('href'),
    ]);

  it('has "Upload invoice" and "Sign out" on the list, and no email address', async () => {
    const fixture = await openHeader(false);

    expect(linksOf(fixture)).toEqual([['Invoice Inbox', '/invoices']]);
    expect(buttonsOf(fixture).map(text)).toEqual(['Upload invoice', 'Sign out']);
    const header = (fixture.nativeElement as HTMLElement).querySelector('header')!;
    expect(header.outerHTML).not.toContain('demo@example.com');
    expect(text(header)).not.toContain('Demo');
  });

  it('has "Demo", "Add a sample invoice" and "Reset demo" in the demo', async () => {
    const fixture = await openHeader(true);

    expect(linksOf(fixture)).toEqual([['Invoice Inbox', '/invoices']]);
    expect(buttonsOf(fixture).map(text)).toEqual(['Add a sample invoice', 'Reset demo']);
    expect(text(fixture.nativeElement.querySelector('.demo'))).toBe('Demo');
  });

  it.each<[InvoiceView, boolean, string, string]>([
    ['open', false, '/invoices', 'Sign out'],
    ['approved', false, '/invoices?status=approved', 'Sign out'],
    ['rejected', false, '/invoices?status=rejected', 'Sign out'],
    ['approved', true, '/invoices?status=approved', 'Reset demo'],
  ])(
    'leads from an %s invoice back to its tab, and adds none there (demo: %s)',
    async (back, isDemo, href, onlyButton) => {
      const fixture = await openHeader(isDemo, back);

      expect(linksOf(fixture)).toEqual([
        ['Invoice Inbox', '/invoices'],
        ['All invoices', href],
      ]);
      expect(buttonsOf(fixture).map(text)).toEqual([onlyButton]);
    },
  );

  describe('"Upload invoice"', () => {
    const pdf = new File(['%PDF-'], 'invoice.pdf', { type: 'application/pdf' });
    const input = (fixture: ComponentFixture<unknown>) =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input[type=file]')!;

    /** What the browser does once a file is chosen. */
    async function choose(fixture: ComponentFixture<unknown>, file: File): Promise<void> {
      Object.defineProperty(input(fixture), 'files', { value: [file], configurable: true });
      input(fixture).dispatchEvent(new Event('change'));
      await fixture.whenStable();
    }

    it('opens the file dialog for one PDF', async () => {
      const fixture = await openHeader(false);
      const opened = vi.spyOn(input(fixture), 'click');
      button(fixture, 'Upload invoice').click();

      expect(opened).toHaveBeenCalledOnce();
      expect(input(fixture).accept).toBe('application/pdf');
      expect(input(fixture).multiple).toBe(false);
    });

    it('gives the file to the store, also the same one twice in a row', async () => {
      const fixture = await openHeader(false);
      // The browser says nothing when the input still has the file that is chosen.
      const emptied = vi.spyOn(input(fixture), 'value', 'set');
      await choose(fixture, pdf);
      expect(emptied).toHaveBeenLastCalledWith('');
      await choose(fixture, pdf);

      expect(store.upload.mock.calls).toEqual([[pdf], [pdf]]);
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain('Invoice received. Reading it now…'),
      );
    });

    it('does nothing when the file dialog is closed without a file', async () => {
      const fixture = await openHeader(false);
      input(fixture).dispatchEvent(new Event('change'));
      expect(store.upload).not.toHaveBeenCalled();
    });

    it('shows why the store refused a file', async () => {
      store.upload.mockReturnValue(
        throwError(() => new StoreError('notPdf', 'Only PDF files can be uploaded.')),
      );
      const fixture = await openHeader(false);
      await choose(fixture, pdf);
      await vi.waitFor(() =>
        expect(document.body.textContent).toContain('Only PDF files can be uploaded.'),
      );
    });
  });

  it.each([
    ['Upload invoice', false],
    ['Add a sample invoice', true],
  ])('waits with "%s" while an invoice is on its way, and keeps the focus', async (name, demo) => {
    store.upload.mockReturnValue(new Subject<InvoiceSummary>());
    store.addSample.mockReturnValue(new Subject<InvoiceSummary>());
    const fixture = await openHeader(demo);
    const add = button(fixture, name);
    add.focus();
    if (demo) {
      add.click();
    } else {
      TestBed.inject(InvoiceUpload).upload(new File([], 'invoice.pdf'));
    }
    await fixture.whenStable();

    expect(add.getAttribute('aria-disabled')).toBe('true');
    // Not really disabled, or it would lose the keyboard focus.
    expect(add.disabled).toBe(false);
    expect(document.activeElement).toBe(add);
    const opened = vi.spyOn(HTMLInputElement.prototype, 'click');
    add.click();
    expect(opened).not.toHaveBeenCalled();
    expect(store.addSample).toHaveBeenCalledTimes(demo ? 1 : 0);
  });

  it('has a "Sign out" button that calls signOut()', async () => {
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

    button(fixture, 'Sign out').click();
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

    button(fixture, 'Sign out').click();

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
    const signOutButton = button(fixture, 'Sign out');

    signOutButton.click();
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('Signing out did not work.'),
    );
    signOutButton.click();
    await vi.waitFor(() =>
      expect(document.body.textContent).not.toContain('Signing out did not work.'),
    );
  });

  it('has a "Reset demo" button that starts the demo again', async () => {
    const fixture = await openHeader(true);
    const steps: string[] = [];
    store.reset.mockImplementation(() => void steps.push('reset'));
    const router = TestBed.inject(Router);
    router.resetConfig([{ path: 'invoices', component: Page }]);
    router.events
      .pipe(filter((event) => event instanceof NavigationEnd))
      .subscribe(({ url }) => steps.push(`open ${url}`));
    TestBed.inject(INVOICES_CHANGED).subscribe(() => steps.push('load again'));
    button(fixture, 'Reset demo').click();

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        'The demo starts again with the six sample invoices.',
      ),
    );
    expect(steps).toEqual(['open /invoices', 'reset', 'load again']);

    // Also from the list itself.
    button(fixture, 'Reset demo').click();
    await vi.waitFor(() => expect(steps).toHaveLength(5));
    expect(steps.slice(3)).toEqual(['reset', 'load again']);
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

  it('moves the keyboard focus into the page when "All invoices" was pressed and is gone', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'invoices', component: Page },
          { path: 'invoices/one', component: PageWithWayBack },
        ]),
        { provide: Session, useValue: { email: signal('demo@example.com') } },
      ],
    });
    const fixture = TestBed.createComponent(Shell);
    const shell: HTMLElement = fixture.nativeElement;
    await TestBed.inject(Router).navigateByUrl('/invoices/one');
    await fixture.whenStable();

    const back = [...shell.querySelectorAll('a')].find((link) => text(link) === 'All invoices')!;
    back.focus();
    back.click();
    await vi.waitFor(() => expect(back.isConnected).toBe(false));
    await fixture.whenStable();
    expect(document.activeElement).toBe(shell.querySelector('main'));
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
