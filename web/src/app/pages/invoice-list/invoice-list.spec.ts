import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';
import {
  aFailedInvoice,
  anInvoice,
  aProcessingInvoice,
  FakeInvoiceStore,
} from '../../../testing/fake-invoice-store';
import { InvoiceStore } from '../../core/invoice-store';
import { INVOICES_CHANGED } from '../../core/invoices-changed';
import {
  InvoiceDetail,
  InvoiceList as Answer,
  InvoiceSummary,
  Problem,
  ProblemLevel,
  StoreError,
} from '../../core/models';
import { ReviewQueue } from '../../core/review-queue';
import { InvoiceList } from './invoice-list';

@Component({ template: 'The review screen' })
class ReviewScreen {}

describe('InvoiceList', () => {
  const pdf = new File(['%PDF-1.7'], 'invoice.pdf', { type: 'application/pdf' });
  const didNotWork = new StoreError('other', 'That did not work. Please try again.');
  const noInvoices: Answer = {
    items: [],
    counts: { processing: 0, needsReview: 0, approved: 0, rejected: 0, failed: 0 },
    waiting: { withProblems: 0, totals: [], firstId: null },
  };
  const blocking = [aProblem('blocking', 'Invoice number is missing')];
  const warning = [aProblem('warning', 'Possible duplicate')];
  const note = [aProblem('note', 'New supplier')];
  let store: FakeInvoiceStore;
  let harness: RouterTestingHarness;

  beforeEach(() => {
    store = new FakeInvoiceStore();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'invoices', component: InvoiceList },
          { path: 'invoices/:id', component: ReviewScreen },
        ]),
        { provide: InvoiceStore, useValue: store },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  function aProblem(level: ProblemLevel, title: string): Problem {
    return { code: 'missingField', field: null, level, title, message: '', sum: null };
  }

  async function open(url = '/invoices', ...invoices: InvoiceDetail[]): Promise<void> {
    store.invoices = invoices;
    harness = await RouterTestingHarness.create(url);
    await settled();
  }

  async function settled(): Promise<void> {
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(50);
    } else {
      await harness.fixture.whenStable();
    }
  }

  const page = () => harness.fixture.nativeElement as HTMLElement;
  const address = () => TestBed.inject(Router).url;
  const text = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();
  const tabs = () => [...page().querySelectorAll<HTMLAnchorElement>('a[role=tab]')];
  const rows = () => [...page().querySelectorAll<HTMLAnchorElement>('li a')];
  const names = () => [...page().querySelectorAll('li .name')].map(text);
  const headings = (level: string) => [...page().querySelectorAll(level)].map(text);
  const reviewNext = () =>
    [...page().querySelectorAll('a')].find((link) => text(link) === 'Review next');

  function button(name: string): HTMLButtonElement {
    return [...page().querySelectorAll('button')].find((found) => text(found) === name)!;
  }

  async function press(element: HTMLElement): Promise<void> {
    element.click();
    await settled();
  }

  /** Like the browser does it, on the heading of the page or on another part of it. */
  async function drag(
    type: 'dragover' | 'dragleave' | 'drop',
    files: File[],
    { on = 'h1', to = null as Element | null, types = ['Files'] } = {},
  ): Promise<Event> {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { files, types }, relatedTarget: to });
    page().querySelector(on)!.dispatchEvent(event);
    await settled();
    return event;
  }

  const drop = (...files: File[]) => drag('drop', files);

  /** What the snack bar says. */
  async function message(expected: string): Promise<void> {
    await vi.waitFor(() =>
      expect(document.querySelector('mat-snack-bar-container')?.textContent).toContain(expected),
    );
  }

  it('hands its order to the review, which only the open invoices have', async () => {
    const queue = TestBed.inject(ReviewQueue);
    const ids = () => queue.items().map(({ id }) => id);
    await open(
      '/invoices',
      anInvoice({ id: 'b' }),
      aFailedInvoice({ id: 'failed' }),
      anInvoice({ id: 'a' }),
      anInvoice({ id: 'old', status: 'approved' }),
    );
    expect(ids()).toEqual(['b', 'a']);

    // Whoever comes back to the list sees the newest order, and goes on in that one.
    store.invoices.reverse();
    TestBed.inject(INVOICES_CHANGED).next();
    await settled();
    expect(ids()).toEqual(['a', 'b']);

    await harness.navigateByUrl('/invoices?status=approved');
    await settled();
    expect(ids()).toEqual([]);
  });

  describe('the summary', () => {
    const clean = (count: number) =>
      Array.from({ length: count }, (_, index) => anInvoice({ id: `clean-${index}` }));

    it.each([
      [
        '8 invoices waiting, 4 with problems',
        [
          ...['a', 'b'].map((id) => anInvoice({ id, problems: blocking })),
          ...['c', 'd'].map((id) => anInvoice({ id, problems: warning })),
          anInvoice({ id: 'e', problems: note }),
          ...clean(3),
        ],
      ],
      ['8 invoices waiting, 1 with problems', [anInvoice({ problems: warning }), ...clean(7)]],
      ['2 invoices waiting, none with problems', clean(2)],
      ['1 invoice waiting, none with problems', clean(1)],
      ['1 invoice waiting, 1 with problems', [anInvoice({ problems: blocking })]],
      ['No invoices waiting', [aFailedInvoice({ id: 'a' }), aProcessingInvoice({ id: 'b' })]],
      ['No invoices waiting', []],
    ])('says "%s"', async (sentence, invoices) => {
      await open('/invoices', ...invoices);
      expect(headings('h1')).toEqual([sentence]);
    });

    it('adds up what is waiting, for each currency', async () => {
      await open(
        '/invoices',
        anInvoice({ id: 'a', currency: 'GBP', total: 1234.1 }),
        anInvoice({ id: 'b', currency: 'EUR', total: 0.1 }),
        anInvoice({ id: 'c', currency: 'EUR', total: 0.2 }),
        anInvoice({ id: 'd', currency: 'USD', total: 99, status: 'approved' }),
      );
      expect(text(page().querySelector('app-list-summary p')!)).toBe(
        'Total waiting 0.30 EUR 1,234.10 GBP',
      );
    });

    it('shows no total when nothing with an amount is waiting', async () => {
      await open('/invoices', aFailedInvoice());
      expect(page().textContent).not.toContain('Total waiting');
    });

    it('links to the invoice to review first', async () => {
      await open('/invoices', anInvoice({ id: 'first' }), anInvoice({ id: 'second' }));
      expect(reviewNext()!.getAttribute('href')).toBe('/invoices/first');
      await press(reviewNext()!);
      expect(address()).toBe('/invoices/first');
    });

    it('leaves out "Review next" when nothing is waiting', async () => {
      await open('/invoices', aFailedInvoice());
      expect(reviewNext()).toBeUndefined();
    });

    it.each(['approved', 'rejected'])('is also there on the tab "%s"', async (status) => {
      await open(`/invoices?status=${status}`, anInvoice({ id: 'first' }));
      expect(headings('h1')).toEqual(['1 invoice waiting, none with problems']);
      expect(page().textContent).toContain('Total waiting');
      expect(reviewNext()!.getAttribute('href')).toBe('/invoices/first');
    });

    it('stays while another tab loads, and the page always has one heading', async () => {
      store.list.mockReturnValueOnce(new Subject<Answer>());
      await open('/invoices', anInvoice());
      expect(headings('h1')).toEqual(['Invoices']);

      await press(tabs()[1]);
      store.list.mockReturnValueOnce(new Subject<Answer>());
      await press(tabs()[0]);
      expect(headings('h1')).toEqual(['1 invoice waiting, none with problems']);
    });
  });

  it('shows the three tabs with their numbers, "Open" first', async () => {
    await open(
      '/invoices',
      anInvoice({ id: 'a' }),
      anInvoice({ id: 'b' }),
      aFailedInvoice({ id: 'c' }),
      aProcessingInvoice({ id: 'd' }),
      anInvoice({ id: 'e', status: 'approved' }),
    );

    expect(tabs().map(text)).toEqual(['Open 4', 'Approved 1', 'Rejected 0']);
    expect(tabs().map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(rows()).toHaveLength(4);
  });

  it('loads the tab named in the URL and changes the URL when a tab is clicked', async () => {
    await open(
      '/invoices?status=rejected',
      anInvoice({ id: 'a', status: 'rejected', supplierName: 'Rejected Ltd' }),
      anInvoice({ id: 'b', status: 'approved', supplierName: 'Approved Ltd' }),
    );
    expect(store.list).toHaveBeenCalledExactlyOnceWith('rejected');
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
    expect(names()).toEqual(['Rejected Ltd']);
    expect(headings('h2')).toEqual([]);

    await press(tabs()[1]);
    expect(address()).toBe('/invoices?status=approved');
    expect(store.list).toHaveBeenLastCalledWith('approved');
    expect(names()).toEqual(['Approved Ltd']);

    await press(tabs()[0]);
    expect(address()).toBe('/invoices');
    expect(store.list).toHaveBeenLastCalledWith('open');
    expect(page().textContent).toContain('Nothing here yet.');
  });

  it.each(['needsReview', 'failed', 'processing', 'nonsense', 'constructor', ''])(
    'shows "Open" for the status "%s"',
    async (status) => {
      await open(`/invoices?status=${status}`);
      expect(store.list).toHaveBeenCalledExactlyOnceWith('open');
      expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    },
  );

  it('shows "Nothing here yet." for an empty tab', async () => {
    await open('/invoices?status=rejected');
    expect(page().textContent).toContain('Nothing here yet.');
    expect(page().querySelector('ul')).toBeNull();
  });

  describe('the groups of open invoices', () => {
    it('puts problems first, then what is clean, then what is not read yet', async () => {
      await open(
        '/invoices',
        anInvoice({ id: 'a', supplierName: 'Blocking Ltd', problems: blocking }),
        anInvoice({ id: 'b', supplierName: 'Warning Ltd', problems: [...note, ...warning] }),
        anInvoice({ id: 'c', supplierName: 'Note Ltd', problems: note }),
        anInvoice({ id: 'd', supplierName: 'Clean Ltd' }),
        anInvoice({ id: 'e', supplierName: 'Clean Two Ltd' }),
        aFailedInvoice({ id: 'f', originalFileName: 'failed.pdf' }),
        aProcessingInvoice({ id: 'g', originalFileName: 'new.pdf' }),
      );
      expect(headings('h2')).toEqual(['With problems 2', 'No problems found 3', 'Not read yet 2']);
      expect(
        [...page().querySelectorAll('ul')].map((list) =>
          [...list.querySelectorAll('.name')].map(text),
        ),
      ).toEqual([
        ['Blocking Ltd', 'Warning Ltd'],
        ['Note Ltd', 'Clean Ltd', 'Clean Two Ltd'],
        ['failed.pdf', 'new.pdf'],
      ]);
      expect(page().textContent).not.toContain('Showing the first');
    });

    it('leaves out empty groups', async () => {
      await open('/invoices', anInvoice());
      expect(headings('h2')).toEqual(['No problems found 1']);
    });

    it('says how many of more than 200 waiting invoices are shown', async () => {
      const all = Array.from({ length: 231 }, (_, index) =>
        anInvoice({ id: `${index}`, problems: index < 4 ? blocking : [] }),
      );
      store.list.mockReturnValue(
        of({
          items: [...all.slice(0, 200), aFailedInvoice({ id: 'failed' })],
          counts: { ...noInvoices.counts, needsReview: 231, failed: 1 },
          waiting: { withProblems: 4, totals: [], firstId: '0' },
        }),
      );
      await open();
      expect(headings('h1')).toEqual(['231 invoices waiting, 4 with problems']);
      expect(headings('h2')).toEqual([
        'With problems 4',
        'No problems found 227',
        'Not read yet 1',
      ]);
      const hints = [...page().querySelectorAll('.more')];
      expect(hints.map(text)).toEqual(['Showing the first 200 of 231.']);
      // Under the waiting invoices, above the others.
      const before = [...page().querySelectorAll('h2, .more')].map(text);
      expect(before.indexOf('Showing the first 200 of 231.')).toBe(2);
    });

    it('says the same about invoices that are not read yet', async () => {
      store.list.mockReturnValue(
        of({
          items: Array.from({ length: 200 }, (_, index) => aFailedInvoice({ id: `${index}` })),
          counts: { ...noInvoices.counts, failed: 201, processing: 2 },
          waiting: noInvoices.waiting,
        }),
      );
      await open();
      expect(headings('h2')).toEqual(['Not read yet 203']);
      expect(text(page().querySelector('.more')!)).toBe('Showing the first 200 of 203.');
    });
  });

  it('opens an invoice by a click anywhere on its row', async () => {
    await open('/invoices', anInvoice({ id: 'abc' }));
    expect(rows()[0].getAttribute('href')).toBe('/invoices/abc');
    await press(rows()[0].querySelector('.amount')!);
    expect(address()).toBe('/invoices/abc');
  });

  it('uploads a dropped PDF and shows "Invoice received. Reading it now…"', async () => {
    await open();
    await drop(pdf);

    expect(store.upload).toHaveBeenCalledExactlyOnceWith(pdf);
    await message('Invoice received. Reading it now…');
    expect(text(tabs()[0])).toBe('Open 1');
    expect(rows().map(text)).toEqual(['invoice.pdf Processing Reading it now…']);
  });

  it('says where to find an uploaded invoice that could not be read', async () => {
    await open();
    const failed = aFailedInvoice();
    store.upload.mockImplementation(() => {
      store.invoices = [failed];
      return of(failed);
    });
    await drop(pdf);

    await message('Invoice received, but it could not be read. You find it under Not read yet.');
    expect(headings('h2')).toEqual(['Not read yet 1']);
  });

  it('takes no second file while an upload runs', async () => {
    await open();
    const upload = new Subject<InvoiceSummary>();
    store.upload.mockReturnValue(upload);
    await drop(pdf);
    const status = page().querySelector('app-invoice-list [role=status]')!;
    expect(text(status)).toBe('Uploading…');
    // Still caught, or the browser would leave the app and open the file. Nothing invites to drop it.
    expect((await drag('dragover', [pdf])).defaultPrevented).toBe(true);
    expect(page().querySelector('.drop')).toBeNull();
    expect((await drop(pdf)).defaultPrevented).toBe(true);
    expect(store.upload).toHaveBeenCalledOnce();

    upload.error(new StoreError('tooLarge', 'That file is too large.'));
    await settled();
    await message('That file is too large.');
    expect(text(status)).toBe('');
  });

  it('loads the list again after a failed upload: the file may have arrived all the same', async () => {
    await open();
    store.upload.mockReturnValue(throwError(() => didNotWork));
    store.invoices = [anInvoice()];
    await drop(pdf);

    await message('That did not work. Please try again.');
    expect(rows()).toHaveLength(1);
    expect(text(tabs()[0])).toBe('Open 1');
  });

  it('shows "Only PDF files can be uploaded." when the store throws notPdf', async () => {
    await open();
    store.upload.mockReturnValue(
      throwError(() => new StoreError('notPdf', 'Only PDF files can be uploaded.')),
    );
    await drop(pdf);
    expect(store.upload).toHaveBeenCalledOnce();
    await message('Only PDF files can be uploaded.');
  });

  it.each([
    ['photo.png', 'image/png'],
    ['fake.pdf', 'image/png'],
    ['a-folder', ''],
  ])('refuses %s with the type "%s" before calling the store', async (name, type) => {
    await open();
    await drop(new File(['x'], name, { type }));
    await message('Only PDF files can be uploaded.');
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('goes by the name when the browser does not know the type', async () => {
    await open();
    const untyped = new File(['%PDF-1.7'], 'INVOICE.PDF');
    await drop(untyped);
    expect(store.upload).toHaveBeenCalledExactlyOnceWith(untyped);
  });

  it('refuses more than one file', async () => {
    await open();
    await drop(pdf, pdf);
    await message('Upload one PDF at a time.');
    expect(store.upload).not.toHaveBeenCalled();
  });

  describe('while something is dragged over the page', () => {
    const frame = () => page().querySelector('.drop');

    it.each(['', '?status=approved', '?status=rejected'])(
      'says "Drop the PDF to upload it" and takes the file on /invoices%s',
      async (query) => {
        await open(`/invoices${query}`);
        expect(frame()).toBeNull();

        expect((await drag('dragover', [pdf])).defaultPrevented).toBe(true);
        expect(text(frame()!)).toBe('Drop the PDF to upload it');

        expect((await drag('drop', [pdf])).defaultPrevented).toBe(true);
        expect(frame()).toBeNull();
        expect(store.upload).toHaveBeenCalledExactlyOnceWith(pdf);
      },
    );

    it('keeps the frame between two parts of the page, and takes it away outside', async () => {
      await open();
      await drag('dragover', [pdf]);
      await drag('dragleave', [pdf], { to: page().querySelector('nav') });
      expect(frame()).not.toBeNull();
      await drag('dragleave', [pdf]);
      expect(frame()).toBeNull();
    });

    it('leaves everything that is not a file alone', async () => {
      await open();
      const options = { types: ['text/plain'] };
      expect((await drag('dragover', [], options)).defaultPrevented).toBe(false);
      expect(frame()).toBeNull();
      expect((await drag('drop', [], options)).defaultPrevented).toBe(false);
      expect(store.upload).not.toHaveBeenCalled();
      expect(document.querySelector('mat-snack-bar-container')).toBeNull();
    });

    it('takes no file when canUploadFiles is false, and leaves refusing it to the page around', async () => {
      store.canUploadFiles = false;
      await open();
      expect((await drag('dragover', [pdf])).defaultPrevented).toBe(false);
      expect(frame()).toBeNull();
      expect((await drop(pdf)).defaultPrevented).toBe(false);
      expect(store.upload).not.toHaveBeenCalled();
    });
  });

  it('reloads every 3 seconds while something is processing, and stops when nothing is', async () => {
    vi.useFakeTimers();
    await open('/invoices', anInvoice({ id: 'old' }), aProcessingInvoice({ id: 'new' }));
    expect(store.list).toHaveBeenCalledTimes(1);
    const row = rows()[0];

    await vi.advanceTimersByTimeAsync(2_900);
    expect(store.list).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(store.list).toHaveBeenCalledTimes(2);

    store.invoices = [
      anInvoice({ id: 'new', problems: note }),
      anInvoice({ id: 'old', supplierName: 'Corrected Ltd', total: 7 }),
    ];
    await vi.advanceTimersByTimeAsync(3_100);
    expect(store.list).toHaveBeenCalledTimes(3);
    expect(rows()).toHaveLength(2);
    // The same element: a row keeps the focus when the list loads again.
    expect(rows()[1]).toBe(row);
    expect(text(row)).toBe('Corrected Ltd EP-7 No problems found 7.00 EUR');

    await vi.advanceTimersByTimeAsync(30_000);
    expect(store.list).toHaveBeenCalledTimes(3);
  });

  describe('while something is processing', () => {
    beforeEach(() => vi.useFakeTimers());

    it('goes on while a row is processing that the counts no longer have', async () => {
      await open('/invoices', aProcessingInvoice());
      // It was read after its row was fetched and before the invoices were counted.
      store.list.mockReturnValueOnce(of({ ...noInvoices, items: [aProcessingInvoice()] }));
      await vi.advanceTimersByTimeAsync(3_000);
      expect(store.list).toHaveBeenCalledTimes(2);

      store.invoices = [anInvoice()];
      await vi.advanceTimersByTimeAsync(3_100);
      expect(store.list).toHaveBeenCalledTimes(3);
      expect(text(rows()[0])).toContain('No problems found');

      await vi.advanceTimersByTimeAsync(30_000);
      expect(store.list).toHaveBeenCalledTimes(3);
    });

    it('asks again only after the last answer has come', async () => {
      await open('/invoices', aProcessingInvoice());
      const slow = new Subject<Answer>();
      store.list.mockReturnValueOnce(slow);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(store.list).toHaveBeenCalledTimes(2);

      slow.error(didNotWork);
      await vi.advanceTimersByTimeAsync(3_000);
      expect(store.list).toHaveBeenCalledTimes(3);
    });

    it('keeps the shown list when a reload fails, and goes on', async () => {
      await open('/invoices', anInvoice({ id: 'old' }), aProcessingInvoice({ id: 'new' }));
      store.list.mockReturnValueOnce(throwError(() => didNotWork));
      await vi.advanceTimersByTimeAsync(3_000);
      expect(store.list).toHaveBeenCalledTimes(2);
      expect(rows()).toHaveLength(2);
      expect(page().querySelector('[role=alert]')).toBeNull();

      await vi.advanceTimersByTimeAsync(3_000);
      expect(store.list).toHaveBeenCalledTimes(3);
    });

    it('drops an answer that is still on its way when the tab changes', async () => {
      await open('/invoices', anInvoice());
      const late = new Subject<Answer>();
      store.list.mockReturnValueOnce(late);
      await press(tabs()[1]);
      await press(tabs()[2]);
      expect(late.observed).toBe(false);
      expect(page().textContent).toContain('Nothing here yet.');
    });

    it('stops when the page is left', async () => {
      await open('/invoices', aProcessingInvoice());
      await harness.navigateByUrl('/invoices/one');
      await vi.advanceTimersByTimeAsync(30_000);
      expect(store.list).toHaveBeenCalledTimes(1);
    });
  });

  it('says that it is loading until the first answer', async () => {
    const answer = new Subject<Answer>();
    store.list.mockReturnValueOnce(answer);
    await open();
    const status = page().querySelector('app-invoice-list [role=status]')!;
    expect(text(status)).toBe('Loading invoices…');
    expect(page().textContent).not.toContain('Nothing here yet.');

    // The same element says it again for another tab: a screen reader only reads changes out loud.
    answer.next(noInvoices);
    answer.complete();
    await settled();
    expect(text(status)).toBe('');
    store.list.mockReturnValueOnce(new Subject<Answer>());
    await press(tabs()[1]);
    expect(page().contains(status)).toBe(true);
    expect(text(status)).toBe('Loading invoices…');
  });

  it('offers "Try again" when the first load fails', async () => {
    store.list.mockReturnValueOnce(throwError(() => didNotWork));
    await open('/invoices', anInvoice());
    expect(page().querySelector('[role=alert]')!.textContent).toContain(
      'The invoices could not be loaded.',
    );
    expect(rows()).toHaveLength(0);

    await press(button('Try again'));
    expect(page().querySelector('[role=alert]')).toBeNull();
    expect(rows()).toHaveLength(1);
  });

  describe('the keyboard focus', () => {
    beforeEach(() => vi.useFakeTimers());

    const reload = () => vi.advanceTimersByTimeAsync(3_100);
    const row = (id: string) => page().querySelector<HTMLElement>(`#invoice-${id}`)!;
    const reading = aProcessingInvoice({ id: 'reading' });

    it('stays on its row when the list loads again', async () => {
      await open('/invoices', anInvoice({ id: 'a' }), reading);
      row('a').focus();
      store.invoices = [anInvoice({ id: 'new' }), anInvoice({ id: 'a' })];
      await reload();
      expect(rows()).toHaveLength(2);
      expect(document.activeElement).toBe(row('a'));
    });

    it('goes with its invoice into another group', async () => {
      await open('/invoices', anInvoice({ id: 'a' }), reading);
      row('reading').focus();
      store.invoices = [anInvoice({ id: 'reading', problems: blocking }), anInvoice({ id: 'a' })];
      await reload();
      expect(headings('h2')).toEqual(['With problems 1', 'No problems found 1']);
      expect(document.activeElement).toBe(row('reading'));
    });

    it('goes with its invoice when that moves up in its group', async () => {
      const others = ['a', 'b'].map((id) => aProcessingInvoice({ id }));
      await open('/invoices', ...others, reading);
      row('reading').focus();
      store.invoices = [{ ...reading, status: 'failed' }, ...others];
      await reload();
      expect(rows()[0]).toBe(row('reading'));
      expect(document.activeElement).toBe(row('reading'));
    });

    it('stays where somebody has moved it while the list was loading', async () => {
      const others = ['a', 'b'].map((id) => aProcessingInvoice({ id }));
      await open('/invoices', ...others, reading);
      row('reading').focus();
      const answer = new Subject<Answer>();
      store.list.mockReturnValueOnce(answer);
      await reload();
      tabs()[1].focus();
      store.invoices = [{ ...reading, status: 'failed' }, ...others];
      store.list('open').subscribe(answer);
      await settled();
      expect(rows()[0]).toBe(row('reading'));
      expect(document.activeElement).toBe(tabs()[1]);
    });

    it('moves on to the row in its place when the invoice is gone', async () => {
      await open('/invoices', ...['a', 'b', 'c'].map((id) => anInvoice({ id })), reading);
      row('b').focus();
      store.invoices = ['a', 'c'].map((id) => anInvoice({ id }));
      await reload();
      expect(document.activeElement).toBe(row('c'));
    });

    it('moves on to the open tab when there is no row in its place', async () => {
      await open('/invoices', anInvoice({ id: 'a' }), reading);
      row('reading').focus();
      store.invoices = [anInvoice({ id: 'a' })];
      await reload();
      expect(document.activeElement).toBe(tabs()[0]);
    });

    it('moves on to the open tab when "Review next" goes away', async () => {
      await open('/invoices', anInvoice({ id: 'a' }), reading);
      reviewNext()!.focus();
      store.invoices = [reading];
      await reload();
      expect(document.activeElement).toBe(tabs()[0]);
    });

    it('moves on to the open tab after "Try again"', async () => {
      store.list.mockReturnValueOnce(throwError(() => didNotWork));
      await open('/invoices', anInvoice());
      button('Try again').focus();
      await press(button('Try again'));
      expect(document.activeElement).toBe(tabs()[0]);
    });
  });

  it('shows an invoice whose upload ends after somebody has left the list and come back', async () => {
    const upload = new Subject<InvoiceSummary>();
    store.upload.mockReturnValue(upload);
    await open();
    await drop(pdf);
    await harness.navigateByUrl('/invoices/other');
    await harness.navigateByUrl('/invoices');
    await settled();
    expect(rows()).toHaveLength(0);

    const received = aProcessingInvoice();
    store.invoices = [received];
    upload.next(received);
    upload.complete();
    await settled();
    expect(rows()).toHaveLength(1);
  });

  it('offers no export while nothing is approved', async () => {
    await open('/invoices?status=approved', anInvoice());
    expect(button('Export approved (CSV)').disabled).toBe(true);
  });

  it('calls exportCsv from the Approved tab', async () => {
    await open('/invoices', anInvoice({ status: 'approved' }));
    expect(button('Export approved (CSV)')).toBeUndefined();

    await press(tabs()[1]);
    await press(button('Export approved (CSV)'));
    expect(store.exportCsv).toHaveBeenCalledOnce();
  });

  it('starts one export at a time, and says why one did not work', async () => {
    await open('/invoices?status=approved', anInvoice({ status: 'approved' }));
    const answer = new Subject<void>();
    store.exportCsv.mockReturnValueOnce(answer);
    await press(button('Export approved (CSV)'));
    expect(button('Export approved (CSV)')).toBeUndefined();
    expect(button('Preparing…').getAttribute('aria-disabled')).toBe('true');
    // Not really disabled, or it would lose the keyboard focus.
    expect(button('Preparing…').disabled).toBe(false);
    const status = page().querySelector('app-invoice-list [role=status]')!;
    expect(text(status)).toBe('Preparing…');
    await press(button('Preparing…'));
    expect(store.exportCsv).toHaveBeenCalledOnce();

    answer.error(didNotWork);
    await message('That did not work. Please try again.');
    await settled();
    expect(button('Export approved (CSV)').getAttribute('aria-disabled')).not.toBe('true');
    expect(text(status)).toBe('');
    await press(button('Export approved (CSV)'));
    expect(store.exportCsv).toHaveBeenCalledTimes(2);
  });

  it('leaves it to the sign-in page to say that the session has ended', async () => {
    await open('/invoices?status=approved', anInvoice({ status: 'approved' }));
    store.exportCsv.mockReturnValue(
      throwError(() => new StoreError('signedOut', 'You are signed out. Sign in again.')),
    );
    await press(button('Export approved (CSV)'));
    expect(document.querySelector('mat-snack-bar-container')).toBeNull();
  });

  it('drops an export that has not started when the page is left', async () => {
    await open('/invoices?status=approved', anInvoice({ status: 'approved' }));
    const answer = new Subject<void>();
    store.exportCsv.mockReturnValueOnce(answer);
    await press(button('Export approved (CSV)'));
    expect(answer.observed).toBe(true);

    await harness.navigateByUrl('/invoices/other');
    expect(answer.observed).toBe(false);
  });
});
