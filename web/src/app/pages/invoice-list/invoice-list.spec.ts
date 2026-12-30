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
import {
  InvoiceDetail,
  InvoiceList as Answer,
  InvoiceSummary,
  StoreError,
} from '../../core/models';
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
  const rows = () => [...page().querySelectorAll<HTMLTableRowElement>('tbody tr')];
  const cells = (row = 0) => [...rows()[row].cells].map(text);

  function button(name: string): HTMLButtonElement {
    return [...page().querySelectorAll('button')].find((found) => text(found) === name)!;
  }

  async function press(element: HTMLElement): Promise<void> {
    element.click();
    await settled();
  }

  async function drop(...files: File[]): Promise<void> {
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { files, types: ['Files'] } });
    page().querySelector('app-upload-drop-zone label')!.dispatchEvent(event);
    await settled();
  }

  /** What the snack bar says. */
  async function message(expected: string): Promise<void> {
    await vi.waitFor(() =>
      expect(document.querySelector('mat-snack-bar-container')?.textContent).toContain(expected),
    );
  }

  it('shows the five tabs with their counts, "Needs review" first', async () => {
    await open(
      '/invoices',
      anInvoice({ id: 'a' }),
      anInvoice({ id: 'b' }),
      aFailedInvoice({ id: 'c' }),
      anInvoice({ id: 'd', status: 'approved' }),
    );

    expect(page().querySelector('h1')!.textContent).toBe('Invoices');
    expect(tabs().map(text)).toEqual([
      'Needs review 2',
      'Processing 0',
      'Failed 1',
      'Approved 1',
      'Rejected 0',
    ]);
    expect(tabs().map((tab) => tab.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
      'false',
      'false',
    ]);
    expect(rows()).toHaveLength(2);
  });

  it('loads the tab named in the URL and changes the URL when a tab is clicked', async () => {
    await open('/invoices?status=failed', aFailedInvoice({ originalFileName: 'scan.pdf' }));
    expect(store.list).toHaveBeenCalledExactlyOnceWith('open');
    expect(tabs()[2].getAttribute('aria-selected')).toBe('true');
    expect(cells()[0]).toContain('scan.pdf');

    await press(tabs()[3]);
    expect(address()).toBe('/invoices?status=approved');
    expect(store.list).toHaveBeenLastCalledWith('approved');
    expect(page().textContent).toContain('Nothing here yet.');

    await press(tabs()[0]);
    expect(address()).toBe('/invoices');
    expect(store.list).toHaveBeenLastCalledWith('open');
  });

  it.each(['nonsense', 'constructor', ''])(
    'counts the unknown status "%s" as needs review',
    async (status) => {
      await open(`/invoices?status=${status}`);
      expect(store.list).toHaveBeenCalledExactlyOnceWith('open');
      expect(tabs()[0].getAttribute('aria-selected')).toBe('true');
    },
  );

  it('shows "Nothing here yet." for an empty tab', async () => {
    await open('/invoices?status=rejected');
    expect(page().textContent).toContain('Nothing here yet.');
    expect(page().querySelector('table')).toBeNull();
  });

  it('shows the values of an invoice', async () => {
    await open('/invoices', anInvoice({ source: 'email' }));
    const headings = [...page().querySelectorAll('th')].map(text);
    expect(headings).toEqual(['Supplier', 'Invoice number', 'Date', 'Total', 'Received', 'Source']);
    expect(cells()).toEqual([
      'Example Paper Ltd',
      'EP-7',
      '22 Dec 2026',
      '1,250.50 EUR',
      '28 Dec 2026',
      'Email',
    ]);
  });

  it('shows the file name for a missing supplier and "–" for other missing values', async () => {
    await open(
      '/invoices',
      anInvoice({
        supplierName: null,
        originalFileName: '<b>scan</b>.pdf',
        invoiceNumber: null,
        invoiceDate: null,
        total: null,
      }),
    );
    expect(cells()).toEqual(['<b>scan</b>.pdf', '–', '–', '–', '28 Dec 2026', 'Upload']);
  });

  it('opens an invoice by a click on its row, and has a link for the keyboard', async () => {
    await open('/invoices', anInvoice({ id: 'abc' }));
    expect(rows()[0].querySelector('a')!.getAttribute('href')).toBe('/invoices/abc');

    await press(rows()[0].cells[3]);
    expect(address()).toBe('/invoices/abc');
  });

  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }])(
    'stays on the list after a click on a row with %o',
    async (keys) => {
      await open('/invoices', anInvoice({ id: 'abc' }));
      rows()[0].cells[3].dispatchEvent(new MouseEvent('click', { bubbles: true, ...keys }));
      await settled();
      expect(address()).toBe('/invoices');
    },
  );

  it('stays on the list when text in a row was selected with the mouse', async () => {
    await open('/invoices', anInvoice({ id: 'abc' }));
    getSelection()!.selectAllChildren(rows()[0].cells[1]);
    await press(rows()[0].cells[1]);
    expect(address()).toBe('/invoices');

    getSelection()!.removeAllRanges();
    await press(rows()[0].cells[1]);
    expect(address()).toBe('/invoices/abc');
  });

  it('uploads a dropped PDF and shows "Invoice received. Reading it now…"', async () => {
    await open();
    await drop(pdf);

    expect(store.upload).toHaveBeenCalledExactlyOnceWith(pdf);
    await message('Invoice received. Reading it now…');
    expect(text(tabs()[1])).toBe('Processing 1');
  });

  it('says where to find an uploaded invoice that could not be read', async () => {
    await open();
    const failed = aFailedInvoice();
    store.upload.mockImplementation(() => {
      store.invoices = [failed];
      return of(failed);
    });
    await drop(pdf);

    await message('Invoice received, but it could not be read. You find it under Failed.');
    expect(text(tabs()[2])).toBe('Failed 1');
  });

  it('takes no second file while an upload runs', async () => {
    await open();
    const upload = new Subject<InvoiceSummary>();
    store.upload.mockReturnValue(upload);
    await drop(pdf);
    expect(page().textContent).toContain('Uploading…');
    await drop(pdf);
    expect(store.upload).toHaveBeenCalledOnce();

    upload.error(new StoreError('tooLarge', 'That file is too large.'));
    await settled();
    await message('That file is too large.');
    expect(page().textContent).not.toContain('Uploading…');
  });

  it('loads the list again after a failed upload: the file may have arrived all the same', async () => {
    await open();
    store.upload.mockReturnValue(throwError(() => didNotWork));
    store.invoices = [anInvoice()];
    await drop(pdf);

    await message('That did not work. Please try again.');
    expect(rows()).toHaveLength(1);
    expect(text(tabs()[0])).toBe('Needs review 1');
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

  it('refuses a non-PDF by file type before calling the store', async () => {
    await open();
    await drop(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    await message('Only PDF files can be uploaded.');
    expect(store.upload).not.toHaveBeenCalled();
  });

  it('reloads every 3 seconds while something is processing, and stops when nothing is', async () => {
    vi.useFakeTimers();
    await open('/invoices', aProcessingInvoice({ id: 'new' }), anInvoice({ id: 'old' }));
    expect(store.list).toHaveBeenCalledTimes(1);
    const row = rows()[0];

    await vi.advanceTimersByTimeAsync(2_900);
    expect(store.list).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(store.list).toHaveBeenCalledTimes(2);

    store.invoices = [
      anInvoice({ id: 'new' }),
      anInvoice({ id: 'old', supplierName: 'Corrected Ltd', total: 7 }),
    ];
    await vi.advanceTimersByTimeAsync(3_100);
    expect(store.list).toHaveBeenCalledTimes(3);
    expect(rows()).toHaveLength(2);
    // The same element: a row keeps the focus when the list loads again.
    expect(rows()[1]).toBe(row);
    expect([cells(1)[0], cells(1)[3]]).toEqual(['Corrected Ltd', '7.00 EUR']);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(store.list).toHaveBeenCalledTimes(3);
  });

  describe('while something is processing', () => {
    beforeEach(() => vi.useFakeTimers());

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
      await open('/invoices', aProcessingInvoice({ id: 'new' }), anInvoice({ id: 'old' }));
      store.list.mockReturnValueOnce(throwError(() => didNotWork));
      await vi.advanceTimersByTimeAsync(3_000);
      expect(store.list).toHaveBeenCalledTimes(2);
      expect(rows()).toHaveLength(1);
      expect(page().querySelector('[role=alert]')).toBeNull();

      await vi.advanceTimersByTimeAsync(3_000);
      expect(store.list).toHaveBeenCalledTimes(3);
    });

    it('drops an answer that is still on its way when the tab changes', async () => {
      await open('/invoices', anInvoice());
      const late = new Subject<Answer>();
      store.list.mockReturnValueOnce(late);
      await press(tabs()[3]);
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
    const status = page().querySelector('section [role=status]')!;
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

  it('shows the failure reason with "Retry" and "Type it in" on a failed row', async () => {
    await open('/invoices?status=failed', aFailedInvoice());
    expect(text(rows()[0])).toContain('Could not reach the invoice reader.');
    expect([...rows()[0].querySelectorAll('button')].map(text)).toEqual(['Retry', 'Type it in']);
  });

  it('shows that a processing row is being read, with "Retry" only when the store allows it', async () => {
    await open(
      '/invoices?status=processing',
      aProcessingInvoice({ id: 'stuck', canRetry: true }),
      aProcessingInvoice({ id: 'new' }),
    );
    expect(rows().map((row) => row.querySelector('mat-progress-spinner') !== null)).toEqual([
      true,
      true,
    ]);
    expect(rows().map((row) => [...row.querySelectorAll('button')].map(text))).toEqual([
      ['Retry'],
      [],
    ]);
  });

  it('"Retry" sends the invoice again and stays on the list', async () => {
    await open('/invoices?status=failed', aFailedInvoice({ id: 'abc' }));
    await press(button('Retry'));

    expect(store.retry).toHaveBeenCalledExactlyOnceWith('abc');
    await message('Reading it again…');
    expect(address()).toBe('/invoices?status=failed');
    expect(tabs().map(text).slice(1, 3)).toEqual(['Processing 1', 'Failed 0']);
  });

  it('"Retry" says so when it still could not be read', async () => {
    const failed = aFailedInvoice();
    await open('/invoices?status=failed', failed);
    const answer = new Subject<InvoiceSummary>();
    store.retry.mockReturnValue(answer);
    await press(button('Retry'));
    await press(button('Retry'));
    expect(store.retry).toHaveBeenCalledOnce();

    answer.next(failed);
    answer.complete();
    await message('It still could not be read.');
    await settled();
    await press(button('Retry'));
    expect(store.retry).toHaveBeenCalledTimes(2);
  });

  it('shows why an action failed and loads the list again', async () => {
    await open('/invoices?status=failed', aFailedInvoice());
    store.retry.mockReturnValue(
      throwError(() => new StoreError('conflict', 'The invoice was changed in the meantime.')),
    );
    store.invoices = [anInvoice()];
    await press(button('Retry'));

    await message('The invoice was changed in the meantime.');
    expect(rows()).toHaveLength(0);
    expect(text(tabs()[0])).toBe('Needs review 1');
  });

  it('goes on loading when the reload after an action fails', async () => {
    vi.useFakeTimers();
    await open('/invoices?status=failed', aFailedInvoice());
    store.list.mockReturnValueOnce(throwError(() => didNotWork));
    await press(button('Retry'));
    expect(rows()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(3_100);
    expect(rows()).toHaveLength(0);
    expect(text(tabs()[1])).toBe('Processing 1');
  });

  it('"Type it in" calls enterByHand and opens the review screen', async () => {
    await open('/invoices?status=failed', aFailedInvoice({ id: 'abc' }));
    await press(button('Type it in'));
    expect(store.enterByHand).toHaveBeenCalledExactlyOnceWith('abc');
    expect(address()).toBe('/invoices/abc');
  });

  describe('when the button with the keyboard focus goes away', () => {
    const failed = ['a', 'b', 'c'].map((id) => aFailedInvoice({ id }));

    async function retry(row: number): Promise<void> {
      const retry = rows()[row].querySelector('button')!;
      retry.focus();
      await press(retry);
    }

    it('moves on to the next row after "Retry"', async () => {
      await open('/invoices?status=failed', ...failed);
      await retry(1);
      expect(rows()).toHaveLength(2);
      expect(document.activeElement).toBe(page().querySelector('#invoice-c'));
    });

    it('moves on to the open tab after "Retry" in the last row', async () => {
      await open('/invoices?status=failed', ...failed);
      await retry(2);
      expect(document.activeElement).toBe(tabs()[2]);
    });

    it('stays in the row when only the button goes', async () => {
      const stuck = aProcessingInvoice({ id: 'stuck', canRetry: true });
      await open('/invoices?status=processing', stuck, aProcessingInvoice({ id: 'new' }));
      await retry(0);
      expect(document.activeElement).toBe(page().querySelector('#invoice-stuck'));
    });

    it('keeps the focus on "Retry" when the invoice stays', async () => {
      await open('/invoices?status=failed', ...failed);
      store.retry.mockReturnValue(throwError(() => didNotWork));
      await retry(1);
      expect(document.activeElement).toBe(rows()[1].querySelector('button'));
    });

    it('moves on to the open tab after "Try again"', async () => {
      store.list.mockReturnValueOnce(throwError(() => didNotWork));
      await open('/invoices', anInvoice());
      button('Try again').focus();
      await press(button('Try again'));
      expect(document.activeElement).toBe(tabs()[0]);
    });
  });

  it('leaves it to the sign-in page to say that the session has ended', async () => {
    await open('/invoices?status=failed', aFailedInvoice());
    store.retry.mockReturnValue(
      throwError(() => new StoreError('signedOut', 'You are signed out. Sign in again.')),
    );
    await press(button('Retry'));
    expect(document.querySelector('mat-snack-bar-container')).toBeNull();
  });

  describe('when the page is left while an action runs', () => {
    /** Opens another invoice, and returns how often the list had been loaded by then. */
    async function leave(): Promise<number> {
      await harness.navigateByUrl('/invoices/other');
      return store.list.mock.calls.length;
    }

    it('does not cancel "Retry", shows its message and loads nothing any more', async () => {
      vi.useFakeTimers();
      const answer = new Subject<InvoiceSummary>();
      store.retry.mockReturnValue(answer);
      await open('/invoices?status=failed', aFailedInvoice({ id: 'abc' }), aProcessingInvoice());
      await press(button('Retry'));

      const loads = await leave();
      expect(answer.observed).toBe(true);

      answer.next(aProcessingInvoice({ id: 'abc' }));
      answer.complete();
      await message('Reading it again…');
      await vi.advanceTimersByTimeAsync(4_000);
      expect(store.list).toHaveBeenCalledTimes(loads);
      expect(address()).toBe('/invoices/other');
    });

    it('does not cancel "Type it in", and does not open the review screen afterwards', async () => {
      const answer = new Subject<InvoiceDetail>();
      store.enterByHand.mockReturnValue(answer);
      await open('/invoices?status=failed', aFailedInvoice({ id: 'abc' }));
      await press(button('Type it in'));

      await leave();
      expect(answer.observed).toBe(true);

      answer.next(anInvoice({ id: 'abc' }));
      answer.complete();
      await settled();
      expect(address()).toBe('/invoices/other');
    });

    it.each(['Retry', 'Type it in'])('shows why "%s" failed', async (name) => {
      const answer = new Subject<never>();
      store.retry.mockReturnValue(answer);
      store.enterByHand.mockReturnValue(answer);
      await open('/invoices?status=failed', aFailedInvoice());
      await press(button(name));

      const loads = await leave();
      answer.error(didNotWork);
      await message('That did not work. Please try again.');
      expect(store.list).toHaveBeenCalledTimes(loads);
    });
  });

  describe('when somebody has come back to the list while something still runs', () => {
    async function leaveAndComeBack(): Promise<void> {
      await harness.navigateByUrl('/invoices/other');
      await harness.navigateByUrl('/invoices?status=processing');
      await settled();
      expect(rows()).toHaveLength(0);
    }

    it('shows the invoice once its upload has ended', async () => {
      const upload = new Subject<InvoiceSummary>();
      store.upload.mockReturnValue(upload);
      await open();
      await drop(pdf);
      await leaveAndComeBack();

      const received = aProcessingInvoice();
      store.invoices = [received];
      upload.next(received);
      upload.complete();
      await settled();
      expect(rows()).toHaveLength(1);
    });

    it.each(['Retry', 'Type it in'])('loads the list again once "%s" has ended', async (name) => {
      const answer = new Subject<InvoiceDetail>();
      store.retry.mockReturnValue(answer);
      store.enterByHand.mockReturnValue(answer);
      await open('/invoices?status=failed', aFailedInvoice());
      await press(button(name));
      await leaveAndComeBack();

      const changed = aProcessingInvoice();
      store.invoices = [changed];
      answer.next(changed);
      answer.complete();
      await settled();
      expect(rows()).toHaveLength(1);
      expect(address()).toBe('/invoices?status=processing');
    });
  });

  it('offers no export while nothing is approved', async () => {
    await open('/invoices?status=approved', anInvoice());
    expect(button('Export approved (CSV)').disabled).toBe(true);
  });

  it('calls exportCsv from the Approved tab', async () => {
    await open('/invoices', anInvoice({ status: 'approved' }));
    expect(button('Export approved (CSV)')).toBeUndefined();

    await press(tabs()[3]);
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
    const status = page().querySelector('mat-tab-nav-panel [role=status]')!;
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

  it('drops an export that has not started when the page is left', async () => {
    await open('/invoices?status=approved', anInvoice({ status: 'approved' }));
    const answer = new Subject<void>();
    store.exportCsv.mockReturnValueOnce(answer);
    await press(button('Export approved (CSV)'));
    expect(answer.observed).toBe(true);

    await harness.navigateByUrl('/invoices/other');
    expect(answer.observed).toBe(false);
  });

  it('hides the drop zone and shows "Add a sample invoice" when canUploadFiles is false', async () => {
    store.canUploadFiles = false;
    await open();
    expect(page().querySelector('app-upload-drop-zone')).toBeNull();

    await press(button('Add a sample invoice'));
    expect(store.addSample).toHaveBeenCalledOnce();
    await message('Invoice received. Reading it now…');
    expect(text(tabs()[1])).toBe('Processing 1');
  });

  it('adds one sample invoice at a time, and the button keeps the focus', async () => {
    store.canUploadFiles = false;
    store.addSample.mockReturnValue(new Subject<InvoiceSummary>());
    await open();
    const add = button('Add a sample invoice');
    add.focus();
    await press(add);
    await press(add);
    expect(store.addSample).toHaveBeenCalledOnce();
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(add.disabled).toBe(false);
  });
});
