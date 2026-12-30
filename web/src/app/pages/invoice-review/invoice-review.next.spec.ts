import { BreakpointObserver } from '@angular/cdk/layout';
import { Location } from '@angular/common';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';
import {
  aFailedInvoice,
  anInvoice,
  aProcessingInvoice,
  FakeInvoiceStore,
} from '../../../testing/fake-invoice-store';
import { routerOptions, routes } from '../../app.routes';
import { InvoiceStore } from '../../core/invoice-store';
import { InvoiceDetail, InvoiceList, Problem, StoreError } from '../../core/models';
import { Session } from '../../core/session';

const wrongTotal: Problem = {
  code: 'totalsMismatch',
  field: 'total',
  level: 'blocking',
  title: "Total doesn't add up",
  message: 'Subtotal plus tax is 1,250.50, but the total says 1,350.50.',
  sum: null,
};
const newSupplier: Problem = {
  code: 'unknownSupplier',
  field: 'supplierName',
  level: 'note',
  title: 'New supplier',
  message: 'No approved invoice from it yet.',
  sum: null,
};

/** The review page as part of the app: with its side list, the header and the question before leaving. */
describe('From one invoice to the next', () => {
  const one = anInvoice({ id: 'one', supplierName: 'Aspen Paper' });
  const two = anInvoice({
    id: 'two',
    supplierName: 'Birch Print',
    total: 4872.5,
    currency: 'GBP',
    problems: [newSupplier],
  });
  const three = anInvoice({
    id: 'three',
    supplierName: null,
    total: null,
    originalFileName: 'c.pdf',
  });
  const failed = aFailedInvoice({ id: 'failed', originalFileName: 'f.pdf' });
  let store: FakeInvoiceStore;
  let harness: RouterTestingHarness;
  const email = signal<string | null>(null);
  const session = {
    email,
    expired: signal(false),
    isDemo: false,
    signOut: vi.fn(async () => email.set(null)),
  };

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    email.set('demo@example.com');
    session.isDemo = false;
    session.signOut.mockClear();
    store = new FakeInvoiceStore([one, two, three]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes, routerOptions),
        { provide: InvoiceStore, useValue: store },
        { provide: Session, useValue: session },
        { provide: BreakpointObserver, useValue: { observe: () => of({ matches: true }) } },
      ],
    });
  });

  afterEach(() => {
    TestBed.inject(MatDialog).closeAll();
    TestBed.inject(MatSnackBar).dismiss();
  });

  const settled = () => harness.fixture.whenStable();
  const page = () => harness.fixture.nativeElement as HTMLElement;
  const address = () => TestBed.inject(Router).url;
  const text = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();
  const dialog = () => document.querySelector<HTMLElement>('mat-dialog-container');
  const rail = () => page().querySelector<HTMLElement>('app-review-rail nav');
  const items = () => [...page().querySelectorAll<HTMLAnchorElement>('app-review-rail li a')];
  const marked = () => items().filter((item) => item.getAttribute('aria-current') === 'page');
  const heading = () => page().querySelector<HTMLElement>('h1')!;
  /** What stands on the left above the name. */
  const place = () => text(page().querySelector('app-review-head .place')!);
  const done = () => page().querySelector<HTMLElement>('app-review-done');
  const snackBars = () => [...document.querySelectorAll('mat-snack-bar-container')].map(text);
  const status = () => text(page().querySelector('app-invoice-review [role=status]')!);

  function pressable(name: string, within: ParentNode = page()): HTMLElement {
    return [...within.querySelectorAll<HTMLElement>('button, a')].find(
      (found) => text(found) === name,
    )!;
  }

  /** For what asks a question first: the page is not stable for as long as the question waits. */
  function click(name: string, within?: ParentNode, detail = 1): void {
    pressable(name, within).dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, detail }),
    );
  }

  async function press(name: string, within?: ParentNode, detail = 1): Promise<void> {
    click(name, within, detail);
    await settled();
  }

  /** What the browser does while Enter is held down: a click for every repeat, unless the page prevents it. */
  async function keepHoldingEnter(): Promise<void> {
    for (let i = 0; i < 3; i++) {
      const focused = document.activeElement!;
      const init = { key: 'Enter', bubbles: true, cancelable: true };
      if (focused.dispatchEvent(new KeyboardEvent('keydown', { ...init, repeat: true }))) {
        focused.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      }
      await settled();
    }
  }

  async function answer(name: string): Promise<void> {
    await vi.waitFor(() => expect(pressable(name, dialog()!)).toBeTruthy());
    click(name, dialog()!);
    await vi.waitFor(() => expect(dialog()).toBeNull());
    await settled();
  }

  async function go(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await settled();
  }

  /** From the list, as people do it. */
  async function open(id: string, list = '/invoices'): Promise<void> {
    harness = await RouterTestingHarness.create();
    TestBed.inject(Router).setUpLocationChangeListener();
    await go(list);
    await go(`/invoices/${id}`);
  }

  const supplier = () => page().querySelector<HTMLInputElement>('app-review-field input')!;

  async function type(value: string): Promise<void> {
    supplier().value = value;
    supplier().dispatchEvent(new Event('input'));
    await settled();
  }

  const lateAnswer = (method: 'approve' | 'save') => {
    const late = new Subject<InvoiceDetail>();
    store[method].mockReturnValueOnce(late);
    return late;
  };

  describe('the side list', () => {
    it('has every waiting invoice with its issue, and marks the open one', async () => {
      store.invoices = [{ ...one, problems: [wrongTotal] }, two, three, failed];
      await open('two');

      expect(text(rail()!.querySelector('h2')!)).toBe('Waiting 3');
      expect(items().map(text)).toEqual([
        "Aspen Paper Total doesn't add up",
        'Birch Print New supplier',
        'c.pdf No problems found',
      ]);
      expect(marked().map(text)).toEqual(['Birch Print New supplier']);
      expect(place()).toBe('2 of 3');
    });

    it('says in words whether a problem must be fixed or is a warning', async () => {
      const duplicate: Problem = {
        code: 'duplicateInvoice',
        field: 'invoiceNumber',
        level: 'warning',
        title: 'Possible duplicate',
        message: 'Another invoice from this supplier already has this number.',
        sum: null,
      };
      store.invoices = [
        { ...one, problems: [wrongTotal] },
        { ...two, problems: [duplicate] },
        { ...three, problems: [newSupplier] },
      ];
      await open('one');

      const spoken = items().map((item) => {
        const copy = item.cloneNode(true) as HTMLElement;
        copy
          .querySelectorAll('[role=img]')
          .forEach((icon) => icon.replaceWith(icon.getAttribute('aria-label')!));
        return text(copy);
      });
      expect(spoken).toEqual([
        "Aspen Paper Must be fixed: Total doesn't add up",
        'Birch Print Warning: Possible duplicate',
        'c.pdf New supplier',
      ]);
    });

    it.each([failed, aProcessingInvoice({ id: 'processing' })])(
      'is there for an invoice that is not read, with none marked ($status)',
      async (invoice) => {
        store.invoices = [one, invoice];
        await open(invoice.id);
        expect(items()).toHaveLength(1);
        expect(marked()).toEqual([]);
        expect(place()).toBe('');
      },
    );

    it.each(['approved', 'rejected'] as const)(
      'is not there for an invoice opened from "%s"',
      async (decision) => {
        store.invoices = [one, anInvoice({ id: 'old', status: decision, canApprove: false })];
        await open('old', `/invoices?status=${decision}`);
        expect(rail()).toBeNull();
        expect(place()).toBe('');
        expect(done()).toBeNull();
        expect(pressable('All invoices').getAttribute('href')).toBe(`/invoices?status=${decision}`);
      },
    );

    it('is there when the invoice is opened by its address', async () => {
      harness = await RouterTestingHarness.create('/invoices/three');
      await settled();
      expect(marked().map(text)).toEqual(['c.pdf No problems found']);
      expect(place()).toBe('3 of 3');
    });

    it('keeps the place of a corrected invoice and shows its new issue', async () => {
      store.invoices = [{ ...one, problems: [wrongTotal], canApprove: false }, two, three];
      await open('one');
      store.save.mockImplementationOnce(() => {
        const corrected = { ...one, version: 2 };
        store.invoices = [two, three, corrected];
        return of(corrected);
      });
      await type('Aspen Paper Ltd');
      await press('Save and check');

      expect(items().map(text)[0]).toBe('Aspen Paper No problems found');
      expect(marked()).toEqual([items()[0]]);
      expect(place()).toBe('1 of 3');
    });

    it('stays while the next invoice loads, and that one is marked at once', async () => {
      await open('one');
      const slow = new Subject<InvoiceDetail>();
      store.get.mockReturnValueOnce(slow);
      await press('Birch Print New supplier');
      expect(marked().map(text)).toEqual(['Birch Print New supplier']);

      slow.next(two);
      await settled();
      expect(text(heading())).toBe('Birch Print');
    });

    it('takes an invoice in once it is read', async () => {
      vi.useFakeTimers();
      try {
        const reading = aProcessingInvoice({ id: 'reading' });
        store.invoices = [one, reading];
        harness = await RouterTestingHarness.create('/invoices/reading');
        await vi.advanceTimersByTimeAsync(50);
        expect(items()).toHaveLength(1);

        store.invoices = [anInvoice({ id: 'reading', supplierName: 'Read Ltd' }), one];
        await vi.advanceTimersByTimeAsync(3_050);
        expect(items().map(text)).toEqual([
          'Aspen Paper No problems found',
          'Read Ltd No problems found',
        ]);
        expect(place()).toBe('2 of 2');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it('goes from approve to next to approve until all is done', async () => {
    await open('two');
    await press('Approve');

    // It stays, read-only, and says what happened without a message on top.
    expect(address()).toBe('/invoices/two');
    expect(text(page().querySelector('app-review-head app-status-chip')!)).toBe('Approved');
    expect(supplier().readOnly).toBe(true);
    expect(place()).toBe('2 still waiting');
    expect(text(done()!.querySelector('h2')!)).toBe('Invoice approved');
    expect(status()).toBe('Invoice approved.');
    expect(snackBars()).toEqual([]);
    expect(pressable('Approve')).toBeUndefined();
    expect(pressable('All invoices').getAttribute('href')).toBe('/invoices');

    expect(text(rail()!.querySelector('h2')!)).toBe('Waiting 2');
    expect(items().map(text)).toEqual([
      'Aspen Paper No problems found',
      'Birch Print Approved',
      'c.pdf No problems found',
    ]);
    expect(items().map((item) => item.classList.contains('next'))).toEqual([false, false, true]);
    expect(document.activeElement).toBe(pressable('Next: c.pdf'));

    await press('Next: c.pdf');
    expect(address()).toBe('/invoices/three');
    expect(document.activeElement).toBe(heading());
    expect(text(heading())).toBe('c.pdf');
    expect(items().map(text)).toEqual(['Aspen Paper No problems found', 'c.pdf No problems found']);
    expect(place()).toBe('2 of 2');

    // After the last one down comes the first of the list.
    await press('Approve');
    await press('Next: Aspen Paper 1,250.50 EUR');
    expect(place()).toBe('1 of 1');
    await press('Approve');

    expect(text(done()!)).toContain('All done');
    expect(place()).toBe('');
    expect(document.activeElement).toBe(pressable('Back to the list'));
    await press('Back to the list');
    expect(address()).toBe('/invoices');
    expect(store.approve.mock.calls.map(([id]) => id)).toEqual(['two', 'three', 'one']);
  });

  it('offers the next one after a rejection too, also of an invoice that was not read', async () => {
    store.invoices = [one, two, failed];
    await open('one');
    click('Reject');
    await answer('Reject');
    expect(text(done()!.querySelector('h2')!)).toBe('Invoice rejected');
    expect(status()).toBe('Invoice rejected.');
    expect(items().map(text)[0]).toBe('Aspen Paper Rejected');
    expect(document.activeElement).toBe(pressable('Next: Birch Print 4,872.50 GBP'));

    await go('/invoices/failed');
    click('Reject');
    await answer('Reject');
    expect(place()).toBe('1 still waiting');
    expect(pressable('Next: Birch Print 4,872.50 GBP')).toBeTruthy();
    expect(snackBars()).toEqual([]);
  });

  it('offers only what still waits according to the newest answer', async () => {
    await open('one');
    store.invoices = [one, { ...two, status: 'approved' }, three];
    await press('Approve');
    expect(pressable('Next: c.pdf')).toBeTruthy();
    expect(place()).toBe('1 still waiting');
  });

  it('uses the known list when the newest does not come', async () => {
    await open('one');
    store.list.mockReturnValue(throwError(() => new StoreError('other', 'No answer.')));
    await press('Approve');
    expect(place()).toBe('2 still waiting');
    await press('Next: Birch Print 4,872.50 GBP');
    expect(address()).toBe('/invoices/two');
  });

  it('keeps the focus on the button when the newest answer changes what it says', async () => {
    store.invoices = [one, two];
    await open('one');
    const late = new Subject<InvoiceList>();
    store.list.mockReturnValueOnce(late);
    await press('Approve');
    const button = pressable('Next: Birch Print 4,872.50 GBP');
    expect(document.activeElement).toBe(button);

    late.next({
      items: [],
      counts: { processing: 0, needsReview: 0, approved: 2, rejected: 0, failed: 0 },
      waiting: { withProblems: 0, totals: [], firstId: null },
    });
    await settled();
    expect(text(button)).toBe('Back to the list');
    expect(document.activeElement).toBe(button);
  });

  describe('while it is not known how many wait', () => {
    const button = () => done()!.querySelector('button')!;

    async function approveByAddress(): Promise<void> {
      harness = await RouterTestingHarness.create('/invoices/one');
      await settled();
      await press('Approve');
      expect(text(done()!.querySelector('h2')!)).toBe('Invoice approved');
      expect(text(done()!)).not.toContain('All done');
      expect(place()).toBe('');
      expect(text(button())).toBe('Back to the list');
      expect(document.activeElement).toBe(button());
    }

    it('claims nothing when the list does not come', async () => {
      store.list.mockReturnValue(throwError(() => new StoreError('other', 'No answer.')));
      await approveByAddress();
      await press('Back to the list');
      expect(address()).toBe('/invoices');
    });

    it.each(['the button', 'something else'])(
      'offers the next one as soon as the list is here, and leaves the focus on %s',
      async (focused) => {
        const late = new Subject<InvoiceList>();
        store.list.mockReturnValue(late);
        await approveByAddress();
        const before = focused === 'the button' ? button() : pressable('All invoices');
        before.focus();

        new FakeInvoiceStore([two, three]).list('open').subscribe((list) => late.next(list));
        await settled();
        expect(text(button())).toBe('Next: Birch Print 4,872.50 GBP');
        expect(place()).toBe('2 still waiting');
        expect(before.isConnected).toBe(true);
        expect(document.activeElement).toBe(before);
      },
    );
  });

  it('does not touch the first field on the way to "Next": the page would jump there', async () => {
    await open('one');
    pressable('Approve').focus();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    try {
      await press('Approve');
      expect(focus.mock.contexts).toEqual([pressable('Next: Birch Print 4,872.50 GBP')]);
    } finally {
      focus.mockRestore();
    }
  });

  it('keeps the outlined next one in sight in a long side list', async () => {
    await open('one');
    // The list shows 100 pixels, and each row has 60.
    const list = page().querySelector('app-review-rail')!;
    const rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const index = items().indexOf(this as HTMLAnchorElement);
      return index < 0
        ? new DOMRect(0, 0, 200, 100)
        : new DOMRect(0, index * 60 - list.scrollTop, 200, 60);
    });
    try {
      await press('Approve');
      expect(items()[1].classList).toContain('next');
      expect(items()[1].getBoundingClientRect().bottom).toBeLessThanOrEqual(100);
    } finally {
      rects.mockRestore();
    }
  });

  it('scrolls the fields to the top, and loads the PDF in a new frame', async () => {
    await open('one');
    const frame = page().querySelector('iframe');
    page().querySelector('.scroll')!.scrollTop = 300;
    await press('Birch Print New supplier');
    expect(page().querySelector('.scroll')!.scrollTop).toBe(0);
    expect(document.activeElement).toBe(heading());
    // A frame that only gets a new address adds a step to the history of the browser.
    expect(page().querySelector('iframe')).not.toBe(frame);
  });

  it('takes the second click of a double click for what it is', async () => {
    await open('one');
    await press('Approve', page(), 1);
    // The same place on the screen is another button now.
    await press('Next: Birch Print 4,872.50 GBP', page(), 2);
    expect(address()).toBe('/invoices/one');

    await press('Next: Birch Print 4,872.50 GBP', page(), 1);
    await press('Approve', page(), 2);
    expect(store.approve).toHaveBeenCalledOnce();
    await press('Approve', page(), 1);
    expect(store.approve).toHaveBeenCalledTimes(2);
  });

  it('does not go on, or approve the next one, while Enter is held down', async () => {
    await open('one');
    pressable('Approve').focus();
    await press('Approve', page(), 0);
    await keepHoldingEnter();
    expect(address()).toBe('/invoices/one');

    // Pressed once more: that is meant.
    await press('Next: Birch Print 4,872.50 GBP', page(), 0);
    expect(address()).toBe('/invoices/two');
    pressable('Approve').focus();
    await keepHoldingEnter();
    expect(store.approve).toHaveBeenCalledOnce();
    await press('Approve', page(), 0);
    expect(store.approve).toHaveBeenCalledTimes(2);
  });

  describe('an answer for the invoice before', () => {
    it('does not change the next one, only the side list', async () => {
      await open('two');
      const late = lateAnswer('approve');
      await press('Approve');
      await press('c.pdf No problems found');
      await type('Typed Ltd');
      expect(place()).toBe('3 of 3');

      store.invoices = [one, { ...two, status: 'approved' }, three];
      late.next({ ...two, status: 'approved', canApprove: false });
      late.complete();
      await settled();
      expect(address()).toBe('/invoices/three');
      expect(supplier().value).toBe('Typed Ltd');
      expect(supplier().readOnly).toBe(false);
      expect(done()).toBeNull();
      expect(marked().map(text)).toEqual(['c.pdf No problems found']);
      expect(place()).toBe('2 of 2');
      expect(store.approve).toHaveBeenCalledOnce();
      // On the screen is another invoice, so the message says which one it is about.
      await vi.waitFor(() =>
        expect(snackBars().join()).toContain('Birch Print: Invoice approved.'),
      );
    });

    it('does not hold up the next one, and says which one failed', async () => {
      await open('one');
      const late = lateAnswer('approve');
      await press('Approve');
      await press('Birch Print New supplier');
      expect(pressable('Approve').getAttribute('aria-disabled')).not.toBe('true');

      late.error(new StoreError('conflict', 'The invoice was changed in the meantime.'));
      await settled();
      expect(store.get).toHaveBeenCalledTimes(2);
      await vi.waitFor(() =>
        expect(snackBars().join()).toContain(
          'Aspen Paper: The invoice was changed in the meantime.',
        ),
      );
    });

    it('brings the newest version when the same invoice is open again', async () => {
      await open('one');
      const late = lateAnswer('approve');
      await press('Approve');
      await press('Birch Print New supplier');
      await press('Aspen Paper No problems found');

      const approved = { ...one, status: 'approved' as const, canApprove: false };
      store.invoices = [approved, two, three];
      late.next(approved);
      await settled();
      expect(text(page().querySelector('app-review-head app-status-chip')!)).toBe('Approved');
      expect(pressable('Approve')).toBeUndefined();
      expect(place()).toBe('2 still waiting');
    });

    it.each(['answer', 'refusal'])(
      'says which invoice the %s is about, also after a way through the list',
      async (kind) => {
        await open('two');
        const late = lateAnswer('approve');
        await press('Approve');
        await press('All invoices');
        await go('/invoices/one');

        if (kind === 'answer') {
          store.invoices = [one, { ...two, status: 'approved', version: 2 }, three];
          late.next({ ...two, status: 'approved', canApprove: false, version: 2 });
        } else {
          late.error(new StoreError('other', 'That did not work.'));
        }
        await settled();
        const expected = kind === 'answer' ? 'Invoice approved.' : 'That did not work.';
        await vi.waitFor(() => expect(snackBars().join()).toContain(`Birch Print: ${expected}`));
        expect(text(page().querySelector('app-review-head app-status-chip')!)).toBe('Needs review');
      },
    );

    /** Approves an invoice, and has it open again through the list before the answer is here. */
    async function reopenWhileApproving() {
      await open('one');
      const late = lateAnswer('approve');
      await press('Approve');
      await press('All invoices');
      await go('/invoices/one');
      return () => {
        const approved = { ...one, status: 'approved' as const, canApprove: false, version: 2 };
        store.invoices = [approved, two, three];
        late.next(approved);
        return settled();
      };
    }

    it('brings the newest version also when it was opened again from the list', async () => {
      const approve = await reopenWhileApproving();
      await approve();
      expect(text(page().querySelector('app-review-head app-status-chip')!)).toBe('Approved');
      expect(pressable('Approve')).toBeUndefined();
      expect(place()).toBe('2 still waiting');
    });

    it('keeps what was typed after opening it again, and says that the invoice has changed', async () => {
      const approve = await reopenWhileApproving();
      await type('Typed Ltd');
      await approve();
      expect(supplier().value).toBe('Typed Ltd');
      expect(supplier().readOnly).toBe(false);
      expect(pressable('Approve').getAttribute('aria-disabled')).toBe('true');
      await vi.waitFor(() =>
        expect(snackBars().join()).toContain('The invoice was changed in the meantime.'),
      );
    });

    it('does not call an invoice changed that already is the newest', async () => {
      await open('one');
      const late = lateAnswer('save');
      await type('First');
      await press('Save and check');
      const saved = { ...one, supplierName: 'First', version: 2 };
      store.invoices = [saved, two, three];
      click('All invoices');
      await answer('Leave');
      await go('/invoices/one');
      await type('Second');

      const loads = store.get.mock.calls.length;
      late.next(saved);
      await settled();
      expect(store.get).toHaveBeenCalledTimes(loads + 1);
      expect(supplier().value).toBe('Second');
      expect(snackBars().join()).not.toContain('changed');
    });

    it('does not replace what is typed after coming back to the same invoice', async () => {
      await open('one');
      const late = lateAnswer('save');
      await type('First');
      await press('Save and check');
      click('Birch Print New supplier');
      await answer('Leave');
      await press('Aspen Paper No problems found');
      await type('Second');

      late.next({ ...one, supplierName: 'First', version: 2 });
      await settled();
      expect(supplier().value).toBe('Second');
    });
  });

  describe('with unsaved changes', () => {
    it('asks before another invoice opens, and "Stay" keeps the text and the address', async () => {
      await open('one');
      await type('Typed Ltd');
      click('Birch Print New supplier');
      await vi.waitFor(() => expect(text(dialog()!)).toContain('Leave without saving?'));
      expect(text(dialog()!)).toContain('Your changes to this invoice are lost.');
      await answer('Stay');
      expect(address()).toBe('/invoices/one');
      expect(supplier().value).toBe('Typed Ltd');

      click('Birch Print New supplier');
      await answer('Leave');
      expect(address()).toBe('/invoices/two');
      expect(supplier().value).toBe('Birch Print');
      // Nothing is unsaved here.
      await press('c.pdf No problems found');
      expect(address()).toBe('/invoices/three');
    });

    it.each(['All invoices', 'Invoice Inbox'])('asks at "%s"', async (link) => {
      await open('one');
      await type('Typed Ltd');
      click(link);
      await answer('Stay');
      expect(address()).toBe('/invoices/one');
      click(link);
      await answer('Leave');
      expect(address()).toBe('/invoices');
    });

    it('asks at the Back of the browser', async () => {
      await open('one');
      await type('Typed Ltd');
      TestBed.inject(Location).back();
      await answer('Stay');
      expect(address()).toBe('/invoices/one');
      expect(TestBed.inject(Location).path()).toBe('/invoices/one');
      expect(supplier().value).toBe('Typed Ltd');
    });

    it('still knows the way back after Back and "Stay"', async () => {
      await open('one', '/invoices?status=approved');
      await type('Typed Ltd');
      TestBed.inject(Location).back();
      await answer('Stay');
      TestBed.inject(Location).back();
      await answer('Leave');
      expect(address()).toBe('/invoices?status=approved');
    });

    it('does not ask when the text is typed back', async () => {
      await open('one');
      await type('Typed Ltd');
      await type('Aspen Paper');
      await press('All invoices');
      expect(address()).toBe('/invoices');
    });

    it('lets the browser ask before the tab is closed, and only then', async () => {
      await open('one');
      const closes = () => {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        return !event.defaultPrevented;
      };
      expect(closes()).toBe(true);
      await type('Typed Ltd');
      expect(closes()).toBe(false);
      click('All invoices');
      await answer('Leave');
      expect(closes()).toBe(true);
    });

    it('asks before "Sign out" does anything', async () => {
      await open('one');
      await type('Typed Ltd');
      click('Sign out');
      await answer('Stay');
      expect(session.signOut).not.toHaveBeenCalled();
      expect(address()).toBe('/invoices/one');
      expect(supplier().value).toBe('Typed Ltd');

      click('Sign out');
      await answer('Leave');
      await vi.waitFor(() => expect(address()).toBe('/sign-in'));
      expect(dialog()).toBeNull();
    });

    it('still asks when signing out did not work', async () => {
      session.signOut.mockRejectedValueOnce(new Error('No answer'));
      await open('one');
      await type('Typed Ltd');
      click('Sign out');
      await answer('Leave');
      click('All invoices');
      await answer('Stay');
      expect(address()).toBe('/invoices/one');
    });

    it('asks once before "Reset demo" does anything', async () => {
      session.isDemo = true;
      await open('one');
      await type('Typed Ltd');
      click('Reset demo');
      await answer('Stay');
      expect(store.reset).not.toHaveBeenCalled();

      click('Reset demo');
      await answer('Leave');
      await vi.waitFor(() => expect(address()).toBe('/invoices'));
      expect(store.reset).toHaveBeenCalledOnce();
      expect(dialog()).toBeNull();
    });

    it('resets nothing and still asks when the list could not be opened', async () => {
      session.isDemo = true;
      await open('one');
      await type('Typed Ltd');
      const shell = TestBed.inject(Router).config.find(({ children }) => children)!;
      const list = shell.children!.find(({ path }) => path === 'invoices')!;
      list.canActivate = [() => false];
      try {
        click('Reset demo');
        await answer('Leave');
      } finally {
        delete list.canActivate;
      }
      expect(address()).toBe('/invoices/one');
      expect(store.reset).not.toHaveBeenCalled();
      click('All invoices');
      await answer('Stay');
      expect(supplier().value).toBe('Typed Ltd');
    });

    it('asks nobody whose session has ended', async () => {
      await open('one');
      await type('Typed Ltd');
      // As the store does it.
      store.save.mockImplementationOnce(() => {
        email.set(null);
        void TestBed.inject(Router).navigateByUrl('/sign-in');
        return throwError(() => new StoreError('signedOut', 'You are signed out.'));
      });
      store.list.mockClear();
      await press('Save and check');
      await vi.waitFor(() => expect(address()).toBe('/sign-in'));
      expect(dialog()).toBeNull();
      expect(store.list).not.toHaveBeenCalled();
    });
  });
});
